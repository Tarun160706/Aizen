import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statfsSync, unlinkSync, writeFileSync } from 'node:fs';
import { freemem } from 'node:os';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';

async function check(label: string, probe: () => string | Promise<string>, optional = false) {
  try {
    console.log(`OK    ${label}: ${await probe()}`);
  } catch {
    console.log(`${optional ? 'WARN' : 'FAIL'}  ${label}: unavailable or incompatible`);
    if (!optional) process.exitCode = 1;
  }
}

await check(`Node ${process.version} (${process.platform})`, () => {
  const [major = 0, minor = 0] = process.versions.node.split('.').map(Number);
  if (major < 24 || (major === 24 && minor < 13)) throw new Error();
  return 'compatible';
});
for (const suffix of ['-core', '-sdk', '-memory', '']) {
  const name = `@future-agi/omega${suffix}`;
  await check(name, async () => {
    const dir = join('node_modules', name);
    const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
    if (pkg.version !== '1.9.0') throw new Error();
    if (!suffix) {
      if (!existsSync(join(dir, pkg.bin.omega))) throw new Error();
      return `${pkg.version} CLI launcher present`;
    }
    const exports = await import(name);
    if (!Object.keys(exports).length) throw new Error();
    return `${pkg.version} imported`;
  });
}
await check('Git', () => {
  const result = spawnSync('git', ['--version'], { encoding: 'utf8' });
  if (result.status !== 0) throw new Error();
  return result.stdout.trim();
});
await check('Tirion (optional)', () => {
  const windows = process.platform === 'win32';
  if (spawnSync(windows ? 'where.exe' : 'which', ['tirion']).status !== 0) throw new Error();
  return 'on PATH';
}, true);
await check('SQLite', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(':memory:');
  try { db.exec('SELECT 1'); } finally { db.close(); }
  return 'query succeeded';
});
for (const dir of ['.aizen', 'runs']) {
  await check(dir, () => {
    mkdirSync(dir, { recursive: true });
    const probe = join(dir, randomUUID());
    writeFileSync(probe, '', { flag: 'wx' });
    unlinkSync(probe);
    return 'writable';
  });
}
await check('Resources', () => {
  const { bavail, bsize } = statfsSync('.');
  return `${Math.floor(freemem() / 2 ** 20)} MiB free RAM, ${Math.floor(bavail * bsize / 2 ** 20)} MiB free disk`;
});
