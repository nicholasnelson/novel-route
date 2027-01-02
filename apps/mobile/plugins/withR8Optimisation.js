const { withAppBuildGradle } = require('expo/config-plugins');

/**
 * Turns on R8's optimisation step in release builds. Expo's template hands R8 Android's old default
 * rules, proguard-android.txt, which contain -dontoptimize: the app gets shrunk and renamed, but not
 * optimised. proguard-android-optimize.txt is the same without that line (docs/release-pipeline.md).
 *
 * Android Gradle plugin 9 drops the old file, so a later Expo template will have this change
 * already. Then this does nothing, and can be deleted.
 */
const OLD = /getDefaultProguardFile\(\s*(['"])proguard-android\.txt\1\s*\)/g;
const OPTIMISING = /getDefaultProguardFile\(\s*(['"])proguard-android-optimize\.txt\1\s*\)/;

function useOptimisingRules(buildGradle) {
  const changed = buildGradle.replace(OLD, 'getDefaultProguardFile("proguard-android-optimize.txt")');
  // Stop the build rather than ship one that quietly isn't optimised.
  if (!OPTIMISING.test(changed)) {
    throw new Error(
      "withR8Optimisation: no default R8 rules file found in android/app/build.gradle. Expo's template has " +
        'probably changed: check how it sets proguardFiles and update plugins/withR8Optimisation.js.'
    );
  }
  return changed;
}

module.exports = function withR8Optimisation(config) {
  return withAppBuildGradle(config, (mod) => {
    if (mod.modResults.language !== 'groovy') {
      throw new Error(`withR8Optimisation: expected a Groovy android/app/build.gradle, got ${mod.modResults.language}.`);
    }
    mod.modResults.contents = useOptimisingRules(mod.modResults.contents);
    return mod;
  });
};
module.exports.useOptimisingRules = useOptimisingRules;
