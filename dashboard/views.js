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
const stats = (rows) => `<div class="stats">${rows.map(([k,v,page])=>{
  const content=`<small>${esc(k)}</small><b class="${k==='Quality gate' ? v==='OK' ? 'verified' : 'amber' : ''}">${esc(v)}</b>`;
  return page == null ? `<article>${content}</article>` : `<button class="metric" data-page="${page}" title="Open ${names[page]}">${content}</button>`;
}).join('')}</div>`;
const symbols = ['M3 12h5l3-8 4 16 2-8h4','M3 5h7l2 3h9v11H3z','M12 2 3 6v6q1 7 9 10 8-3 9-10V6zM8 12l3 3 5-6','M4 6h16M4 12h16M4 18h10','M10 3a7 7 0 1 0 .1 0M15 15l6 6','M4 20l1-5L17 3l4 4-12 12zM14 6l4 4','M12 3 2 21h20zM12 9v5m0 2v2','M4 4h16v6H4zM4 14h16v6H4zM7 7h2m-2 10h2','M5 2h10l4 4v16H5zM8 9h8M8 13h8M8 17h5'];
const icon=i=>`<svg class="glyph" aria-hidden="true" viewBox="0 0 24 24"><path d="${symbols[i]}"/></svg>`;
const tone=x=>/BLOCK|HIGH|ERROR|FAIL|INTERRUPT|RECONCIL/.test(x) ? 'danger' : /REVIEW|MEDIUM|DEGRADED|WARN/.test(x) ? 'amber' : /LOW|COMPLETED|RESTORED|REUSED|READY/.test(x) ? 'verified' : 'cyan';
const badge=(x,prefix='')=>`<span class="badge ${tone(x)}">${prefix}${esc(x)}</span>`;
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
  const latest=events.at(-1);
  const activity=latest && Date.parse(latest.at)>=s.updated ? latest.activity : s.activity;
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
  <g fill="none" transform="rotate(-90 120 120)"><circle cx="120" cy="120" r="112" stroke="#48617e" stroke-width="6" pathLength="120" stroke-dasharray=".22 .78"/><circle cx="120" cy="120" r="99" stroke="#1c304a" stroke-width="9"/><circle cx="120" cy="120" r="99" pathLength="100" stroke="url(#ice)" stroke-width="9" stroke-linecap="round" stroke-dasharray="${percent} 100"/><circle cx="120" cy="120" r="85" stroke="#26415b"/><circle cx="120" cy="120" r="79" pathLength="60" stroke="#456886" stroke-dasharray=".14 .86" stroke-width="2"/><circle class="tip" transform="rotate(${percent*3.6} 120 120)" cx="219" cy="120" r="5" fill="white" stroke="#54e5fa" stroke-width="2"/></g></svg>
  <div><small>Wall clock</small><strong>${percent.toFixed(1)}%</strong>${duration(elapsed)}</div></div>
  <div><small>Scheduled time left</small><h2>${duration(left)}</h2><p>Started<br>${time(s.started)}</p><p>Deadline<br>${time(s.deadline)}</p></div></section>
  <section><small>Recorded activity</small><h2 class="state ${activity}">${icon(activity==='processing' ? 0 : 3)}${esc(activity)}</h2><small>${activity==='idle' ? 'Waiting · no active processing' : activity==='processing' ? 'Processing at checkpoint' : 'Not active processing'}</small><p>Latest checkpoint<br>${time(Math.max(Date.parse(events.at(-1)?.at) || 0, s.updated))}</p>
  ${s.degraded ? `<div class="notice">${esc(budget(s.degraded))}${s.degraded === 'REQUEST_LIMIT' ? '<br>Deterministic monitoring may continue.' : ''}</div>` : esc(proposals(s))}</section></div>
  ${stats([
    ['Completed cycles', s.cycles,5],
    ['Maintenance findings', s.count,2],
    ['Repair plans', plans(s),2],
    ['Model reservations', `${s.reserved} / ${s.limit}`,5],
    ['Quality gate', q.gate,3],
  ])}
  <section><small>Execution distribution · through ${time(s.updated)}</small><svg class="bar" viewBox="0 0 100 8" preserveAspectRatio="none">${bars.join('')}</svg><div class="legend">${Object.entries(
    s.ms,
  )
    .map(([k, v]) => `<div class="${k}"><small>● ${k==='processing' ? 'Active processing' : k}</small><br>${duration(v)} <small>${total ? (100*v/total).toFixed(1)+'%' : '—'}</small></div>`)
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
    [130,145],[410,55],[410,235],[690,145],
    [690,350],[410,350],[130,350],[130,475],[410,475],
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
    const selected=a===index || b===index;
    const dx=Math.sign(u-x), dy=Math.sign(v-y);
    const path=dx ? `M${x+dx*90} ${y} C${x+dx*150} ${y} ${u-dx*150} ${v} ${u-dx*95} ${v}` : `M${x} ${y+dy*28} V${v-dy*38}`;
    return `<path class="${selected ? 'lit' : ''}" d="${path}" marker-end="url(#${selected ? 'bright' : 'arrow'})"/>`;
  });
  const [name, role, flow, proof] = nodes[index];
  return `<div class="split"><section><small>Architecture view · select a component</small><div class="map"><svg class="graph" viewBox="0 0 820 540"><defs>${['arrow','bright'].map((id,i)=>`<marker id="${id}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><polygon points="0,0 10,5 0,10" fill="${i ? '#5ee8f5' : '#5679ac'}"/></marker>`).join('')}</defs>${edges.join('')}${nodes.map(([title, desc], i) => `<g tabindex="0" role="button" aria-label="${title}" data-node="${i}" aria-pressed="${index === i}" transform="translate(${positions[i]})"><title>${desc}</title><rect x="-90" y="-28" width="180" height="56" rx="28"/><circle cx="-61" r="21"/><path class="symbol" transform="translate(-73 -12)" d="${symbols[i]}"/><text x="-31" y="-3">${title.split(' ').slice(0,-1).join(' ')}<tspan x="-31" dy="19">${title.split(' ').at(-1)}</tspan></text></g>`).join('')}</svg></div></section><section><small>Component 0${index + 1}</small><h2>${name}</h2>${role}<p>${flow}</p>${fields(
    [
      ['Recorded evidence', proof],
      ['Live node state', 'Not recorded'],
    ],
  )}</section></div>`;
}
export function explorer(rows, timeline, filters, discovered) {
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
      ? `${icon(r.event==='HEARTBEAT' ? 0 : r.event==='REQUEST_RESERVED' ? 4 : r.degraded ? 6 : 8)}<small>${time(r.at)}</small> ${badge(r.event)} ${esc(r.activity)} · ${r.reserved} reserved <span class="amber">${esc(budget(r.degraded))}</span>`
      : `${badge(f.confirmed===true ? 'Confirmed' : 'Hypothesis')} ${esc(f.category ?? 'Finding')} ${badge(values[0],'Risk · ')} ${badge(values[1],'Status · ')}`;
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
          .map(([title, obj]) => `<div class="assessment"><h3>${title}</h3>${obj ? details(obj) : 'Not recorded'}</div>`)
          .join('');
    const cycle=timeline ? (['SCAN_STARTED','REQUEST_RESERVED','MODEL_DEGRADED','SCAN_FAILED'].includes(r.event) ? r.cycles+1 : r.cycles) : null;
    const confidence=f?.confidence;
    return `<details data-index="${i}" data-cycle="${cycle}" data-a="${esc(values[0])}" data-b="${esc(values[1])}"><summary>${summary}${timeline ? '' : `<p>${esc(f.evidence)}</p><small>Confidence ${confidence == null ? '—' : Math.round(confidence*100)+'%'}</small> ${confidence==null ? '' : `<progress aria-label="Confidence" value="${confidence}" max="1"></progress>`}`}</summary>${body}</details>`;
  });
  const explanation=!timeline && discovered!=null ? `<p class="context">${esc(discovered)} findings in the latest scan · ${rows.length} persisted task records. These counts measure different things. Each scan counts all candidates, but only selected tasks are stored by fingerprint. Repeat selections update a record. The gap alone does not say which finding was skipped or why.</p>` : '';
  return `${explanation}<div class="tools"><input id="search" aria-label="Search" placeholder="Search evidence…" value="${esc(filters[2] ?? '')}">${selectors.join('')}${timeline ? `<label><input id="auto" type="checkbox" ${filters[3] ? 'checked' : ''}> Auto-scroll</label><label><input id="collapse" type="checkbox" ${filters[4] ? 'checked' : ''}> Collapse heartbeats</label>` : ''}</div><p id="matches"></p><div id="list" class="${timeline ? 'timeline' : 'findings'}">${list.join('')}</div>`;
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
  const stages={RUN_STARTED:'Execution',CHECKPOINT_SAVED:'Checkpoint',PROCESS_INTERRUPTION_OBSERVED:'Interruption',RECOVERY_STARTED:'Recovery',COMPLETED_OPERATION_REUSED:'Reuse',CHECKPOINT_RESTORED:'Restoration',RECONCILIATION_REQUIRED:'Quarantine',RECOVERY_COMPLETED:'Recovered',RUN_COMPLETED:'Complete'};
  const milestones=rows.map((r,i)=>({...r,i})).filter((r,i)=>stages[r.event] && rows.findIndex(x=>x.event===r.event)===i);
  const active=milestones.findLast(r=>r.i<=step);
  const track=milestones.map(r=>`<button data-step="${r.i}" title="${time(r.at)}" class="${r.i<=step ? tone(r.event) : 'future'}" aria-current="${r===active}">${icon(/INTERRUPT|RECONCIL/.test(r.event) ? 6 : /REUSE|RESTORE/.test(r.event) ? 2 : 7)}${stages[r.event]}</button>`).join('');
  return `<section><small>Recorded Recovery Demonstration</small><p><select id="run" aria-label="Recorded run">${runs.map((log, i) => `<option value="${i}" ${run === i ? 'selected' : ''}>${esc(log[0].runId)} · ${log.some((r) => r.event === 'RECONCILIATION_REQUIRED') ? 'Quarantine' : esc(title(log.at(-1)))}</option>`).join('')}</select></p>
  <div class="tools"><button id="play">${playing ? 'Pause' : 'Replay'}</button><button id="reset">Reset</button><input type="range" aria-label="Replay step" id="step" min="0" max="${rows.length - 1}" value="${step}">${step + 1} / ${rows.length}</div><div class="track">${track}</div></section>
  <div class="split"><section><small>${time(row.at)}</small><h2 class="${tone(row.event)}">${esc(title(row))}</h2>${fresh ? `<p class="verified">Fresh process restoration · PID ${esc(interrupted.childPid)} → ${restored.pid}</p>` : ''}${details(row)}</section><section class="steps">${rows.map((r, i) => `<button data-step="${i}" aria-current="${step === i}">${i + 1} · ${esc(title(r))} · PID ${r.pid}</button>`).join('')}</section></div>`;
}
export function briefing(s, q, events) {
  const title = 'Good morning, Tarun.\nHere is what happened during your night shift.';
  const status = { COMPLETED: 'Completed', PAUSED: 'Paused', RUNNING: 'In progress · RUNNING' }[s.status];
  const activityRows = Object.entries(s.ms).map(([k, v]) => [k, duration(v)]);
  const metrics = [
    ['Investigations completed', investigations(s)],
    ['Repair plans generated', plans(s)],
    ['Human review requested', review(s)],
    ['Quality gate', q.gate],
  ];
  const rows = [
    ['Checkpoint', time(s.updated)],
    ['Elapsed at checkpoint', duration(s.updated - s.started)],
    ...activityRows,
    ...metrics,
    ['Blocked tasks', s.tasks.filter((t) => t.state === 'BLOCKED').length],
    ['Outstanding issues (analysis)', q.issues],
    [
      'Recorded pauses / resumes',
      events.length
        ? ['PAUSED', 'RESUMED'].map((k) => events.filter((e) => e.event === k).length).join(' / ')
        : 'Unavailable',
    ],
    ['Model reservations', `${s.reserved} / ${s.limit} ${budget(s.degraded)}`],
  ];
  const blocked = s.tasks.filter(t => t.state === 'BLOCKED');
  const pending = s.tasks.filter(t => t.state === 'BLOCKED' || t.state === 'FAILED' || t.plan?.humanReview || t.state === 'REVIEW_REQUIRED');
  const priority = t => t.state === 'BLOCKED' ? 0 : t.state === 'FAILED' ? 1 : t.decision?.level === 'HIGH_RISK' ? 2 : 3;
  const first = pending.toSorted((a,b) => priority(a) - priority(b))[0];
  const failed = s.tasks.filter(t => t.state === 'FAILED').length;
  const confirmed = s.tasks.filter(t => t.finding.confirmed === true).length;
  const executive = `${s.cycles} cycles recorded. ${investigations(s)} investigations and ${plans(s)} repair plans are on file. ${confirmed} of ${s.tasks.length} task records are marked confirmed. ${proposals(s)}.`;
  const limits = [blocked.length && `${blocked.length} blocked`, failed && `${failed} failed`,
    `${review(s)} requesting human review`, budget(s.degraded), q.failed && 'Cloud refresh unavailable; last known analysis only'].filter(Boolean).join(' · ');
  const actions = [
    (q.gate !== 'OK' || q.failed) && 'Verify the quality gate against the engine revision before approval.',
    first && `Inspect ${first.finding.files?.[0] ?? first.finding.category ?? 'the review queue'}: ${blocked.length ? 'resolve the recorded blockers' : failed ? 'inspect the failure evidence' : 'check the review request'} before proceeding.`,
    q.issues > 0 && `Triage outstanding analysis issues (${q.issues}) in Quality Centre.`,
    plans(s) && 'Validate proposed regression tests and rollback steps before approving changes.',
    s.degraded === 'REQUEST_LIMIT' && 'Review the request budget before the next shift.',
  ].filter(Boolean);
  if (!actions.length) actions.push('Review the latest checkpoint and confirm the next shift schedule.');
  const action = actions.map((a,i)=>`${i+1}. ${a}`).join('\n');
  const summary = [
    title,
    status,
    executive,
    limits,
    ...rows.map(([k, v]) => `${k}: ${v ?? '—'}`),
    'Next actions: ' + action,
  ].join('\n\n');
  return {
    summary,
    speech: `${title} ${status}. ${executive} ${limits}. Quality gate: ${q.gate}. Recommended actions. ${actions.join(' ')}`,
    html: `<div class="tools voice"><span id="voiceState" role="status"></span>${['play','pause','resume','stop'].map(k=>`<button data-voice="${k}">${k}</button>`).join('')}</div>
    <section class="brief"><div class="sunrise"><small>AIZEN / Engineering handover &nbsp; · &nbsp; ${esc(status)}</small><h2>Good morning, Tarun.</h2><b>Here is what happened during your night shift.</b><p>${esc(executive)}</p><small>Checkpoint · ${time(s.updated)}</small></div>
    ${stats(metrics)}
    <div class="evidence-strip"><span>${icon(3)} ${s.count ?? '—'} latest findings</span><span>${icon(7)} ${s.tasks.length} stored records</span><span>${icon(2)} ${confirmed} confirmed</span><span>${icon(6)} ${blocked.length} blocked · ${failed} failed</span></div>
    <div class="handover"><div><h3>Human review · in priority order</h3><ol>${actions.map(a=>`<li>${esc(a)}</li>`).join('')}</ol></div>
    <div><h3>Runtime &amp; limitations</h3><div class="notice">${esc(limits)}</div>${fields([rows[1], ...activityRows, ...rows.slice(-3)])}</div></div></section><div class="tools"><button id="print">Print / Save as PDF</button><button id="md">Markdown</button><button id="json">Sanitized JSON</button><button id="copy">Copy summary</button></div>`,
  };
}
export function quality(q) {
  const m = q.metrics ?? {};
  const grade = (x) => ['—', 'A', 'B', 'C', 'D', 'E'][Number(x)] ?? x;
  const hash=(name,value)=>`<div>${name} ${value ? `<button data-hash="${esc(value)}" title="${esc(value)}" aria-label="Copy ${name}">${esc(value.slice(0,10))} · Copy</button>` : '—'}</div>`;
  const ratings=[['Security',m.security_rating],['Reliability',m.reliability_rating],['Maintainability',m.sqale_rating]].map(([name,value])=>{
    const rank=grade(value);
    const level=['A','B','C','D','E'].indexOf(rank);
    return `<div class="rating ${level<0 ? 'idle' : level===0 ? 'verified' : level<3 ? 'amber' : 'danger'}"><svg viewBox="0 0 90 90"><circle cx="45" cy="45" r="37" stroke="#283a54"/><circle cx="45" cy="45" r="37" pathLength="5" stroke="currentColor" stroke-dasharray="${level<0 ? 0 : 5-level} 5" transform="rotate(-90 45 45)"/><text x="45" y="54" text-anchor="middle">${esc(rank)}</text></svg><small>${name}</small></div>`;
  }).join('');
  const issues=q.issueDetails?.map(i=>`<article>${badge(i.severity)} ${esc(i.rule)}<p>${esc(i.message)}</p><code>${esc(i.file)}${i.line==null ? '' : ':'+esc(i.line)}</code></article>`).join('');
  return (
    `<section><small>Tarun160706_Aizen / main · ${q.source}</small><h2 class="${q.gate === 'OK' ? 'verified' : 'amber'}">${esc(q.gate)}</h2>${q.failed ? 'Cloud refresh unavailable · showing last available evidence' : q.loading ? 'Refreshing cloud analysis…' : ''}${fields(
      [
        ['Clean checkout', q.clean],
        ['Analysis time', time(q.date)],
        ['Remaining issues (analysis)', q.issues],
      ],
    )}<div class="hashes">${hash('Engine HEAD',q.head)}${hash('Analysed revision',q.analysed)}</div><div class="ratings">${ratings}</div></section>` +
    stats([
      ['Lines of code', m.ncloc],
      ['Bugs', m.bugs],
      ['Vulnerabilities', m.vulnerabilities],
      ['Code smells', m.code_smells],
      ['Duplication', m.duplicated_lines_density == null ? null : m.duplicated_lines_density + '%'],
    ]) + `<h3>Remaining issues · analysed revision</h3>${issues || (q.issues===0 ? 'No outstanding issues recorded.' : 'Issue details unavailable.')}`
  );
}
