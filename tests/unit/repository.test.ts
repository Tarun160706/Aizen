import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scout, investigate } from '../../src/agents/repository.ts';
import { fixture } from '../fixture.ts';

test('empty repository has no findings', t => {
  const { root } = fixture(t);
  assert.deepEqual(scout(root), { files: [], sources: 0, configurations: 0, findings: [] });
});

test('discovers sources and config but skips generated, hidden and sensitive paths', t => {
  const { root, put } = fixture(t);
  for (const dir of ['node_modules', '.git', '.aizen', 'coverage', 'build', 'dist', 'runs', 'credentials']) {
    put(`${dir}/bad.ts`, '// FIXME');
  }
  for (const file of ['.env.ts', 'secret.yaml', 'a.generated.ts', 'a.min.js', 'package-lock.json']) put(file);
  put('src/index.ts');
  put('package.json');
  assert.deepEqual(scout(root).files, ['package.json', 'src/index.ts']);
});

test('classifies real markers and drops stale evidence', t => {
  const { root, put } = fixture(t);
  put('a.ts', '// TODO later\n// FIXME broken');
  const report = scout(root);
  const result = investigate(root, report);
  assert.deepEqual(result.findings.map(f => [f.category, f.severity, f.evidence.line]),
    [['maintenance', 'low', 1], ['maintenance', 'medium', 2]]);
  put('a.ts');
  assert.deepEqual(investigate(root, report).findings, []);
});

test('invalid inputs are rejected', t => {
  const { root } = fixture(t);
  assert.throws(() => scout(''), TypeError);
  for (const input of [null, {}, { findings: [null] }, { findings: [{ file: 'a', line: -1, marker: 'TODO' }] }]) {
    assert.throws(() => investigate(root, input), TypeError);
  }
});
