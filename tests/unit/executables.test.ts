import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chmodSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { gitVersion, resolveExecutable } from '../../src/cli/executables.ts';
import { fixture } from '../fixture.ts';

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
