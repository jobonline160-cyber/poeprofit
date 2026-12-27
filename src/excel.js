// Сборка книги Excel из снимка состояния программы.
// Лист «Сводка» — одна строка на активность + ИТОГО. Далее лист «Забег за забегом».
// Плюс лист по каждому боссу, где вписана добыча по предметам (как таблица Qordes).
const { buildWorkbook, S } = require('./xlsx');

const num = (v) => ({ v: +v || 0, s: S.N });
const prf = (v) => ({ v: +v || 0, s: S.P });

function summaryRows(rep) {
  const rows = [[
    { v: 'Активность', s: S.H }, { v: 'Забегов', s: S.H }, { v: 'Потратил div', s: S.H },
    { v: 'Получил div', s: S.H }, { v: 'Профит div', s: S.H }, { v: 'Профит/забег', s: S.H },
    { v: 'Часов', s: S.H }, { v: 'Div/час', s: S.H }, { v: 'Смертей', s: S.H }, { v: 'Мой ввод', s: S.H }
  ]];
  for (const g of rep.groups) {
    rows.push([
      g.activity, g.runs, num(g.cost), num(g.loot), prf(g.profit), prf(g.perRun),
      num(g.hours), num(g.divph), g.deaths,
      g.entered ? '−' + (g.entered.cost || 0) + ' / +' + (g.entered.loot || 0) : 'нет'
    ]);
  }
  const t = rep.total || {};
  rows.push([
    { v: 'ИТОГО', s: S.H }, { v: rep.count || 0, s: S.H }, { v: +t.cost || 0, s: S.H },
    { v: +t.loot || 0, s: S.H }, { v: +t.profit || 0, s: S.H }, '', { v: +t.playHours || 0, s: S.H },
    { v: +t.divph || 0, s: S.H }, '', ''
  ]);
  return rows;
}

function runRows(rows) {
  const out = [[
    { v: 'Дата', s: S.H }, { v: 'Время', s: S.H }, { v: 'Активность', s: S.H }, { v: 'Зона', s: S.H },
    { v: 'Минут', s: S.H }, { v: 'Смертей', s: S.H }, { v: 'Потратил div', s: S.H },
    { v: 'Получил div', s: S.H }, { v: 'Профит div', s: S.H }, { v: 'Откуда цифра', s: S.H }, { v: 'Примечание', s: S.H }
  ]];
  for (const r of rows) {
    const d = new Date(r.start);
    out.push([
      d.toLocaleDateString('ru-RU'), d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }),
      r.activity, r.title, r.minutes, r.deaths || 0,
      num(r.cost), num(r.loot), prf(r.profit),
      (r.costSrc !== '—' ? r.costSrc : '') + (r.lootSrc !== '—' ? ' + ' + r.lootSrc : ''),
      r.note || ''
    ]);
  }
  return out;
}

function craftRows(craft) {
  const out = [[
    { v: 'Дата', s: S.H }, { v: 'Что крафтили', s: S.H }, { v: 'Вложено div', s: S.H },
    { v: 'Вышло div', s: S.H }, { v: 'Профит div', s: S.H }, { v: 'Примечание', s: S.H }
  ]];
  let csum = 0, vsum = 0;
  for (const c of (craft || []).slice().sort((a, b) => b.ts - a.ts)) {
    const d = new Date(c.ts);
    const p = (+c.value || 0) - (+c.cost || 0);
    csum += +c.cost || 0; vsum += +c.value || 0;
    out.push([d.toLocaleDateString('ru-RU') + ' ' + d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }),
      c.item || 'без названия', num(c.cost), num(c.value), prf(p), c.note || '']);
  }
  out.push([{ v: 'ИТОГО', s: S.H }, '', { v: csum, s: S.H }, { v: vsum, s: S.H }, { v: vsum - csum, s: S.H }, '']);
  return out;
}

function lootRows(g) {
  const rows = [[
    { v: 'Что выпало / продал', s: S.H }, { v: 'Штук', s: S.H }, { v: 'Цена div', s: S.H }, { v: 'Сумма div', s: S.H }
  ]];
  let sum = 0;
  for (const it of g.items || []) {
    const s = (+it.qty || 1) * (+it.div || 0);
    sum += s;
    rows.push([it.name, (+it.qty || 1), num(it.div), num(s)]);
  }
  rows.push([{ v: 'Доход с предметов', s: S.H }, '', '', { v: sum, s: S.H }]);
  rows.push([{ v: 'Расход (вход)', s: S.H }, '', '', { v: -g.cost, s: S.H }]);
  rows.push([{ v: 'ПРИБЫЛЬ', s: S.H }, '', '', { v: sum - g.cost, s: S.H }]);
  return rows;
}

// Excel не любит []:*?/\ в именах листов — чистим и режем до 31 символа
function sheetName(s) {
  return String(s).replace(/[[\]:*?/\\]/g, '-').replace(/\s+/g, ' ').trim().slice(0, 31) || 'Лист';
}

