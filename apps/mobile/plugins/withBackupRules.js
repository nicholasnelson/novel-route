const fs = require('fs');
const path = require('path');
const { AndroidConfig, withAndroidManifest, withDangerousMod } = require('expo/config-plugins');

/**
 * Limits Google's backup (and phone-to-phone transfer) to the app's own database, which expo-sqlite
 * keeps in files/SQLite. Without rules Android takes everything in files/, including Mapbox's map
 * cache, and Google skips the whole backup once that passes 25 MB (docs/backup.md).
 */
const FILES = ['backup_rules.xml', 'data_extraction_rules.xml'];

module.exports = function withBackupRules(config) {
  config = withDangerousMod(config, [
    'android',
    (mod) => {
      const from = path.join(mod.modRequest.projectRoot, 'plugins', 'backup-rules');
      const to = path.join(mod.modRequest.platformProjectRoot, 'app', 'src', 'main', 'res', 'xml');
      fs.mkdirSync(to, { recursive: true });
      for (const file of FILES) fs.copyFileSync(path.join(from, file), path.join(to, file));
      return mod;
    },
  ]);
  return withAndroidManifest(config, (mod) => {
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(mod.modResults);
    app.$['android:fullBackupContent'] = '@xml/backup_rules'; // Android 11 and lower
    app.$['android:dataExtractionRules'] = '@xml/data_extraction_rules'; // Android 12 and higher
    return mod;
  });
};
