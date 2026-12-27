// Интерфейс: сводка по активностям + раскрытие по забегам + ручной ввод.
let S = null;              // снимок состояния из main
let tab = 'pinnacle';      // активный отчёт
let open = new Set();      // раскрытые активности
let search = '';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// div -> человекочитаемо: 1.5 -> "1,5", 12 -> "12"
function d(x) {
  const n = +x || 0;
  const r = Math.abs(n) >= 10 ? Math.round(n) : Math.round(n * 100) / 100;
  let s = String(r);
  if (s.indexOf('.') >= 0) s = s.replace('.', ',');
  return s;
}
function dsign(x) {
  const s = d(x);
  return (+x > 0 ? '+' : '') + s;
}
function cls(x) { return (+x > 0.00001 ? 'pos' : (+x < -0.00001 ? 'neg' : '')); }
function dtms(t) { const x = new Date(t); return x.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' }) + ' ' + x.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }); }
function dur(min) {
  min = Math.round(+min || 0);
  if (min < 60) return min + 'м';
  return Math.floor(min / 60) + 'ч ' + (min % 60) + 'м';
}
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toast._t); toast._t = setTimeout(() => { t.hidden = true; }, 2600);
}

// ---------- шапка ----------
function renderHeader() {
  const p = S.prices, l = S.log;
  const upd = p.updatedAt ? new Date(p.updatedAt).toLocaleTimeString('ru-RU') : '—';
  const last = l.lastScan ? new Date(l.lastScan).toLocaleTimeString('ru-RU') : '—';
  $('#sub').innerHTML =
    'лог: ' + esc(l.path.split('/').join('\\').split('\\').pop()) +
    ' · забегов <b>' + l.runs + '</b> · сессий ' + l.sessions +
    (l.span ? ' · ' + esc(l.span.from) + ' → ' + esc(l.span.to) : '') +
    (l.countFrom ? ' · <a href="#" id="undoFrom" title="Вернуть все забеги из лога">считаю с ' + new Date(l.countFrom).toLocaleString('ru-RU') + ' — вернуть весь лог?</a>' : '');
  const undo = document.getElementById('undoFrom');
  if (undo) undo.onclick = async (ev) => {
    ev.preventDefault();
    await window.api.setSetting('countFrom', 0);
    await sync();
    toast('Считаю весь лог');
  };
  $('#divchaos').textContent = p.count ? p.count + ' поз.' : 'нет';
  $('#divchaos').title = 'Цены: ' + p.count + ' позиций, обновлено ' + upd +
    (p.errors && p.errors.length ? '\nОшибки: ' + p.errors.join(', ') : '');
  if (!document.getElementById('league').matches(':focus')) setLeagueValue(S.league);
  document.title = 'PoE 2 Profit — ' + (S.totals ? dsign(S.totals.profit) + ' div' : 'PoE 2 Profit');
  $('#onTop').checked = !!S.settings.onTop;
  return { upd, last };
}

// ---------- карточки итогов ----------
function renderTotals() {
  const t = S.totals;
  const known = S.reports.reduce((s, r) => s + (r.groups || []).filter(g => g.known).length, 0);
  const allActs = S.reports.reduce((s, r) => s + (r.groups || []).length, 0);
  const cards = [
    { k: 'Профит', v: dsign(t.profit) + ' <span style="font-size:13px">div</span>', c: cls(t.profit), big: true, n: 'получено ' + d(t.loot) + ' − вход ' + d(t.cost) },
    { k: 'Div / час', v: d(t.divph), c: cls(t.divph), n: 'игра ' + d(t.playHours) + ' ч' },
    { k: 'Забегов', v: t.runs, n: 'сессий ' + S.log.sessions },
    { k: 'Потрачено', v: d(t.cost) + ' div', c: 'neg', n: 'входы и крафт' },
    { k: 'Получено', v: d(t.loot) + ' div', c: 'pos', n: 'добыча и продажи' },
    { k: 'Активностей', v: allActs, n: 'с цифрами: ' + known }
  ];
  $('#totals').innerHTML = cards.map(c =>
    '<div class="tcard' + (c.big ? ' big' : '') + '"><div class="k">' + c.k + '</div>' +
    '<div class="v ' + (c.c || '') + '">' + c.v + '</div>' +
    '<div class="n">' + esc(c.n) + '</div></div>'
  ).join('');
}

// ---------- переключатель периода ----------
const PERIODS = [
  { k: 'session', t: 'Сессия' },
  { k: 'day', t: 'Сегодня' },
  { k: 'week', t: 'Неделя' },
  { k: 'all', t: 'Весь лог' }
];
function renderPeriods() {
  const cur = S.period || 'all';
  $('#periods').innerHTML = PERIODS.map(p =>
    '<div class="pbtn' + (p.k === cur ? ' on' : '') + '" data-p="' + p.k + '">' + p.t + '</div>').join('') +
    '<div class="pnote">' + (cur === 'all' ? 'все ' + S.log.runs + ' забегов из лога' : 'фильтр по времени') + '</div>';
  $('#periods').querySelectorAll('.pbtn').forEach(el => el.onclick = async () => {
    await window.api.setPeriod(el.dataset.p);
    await sync();
  });
}

