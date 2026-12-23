import { setTimeout as sleep } from 'node:timers/promises';

export type SonarReport = {
  gate: string;
  revision: string;
  date: string;
  metrics: Record<string, string>;
  issues: Array<{ key: string; rule: string; severity: string; file: string; line: number | null; message: string }>;
};

const project = 'Tarun160706_Aizen';
const metrics = ['ncloc', 'bugs', 'vulnerabilities', 'code_smells', 'coverage', 'duplicated_lines_density',
  'reliability_rating', 'security_rating', 'sqale_rating'];
const pageSize = 100;
const maxAttempts = 3;
const maxBytes = 2 * 1024 * 1024;

type Failure = 'INVALID_RESPONSE' | 'NETWORK' | 'TIMEOUT' | 'RATE_LIMITED' | 'ACCESS_DENIED' |
  'NOT_FOUND' | 'HTTP' | 'UNAVAILABLE' | 'ANALYSIS_CHANGED' | 'UNKNOWN_REVISION' | 'ISSUE_LIMIT';

export class SonarError extends Error {
  readonly code: string;
  constructor(reason: Failure) {
    super(`SONAR_${reason}`);
    this.code = this.message;
  }
}

function valid(condition: unknown): asserts condition {
  if (!condition) throw new SonarError('INVALID_RESPONSE');
}

function object(value: unknown): Record<string, unknown> {
  valid(typeof value === 'object' && value !== null && !Array.isArray(value));
  return value as Record<string, unknown>;
}

function text(value: unknown): string {
  valid(typeof value === 'string' && value.trim() && value.length <= 4096 && !/\p{Cc}/u.test(value));
  return value;
}

async function decode(response: Response) {
  valid(response.body);
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      valid(size <= maxBytes);
      chunks.push(chunk.value);
    }
  } finally { await reader.cancel().catch(() => undefined); }
  try { return object(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
  catch { throw new SonarError('INVALID_RESPONSE'); }
}

function httpFailure(status: number): Failure {
  if (status === 429) return 'RATE_LIMITED';
  if (status === 401 || status === 403) return 'ACCESS_DENIED';
  if (status === 404) return 'NOT_FOUND';
  if (status === 408) return 'TIMEOUT';
  return status >= 500 ? 'UNAVAILABLE' : 'HTTP';
}

function backoff(attempt: number, retryAfter: string | null) {
  const base = 250 * 2 ** attempt;
  if (!retryAfter) return base;
  const ms = /^\d+$/.test(retryAfter) ? Number(retryAfter) * 1000 : Date.parse(retryAfter) - Date.now();
  return Number.isNaN(ms) ? base : Math.max(base, ms);
}

type Get = (endpoint: string, params: Record<string, string>) => Promise<Record<string, unknown>>;

function client(request: typeof fetch, wait: (ms: number) => Promise<void>): Get {
  return async (endpoint, params) => {
    const url = new URL(`https://sonarcloud.io/api/${endpoint}`);
    url.search = new URLSearchParams({ ...params, branch: 'main' }).toString();
    for (let attempt = 0; ; attempt++) {
      const signal = AbortSignal.timeout(8000);
      let reason: Failure;
      let retryAfter: string | null = null;
      try {
        const response = await request(url, { signal, redirect: 'error', credentials: 'omit' });
        if (response.ok) return await decode(response);
        await response.body?.cancel();
        reason = httpFailure(response.status);
        retryAfter = response.headers.get('retry-after');
      } catch (error) {
        if (error instanceof SonarError) throw error;
        reason = signal.aborted || (error instanceof Error && error.name === 'TimeoutError') ? 'TIMEOUT' : 'NETWORK';
      }
      const delay = backoff(attempt, retryAfter);
      const transient = ['NETWORK', 'TIMEOUT', 'UNAVAILABLE', 'RATE_LIMITED'].includes(reason);
      // Do not retry earlier than the server requests, or hold the pilot for an unbounded wait.
      if (!transient || attempt + 1 >= maxAttempts || delay > 5000) throw new SonarError(reason);
      await wait(delay);
    }
  };
}

async function latest(get: Get) {
  const { analyses } = await get('project_analyses/search', { project, ps: '1' });
  valid(Array.isArray(analyses));
  if (!analyses.length) throw new SonarError('UNKNOWN_REVISION');
  const { key, date, revision } = object(analyses[0]);
  if (typeof revision !== 'string' || !/^[a-f0-9]{40}$/.test(revision)) throw new SonarError('UNKNOWN_REVISION');
  valid(Number.isFinite(Date.parse(text(date))));
  return { key: text(key), date: text(date), revision };
}

function parseIssue(value: unknown): SonarReport['issues'][number] {
  const item = object(value);
  const component = text(item.component);
  valid(component.startsWith(`${project}:`));
  const file = component.slice(project.length + 1);
  valid(!file.includes('\\') && !file.includes(':') && file.split('/').every(s => s && s !== '.' && s !== '..'));
  const line = item.line ?? null;
  valid(line === null || (typeof line === 'number' && Number.isSafeInteger(line) && line > 0));
  return { key: text(item.key), rule: text(item.rule), severity: text(item.severity), file, line, message: text(item.message) };
}

async function unresolved(get: Get) {
  const results: SonarReport['issues'] = [];
  const keys = new Set<string>();
  let total: number | undefined;
  for (let p = 1; ; p++) {
    const { paging, issues } = await get('issues/search', {
      componentKeys: project, resolved: 'false', p: String(p), ps: String(pageSize),
    });
    const page = object(paging);
    valid(page.pageIndex === p && page.pageSize === pageSize && Array.isArray(issues));
    valid(typeof page.total === 'number' && Number.isSafeInteger(page.total) && page.total >= 0);
    if (page.total > 10_000) throw new SonarError('ISSUE_LIMIT');
    total ??= page.total;
    valid(total === page.total && issues.length === Math.min(pageSize, total - results.length));
    for (const row of issues) {
      const issue = parseIssue(row);
      valid(!keys.has(issue.key));
      keys.add(issue.key);
      results.push(issue);
    }
    if (results.length === total) return results;
  }
}

async function measures(get: Get) {
  const response = await get('measures/component', { component: project, metricKeys: metrics.join(',') });
  const component = object(response.component);
  valid(component.key === project && Array.isArray(component.measures));
  const values: Record<string, string> = {};
  for (const row of component.measures) {
    const { metric, value } = object(row);
    const name = text(metric);
    valid(metrics.includes(name) && !Object.hasOwn(values, name) && Number.isFinite(Number(text(value))));
    values[name] = text(value);
  }
  return values;
}

export async function sonar(head: string, request: typeof fetch = fetch,
  wait: (ms: number) => Promise<void> = sleep): Promise<SonarReport> {
  const get = client(request, wait);
  const first = await latest(get);
  const issues = await unresolved(get);
  const values = await measures(get);
  const response = await get('qualitygates/project_status', { projectKey: project });
  const status = text(object(response.projectStatus).status);
  valid(['OK', 'ERROR', 'WARN', 'NONE'].includes(status));
  // Branch-level APIs are not atomic. Reject a gate spanning two different analyses.
  const last = await latest(get);
  if (first.key !== last.key || first.revision !== last.revision) throw new SonarError('ANALYSIS_CHANGED');
  const gate = first.revision === head ? status : 'REVISION_MISMATCH';
  return { gate, revision: first.revision, date: first.date, metrics: values, issues };
}
