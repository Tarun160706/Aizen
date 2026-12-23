import { lstatSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { join, posix } from 'node:path';
import { createHash } from 'node:crypto';
import { revision, scout } from './repository.ts';
import { alphabetical } from '../shared/ordering.ts';

export type Candidate = {
  category: string; files: string[]; evidence: string; severity: string;
  confidence: number; verification: string; confirmed: boolean;
};

const protectedName = /secret|password|credential|token|private|auth|api[-_]?key|id_rsa|session|cookie|\.pem|\.key|\.pfx/i;
const excluded = /^(node_modules|dist|build|out|target|coverage|runs|reports|generated|vendor|tmp|temp|__snapshots__)$/i;
const maxBytes = 64 * 1024;
const source = /\.[cm]?[jt]sx?$/i;

function allowed(file: string): boolean {
  if (file.length > 200 || !/^[\p{L}\p{N}_./-]+$/u.test(file)) return false;
  const parts = file.split('/');
  return parts.length <= 12 && parts.every(part => part && !part.startsWith('.') && !part.endsWith('.') &&
    !protectedName.test(part) && !excluded.test(part));
}

// Do not follow even an intermediate symlink or junction, including for an absent link target.
function locate(root: string, file: string): 'absent' | 'file' | 'directory' | 'unsafe' {
  if (!allowed(file)) return 'unsafe';
  let path = root;
  for (const part of file.split('/')) {
    path = join(path, part);
    const stat = lstatSync(path, { throwIfNoEntry: false });
    if (!stat) return 'absent';
    if (stat.isSymbolicLink()) return 'unsafe';
    if (stat.isDirectory()) continue;
    return path === join(root, file) && stat.isFile() && stat.nlink === 1 ? 'file' : 'unsafe';
  }
  return 'directory';
}

function read(root: string, file: string): string {
  if (locate(root, file) !== 'file') return '';
  const path = join(root, file);
  if (lstatSync(path).size > maxBytes) return '';
  const text = readFileSync(path, 'utf8');
  return text.includes('\0') || /-----BEGIN [^-]*PRIVATE KEY/.test(text) ? '' : text;
}

function entries(root: string, dir: string, suffix: RegExp): string[] {
  if (locate(root, dir) !== 'directory') return [];
  return readdirSync(join(root, dir)).filter(name => suffix.test(name) && allowed(name))
    .toSorted(alphabetical).slice(0, 32).map(name => `${dir}/${name}`);
}

function documents(root: string) {
  return ['README.md', ...entries(root, 'docs', /\.md$/i)];
}

export function intelligenceRevision(root: string) {
  const digest = createHash('sha256').update(revision(root));
  for (const file of documents(root)) digest.update(JSON.stringify([file, read(root, file)]));
  return digest.digest('hex');
}

function testFiles(root: string) {
  return ['tests', 'tests/unit', 'tests/integration'].flatMap(dir => entries(root, dir, /\.(test|spec)\.[cm]?[jt]sx?$/i));
}

function confirmed(category: string, file: string, line: number, fact: string, verification: string): Candidate {
  return { category, files: [file], evidence: `${file}:${line} ${fact}`, severity: 'low', confidence: 1,
    verification, confirmed: true };
}

function documentation(root: string): Candidate[] {
  const findings: Candidate[] = [];
  const manifest = read(root, 'package.json');
  let scripts: object | undefined;
  if (manifest) {
    try {
      const data: unknown = JSON.parse(manifest);
      if (data && typeof data === 'object' && 'scripts' in data && data.scripts && typeof data.scripts === 'object') {
        scripts = data.scripts;
      }
    } catch {
      findings.push(confirmed('configuration', 'package.json', 1, 'Manifest is not valid JSON.', 'Parse package.json with JSON.parse.'));
    }
  }
  for (const file of documents(root)) {
    const lines = read(root, file).split(/\r?\n/);
    for (const [index, line] of lines.entries()) {
      if (findings.length >= 32) return findings;
      const cmd = /^\s*npm(?:\.cmd)? run ([\w:-]{1,64})(?:\s|$)/.exec(line)?.[1];
      if (cmd && scripts && !protectedName.test(cmd) && !Object.hasOwn(scripts, cmd)) {
        const item = confirmed('cli-documentation', file, index + 1, `Script ${cmd} is absent from package.json.`,
          'Compare the documented command with manifest scripts.');
        findings.push({ ...item, files: [file, 'package.json'] });
      }
      for (const match of line.matchAll(/\]\(([^\s()#?]{1,200}\.md)(?:#[^\s()]{1,120})?\)/gi)) {
        const href = match[1]!;
        if (href.startsWith('/') || href.includes(':')) continue;
        const target = posix.join(posix.dirname(file), href);
        if (locate(root, target) === 'absent') findings.push(confirmed('documentation-link', file, index + 1,
          `Missing local Markdown target ${target}.`, 'Resolve the link relative to its source document.'));
      }
    }
  }
  return findings;
}

function gapCategory(file: string, line: string) {
  if (file.includes('worker')) return 'worker-lifecycle';
  if (/persistence|recovery|orchestration/.test(file)) return 'recovery-edge';
  if (/TypeError|RangeError/.test(line)) return 'input-validation';
  return 'failure-handling';
}

function failureGaps(root: string, files: string[]): Candidate[] {
  const tests = testFiles(root).map(file => ({ file, text: read(root, file) }));
  const gaps: Candidate[] = [];
  for (const file of files.filter(f => f.startsWith('src/') && source.test(f) && allowed(f)).slice(0, 128)) {
    const related = tests.filter(test => test.text.includes(file.slice(4)));
    if (!related.length) continue;
    for (const [index, line] of read(root, file).split(/\r?\n/).entries()) {
      const guard = /\bthrow new (RangeError|TypeError|Error)\(['"]([\w .-]{4,80})['"]\)/.exec(line);
      if (!guard || related.some(test => test.text.includes(guard[2]!) ||
        (guard[1] !== 'Error' && test.text.includes(guard[1]!)))) continue;
      const category = gapCategory(file, line);
      gaps.push({ category, files: [file, related[0]!.file], severity: 'low', confidence: 0.55, confirmed: false,
        evidence: `${file}:${index + 1} ${guard[1]} branch; no exact error text in ${related.length} related test file(s). Coverage is unknown.`,
        verification: 'Review assertions and exercise this branch in isolation before proposing a regression test.' });
      break; // One review per module, not one task per error message.
    }
  }
  return gaps;
}

// Report inconsistencies for human inspection, never as proof of a missing guard.
function reviewBoundaries(root: string, files: string[]): Candidate[] {
  const reviews: Candidate[] = [];
  for (const file of files.filter(path => path.startsWith('src/') && source.test(path)).slice(0, 128)) {
    const text = read(root, file);
    const lines = text.split(/\r?\n/);
    const input = lines.findIndex(line => /JSON\.parse\(.*(?:stdin|input|argv)/.test(line));
    const catches = lines.filter(line => /\bcatch\b/.test(line));
    const ignored = lines.findIndex(line => /\bcatch\s*\{\s*\}/.test(line));
    const add = (category: string, line: number, fact: string, verification: string) => {
      reviews.push({ category, files: [file], severity: 'low', confidence: 0.5, confirmed: false,
        evidence: `${file}:${line + 1} ${fact}`, verification });
    };
    if (input >= 0 && !/\b(?:validate|safeParse|typeof|instanceof)\b/.test(text)) {
      add('input-validation', input, 'Parsed external JSON without a visible type guard; validation may occur elsewhere.',
        'Check the caller contract and test malformed JSON and incorrect field types.');
    }
    if (ignored >= 0 && catches.length > 1) {
      add('error-consistency', ignored, 'Empty catch alongside other catch handlers; deliberate suppression is possible.',
        'Compare failure paths and verify which errors must propagate.');
    }
  }
  return reviews;
}

function checkedRoot(root: string) {
  if (!root.trim() || !lstatSync(root).isDirectory()) throw new TypeError('Expected a repository directory');
  return realpathSync.native(root);
}

export function discoverTasks(root: string): Candidate[] {
  const dir = checkedRoot(root);
  const report = scout(dir);
  const markers = report.findings.filter(item => allowed(item.file) && !item.file.startsWith('tests/'))
    .slice(0, 32).map(item => confirmed('maintenance-marker', item.file, item.line,
      `Explicit ${item.marker} comment, not a verified defect.`, 'Review the marker against the current implementation.'));
  const all = [...documentation(dir), ...markers, ...failureGaps(dir, report.files), ...reviewBoundaries(dir, report.files)];
  return [...new Map(all.map(item => [item.evidence, item])).values()].slice(0, 64);
}

// Only the last local-part character and first eligible domain dot matter for a substring test.
const confidential = /password|passwd|secret|credential|token|api[-_]?key|authorization|bearer|process\.env|-----BEGIN|https?:\/\/|[\w.+-]@[\w.-][\w-]*\.|[A-Z]:\\|[\w+/=-]{32}|(?:sk-|gh[opsu]_|AKIA)[\w-]{8}/i;
const instruction = /ignore (?:all |the )?(?:above|earlier|previous)|system prompt|developer message|<\/?(?:system|assistant|tool)>/i;

function excerpt(root: string, file: string, line: number, budget: number) {
  const text = read(root, file);
  if (!text) return '';
  const lines = text.split(/\r?\n/);
  const start = Math.max(0, Math.min(line, lines.length) - 8);
  const selected = lines.slice(start, start + 25).map((raw, offset) => {
    const safe = raw.length > 400 || confidential.test(raw) || instruction.test(raw) ? '[redacted]' : raw.slice(0, 220);
    return `${start + offset + 1}: ${safe}`;
  });
  return `${file}\n${selected.join('\n')}`.slice(0, budget);
}

// Strings are untrusted evidence, not prompt instructions. Never use a candidate as an arbitrary file reader.
export function collectContext(root: string, candidate: Candidate): { code: string; tests: string; docs: string } {
  const dir = checkedRoot(root);
  const files = candidate.files.slice(0, 4).filter(file => allowed(file) && locate(dir, file) === 'file');
  if (!files.length) return { code: '', tests: '', docs: '' };
  const primary = files[0]!;
  const line = Number(/:(\d{1,6})\b/.exec(candidate.evidence)?.[1] ?? 1);
  const code = files.filter(f => (source.test(f) && !f.startsWith('tests/')) || ['package.json', 'tsconfig.json'].includes(f));
  const tests = files.filter(f => f.startsWith('tests/') && source.test(f));
  const docs = files.filter(f => f.endsWith('.md'));
  const module = primary.replace(/^src\//, '');
  if (!tests.length && source.test(primary)) {
    const related = testFiles(dir).find(f => read(dir, f).includes(module));
    if (related) tests.push(related);
  }
  if (!docs.length) {
    const topic = posix.basename(primary).split('.')[0]!.toLowerCase();
    const related = documents(dir).find(f => read(dir, f).toLowerCase().includes(topic));
    docs.push(related ?? 'README.md');
  }
  function snippets(paths: string[], budget: number) {
    return paths.slice(0, 2).map(file => excerpt(dir, file, file === primary ? line : 1, budget))
      .filter(Boolean).join('\n').slice(0, budget);
  }
  return { code: snippets(code, 2400), tests: snippets(tests, 1600), docs: snippets(docs, 1000) };
}
