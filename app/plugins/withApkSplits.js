const fs = require('fs');
const path = require('path');
const { withAppBuildGradle, withDangerousMod } = require('@expo/config-plugins');

/**
 * Configures Android ABI splits so each APK only bundles the target ARM architecture
 * (or splits into arm64-v8a and armeabi-v7a), reducing APK size from ~110MB to ~18-25MB.
 */
module.exports = function withApkSplits(config) {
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
    const isAab = (process.env.HATLY_ANDROID_BUILD_TYPE || '').toLowerCase() === 'aab';
    const targetAbi = process.env.HATLY_ANDROID_ABI;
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
