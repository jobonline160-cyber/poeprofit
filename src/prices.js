// Цены poe.ninja для PoE 2, пересчитанные в Divine Orb.
const NINJA = 'https://poe.ninja/poe2/api/economy';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36';

const TYPES = [
  'Currency', 'Fragments', 'Essences', 'Runes', 'Ritual', 'Breach', 'Delirium',
  'Expedition', 'Abyss', 'SoulCores', 'Idols', 'Verisium', 'Forgemarks',
  'UncutGems', 'LineageSupportGems', 'UniqueWeapons', 'UniqueArmours',
  'UniqueAccessories', 'UniqueJewels', 'UniqueFlasks', 'UniqueCharms', 'UniqueRelics'
];

// Русские названия/синонимы, чтобы поиск работал и по-русски.
const ALIASES = {
  'divine orb': 'дивайн божественный шар диван div',
  'exalted orb': 'экзальт эксальтированный exalted ex',
  'chaos orb': 'хаос chaos',
  'regal orb': 'ригал regal',
  'orb of annulment': 'аннул аннулирование',
  'mirror of kalandra': 'зеркало зеркало каландры mirror',
  'alchemical orb': 'алхимия',
  'orb of transmutation': 'транмут',
  'orb of augmentation': 'аугмент',
  'jewellers orb': 'ювелир',
  'orb of chance': 'шанс',
  'gemcutter prism': 'gemcutter самоцвет прайм',
  'vaal orb': 'ваал',
  'fracturing orb': 'фрактурирующий',
  'artificers orb': 'артифайсер',
  'architects orb': 'архитектор',
  'ancient infuser': 'инфузер',
  'crystallised corruption': 'кристаллизованная порча',
  'hinekoras lock': 'замок хинекоры',
  'simulacrum': 'симулякр',
  'simulacrum splinter': 'осколок симулякра',
  'breachstone': 'каень разлома breach stone',
  'breach splinter': 'осколок разлома',
  'waystone': 'вэйстоун',
  'omen of chance': 'omen шанс',
  'perfect flux': 'флакс',
  'void flux': 'пустотный флакс',
  'expedition logbook': 'логбук',
  'runes': 'руна',
  'essence of': 'эссенция',
  'soul core': 'ядро души',
  'uncut skill gem': 'самоцвет умения',
  'uncut support gem': 'самопорт поддержка',
  'uncut spirit gem': 'самоцвет духа',
  'reliquary key': 'ключ реликвария',
  'ritualistic reliquary key': 'ритуалистический ключ ритуалист каэр тарт',
  'the arbiters reliquary key': 'ключ арбитра арбитр божественный',
  'an audience with the king': 'аудиенция у короля король',
  'idol': 'идол',
  'catalyst': 'катализатор',
  'scroll of wisdom': 'свиток мудрости'
};

