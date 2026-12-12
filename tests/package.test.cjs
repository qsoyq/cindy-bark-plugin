'use strict';

const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
const test = require('node:test');

test('package the committed version and compare the whole push', (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'cindy-bark-test-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const run = (command, ...args) => execFileSync(command, args, { cwd, encoding: 'utf8' }).trim();
  const git = (...args) => run('git', ...args);
  const commit = () => {
    git('add', 'cindy-bark');
    git('-c', 'user.name=CI', '-c', 'user.email=ci@example.org', '-c', 'commit.gpgsign=false',
      'commit', '-qm', 'Test plugin');
    return git('rev-parse', 'HEAD');
  };
  const manifestPath = join(cwd, 'cindy-bark/ghost.json');
  function setVersion(version) {
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    writeFileSync(manifestPath, JSON.stringify({ ...manifest, version }));
  }
  function build(before, expected = 0) {
    const output = join(cwd, 'outputs');
    writeFileSync(output, '');
    const result = spawnSync(process.execPath, [resolve('scripts/package.mjs')], {
      cwd, encoding: 'utf8', env: { ...process.env, PUSH_BEFORE: before, GITHUB_OUTPUT: output }
    });
    assert.equal(result.status, expected, result.stderr);
    return readFileSync(output, 'utf8');
  }

  git('init', '-q');
  cpSync('cindy-bark', join(cwd, 'cindy-bark'), {
    recursive: true, filter: (file) => !file.endsWith('.cindy')
  });
  setVersion('1.0.0');
  const start = commit();
  writeFileSync(join(cwd, 'cindy-bark/.env'), 'ignored');
  setVersion('9.9.9');
  assert.match(build(start), /version=1\.0\.0\nchanged=false/);
  rmSync(join(cwd, 'cindy-bark/.env'));

  setVersion('1.0.1-beta.1');
  commit();
  writeFileSync(join(cwd, 'cindy-bark/README.md'), 'Another commit in the same push');
  const beta = commit();
  assert.match(build(start), /version=1\.0\.1-beta\.1\nchanged=true\nsha256=[0-9a-f]{64}/);
  const archive = 'dist/cindy-bark-1.0.1-beta.1.cindy';
  const names = run('unzip', '-Z1', archive).split('\n').sort();
  assert.deepEqual(names, git('ls-tree', '-r', '--name-only', 'HEAD:cindy-bark').split('\n').sort());
  assert.equal(JSON.parse(run('unzip', '-p', archive, 'ghost.json')).version, '1.0.1-beta.1');

  setVersion('1.0.1');
  const stable = commit();
  assert.match(build(beta), /version=1\.0\.1\nchanged=true/);
  assert.match(build(stable), /changed=false/);
  for (const invalid of ['1.0.0', 'v1.0.2', '1.0.2\nother=value']) {
    setVersion(invalid);
    commit();
    assert.equal(build(stable, 1), '');
  }
});
