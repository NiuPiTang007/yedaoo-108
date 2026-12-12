/* 17 岛：02-C-2 湿石（抛石滩 8 号）。
 *
 * 知识线：石头干湿不一样，落上去的待遇不一样。
 *   干石粗糙，落地就站住；湿石滑，落上去还会顺原方向再滑 0.85 m —— 比石头半径（0.60）还远。
 *   所以同一个间距，湿石那一段要**少**蓄 0.85 m 的力 —— 跳短了，靠滑行补上；不补就滑出去掉水。
 *
 * 数值（引擎 game.js 的 JUMP 段，两处不许各写一套）：
 *   石头顶面 Y_TOP = 1.00 m，1.20 × 1.20，命中半宽 0.60；
 *   间距短-长交替 1.70 / 3.30（和 12 关同一套，避免落点窗口重叠）；
 *   湿石 slip = 0.45 m，只落在"长段"的目标石上（2 / 4 / 6 / 8 号）；
 *   v ∈ [3.2, 6.3]；湿石段要跳的是 3.40 − 0.85 = 2.55，反而更短。
 *   跨块检查：短 1.40 + 长 3.40 = 4.80 > d_max 4.05，跳满也跨不过一块。
 *
 * 九段要跳的距离：1.40 / 2.55 / 1.40 / 2.55 / 1.40 / 2.55 / 1.40 / 2.55 / 1.40
 *   干石窗口 [0.80, 2.00]，湿石窗口 [1.95, 3.15]，只差 0.05 m 交叠 —— 力度必须分得清干湿。
 */
(function () {
try {
  'use strict';

  var K = window.KIT;
  var Y_TOP = 1.00;
  var HIT_R = 0.60;
  var V_MIN = 3.2, V_MAX = 6.3;
  var SLIP = 0.85;

  var START = [0.0, 9.40];
  var Z0 = 9.00;
  var GAPS = [1.40, 3.40, 1.40, 3.40, 1.40, 3.40, 1.40, 3.40, 1.40];

  var stones = [];
  var lamps = [];
  var zones = [];
  var i, z = Z0;

  for (i = 0; i <= GAPS.length; i++) {
    if (i > 0) z = +(z - GAPS[i - 1]).toFixed(2);
    var isStart = (i === 0);
    /* 湿石：只在长段的目标石上（2/4/6/8），灯位在石头后沿一点 */
    var wet = (!isStart && (i % 2 === 0));
    stones.push({
      id: i,
      x: 0.0,
      z: z,
      w: 1.20,
      d: 1.20,
      top: Y_TOP,
      start: isStart,
      wet: wet,
      slip: wet ? SLIP : 0,
      gap: isStart ? 0 : GAPS[i - 1]
    });
    zones.push(K.slab(K.rect(0.0, z, 1.20, 1.20), Y_TOP,
      isStart ? '#7a7466' : (wet ? '#2f4a56' : '#6e6a5e'),
      wet ? '#16262e' : '#333a42'));
    if (!isStart) {
      lamps.push({ x: 0.0, y: Y_TOP + 0.55, z: z, id: i, side: false, stone: true });
    }
  }

  var P = K.propsBuilder(lamps, START);
  P.scatter(-4.2, 3.0, 1.6, 0.5, 3, { y: 0.06, tint: '#5a5a52', seed: 6, clear: 1.2 });
  P.scatter(4.4, -1.5, 1.6, 0.5, 3, { y: 0.06, tint: '#5a5a52', seed: 12, clear: 1.2 });
  P.scatter(-4.6, -9.0, 1.8, 0.5, 3, { y: 0.06, tint: '#54544c', seed: 18, clear: 1.2 });
  P.scatter(4.2, -14.5, 1.8, 0.5, 3, { y: 0.06, tint: '#54544c', seed: 24, clear: 1.2 });

  window.ISLAND = {
    id: '17',
    title: '夜岛·一百零八盏灯 · 17',
    speed: 2.4,
    noEnemies: true,
    cellJitter: 0.03,
    crowdDark: true,
    pruneSpikes: true,
    cliffStrata: true,
    rimFrom: [-10, 6, 16], rimIntensity: 0.58, fillScale: 0.48,
    layout: {
      worldSize: 34,
      waterY: 0,
      timeout: 105,
      par: 72,
      zones: zones
    },
    jump: {
      vMin: V_MIN,
      vMax: V_MAX,
      hitR: HIT_R,
      g: 9.8,
      angel: 45,
      topY: Y_TOP,
      chargeTime: 1.9,
      slip: SLIP,
      stones: stones
    },
    camera: { focus: [0.0, 1.0, -4.0], offset: [11.0, 9.0, 15.0], fov: 38 },
    palette: {
      skyTop: '#0b1729', skyBottom: '#1d2f47', fog: '#233049',
      stoneDry: '#5d594e', stoneLit: '#726b5c', wet: '#2b414c',
      cliffRock: '#6b6252',
      water: '#1b4a64', lamp: '#ffc463'
    },
    path: [[0.0, 7.6], [0.0, 7.2]],
    lamps: lamps,
    crowd: [],
    props: P.list,
    scenery: [],
    shimmer: [
      { x: -16.0, z: 10.0, w: 17.0, l: 1.30, opacity: 0.18 },
      { x: 15.0, z: -6.0, w: 16.0, l: 1.15, opacity: 0.16 },
      { x: 0.0, z: 16.0, w: 18.0, l: 1.05, opacity: 0.19, tint: '#d6e4f6' }
    ],
    gulls: [],
    fireLights: [
      { x: 0.0, y: 0.55, z: 9.0, tint: '#ffa757', power: 1.5, radius: 7.0 },
      { x: 0.0, y: 0.55, z: 1.0, tint: '#ffa757', power: 1.7, radius: 8.0 },
      { x: 0.0, y: 0.55, z: -7.0, tint: '#ffa757', power: 1.6, radius: 8.0 }
    ],
    glows: [
      { x: -13.0, y: 5.60, z: -28.0, size: 3.0, tint: '#dceaff', opacity: 0.46 }
    ],
    blockers: stones.map(function (s) { return { x: s.x, z: s.z, r: s.start ? 0.55 : 0.30 }; }),
    start: [0.0, Z0],
    wetBandMaxY: -1,
    lampLight: true, lampLightRadius: 3.0, lampLightPower: 1.9,
    expoK: 1.16,
    propK: 0.55,
    rimK: 0.30, deckK: 0.50,
    fogK: [1.05, 2.20],
    waterOpacity: 0.44
  };
} catch (e) { window.__islandErr = e.message + ' || ' + (e.stack || '').split('\n').slice(0, 2).join(' | '); }
})();
