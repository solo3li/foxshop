const { withAppBuildGradle } = require('@expo/config-plugins');

/**
 * Configures Android ABI splits so each APK only bundles the target ARM architecture
 * (or splits into arm64-v8a and armeabi-v7a), reducing APK size from ~110MB to ~18-25MB.
 */
module.exports = function withApkSplits(config) {
  return withAppBuildGradle(config, (modConfig) => {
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
