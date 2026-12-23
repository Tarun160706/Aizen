export const names = [
  'Mission Control',
  'Agent Network',
  'Intelligence',
  'Quality Centre',
  'Recovery Lab',
  'Event Timeline',
  'Morning Briefing',
];
export const esc = (x) =>
  String(x ?? '—')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
const ist = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});
export const time = (x) =>
  x != null && Number.isFinite(+new Date(x)) ? ist.format(new Date(x)) + ' IST' : '—';
export const duration = (n) =>
  [3600, 60, 1]
    .map((d, i) => String(Math.floor(n / 1000 / d) % (i ? 60 : Infinity)).padStart(2, '0'))
    .join(':');
export function clock(s, now = Date.now()) {
  const total = s.deadline - s.started;
  const elapsed = Math.min(total, Math.max(0, (s.status === 'RUNNING' ? now : s.updated) - s.started));
  return { elapsed, left: total - elapsed, percent: (100 * elapsed) / total };
}
export const budget = (x) => (x === 'REQUEST_LIMIT' ? 'Model request budget reached' : x);
const stats = (rows) =>
  `<div class="stats">${rows.map(([k, v]) => `<article><small>${esc(k)}</small><b class="${k === 'Quality gate' ? (v === 'OK' ? 'verified' : 'amber') : ''}">${esc(v)}</b></article>`).join('')}</div>`;
