import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compileModsAsync, withStaticPlugin } from 'expo/config-plugins';

const projectRoot = join(__dirname, '..', '..');
const appJson = JSON.parse(readFileSync(join(projectRoot, 'app.json'), 'utf8'));
const PLUGIN = './plugins/withBackupRules';

/** The app's config with only this plugin, loaded by path as Expo loads it from app.json. */
function configWithPlugin(): any {
  const { name, slug, android } = appJson.expo;
  return withStaticPlugin({ name, slug, android, _internal: { projectRoot } } as any, {
    plugin: PLUGIN,
    projectRoot,
  } as any);
}

describe('withBackupRules', () => {
  it('is used by the app, which leaves backup on', () => {
    expect(appJson.expo.plugins).toContain(PLUGIN);
    expect(appJson.expo.android.allowBackup).not.toBe(false);
  });

  it('points the manifest at both rule files', async () => {
    const config: any = await compileModsAsync(configWithPlugin(), { projectRoot, platforms: ['android'], introspect: true });
    const app = config._internal.modResults.android.manifest.manifest.application[0].$;
    expect(app['android:fullBackupContent']).toBe('@xml/backup_rules');
    expect(app['android:dataExtractionRules']).toBe('@xml/data_extraction_rules');
  });

  it('copies the rule files into the Android project', async () => {
    const platformProjectRoot = mkdtempSync(join(tmpdir(), 'backup-rules-'));
    try {
      const config = configWithPlugin();
      await config.mods.android.dangerous({ ...config, modResults: {}, modRequest: { projectRoot, platformProjectRoot, platform: 'android', modName: 'dangerous' } });
      const xml = join(platformProjectRoot, 'app', 'src', 'main', 'res', 'xml');
      expect(existsSync(xml)).toBe(true);
      expect(readdirSync(xml).sort()).toEqual(['backup_rules.xml', 'data_extraction_rules.xml']);
    } finally {
      rmSync(platformProjectRoot, { recursive: true, force: true });
    }
  });

  it('includes only the database folder, in every kind of backup', () => {
    const read = (file: string) => readFileSync(join(projectRoot, 'plugins', 'backup-rules', file), 'utf8');
    const rules = (xml: string) => xml.match(/<(include|exclude)[^>]*>/g);
    const database = '<include domain="file" path="SQLite/"/>';
    expect(rules(read('backup_rules.xml'))).toEqual([database]);
    const modern = read('data_extraction_rules.xml');
    for (const section of ['cloud-backup', 'device-transfer']) {
      expect(rules(modern.split(`<${section}>`)[1].split(`</${section}>`)[0])).toEqual([database]);
    }
  });
});
