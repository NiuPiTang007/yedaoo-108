/* 18 岛：01-A-1 盐水池（潮池岛 1 号）。
 *
 * 知识线：浮起来不是箱子变轻，是水变重。
 *   九只球密度各不相同（1.02 → 1.18），池水一开始是淡水（1.00），它们全沉底。
 *   按住加盐，盐水密度从 1.00 一路升到 1.20 —— 水越来越"重"，
 *   密度刚好对上的那只球就浮在刻度环里，停住，灯亮。
 *
 * 数值（引擎 game.js 的 BUOY 段，两处不许各写一套）：
 *   rho0 = 1.00（淡水）、rho1 = 1.20（饱和盐水）；九球 rho = 1.02 / 1.04 / … / 1.18；
 *   悬浮高度 y = yMid + (rho水 − rho球) × k，k = 6.0，锁在 ±1.35；
 *   刻度环在 yMid = 0（水面），命中半高 hitY = 0.13，要在环里停满 holdTime 0.45 s；
 *   加盐 fillTime = 5.0 s 加满，松手 drainTime = 4.0 s 回淡。
 *
 * 九只球各自对应的盐度点：0.10 / 0.20 / … / 0.90，均匀分布。
 */
(function () {
try {
  'use strict';

  var K = window.KIT;
  var WATERY = 0;

  var RHO0 = 1.00, RHO1 = 1.20;
  var K_K = 6.0;
  var Y_MID = 0.0;
  var HIT_H = 0.13;
  var HOLD = 0.45;
  var FILL = 5.0, DRAIN = 4.0;

  var MX = [-8.0, -6.0, -4.0, -2.0, 0.0, 2.0, 4.0, 6.0, 8.0];
  var MZ = 0.0;
  var COLORS = ['#9fd6e8', '#8ecbe0', '#7dbfd8', '#6cb3d0', '#5ba7c7', '#4a9bbf', '#398fb6', '#2a83ad', '#1c77a4'];
  var START = [0.0, 10.6];

  /* 池底一整块，四周留沿 */
  var floor = K.slab(K.rect(0, 0, 26.0, 20.0), -1.20, '#3a4750', '#222c34');
  var bankS = K.slab(K.rect(0, 11.2, 26.0, 1.6), 0.10, '#5f5a4e', '#2f3a40');
  var bankN = K.slab(K.rect(0, -11.2, 26.0, 1.6), 0.10, '#5f5a4e', '#2f3a40');
  var bankW = K.slab(K.rect(-13.6, 0, 1.6, 22.0), 0.10, '#5f5a4e', '#2f3a40');
  var bankE = K.slab(K.rect(13.6, 0, 1.6, 22.0), 0.10, '#5f5a4e', '#2f3a40');

  var balls = [];
  var lamps = [];
  var i;

  for (i = 0; i < 9; i++) {
    balls.push({
      id: i,
      x: MX[i],
      z: MZ,
      rho: +(1.02 + i * 0.02).toFixed(2),
      yMid: Y_MID,
      color: COLORS[i],
      postH: 3.0,
      postY: 0.30
    });
    lamps.push({ x: MX[i], y: 1.95, z: MZ, id: i, side: false });
  }

  var P = K.propsBuilder(lamps, START);
  P.scatter(-11.0, 8.0, 1.2, 0.5, 3, { y: 0.12, tint: '#4f5a60', seed: 31, clear: 0.9 });
  P.scatter(11.0, 8.0, 1.2, 0.5, 3, { y: 0.12, tint: '#4f5a60', seed: 37, clear: 0.9 });
  P.scatter(0.0, -8.6, 1.4, 0.5, 4, { y: 0.12, tint: '#4f5a60', seed: 43, clear: 1.0 });

  window.ISLAND = {
    id: '18',
    title: '夜岛·一百零八盏灯 · 18',
    speed: 2.6,
    noEnemies: true,
    cellJitter: 0.04,
    crowdDark: true,
    pruneSpikes: true,
    cliffStrata: true,
    rimFrom: [-9, 7, 15], rimIntensity: 0.60, fillScale: 0.50,
    layout: {
      worldSize: 30,
      waterY: WATERY,
      timeout: 100,
      par: 55,
      zones: [floor, bankS, bankN, bankW, bankE]
    },
    buoy: {
      rho0: RHO0,
      rho1: RHO1,
      k: K_K,
      hitY: HIT_H,
      holdTime: HOLD,
      fillTime: FILL,
      drainTime: DRAIN,
      balls: balls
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
    blockers: MX.map(function (x) { return { x: x, z: MZ, r: 0.32 }; }),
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