const fields = (rows) =>
  `<dl>${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${Array.isArray(v) ? v.map(esc).join('<br>') : esc(v)}</dd>`).join('')}</dl>`;
const label = (k) => k.replace(/([A-Z])/g, ' $1').replaceAll('_', ' ');
const details = (o) =>
  fields(Object.entries(o).map(([k, v]) => [label(k), k === 'at' ? time(v) : budget(v)]));
const plans = (s) => s.tasks.filter((t) => t.plan).length;
const investigations = (s) => s.tasks.filter((t) => t.investigation).length;
const review = (s) => s.tasks.filter((t) => t.plan?.humanReview || t.state === 'REVIEW_REQUIRED').length;
const proposals = (s) =>
  s.repairsApplied === false
    ? 'Proposals only · no repairs applied'
    : s.repairsApplied
      ? 'Repairs recorded'
      : 'Application status unavailable';
export function mission(s, q, events) {
  const { elapsed, left, percent } = clock(s);
  const total = Object.values(s.ms).reduce((a, b) => a + b, 0);
  let offset = 0;
  const bars = Object.entries(s.ms).map(([k, v]) => {
    const width = total ? (100 * v) / total : 0;
    const rect = `<rect class="${k}" x="${offset}" width="${width}" height="8"/>`;
    offset += width;
    return rect;
  });
  return `<div class="split"><section class="hero"><div class="dial"><svg viewBox="0 0 240 240" aria-hidden="true">
  <defs><linearGradient id="ice"><stop stop-color="#997cff"/><stop offset="1" stop-color="#4ff5ff"/></linearGradient></defs>
  <g fill="none" transform="rotate(-90 120 120)"><circle cx="120" cy="120" r="112" stroke="#48617e" stroke-width="6" pathLength="120" stroke-dasharray=".22 .78"/><circle cx="120" cy="120" r="99" stroke="#1c304a" stroke-width="9"/><circle cx="120" cy="120" r="99" pathLength="100" stroke="url(#ice)" stroke-width="9" stroke-linecap="round" stroke-dasharray="${percent} 100"/><circle cx="120" cy="120" r="85" stroke="#26415b"/></g></svg>
  <div><small>Wall clock</small><strong>${percent.toFixed(1)}%</strong>${duration(elapsed)}</div></div>
  <div><small>Scheduled time left</small><h2>${duration(left)}</h2><p>Started<br>${time(s.started)}</p><p>Deadline<br>${time(s.deadline)}</p></div></section>
  <section><small>Recorded activity</small><h2 class="cyan">${esc(events.at(-1) && Date.parse(events.at(-1).at) >= s.updated ? events.at(-1).activity : s.activity)}</h2><p>Latest checkpoint<br>${time(Math.max(Date.parse(events.at(-1)?.at) || 0, s.updated))}</p>
  ${s.degraded ? `<div class="notice">${esc(budget(s.degraded))}${s.degraded === 'REQUEST_LIMIT' ? '<br>Deterministic monitoring may continue.' : ''}</div>` : esc(proposals(s))}</section></div>
  ${stats([
    ['Completed cycles', s.cycles],
    ['Maintenance findings', s.count],
    ['Repair plans', plans(s)],
    ['Model reservations', `${s.reserved} / ${s.limit}`],
    ['Quality gate', q.gate],
  ])}
  <section><small>Execution distribution · through ${time(s.updated)}</small><svg class="bar" viewBox="0 0 100 8" preserveAspectRatio="none">${bars.join('')}</svg><div class="legend">${Object.entries(
    s.ms,
  )
    .map(([k, v]) => `<div class="${k}"><small>● ${k}</small> ${duration(v)}</div>`)
    .join('')}</div></section>`;
}
export function network(s, index) {
  const nodes = [
    ['Omega Orchestrator', 'Schedules work', 'Shift settings → scan cycles', `${s.cycles} completed cycles`],
    ['Repository Scout', 'Identifies maintenance candidates', 'Source tree → findings', s.count],
    ['SonarQube Scout', 'Checks branch analysis', 'Engine HEAD → gate', s.sonar],
    [
      'Evidence Collection',
      'Collects supporting context',
      'Finding → source references',
      s.tasks.map((t) => t.finding.evidence),
    ],
    ['AI Investigator', 'Assesses causes and uncertainty', 'Context → investigation', investigations(s)],
    ['AI Repair Planner', 'Proposes scoped changes', 'Investigation → plan', plans(s)],
    ['Risk Evaluation', 'Applies review policy', 'Plan → decision', s.tasks.map((t) => t.decision?.level)],
    ['Persistent Queue', 'Stores task outcomes', 'Decisions → persisted states', s.tasks.map((t) => t.state)],
    ['Morning Reporter', 'Summarises the shift', 'Checkpoints → report', time(s.updated)],
  ];
  const positions = [
    [145, 45],
    [420, 45],
    [420, 135],
    [145, 135],
    [145, 225],
    [420, 225],
    [420, 315],
    [145, 315],
    [145, 405],
  ];
  const edges = [
    [0, 1],
    [0, 2],
    [1, 3],
    [2, 3],
    [3, 4],
    [4, 5],
    [5, 6],
    [6, 7],
    [7, 8],
  ].map(([a, b]) => {
    const [x, y] = positions[a],
      [u, v] = positions[b];
    return `<path d="M${x} ${y} C${(x + u) / 2} ${y} ${(x + u) / 2} ${v} ${u} ${v}"/>`;
  });
  const [name, role, flow, proof] = nodes[index];
  return `<div class="split"><section><small>Architecture view · select a component</small><svg class="graph" viewBox="0 0 565 455">${edges.join('')}${nodes.map(([title, desc], i) => `<g tabindex="0" role="button" aria-label="${title}" data-node="${i}" aria-pressed="${index === i}" transform="translate(${positions[i]})"><title>${desc}</title><rect x="-111" y="-27" width="222" height="54" rx="12"/><text text-anchor="middle" y="6">${title}</text></g>`).join('')}</svg></section><section><small>Component 0${index + 1}</small><h2>${name}</h2>${role}<p>${flow}</p>${fields(
    [
      ['Recorded evidence', proof],
      ['Live node state', 'Not recorded'],
    ],
  )}</section></div>`;
}
export function explorer(rows, timeline, filters) {
  const groups = timeline
    ? [
        ['Event', (r) => r.event],
        ['Activity', (r) => r.activity],
      ]
    : [
        ['Risk', (r) => r.decision?.level ?? 'Unrated'],
        ['Status', (r) => r.state],
      ];
  const selectors = groups.map(
    ([title, get], i) =>
      `<select aria-label="${title}" data-filter="${i}"><option value="">All ${title.toLowerCase()}</option>${[...new Set(rows.map(get))].map((x) => `<option ${filters[i] === x ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>`,
  );
  const list = rows.map((r, i) => {
    const values = groups.map(([, get]) => get(r));
    const f = r.finding;
    const summary = timeline
      ? `${time(r.at)} · ${r.event} · cycle ${r.cycles} · ${r.activity} · ${r.reserved} reserved ${budget(r.degraded)}`
      : `${f.confirmed === true ? 'Confirmed' : 'Hypothesis'} · ${f.category ?? 'Finding'} · ${values.join(' / ')}`;
    const body = timeline
      ? details(r)
      : fields([
          ['Task', r.id],
          ['Revision', r.revision],
          ['Error', r.error],
        ]) +
        Object.entries({
          Finding: f,
          'AI assessment': r.investigation,
          'Proposed repair': r.plan,
          'Risk decision': r.decision,
        })
          .map(([title, obj]) => `<h3>${title}</h3>${obj ? details(obj) : 'Not recorded'}`)
          .join('');
    return `<details data-index="${i}" data-a="${esc(values[0])}" data-b="${esc(values[1])}"><summary>${esc(summary)}${timeline ? '' : `<p>${esc(f.evidence)}</p><small>Confidence ${f.confidence == null ? '—' : Math.round(f.confidence * 100) + '%'}</small>`}</summary>${body}</details>`;
  });
  return `<div class="tools"><input id="search" aria-label="Search" placeholder="Search evidence…" value="${esc(filters[2] ?? '')}">${selectors.join('')}${timeline ? `<label><input id="auto" type="checkbox" ${filters[3] ? 'checked' : ''}> Auto-scroll</label>` : ''}</div><p id="matches"></p><div id="list">${list.join('')}</div>`;
}
export function recovery(runs, run, step, playing) {
  const rows = runs[run];
  if (!rows) return '<section>Recorded Recovery Demonstration · No recovery evidence available</section>';
  const title = (r) =>
    r.event === 'RECONCILIATION_REQUIRED'
      ? 'Reconciliation quarantine'
      : r.event === 'COMPLETED_OPERATION_REUSED'
        ? 'Duplicate prevented · operation reused'
        : r.event.replaceAll('_', ' ');
  const row = rows[step];
  const interrupted = rows.slice(0, step + 1).find((r) => r.event === 'PROCESS_INTERRUPTION_OBSERVED');
  const restored = rows.slice(0, step + 1).find((r) => r.event === 'CHECKPOINT_RESTORED');
  const fresh =
    interrupted?.childPid &&
    restored &&
    interrupted.childPid !== restored.pid &&
    interrupted.checkpoint === restored.checkpoint;
  return `<section><small>Recorded Recovery Demonstration</small><p><select id="run" aria-label="Recorded run">${runs.map((log, i) => `<option value="${i}" ${run === i ? 'selected' : ''}>${esc(log[0].runId)} · ${log.some((r) => r.event === 'RECONCILIATION_REQUIRED') ? 'Quarantine' : esc(title(log.at(-1)))}</option>`).join('')}</select></p>
  <div class="tools"><button id="play">${playing ? 'Pause' : 'Replay'}</button><button id="reset">Reset</button><input type="range" aria-label="Replay step" id="step" min="0" max="${rows.length - 1}" value="${step}">${step + 1} / ${rows.length}</div></section>
  <div class="split"><section><small>${time(row.at)}</small><h2>${esc(title(row))}</h2>${fresh ? `<p class="verified">Fresh process restoration · PID ${esc(interrupted.childPid)} → ${restored.pid}</p>` : ''}${details(row)}</section><section class="steps">${rows.map((r, i) => `<button data-step="${i}" aria-current="${step === i}">${i + 1} · ${esc(title(r))} · PID ${r.pid}</button>`).join('')}</section></div>`;
}
export function briefing(s, q, events) {
  const title = 'Good morning, Tarun.\nHere is what happened during your night shift.';
  const status = s.status === 'COMPLETED' ? 'Completed' : `In progress · ${s.status}`;
  const rows = [
    ['Checkpoint', time(s.updated)],
    ['Elapsed at checkpoint', duration(s.updated - s.started)],
    ...Object.entries(s.ms).map(([k, v]) => [k, duration(v)]),
    ['Investigations completed', investigations(s)],
    ['Repair plans generated', plans(s)],
    ['Human review requested', review(s)],
    ['Blocked tasks', s.tasks.filter((t) => t.state === 'BLOCKED').length],
    ['Quality gate', q.gate],
    ['Outstanding issues (analysis)', q.issues],
    [
      'Recorded pauses / resumes',
      events.length
        ? ['PAUSED', 'RESUMED'].map((k) => events.filter((e) => e.event === k).length).join(' / ')
        : 'Unavailable',
    ],
    ['Model reservations', `${s.reserved} / ${s.limit} ${budget(s.degraded)}`],
  ];
  const action =
    [
      q.gate !== 'OK' && 'Verify SonarQube on the engine revision.',
      s.tasks.length && 'Review findings and missing evidence before accepting proposals.',
      s.degraded === 'REQUEST_LIMIT' && 'Review the request budget before the next shift.',
    ]
      .filter(Boolean)
      .join(' ') || 'Review the final checkpoints.';
  const summary = [
    title,
    status,
    proposals(s),
    ...rows.map(([k, v]) => `${k}: ${v ?? '—'}`),
    'Next actions: ' + action,
  ].join('\n\n');
  return {
    summary,
    html: `<section class="brief"><small>${esc(status)}</small><h2>${title.replace('\n', '<br>')}</h2><p>${proposals(s)}</p>${fields(rows)}<h3>Recommended next actions</h3>${action}</section><div class="tools"><button id="print">Print / Save as PDF</button><button id="md">Markdown</button><button id="json">Sanitized JSON</button><button id="copy">Copy summary</button></div>`,
  };
}
export function quality(q) {
  const m = q.metrics ?? {};
  const grade = (x) => ['—', 'A', 'B', 'C', 'D', 'E'][Number(x)] ?? x;
  return (
    `<section><small>Tarun160706_Aizen / main · ${q.source}</small><h2 class="${q.gate === 'OK' ? 'verified' : 'amber'}">${esc(q.gate)}</h2>${q.failed ? 'Cloud refresh unavailable · showing last available evidence' : q.loading ? 'Refreshing cloud analysis…' : ''}${fields(
      [
        ['Engine HEAD', q.head],
        ['Clean checkout', q.clean],
        ['Analysed revision', q.analysed],
        ['Analysis time', time(q.date)],
        ['Remaining issues (analysis)', q.issues],
      ],
    )}</section>` +
    stats([
      ['Security', grade(m.security_rating)],
      ['Reliability', grade(m.reliability_rating)],
      ['Maintainability', grade(m.sqale_rating)],
      ['Lines of code', m.ncloc],
      ['Bugs', m.bugs],
      ['Vulnerabilities', m.vulnerabilities],
      ['Code smells', m.code_smells],
      ['Duplication', m.duplicated_lines_density == null ? null : m.duplicated_lines_density + '%'],
    ])
  );
}
