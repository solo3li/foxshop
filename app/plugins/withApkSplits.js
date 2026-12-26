const fs = require('fs');
const path = require('path');
const { withAppBuildGradle, withGradleProperties, withDangerousMod } = require('@expo/config-plugins');

/**
 * Configures Android ABI splits so each APK only bundles the target ARM architecture
 * (or splits into arm64-v8a and armeabi-v7a), reducing APK size from ~110MB to ~18-25MB.
 * Also raises Gradle JVM heap for R8 minification and disables the daemon for CI stability.
 */
module.exports = function withApkSplits(config) {
  const isAab = (process.env.NAWLNY_ANDROID_BUILD_TYPE || '').toLowerCase() === 'aab';
  const targetAbi = process.env.NAWLNY_ANDROID_ABI;

  config = withGradleProperties(config, (modConfig) => {
    const keysToReplace = new Set(['org.gradle.jvmargs', 'org.gradle.daemon', 'org.gradle.workers.max']);
    if (!isAab && targetAbi) {
      keysToReplace.add('reactNativeArchitectures');
    }
    modConfig.modResults = modConfig.modResults.filter(
      (item) => !(item.type === 'property' && keysToReplace.has(item.key))
    );
    modConfig.modResults.push(
      {
        type: 'property',
        key: 'org.gradle.jvmargs',
        value: '-Xmx6144m -XX:MaxMetaspaceSize=1024m -Dfile.encoding=UTF-8',
      },
      {
        type: 'property',
        key: 'org.gradle.daemon',
        value: 'false',
      },
      {
        type: 'property',
        key: 'org.gradle.workers.max',
        value: '2',
      }
    );
    if (!isAab && targetAbi) {
      modConfig.modResults.push({
        type: 'property',
        key: 'reactNativeArchitectures',
        value: targetAbi,
      });
    }
    return modConfig;
  });

  config = withDangerousMod(config, [
    'android',
    async (modConfig) => {
      const rnGradleSettings = path.join(
        modConfig.modRequest.projectRoot,
        'node_modules/@react-native/gradle-plugin/settings.gradle.kts'
      );
      if (fs.existsSync(rnGradleSettings)) {
        const raw = fs.readFileSync(rnGradleSettings, 'utf8');
        const patched = raw.replace(
          /plugins\s*\{\s*id\("org\.gradle\.toolchains\.foojay-resolver-convention"\)\.version\("[^"]+"\)\s*\}/g,
          '// foojay-resolver-convention disabled (JDK 17 provided by runner)'
        );
        if (patched !== raw) {
          fs.writeFileSync(rnGradleSettings, patched);
        }
      }
      return modConfig;
    },
  ]);

  return withAppBuildGradle(config, (modConfig) => {
    const includeLine = targetAbi
      ? `include "${targetAbi}"`
      : `include "armeabi-v7a", "arm64-v8a"`;

    const splitsBlock = `
    splits {
        abi {
            reset()
            enable true
            universalApk false
            ${includeLine}
        }
    }`;

    let contents = modConfig.modResults.contents;
    if (!contents.includes('resConfigs')) {
      contents = contents.replace(
        /defaultConfig\s*\{/,
        `defaultConfig {\n        resConfigs "ar", "en"`
      );
    }
    if (!isAab && !contents.includes('splits {')) {
      contents = contents.replace(
        /android\s*\{/,
        `android {${splitsBlock}`
      );
    }
    modConfig.modResults.contents = contents;
    return modConfig;
  });
};
