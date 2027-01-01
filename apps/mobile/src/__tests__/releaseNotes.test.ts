import { existsSync, readdirSync, readFileSync } from 'fs';
import { join } from 'path';

// Every release carries notes (docs/release-pipeline.md): scripts/play-promote.mjs sends
// release-notes/<version>.txt, and Google Play allows 500 characters per language.
const root = join(__dirname, '..', '..');
const dir = join(root, 'release-notes');
const version: string = JSON.parse(readFileSync(join(root, 'app.json'), 'utf8')).expo.version;

describe('release notes', () => {
  it('exist for the version in app.json', () => {
    expect(existsSync(join(dir, `${version}.txt`))).toBe(true);
  });

  it.each(readdirSync(dir).filter((f) => f.endsWith('.txt')))('%s is named after a version and fits Google Play', (file) => {
    expect(file).toMatch(/^\d+\.\d+\.\d+\.txt$/);
    const text = readFileSync(join(dir, file), 'utf8').trim();
    expect(text.length).toBeGreaterThan(0);
    expect(text.length).toBeLessThanOrEqual(500);
  });
});
