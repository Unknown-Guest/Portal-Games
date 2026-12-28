const TABS = [['library', 'Library'], ['stats', 'Stats'], ['settings', 'Settings']];
const LAUNCHERS = { steam: 'Steam', epic: 'Epic', gog: 'GOG', ubisoft: 'Ubisoft', ea: 'EA', battlenet: 'Battle.net', xbox: 'Xbox', rockstar: 'Rockstar', riot: 'Riot', amazon: 'Amazon', minecraft: 'Minecraft', manual: 'Added' };
const SORTS = [['name', 'Name'], ['last', 'Last played'], ['most', 'Most played'], ['added', 'Date added']];
const order = {
  name: (a, b) => a.name.localeCompare(b.name), last: (a, b) => b.lastPlayed - a.lastPlayed || a.name.localeCompare(b.name),
  most: (a, b) => b.ms - a.ms || a.name.localeCompare(b.name), added: (a, b) => b.added - a.added || a.name.localeCompare(b.name),
};
let tab = 'library', state = null, search = '', filter = 'all', open = null;

const time = (ms) => (ms ? span(ms) : '0M');
const when = (t) => (t ? new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : 'Never');
const toast = (message) => {
  const t = $('#toast');
  t.textContent = message;
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { t.hidden = true; }, 4000);
};
const act = async (...args) => { try { return await call(...args); } catch (e) { toast(e.message); } };
const button = (text, onclick, className = '', name = '') => el('button', { type: 'button', className, onclick }, name ? icon(name) : null, text);
const toggle = (checked, onchange, label) => {
  const input = el('input', { type: 'checkbox', checked, onchange: () => onchange(input.checked) });
  input.setAttribute('aria-label', label);
  return el('span', { className: 'toggle-switch' }, input, el('span', { className: 'toggle-slider' }));
};

function art(g) {
  const box = el('span', { className: 'art' }, el('b', {}, g.name));
  const img = el('img', { alt: '', loading: 'lazy' });
  img.onerror = () => img.remove();
  img.onload = () => box.querySelector('b').remove();
  img.src = `cover://game/${encodeURIComponent(g.id)}?v=${state.version}`;
  box.append(img);
  return box;
}

// Starts the game straight from the library, without opening its details.
function playButton(g) {
  const b = button(g.playing ? 'Playing' : g.installed ? 'Play' : 'Uninstalled', () => act('play', g.id), 'play', 'play');
  b.disabled = !g.canPlay || g.playing;
  b.setAttribute('aria-label', `${b.textContent} ${g.name}`);
  return b;
}
const withPlay = (g, main) => el('div', { className: 'game' }, main, playButton(g));

function tile(g) {
  return withPlay(g, el('button', { type: 'button', className: `tile${g.playing ? ' playing' : ''}${g.installed ? '' : ' gone'}`, title: g.name, onclick: () => details(g.id) },
    g.playing ? el('span', { className: 'tag' }, 'PLAYING') : null, g.favourite ? icon('star') : null, art(g),
    el('span', { className: 'meta' }, el('strong', {}, g.name), el('small', {}, `${time(g.ms)} \u00b7 ${LAUNCHERS[g.source].toUpperCase()}`))));
}
function line(g) {
  return withPlay(g, el('button', { type: 'button', className: `line${g.installed ? '' : ' gone'}`, onclick: () => details(g.id) },
    art(g), el('span', { className: 'name' }, g.name), g.playing ? el('small', {}, 'PLAYING') : null,
    el('small', {}, LAUNCHERS[g.source]), el('small', {}, time(g.ms)), el('small', {}, when(g.lastPlayed))));
}
const shelf = (games) => (state.settings.view === 'list' ? el('div', { className: 'rows' }, games.map(line)) : el('div', { className: 'tiles' }, games.map(tile)));
const heading = (text, count) => el('h2', {}, text, el('span', { className: 'count' }, String(count)));