// ---------- вкладки отчётов ----------
function renderTabs() {
  const order = ['pinnacle', 'mechanic', 'map', 'craft'];
  const tabs = S.reports.filter(r => order.includes(r.cat))
    .sort((a, b) => order.indexOf(a.cat) - order.indexOf(b.cat));
  if (!tabs.find(t => t.cat === tab)) tab = tabs.length ? tabs[0].cat : 'craft';
  $('#tabs').innerHTML = tabs.map(r => {
    const profit = r.total ? r.total.profit : 0;
    return '<div class="tab' + (r.cat === tab ? ' on' : '') + '" data-cat="' + r.cat + '">' +
      esc(r.label) + ' <span class="c">' + r.count + '</span>' +
      '<span class="c ' + cls(profit) + '">' + dsign(profit) + '</span></div>';
  }).join('');
  $('#tabs').querySelectorAll('.tab').forEach(el => el.onclick = () => { tab = el.dataset.cat; render(); });
}

// ---------- таблица ----------
const COLS = ['Активность', 'Забегов', 'Потратил', 'Получил', 'Профит', ''];

function renderTable() {
  const rep = S.reports.find(r => r.cat === tab);
  $('#thead').innerHTML = '<tr>' + COLS.map((c, i) =>
    '<th' + (i === 0 ? ' class="l"' : '') + '>' + esc(c) + '</th>').join('') + '</tr>';

  if (!rep || !rep.groups || !rep.groups.length) {
    $('#tbody').innerHTML = '';
    showEmpty(rep);
    return;
  }
  $('#empty').hidden = true;

  const groups = rep.groups.filter(g => !search || norm(g.activity).includes(norm(search)));
  let html = '';
  for (const g of groups) {
    const isOpen = open.has(tab + '|' + g.activity);
    html += '<tr class="grp' + (isOpen ? ' open' : '') + '" data-act="' + esc(g.activity) + '">' +
      '<td class="l"><span class="chev">▶</span>' + esc(g.activity) +
      (g.known ? '' : ' <span class="badge unknown">нужен ввод</span>') + '</td>' +
      '<td>' + g.runs + '</td>' +
      '<td class="neg">' + d(g.cost) + '</td>' +
      '<td class="pos">' + d(g.loot) + '</td>' +
      '<td class="' + cls(g.profit) + '"><b>' + dsign(g.profit) + '</b></td>' +
      '<td class="l">' + (g.entered
        ? '<span class="badge myin">мой ввод: −' + d(g.cost) + ' / +' + d(g.loot) + '</span>'
        : '<span class="edit" data-add="' + esc(g.activity) + '">+ цифры</span>') + '</td></tr>';
    if (isOpen) html += '<tr class="det"><td colspan="' + COLS.length + '"><div class="detwrap" data-det="' + esc(g.activity) + '">' + detail(rep, g) + '</div></td></tr>';
  }
  $('#tbody').innerHTML = html;
  bindTable(rep);
}

function showEmpty(rep) {
  const e = $('#empty');
  e.hidden = false;
  const noLog = !S.log.exists;
  const noPrices = !S.prices.count;
  let msg = '';
  if (noLog) msg = '<h3>Не найден лог игры</h3><p>Нажми «Лог» вверху и укажи файл <code>Client.txt</code> — обычно он лежит в<br><code>…\\steamapps\\common\\Path of Exile 2\\logs\\Client.txt</code></p>';
  else if (!rep || !rep.count) msg = S.log.countFrom
    ? '<h3>Счётчик сброшен</h3><p>Показываю только забеги с ' + new Date(S.log.countFrom).toLocaleString('ru-RU') + '. Как только поиграешь — забеги и цифры появятся здесь. Вкладки никуда не денутся.</p>'
    : '<h3>В этом отчёте пока пусто</h3><p>В логе нет забегов этой категории. Открой другую вкладку или нажми «Лог», чтобы перечитать файл.</p>';
  else msg = '<h3>Ничего не найдено</h3><p>Попробуй другое слово в поиске.</p>';
  if (noPrices && !noLog) msg += '<p>Цены не загружены: нажми <b>Цены</b>. Профит покажется в дивайнах после загрузки прайса.</p>';
  e.innerHTML = msg;
}

function norm(s) { return String(s || '').toLowerCase().replace(/ё/g, 'е'); }

