/* 19 岛：01-A-2 沉船货舱（潮池岛 2 号）。
 *
 * 知识线：同样重的东西，摊得开就浮得住。
 *   九只箱子载重各不相同，可箱体只有一个档位选择（九档体积）。
 *   选小了，排水不够，箱子沉底；选大了，浮得太高，吃水不够。
 *   排水体积才是浮力的来源 —— 重量没变，只是"摊开的面积"变了。
 *
 * 数值（引擎 game.js 的 CARGO 段）：
 *   浮起条件 m / V ≤ rho = 0.95；
 *   九档体积 V = 0.20 / 0.28 / 0.36 / 0.44 / 0.52 / 0.62 / 0.72 / 0.84 / 1.00 m³；
 *   九箱载重 m = 0.18 / 0.42 / 0.66 / 0.30 / 0.86 / 0.54 / 0.72 / 0.36 / 0.90（乱序）。
 *   每箱的正解 = 第一个满足 m/V ≤ 0.95 的档位。
 */
(function () {
try {
  'use strict';

  var K = window.KIT;

  var SIZES = [0.20, 0.28, 0.36, 0.44, 0.52, 0.62, 0.72, 0.84, 1.00];
  var MS = [0.18, 0.42, 0.66, 0.30, 0.86, 0.54, 0.72, 0.36, 0.90];
  var RHO = 0.95;

  var MX = [-8.0, -6.0, -4.0, -2.0, 0.0, 2.0, 4.0, 6.0, 8.0];
  var MZ = 0.0;
  var START = [0.0, 10.6];

  var floor = K.slab(K.rect(0, 0, 26.0, 20.0), -1.20, '#3a4750', '#222c34');
  var bankS = K.slab(K.rect(0, 11.2, 26.0, 1.6), 0.10, '#5f5a4e', '#2f3a40');
  var bankN = K.slab(K.rect(0, -11.2, 26.0, 1.6), 0.10, '#5f5a4e', '#2f3a40');

  var boxes = [];
  var lamps = [];
  var i;

  for (i = 0; i < 9; i++) {
    boxes.push({ id: i, x: MX[i], z: MZ, m: MS[i] });
    lamps.push({ x: MX[i], y: 1.45, z: MZ, id: i, side: false });
  }

  var P = K.propsBuilder(lamps, START);
  P.scatter(-11.0, 8.2, 1.2, 0.5, 3, { y: 0.12, tint: '#4f5a60', seed: 51, clear: 0.9 });
  P.scatter(11.0, 8.2, 1.2, 0.5, 3, { y: 0.12, tint: '#4f5a60', seed: 57, clear: 0.9 });

  window.ISLAND = {
    id: '19',
    title: '夜岛·一百零八盏灯 · 19',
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
      timeout: 100,
      par: 60,
      zones: [floor, bankS, bankN]
    },
    cargo: {
      sizes: SIZES,
      rho: RHO,
      boxes: boxes
    },
    camera: { focus: [0.0, 0.6, 0.0], offset: [13.5, 9.5, 16.0], fov: 36 },
    palette: {
      skyTop: '#0a1a2c', skyBottom: '#1b3a4c', fog: '#1e3a48',
      stoneDry: '#4f5a54', stoneLit: '#63706a', wet: '#25404a',
      cliffRock: '#5d6a60',
      water: '#1f5c73', lamp: '#ffc463'
    },
    path: [[0.0, 10.6], [0.0, 8.6], [0.0, 6.0]],
    lamps: lamps,
    crowd: [],
    props: P.list,
    scenery: [],
    shimmer: [
      { x: 0.0, z: 0.0, w: 24.0, l: 2.2, opacity: 0.22, tint: '#bfe4f0' },
      { x: -8.0, z: -4.0, w: 12.0, l: 1.6, opacity: 0.16 },
      { x: 8.0, z: 4.0, w: 12.0, l: 1.6, opacity: 0.16 }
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
    waterOpacity: 0.52
  };
} catch (e) { window.__islandErr = e.message + ' || ' + (e.stack || '').split('\n').slice(0, 2).join(' | '); }
})();
