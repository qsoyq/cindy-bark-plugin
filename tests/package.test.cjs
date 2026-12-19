'use strict';

const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
const test = require('node:test');

test('the first release in the root README links to the manifest version and includes a summary', () => {
  const { version, githubRelease } = JSON.parse(readFileSync('cindy-bark/ghost.json', 'utf8'));
  const readme = readFileSync('README.md', 'utf8');
  const latest = readme.match(/^## 最近更新\r?\n\s*(.*)$/m)?.[1];
  const entry = `- [v${version}](https://github.com/${githubRelease}/releases/tag/v${version}) `;
  assert.ok(latest?.startsWith(entry) && latest.slice(entry.length).trim(),
    `请在根目录 README.md 的「最近更新」顶部按此格式添加一行\n${entry}本版更新摘要`);
});

test('release notes group changes by line and keep the install link and checksum separate', async () => {
  const { formatReleaseNotes } = await import('../scripts/release-notes.mjs');
  const hash = 'a'.repeat(64);
  const render = releaseNotes => formatReleaseNotes({
    version: '1.2.0-beta.1', githubRelease: 'qsoyq/cindy-bark-plugin',
    description: 'Send via Bark. Use version 1.2.0 or later.', releaseNotes
  }, hash);
  const footer = '\n\n### 安装与校验\n\n' +
    '- [安装与使用](https://github.com/qsoyq/cindy-bark-plugin/blob/v1.2.0-beta.1/README.md)\n' +
    '- SHA-256 `' + hash + '`\n';
  assert.equal(render('  测试完成。查看结果。\r\n\r\n- 对话通知。\n * 更新提示。  '),
    '### 更新内容\n\n- 测试完成。查看结果。\n- 对话通知。\n- 更新提示。' + footer);
  assert.equal(render('支持 v1.2.0。访问 https://example.org/help。'),
    '### 更新内容\n\n- 支持 v1.2.0。\n- 访问 https://example.org/help。' + footer);
  for (const empty of [undefined, '  \n']) {
    assert.equal(render(empty),
      '### 更新内容\n\n- Send via Bark.\n- Use version 1.2.0 or later.' + footer);
  }
});

test('package the committed version and compare the whole push', (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'bark-push-test-'));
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
  const current = JSON.parse(readFileSync(manifestPath, 'utf8'));
  writeFileSync(manifestPath, JSON.stringify({ ...current, id: 'cindy-bark', command: 'cindy-bark', name: 'cindy-bark' }));
  const legacy = commit();
  writeFileSync(manifestPath, JSON.stringify(current));
  const start = commit();
  // A new ID alone must never publish. Compare versions even across the rename.
  assert.match(build(legacy), /version=1\.0\.0\nchanged=false/);
  writeFileSync(join(cwd, 'cindy-bark/.env'), 'ignored');
  setVersion('9.9.9');
  assert.match(build(start), /version=1\.0\.0\nchanged=false/);
  rmSync(join(cwd, 'cindy-bark/.env'));

  setVersion('1.0.1-beta.1');
  commit();
  writeFileSync(join(cwd, 'cindy-bark/README.md'), 'Another commit in the same push');
  const beta = commit();
  const output = build(start);
  assert.match(output, /version=1\.0\.1-beta\.1\nchanged=true\nsha256=[0-9a-f]{64}/);
  assert.equal(build(legacy), output);
  const notes = readFileSync(join(cwd, 'dist/notes.md'), 'utf8');
  assert.match(notes, /^### 更新内容\n\n- /);
  assert.ok(notes.includes('/blob/v1.0.1-beta.1/README.md)'));
  assert.ok(notes.endsWith('- SHA-256 `' + output.match(/sha256=([a-f0-9]{64})/)[1] + '`\n'));
  const archive = 'dist/bark-push-1.0.1-beta.1.cindy';
  const names = run('unzip', '-Z1', archive).split('\n').sort();
  assert.deepEqual(names, git('ls-tree', '-r', '--name-only', 'HEAD:cindy-bark').split('\n').sort());
  const packaged = JSON.parse(run('unzip', '-p', archive, 'ghost.json'));
  assert.equal(packaged.id, 'bark-push');
  assert.equal(packaged.command, packaged.id);
  assert.equal(packaged.name, packaged.id);
  for (const locale of Object.values(packaged.locales)) {
    assert.equal(JSON.parse(run('unzip', '-p', archive, locale)).name, packaged.name);
  }
  assert.equal(packaged.version, '1.0.1-beta.1');
  assert.equal(packaged.icon, 'icon.png');
  assert.ok(names.includes(packaged.icon));

  setVersion('1.0.1');
  const stable = commit();
  assert.match(build(beta), /version=1\.0\.1\nchanged=true/);
  assert.match(build(stable), /changed=false/);
  assert.match(build(''), /changed=false/);
  assert.match(build('0'.repeat(40)), /changed=false/);
  for (const invalid of ['1.0.0', 'v1.0.2', '1.0.2\nother=value']) {
    setVersion(invalid);
    commit();
    assert.equal(build(stable, 1), '');
  }
});