function detail(rep, g) {
  const rows = (rep.rows || []).filter(r => (r.activity || r.title) === g.activity);
  rows.sort((a, b) => a.start - b.start);
  if (!rows.length) return '<div class="hint">Нет забегов этой активности в загруженной части данных.</div>';
  let h = '';
  // таблица добычи по предметам: предмет, цена, штуки, сумма
  if (g.items && g.items.length) {
    let sum = 0;
    h += '<h4>Что выпало и почём (за все ' + g.runs + ' забегов)</h4>';
    h += '<table class="runs loot"><thead><tr><th style="text-align:left">Предмет</th><th>Цена div</th><th>Штук</th><th>Сумма div</th></tr></thead><tbody>';
    for (const it of g.items) {
      const s = (+it.qty || 1) * (+it.div || 0);
      sum += s;
      h += '<tr><td style="text-align:left">' + esc(it.name) + '</td><td>' + d(it.div) + '</td><td>' + (+it.qty || 1) + '</td><td class="pos">' + d(s) + '</td></tr>';
    }
    h += '</tbody><tfoot><tr class="sum"><td style="text-align:left">Доход с предметов</td><td></td><td></td><td class="pos"><b>' + d(sum) + '</b></td></tr>' +
      '<tr class="sum"><td style="text-align:left">Расход (вход)</td><td></td><td></td><td class="neg"><b>' + d(g.cost) + '</b></td></tr>' +
      '<tr class="sum"><td style="text-align:left"><b>Прибыль</b></td><td></td><td></td><td class="' + cls(sum - g.cost) + '"><b>' + dsign(sum - g.cost) + '</b></td></tr></tfoot></table>';
  }
  const last = rows.slice(-150);
  h += '<h4>Забег за забегом (' + rows.length + (rows.length > last.length ? ', последние ' + last.length : '') + ')</h4>';
  h += '<table class="runs"><thead><tr><th style="text-align:left">Дата</th><th>Мин</th><th>См</th><th>Потратил</th><th>Получил</th><th>Профит</th><th style="text-align:left">Откуда цифры</th><th></th></tr></thead><tbody>';
  for (const r of last) {
    h += '<tr data-key="' + esc(r.key) + '">' +
      '<td style="text-align:left">' + dtms(r.start) + ' <span style="color:#69708a">' + esc(r.title !== r.activity ? r.title : '') + '</span></td>' +
      '<td>' + r.minutes + '</td>' +
      '<td>' + (r.deaths || '') + '</td>' +
      '<td class="neg">' + d(r.cost) + '</td>' +
      '<td class="pos">' + d(r.loot) + '</td>' +
      '<td class="' + cls(r.profit) + '"><b>' + dsign(r.profit) + '</b></td>' +
      '<td style="text-align:left;color:#8b93a7">' + esc(r.costSrc === '—' ? '' : r.costSrc) + (r.lootSrc !== '—' ? ' + ' + esc(r.lootSrc) : '') + '</td>' +
      '<td style="text-align:left"><span class="edit" data-edit="' + esc(r.key) + '">править</span></td></tr>';
  }
  h += '</tbody><tfoot><tr class="sum"><td style="text-align:left">Итого за ' + rows.length + ' забегов</td>' +
    '<td>' + rows.reduce((s, r) => s + r.minutes, 0) + '</td>' +
    '<td>' + rows.reduce((s, r) => s + (r.deaths || 0), 0) + '</td>' +
    '<td class="neg">' + d(g.cost) + '</td><td class="pos">' + d(g.loot) + '</td>' +
    '<td class="' + cls(g.profit) + '">' + dsign(g.profit) + '</td><td></td><td></td></tr></tfoot></table>';
  return h;
}

function bindTable(rep) {
  $('#tbody').querySelectorAll('tr.grp').forEach(tr => {
    tr.onclick = (ev) => {
      if (ev.target.dataset && ev.target.dataset.add) { quickAdd(ev.target.dataset.add); return; }
      const k = tab + '|' + tr.dataset.act;
      if (open.has(k)) open.delete(k); else open.add(k);
      renderTable();
    };
  });
  $('#tbody').querySelectorAll('[data-edit]').forEach(el => {
    el.onclick = (ev) => { ev.stopPropagation(); openRunEditor(el.dataset.edit); };
  });
  const acts = $('#tbody').querySelectorAll('[data-add]');
  acts.forEach(el => { /* обработчик на строке */ });
}

function renderHint() {
  const rep = S.reports.find(r => r.cat === tab);
  const unknown = rep ? rep.groups.filter(g => !g.known).length : 0;
  $('#hint').innerHTML = tab === 'craft'
    ? 'Отдельный отчёт по крафту: сколько вложил и сколько вышло. Цифры вносишь сам — игра их не пишет.'
    : 'Клик по строке — раскрыть забеги и таблицу добычи (предмет, цена, штуки, доход/расход/прибыль). Кнопка <b>+ цифры</b> — вписать расход и выпавшие предметы, цены подставятся сами.' +
      (tab === 'craft' ? ' Добавить запись — кнопка внизу таблицы.' : '') +
      (unknown ? ' <b>Внимание:</b> у ' + unknown + ' активностей ещё нет цифр — они показаны нулями.' : '');
}

function render() {
  if (!S) return;
  renderHeader();
  renderTotals();
  renderPeriods();
  renderTabs();
  renderHint();
  renderGuide();
  if (tab === 'craft') renderCraft(); else renderTable();
}

// ---------- отчёт «Крафт» ----------
const CCOLS = ['Что крафтили / предмет', 'Раз', 'Вложено div', 'Вышло div', 'Профит', 'Примечание', ''];

function renderCraft() {
  $('#thead').innerHTML = '<tr>' + CCOLS.map((c, i) => '<th' + (i === 0 ? ' class="l"' : '') + '>' + esc(c) + '</th>').join('') + '</tr>';
  const list = (S.craft || []).slice().sort((a, b) => b.ts - a.ts);
  const filtered = list.filter(c => !search || norm(c.item).includes(norm(search)) || norm(c.note).includes(norm(search)));
  if (!filtered.length) {
    $('#tbody').innerHTML = '';
    const e = $('#empty');
    e.hidden = false;
    e.innerHTML = '<h3>Крафт ещё не учтён</h3><p>Здесь ведут отдельный отчёт: сколько вложил в крафт и сколько вышло.<br>' +
      'Нажми «Добавить крафт» — например: <i>5 div на катализаторы → предмет ушёл за 12 div</i>.</p>' +
      '<p><button class="primary" id="craftAdd0">Добавить крафт</button></p>';
    const b = document.getElementById('craftAdd0');
    if (b) b.onclick = () => openCraftEditor(null);
    return;
  }
  $('#empty').hidden = true;
  let html = '';
  for (const c of filtered) {
    const p = (+c.value || 0) - (+c.cost || 0);
    html += '<tr>' +
      '<td class="l">' + esc(c.item || 'без названия') + ' <span class="badge">' + dtms(c.ts) + '</span></td>' +
      '<td>1</td>' +
      '<td class="neg">' + d(c.cost) + '</td>' +
      '<td class="pos">' + d(c.value) + '</td>' +
      '<td class="' + cls(p) + '"><b>' + dsign(p) + '</b></td>' +
      '<td class="l" style="color:#8b93a7">' + esc(c.note || '') + '</td>' +
      '<td class="l"><span class="edit" data-cedit="' + esc(c.id) + '">править</span></td></tr>';
  }
  const cost = filtered.reduce((s, c) => s + (+c.cost || 0), 0);
  const value = filtered.reduce((s, c) => s + (+c.value || 0), 0);
  html += '<tr class="grp"><td class="l"><b>Итого по крафту</b></td><td>' + filtered.length + '</td>' +
    '<td class="neg">' + d(cost) + '</td><td class="pos">' + d(value) + '</td>' +
    '<td class="' + cls(value - cost) + '"><b>' + dsign(value - cost) + '</b></td><td></td>' +
    '<td class="l"><span class="edit" id="craftAdd">+ добавить крафт</span></td></tr>';
  $('#tbody').innerHTML = html;
  $('#tbody').querySelectorAll('[data-cedit]').forEach(el => el.onclick = () => openCraftEditor(el.dataset.cedit));
  const ca = document.getElementById('craftAdd');
  if (ca) ca.onclick = () => openCraftEditor(null);
}

