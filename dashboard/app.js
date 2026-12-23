import { names, mission, network, explorer, quality, recovery, briefing, time } from './views.js';
import { narration } from './voice.js';
const $ = (selector) => document.querySelector(selector);
let speech = '';
const voice = narration(window, state => {
  if (!$('#voiceState')) return;
  $('#voiceState').textContent = ({idle:'Local voice · ready',playing:'Reading snapshot',paused:'Paused',failed:'Playback failed · read below',unavailable:'No local English voice · text only'})[state];
  for (const b of document.querySelectorAll('[data-voice]')) {
    b.disabled = !({play:['idle','failed'],pause:['playing'],resume:['paused'],stop:['playing','paused']})[b.dataset.voice].includes(state);
  }
});
const paths = [
  'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  'M9 3h6v5H9zM2 16h6v5H2zM16 16h6v5h-6zM12 8v4H5v4m7-4h7v4',
  'M10 3a7 7 0 1 0 .1 0M15 15l6 6M7 10h6m-3-3v6',
  'M12 2 3 6v6q1 7 9 10 8-3 9-10V6zM8 12l3 3 5-6',
  'M4 11a8 8 0 1 1 2 7M4 4v7h7M12 7v6l4 2',
  'M2 12h5l3-8 4 16 3-8h5',
  'M5 2h10l4 4v16H5zM8 9h8M8 13h8M8 17h5',
];
$('nav').innerHTML = names
  .map(
    (name, i) =>
      `<button title="${name}" aria-label="${name}" data-page="${i}"><svg viewBox="0 0 24 24"><path d="${paths[i]}"/></svg><span>0${i + 1} &nbsp; ${name}</span></button>`,
  )
  .join('');
let page = 0,
  node = 0,
  run = 0,
  step = 0,
  playing = false,
  demo = false,
  s,
  q,
  events = [],
  runs = [],
  summary = '',
  busy = false;
const filters = { 2: [], 5: [] },
  tour = names.map((_, index) => index);