// --- library ---
function results() {
  const q = search.trim().toLowerCase();
  const shown = state.games.filter((g) => {
    if (q && !g.name.toLowerCase().includes(q)) return false;
    if (filter === 'hidden') return g.hidden;
    if (g.hidden) return false;
    if (filter === 'favourites') return g.favourite;
    if (filter.startsWith('c:')) return g.collections.includes(filter.slice(2));
    return true;
  }).sort(order[state.settings.sort]);
  const installed = shown.filter((g) => g.installed), gone = shown.filter((g) => !g.installed);
  const out = [];
  const recent = state.games.filter((g) => g.installed && !g.hidden && g.lastPlayed).sort(order.last).slice(0, 8);
  if (filter === 'all' && !q && recent.length) out.push(el('h2', {}, 'Recently played'), el('div', { className: 'recent' }, recent.map(tile)));
  if (state.settings.groups) {
    for (const [source, label] of Object.entries(LAUNCHERS)) {
      const group = installed.filter((g) => g.source === source);
      if (group.length) out.push(heading(label, group.length), shelf(group));
    }
  } else if (installed.length) out.push(heading('Games', installed.length), shelf(installed));
  if (gone.length) out.push(heading('Uninstalled', gone.length), shelf(gone));
  if (!shown.length) out.push(el('div', { className: 'empty' }, state.scanning ? 'Looking for games' : 'No games'));
  return out;
}
const drawResults = () => $('#results')?.replaceChildren(...results());

function libraryPage() {
  const s = state.settings;
  const box = el('input', { type: 'search', placeholder: 'SEARCH', value: search, id: 'search', oninput: () => { search = box.value; drawResults(); } });
  const sort = el('select', { id: 'sort', onchange: () => act('settings', { sort: sort.value }) }, SORTS.map(([v, t]) => el('option', { value: v, selected: s.sort === v }, t)));
  const chip = (id, label) => button(label, () => { filter = id; draw(); }, filter === id ? 'on' : '');
  return [
    el('div', { className: 'tools' }, box, sort,
      button('', () => act('settings', { view: s.view === 'grid' ? 'list' : 'grid' }), '', s.view === 'grid' ? 'list' : 'grid'),
      el('span', { className: 'switch' }, 'Launchers', toggle(s.groups, (on) => act('settings', { groups: on }), 'Group by launcher')),
      button('Add', async () => { const id = await act('add'); if (id) { await refresh(); details(id); } }, '', 'plus')),
    el('div', { className: 'chips' }, chip('all', 'All'), chip('favourites', 'Favourites'),
      state.collections.map((c) => chip(`c:${c}`, c)), state.games.some((g) => g.hidden) ? chip('hidden', 'Hidden') : null,
      button('', newCollection, '', 'plus'),
      filter.startsWith('c:') ? button('Delete collection', (e) => twice(e.currentTarget, async () => { const name = filter.slice(2); filter = 'all'; await act('removeCollection', name); }), 'danger') : null),
    el('div', { id: 'results', style: 'display:contents' }, results()),
  ];
}

// A second press confirms anything that cannot be undone.
function twice(target, go) {
  if (target.dataset.sure) return go();
  target.dataset.sure = '1';
  target.textContent = 'Press again';
  setTimeout(() => { if (target.isConnected) draw(); if (open) details(open); }, 3000);
}

function closeModal() { open = null; $('#modal').hidden = true; $('#modal').replaceChildren(); }
function modal(box) { const m = $('#modal'); m.replaceChildren(box); m.hidden = false; }

function newCollection() {
  const input = el('input', { placeholder: 'NAME', maxLength: 30 });
  modal(el('form', { className: 'box', onsubmit: async (e) => { e.preventDefault(); await act('addCollection', input.value); closeModal(); await refresh(); } },
    el('h2', {}, 'New collection'), input,
    el('div', { className: 'row' }, el('button', { type: 'submit', className: 'primary' }, 'Add'), button('Cancel', closeModal))));
  input.focus();
}