// ---------- редактор забега ----------
let editKey = null;
function findRow(key) {
  for (const rep of S.reports) for (const r of (rep.rows || [])) if (r.key === key) return r;
  return null;
}

function openRunEditor(key) {
  const r = findRow(key);
  if (!r) { toast('Замок не найден — обнови лог'); return; }
  editKey = key;
  $('#modalTitle').innerHTML = esc(r.activity) + ' <span class="badge">' + dtms(r.start) + ' · ' + r.minutes + ' мин</span>';
  $('#modalBody').innerHTML =
    '<div><div class="lab">Потратил, div</div><input id="fCost" type="number" step="0.1" value="' + (r.cost || 0) + '"></div>' +
    '<div><div class="lab">Получил, div</div><input id="fLoot" type="number" step="0.1" value="' + (r.loot || 0) + '"></div>' +
    '<div class="full"><div class="lab">Цена входа — предмет из прайса (можно не искать: укажи сумму выше)</div>' +
    '<div style="display:flex;gap:8px"><input id="fItem" placeholder="напр. Ritualistic Reliquary Key" value="' + esc((r.buy && r.buy[0] && r.buy[0].item) || '') + '">' +
    '<button id="fApply" class="mini">Подставить</button></div>' +
    '<div class="plist" id="fList" hidden></div></div>' +
    '<div class="full"><div class="lab">Примечание</div><textarea id="fNote" rows="2">' + esc(r.note || '') + '</textarea></div>' +
    '<div class="full hint">Сумма = сколько/div ты реально вложил в этот забег (вход + допы). «Получил» — сколько div (или эквивалент по прайсу) ушло с этого забега: добыча + продажи.</div>';
  $('#modalDel').hidden = false;
  $('#modalDel').textContent = 'Удалить учёт';
  $('#modal').hidden = false;
  bindItemPicker();
}

function openCraftEditor(id) {
  const c = id ? (S.craft || []).find(x => x.id === id) : null;
  editKey = 'craft:' + (c ? c.id : 'new');
  $('#modalTitle').textContent = c ? 'Правка крафта' : 'Новая крафт-запись';
  $('#modalBody').innerHTML =
    '<div class="full"><div class="lab">Что крафтили (предмет/проект)</div><input id="cItem" value="' + esc(c ? c.item : '') + '" placeholder="напр. 6-link Копейщицы / катализатор на перчатку"></div>' +
    '<div><div class="lab">Вложено, div</div><input id="cCost" type="number" step="0.1" value="' + (c ? (c.cost || 0) : 0) + '"></div>' +
    '<div><div class="lab">Вышло (продажа/оценка), div</div><input id="cValue" type="number" step="0.1" value="' + (c ? (c.value || 0) : 0) + '"></div>' +
    '<div class="full"><div class="lab">Примечание</div><textarea id="cNote" rows="2">' + esc(c ? c.note : '') + '</textarea></div>';
  $('#modalDel').hidden = !c;
  $('#modal').hidden = false;
}

async function saveModal() {
  if (!editKey) return closeModal();
  if (editKey === 'export') { await doExport(); return; }
  if (editKey.indexOf('default:') === 0) {
    const act = editKey.slice(8);
    const cv = $('#fCost').value, lv = $('#fLoot').value;
    const items = editItems.filter(x => x.name.trim());
    const patch = {
      cost: cv === '' ? null : (+cv || 0),
      loot: lv === '' ? null : (+lv || 0),
      items: items
    };
    await window.api.setDefault(act, patch);
    closeModal(); await sync(); toast('Записано для: ' + act); return;
  }
  if (editKey.indexOf('craft:') === 0) {
    const id = editKey.slice(6);
    const body = { item: $('#cItem').value, cost: +$('#cCost').value || 0, value: +$('#cValue').value || 0, note: $('#cNote').value };
    if (id === 'new') await window.api.addCraft(body); else await window.api.patchCraft(id, body);
  } else {
    const patch = { cost: +$('#fCost').value || 0, loot: +$('#fLoot').value || 0, note: $('#fNote').value };
    const it = $('#fItem').value.trim();
    if (it) patch.entryItem = it;
    await window.api.patchRun(editKey, patch);
  }
  closeModal();
  await sync();
  toast('Сохранено');
}

async function delModal() {
  if (!editKey) return;
  if (editKey.indexOf('default:') === 0) {
    if (!(await window.api.ask({ title: 'Забыть цифры', message: 'Убрать введённые цифры для «' + editKey.slice(8) + '»?', ok: 'Убрать' }))) return;
    await window.api.setDefault(editKey.slice(8), { cost: null, loot: null, entryItem: '', items: [] });
    closeModal(); await sync(); toast('Сброшено'); return;
  }
  if (editKey.indexOf('craft:') === 0) {
    const id = editKey.slice(6);
    if (id !== 'new') await window.api.dropCraft(id);
  } else {
    if (!(await window.api.ask({ title: 'Убрать учёт', message: 'Убрать введённые цифры этого забега?', ok: 'Убрать' }))) return;
    await window.api.dropRun(editKey);
  }
  closeModal();
  await sync();
  toast('Удалено');
}

