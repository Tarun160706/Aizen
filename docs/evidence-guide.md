# Publishing one completed night shift

**Operator procedure for after the engine exits. Do not run during the shift.** Use one private Windows PowerShell 5.1 session at the root of a clean `feature/dashboard` checkout, separate from the original engine checkout. Use Node 24.13+ and Git. Do not use a transcript, shared terminal or cloud-synced folder. The source must be a trusted, ordinary directory, not a junction. Never start, resume or repair the source run here.

## 1. Identify and freeze the inputs

Confirm that the original operator saw the final `COMPLETED` summary and process exit. A timer, screenshot, `PAUSED` checkpoint or stale `RUNNING` report is insufficient. Enter the **source repository root**, not the reports folder. These commands read only the three source files. Keep the originals and any backups private and unchanged.

```powershell
$ErrorActionPreference = 'Stop'
$Id = 'c25f2a8c-3fdd-4323-8731-56c837f258d2'
$Dest = (Get-Location).Path
$Source = (Resolve-Path -LiteralPath (Read-Host 'Completed run repository root')).Path
$Paths = @("runs/nightshift/$Id.jsonl", "reports/nightshift/$Id.json", "reports/nightshift/$Id.md")
function GitOk { git @args; if ($LASTEXITCODE -ne 0) { throw 'Git failed' } }
if ($Source -eq $Dest -or (GitOk rev-parse --show-toplevel).Replace('/','\') -ne $Dest) { throw 'Use a separate repository root' }
if ((GitOk branch --show-current) -ne 'feature/dashboard' -or (GitOk status --porcelain)) { throw 'Wrong branch or dirty tree' }
$Review = Join-Path $Dest ".aizen\review-$Id"
if (Test-Path -LiteralPath $Review) { throw 'Review directory already exists' }
function Get-Digests([string]$Root) {
  foreach ($p in $Paths) { (Get-FileHash -Algorithm SHA256 -LiteralPath (Join-Path $Root $p)).Hash }
}
$Original = @(Get-Digests $Source)
```

## 2. Validate the raw recording before copying

Use Node inside PowerShell to preserve ISO timestamps, UTF-8 and nested JSON. The validator uses the repository's actual summary formatter and dashboard parser. It checks file order **before** the dashboard sorts events. It prints counts, not private task text. If anything fails, stop and investigate privately. Do not sort, fill gaps, append a newline, adjust counters or reconstruct a missing event.

