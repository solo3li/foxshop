const { withAppBuildGradle, withGradleProperties } = require('@expo/config-plugins');

/**
 * Configures Android ABI splits so each APK only bundles the target ARM architecture
 * (or splits into arm64-v8a and armeabi-v7a), reducing APK size from ~110MB to ~18-25MB.
 */
module.exports = function withApkSplits(config) {
  const targetAbi = process.env.HATLY_ANDROID_ABI;

  if (targetAbi) {
    config = withGradleProperties(config, (modConfig) => {
      modConfig.modResults = modConfig.modResults.filter(
        (item) => !(item.type === 'property' && item.key === 'reactNativeArchitectures')
      );
      modConfig.modResults.push({
        type: 'property',
        key: 'reactNativeArchitectures',
        value: targetAbi,
      });
      return modConfig;
    });
  }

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
    if (!contents.includes('splits {')) {
      contents = contents.replace(
        /android\s*\{/,
        `android {${splitsBlock}`
      );
      modConfig.modResults.contents = contents;
    }
    return modConfig;
  });
};