function closeModal() {
  $('#modal').hidden = true; editKey = null;
  const sv = $('#modalSave'); if (sv) sv.textContent = 'Сохранить';
}

// ---------- окно «что выгрузить в Excel» ----------
function openExportModal() {
  if (!S || !S.reports) { toast('Данные ещё не загрузились'); return; }
  editKey = 'export';
  const CATS = [['pinnacle', 'Верховные боссы'], ['mechanic', 'Механики Атласа'], ['map', 'Карты'], ['craft', 'Крафт']];
  let body = '<div class="full hint">Отметь, что положить в файл Excel. Снимешь галку — лист не попадёт в книгу.</div>';
  body += '<div class="xpicks">';
  for (const [cat, label] of CATS) {
    const rep = S.reports.find(r => r.cat === cat);
    const n = rep && rep.groups ? rep.groups.filter(g => g.runs).length : 0;
    const cnt = cat === 'craft' ? (S.craft || []).length : n;
    body += '<label class="xrow' + (cnt ? '' : ' off') + '">' +
      '<input type="checkbox" data-cat="' + cat + '"' + (cnt || cat === tab ? ' checked' : '') + '>' +
      '<b>' + label + '</b><span>' + (cnt ? (cat === 'craft' ? cnt + ' записей' : cnt + ' активностей') : 'пусто') + '</span></label>';
  }
  body += '</div>';
  body += '<div class="xquick"><span class="q" id="xAll">выбрать всё</span><span class="q" id="xNone">снять всё</span>' +
    '<span class="q" id="xHere">только эта вкладка</span></div>';
  body += '<div class="xwhat">' +
    '<label><input type="checkbox" id="xSummary" checked> сводка (строка на активность + ИТОГО)</label>' +
    '<label><input type="checkbox" id="xRuns" checked> забеги по отдельности</label>' +
    '<label><input type="checkbox" id="xLoot" checked> таблицы добычи по предметам</label></div>';
  // отдельные листы: кто именно
  body += '<div class="xper"><label class="xtop"><input type="checkbox" id="xPer" checked> <b>отдельный лист на каждого босса</b> (забеги + добыча + прибыль)</label>' +
    '<div class="xsearch"><input id="xActQ" placeholder="фильтр по имени, напр. Арбитр"></div>' +
    '<div class="xacts" id="xActs"></div>' +
    '<div class="xquick2"><span class="q" id="xActAll">отметить всех</span><span class="q" id="xActNone">снять всех</span></div></div>';
  $('#modalTitle').textContent = 'Что выгрузить в Excel?';
  $('#modalBody').innerHTML = body;
  $('#modalDel').hidden = true;
  const sv = $('#modalSave');
  sv.textContent = 'Выгрузить';
  $('#modal').hidden = false;

  const boxes = () => [...document.querySelectorAll('#modalBody [data-cat]')];
  $('#xAll').onclick = () => boxes().forEach(b => b.checked = true);
  $('#xNone').onclick = () => boxes().forEach(b => b.checked = false);
  $('#xHere').onclick = () => boxes().forEach(b => b.checked = b.dataset.cat === tab);

  // список активностей по отмеченным вкладкам
  function actList() {
    const cats = boxes().filter(b => b.checked).map(b => b.dataset.cat);
    const out = [];
    for (const rep of S.reports) {
      if (cats.indexOf(rep.cat) < 0 || rep.cat === 'craft') continue;
      for (const g of rep.groups || []) {
        if (!g.runs) continue;
        out.push({ act: g.activity, cat: rep.cat, label: rep.label, runs: g.runs, profit: g.profit });
      }
    }
    out.sort((a, b) => (a.cat === b.cat ? 0 : a.cat === 'pinnacle' ? -1 : b.cat === 'pinnacle' ? 1 : 0) || b.runs - a.runs || a.act.localeCompare(b.act, 'ru'));
    return out;
  }
  const savedChecks = {};
  function renderActs() {
    const q = ($('#xActQ').value || '').toLowerCase();
    const list = actList().filter(x => !q || x.act.toLowerCase().indexOf(q) >= 0);
    const per = $('#xPer').checked;
    $('#xActs').innerHTML = list.length ? list.map(x => {
      const def = x.cat !== 'map'; // карт по умолчанию не отмечаем — их сотни
      const ck = savedChecks[x.act] !== undefined ? savedChecks[x.act] : def;
      return '<label class="xact"><input type="checkbox" data-act="' + esc(x.act) + '"' + (ck ? ' checked' : '') + '>' +
        '<b>' + esc(x.act) + '</b><span>' + x.runs + ' заб.</span></label>';
    }).join('') : '<div class="xnone">Нет забегов в выбранных вкладках</div>';
    $('#xActs').style.display = per ? '' : 'none';
    $('#xActs').querySelectorAll('[data-act]').forEach(el => el.onchange = () => savedChecks[el.dataset.act] = el.checked);
  }
  boxes().forEach(b => b.onchange = renderActs);
  $('#xPer').onchange = renderActs;
  $('#xActQ').oninput = renderActs;
  $('#xActAll').onclick = () => $('#xActs').querySelectorAll('[data-act]').forEach(el => { el.checked = true; savedChecks[el.dataset.act] = true; });
  $('#xActNone').onclick = () => $('#xActs').querySelectorAll('[data-act]').forEach(el => { el.checked = false; savedChecks[el.dataset.act] = false; });
  renderActs();
}

