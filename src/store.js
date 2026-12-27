// Локальное хранилище. Забег -> введённые игроком цифры (вход, добыча, примечание).
// Всё лежит в JSON на диске, в интернет не уходит ничего, кроме запроса цен poe.ninja.
const fs = require('fs');
const path = require('path');
const os = require('os');

const DIR = process.env.PROFIT_DIR || path.join(os.homedir(), '.poe-profit');
const FILE = path.join(DIR, 'ledger.json');

function blank() { return { version: 1, runs: {}, craft: [], settings: {}, priceCache: null }; }

let data = blank();
let timer = null;

function load() {
  try {
    const j = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    if (j && typeof j === 'object') {
      data = Object.assign(blank(), j);
      data.runs = j.runs || {};
      data.craft = Array.isArray(j.craft) ? j.craft : [];
      data.settings = j.settings || {};
    }
  } catch (e) {}
  return data;
}
function save() {
  clearTimeout(timer); timer = null;
  try { fs.mkdirSync(DIR, { recursive: true }); fs.writeFileSync(FILE, JSON.stringify(data)); }
  catch (e) { console.error('save failed', e && e.message); }
}
function saveSoon() { clearTimeout(timer); timer = setTimeout(save, 500); }

function runKey(r) {
  const d = new Date(r.start);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}|${r.code}|${r.seed || 0}`;
}
function getLedger() { return data.runs; }
function patchRun(key, patch) {
  const old = data.runs[key] || {};
  data.runs[key] = Object.assign({}, old, patch);
  save(); // сразу на диск
  return data.runs[key];
}
function dropRun(key) { delete data.runs[key]; saveSoon(); }

// --- крафт-проекты (отдельный отчёт) ---
function craftList() { return data.craft.slice(); }
function addCraft(c) {
  data.craft.push({
    id: Date.now() + '-' + Math.random().toString(36).slice(2, 7),
    ts: Date.now(), item: c.item || '', cost: +c.cost || 0, value: +c.value || 0, note: c.note || ''
  });
  saveSoon();
  return data.craft[data.craft.length - 1];
}
function patchCraft(id, patch) {
  const x = data.craft.find(a => a.id === id);
  if (x) Object.assign(x, patch);
  saveSoon();
  return x;
}
function dropCraft(id) { data.craft = data.craft.filter(a => a.id !== id); saveSoon(); }

// --- настройки + кэш цен ---
function settings() { return data.settings; }
function setSetting(k, v) { data.settings[k] = v; saveSoon(); return v; }
function setPrices(obj) { data.priceCache = obj; saveSoon(); }
function getPrices() { return data.priceCache || null; }

// Полный сброс введённых игроком цифр: забеги, крафт, значения по умолчанию.
// Настройки (путь к логу, лига, «поверх игры») и кэш цен остаются.
function resetData() {
  data.runs = {};
  data.craft = [];
  if (data.settings) delete data.settings.defaults;
  save();
  return true;
}

// значения по умолчанию на активность: ввёл один раз -> считается на все забеги
function defaults() { return data.settings.defaults || {}; }
function setDefault(activity, patch) {
  data.settings.defaults = data.settings.defaults || {};
  data.settings.defaults[activity] = Object.assign({}, data.settings.defaults[activity], patch);
  // чистим значения, которые игрок «обнулил» (нажал «Забыть») — чтобы не висели
  const cur = data.settings.defaults[activity];
  for (const k in cur) if (cur[k] === null || cur[k] === undefined) delete cur[k];
  if (!Object.keys(cur).length) delete data.settings.defaults[activity];
  save(); // сразу на диск: приложение могут закрыть в любую секунду
  return cur;
}

load();

module.exports = {
  DIR, FILE, load, save, runKey, getLedger, patchRun, dropRun,
  craftList, addCraft, patchCraft, dropCraft,
  settings, setSetting, setPrices, getPrices, defaults, setDefault, resetData
};
