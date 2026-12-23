import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, posix } from 'node:path';
import { createHash } from 'node:crypto';
import { alphabetical, compareCodeUnits } from '../shared/ordering.ts';

const excluded = /^(node_modules|dist|build|out|target|coverage|runs|reports|generated|vendor|tmp|temp|__snapshots__)$/i;
const sensitive = /secret|password|credential|token|private|auth|api[-_]?key|^id_rsa/i;
const source = /\.(?:[cm]?[jt]sx?|py|go|rs|java)$/i;
const config = /^(?:package|tsconfig(?:\.[\w-]+)?)\.json$|\.config\.[cm]?[jt]s$|\.ya?ml$/i;

function discover(root: string, dir = ''): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
    const name = entry.name;
    if (name.startsWith('.') || sensitive.test(name) || entry.isSymbolicLink()) continue;
    const path = posix.join(dir, name);
    if (entry.isDirectory() && !excluded.test(name)) files.push(...discover(root, path));
    if (!entry.isFile() || /\.(min|generated|bundle|d)\.|^pnpm-lock/i.test(name)) continue;
    if (source.test(name) || config.test(name)) files.push(path);
  }
  return files;
}

export function revision(root: string) {
  const digest = createHash('sha256');
  for (const file of discover(root).toSorted(compareCodeUnits)) {
    const path = join(root, file);
    const bytes = statSync(path).size;
    digest.update(JSON.stringify([file, bytes]));
    if (bytes <= 1024 * 1024) digest.update(readFileSync(path));
  }
  return digest.digest('hex');
}

function candidates(root: string, file: string) {
  if (!source.test(file) || statSync(join(root, file)).size > 1024 * 1024) return [];
  const lines = readFileSync(join(root, file), 'utf8').split(/\r?\n/);
  return lines.flatMap((text, index) => {
    const marker = /^\s*(?:\/\/|#)\s*(TODO|FIXME)\b/.exec(text)?.[1];
    return marker ? [{ file, line: index + 1, marker }] : [];
  });
}

export function scout(root: string) {
  if (!root.trim()) throw new TypeError('Repository root required');
  const files = discover(root).toSorted(alphabetical);
  const sources = files.filter(file => source.test(file)).length;
  return { files, sources, configurations: files.length - sources,
    findings: files.flatMap(file => candidates(root, file)) };
}

export function investigate(root: string, handoff: unknown) {
  if (!handoff || typeof handoff !== 'object' || !('findings' in handoff) || !Array.isArray(handoff.findings)) {
    throw new TypeError('Invalid Scout handoff');
  }
  // Only open independently discovered paths, never paths supplied by the caller.
  const current = scout(root);
  const verified = new Map(current.findings.map(item => [JSON.stringify(item), item]));
  const findings = handoff.findings.flatMap((item: unknown) => {
    if (!item || typeof item !== 'object' || !('file' in item) || !('line' in item) || !('marker' in item)
      || typeof item.file !== 'string' || !Number.isSafeInteger(item.line) || Number(item.line) < 1
      || !['FIXME', 'TODO'].includes(String(item.marker))) throw new TypeError('Invalid candidate');
    const match = verified.get(JSON.stringify({ file: item.file, line: item.line, marker: item.marker }));
    if (!match) return [];
    const fileId = createHash('sha256').update(match.file).digest('hex');
    return [{ category: 'maintenance', severity: match.marker === 'FIXME' ? 'medium' : 'low',
      evidence: { fileId, line: match.line, marker: match.marker } }];
  });
  return { sources: current.sources, configurations: current.configurations,
    candidates: handoff.findings.length, findings };
}