async function doExport() {
  const cats = [...document.querySelectorAll('#modalBody [data-cat]:checked')].map(x => x.dataset.cat);
  const acts = $('#xPer').checked
    ? [...document.querySelectorAll('#xActs [data-act]:checked')].map(x => x.dataset.act)
    : [];
  if (!cats.length && !acts.length) { toast('Отметь хотя бы одну вкладку'); return; }
  const pick = {
    cats, acts,
    summary: $('#xSummary').checked,
    runs: $('#xRuns').checked,
    loot: $('#xLoot').checked
  };
  closeModal();
  const r = await window.api.exportXlsx(tab, pick);
  if (r && r.ok) toast(r.opened ? 'Excel открыт: ' + (r.file || '').split('\\').pop() : 'Файл в папке «Документы»: ' + (r.file || '').split('\\').pop());
  else if (r && r.error) toast('Не вышло: ' + r.error);
}

// ---------- связь и поддержка ----------
function L() { return (S && S.links) || { mail: '', donate: {} }; }

function openContact() {
  editKey = null;
  const l = L();
  $('#modalTitle').textContent = 'Связь с разработчиком';
  $('#modalBody').innerHTML =
    '<div class="full contact">' +
    '<p>Нашёл баг, есть идея или вопрос по программе — напиши на почту:</p>' +
    '<div class="mailrow"><a class="maillink" id="mailLink">✉ ' + esc(l.mail) + '</a>' +
    '<span class="q" id="mailCopy">скопировать</span></div>' +
    '<p class="note">Если пишешь про ошибку — приложи, по возможности, скриншот и опиши, что делал перед этим. Так починю быстрее.</p>' +
    '</div>';
  $('#modalDel').hidden = true;
  $('#modalSave').textContent = 'Закрыть';
  $('#modal').hidden = false;
  $('#mailLink').onclick = () => window.api.openExternal('mailto:' + l.mail);
  $('#mailCopy').onclick = () => {
    const t = l.mail;
    const ta = document.createElement('textarea');
    ta.value = t; document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); toast('Почта скопирована: ' + t); }
    catch (e) { toast(t); }
    document.body.removeChild(ta);
  };
}

function openDonate() {
  editKey = null;
  const l = L(), d = l.donate || {};
  const rows = [];
  const way = (icon, title, desc, url, copyText) => {
    rows.push('<div class="dway">' +
      '<div class="dhead"><span class="dico">' + icon + '</span><b>' + title + '</b>' +
      (url ? '<span class="q" data-go="' + esc(url) + '">открыть</span>' : '') +
      (copyText ? '<span class="q" data-copy="' + esc(copyText) + '">скопировать</span>' : '') + '</div>' +
      '<div class="ddesc">' + desc + '</div>' +
      (copyText ? '<div class="dval">' + esc(copyText) + '</div>' : '') +
      '</div>');
  };
  if (d.donationalerts) way('🎯', 'DonateAlerts', 'Разовый перевод картой, СБП или балансом. Самый простой способ.', d.donationalerts);
  if (d.boosty) way('⭐', 'Boosty', 'Подписка или разовая поддержка, как на Patreon.', d.boosty);
  if (d.sbp && d.sbp.phone) way('📱', 'СБП · ' + (d.sbp.bank || 'банк'), 'Перевод по номеру телефона в приложении любого банка: СБП → «по номеру телефона».', '', d.sbp.phone);
  if (d.card) way('💳', 'Карта', 'Перевод на карту (СБП по номеру телефона или по номеру карты).', '', d.card);
  if (d.usdt) way('🪙', 'USDT (TRC-20)', 'Крипто-кошелёк. Отправь на адрес ниже.', '', d.usdt);
  const any = rows.length;
  $('#modalTitle').textContent = 'Поддержать разработчика';
  $('#modalBody').innerHTML =
    '<div class="full donate">' +
    '<p>Программа бесплатная и без рекламы. Если она сэкономила тебе время — можешь поддержать, это мотивация делать новые фичи и чинить баги быстрее.</p>' +
    (any ? '<div class="dways">' + rows.join('') + '</div>'
         : '<div class="dnone">Способы оплаты разработчик ещё не добавил. Загляни позже или напиши на ' + esc(l.mail) + '.</div>') +
    '<p class="note">Ничего не обязательно — программа работает одинаково в любом случае.</p>' +
    '</div>';
  $('#modalDel').hidden = true;
  $('#modalSave').textContent = 'Закрыть';
  $('#modal').hidden = false;
  $('#modalBody').querySelectorAll('[data-go]').forEach(el => el.onclick = () => window.api.openExternal(el.dataset.go));
  $('#modalBody').querySelectorAll('[data-copy]').forEach(el => el.onclick = () => {
    const t = el.dataset.copy;
    const ta = document.createElement('textarea');
    ta.value = t; document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); toast('Скопировано'); } catch (e) { toast(t); }
    document.body.removeChild(ta);
  });
}