```powershell
$Check = @'
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { summary } from './src/persistence/shift.ts';
import { evidence } from './dashboard/evidence.js';
const [root, id] = process.argv.slice(2);
const ok = (v, why) => { if (!v) throw Error(why); };
const read = (dir, ext) => readFileSync(join(root, dir, 'nightshift', id + ext), 'utf8');
const parse = text => { try { return JSON.parse(text); } catch { throw Error('Invalid JSON'); } };
const s = parse(read('reports', '.json'));
const log = read('runs', '.jsonl');
ok(log.endsWith('\n'), 'Incomplete final record');
const rows = log.split('\n').slice(0, -1).map(parse);
const last = rows.at(-1);
ok(s.id === id && s.status === 'COMPLETED' && s.repairsApplied === false, 'Not a completed proposal-only report');
ok(s.deadline - s.started === 21600000 && s.updated === s.deadline, 'Window mismatch');
ok(rows[0]?.event === 'STARTED' && last?.event === 'COMPLETED', 'Missing boundary');
let previous = s.started, cycles = 0, reserved = 0, gap = 0;
const totals = { processing: 0, monitoring: 0, idle: 0, downtime: 0 };
let activity = 'monitoring';
for (const [i, r] of rows.entries()) {
  const at = Date.parse(r.at);
  ok(r.id === id && Number.isFinite(at) && new Date(at).toISOString() === r.at && at >= previous, 'Timestamp or ID at row ' + (i+1));
  ok((r.event === 'STARTED') === (i === 0) && (r.event === 'COMPLETED') === (r === last), 'Repeated boundary');
  if (r.event === 'REQUEST_RESERVED') reserved++;
  if (r.event === 'SCAN_FINISHED') cycles++;
  ok(r.cycles === cycles && r.reserved === reserved && reserved <= s.limit, 'Counter discontinuity');
  gap = Math.max(gap, at - previous);
  const bucket = r.event === 'RESUMED' ? 'downtime' : activity;
  totals[bucket] += Math.min(at, s.deadline) - Math.min(previous, s.deadline);
  activity = r.activity;
  previous = at;
}
ok(previous >= s.deadline && cycles === s.cycles && reserved === s.reserved, 'Terminal totals');
ok(last.activity === s.activity && last.degraded === s.degraded, 'Terminal state');
ok(Object.keys(totals).every(k => totals[k] === s.ms[k]), 'Activity mismatch');
const md = read('reports', '.md').replaceAll('\r\n', '\n');
ok(md.replace(/ +$/gm, '').includes(summary(s)), 'Markdown summary mismatch');
const tasks = Object.values(s.results);
ok((md.match(/^### /gm) ?? []).length === tasks.length, 'Task count mismatch');
for (const t of tasks) {
  const detail = JSON.stringify({evidence:t.finding.evidence, rootCause:t.investigation?.rootCause,
    proposal:t.plan?.summary, tests:t.plan?.regressionTests, reasons:t.decision?.reasons, error:t.error});
  const heading = [t.id.slice(0,12), t.state, t.decision?.level ?? 'unrated'].join(' \u00b7 ');
  ok(md.includes('### ' + heading + '\n\n    ' + detail), 'Task mismatch');
}
const view = evidence(root, id)();
ok(view.report?.id === id && view.report.status === 'COMPLETED' && view.events.length === rows.length, 'Dashboard rejected evidence');
console.log({events:rows.length, cycles, reserved, wallMs:previous-s.started, largestGapMs:gap, totals});
'@
function Check-Run([string]$Root) {
  $Check | node --input-type=module - $Root $Id
  if ($LASTEXITCODE -ne 0) { throw 'Evidence validation failed' }
}
Check-Run $Source
```

The accounting window must be 21,600,000 ms. The first event may follow initialization slightly; the final bounded operation may drain past the deadline. Inspect the largest gaps, pauses, resumes, failed scans and backoff against the original operator notes. The shift stores SQLite before appending JSONL, so a crash can leave a real discrepancy. **Withhold inconsistent evidence** rather than repairing the story. Timestamps corroborate elapsed wall time, not continuous inference, trustworthy system clocks or independent proof of execution.

## 3. Sanitize only private working copies

```powershell
function Copy-Selected([string]$From, [string]$To) {
  foreach ($p in $Paths) {
    $file = Join-Path $To $p
    if (Test-Path -LiteralPath $file) { throw 'Destination already exists' }
    [void][IO.Directory]::CreateDirectory((Split-Path -Parent $file))
    [IO.File]::Copy((Join-Path $From $p), $file, $false)
  }
}
Copy-Selected $Source $Review
if (Compare-Object $Original @(Get-Digests $Review)) { throw 'Copy mismatch' }
$Review
```

Open **only the review directory** in a trusted offline editor. Read every line, including nested findings, model output, error strings, proposed commands, links and Markdown. Remove credentials, private URLs, emails, user and machine paths, confidential source, customer data and identifiable text. Replace sensitive prose with `[redacted]` consistently in JSON, Markdown and event details. Keep UTF-8 without BOM, JSONL record boundaries and its final newline. In the reviewed Markdown only, trim the generated summary's trailing spaces while keeping each line, and remove surplus blank lines at EOF for Git whitespace checks. Do not use PowerShell 5.1 `>` to serialize files. Never change IDs, event order, timestamps, revisions, decisions, status, measured durations or counters. Preserve field types and required strings. If these constraints conflict with privacy, **do not publish**. Revoke any exposed credentials separately.

