/* 21 岛：01-B-2 双筒起吊（潮池岛 5 号）。
 *
 * 知识线：一只不够，两只一起抬——浮力是加起来的，不是取平均。
 *   沉物比单只浮筒的最大浮力还重（最重 4.2 t，单筒封顶 4.0 t），
 *   必须两只都有气才行。Q 切换浮筒，按住打气。
 *
 * 数值（引擎 game.js 的 HOIST 段 dual 分支）：
 *   合力 F = (气量A + 气量B) × 4.0；沉物被提起高度 = (F − w) × 0.5，锁 0 ~ 2.2；
 *   九只沉物重量 w = 1.0 / 1.4 / … / 4.2；灯位 midY = −0.20，命中半高 0.13。
 */
(function () {
try {
  'use strict';

  var K = window.KIT;

  var WS = [1.0, 1.4, 1.8, 2.2, 2.6, 3.0, 3.4, 3.8, 4.2];
  var FMAX = 4.0, KK = 0.5, TRAVEL = 2.2;
  var MID_Y = -0.20, HIT_Y = 0.13;
  var FILL = 3.4;

  var MX = [-8.0, -6.0, -4.0, -2.0, 0.0, 2.0, 4.0, 6.0, 8.0];
  var MZ = 0.0;
  var START = [0.0, 10.6];

  var floor = K.slab(K.rect(0, 0, 26.0, 20.0), -1.30, '#38454e', '#212b33');
  var bankS = K.slab(K.rect(0, 11.2, 26.0, 1.6), 0.10, '#5f5a4e', '#2f3a40');
  var bankN = K.slab(K.rect(0, -11.2, 26.0, 1.6), 0.10, '#5f5a4e', '#2f3a40');

  var items = [];
  var lamps = [];
  var i;

  for (i = 0; i < 9; i++) {
    items.push({ id: i, x: MX[i], z: MZ, w: WS[i] });
    lamps.push({ x: MX[i], y: 0.95, z: MZ, id: i, side: false });
  }

  var P = K.propsBuilder(lamps, START);
  P.scatter(-11.0, 8.2, 1.2, 0.5, 3, { y: 0.12, tint: '#4a545a', seed: 71, clear: 0.9 });
  P.scatter(11.0, 8.2, 1.2, 0.5, 3, { y: 0.12, tint: '#4a545a', seed: 73, clear: 0.9 });

  window.ISLAND = {
    id: '21',
    title: '夜岛·一百零八盏灯 · 21',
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
      timeout: 115,
      par: 70,
      zones: [floor, bankS, bankN]
    },
    hoist: {
      dual: true,
      fmax: FMAX,
      k: KK,
      travel: TRAVEL,
      midY: MID_Y,
      hitY: HIT_Y,
      fillTime: FILL,
      items: items
    },
    camera: { focus: [0.0, 0.2, 0.0], offset: [13.5, 8.8, 16.0], fov: 36 },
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
    blockers: MX.map(function (x) { return { x: x, z: MZ, r: 0.45 }; }),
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
