import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import semver from 'semver';
import { formatReleaseNotes } from './release-notes.mjs';

const run = (command, ...args) => execFileSync(command, args, { encoding: 'utf8' });
const git = (...args) => run('git', '-c', 'core.autocrlf=false', ...args);
// Keep the source path stable so PUSH_BEFORE can still read pre-rename versions.
const readManifest = (ref) => JSON.parse(git('show', ref + ':cindy-bark/ghost.json'));
const manifest = readManifest('HEAD');
const { id, version } = manifest;
assert.equal(id, 'bark-push');
assert.equal(manifest.githubRelease, 'qsoyq/cindy-bark-plugin');
assert.ok(typeof version === 'string' && version.length <= 32 && semver.valid(version) === version,
  'Use a canonical SemVer, e.g. 1.2.3 or 1.2.3-beta.1');

// Compare the entire push, including pushes with multiple commits.
const before = process.env.PUSH_BEFORE;
let changed = false;
if (before) {
  assert.match(before, /^[0-9a-f]{40}$/);
  // A newly created branch has no previous version to upgrade from.
  if (!/^0+$/.test(before)) {
    const previous = readManifest(before).version;
    const comparison = semver.compare(version, previous);
    assert.ok(comparison >= 0, 'Plugin version went backwards');
    changed = comparison > 0;
    console.log('Plugin version:', previous, '->', version, changed ? '(upgraded)' : '(unchanged)');
  }
}

// Only committed plugin files belong in a release. Reject unexpected file
// types and local configuration, even if someone force-added them to Git.
const entries = git('ls-tree', '-rz', 'HEAD:cindy-bark').split('\0').filter(Boolean);
const names = entries.map((record) => {
  const name = record.slice(record.indexOf('\t') + 1);
  assert.match(record, /^100(?:644|755) blob /, 'Only regular files may be packaged');
  assert.ok(!/(?:^|\/)(?:\.|node_modules\/)|\.cindy$|[\r\n\\]/i.test(name), 'Unsafe package path: ' + name);
  return name;
});
for (const name of ['ghost.json', manifest.entry, manifest.settingsHtml, manifest.node.entry,
  'node/push.cjs', 'history.js', 'settings.js', 'settings.css', ...Object.values(manifest.readme),
  ...Object.values(manifest.locales), ...(manifest.icon ? [manifest.icon] : [])]) {
  assert.ok(names.includes(name), 'Missing plugin file: ' + name);
}
for (const name of Object.values(manifest.locales)) JSON.parse(git('show', 'HEAD:cindy-bark/' + name));

mkdirSync('dist', { recursive: true });
const file = 'dist/' + id + '-' + version + '.cindy';
const date = git('log', '-1', '--format=%cI').trim();
git('archive', '--format=zip', '--mtime=' + date, '--output=' + file, 'HEAD:cindy-bark');
// Cindy Forge writes file entries only, with ghost.json at the archive root.
run('zip', '-qd', file, '*/');
run('unzip', '-tqq', file);
assert.deepEqual(run('unzip', '-Z1', file).trimEnd().split('\n').sort(), names.sort());
assert.deepEqual(JSON.parse(run('unzip', '-p', file, 'ghost.json')), manifest);

const sha256 = createHash('sha256').update(readFileSync(file)).digest('hex');
writeFileSync('dist/notes.md', formatReleaseNotes(manifest, sha256));
console.log(file, sha256);
if (process.env.GITHUB_OUTPUT) {
  appendFileSync(process.env.GITHUB_OUTPUT,
    'version=' + version + '\nchanged=' + changed + '\nsha256=' + sha256 + '\n');
}