function details(id) {
  const g = state.games.find((x) => x.id === id);
  if (!g) return closeModal();
  open = id;
  const own = !['steam', 'epic'].includes(g.source);
  const again = async (...args) => { await act(...args); await refresh(); };
  const name = g.source === 'manual'
    ? el('input', { value: g.name, maxLength: 80, id: 'rename', onchange: () => again('rename', id, name.value) })
    : el('div', { className: 'title' }, g.name);
  const play = button(g.playing ? 'Playing' : g.installed ? 'Play' : 'Uninstalled', async () => { await act('play', id); }, 'primary big', 'play');
  play.disabled = !g.canPlay || g.playing;
  const collections = state.collections.length
    ? el('div', { className: 'chips' }, state.collections.map((c) => button(c, () => again('collect', id, c, !g.collections.includes(c)), g.collections.includes(c) ? 'on' : '')))
    : null;
  modal(el('div', { className: 'box detail' }, art(g), el('div', { className: 'side' },
    name,
    el('div', { className: 'facts' }, el('span', {}, 'Played'), el('b', {}, time(g.ms)), el('span', {}, 'Last played'), el('b', {}, when(g.lastPlayed)), el('span', {}, 'Launcher'), el('b', {}, LAUNCHERS[g.source])),
    play,
    el('div', { className: 'row' },
      button(g.favourite ? 'Unfavourite' : 'Favourite', () => again('favourite', id, !g.favourite), '', 'star'),
      button(g.hidden ? 'Unhide' : 'Hide', () => again('hide', id, !g.hidden))),
    collections,
    own ? el('div', { className: 'row' }, button('Picture', () => again('picture', id)), g.picture ? button('Remove picture', () => again('removePicture', id)) : null) : null,
    el('div', { className: 'row' },
      g.source === 'manual' ? button('Remove', (e) => twice(e.currentTarget, async () => { closeModal(); await again('remove', id); }), 'danger') : null,
      button('Close', closeModal)))));
}

// --- stats ---
function chart(points) {
  const NS = 'http://www.w3.org/2000/svg';
  const node = (tag, attrs) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); return n; };
  const svg = node('svg', { viewBox: '0 0 600 150', class: 'chart' });
  const max = Math.max(...points.map((p) => p.ms), 1), step = 600 / points.length;
  svg.append(node('line', { x1: 0, x2: 600, y1: 130, y2: 130 }));
  points.forEach((p, i) => {
    const h = Math.round((p.ms / max) * 120);
    const bar = node('rect', { x: i * step + step * 0.2, y: 130 - h, width: step * 0.6, height: h });
    const title = node('title', {}); title.textContent = time(p.ms); bar.append(title);
    const label = node('text', { x: i * step + step / 2, y: 145 }); label.textContent = p.label;
    svg.append(bar, label);
  });
  return svg;
}
async function statsPage() {
  const s = await call('stats');
  const number = (label, ms) => el('div', { className: 'card' }, el('strong', {}, time(ms)), el('span', {}, label));
  const top = (title, rows) => el('div', { className: 'card' }, el('h2', {}, title),
    rows.length ? rows.map((r) => el('div', { className: 'item' }, el('span', { className: 'grow' }, r.name), el('b', {}, time(r.ms)))) : el('div', { className: 'empty' }, 'Nothing yet'));
  return [
    el('div', { className: 'numbers' }, number('All time', s.total), number('Today', s.today), number('Last 7 days', s.week)),
    el('div', { className: 'pair' },
      el('div', { className: 'card' }, el('h2', {}, 'Days'), chart(s.days)),
      el('div', { className: 'card' }, el('h2', {}, 'Weeks'), chart(s.weeks)),
      top('Last 7 days', s.topWeek), top('All time', s.topAll)),
  ];
}

// --- settings ---
async function settingsPage() {
  const info = await call('info'), s = state.settings;
  const row = (label, control) => el('div', { className: 'item' }, el('span', {}, label), control);
  return [el('div', { className: 'pair' },
    el('div', { className: 'card settings' }, el('h2', {}, 'Settings'),
      row('Start with Windows', toggle(info.startup, (on) => act('startup', on), 'Start with Windows')),
      row('Keep in tray when closed', toggle(s.closeToTray, (on) => act('settings', { closeToTray: on }), 'Keep in tray when closed')),
      row('Download Epic covers', toggle(s.epicCovers, (on) => act('settings', { epicCovers: on }), 'Download Epic covers'))),
    el('div', { className: 'card settings' }, el('h2', {}, 'Games'),
      row(`${state.games.filter((g) => g.installed).length} installed`, button(state.scanning ? 'Looking' : 'Rescan', () => act('scan'), '', 'refresh'))),
    el('div', { className: 'card settings' }, el('h2', {}, 'Updates'),
      row(`Version ${info.version}`, el('span', { className: 'value' }, info.status)),
      el('div', { className: 'row' }, button('Check', async () => { await act('checkUpdates'); draw(); }), info.ready ? button('Restart and update', () => act('install'), 'primary') : null)))];
}