// Отдельный лист на одну активность: шапка-итог + забеги поштучно + добыча по предметам.
function activitySheet(g, rows) {
  const out = [];
  out.push([{ v: g.activity, s: S.H }, '', '', '', '', '', '']);
  out.push([
    { v: 'Забегов', s: S.H }, { v: 'Потратил div', s: S.H }, { v: 'Получил div', s: S.H },
    { v: 'Профит div', s: S.H }, { v: 'Профит/забег', s: S.H }, { v: 'Часов', s: S.H }, { v: 'Смертей', s: S.H }
  ]);
  out.push([g.runs, num(g.cost), num(g.loot), prf(g.profit), prf(g.perRun), num(g.hours), g.deaths || 0]);
  out.push([]);
  out.push([{ v: 'ЗАБЕГ ЗА ЗАБЕГОМ', s: S.H }]);
  out.push([
    { v: 'Дата', s: S.H }, { v: 'Время', s: S.H }, { v: 'Зона', s: S.H }, { v: 'Минут', s: S.H },
    { v: 'Смертей', s: S.H }, { v: 'Потратил div', s: S.H }, { v: 'Получил div', s: S.H }, { v: 'Профит div', s: S.H }
  ]);
  for (const r of rows || []) {
    const d = new Date(r.start);
    out.push([
      d.toLocaleDateString('ru-RU'), d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }),
      r.title, r.minutes, r.deaths || 0, num(r.cost), num(r.loot), prf(r.profit)
    ]);
  }
  out.push([]);
  out.push([{ v: 'ДОБЫЧА ПО ПРЕДМЕТАМ', s: S.H }]);
  const it = (g.items && g.items.length ? g.items : []).slice();
  out.push([{ v: 'Что выпало / продал', s: S.H }, { v: 'Штук', s: S.H }, { v: 'Цена div', s: S.H }, { v: 'Сумма div', s: S.H }]);
  let sum = 0;
  if (!it.length) out.push(['предметы не вносились — учти через «+ цифры»', '', '', '']);
  for (const x of it) {
    const s = (+x.qty || 1) * (+x.div || 0);
    sum += s;
    out.push([x.name, (+x.qty || 1), num(x.div), num(s)]);
  }
  out.push([{ v: 'Доход с предметов', s: S.H }, '', '', { v: sum, s: S.H }]);
  out.push([{ v: 'Расход (вход)', s: S.H }, '', '', { v: -g.cost, s: S.H }]);
  out.push([{ v: 'ПРИБЫЛЬ', s: S.H }, '', '', { v: sum - g.cost, s: S.H }]);
  return { name: sheetName(g.activity), freeze: 1, widths: [30, 12, 22, 9, 9, 13, 13, 13], rows: out };
}

// snap — снимок состояния (как в интерфейсе). periodLabel — подпись периода.
// pick — что именно выгружать: { cats: ['bosses',...], sheets: { summary, runs, loot } }.
// Без pick — выгружается всё (кнопка «Excel всё»).
function workbook(snap, periodLabel, pick) {
  const cats = pick ? (pick.cats || []) : null;
  const acts = pick && pick.acts && pick.acts.length ? pick.acts : null;
  const want = pick && pick.sheets ? pick.sheets : { summary: true, runs: true, loot: true };
  const sheets = [];
  const used = {};
  const uniq = (n) => { let x = n; let i = 2; while (used[x]) x = n.slice(0, 27) + ' (' + i++ + ')'; used[x] = 1; return x; };
  // отдельные листы на выбранных активностей (боссов) — в первую очередь
  if (acts) {
    for (const rep of snap.reports) {
      if (rep.cat === 'craft') continue;
      for (const g of rep.groups || []) {
        if (acts.indexOf(g.activity) < 0) continue;
        const rows = (rep.rows || []).filter(r => r.activity === g.activity);
        const sh = activitySheet(g, rows);
        sh.name = uniq(sh.name);
        sheets.push(sh);
      }
    }
  }
  for (const rep of snap.reports) {
    if (cats && cats.indexOf(rep.cat) < 0) continue;
    if (!rep.groups || !rep.groups.length) continue;
    if (rep.cat === 'craft') {
      sheets.push({ name: uniq('Крафт'), freeze: 1, widths: [18, 34, 12, 12, 12, 30], rows: craftRows(snap.craft) });
      continue;
    }
    if (want.summary) sheets.push({ name: uniq(rep.label + ' — сводка'), freeze: 1, widths: [34, 9, 12, 12, 12, 12, 8, 9, 9, 14], rows: summaryRows(rep) });
    if (want.runs) sheets.push({ name: uniq(rep.label + ' — забеги'), freeze: 1, widths: [12, 8, 30, 22, 8, 8, 12, 12, 12, 26, 24], rows: runRows(rep.rows || []) });
    if (want.loot) for (const g of rep.groups) {
      if (acts && acts.indexOf(g.activity) >= 0) continue; // уже есть отдельный лист этого босса
      if (g.items && g.items.length) sheets.push({ name: uniq(sheetName(g.activity)), freeze: 1, widths: [34, 8, 12, 12], rows: lootRows(g) });
    }
  }
  if (!sheets.length) sheets.push({ name: 'Пусто', rows: [['Нет данных для экспорта — введи цифры по активностям.'], [], [{ v: 'Период: ' + periodLabel }]] });
  return buildWorkbook(sheets);
}

module.exports = { workbook };
