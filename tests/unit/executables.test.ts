import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chmodSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { gitVersion, isGitVersion, resolveExecutable } from '../../src/cli/executables.ts';
import { fixture } from '../fixture.ts';

test('Git versions accept a required digit and supported release suffixes', () => {
  for (const version of ['1', '12.3.4', '2.53.0.windows.1', '2.45.0-rc_1']) {
    assert.ok(isGitVersion(`git version ${version}`));
  }
});

test('Git versions reject malformed prefixes, missing digits and extra output', () => {
  for (const response of ['', 'git version ', 'git version v2', 'Git version 2', 'git version 2!',
    'git version 2 extra', 'git version 2\nother output']) {
    assert.equal(isGitVersion(response), false);
  }
});

test('Git versions reject a long digit run with an invalid final character', () => {
  assert.equal(isGitVersion(`git version ${'9'.repeat(100_000)}!`), false);
});

test('missing, relative and unexpected executable candidates are rejected without running them', t => {
  const { root, put } = fixture(t);
  for (const tool of ['git', 'tirion'] as const) {
    const name = process.platform === 'win32' ? `${tool}.exe` : tool;
    put(name, 'not an executable');
    const path = join(root, name);
    chmodSync(path, 0o755);
    assert.equal(resolveExecutable(tool, []), undefined);
    assert.equal(resolveExecutable(tool, [name, `./${name}`, path, process.execPath]), undefined);
  }
});

test('approved system Git is independent of cwd and inherited PATH; Tirion is detection only', t => {
  const { root } = fixture(t);
  const git = resolveExecutable('git');
  assert.ok(git && isAbsolute(git));
  const tirion = resolveExecutable('tirion');
  const original = process.cwd();
  const previous = process.env.PATH;
  try {
    process.chdir(root);
    process.env.PATH = root;
    assert.equal(resolveExecutable('git'), git);
    assert.equal(resolveExecutable('tirion'), tirion);
    assert.match(gitVersion(), /^git version \d/);
  } finally {
    process.chdir(original);
    if (previous === undefined) delete process.env.PATH;
    else process.env.PATH = previous;
  }
});