let drawing = 0;
async function draw() {
  const mine = ++drawing;
  const content = tab === 'library' ? libraryPage() : tab === 'stats' ? await statsPage() : await settingsPage();
  if (mine !== drawing) return;
  const main = $('#main'), top = main.scrollTop, typing = document.activeElement?.id === 'search';
  main.replaceChildren(...content);
  main.scrollTop = top;
  if (typing) { const s = $('#search'); s?.focus(); s?.setSelectionRange(search.length, search.length); }
  for (const b of $('#nav').children) b.classList.toggle('on', b.dataset.tab === tab);
  $('#sub').textContent = state.scanning ? 'Scanning' : state.games.some((g) => g.playing) ? 'Playing' : '';
}
// Playtime shows in whole minutes, so smaller changes are not worth redrawing for.
const signature = (s) => JSON.stringify(s, (key, value) => (key === 'ms' ? Math.round(value / 60000) : key === 'lastPlayed' ? Math.floor(value / 3600000) : value));
let seen = '';
let asking = 0;
async function refresh() {
  const mine = ++asking;
  const next = await call('state');
  if (mine !== asking) return;
  const mark = signature(next);
  if (mark === seen) return;
  seen = mark;
  state = next;
  document.body.classList.toggle('framed', state.titlebar);
  // A controller or keyboard keeps its place.
  const controls = () => [...($('#modal').hidden ? document : $('#modal')).querySelectorAll('button,select,input')];
  const at = controls().indexOf(document.activeElement);
  await draw();
  if (open) details(open);
  if (at >= 0 && document.activeElement === document.body) controls()[at]?.focus();
}

$('#nav').append(...TABS.map(([id, label]) => {
  const b = button('', () => { tab = id; closeModal(); $('#main').scrollTop = 0; draw(); }, '', id);
  b.append(el('span', {}, label));
  b.title = label;
  b.dataset.tab = id;
  return b;
}));
$('#modal').addEventListener('click', (e) => { if (e.target === e.currentTarget) closeModal(); });
addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(); });

// --- controller: move with the d-pad or left stick, A chooses, B goes back, the shoulders change tabs ---
function move(dx, dy) {
  const scope = $('#modal').hidden ? document : $('#modal');
  const all = [...scope.querySelectorAll('button:not(:disabled),select,.toggle-switch input')].filter((n) => n.offsetParent);
  const now = document.activeElement;
  if (!all.includes(now)) return (scope.querySelector('.tile,.line,button.primary') || all[0])?.focus();
  const centre = (n) => { const r = n.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; };
  const [x, y] = centre(now);
  let best = null, score = Infinity;
  for (const n of all) {
    const [a, b] = centre(n), along = (a - x) * dx + (b - y) * dy, across = Math.abs((a - x) * dy) + Math.abs((b - y) * dx);
    if (along > 4 && along + across * 3 < score) { best = n; score = along + across * 3; }
  }
  if (best) { best.focus(); best.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
}
const held = {};
function pad() {
  const p = [...(navigator.getGamepads?.() || [])].find(Boolean);
  if (p && document.hasFocus()) {
    const b = (i) => !!p.buttons[i]?.pressed, [ax = 0, ay = 0] = p.axes;
    const actions = {
      up: [b(12) || ay < -0.6, () => move(0, -1)], down: [b(13) || ay > 0.6, () => move(0, 1)],
      left: [b(14) || ax < -0.6, () => move(-1, 0)], right: [b(15) || ax > 0.6, () => move(1, 0)],
      a: [b(0), () => document.activeElement?.click()], b: [b(1), closeModal],
      prev: [b(4), () => step(-1)], next: [b(5), () => step(1)],
    };
    const now = performance.now();
    for (const [key, [down, go]] of Object.entries(actions)) {
      if (!down) delete held[key];
      else if (!held[key]) { held[key] = now + 400; go(); }
      else if (now > held[key] && !['a', 'b', 'prev', 'next'].includes(key)) { held[key] = now + 130; go(); }
    }
  }
  requestAnimationFrame(pad);
}
const step = (n) => { const i = TABS.findIndex(([id]) => id === tab); $('#nav').children[(i + n + TABS.length) % TABS.length].click(); };
addEventListener('gamepadconnected', () => requestAnimationFrame(pad), { once: true });

// While a game runs, updates arrive every few seconds; open lists and text boxes are left alone.
window.games_.on(() => {
  if (['SELECT', 'INPUT'].includes(document.activeElement?.tagName) && document.activeElement.type !== 'checkbox' && document.activeElement.id !== 'search') return;
  refresh();
});
refresh();
