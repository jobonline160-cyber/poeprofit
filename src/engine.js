// Движок отчётов. Собирает: лог-забеги + ledger(ручной ввод) + цены -> строки и сводки.
// Ограничений на число забегов нет: сколько в логе, столько и строк.
const { runKey, defaults } = require('./store');
const { CAT_LABELS, CAT_ORDER } = require('./areas');

function norm(s) { return String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim(); }
function round(x) { return Math.round((+x || 0) * 10000) / 10000; }

function priceLookup(book, name) {
  if (!book || !name) return null;
  const q = norm(name);
  for (const it of book.items) if (norm(it.name) === q) return it;
  for (const it of book.items) if (norm(it.name).includes(q) || q.includes(norm(it.name))) return it;
  return null;
}

// Ввод игрока — ОДНА сумма на всю активность: «потратил 20 div на всех Арбитров,
// получил 14 div». Эта сумма делится на число забегов, а не умножается на них.
// Порядок важности: цифры одного забега -> сумма на активность -> покупки -> цена рынка.
function runCost(r, L, book, D, n) {
  if (L && typeof L.cost === 'number') return { div: round(L.cost), src: 'вручную' };
  if (D && +D.cost) return { div: round(+D.cost / Math.max(1, n)), src: 'мой ввод ' + fmt(+D.cost) + ' div на ' + n + ' заб.' };
  if (L && Array.isArray(L.buy) && L.buy.length) {
    const s = L.buy.reduce((a, b) => a + (+b.qty || 1) * (+b.div || 0), 0);
    return { div: round(s), src: 'куплено' };
  }
  // Автоматическую цену рынка показываем ТОЛЬКО если игрок сам вписал предмет входа.
  // Никаких «сама подтянула» цифр — их игрок не вводил и не понимает откуда они.
  const item = (L && L.entryItem) || (D && D.entryItem) || '';
  const price = item ? priceLookup(book, item) : null;
  if (price && price.div > 0) return { div: round(price.div * (r.entryQty || 1)), src: 'рынок: ' + price.name };
  return { div: 0, src: '—' };
}
function runLoot(r, L, book, D, n) {
  if (L && typeof L.loot === 'number') return { div: round(L.loot), src: 'вручную' };
  if (L && Array.isArray(L.sell) && L.sell.length) {
    const s = L.sell.reduce((a, b) => a + (+b.qty || 1) * (+b.div || 0), 0);
    return { div: round(s), src: 'продано' };
  }
  // добыча по предметам (как таблица Qordes): сумма цен всех вписанных предметов
  if (D && Array.isArray(D.items) && D.items.length) {
    let sum = 0;
    for (const it of D.items) {
      const pr = priceLookup(book, it.name);
      sum += (+it.qty || 1) * (pr ? pr.div : (+it.div || 0));
    }
    if (sum) return { div: round(sum / Math.max(1, n)), src: 'добыча: ' + fmt(sum) + ' div / ' + n + ' заб.' };
  }
  if (D && +D.loot) return { div: round(+D.loot / Math.max(1, n)), src: 'мой ввод ' + fmt(+D.loot) + ' div на ' + n + ' заб.' };
  return { div: 0, src: '—' };
}

function buildRows(runs, ledger, book, allRuns) {
  const rows = [];
  const defs = defaults() || {};
  // делим ввод на ВСЕ забеги активности в логе (а не только в текущем периоде),
  // чтобы при фильтре «сегодня/сессия» показывалась честная доля
  const base = allRuns && allRuns.length ? allRuns : runs;
  const nRuns = {};
  for (const r of base) nRuns[r.activity] = (nRuns[r.activity] || 0) + 1;
  for (const r of runs) {
    const key = runKey(r);
    const L = ledger[key];
    const D = defs[r.activity] || null;
    const n = nRuns[r.activity] || 1;
    const cost = runCost(r, L, book, D, n);
    const loot = runLoot(r, L, book, D, n);
    rows.push({
      key, start: r.start, end: r.end, code: r.code, seed: r.seed,
      activity: r.activity, title: r.title, cat: r.cat, level: r.level,
      minutes: r.minutes || Math.max(1, Math.round((r.end - r.start) / 60000)),
      deaths: r.deaths || 0,
      cost: cost.div, loot: loot.div, profit: round(loot.div - cost.div),
      costSrc: cost.src, lootSrc: loot.src,
      entered: D && (+D.cost || +D.loot || (Array.isArray(D.items) && D.items.length))
        ? { cost: +D.cost || 0, loot: +D.loot || 0, items: D.items || [] } : null,
      note: (L && L.note) || '', buy: (L && L.buy) || [], sell: (L && L.sell) || []
    });
  }
  return rows;
}

