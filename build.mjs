/* 打包：three.js + game.json + 岛布局 + game.js → play-<island>.html
   用法：node build.mjs --island=02
   岛布局文件：src/islands/<id>.js，导出 window.ISLAND = { id, title, layout, lamps, path, palette }。
   引擎 src/game.js 不认识岛，只认 window.ISLAND；没有该文件时回退模板自带圆岛。 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const arg = process.argv.find(a => a.startsWith('--island='));
const island = arg ? arg.split('=')[1] : '02';
const checkOnly = process.argv.includes('--check');

const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const exists = p => fs.existsSync(path.join(root, p));

/* ── 岛清单：入口页的唯一数据源 ──────────────────────────────
   src/islands/index.json 是关卡名与时限的单一出处；每个岛文件里的
   layout.timeout 必须与清单一致，否则直接构建失败——入口页与关卡配置
   不再各写一份，改时限必然漏改的问题从「靠人记」变成「构建挡住」。 */
const index = JSON.parse(read('src/islands/index.json'));
const TIME_RE = /["']?timeout["']?\s*:\s*(\d+)/;
const drift = [];
for (const it of index.islands) {
  if (!exists(it.file)) { drift.push(`${it.id}: 缺文件 ${it.file}`); continue; }
  const m = TIME_RE.exec(read(it.file));
  if (!m) drift.push(`${it.id}: ${it.file} 里读不到 timeout`);
  else if (Number(m[1]) !== it.timeout) drift.push(`${it.id}: ${it.file} 的 timeout=${m[1]}，清单写 ${it.timeout}`);
}
if (drift.length) {
  console.error('build 失败：岛清单与关卡配置不一致');
  drift.forEach(d => console.error('  · ' + d));
  console.error('改 src/islands/index.json 或对应岛文件，两边必须同时改。');
  process.exit(1);
}

/* ── 界面契约：rule / goal / readouts 缺一不可 ──────────────────────
   界面数据断链是这套升级里最容易悄悄发生的一种坏法（清单改了、游戏页没接，
   或者反过来）。清单是唯一出处，所以在这里挡：少一项就构建失败，
   并指出是哪座岛、缺哪一项。 */
const uiDrift = [];
for (const it of index.islands) {
  const miss = [];
  if (!it.rule || !String(it.rule).trim()) miss.push('rule');
  if (!it.goal || !String(it.goal).trim()) miss.push('goal');
  if (!Array.isArray(it.readouts) || it.readouts.length < 2) miss.push('readouts（至少 2 项）');
  else {
    it.readouts.forEach((r, i) => {
      if (!r || !r.key || !r.label) miss.push(`readouts[${i}] 缺 key/label`);
    });
  }
  if (miss.length) uiDrift.push(`${it.id} ${it.name}：缺 ${miss.join('、')}`);
}
if (uiDrift.length) {
  console.error('build 失败：岛清单的界面契约不全');
  uiDrift.forEach(d => console.error('  · ' + d));
  console.error('在 src/islands/index.json 里补齐 rule / goal / readouts 再构建。');
  process.exit(1);
}

/* 共享 HUD（仓库根 shared/ui/hud.js）：两条夜岛线唯一的 HUD 实现。
   相对路径读进来内联到 game.js 之前 —— 引擎调 window.YD.createHUD 建 HUD。 */
/* 先找本仓库内的 shared/ui/hud.js（开源版结构），再回退上一级
   （原工程里 HUD 放在仓外的共享目录，两条夜岛线共用一份）。 */
const hudCandidates = [
  path.join(root, 'shared', 'ui', 'hud.js'),
  path.join(root, '..', 'shared', 'ui', 'hud.js')
];
const sharedHudPath = hudCandidates.find(p => fs.existsSync(p));
if (!sharedHudPath) {
  console.error('build 失败：找不到共享 HUD，找过：\n  ' + hudCandidates.join('\n  '));
  process.exit(1);
}
const sharedHud = fs.readFileSync(sharedHudPath, 'utf8');

const three = read('tools/three.js');
const game = read('src/game.js');
/* 可选扩展层：美术（window.__ART）与音频（window.__SFX）由各自产线独立维护，引擎不内联它们的逻辑。 */
const art = exists('src/game.art.js') ? read('src/game.art.js') : '';
const audio = exists('src/game.audio.js') ? read('src/game.audio.js') : '';
const cfg = JSON.parse(read('src/game.json'));

/* 关卡模板层（D-87）：公用的几何原语，必须排在岛文件之前 */
let kitJs = '';
if (exists('src/islands/_kit.js')) kitJs = read('src/islands/_kit.js');

/* 岛布局可选 */
let islandJs = '';
if (exists(`src/islands/${island}.js`)) islandJs = read(`src/islands/${island}.js`);
else console.warn('warn: 没有 src/islands/' + island + '.js，用模板自带圆岛');

/* 界面契约注入：当前岛那一条进 window.ISLAND_UI（游戏页的 HUD 只认它），
   另把各岛 rule 一起注入 window.ISLAND_RULES —— __selfTest 的 hud.rule
   要断言"本岛那句"与其它岛的都不相同，没有这份表就断言不了。 */
const uiIsland = index.islands.find(it => it.id === island) || null;
const rulesById = {};
index.islands.forEach(it => { rulesById[it.id] = it.rule; });

/* 岛自带的 palette / title 覆盖 game.json */
const islandCfgPatch = exists(`src/islands/${island}.json`)
  ? JSON.parse(read(`src/islands/${island}.json`))
  : {};

const merged = Object.assign({}, cfg, {
  title: islandCfgPatch.title || (islandJs ? ('夜岛·一百零八盏灯 · ' + island) : cfg.title),
  rules: Object.assign({}, cfg.rules, islandCfgPatch.rules || {}, {
    palette: Object.assign({}, (cfg.rules || {}).palette, (islandCfgPatch.rules || {}).palette)
  })
});

const html = `<!doctype html>
<html lang="zh"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${merged.title || 'Lantern Isle'}</title>
<style>
  html,body{margin:0;height:100%;background:#0b1220;overflow:hidden}
  html,body{overscroll-behavior:none;-webkit-user-select:none;user-select:none}
  /* 触屏：拖拽摇杆要吃掉手指滑动，不然 iOS 会把它当成翻页/缩放（D-154） */
  #game{display:block;width:100vw;height:100vh;touch-action:none}
</style></head>
<body>
<canvas id="game"></canvas>
<script>${three}</script>
<script>window.GAME = ${JSON.stringify(merged)};</script>
<script>window.ISLAND_NO = ${JSON.stringify(island)};</script>
<script>window.ISLAND_COUNT = ${index.islands.length};</script>
<script>window.ISLAND_UI = ${JSON.stringify(uiIsland)};</script>
<script>window.ISLAND_RULES = ${JSON.stringify(rulesById)};</script>
${kitJs ? '<script>' + kitJs + '</script>' : ''}
${islandJs ? '<script>' + islandJs + '</script>' : ''}
${art ? '<script>' + art + '</script>' : ''}
${audio ? '<script>' + audio + '</script>' : ''}
<script>/* ==== shared/ui/hud.js ==== */
${sharedHud}</script>
<script>${game}</script>
</body></html>`;

const out = `play-${island}.html`;
if (checkOnly) {
  console.log('check ok · 岛清单与关卡配置一致 ·', index.islands.length, '座岛 · 界面契约齐全');
  process.exit(0);
}
fs.writeFileSync(path.join(root, out), html);
console.log(out, (Buffer.byteLength(html) / 1024).toFixed(0) + 'KB', islandJs ? '' : '(模板圆岛)');

/* 入口页数据注入：夜岛.html 是手写页面，关卡名与时限由本文件生成到
   夜岛.index.js（同名同目录的普通 script，file:// 直接可用）。 */
const indexJs = '/* 由 build.mjs 自动生成，勿手改。源：src/islands/index.json */\n'
  + 'window.ISLAND_INDEX = ' + JSON.stringify(index.islands, null, 2) + ';\n';
fs.writeFileSync(path.join(root, '夜岛.index.js'), indexJs);
console.log('夜岛.index.js', (Buffer.byteLength(indexJs) / 1024).toFixed(1) + 'KB ·', index.islands.length, '座岛');