const guide = [
  'Compare wall time and active processing',
  'Select a workflow component',
  'Inspect a finding and its proposed repair',
  'Compare analysed revision with HEAD',
  'Replay the historical process log',
  'Follow each scan cycle and its checkpoints',
  'Review next actions and export',
];
function filter() {
  const f = filters[page];
  let count = 0, cycle, folded=0;
  document.querySelectorAll('.cycle').forEach(el=>el.remove());
  for (const d of document.querySelectorAll('details')) {
    d.hidden = Boolean(
      (f[0] && f[0] !== d.dataset.a) ||
        (f[1] && f[1] !== d.dataset.b) ||
        !d.textContent.toLowerCase().includes((f[2] ?? '').toLowerCase()),
    );
    if (d.hidden) continue;
    if (page===5 && f[4] && d.dataset.a==='HEARTBEAT') {d.hidden=true; folded++; continue;}
    if (page===5 && cycle!==d.dataset.cycle) {
      cycle=d.dataset.cycle;
      const heading=document.createElement('h3');
      heading.className='cycle';
      heading.textContent=cycle==='0' ? 'Shift start' : `Cycle ${cycle}`;
      d.before(heading);
    }
    count++;
  }
  $('#matches').textContent = `${count} matching record${count === 1 ? '' : 's'}`;
  if (folded) $('#matches').textContent+=` · ${folded} heartbeats collapsed`;
  if (f[3]) $('#list').scrollTop = $('#list').scrollHeight;
}
function render(change = false) {
  const target = $('#page');
  const focused = document.activeElement;
  const selection = focused.id === 'search' ? [focused.selectionStart, focused.selectionEnd] : null;
  const focusIndex = focused.closest('details')?.dataset.index;
  const replayScroll = $('.steps')?.scrollTop;
  const selectedNode = focused.dataset.node;
  const metric = focused.closest('.metric') ? [...document.querySelectorAll('.metric')].indexOf(focused) : -1;
  const open = change ? [] : [...document.querySelectorAll('details[open]')].map((d) => d.dataset.index);
  const scroll = change ? 0 : $('#list')?.scrollTop;
  const i = tour.indexOf(page);
  $('#tour').hidden = !demo;
  $('#tour span').textContent = `${i + 1} / ${tour.length} · ${guide[i]}`;
  $('#present').textContent = demo ? 'Exit tour' : 'Present';
  document.body.classList.toggle('demo', demo);
  document
    .querySelectorAll('[data-page]')
    .forEach((b, j) => b.setAttribute('aria-current', j === page ? 'page' : 'false'));
  let html = '<section><h2>No shift report loaded</h2><p>Open Recovery Lab for recorded runs. For a shift, provide reports/nightshift/&lt;uuid&gt;.json or set AIZEN_EVIDENCE_ROOT and AIZEN_RUN_ID before restarting the dashboard.</p></section>';
  if (page === 4) {
    run = Math.min(run, Math.max(0, runs.length - 1));
    step = Math.min(step, (runs[run]?.length ?? 1) - 1);
    html = recovery(runs, run, step, playing);
  } else if (page === 5) html = explorer(events, true, filters[5]);
  else if (s) {
    if (page === 0) html = mission(s, q, events);
    if (page === 1) html = network(s, node);
    if (page === 2) html = explorer(s.tasks, false, filters[2],s.count);
    if (page === 3) html = quality(q);
    if (page === 6) ({ html, summary, speech } = briefing(s, q, events));
  }
  if (!change && page === 6 && s && $('.brief')) {
    // Keep export controls attached even when the report advances mid-click.
    const template = document.createElement('template');
    template.innerHTML = html;
    $('.brief').replaceWith(template.content.querySelector('.brief'));
    return;
  }
  target.innerHTML = `<small class="cyan">Night shift &nbsp; / &nbsp; 0${page + 1}</small><h1>${names[page]}</h1>${html}`;
  if (page === 6) voice.refresh();
  if ($('#list')) {
    for (const id of open) {
      const d = $(`[data-index="${id}"]`);
      if (d) d.open = true;
    }
    $('#list').scrollTop = scroll ?? 0;
    filter();
  }
  if (change) {
    scrollTo(0, 0);
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches)
      target.animate(
        [
          { opacity: 0, transform: 'translateY(8px)' },
          { opacity: 1, transform: 'none' },
        ],
        220,
      );
  } else if (focused.id) document.getElementById(focused.id)?.focus({ preventScroll: true });
  if (!change && selectedNode != null) $(`[data-node="${selectedNode}"]`)?.focus({preventScroll:true});
  if (!change && metric >= 0) document.querySelectorAll('.metric')[metric]?.focus({preventScroll:true});
  if (!change && selection && $('#search')) $('#search').setSelectionRange(...selection);
  if (!change && focusIndex != null)
    $(`[data-index="${focusIndex}"] summary`)?.focus({ preventScroll: true });
  if (!change && $('.steps')) {
    const panel = $('.steps'),
      current = $('.steps [aria-current=true]');
    panel.scrollTop = replayScroll ?? 0;
    if (playing || step === runs[run].length - 1)
      panel.scrollTop +=
        current.getBoundingClientRect().top - panel.getBoundingClientRect().top - panel.clientHeight / 2;
  }
}
function go(n) {
  if (page === 6) voice.control('stop');
  page = n;
  playing = false;
  document.body.classList.remove('open');
  render(true);
}
function advance(n) {
  go(tour[(tour.indexOf(page) + n + tour.length) % tour.length]);
}
function download(ext) {
  const body =
    ext === 'json'
      ? JSON.stringify({ report: s, quality: q }, null, 2)
      : '# ' + summary.replaceAll('<', '&lt;');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(
    new Blob([body], { type: ext === 'json' ? 'application/json' : 'text/markdown' }),
  );
  a.download = `aizen-${s.id}.${ext}`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
$('#menu').onclick = () =>
  document.body.classList.toggle(matchMedia('(max-width: 900px)').matches ? 'open' : 'compact');
$('#present').onclick = () => {
  demo = !demo;
  go(demo ? 0 : page);
};
$('#full').onclick = () =>
  document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
$('#prev').onclick = () => advance(-1);
$('#next').onclick = () => advance(1);
document.onpointermove=({target,clientX,clientY})=>{
  const card=target.closest('.metric,.hero');
  if (!card) return;
  const rect=card.getBoundingClientRect();
  card.style.setProperty('--x',`${clientX-rect.left}px`);
  card.style.setProperty('--y',`${clientY-rect.top}px`);
};
document.onclick = async ({ target }) => {
  const el = target.closest('button,[data-node]');
  if (!el) return;
  const d = el.dataset;
  if (d.hash) {
    try {await navigator.clipboard.writeText(d.hash); el.textContent='Copied';}
    catch {el.textContent=d.hash;}
  }
  if (d.voice) voice.control(d.voice,speech);
  if (d.page != null) go(+d.page);
  if (d.node != null) {
    node = +d.node;
    render();
    $(`[data-node="${node}"]`).focus();
  }
  if (d.step != null || el.id === 'reset') {
    playing = false;
    step = +(d.step ?? 0);
    render();
  }
  if (el.id === 'play') {
    if (step === runs[run].length - 1) step = 0;
    playing = !playing;
    render();
  }
  if (el.id === 'print') window.print();
  if (['md', 'json'].includes(el.id)) download(el.id);
  if (el.id === 'copy') {
    try {
      await navigator.clipboard.writeText(summary);
      el.textContent = 'Copied';
    } catch {
      el.textContent = 'Clipboard unavailable';
    }
  }
};
document.onchange = ({ target: t }) => {
  if (t.id === 'step') {
    step = +t.value;
    playing = false;
    render();
  }
};
document.oninput = ({ target: t }) => {
  if (t.id === 'run') {
    run = +t.value;
    step = 0;
    playing = false;
    render();
  }
  if (t.id === 'step') playing = false;
  if (filters[page] && t.matches('input,select')) {
    filters[page][t.dataset.filter ?? ({search:2,auto:3,collapse:4})[t.id]] = t.type==='checkbox' ? t.checked : t.value;
    filter();
  }
};
document.onkeydown = (e) => {
  if (e.ctrlKey || e.altKey || e.metaKey || e.target.matches('input,select')) return;
  if (e.target.dataset.node && ['Enter', ' '].includes(e.key)) {
    e.preventDefault();
    e.target.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  }
  if (e.key === 'p' || (demo && e.key === 'Escape')) $('#present').click();
  if (e.key === 'f') $('#full').click();
  if (demo && ['ArrowLeft', 'ArrowRight'].includes(e.key)) advance(e.key === 'ArrowRight' ? 1 : -1);
  if (!demo && /^[1-7]$/.test(e.key)) go(+e.key - 1);
};
async function refresh() {
  if (busy) return;
  busy = true;
  try {
    const result = await Promise.all(
      ['report', 'quality', 'events', 'recovery'].map(async (k) =>
        (await fetch('/api/' + k, { signal: AbortSignal.timeout(8000) })).json(),
      ),
    );
    const data = result.map((r) => r.data);
    // Heartbeats must not replace a focused finding, graph node or replay control.
    const visible = ([report, qualityData, logs, recordings]) => {
      if (page === 1) return [report?.cycles, report?.tasks, report?.sonar, report?.count, report?.updated];
      if (page === 2) return [report?.tasks, report?.count];
      if (page === 3) return qualityData;
      if (page === 4) return recordings;
      if (page === 5) return logs;
      return [report, qualityData, logs];
    };
    const changed = !$('#page').children.length || JSON.stringify(visible(data)) !== JSON.stringify(visible([s, q, events, runs]));
    const priorRun = runs[run]?.[0].runId;
    [s, q, events, runs] = data;
    if (priorRun) {
      run = runs.findIndex((rows) => rows[0].runId === priorRun);
      if (run < 0) {
        run = 0;
        step = 0;
        playing = false;
      }
    }
    $('#sync').textContent = 'Sync · ' + time(Date.now()).split(', ').at(-1);
    $('#status').textContent = s ? `Recorded · ${s.status}` : 'No report';
    $('#warning').textContent = result[0].warnings.join(' · ');
    if (changed || page === 0) render();
  } catch {
    $('#warning').textContent = 'Sync failed · displayed evidence may be stale';
  } finally {
    busy = false;
  }
}
setInterval(() => {
  if (playing) {
    step++;
    if (step >= runs[run].length - 1) playing = false;
    render();
  }
}, 1400);
await refresh();
setInterval(() => { void refresh(); }, 10000);
