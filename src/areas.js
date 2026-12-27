// Классификация зон PoE 2 из Client.txt.
// Главная идея: группировка идёт по коду зоны (он стабилен), а красивое имя берётся из
// названия сцены в том же логе (там русское имя из игры). Забегов может быть хоть 10000.

// Категории:
//  pinnacle  - верховные боссы (MapUberBoss_*)
//  boss      - прочие боссы-зоны
//  mechanic  - механики Атласа (экспедиция, разлом, делириум, бездна, ритуал, ваал и т.п.)
//  map       - обычные карты Атласа
//  hideout   - убежище (служебная)
//  town      - город (служебная)
//  campaign  - сюжетные зоны кампании (не считаем профитом)

const MECHANIC_HINTS = [
  [/^MapExpedit/i, 'mechanic'],
  [/^MapBreach/i, 'mechanic'],
  [/^MapDelir/i, 'mechanic'],
  [/^MapAbyss/i, 'mechanic'],
  [/^MapRitual/i, 'mechanic'],
  [/^MapVaalside|^Vaal|^MapVaal/i, 'mechanic'],
  [/^Abyss_/i, 'mechanic'],
  [/^MapExpedition/i, 'mechanic'],
  [/MapCitadel|MapMonolith/i, 'pinnacle']
];

const UBER_NAMES = {
  MapUberBoss_Ritual: 'Верховный босс Ритуала (Каэр Тарт)',
  MapUberBoss_Divinity: 'Божественный Арбитр',
  MapUberBoss_FallenStar: 'Упавшая звезда',
  MapUberBoss_StoneCitadel: 'Каменная цитадель',
  MapUberBoss_Monolith: 'Монолит',
  MapUberBoss_Delirium: 'Увядшая ива (Делириум)',
  MapUberBoss_King: 'Король',
  MapUberBoss_Breach: 'Лидер Разлома',
  MapUberBoss_Expedition: 'Верховный босс Экспедиции'
};

// Предмет входа, если он точно известен из прайса poe.ninja (цена подставится сама).
// Остальные активности оставляем без автоцены — там вход задаётся вручную,
// иначе программа придумает неверную цифру.
const ENTRY_ITEMS = {
  MapUberBoss_Ritual: 'Ritualistic Reliquary Key',
  MapUberBoss_Divinity: "The Arbiter's Reliquary Key",
  MapUberBoss_King: 'An Audience with the King'
};

function resolveArea(code, sceneName) {
  if (!code) return null;
  if (/^Hideout/i.test(code)) return { kind: 'hideout', label: sceneName || 'Убежище', cat: 'system' };
  if (/^G\d+_town/i.test(code) || /town$/i.test(code)) return { kind: 'town', label: sceneName || 'Город', cat: 'system' };

  if (/^MapUberBoss_/i.test(code) || /Uber/i.test(code)) {
    return {
      kind: 'area', cat: 'pinnacle',
      label: UBER_NAMES[code] || sceneName || pretty(code),
      preferScene: !!sceneName,
      entryItem: ENTRY_ITEMS[code] || ''
    };
  }

  for (const [re, cat] of MECHANIC_HINTS) if (re.test(code)) {
    return { kind: 'area', cat, label: sceneName || pretty(code), preferScene: !!sceneName, entryItem: ENTRY_ITEMS[code] || '' };
  }

  if (/^Map[A-Z]/.test(code)) {
    return { kind: 'area', cat: 'map', label: sceneName || pretty(code), preferScene: !!sceneName, entryItem: ENTRY_ITEMS[code] || '' };
  }

  // остальное - кампании/квестовые зоны, в отчёты не идут
  return { kind: 'campaign', label: sceneName || pretty(code), cat: 'campaign' };
}

function pretty(code) {
  return String(code || '')
    .replace(/^Map/, '')
    .replace(/^G\d+_/, '')
    .replace(/[_-]+/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .trim();
}

const CAT_LABELS = {
  pinnacle: 'Верховные боссы',
  mechanic: 'Механики Атласа',
  map: 'Карты',
  craft: 'Крафт',
  campaign: 'Кампания',
  system: 'Служебное'
};
const CAT_ORDER = ['pinnacle', 'mechanic', 'map', 'craft'];

module.exports = { resolveArea, pretty, CAT_LABELS, CAT_ORDER, UBER_NAMES };
