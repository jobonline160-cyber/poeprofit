// PoE 2 Profit Tracker — главный процесс.
// Читает Client.txt (только чтение!), тянет цены с poe.ninja, хранит всё локально.
// В игру не вмешивается: память не читает, хуков не ставит, фокус не перехватывает.
const { app, BrowserWindow, ipcMain, dialog, Menu, Tray, nativeImage, shell, screen } = require('electron');
const path = require('path');
const fs = require('fs');
const chokidar = requireSafe('chokidar');
const { parse, readLog } = require('./src/log');
const { buildRows, reports, totals, reportCSV, craftCSV } = require('./src/engine');
const { workbook } = require('./src/excel');
const store = require('./src/store');
const { PriceBook, loadPrices, fetchLeagues, priceLeague } = require('./src/prices');
const { CAT_LABELS } = require('./src/areas');
const LINKS = require('./src/links');

function requireSafe(m) { try { return require(m); } catch (e) { return null; } }

const DEFAULT_LEAGUE = 'Conquerors of Wraeclast';
const PERIOD_LABEL = { all: 'весь лог', session: 'сессия', day: 'сегодня', week: 'неделя' };
const LOG_CANDIDATES = [
  'C:/Program Files (x86)/Steam/steamapps/common/Path of Exile 2/logs/Client.txt',
  'C:/Program Files (x86)/Steam/steamapps/common/Path of Exile/logs/Client.txt',
  'D:/SteamLibrary/steamapps/common/Path of Exile 2/logs/Client.txt',
  'C:/Program Files (x86)/Epic Games/PathOfExile2/logs/Client.txt'
];

let win = null;
let tray = null;
let curPeriod = 'all';
let parsed = { runs: [], sessions: [], self: null, span: null, events: [] };
let book = new PriceBook();
let priceErrors = [];
let lastScan = 0;
let scanning = false;

// ---------- данные ----------
function findLog() {
  const s = store.settings();
  if (s.logPath && fs.existsSync(s.logPath)) return s.logPath;
  for (const c of LOG_CANDIDATES) if (fs.existsSync(c)) return c;
  return null;
}

function rescan(quiet) {
  if (scanning) return;
  scanning = true;
  try {
    const p = findLog();
    if (p) store.setSetting('logPath', p);
    const text = p ? readLog(p) : '';
    parsed = parse(text);
    lastScan = Date.now();
    pushState();
    const vis = visibleRuns();
    return { ok: true, runs: vis.length, sessions: parsed.sessions.length, logPath: p };
  } catch (e) {
    if (!quiet) console.error('rescan', e);
    return { ok: false, error: String(e && e.message || e) };
  } finally { scanning = false; }
}

// «Точка отсчёта»: после сброса с обнулением показываем только забеги новее неё.
function countFrom() { return +store.settings().countFrom || 0; }
function visibleRuns() { const f = countFrom(); return f ? parsed.runs.filter(r => r.start >= f) : parsed.runs; }

async function refreshPrices(force) {
  const league = store.settings().league || DEFAULT_LEAGUE;
  // для SSF/Hardcore SSF прайса на poe.ninja нет — берём цены базовой лиги
  let src = league;
  try { src = priceLeague(league, (await getLeagues()).base); } catch (e) {}
  try {
    const b = await loadPrices(src, fetch);
    book = b;
    priceErrors = b.errors || [];
    store.setPrices({ league, src, items: b.items, updatedAt: b.updatedAt });
    pushState();
    return { ok: true, count: b.items.length, league, src, errors: priceErrors };
  } catch (e) {
    priceErrors = [String(e && e.message || e)];
    pushState();
    return { ok: false, error: priceErrors[0] };
  }
}

function loadCachedPrices() {
  const c = store.getPrices();
  if (c && Array.isArray(c.items) && c.items.length) {
    book = new PriceBook();
    book.setList(c.items, c.league);
    book.updatedAt = c.updatedAt || 0;
    return true;
  }
  return false;
}