```powershell
$Pattern = '(?i)bearer\s+|authorization|password|api[_-]?key|secret|token|-----BEGIN|gh[pousr]_|github_pat_|sk-[\w-]{12}|AKIA[A-Z0-9]{16}|[\w.+-]+@[\w.-]+\.|[a-z]:[\\/]|/(home|Users)/|https?://'
foreach ($p in $Paths) {
  Select-String -LiteralPath (Join-Path $Review $p) -Pattern $Pattern -Encoding UTF8 |
    ForEach-Object { '{0} line {1}: review privately' -f $p,$_.LineNumber }
}
Check-Run $Review
if (Compare-Object $Original @(Get-Digests $Source)) { throw 'Source changed' }
```

The scan is a prompt for manual review, not proof of safety. Compare originals and copies privately side by side; approve only necessary redactions, including the same escaped values in Markdown task details. Do not paste private diffs into a submission. Keep a private record of hashes and review decisions.

## 4. Verify the exact publication layout

Only after review, copy the three sanitized files to the clean destination. They remain ignored until explicitly staged. Do not copy SQLite, `.aizen/`, credentials, private logs or unrelated runs.

```powershell
if ((Read-Host 'Type REVIEWED after private comparison') -cne 'REVIEWED') { throw 'Not approved' }
Copy-Selected $Review $Dest
Check-Run $Dest
$env:AIZEN_EVIDENCE_ROOT = $Dest
$env:AIZEN_RUN_ID = $Id
npm.cmd run dashboard
```

Use a free port 4173 and confirm startup before opening **http://127.0.0.1:4173**. Check Mission Control for `COMPLETED`, Event Timeline for the terminal event and Morning Briefing for matching totals and proposal-only wording. Check exports for leaks. The dashboard may refresh public Sonar data; do not confuse that revision with the recorded shift. Stop this dashboard with Ctrl+C. Continue in the same shell.

## 5. Stage and commit exactly three reviewed files

```powershell
Remove-Item Env:AIZEN_EVIDENCE_ROOT,Env:AIZEN_RUN_ID
if ((GitOk branch --show-current) -ne 'feature/dashboard' -or (GitOk status --porcelain)) { throw 'Unexpected changes' }
if (Compare-Object $Original @(Get-Digests $Source)) { throw 'Source changed' }
foreach ($p in $Paths) {
  if ((Get-FileHash -LiteralPath (Join-Path $Review $p)).Hash -ne (Get-FileHash -LiteralPath (Join-Path $Dest $p)).Hash) { throw 'Reviewed copy changed' }
}
Check-Run $Dest
GitOk add -f -- $Paths[0] $Paths[1] $Paths[2]
$Staged = @(GitOk diff --cached --name-only)
if ($Staged.Count -ne 3 -or (Compare-Object $Paths $Staged)) { throw 'Unexpected staged files' }
GitOk diff --cached --stat
GitOk diff --cached --check
GitOk diff --exit-code --name-only
foreach ($kind in 'GIT_AUTHOR_IDENT','GIT_COMMITTER_IDENT') {
  if ((GitOk var $kind) -notmatch '@users\.noreply\.github\.com>') { throw 'Check Git identity' }
}
if ((Read-Host 'Type COMMIT after inspecting all staged files privately') -cne 'COMMIT') { throw 'Stop before commit' }
GitOk commit -m 'docs: publish reviewed six-hour shift evidence'
GitOk show --stat --oneline HEAD
GitOk status --short --branch
```

`-f` here selects only the three intentionally ignored paths. Never stage the whole ignored directory or disable hooks. If review fails after staging, unstage only these copies with `GitOk restore --staged -- $Paths[0] $Paths[1] $Paths[2]`. Keep raw backups private. A local commit does not authorize a merge or push.
