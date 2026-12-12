/* 24 岛：01-C-2 筏上配载（潮池岛 8 号）。
 *
 * 知识线：压得平不平，看的是"重量 × 距离"，不是光看重量。
 *   左边那只货固定放在左货位（离中 1.0 m），右边货位更远（1.5 m）——
 *   右边那只必须比左边轻，才压得回去。
 *
 * 数值（引擎 game.js 的 RAFT 段 balance 分支）：
 *   倾差 = (右重 × 1.5 − 左重 × 1.0) × 1.0，灯亮要 |倾差| ≤ 0.06；
 *   九档右货 0.4 ~ 2.0 t；九只筏的左货 0.6 ~ 3.0 t，
 *   正解右重 = 左重 ÷ 1.5，正好落在九档货上。
 */
(function () {
try {
  'use strict';

  var K = window.KIT;

  var WEIGHTS = [0.4, 0.6, 0.8, 1.0, 1.2, 1.4, 1.6, 1.8, 2.0];
  var WL = [0.6, 0.9, 1.2, 1.5, 1.8, 2.1, 2.4, 2.7, 3.0];
  var DL = 1.0, DR = 1.5;
  var KK = 1.0, HIT = 0.06;

  var MX = [-8.0, -6.0, -4.0, -2.0, 0.0, 2.0, 4.0, 6.0, 8.0];
  var MZ = 0.0;
  var START = [0.0, 10.6];

  var floor = K.slab(K.rect(0, 0, 26.0, 20.0), -1.60, '#33424c', '#1d262c');
  var bankS = K.slab(K.rect(0, 11.2, 26.0, 1.6), 0.10, '#5f5a4e', '#2f3a40');
  var bankN = K.slab(K.rect(0, -11.2, 26.0, 1.6), 0.10, '#5f5a4e', '#2f3a40');

  var items = [];
  var lamps = [];
  var i;
  for (i = 0; i < 9; i++) {
    items.push({ id: i, x: MX[i], z: MZ, wL: WL[i], dL: DL, dR: DR });
    lamps.push({ x: MX[i], y: 1.55, z: MZ, id: i, side: false });
  }

  var P = K.propsBuilder(lamps, START);
  P.scatter(-11.0, 8.2, 1.2, 0.5, 3, { y: 0.12, tint: '#4a545a', seed: 101, clear: 0.9 });
  P.scatter(11.0, 8.2, 1.2, 0.5, 3, { y: 0.12, tint: '#4a545a', seed: 103, clear: 0.9 });

  window.ISLAND = {
    id: '24',
    title: '夜岛·一百零八盏灯 · 24',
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
      par: 80,
      zones: [floor, bankS, bankN]
    },
    raft: {
      mode: 'balance',
      weights: WEIGHTS,
      k: KK,
      hit: HIT,
      items: items
    },
    camera: { focus: [0.0, 0.3, 0.0], offset: [13.6, 8.6, 16.2], fov: 36 },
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
