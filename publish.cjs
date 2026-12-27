// Публикация DivTrack на GitHub: репозиторий + GitHub Pages + релиз с установщиком.
// Запуск: node publish.cjs   (нужен авторизованный gh)
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');

const GH = 'C:\\Program Files\\GitHub CLI\\gh.exe';
const APP = __dirname;
const REPO = 'poeprofit';
const VERSION = require(path.join(APP, 'package.json')).version;

const run = (cmd, opt = {}) => execSync(cmd, { cwd: APP, encoding: 'utf8', maxBuffer: 64e6, ...opt });

// 1. юзернейм
let user;
try { user = run(`"${GH}" api user --jq .login`).trim(); }
catch (e) { console.log('gh не авторизован. Сначала: gh auth login'); process.exit(1); }
console.log('user:', user);

// 2. репозиторий (если нет — создать)
const exists = run(`"${GH}" repo list --limit 200 --json nameWithOwner --jq ".[].nameWithOwner"`).includes(user + '/' + REPO);
if (!exists) {
  run(`"${GH}" repo create ${REPO} --public --description "PoEProfit (PoE 2 Profit) — трекер профита Path of Exile 2: забег/механика/карта/крафт в дивайнах + Excel" --source . --remote origin`);
  console.log('repo создан');
} else {
  try { run('git remote add origin https://github.com/' + user + '/' + REPO + '.git'); } catch (e) {}
  console.log('repo уже есть');
}

// 3. коммит и push
run('git add -A');
try { run('git commit -m "DivTrack: иконка, сайт, кнопки поддержки"'); } catch (e) { console.log('нет новых изменений для коммита'); }
run('git push -u origin main --force');
console.log('push ok');

// 4. GitHub Pages из папки site (branch + подпапка)
try {
  run(`"${GH}" api -X POST repos/${user}/${REPO}/pages -f "source[branch]=main" -f "source[path]=/site"`);
  console.log('pages включён');
} catch (e) {
  try {
    run(`"${GH}" api -X PUT repos/${user}/${REPO}/pages -f "source[branch]=main" -f "source[path]=/site"`);
    console.log('pages обновлён');
  } catch (e2) { console.log('pages:', e2.message.split('\n')[0]); }
}

// 5. релиз с установщиком
const setup = path.join(APP, 'dist', `PoE2Profit-Setup-${VERSION}.exe`);
if (!fs.existsSync(setup)) { console.log('!! нет установщика:', setup); process.exit(1); }
const sha = run(`powershell -NoProfile -Command "(Get-FileHash '${setup}' -Algorithm SHA256).Hash.ToLower()"`).trim();
const notes = [
  '## PoEProfit (PoE 2 Profit) ' + VERSION,
  '',
  'Трекер профита Path of Exile 2: сам читает лог игры, ты вписываешь цифры — получаешь профит в дивайнах.',
  '',
  '- Забеги по каждому боссу/механике/карте/крафту',
  '- Цены с poe.ninja, всё в дивайнах',
  '- Выгрузка в Excel: сводки, забеги, отдельный лист на каждого босса',
  '- Работает локально, в игру не вмешивается',
  '',
  '**Установка:** скачай `PoE2Profit-Setup-' + VERSION + '.exe`, запусти, следуй инструкциям.',
  'Если Windows покажет «Неизвестное приложение» — нажми «Подробнее» → «Выполнить в любом случае» (программа без платной подписи, это нормально).',
  '',
  'SHA256 установщика: `' + sha + '`',
  '',
  'Вопросы/баги: pc-perm@mail.ru'
].join('\n');
fs.writeFileSync(path.join(APP, 'RELEASE_NOTES.md'), notes);
try { run(`"${GH}" release delete v${VERSION} --yes --cleanup-tag`); } catch (e) {}
run(`"${GH}" release create v${VERSION} "${setup}" --title "PoEProfit ${VERSION}" --notes-file RELEASE_NOTES.md`);
console.log('релиз опубликован');

const url = `https://github.com/${user}/${REPO}/releases/download/v${VERSION}/PoE2Profit-Setup-${VERSION}.exe`;
const pages = `https://${user.toLowerCase()}.github.io/${REPO}/`;
console.log('\nDOWNLOAD_URL=' + url);
console.log('PAGES_URL=' + pages);
fs.writeFileSync(path.join(os.tmpdir(), 'opencode', 'urls.txt'), url + '\n' + pages + '\nsha256=' + sha + '\n');

// 6. вписать живую ссылку в сайт и обновить Pages
const siteFile = path.join(APP, 'site', 'index.html');
let html = fs.readFileSync(siteFile, 'utf8');
html = html.replace(/const RELEASE_URL = '[^']*'/, "const RELEASE_URL = '" + url + "'");
fs.writeFileSync(siteFile, html);
run('git add -A');
try { run('git commit -m "Сайт: живая ссылка на релиз ' + VERSION + '"'); run('git push origin main'); console.log('сайт обновлён'); } catch (e) { console.log('сайт без изменений'); }