// ---------- состояние для интерфейса ----------
function periodFrom(period) {
  if (period === 'session') {
    const s = parsed.sessions;
    if (!s.length) return 0;
    const last = s[s.length - 1];
    // если последняя сессия закончилась больше 3 часов назад — считаем текущей весь последний день
    if (Date.now() - last.end > 3 * 3600 * 1000) return dayFrom();
    return last.start;
  }
  if (period === 'day') return dayFrom();
  if (period === 'week') return Date.now() - 7 * 24 * 3600 * 1000;
  return 0;
}
function dayFrom() { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); }

function snapshot(period) {
  const from = periodFrom(period || 'all');
  const all = visibleRuns();
  const runs = all.filter(r => r.start >= from);
  const sessions = parsed.sessions.filter(s => s.end >= from && (!countFrom() || s.end >= countFrom()));
  const ledger = store.getLedger();
  const rows = buildRows(runs, ledger, book, all);
  const reps = reports(rows, store.craftList().filter(c => !from || c.ts >= from));
  // строки по категориям для раскрытия ячеек
  const byCat = {};
  for (const r of rows) (byCat[r.cat] = byCat[r.cat] || []).push(r);
  for (const k in byCat) byCat[k].sort((a, b) => a.start - b.start);
  const craft = store.craftList().filter(c => !from || c.ts >= from);

  const fmtT = (t) => t ? new Date(t).toLocaleString('ru-RU') : '';
  return {
    settings: store.settings(),
    league: store.settings().league || DEFAULT_LEAGUE,
    prices: {
      count: book.items.length,
      updatedAt: book.updatedAt,
      errors: priceErrors,
      divine: (book.items.find(i => /^divine orb$/i.test(i.name)) || {}).div || 1
    },
    log: {
      path: store.settings().logPath || findLog() || 'не найден',
      exists: !!findLog(),
      runs: all.length,
      allRuns: parsed.runs.length,
      countFrom: countFrom(),
      sessions: parsed.sessions.filter(s => !countFrom() || s.end >= countFrom()).length,
      self: parsed.self,
      lastScan,
      span: parsed.span ? { from: fmtT(parsed.span.from), to: fmtT(parsed.span.to) } : null
    },
    reports: reps.map(r => ({ ...r, rows: (byCat[r.cat] || []).slice() })),
    craft,
    totals: totals(rows, sessions),
    period: period || 'all',
    allRows: rows,
    links: LINKS
  };
}

function pushState() {
  if (win && !win.isDestroyed()) win.webContents.send('state', snapshot());
}

// ---------- окно ----------
function createWindow() {
  const s = store.settings();
  // не даём окну открыться за краем экрана (после смены монитора/разрешения)
  let wx = s.winX, wy = s.winY;
  if (Number.isInteger(wx) && Number.isInteger(wy)) {
    try {
      const wa = screen.getDisplayMatching({ x: wx, y: wy, width: 200, height: 200 }).workArea;
      wx = Math.min(Math.max(wx, wa.x), wa.x + wa.width - 300);
      wy = Math.min(Math.max(wy, wa.y), wa.y + wa.height - 120);
    } catch (e) { wx = undefined; wy = undefined; }
  }
  win = new BrowserWindow({
    width: s.winW || 1280,
    height: s.winH || 860,
    x: wx, y: wy,
    minWidth: 940, minHeight: 600,
    title: 'PoE 2 Profit',
    icon: path.join(__dirname, 'build', 'app.ico'),
    backgroundColor: '#101218',
    autoHideMenuBar: true,
    show: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });
  win.setMenuBarVisibility(false);
  win.loadFile(path.join(__dirname, 'ui', 'index.html'));
  win.once('ready-to-show', () => { win.show(); win.focus(); });
  if (process.env.PROFIT_DEBUG) {
    win.webContents.on('console-message', (e, level, message, line, src) => console.log('[ui]', message));
    win.webContents.on('did-fail-load', (e, c, d) => console.log('[ui] fail', d));
    win.webContents.once('did-finish-load', () => win.webContents.openDevTools({ mode: 'detach' }));
  }
  win.on('close', () => {
    try {
      const b = win.getBounds();
      store.setSetting('winX', b.x); store.setSetting('winY', b.y);
      store.setSetting('winW', b.width); store.setSetting('winH', b.height);
      store.save();
    } catch (e) {}
  });
  win.on('closed', () => { win = null; });
}