// простая инструкция «что делать» — для тех, кто открыл программу впервые
function openHelp() {
  editKey = null;
  $('#modalTitle').textContent = 'Как пользоваться — 3 шага';
  $('#modalBody').innerHTML =
    '<div class="steps">' +
    '<div class="step"><b>1. Забеги уже в таблице.</b> Программа читает лог игры и сама видит, сколько раз и сколько времени ты бегал каждого босса. Больше ничего искать не надо.</div>' +
    '<div class="step"><b>2. Впиши цифры босса.</b> Нажми <span class="k">+ цифры</span> в строке босса. Два поля:<br>' +
    '— «сколько всего потратил» — сумма за все забеги (купил проходок на 20 div → пишешь 20);<br>' +
    '— «что выпало и продал» — вписываешь предметы (цена подставится сама) ИЛИ просто общую сумму, которую выручил с лута.</div>' +
    '<div class="step"><b>3. Смотри профит.</b> В строке босса появится «Профит» и зелёная плашка «мой ввод». Клик по строке — таблица добычи по предметам: Доход / Расход / Прибыль. Кнопка <b>Excel</b> — выбрать, что выгрузить (вкладки и листы), <b>Excel всё</b> — сразу весь отчёт.</div>' +
    '<div class="step note">Почему доход не считается сам: игра в свой лог НЕ пишет, что выпало и за сколько продало. Поэтому доход — один твой ввод. Это 10 секунд на босса после фарма.</div>' +
    '</div>';
  $('#modalDel').hidden = true;
  $('#modalSave').textContent = 'Понятно';
  $('#modal').hidden = false;
}

function renderGuide() {
  const el = $('#guide');
  if (!el) return;
  const rep = S.reports.find(r => r.cat === tab);
  const known = rep && rep.groups ? rep.groups.filter(x => x.entered).length : 0;
  if (!rep || !rep.groups || !rep.groups.length || known || tab === 'craft') { el.hidden = true; return; }
  el.hidden = false;
  el.innerHTML = '<b>Что делать:</b> нажми <span class="k">+ цифры</span> в строке босса → впиши, сколько потратил на проходки и сколько получил с лута (одной суммой или по предметам — цены сами подставятся). Профит посчитается сам. <span class="k" id="guideHelp">Показать инструкцию целиком</span>';
  const gh = document.getElementById('guideHelp');
  if (gh) gh.onclick = openHelp;
}

// ---------- синхронизация ----------
async function sync() {
  try { S = await window.api.snapshot(); } catch (e) { toast('Ошибка данных: ' + e); return; }
  render();
}

// ---------- лига: выпадающий список реальных лиг poe.ninja ----------
let LEAGUES = [];
function setLeagueValue(cur) {
  const sel = document.getElementById('league');
  if (!sel) return;
  if (cur && LEAGUES.indexOf(cur) < 0) { LEAGUES.unshift(cur); }
  sel.innerHTML = LEAGUES.map(l => '<option value="' + esc(l) + '">' + esc(l) + '</option>').join('');
  if (cur) sel.value = cur;
}
async function loadLeagues() {
  const r = await window.api.leagues();
  if (r && r.ok && r.leagues && r.leagues.length) {
    LEAGUES = r.leagues;
    if (S) setLeagueValue(S.league);
  }
}

function bind() {
  $('#btnScan').onclick = async () => { toast('Читаю лог…'); const r = await window.api.rescan(); await sync(); toast(r && r.ok ? 'Забегов: ' + r.runs : 'Лог не читается'); };
  $('#btnPrices').onclick = async () => { toast('Качаю цены poe.ninja…'); const r = await window.api.refreshPrices(); await sync(); toast(r && r.ok ? 'Прайс: ' + r.count + ' позиций' : 'Не удалось: ' + (r && r.error)); };
  $('#league').onchange = async (e) => { toast('Лига: ' + e.target.value); const r = await window.api.setLeague(e.target.value); await sync(); toast(r && r.ok ? ('Цены: ' + r.count + ' шт.' + (r.src && r.src !== r.league ? ' (как в лиге ' + r.src + ')' : '')) : ('В этой лиге нет прайса на poe.ninja: ' + (r && r.error || ''))); };
  $('#q').oninput = (e) => { search = e.target.value || ''; render(); };
  $('#onTop').onchange = (e) => window.api.setOnTop(e.target.checked);
  $('#btnReset').onclick = async () => {
    const r = await window.api.resetAll();
    await sync();
    if (r && r.ok) toast(r.zeroRuns ? 'Цифры убраны, отсчёт с сейчас' : 'Все цифры убраны');
  };
  $('#btnHelp').onclick = openHelp;
  $('#btnContact').onclick = openContact;
  $('#btnDonate').onclick = openDonate;
  $('#btnXlsx').onclick = openExportModal;
  $('#btnXlsxAll').onclick = async () => { const r = await window.api.exportXlsxAll(); if (r && r.ok) toast(r.opened ? 'Excel открыт' : 'Файл в папке «Документы»: ' + (r.file || '').split('\\').pop()); else toast('Не вышло: ' + (r && r.error)); };
  $('#modalSave').onclick = saveModal;
  $('#modalCancel').onclick = closeModal;
  $('#modalDel').onclick = delModal;
  $('#modal').onclick = (e) => { if (e.target.id === 'modal') closeModal(); };
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeModal();
    if (e.key === 'F5') { e.preventDefault(); sync(); }
  });
  window.api.onState((s) => { S = s; render(); });
}

async function quickAdd(act) {
  // сколько забегов у этой активности в текущем отчёте — нужно для подсказки
  const rep = S.reports.find(r => r.cat === tab);
  const g = rep && rep.groups ? rep.groups.find(x => x.activity === act) : null;
  openDefaultEditor(act, g ? g.runs : 0);
}

// ввод цифр по активности: сумма входа + список добычи (как таблица Qordes)
let editItems = [];

