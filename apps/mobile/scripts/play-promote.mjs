#!/usr/bin/env node
// Moves a build that is already on one Google Play track to another track,
// for example from internal testing to open testing (the "beta" track).
// Tracks: internal, alpha (closed testing, no longer used), beta (open testing).
//
// It uses the Play Developer API with a service account key. No packages
// needed: Node's own crypto signs the token.
//
// Key: GOOGLE_PLAY_PROMOTE_KEY is either the path to the JSON key file (an
// Expo "file" environment variable gives a path) or the JSON itself.
//
// Usage:
//   node scripts/play-promote.mjs [--version-code 26] [--from internal] [--to beta] [--dry-run] [--no-notes] [--language en-AU]
//
// Release notes come from release-notes/<version>.txt (the version is read
// from the release's name, such as "29 (1.7.1)") and are sent in the store
// listing's default language (or --language). Without a file it stops, unless the release
// already has notes or --no-notes is given. See release-notes/README.md.
//
// Without --version-code it takes the highest version code in the newest
// release on the --from track. --dry-run checks the change with Google and
// then throws it away, so nothing reaches testers.

import { createSign } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const PACKAGE_NAME = 'app.novelroute';
const API = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${PACKAGE_NAME}`;
const NOTES_DIR = fileURLToPath(new URL('../release-notes/', import.meta.url));
/** Google Play's limit per language. */
const MAX_NOTES = 500;

function parseArgs(argv) {
  const args = { from: 'internal', to: 'beta', dryRun: false, versionCode: undefined, notes: true, language: undefined };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--dry-run') args.dryRun = true;
    else if (a === '--from') args.from = argv[++i];
    else if (a === '--to') args.to = argv[++i];
    else if (a === '--version-code') args.versionCode = argv[++i];
    else if (a === '--no-notes') args.notes = false;
    else if (a === '--language') args.language = argv[++i];
    else throw new Error(`Unknown argument: ${a}`);
  }
  if (args.versionCode === '' || args.versionCode === 'latest') args.versionCode = undefined;
  if (args.versionCode !== undefined && !/^\d+$/.test(String(args.versionCode))) {
    throw new Error(`--version-code must be a number, got "${args.versionCode}"`);
  }
  if (args.from === args.to) throw new Error('--from and --to are the same track');
  return args;
}

function loadKey() {
  const raw = process.env.GOOGLE_PLAY_PROMOTE_KEY;
  if (!raw) throw new Error('GOOGLE_PLAY_PROMOTE_KEY is not set');
  const text = existsSync(raw) ? readFileSync(raw, 'utf8') : raw;
  const key = JSON.parse(text);
  if (!key.client_email || !key.private_key) {
    throw new Error('GOOGLE_PLAY_PROMOTE_KEY is not a service account JSON key');
  }
  return key;
}

const b64url = (data) => Buffer.from(data).toString('base64url');

async function getAccessToken(key) {
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = b64url(
    JSON.stringify({
      iss: key.client_email,
      scope: 'https://www.googleapis.com/auth/androidpublisher',
      aud: 'https://oauth2.googleapis.com/token',
      iat: now,
      exp: now + 600,
    }),
  );
  const signer = createSign('RSA-SHA256');
  signer.update(`${header}.${claims}`);
  const assertion = `${header}.${claims}.${signer.sign(key.private_key, 'base64url')}`;
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
  });
  const body = await res.json();
  if (!res.ok) throw new Error(`Token request failed (${res.status}): ${body.error_description || body.error}`);
  return body.access_token;
}

async function play(token, method, path, body) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  const json = text ? JSON.parse(text) : {};
  if (!res.ok) throw new Error(`${method} ${path} failed (${res.status}): ${json.error?.message || text}`);
  return json;
}

function pickRelease(track, versionCode) {
  const releases = track.releases ?? [];
  if (versionCode !== undefined) {
    const match = releases.find((r) => (r.versionCodes ?? []).includes(String(versionCode)));
    if (!match) throw new Error(`Version code ${versionCode} is not on the ${track.track} track`);
    return { release: match, versionCode: String(versionCode) };
  }
  let best;
  for (const r of releases) {
    for (const vc of r.versionCodes ?? []) {
      if (!best || Number(vc) > Number(best.versionCode)) best = { release: r, versionCode: vc };
    }
  }
  if (!best) throw new Error(`The ${track.track} track has no releases`);
  return best;
}

/** The app version in a release name such as "29 (1.7.1)", or null. */
function versionFromRelease(release) {
  return release.name?.match(/\d+\.\d+\.\d+/)?.[0] ?? null;
}

/** The notes text for a version from release-notes/, or null if there's no file. */
function readNotes(version) {
  const file = `${NOTES_DIR}${version}.txt`;
  if (!existsSync(file)) return null;
  const text = readFileSync(file, 'utf8').trim();
  if (!text) throw new Error(`${file} is empty`);
  if (text.length > MAX_NOTES) throw new Error(`${file} is ${text.length} characters; Google Play allows ${MAX_NOTES}`);
  return text;
}

async function releaseNotesFor(token, editId, release, args) {
  if (!args.notes) return release.releaseNotes;
  const version = versionFromRelease(release);
  const text = version ? readNotes(version) : null;
  if (text) {
    const defaultLanguage = args.language ?? (await play(token, 'GET', `/edits/${editId}/details`)).defaultLanguage;
    if (!defaultLanguage) throw new Error("Couldn't read the store listing's default language: pass --language");
    console.log(`Release notes: release-notes/${version}.txt (${defaultLanguage}).`);
    return [{ language: defaultLanguage, text }];
  }
  if (release.releaseNotes?.length) return release.releaseNotes;
  throw new Error(
    version
      ? `No release notes for ${version}: add apps/mobile/release-notes/${version}.txt, or pass --no-notes`
      : `Couldn't read the version from the release name "${release.name}": pass --no-notes to promote without notes`,
  );
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const token = await getAccessToken(loadKey());
  const edit = await play(token, 'POST', '/edits');
  try {
    const from = await play(token, 'GET', `/edits/${edit.id}/tracks/${args.from}`);
    const { release, versionCode } = pickRelease(from, args.versionCode);
    console.log(`Found ${release.name ?? 'release'} (version code ${versionCode}) on ${args.from}.`);
    const releaseNotes = await releaseNotesFor(token, edit.id, release, args);

    await play(token, 'PUT', `/edits/${edit.id}/tracks/${args.to}`, {
      track: args.to,
      releases: [
        {
          name: release.name,
          versionCodes: [versionCode],
          status: 'completed',
          ...(releaseNotes ? { releaseNotes } : {}),
        },
      ],
    });

    if (args.dryRun) {
      await play(token, 'POST', `/edits/${edit.id}:validate`);
      console.log(`Dry run: Google accepted moving version code ${versionCode} to ${args.to}. Nothing was changed.`);
      await play(token, 'DELETE', `/edits/${edit.id}`);
      return;
    }

    await play(token, 'POST', `/edits/${edit.id}:commit`);
    console.log(`Done: version code ${versionCode} is now on ${args.to}. Google reviews testing-track changes before testers get them.`);
  } catch (err) {
    await play(token, 'DELETE', `/edits/${edit.id}`).catch(() => {});
    throw err;
  }
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