function createTray() {
  try {
    // нормальная иконка из файла (старая dataURL-заглушка была невидимой в трее)
    let icon = nativeImage.createFromPath(path.join(__dirname, 'build', 'app.ico'));
    if (icon.isEmpty()) icon = nativeImage.createFromPath(path.join(__dirname, 'build', 'app.png'));
    if (icon.isEmpty()) icon = nativeImage.createEmpty();
    else icon = icon.resize({ width: 16, height: 16 });
    tray = new Tray(icon);
    tray.setToolTip('PoE 2 Profit');
    // клик по значку в трее — показать/спрятать окно, как у обычных программ
    tray.on('click', () => {
      if (!win) { createWindow(); return; }
      if (win.isVisible() && !win.isMinimized()) win.hide();
      else { win.show(); win.focus(); }
    });
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: 'Показать окно', click: () => { if (win) { win.show(); win.focus(); } else createWindow(); } },
      { label: 'Обновить цены', click: () => refreshPrices(true) },
      { label: 'Перечитать лог', click: () => rescan() },
      { label: 'Написать разработчику', click: () => shell.openExternal('mailto:' + LINKS.mail) },
      { type: 'separator' },
      {
        label: 'Сбросить статистику',
        click: () => {
          const r = dialog.showMessageBoxSync(win, {
            type: 'warning', buttons: ['Отмена', 'Сбросить'], defaultId: 0, cancelId: 0,
            title: 'Сброс статистики',
            message: 'Убрать все введённые цифры (забеги, крафт, значения по умолчанию)?',
            detail: 'Цены и настройки останутся. Отменить нельзя.'
          });
          if (r === 1) { store.resetData(); pushState(); }
        }
      },
      { type: 'separator' },
      { label: 'Выход', click: () => { store.save(); app.quit(); } }
    ]));
  } catch (e) {}
}

// ---------- IPC ----------
ipcMain.handle('snapshot', () => snapshot(curPeriod));
ipcMain.handle('set-period', (e, p) => { curPeriod = String(p || 'all'); pushState(); return curPeriod; });
ipcMain.handle('rescan', () => rescan());
ipcMain.handle('refresh-prices', () => refreshPrices(true));
ipcMain.handle('set-league', (e, l) => { store.setSetting('league', String(l || DEFAULT_LEAGUE)); store.save(); return refreshPrices(true); });
ipcMain.handle('pick-log', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: 'Выберите Client.txt',
    defaultPath: store.settings().logPath || 'C:\\',
    filters: [{ name: 'Client.txt', extensions: ['txt'] }],
    properties: ['openFile']
  });
  if (r.canceled || !r.filePaths[0]) return { ok: false };
  store.setSetting('logPath', r.filePaths[0]);
  store.save();
  return rescan();
});
ipcMain.handle('patch-run', (e, a) => store.patchRun(a.key, a.patch));
ipcMain.handle('set-default', (e, a) => { const x = store.setDefault(a.activity, a.patch); pushState(); return x; });
ipcMain.handle('drop-run', (e, key) => { store.dropRun(key); pushState(); return true; });
ipcMain.handle('reset-all', async () => {
  // спрашиваем нативным окном — его нельзя пропустить или закрыть «в никуда»
  const r = await dialog.showMessageBox(win, {
    type: 'warning',
    title: 'Сброс',
    message: 'Что убрать?',
    detail: '«Только цифры» — уберёт твои ввода (вход/добыча по боссам, продажи, крафт). Забеги и часы из лога останутся.\n' +
      '«Цифры и забеги» — то же самое, плюс обнулит счётчик: показывать будем только забеги с этого момента (файл лога не трогаем, вернуть можно одной кнопкой).',
    buttons: ['Только цифры', 'Цифры и забеги', 'Отмена'],
    defaultId: 2, cancelId: 2
  });
  if (r.response === 2) return { ok: false };
  store.resetData();
  if (r.response === 1) { store.setSetting('countFrom', Date.now()); store.save(); }
  pushState();
  return { ok: true, zeroRuns: r.response === 1 };
});
ipcMain.handle('add-craft', (e, c) => { const x = store.addCraft(c); pushState(); return x; });
ipcMain.handle('patch-craft', (e, a) => { store.patchCraft(a.id, a.patch); pushState(); return true; });
ipcMain.handle('drop-craft', (e, id) => { store.dropCraft(id); pushState(); return true; });
ipcMain.handle('price-search', (e, q) => book.search(q, 40));

