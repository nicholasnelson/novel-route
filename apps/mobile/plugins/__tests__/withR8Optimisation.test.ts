import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { withStaticPlugin } from 'expo/config-plugins';

const projectRoot = join(__dirname, '..', '..');
const { expo } = JSON.parse(readFileSync(join(projectRoot, 'app.json'), 'utf8'));
const PLUGIN = './plugins/withR8Optimisation';

/** The build file prebuild starts from: the template that ships inside the installed expo package. */
function templateBuildGradle(): string {
  const expoDir = dirname(require.resolve('expo/package.json'));
  // Run in the package's folder: tar on Windows can read "C:" in a path as a host name.
  return execFileSync('tar', ['-xzOf', 'template.tgz', 'package/android/app/build.gradle'], { cwd: expoDir, encoding: 'utf8' });
}

/** Runs the plugin on a build file, loaded by path as Expo loads it from app.json. */
async function apply(contents: string, language = 'groovy'): Promise<string> {
  const { name, slug, android } = expo;
  const config: any = withStaticPlugin({ name, slug, android, _internal: { projectRoot } } as any, {
    plugin: PLUGIN,
    projectRoot,
  } as any);
  const result = await config.mods.android.appBuildGradle({
    ...config,
    modResults: { language, contents, path: 'build.gradle' },
    modRequest: { projectRoot, platform: 'android', modName: 'appBuildGradle' },
  });
  return result.modResults.contents;
}

/** The release build type's proguardFiles line. */
const proguardFiles = (gradle: string) => gradle.match(/^\s*proguardFiles .*$/gm)?.map((line) => line.trim());

describe('withR8Optimisation', () => {
  it('is used by the app, which shrinks its release builds', () => {
    expect(expo.plugins).toContain(PLUGIN);
    const [, options] = expo.plugins.find((plugin: any) => plugin[0] === 'expo-build-properties');
    expect(options.android.enableMinifyInReleaseBuilds).toBe(true);
  });

  it("switches the installed Expo version's own template to the optimising rules", async () => {
    const before = templateBuildGradle();
    const after = await apply(before);
    expect(proguardFiles(after)).toEqual(['proguardFiles getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro"']);
    // Nothing else in the file changes.
    expect(after.replace('proguard-android-optimize.txt', 'proguard-android.txt')).toBe(before);
  });

  it('leaves a build file alone that already has them', async () => {
    const gradle = "proguardFiles getDefaultProguardFile('proguard-android-optimize.txt'), 'proguard-rules.pro'";
    expect(await apply(gradle)).toBe(gradle);
  });

  it('stops the build when it finds neither file, or a Kotlin build file', async () => {
    await expect(apply('proguardFiles "proguard-rules.pro"')).rejects.toThrow('withR8Optimisation');
    await expect(apply('getDefaultProguardFile("proguard-android.txt")', 'kt')).rejects.toThrow('Groovy');
  });
});
