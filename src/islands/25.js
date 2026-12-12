/* 25 岛：01-A-3 涨潮池（潮池岛 3 号，A 族收尾）。
 *
 * 知识线：涨潮不跟你讲情面——每只箱子必须在潮水没顶之前把体积调够，
 *   让密度压到 0.95 以下。晚一步，箱子就锁死在潮水里，改也白改。
 *
 * 数值（引擎 game.js 的 CARGO 段 + cargoStep）：
 *   浮起条件 m / V ≤ 0.95；九档体积 0.20 ~ 1.00 m³；
 *   水位从 −0.60 m 起涨，0.025 m/s，封顶 0.95 m；
 *   九箱的死线水位 −0.30 / −0.05 / 0.12 / 0.28 / 0.44 / 0.58 / 0.72 / 0.84 / 0.94。
 */
(function () {
try {
  'use strict';

  var K = window.KIT;

  var MS = [0.54, 0.18, 0.90, 0.36, 0.72, 0.26, 0.62, 0.44, 0.80];
  var SIZES = [0.20, 0.30, 0.40, 0.50, 0.60, 0.70, 0.80, 0.90, 1.00];
  var DEADLINES = [-0.30, -0.05, 0.12, 0.28, 0.44, 0.58, 0.72, 0.84, 0.94];

  var MX = [-8.0, -6.0, -4.0, -2.0, 0.0, 2.0, 4.0, 6.0, 8.0];
  var MZ = 0.0;
  var START = [0.0, 10.6];

  var floor = K.slab(K.rect(0, 0, 26.0, 20.0), -1.40, '#33424c', '#1d262c');
  var bankS = K.slab(K.rect(0, 11.2, 26.0, 1.6), 0.10, '#5f5a4e', '#2f3a40');
  var bankN = K.slab(K.rect(0, -11.2, 26.0, 1.6), 0.10, '#5f5a4e', '#2f3a40');
  var shelf = K.slab(K.rect(0, 0, 20.0, 1.4), 0.06, '#4a5a50', '#26323a');

  var boxes = [];
  var lamps = [];
  var i;
  for (i = 0; i < 9; i++) {
    boxes.push({ id: i, x: MX[i], z: MZ, m: MS[i] });
    lamps.push({ x: MX[i], y: 1.45, z: MZ, id: i, side: false });
  }

  var P = K.propsBuilder(lamps, START);
  P.scatter(-11.0, 8.2, 1.2, 0.5, 3, { y: 0.12, tint: '#4a545a', seed: 107, clear: 0.9 });
  P.scatter(11.0, 8.2, 1.2, 0.5, 3, { y: 0.12, tint: '#4a545a', seed: 109, clear: 0.9 });

  window.ISLAND = {
    id: '25',
    title: '夜岛·一百零八盏灯 · 25',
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
      timeout: 90,
      par: 65,
      zones: [floor, bankS, bankN, shelf]
    },
    cargo: {
      rho: 0.95,
      sizes: SIZES,
      rise: 0.025,
      top: 0.95,
      deadlines: DEADLINES,
      boxes: boxes
    },
    camera: { focus: [0.0, 0.3, 0.0], offset: [13.4, 8.6, 16.0], fov: 36 },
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
      { x: 0.0, z: 0.0, w: 24.0, l: 2.2, opacity: 0.24, tint: '#bfe4f0' }
    ],
    gulls: [],
    fireLights: [
      { x: -6.0, y: 1.2, z: 6.0, tint: '#ffb46b', power: 1.6, radius: 8.0 },
      { x: 6.0, y: 1.2, z: 6.0, tint: '#ffb46b', power: 1.6, radius: 8.0 }
    ],
    glows: [
      { x: -12.0, y: 6.2, z: -26.0, size: 3.0, tint: '#dceaff', opacity: 0.46 }
    ],
    blockers: MX.map(function (x) { return { x: x, z: MZ, r: 0.40 }; }),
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