function openDefaultEditor(act, nRuns) {
  const D = (S.settings.defaults || {})[act] || {};
  editKey = 'default:' + act;
  editItems = (D.items || []).map(x => ({ name: x.name, qty: +x.qty || 1, div: +x.div || 0 }));
  $('#modalTitle').innerHTML = 'Цифры: ' + esc(act) + ' <span class="badge">забегов: ' + nRuns + '</span>';
  $('#modalBody').innerHTML =
    '<div class="full"><div class="lab big">Сколько всего потратил на этого босса (за все забеги), div</div>' +
    '<input id="fCost" type="number" step="0.1" placeholder="напр. 20" value="' + (D.cost != null ? D.cost : '') + '"></div>' +
    '<div class="full"><div class="lab big">Что выпало и продал (пиши предметы — цена подставится сама)</div>' +
    '<div id="itemsBox"></div>' +
    '<div style="margin-top:6px"><span class="edit" id="addItem">+ добавить предмет</span>' +
    '<span style="float:right" id="itemsSum"></span></div></div>' +
    '<div class="full"><div class="lab big">…или получил просто общей суммой, div (если список выше пустой)</div>' +
    '<input id="fLoot" type="number" step="0.1" placeholder="напр. 14" value="' + (D.loot != null ? D.loot : '') + '"></div>' +
    '<div class="full hint">Предметы: вписываешь название — программа сама находит цену в прайсе poe.ninja. Сумма списка = доход с этого босса. Это касается только «' + esc(act) + '».</div>';
  drawItems();
  $('#addItem').onclick = () => { editItems.push({ name: '', qty: 1, div: 0 }); drawItems(); };
  $('#modalDel').hidden = !(+D.cost || +D.loot || editItems.length);
  $('#modalDel').textContent = 'Забыть эти цифры';
  $('#modal').hidden = false;
  setTimeout(() => { const f = $('#fCost'); if (f) f.focus(); }, 50);
}

function itemsTotal() {
  return editItems.reduce((s, it) => s + (it.qty || 1) * (it.div || 0), 0);
}

function drawItems() {
  const box = document.getElementById('itemsBox');
  if (!box) return;
  let h = '';
  editItems.forEach((it, i) => {
    h += '<div class="irow" data-i="' + i + '">' +
      '<input class="iname" value="' + esc(it.name) + '" placeholder="напр. Божественная сфера">' +
      '<input class="iqty" type="number" min="1" step="1" value="' + (it.qty || 1) + '" title="штуки">' +
      '<span class="iprice">' + d(it.div) + ' div</span>' +
      '<span class="ix" title="убрать">✕</span></div>';
  });
  box.innerHTML = h;
  const sum = document.getElementById('itemsSum');
  if (sum) sum.innerHTML = 'итого добыча: <b>' + d(itemsTotal()) + ' div</b>';
  box.querySelectorAll('.irow').forEach(row => {
    const i = +row.dataset.i;
    const nm = row.querySelector('.iname');
    nm.oninput = () => { editItems[i].name = nm.value; searchPrice(nm, i); };
    row.querySelector('.iqty').oninput = (e) => { editItems[i].qty = +e.target.value || 1; refreshSum(); };
    row.querySelector('.ix').onclick = () => { editItems.splice(i, 1); drawItems(); };
  });
}
function refreshSum() {
  const sum = document.getElementById('itemsSum');
  if (sum) sum.innerHTML = 'итого добыча: <b>' + d(itemsTotal()) + ' div</b>';
}

let priceTimer = null;
function searchPrice(input, idx) {
  clearTimeout(priceTimer);
  priceTimer = setTimeout(() => {
    const q = input.value.trim();
    if (q.length < 2) return;
    window.api.priceSearch(q).then(list => {
      const hit = list && list.find(x => norm(x.name) === norm(q)) || (list && list[0]);
      if (hit) {
        editItems[idx].div = hit.div;
        editItems[idx].name = hit.name;
        const row = document.querySelector('.irow[data-i="' + idx + '"]');
        if (row) row.querySelector('.iprice').textContent = d(hit.div) + ' div';
        refreshSum();
      }
    });
  }, 350);
}

function bindItemPicker() {
  const li = $('#fItem'), lst = $('#fList');
  if (!li) return;
  let timer = null;
  const draw = (items) => {
    if (!items || !items.length) { lst.hidden = true; return; }
    lst.hidden = false;
    lst.innerHTML = items.slice(0, 25).map(i =>
      '<div data-div="' + i.div + '" data-name="' + esc(i.name) + '"><span>' + esc(i.name) +
      ' <span style="color:#69708a;font-size:11px">' + esc(i.type) + '</span></span><b>' + d(i.div) + ' div</b></div>').join('');
    lst.querySelectorAll('div[data-name]').forEach(el => el.onclick = () => { li.value = el.dataset.name; $('#fCost').value = el.dataset.div; lst.hidden = true; });
  };
  li.oninput = () => { clearTimeout(timer); timer = setTimeout(() => { const q = li.value.trim(); if (q.length < 2) { lst.hidden = true; return; } window.api.priceSearch(q).then(draw); }, 160); };
  $('#fApply').onclick = () => { const q = li.value.trim(); if (q) window.api.priceSearch(q).then(it => { if (it && it.length) { li.value = it[0].name; $('#fCost').value = it[0].div; } else toast('Не нашёл в прайсе'); }); };
}

window.addEventListener('DOMContentLoaded', async () => {
  bind();
  await sync();
  loadLeagues();
  if (!S || !S.prices.count) toast('Цены не загружены — нажми «Цены»');
  // при первом запуске сами показываем инструкцию (если цифр ещё нет вообще)
  try {
    const hasEntered = S && S.reports && S.reports.some(r => (r.groups || []).some(g => g.entered));
    if (!localStorage.getItem('helpSeen')) { if (!hasEntered) openHelp(); localStorage.setItem('helpSeen', '1'); }
  } catch (e) {}
});

