const element = (tag, text, className) => {
  const el = document.createElement(tag);
  if (text != null) el.textContent = text;
  if (className) el.className = className;
  return el;
};
const $ = id => document.getElementById(id);
const zone = 'Europe/Zurich';
const isoDay = new Intl.DateTimeFormat('sv-SE', {timeZone: zone, dateStyle: 'short'});
const localDate = new Intl.DateTimeFormat('de-CH', {timeZone: zone, dateStyle: 'short', timeStyle: 'short'});
const chf = new Intl.NumberFormat('de-CH', {style: 'currency', currency: 'CHF'});
let catalog = [];
let user = {};
let view = 'all';
let loaded = false;
const filters = ['sector', 'platform', 'value', 'sort'];
const message = text => { $('status').textContent = text; };
const buttons = [...document.querySelectorAll('[data-view]')];
const compare = {
  rank: (a, b) => a.priority - b.priority || b.score - a.score,
  value: (a, b) => (b.value_chf ?? -1) - (a.value_chf ?? -1),
  count: (a, b) => (b.prize_count ?? -1) - (a.prize_count ?? -1),
  deadline: (a, b) => Date.parse(a.deadline) - Date.parse(b.deadline),
  recent: (a, b) => Date.parse(b.first_seen) - Date.parse(a.first_seen),
  title: (a, b) => a.title.localeCompare(b.title, 'de-CH'),
};

function link(text, url) {
  const a = element('a', text);
  if (typeof url === 'string' && url.startsWith('https://')) {
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
  }
  return a;
}

async function api(url, options) {
  const response = await fetch(url, {...options, cache: 'no-store'});
  if (!response.ok) throw new Error('Serveranfrage fehlgeschlagen.');
  return response.json();
}

const storageKey = 'wettbewerb-radar:status:v1';

function readStatus() {
  try {
    return JSON.parse(localStorage.getItem(storageKey)) || {};
  } catch {
    return {};
  }
}

function update(id, action) {
  const next = readStatus();
  const status = {...next[id]};
  if (action === 'hide') status.hidden = true;
  if (action === 'restore') delete status.hidden;
  if (action === 'participate') {
    status.snapshot = catalog.find(entry => entry.id === id);
    status.participated_at = new Date().toISOString();
  }
  if (action === 'unparticipate') {
    delete status.snapshot;
    delete status.participated_at;
  }
  if (status.hidden || status.participated_at) next[id] = status;
  else delete next[id];
  try {
    localStorage.setItem(storageKey, JSON.stringify(next));
    user = next;
    render();
  } catch {
    message('Der Browser konnte den Status nicht speichern.');
  }
}

function rowFor(entry) {
  const row = element('article', null, 'row');
  const summary = element('div', null, 'primary');
  summary.append(element('h2', entry.title), element('div',
    `P${entry.priority} · ${entry.organizer} · ${entry.sector} · ${entry.platform}`, 'muted'),
    element('p', entry.prize));
  const details = element('details');
  details.append(element('summary', 'Teilnahmebedingungen'), element('p', entry.conditions),
    element('p', entry.evidence, 'muted'));
  summary.append(details);
  const links = element('div', null, 'links');
  links.append(link('Zum Wettbewerb', entry.entry_url), link('Quelle', entry.source_url));
  if (entry.evidence_url && entry.evidence_url !== entry.source_url) {
    links.append(link('Teilnahmebeleg', entry.evidence_url));
  }
  summary.append(links);
  const info = element('div');
  const hours = Math.max(0, Math.ceil((Date.parse(entry.deadline) - Date.now()) / 3600000));
  const remaining = hours >= 24 ? `${Math.ceil(hours / 24)} Tage` : `${hours} Std.`;
  info.append(element('strong', entry.value_chf == null ? 'Wert unbekannt' : chf.format(entry.value_chf)),
    element('p', entry.prize_count == null ? 'Anzahl unbekannt' : `${entry.prize_count} Gewinn(e)`, 'muted'),
    element('p', localDate.format(new Date(entry.deadline))),
    element('div', hours ? remaining : 'Abgelaufen', 'muted'));
  const actions = element('div', null, 'actions');
  const status = user[entry.id] || {};
  for (const [title, action] of [
    [status.participated_at ? 'Teilnahme entfernen' : 'Teilgenommen', status.participated_at ? 'unparticipate' : 'participate'],
    [status.hidden ? 'Wiederherstellen' : 'Ausblenden', status.hidden ? 'restore' : 'hide'],
  ]) {
    if (view === 'history' && action !== 'unparticipate') continue;
    if (view === 'hidden' && action !== 'restore') continue;
    const button = element('button', title);
    button.addEventListener('click', () => update(entry.id, action));
    actions.append(button);
  }
  if (status.participated_at && view === 'history') {
    actions.append(element('span', localDate.format(new Date(status.participated_at)), 'muted'));
  }
  row.append(summary, info, actions);
  return row;
}

function render() {
  if (!loaded) return;
  const now = Date.now();
  const today = isoDay.format(now);
  const [sector, platform, value, sort] = filters.map(id => $(id).value);
  const entries = view === 'history'
    ? Object.values(user).filter(s => s.participated_at && s.snapshot).map(s => s.snapshot)
    : catalog.filter(e => !e.withdrawn && Date.parse(e.deadline) > now &&
      (view === 'hidden' ? !!user[e.id]?.hidden : !user[e.id]?.hidden) &&
      (view !== 'today' || isoDay.format(new Date(e.first_seen)) === today));
  const rows = entries.filter(e => (!sector || sector === e.sector) &&
    (!platform || platform === e.platform) &&
    (!value || (value === 'unknown' ? e.value_chf == null : value === 'known' ? e.value_chf != null : e.value_chf >= 1000)));
  rows.sort((a, b) => compare[sort](a, b) || compare.rank(a, b) || a.id.localeCompare(b.id));
  $('results').replaceChildren(...rows.map(rowFor));
  message(rows.length ? `${rows.length} ${rows.length === 1 ? 'Wettbewerb' : 'Wettbewerbe'}` : 'Keine Wettbewerbe.');
}

for (const button of buttons) button.addEventListener('click', () => {
  view = button.dataset.view;
  for (const item of buttons) item.setAttribute('aria-pressed', String(item === button));
  render();
});
for (const id of filters) $(id).addEventListener('change', render);
document.querySelector('form').addEventListener('submit', event => event.preventDefault());
try {
  const data = await api('./catalog.json');
  catalog = data.items;
  user = readStatus();
  const all = [...catalog, ...Object.values(user).map(s => s.snapshot).filter(Boolean)];
  for (const field of ['sector', 'platform']) {
    for (const value of [...new Set(all.map(e => e[field]))].sort()) {
      $(field).append(new Option(value, value));
    }
  }
  $('updated').textContent = data.last_success
    ? `Letzter erfolgreicher Lauf ${localDate.format(new Date(data.last_success))}`
    : 'Crawler wartet auf ersten erfolgreichen Lauf';
  loaded = true;
  render();
  setInterval(render, 60_000);
} catch (error) {
  message(error.message);
}