// Сводка по активности (один босс = одна строка сразу за все его забеги).
function groupByActivity(rows) {
  const m = new Map();
  for (const r of rows) {
    const k = r.activity || r.title || r.code;
    if (!m.has(k)) m.set(k, { activity: k, cat: r.cat, runs: 0, cost: 0, loot: 0, minutes: 0, deaths: 0, keys: [], known: false, entered: null, items: null });
    const g = m.get(k);
    g.runs++; g.cost += r.cost; g.loot += r.loot; g.minutes += r.minutes; g.deaths += r.deaths; g.keys.push(r.key);
    if (r.cost > 0 || r.loot > 0) g.known = true;
    if (r.entered) { g.entered = r.entered; if (r.entered.items && r.entered.items.length) g.items = r.entered.items; }
    g.lootItems = g.lootItems || [];
    if (r.entered && r.entered.items) for (const it of r.entered.items) {
      if (!g.lootItems.find(x => x.name === it.name)) g.lootItems.push(it);
    }
  }
  const out = [...m.values()].map(g => ({
    activity: g.activity, cat: g.cat, runs: g.runs,
    cost: round(g.cost), loot: round(g.loot), profit: round(g.loot - g.cost),
    minutes: g.minutes, hours: round(g.minutes / 60), deaths: g.deaths,
    perRun: round((g.loot - g.cost) / (g.runs || 1)),
    divph: g.minutes > 0 ? round((g.loot - g.cost) / (g.minutes / 60)) : 0,
    known: g.known, entered: g.entered, items: g.items, lootItems: g.lootItems
  }));
  out.sort((a, b) => (b.known - a.known) || (b.profit - a.profit) || (b.runs - a.runs));
  return out;
}

// Раздельные отчёты по категориям: пинаклы / механики / карты / крафт.
function reports(rows, craftEntries) {
  const byCat = {};
  for (const c of CAT_ORDER) byCat[c] = [];
  for (const r of rows) (byCat[r.cat] = byCat[r.cat] || []).push(r);

  const out = [];
  for (const c of CAT_ORDER) {
    if (c === 'craft') continue;
    const list = byCat[c] || [];
    // вкладки статичны: пустая категория тоже показывает отчёт, просто с нулями
    const groups = groupByActivity(list);
    const t = totals(list, null);
    out.push({ cat: c, label: CAT_LABELS[c], groups, total: t, count: list.length });
  }
  // крафт — отдельный отчёт из записей крафта
  const craft = (craftEntries || []).slice();
  const craftGroups = groupCraft(craft);
  out.push({
    cat: 'craft', label: CAT_LABELS.craft, groups: craftGroups,
    total: craftTotals(craft), count: craft.length
  });
  return out;
}

function groupCraft(list) {
  const m = new Map();
  for (const c of list) {
    const k = c.item || 'Без названия';
    if (!m.has(k)) m.set(k, { activity: k, cat: 'craft', runs: 0, cost: 0, loot: 0, minutes: 0, deaths: 0, known: true });
    const g = m.get(k);
    g.runs++; g.cost += (+c.cost || 0); g.loot += (+c.value || 0);
  }
  return [...m.values()].map(g => ({
    ...g, cost: round(g.cost), loot: round(g.loot), profit: round(g.loot - g.cost),
    hours: 0, perRun: round((g.loot - g.cost) / (g.runs || 1)), divph: 0
  })).sort((a, b) => b.profit - a.profit);
}
function craftTotals(list) {
  let cost = 0, loot = 0;
  for (const c of list) { cost += +c.cost || 0; loot += +c.value || 0; }
  return { runs: list.length, cost: round(cost), loot: round(loot), profit: round(loot - cost), hours: 0, divph: 0, deaths: 0 };
}

