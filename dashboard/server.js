import { createServer } from 'node:http';
import { resolveExecutable } from '../src/cli/executables.ts';
import { dirname } from 'node:path';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { sonar } from '../src/integrations/sonar/client.ts';
import { clean as sanitize, evidence } from './evidence.js';

function engine(root) {
  const executable = resolveExecutable('git');
  if (!executable) return {};
  const git = (...args) =>
    execFileSync(executable, ['--no-optional-locks', '-c', 'core.fsmonitor=false', '-C', root, ...args], {
      encoding: 'utf8',
      env: { PATH: dirname(executable) },
      shell: false,
      windowsHide: true,
      timeout: 3000,
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  try {
    const head = git('rev-parse', 'HEAD');
    if (/^[a-f0-9]{40}$/.test(head))
      return { head, clean: git('status', '--porcelain', '--untracked-files=normal') === '' };
  } catch {
    /* Missing checkout: do not infer HEAD from the task fingerprint. */
  }
  return {};
}
function qualityCache(root, load) {
  let next = 0,
    cloud,
    failed = false,
    loading = false,
    checkout = {},
    checked = 0;
  return (s) => {
    if (Date.now() >= checked) {
      checkout = engine(root);
      checked = Date.now() + 9000;
    }
    const { head, clean } = checkout;
    if (s && !loading && Date.now() >= next) {
      loading = true;
      load(clean ? head : '')
        .then((data) => {
          cloud = data;
          failed = false;
        })
        .catch(() => {
          failed = true;
        })
        .finally(() => {
          next = Date.now() + 300000;
          loading = false;
        });
    }
    const analysed = cloud?.revision ?? s?.analysed;
    const gate = cloud?.gate ?? s?.sonar;
    const comparable = clean && head === analysed;
    return {
      head,
      clean,
      analysed,
      date: cloud?.date ?? s?.analysisDate,
      issues: cloud?.issues.length ?? s?.issues,
      metrics: cloud?.metrics,
      issueDetails: cloud?.issues.map(({rule,severity,file,line,message})=>({rule:sanitize(rule),severity:sanitize(severity),file:sanitize(file),line,message:sanitize(message)})),
      source: cloud ? 'SonarQube Cloud' : 'Shift report',
      failed,
      loading,
      gate:
        !analysed || !head
          ? 'Unavailable'
          : !comparable
            ? 'Revision mismatch'
            : gate === 'REVISION_MISMATCH'
              ? 'Unverified'
              : (gate ?? 'Unavailable'),
    };
  };
}
const assets = new Map([
  ['/', 'index.html'],
  ['/style.css', 'style.css'],
  ['/polish.css', 'polish.css'],
  ['/voice.js', 'voice.js'],
  ['/app.js', 'app.js'],
  ['/views.js', 'views.js'],
]);
const types = { html: 'text/html', css: 'text/css', js: 'text/javascript' };
export function dashboard(root, id, load = sonar) {
  const snapshot = evidence(root, id),
    quality = qualityCache(root, load);
  return createServer((req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
    );
    const reject = (code) => res.writeHead(code).end();
    if (
      req.headers.host !== `127.0.0.1:${req.socket.localPort}` ||
      req.headers['sec-fetch-site'] === 'cross-site'
    )
      return reject(403);
    if (req.method !== 'GET') return reject(405);
    try {
      const file = assets.get(req.url);
      if (file) {
        res.setHeader('Content-Type', types[file.split('.').pop()] + '; charset=utf-8');
        return res.end(readFileSync(new URL(file, import.meta.url)));
      }
      if (!/^\/api\/(overview|tasks|events|quality|recovery|report)$/.test(req.url)) return reject(404);
      const { report, events, runs, warnings } = snapshot();
      const { tasks = [], ...overview } = report ?? {};
      const routes = {
        overview: report ? overview : null,
        tasks,
        events,
        recovery: runs,
        report: report ?? null,
      };
      const data = req.url === '/api/quality' ? quality(report) : routes[req.url.slice(5)];
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ data, warnings }));
    } catch {
      reject(503);
    }
  });
}
if (import.meta.main) {
  dashboard(process.env.AIZEN_EVIDENCE_ROOT || process.cwd(), process.env.AIZEN_RUN_ID).listen(
    4173,
    '127.0.0.1',
    () => console.log('AIZEN · http://127.0.0.1:4173'),
  );
}
