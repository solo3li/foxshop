const fs = require('fs');
const path = require('path');
const { withAppBuildGradle, withDangerousMod } = require('@expo/config-plugins');

const MAPPING_MARKER_START = '// >>> nawlny-r8-mapping-archive >>>';
const MAPPING_MARKER_END = '// <<< nawlny-r8-mapping-archive <<<';

const MAPPING_GRADLE_BLOCK = `${MAPPING_MARKER_START}
tasks.matching { it.name == 'minifyReleaseWithR8' }.configureEach {
    doLast {
        def mappingOutDir = System.getenv('NAWLNY_MAPPING_DIR')
        if (mappingOutDir) {
            def mappingFile = layout.buildDirectory.file('outputs/mapping/release/mapping.txt').get().asFile
            if (mappingFile.exists()) {
                def targetDir = new File(mappingOutDir)
                targetDir.mkdirs()
                copy {
                    from mappingFile
                    into targetDir
                }
            }
        }
    }
}
${MAPPING_MARKER_END}
`;

const PROGUARD_MARKER_START = '# >>> nawlny-stability-rules >>>';
const PROGUARD_MARKER_END = '# <<< nawlny-stability-rules <<<';

const DRIVER_PROGUARD_RULES = `${PROGUARD_MARKER_START}
# Keep HeadlessAppLoader implementations loaded via Class.forName from AndroidManifest meta-data.
# Fixes TaskService.executeTask NullPointerException under R8 minification (Expo SDK 57).
-keep class expo.modules.adapters.react.apploader.RNHeadlessAppLoader { *; }
-keep class * implements expo.modules.apploader.HeadlessAppLoader { *; }
-keep class expo.modules.taskManager.** { *; }
-keep class expo.modules.location.taskConsumers.** { *; }
-keep class com.nawlny.driver.offer.** { *; }
-keepattributes SourceFile,LineNumberTable
${PROGUARD_MARKER_END}
`;

const KEEP_XML_CONTENT = `<?xml version="1.0" encoding="utf-8"?>
<resources xmlns:tools="http://schemas.android.com/tools"
    tools:keep="@raw/nawlny_offer_alert,@drawable/notification_icon" />
`;

function upsertBlock(existing, block) {
  const startIdx = existing.indexOf(PROGUARD_MARKER_START);
  const endIdx = existing.indexOf(PROGUARD_MARKER_END);
  if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
    const afterEnd = endIdx + PROGUARD_MARKER_END.length;
    const before = existing.slice(0, startIdx).replace(/\s*$/, '');
    const after = existing.slice(afterEnd).replace(/^\s*/, '');
    return [before, block.trim(), after].filter(Boolean).join('\n\n') + '\n';
  }
  const trimmed = existing.trimEnd();
  return trimmed ? `${trimmed}\n\n${block}` : block;
}

module.exports = function withStabilityRules(config) {
  config = withAppBuildGradle(config, (modConfig) => {
    if (modConfig.modResults.language !== 'kt') {
      const existing = modConfig.modResults.contents;
      if (!existing.includes(MAPPING_MARKER_START)) {
        modConfig.modResults.contents = `${existing.trimEnd()}\n\n${MAPPING_GRADLE_BLOCK}`;
      }
    }
    return modConfig;
  });

  return withDangerousMod(config, [
    'android',
    async (modConfig) => {
      const appDir = path.join(modConfig.modRequest.platformProjectRoot, 'app');

      // 1. Append idempotent R8/ProGuard keep rules
      const proguardPath = path.join(appDir, 'proguard-rules.pro');
      const existingProguard = fs.existsSync(proguardPath)
        ? fs.readFileSync(proguardPath, 'utf8')
        : '';
      const nextProguard = upsertBlock(existingProguard, DRIVER_PROGUARD_RULES);
      if (nextProguard !== existingProguard) {
        fs.writeFileSync(proguardPath, nextProguard, 'utf8');
      }

      // 2. Keep resources resolved dynamically via resources.getIdentifier()
      const rawDir = path.join(appDir, 'src/main/res/raw');
      fs.mkdirSync(rawDir, { recursive: true });
      const keepXmlPath = path.join(rawDir, 'keep.xml');
      const existingKeep = fs.existsSync(keepXmlPath)
        ? fs.readFileSync(keepXmlPath, 'utf8')
        : '';
      if (existingKeep !== KEEP_XML_CONTENT) {
        fs.writeFileSync(keepXmlPath, KEEP_XML_CONTENT, 'utf8');
      }

      return modConfig;
    },
  ]);
};
