/* 22 岛：01-B-3 深水打捞（潮池岛 6 号，B 族收尾）。
 *
 * 知识线：浮力只认"排开的水有多重"，不认水有多深。
 *   九只沉物埋在不同深度（0.6 ~ 3.4 m），可要打多少气，只跟它自己的重量有关；
 *   深度只是让你多走几步路——看得越深，越容易以为要多打气。
 *
 * 数值（引擎 game.js 的 HOIST 段）：
 *   浮力 F = 气量 × 8.0；提起来的高度 = (F − w) × 0.5，锁 0 ~ 2.2；
 *   灯位始终在沉物上方 liftTarget = 1.7 处，所以判定与深度无关；
 *   九只沉物 w = 1.0 / 2.6 / 1.4 / 3.0 / 1.8 / 3.4 / 2.2 / 3.8 / 2.0（乱序，与深度无关）。
 */
(function () {
try {
  'use strict';

  var K = window.KIT;

  var WS = [1.0, 2.6, 1.4, 3.0, 1.8, 3.4, 2.2, 3.8, 2.0];
  var DS = [3.0, 0.8, 2.6, 1.2, 3.4, 0.6, 2.0, 1.6, 2.8];
  var FMAX = 8.0, KK = 0.5, TRAVEL = 2.2;
  var LIFT_T = 1.7, HIT_Y = 0.13;
  var FILL = 4.0;

  var MX = [-8.0, -6.0, -4.0, -2.0, 0.0, 2.0, 4.0, 6.0, 8.0];
  var MZ = 0.0;
  var START = [0.0, 10.6];

  var floor = K.slab(K.rect(0, 0, 26.0, 20.0), -4.60, '#2f3c45', '#1b2429');
  var bankS = K.slab(K.rect(0, 11.2, 26.0, 1.6), 0.10, '#5f5a4e', '#2f3a40');
  var bankN = K.slab(K.rect(0, -11.2, 26.0, 1.6), 0.10, '#5f5a4e', '#2f3a40');

  var items = [];
  var lamps = [];
  var i;

  for (i = 0; i < 9; i++) {
    items.push({ id: i, x: MX[i], z: MZ, w: WS[i], depth: DS[i] });
    lamps.push({ x: MX[i], y: 1.2 - DS[i], z: MZ, id: i, side: false });
  }

  var P = K.propsBuilder(lamps, START);
  P.scatter(-11.0, 8.2, 1.2, 0.5, 3, { y: 0.12, tint: '#4a545a', seed: 79, clear: 0.9 });
  P.scatter(11.0, 8.2, 1.2, 0.5, 3, { y: 0.12, tint: '#4a545a', seed: 83, clear: 0.9 });

  window.ISLAND = {
    id: '22',
    title: '夜岛·一百零八盏灯 · 22',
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
      par: 75,
      zones: [floor, bankS, bankN]
    },
    hoist: {
      fmax: FMAX,
      k: KK,
      travel: TRAVEL,
      liftTarget: LIFT_T,
      hitY: HIT_Y,
      fillTime: FILL,
      items: items
    },
    camera: { focus: [0.0, -0.4, 0.0], offset: [14.0, 9.2, 16.5], fov: 36 },
    palette: {
      skyTop: '#0a1a2c', skyBottom: '#1b3a4c', fog: '#1e3a48',
      stoneDry: '#4f5a54', stoneLit: '#63706a', wet: '#25404a',
      cliffRock: '#5d6a60',
      water: '#1a4f62', lamp: '#ffc463'
    },
    path: [[0.0, 10.6], [0.0, 8.6], [0.0, 6.0]],
    lamps: lamps,
    crowd: [],
    props: P.list,
    scenery: [],
    shimmer: [
      { x: 0.0, z: 0.0, w: 24.0, l: 2.4, opacity: 0.24, tint: '#bfe4f0' },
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
    blockers: MX.map(function (x) { return { x: x, z: MZ, r: 0.40 }; }),
    start: START,
    wetBandMaxY: -1,
    lampLight: true, lampLightRadius: 3.2, lampLightPower: 2.0,
    expoK: 1.12,
    propK: 0.58,
    rimK: 0.32, deckK: 0.52,
    fogK: [1.05, 2.30],
    waterOpacity: 0.46
  };
} catch (e) { window.__islandErr = e.message + ' || ' + (e.stack || '').split('\n').slice(0, 2).join(' | '); }
})();