// список лиг с poe.ninja (кешируем на день)
let leaguesCache = null;
async function getLeagues() {
  if (leaguesCache && Date.now() - leaguesCache.ts < 24 * 3600 * 1000) return leaguesCache;
  const { base, list } = await fetchLeagues(fetch);
  leaguesCache = { ts: Date.now(), base, list };
  return leaguesCache;
}
ipcMain.handle('leagues', async () => {
  try {
    const c = await getLeagues();
    return { ok: true, leagues: c.list };
  } catch (e) {
    // интернет мог отвалиться — отдаём хотя бы текущую лигу, чтобы список не был пустым
    return { ok: false, error: String(e && e.message || e), leagues: [store.settings().league || DEFAULT_LEAGUE] };
  }
});
ipcMain.handle('set-setting', (e, a) => { store.setSetting(a.k, a.v); store.save(); return true; });
ipcMain.handle('always-on-top', (e, v) => { if (win) win.setAlwaysOnTop(!!v, 'screen-saver'); store.setSetting('onTop', !!v); return !!v; });
ipcMain.handle('export-csv', async (e, a) => {
  const snap = snapshot(curPeriod);
  const rep = snap.reports.find(r => r.cat === a.cat) || snap.reports[0];
  if (!rep) return { ok: false, error: 'Нет данных' };
  let csv;
  if (rep.cat === 'craft') csv = craftCSV(rep, snap.craft, snap.league, curPeriod);
  else csv = reportCSV(rep, rep.rows || [], snap.league, curPeriod);
  const name = (rep.label || 'profit').replace(/[\\/:*?"<>|]/g, '') + '-' + (curPeriod === 'all' ? 'весьлог' : curPeriod);
  const r = await dialog.showSaveDialog(win, {
    title: 'Сохранить отчёт',
    defaultPath: path.join(app.getPath('documents'), name + '.csv'),
    filters: [{ name: 'CSV (Excel)', extensions: ['csv'] }]
  });
  if (r.canceled || !r.filePath) return { ok: false };
  fs.writeFileSync(r.filePath, csv, 'utf8');
  return { ok: true, file: r.filePath };
});
ipcMain.handle('export-all-csv', async () => {
  const snap = snapshot(curPeriod);
  const r = await dialog.showSaveDialog(win, {
    title: 'Сохранить все отчёты',
    defaultPath: path.join(app.getPath('documents'), 'PoE-Profit-' + new Date().toISOString().slice(0, 10) + '.csv'),
    filters: [{ name: 'CSV (Excel)', extensions: ['csv'] }]
  });
  if (r.canceled || !r.filePath) return { ok: false };
  const parts = ['\uFEFFPoE 2 Profit — сводка от ' + new Date().toLocaleString('ru-RU') + ' · период: ' + PERIOD_LABEL[curPeriod]];
  for (const rep of snap.reports) {
    parts.push(rep.cat === 'craft'
      ? craftCSV(rep, snap.craft, snap.league, curPeriod).replace(/^\uFEFF/, '')
      : reportCSV(rep, rep.rows || [], snap.league, curPeriod).replace(/^\uFEFF/, ''));
  }
  fs.writeFileSync(r.filePath, parts.join('\r\n\r\n'), 'utf8');
  return { ok: true, file: r.filePath };
});
ipcMain.handle('open-data-dir', () => shell.openPath(store.DIR));
// открыть ссылку в обычном браузере (почта, поддержка)
ipcMain.handle('open-external', (e, url) => {
  const u = String(url || '');
  if (!/^(https?:|mailto:)/i.test(u)) return { ok: false, error: 'Разрешены только http(s) и mailto' };
  shell.openExternal(u);
  return { ok: true };
});

// ---------- Excel ----------
// Сохраняем .xlsx прямо в «Документы» и пробуем открыть. Если чем открыть нечего —
// просто показываем файл в папке (пользователь сам перетаскивает его в свой Excel).
async function saveExcel(all, cat, pick) {
  const snap = snapshot(curPeriod);
  let buf;
  if (all) {
    buf = workbook(snap, PERIOD_LABEL[curPeriod] || 'весь лог');
  } else if (pick && (pick.cats && pick.cats.length || pick.acts && pick.acts.length)) {
    // пользователь сам выбрал, что выгружать
    buf = workbook(snap, PERIOD_LABEL[curPeriod] || 'весь лог', {
      cats: pick.cats || [],
      acts: pick.acts || [],
      sheets: { summary: !!pick.summary, runs: !!pick.runs, loot: !!pick.loot }
    });
  } else {
    const rep = snap.reports.find(r => r.cat === cat) || snap.reports[0];
    if (!rep) return { ok: false, error: 'Нет данных' };
    buf = workbook({ ...snap, reports: [rep], craft: rep.cat === 'craft' ? snap.craft : [] }, PERIOD_LABEL[curPeriod] || 'весь лог');
  }
  const label = all ? 'всё'
    : (pick && pick.acts && pick.acts.length
      ? (pick.acts.length <= 2 ? pick.acts.join(' + ') : pick.acts[0] + ' и ещё ' + (pick.acts.length - 1))
      : (pick && pick.cats && pick.cats.length
        ? (snap.reports.filter(r => pick.cats.indexOf(r.cat) >= 0).map(r => r.label).join(' + ') || 'otchet')
        : ((snap.reports.find(r => r.cat === cat) || {}).label || 'otchet')));
  const name = 'PoE-Profit-' + label.replace(/[\\\/\?\*\[\]:]/g, '') + '-' + new Date().toISOString().slice(0, 10) + '.xlsx';
  const file = path.join(app.getPath('documents'), name);
  try { fs.writeFileSync(file, buf); } catch (e) { return { ok: false, error: e.message }; }
  const err = await shell.openPath(file);
  if (err) shell.showItemInFolder(file);
  return { ok: true, file, opened: !err };
}
ipcMain.handle('export-xlsx', (e, a) => saveExcel(false, a && a.cat, a && a.pick));
ipcMain.handle('export-xlsx-all', () => saveExcel(true));
// Electron не показывает браузерный confirm() — делаем нативное окно.
ipcMain.handle('confirm', async (e, a) => {
  const r = await dialog.showMessageBox(win, {
    type: 'warning', title: a.title || 'Подтверждение', message: a.message || '',
    detail: a.detail || '', buttons: [a.ok || 'Да', 'Отмена'], defaultId: 1, cancelId: 1
  });
  return r.response === 0;
});

// ---------- запуск ----------
// чтобы закреплённый ярлык на панели задач и запущенное окно были ОДНИМ значком
if (process.platform === 'win32') app.setAppUserModelId('ru.pcperm.poe2profit');
const got = app.requestSingleInstanceLock();
if (!got) app.quit();
else {
  app.on('second-instance', () => {
    if (!win) createWindow();
    else { if (win.isMinimized()) win.restore(); win.show(); win.focus(); }
  });

  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    const cached = loadCachedPrices();
    rescan(true);
    createWindow();
    createTray();
    // цены: сразу из кэша, потом обновляем с poe.ninja
    refreshPrices(!cached).catch(() => {});
    setInterval(() => { rescan(true); }, 20000);
    setInterval(() => { refreshPrices(true).catch(() => {}); }, 30 * 60000);
    if (chokidar) {
      try {
        const p = findLog();
        if (p) chokidar.watch(p, { ignoreInitial: true, awaitWriteFinish: { stabilityThreshold: 1200 } })
          .on('change', () => rescan(true))
          .on('add', () => rescan(true));
      } catch (e) {}
    }
    app.on('activate', () => { if (!win) createWindow(); });
  });
  app.on('window-all-closed', () => { /* живём в трее */ });
  app.on('before-quit', () => store.save());
}
