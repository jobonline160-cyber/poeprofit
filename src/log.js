// Чтение Client.txt -> события -> забеги -> сессии.
// Только чтение файла: игра не трогается вообще.
// Забегов не ограничиваем — сколько заходов в логе, столько и строк.
const fs = require('fs');
const { resolveArea } = require('./areas');

const TIME_RE = /^(\d{4})\/(\d{2})\/(\d{2}) (\d{2}):(\d{2}):(\d{2})/;
const AREA_RE = /^(\d{4})\/(\d{2})\/(\d{2}) (\d{2}):(\d{2}):(\d{2}).*Generating level (\d+) area "([^"]+)" with seed (\d+)/;
const SCENE_RE = /\[SCENE\] Set Source \[([^\]]+)\]/;
const LVL_RE = /\[INFO Client \d+\] : (.+?) \(([^)]+)\) достигает (\d+) уровня/;
const DIE_RE = /\[INFO Client \d+\] : (.+?) был повержен/;
const OPEN_RE = /LOG FILE OPENING/;
const CLOSE_RE = /Closing game gracefully/;

function ts(m) { return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime(); }
function cleanName(s) { return String(s || '').replace(/\s+/g, ' ').trim(); }

// сцена берётся из ближайшей строки [SCENE] после генерации зоны
function findScene(lines, i, lim) {
  for (let j = i + 1; j < Math.min(lines.length, i + lim); j++) {
    const s = lines[j].match(SCENE_RE);
    if (s && s[1] && s[1] !== '(null)') return s[1];
    if (AREA_RE.test(lines[j])) break;
  }
  return '';
}

function parse(text) {
  const lines = text.split(/\r?\n/);
  const events = [];
  const chars = new Map();

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const tm = line.match(TIME_RE);
    if (OPEN_RE.test(line) || CLOSE_RE.test(line)) {
      if (tm) events.push({ t: ts(tm), type: OPEN_RE.test(line) ? 'launch' : 'quit' });
      continue;
    }
    let m = line.match(LVL_RE);
    if (m) { chars.set(cleanName(m[1]), (chars.get(cleanName(m[1])) || 0) + 1); continue; }

    // смерть игрока: "<имя персонажа> был повержен" (имя берётся из строк повышения уровня)
    m = line.match(DIE_RE);
    if (m && tm) { events.push({ t: ts(tm), type: 'kill', who: cleanName(m[1]) }); continue; }

    m = line.match(AREA_RE);
    if (!m) continue;
    events.push({
      t: ts(m), type: 'area', code: m[8], seed: m[9], level: +m[7],
      name: findScene(lines, i, 16)
    });
  }

  events.sort((a, b) => a.t - b.t);

  // персонаж игрока = тот, кто повышает уровень
  let self = null, best = 0;
  for (const [n, c] of chars) if (c > best) { best = c; self = n; }

  const runs = [];
  let open = null;
  const close = (r, at) => {
    r.end = Math.max(r.start + 60000, at);
    r.minutes = Math.max(1, Math.round((r.end - r.start) / 60000));
    open = null;
  };
  const start = (e, a) => {
    open = {
      start: e.t, end: e.t, last: e.t,
      code: e.code, seed: e.seed, level: e.level,
      title: e.name || a.label, activity: a.label, cat: a.cat,
      subs: new Set(), kills: new Set(), deaths: 0, minutes: 0,
      entryItem: a.entryItem || '', entryQty: a.entryQty || 0
    };
    runs.push(open);
  };

  for (const e of events) {
    if (e.type === 'kill') {
      if (!open) continue;
      if (self && e.who === self) open.deaths++;
      else open.kills.add(e.who);
      continue;
    }
    if (e.type === 'quit') { if (open) close(open, e.t); continue; }
    if (e.type !== 'area') continue;

    const a = resolveArea(e.code, e.name);
    if (!a) continue;

    if (a.kind === 'hideout' || a.kind === 'town') {
      if (open) close(open, e.t);
      continue;
    }
    if (a.kind === 'campaign') {
      if (open && e.t - open.last > 5 * 60000) close(open, e.t);
      continue;
    }
    if (a.kind !== 'area') continue;

    const primary = a.cat === 'pinnacle' || /^Map/i.test(e.code);

    if (open) {
      // та же инстанция (тот же сид и код) - перерисовка зоны, не новый забег
      if (open.code === e.code && open.seed === e.seed) { open.last = e.t; open.end = e.t; continue; }
      // вложенная зона механики внутри текущего забега
      if (!primary || e.t - open.last < 100000) { open.subs.add(a.label); open.last = e.t; open.end = e.t; continue; }
      close(open, e.t);
    }
    start(e, a);
  }
  if (open) close(open, open.last + 5 * 60000);

  for (const r of runs) {
    if (r.subs) r.subs = [...r.subs];
    if (r.kills) r.kills = [...r.kills];
  }

  // сессии: склейка забегов с паузой <= 25 минут
  const sessions = [];
  let cur = null;
  for (const r of runs) {
    if (!cur || r.start - cur.end > 25 * 60000) { cur = { start: r.start, end: r.end, runs: 0 }; sessions.push(cur); }
    cur.end = Math.max(cur.end, r.end);
    cur.runs++;
  }
  sessions.forEach((s, i) => { s.id = 'S' + (i + 1); s.index = i + 1; });

  return {
    self,
    chars: [...chars.keys()],
    events, runs, sessions,
    span: runs.length ? { from: runs[0].start, to: runs[runs.length - 1].end } : null
  };
}

function readLog(p) { try { return fs.readFileSync(p, 'utf8'); } catch (e) { return ''; } }

module.exports = { parse, readLog };