function norm(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^a-z0-9\u0400-\u04ff]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// poe.ninja отдаёт "Kopec's Orb of Sacrifice" — апостроф может быть разным
function cleanName(s) {
  return String(s || '').replace(/[’‘`]/g, "'").replace(/\s+/g, ' ').trim();
}

class PriceBook {
  constructor() {
    this.items = []; // {name, type, div, detailsId}
    this.byNorm = new Map();
    this.updatedAt = 0;
    this.league = '';
    this.errors = [];
  }

  setList(list, league) {
    this.items = list;
    this.byNorm = new Map();
    for (const it of list) this.byNorm.set(norm(it.name), it);
    this.updatedAt = Date.now();
    this.league = league;
  }

  price(name) {
    const hit = this.byNorm.get(norm(name));
    return hit ? hit.div : null;
  }

  search(q, limit = 40) {
    const nq = norm(q);
    if (!nq) return this.items.slice(0, limit);
    const starts = [];
    const has = [];
    for (const it of this.items) {
      const n = norm(it.name);
      const alias = ALIASES[n] || '';
      if (n.startsWith(nq)) starts.push(it);
      else if (n.includes(nq) || alias.includes(nq)) has.push(it);
    }
    return starts.concat(has).slice(0, limit);
  }

  summary() {
    return { count: this.items.length, updatedAt: this.updatedAt, league: this.league, errors: this.errors };
  }
}

async function fetchType(league, type, fetchImpl) {
  const url = `${NINJA}/exchange/current/overview?league=${encodeURIComponent(league)}&type=${encodeURIComponent(type)}`;
  const res = await fetchImpl(url, { headers: { 'User-Agent': UA, Accept: 'application/json' } });
  if (!res.ok) throw new Error(type + ': HTTP ' + res.status);
  const j = await res.json();
  const meta = {};
  for (const i of j.items || []) meta[i.id] = { name: cleanName(i.name), detailsId: i.detailsId || '', image: i.image || '' };
  const out = [];
  for (const l of j.lines || []) {
    const m = meta[l.id] || { name: l.id, detailsId: '' };
    const div = Number(l.primaryValue);
    if (!isFinite(div)) continue;
    out.push({ name: m.name, type, div, detailsId: m.detailsId });
  }
  return out;
}

async function loadPrices(league, fetchImpl) {
  const book = new PriceBook();
  book.league = league;
  const all = [];
  const errs = [];
  for (const t of TYPES) {
    try {
      const rows = await fetchType(league, t, fetchImpl);
      all.push(...rows);
    } catch (e) {
      errs.push(String(e.message || e));
    }
  }
  // Дедупликация: если позиция встречается в двух категориях — берём более дорогую запись.
  const best = new Map();
  for (const r of all) {
    const k = norm(r.name);
    const old = best.get(k);
    if (!old || r.div > old.div) best.set(k, r);
  }
  book.errors = errs;
  book.setList([...best.values()].sort((a, b) => b.div - a.div), league);
  return book;
}

// Варианты лиг для выбора: к каждой лиге — SSF и Hardcore-версии.
// На poe.ninja прайсов SSF нет — цены для них берём из обычной (или HC) лиги (см. priceLeague).
function leagueVariants(base) {
  const known = new Set(base);
  const out = [];
  const seen = new Set();
  const add = (l) => { if (l && !seen.has(l)) { seen.add(l); out.push(l); } };
  const fams = new Set();
  for (const l of base) {
    const hc = /^HC\s+(.+)$/.exec(l) || /^Hardcore\s+(.+)$/.exec(l);
    if (hc) fams.add(hc[1]);
    else if (!/^hardcore$/i.test(l)) fams.add(l);
  }
  for (const fam of fams) {
    const hcName = known.has('HC ' + fam) ? 'HC ' + fam : known.has('Hardcore ' + fam) ? 'Hardcore ' + fam
      : (fam === 'Standard' && known.has('Hardcore')) ? 'Hardcore' : null;
    add(fam);
    add('SSF ' + fam);
    if (hcName) { add(hcName); add('Hardcore SSF ' + fam); }
  }
  return out;
}

// Какую реальную лигу poe.ninja использовать для цен (SSF-варианты → базовая/HC лига).
function priceLeague(name, base) {
  const known = new Set(base);
  const l = String(name || '').trim();
  if (known.has(l)) return l;
  const bare = l.replace(/^(?:(?:Hardcore|HC|SSF)\s+)+/i, '').trim();
  const hard = /^(?:Hardcore|HC)\b/i.test(l) || /^SSF\s+(?:HC|Hardcore)\b/i.test(l);
  const tries = hard
    ? ['HC ' + bare, 'Hardcore ' + bare, bare === 'Standard' ? 'Hardcore' : null, bare]
    : [bare, 'HC ' + bare];
  for (const c of tries) if (c && known.has(c)) return c;
  return bare || l;
}

async function fetchLeagues(fetchImpl) {
  const res = await fetchImpl('https://poe.ninja/poe2/api/economy/leagues', { headers: { 'User-Agent': UA, Accept: 'application/json' } });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const j = await res.json();
  const base = (j || []).map(x => x && (x.id || x.name)).filter(Boolean);
  return { base, list: leagueVariants(base) };
}

module.exports = { PriceBook, loadPrices, fetchLeagues, leagueVariants, priceLeague, norm, ALIASES };