function totals(rows, sessions) {
  let cost = 0, loot = 0, minutes = 0, deaths = 0;
  for (const r of rows) { cost += r.cost; loot += r.loot; minutes += r.minutes; deaths += r.deaths; }
  let playMin = minutes;
  if (sessions && sessions.length) playMin = sessions.reduce((s, x) => s + (x.end - x.start) / 60000, 0);
  return {
    runs: rows.length, deaths,
    cost: round(cost), loot: round(loot), profit: round(loot - cost),
    runMinutes: minutes, playHours: round(playMin / 60),
    divph: playMin > 0 ? round((loot - cost) / (playMin / 60)) : 0
  };
}

function fmt(x) { return String(round(x)).replace('.', ','); }

const PERIOD_LABEL = { all: 'весь лог', session: 'сессия', day: 'день', week: 'неделя' };

// CSV одного отчёта (одна категория) — как таблица блогера.
function reportCSV(rep, rows, league, period) {
  const L = [];
  L.push('Отчёт: ' + rep.label + '   Период: ' + (PERIOD_LABEL[period] || 'весь лог') + '   Лига: ' + (league || ''));
  L.push('Забегов: ' + rep.count + ';Потрачено div: ' + fmt(rep.total.cost) + ';Получено div: ' + fmt(rep.total.loot) + ';Профит div: ' + fmt(rep.total.profit) + ';Часов: ' + fmt(rep.total.playHours) + ';Div/час: ' + fmt(rep.total.divph));
  L.push('');
  L.push(['Активность', 'Забегов', 'Потрачено div', 'Получено div', 'Профит div', 'Профит/забег', 'Время ч', 'Div/час', 'Смертей'].join(';'));
  for (const g of rep.groups) L.push([g.activity, g.runs, fmt(g.cost), fmt(g.loot), fmt(g.profit), fmt(g.perRun), fmt(g.hours), fmt(g.divph), g.deaths].join(';'));
  L.push('');
  L.push('По каждому забегу');
  L.push(['Дата', 'Время', 'Активность', 'Зона', 'Мин', 'Смертей', 'Потрачено', 'Получено', 'Профит', 'Основа входа', 'Примечание'].join(';'));
  for (const r of (rows || [])) {
    const d = new Date(r.start);
    L.push([d.toLocaleDateString('ru-RU'), d.toLocaleTimeString('ru-RU'), r.activity, r.title, r.minutes, r.deaths, fmt(r.cost), fmt(r.loot), fmt(r.profit), r.costSrc, String(r.note || '').replace(/;/g, ',')].join(';'));
  }
  return '\uFEFF' + L.join('\r\n');
}

// CSV отчёта по крафту
function craftCSV(rep, craft, league, period) {
  const L = [];
  L.push('Отчёт: Крафт   Период: ' + (PERIOD_LABEL[period] || 'весь лог') + '   Лига: ' + (league || ''));
  L.push('Записей: ' + (craft || []).length + ';Вложено div: ' + fmt(rep.total.cost) + ';Вышло div: ' + fmt(rep.total.loot) + ';Профит div: ' + fmt(rep.total.profit));
  L.push('');
  L.push(['Дата', 'Что крафтили', 'Вложено div', 'Вышло div', 'Профит div', 'Примечание'].join(';'));
  for (const c of (craft || []).slice().sort((a, b) => b.ts - a.ts)) {
    const d = new Date(c.ts);
    L.push([d.toLocaleDateString('ru-RU'), c.item, fmt(c.cost), fmt(c.value), fmt((+c.value || 0) - (+c.cost || 0)), String(c.note || '').replace(/;/g, ',')].join(';'));
  }
  return '\uFEFF' + L.join('\r\n');
}

module.exports = { buildRows, groupByActivity, reports, totals, reportCSV, craftCSV, priceLookup, norm, round, enteredMap };

// Что именно вводил игрок по каждой активности — чтобы показывать в интерфейсе.
function enteredMap() {
  const defs = defaults() || {};
  const out = {};
  for (const k in defs) {
    const d = defs[k] || {};
    if (+d.cost || +d.loot || d.entryItem) out[k] = { cost: +d.cost || 0, loot: +d.loot || 0, item: d.entryItem || '' };
  }
  return out;
}
