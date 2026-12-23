import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { TestContext } from 'node:test';

export function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'aizen-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  function put(name: string, text = '') {
    const file = join(root, name);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
  }
  return { root, put };
}
