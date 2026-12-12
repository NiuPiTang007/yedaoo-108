/* 23 岛：01-C-1 渡口木筏（潮池岛 7 号，C 族第一关）。
 *
 * 知识线：吃水深度由"载重 ÷ 水面面积"决定。九只筏的吃水线各不相同，
 *   九档货也各不相同——每一只筏只配得上其中一只货，是道配对题。
 *
 * 数值（引擎 game.js 的 RAFT 段）：
 *   吃水 d = 货重 × k（0.5）；九档货 0.4 ~ 3.6 t → 吃水 0.20 ~ 1.80 m，间隔 0.2；
 *   九只筏的吃水线是这九个数打乱重排；命中半宽 hit = 0.06。
 */
(function () {
try {
  'use strict';

  var K = window.KIT;

  var WEIGHTS = [0.4, 0.8, 1.2, 1.6, 2.0, 2.4, 2.8, 3.2, 3.6];
  var TARGETS = [1.00, 0.40, 1.60, 0.20, 1.20, 0.80, 1.80, 0.60, 1.40];
  var KK = 0.5, HIT = 0.06;

  var MX = [-8.0, -6.0, -4.0, -2.0, 0.0, 2.0, 4.0, 6.0, 8.0];
  var MZ = 0.0;
  var START = [0.0, 10.6];

  var floor = K.slab(K.rect(0, 0, 26.0, 20.0), -1.90, '#33424c', '#1d262c');
  var bankS = K.slab(K.rect(0, 11.2, 26.0, 1.6), 0.10, '#5f5a4e', '#2f3a40');
  var bankN = K.slab(K.rect(0, -11.2, 26.0, 1.6), 0.10, '#5f5a4e', '#2f3a40');
  var pier = K.slab(K.rect(0, 4.2, 22.0, 0.9), 0.14, '#6a5a44', '#3a3026');

  var items = [];
  var lamps = [];
  var i;
  for (i = 0; i < 9; i++) {
    items.push({ id: i, x: MX[i], z: MZ, target: TARGETS[i] });
    lamps.push({ x: MX[i], y: 1.55, z: MZ, id: i, side: false });
  }

  var P = K.propsBuilder(lamps, START);
  P.scatter(-11.0, 8.2, 1.2, 0.5, 3, { y: 0.12, tint: '#4a545a', seed: 89, clear: 0.9 });
  P.scatter(11.0, 8.2, 1.2, 0.5, 3, { y: 0.12, tint: '#4a545a', seed: 97, clear: 0.9 });

  window.ISLAND = {
    id: '23',
    title: '夜岛·一百零八盏灯 · 23',
    speed: 2.6,
    noEnemies: true,
    cellJitter: 0.04,
    crowdDark: true,
    pruneSpikes: true,
    cliffStrata: true,
    rimFrom: [-9, 7, 15], rimIntensity: 0.60, fillScale: 0.50,
    layout: {
      worldSize: 30,
      waterY: 0,
      timeout: 120,
      par: 78,
      zones: [floor, bankS, bankN, pier]
    },
    raft: {
      weights: WEIGHTS,
      k: KK,
      hit: HIT,
      items: items
    },
    camera: { focus: [0.0, 0.3, 0.0], offset: [13.2, 8.4, 15.8], fov: 36 },
    palette: {
      skyTop: '#0a1a2c', skyBottom: '#1b3a4c', fog: '#1e3a48',
      stoneDry: '#4f5a54', stoneLit: '#63706a', wet: '#25404a',
      cliffRock: '#5d6a60',
      water: '#1d5568', lamp: '#ffc463'
    },
    path: [[0.0, 10.6], [0.0, 8.6], [0.0, 6.0]],
    lamps: lamps,
    crowd: [],
    props: P.list,
    scenery: [],
    shimmer: [
      { x: 0.0, z: 0.0, w: 24.0, l: 2.2, opacity: 0.22, tint: '#bfe4f0' }
    ],
    gulls: [],
    fireLights: [
      { x: -6.0, y: 1.2, z: 6.0, tint: '#ffb46b', power: 1.6, radius: 8.0 },
      { x: 6.0, y: 1.2, z: 6.0, tint: '#ffb46b', power: 1.6, radius: 8.0 }
    ],
    glows: [
      { x: -12.0, y: 6.2, z: -26.0, size: 3.0, tint: '#dceaff', opacity: 0.46 }
    ],
    blockers: MX.map(function (x) { return { x: x, z: MZ, r: 0.42 }; }),
    start: START,
    wetBandMaxY: -1,
    lampLight: true, lampLightRadius: 3.2, lampLightPower: 2.0,
    expoK: 1.12,
    propK: 0.58,
    rimK: 0.32, deckK: 0.52,
    fogK: [1.05, 2.20],
    waterOpacity: 0.50
  };
} catch (e) { window.__islandErr = e.message + ' || ' + (e.stack || '').split('\n').slice(0, 2).join(' | '); }
})();
