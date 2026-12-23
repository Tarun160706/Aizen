import { spawnSync } from 'node:child_process';
import { accessSync, constants, lstatSync, realpathSync } from 'node:fs';
import { userInfo } from 'node:os';
import { dirname, isAbsolute, join, relative, sep } from 'node:path';

type Tool = 'git' | 'tirion';

function locations(tool: Tool): string[] {
  if (process.platform === 'win32') {
    const roots = ['C:\\Program Files', 'C:\\Program Files (x86)'];
    if (tool === 'git') return roots.flatMap(root => ['cmd', 'bin'].map(dir => join(root, 'Git', dir, 'git.exe')));
    // Per-user Tirion is detected only, never executed by doctor.
    return [...roots, join(userInfo().homedir, 'AppData', 'Local', 'Programs')]
      .map(root => join(root, 'tirion', 'tirion.exe'));
  }
  return ['/usr/bin', '/usr/local/bin'].map(dir => join(dir, tool));
}

function systemOwned(path: string): boolean {
  // POSIX authorization applies to the executable and every containing directory.
  for (let current = path; ; current = dirname(current)) {
    const stat = lstatSync(current);
    if (stat.uid !== 0 || (stat.mode & 0o022) !== 0 || stat.isSymbolicLink()) return false;
    if (current === dirname(current)) return true;
  }
}

function validFile(path: string): boolean {
  try {
    if (!lstatSync(path).isFile() || realpathSync.native(path) !== path) return false;
    const fromRoot = relative(realpathSync.native(process.cwd()), path);
    if (!isAbsolute(fromRoot) && !fromRoot.startsWith(`..${sep}`)) return false;
    accessSync(path, constants.X_OK);
    return process.platform === 'win32' || systemOwned(path);
  } catch {
    return false;
  }
}

// A supplied subset may narrow the search, but cannot extend the allowlist.
export function resolveExecutable(tool: Tool, candidates?: readonly string[]): string | undefined {
  const allowed = locations(tool);
  return (candidates ?? allowed).find(path => isAbsolute(path) && allowed.includes(path) && validFile(path));
}

export class DiagnosticError extends Error {}

export function isGitVersion(response: string): boolean {
  return /^git version \d[\w.-]*$/.test(response);
}

export function gitVersion(): string {
  const git = resolveExecutable('git');
  if (!git) throw new DiagnosticError('Git not found in an approved system location');
  const result = spawnSync(git, ['--version'], {
    cwd: dirname(git), env: { PATH: dirname(git) }, shell: false, windowsHide: true,
    timeout: 5000, killSignal: 'SIGKILL', maxBuffer: 4096, encoding: 'utf8',
  });
  if (result.error && 'code' in result.error && result.error.code === 'ETIMEDOUT') {
    throw new DiagnosticError('Git version probe timed out');
  }
  if (result.error || result.status !== 0 || !isGitVersion(result.stdout.trim())) {
    throw new DiagnosticError('Git version probe failed or returned an unexpected response');
  }
  return result.stdout.trim();
}
