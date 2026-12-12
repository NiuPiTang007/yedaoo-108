/* 16 岛：02-B-2 换力臂（抛石滩 5 号）。
 *
 * 知识线：同样的配重，力臂不是越长越好。
 *   力臂短了，力矩小；力臂长了，臂本身转起来更费劲 —— 两头都吃亏，中间有个最佳长度。
 *   射程对力臂是一条单峰的曲线：L = 1.20 m 最远，短一半和长一倍，射程一样。
 *
 * 数值（引擎 game.js 的 TREB 段 arm 模式）：
 *   射程 D(L) = Dmax · 2·L·L0 / (L² + L0²)，Dmax = 9.0 m，L0 = 1.20 m；
 *   九档力臂：0.40 / 0.55 / 0.72 / 0.84 / 1.20 / 1.75 / 2.60 / 2.78 / 3.60 m；
 *   发射点后坐 launchBack = 0.86，所以筐距离 = D(L) − 0.86。
 *
 * 九筐（统一筐口高 1.6，只比距离）：
 *   d = 4.54(0.40 或 3.60)  5.96(0.55)  7.08(0.72)  7.60(0.84)  8.14(1.20 最远)
 *       7.54(1.75)          5.69(2.78)  4.54(0.40/3.60)  4.54(0.40/3.60)
 *
 * 三个 4.54 用同一个短力臂就能全打 —— "距离只由力臂定，不管筐站在哪"。
 */
(function () {
try {
  'use strict';

  var K = window.KIT;
  var Y_DECK = 1.60;

  var ARMS = [0.40, 0.55, 0.72, 0.84, 1.20, 1.75, 2.60, 2.78, 3.60];
  var L0 = 1.20, DMAX = 9.0;
  var HITR = 0.26;
  var LAUNCH_BACK = 0.86;

  var MX = [-8.8, -6.6, -4.4, -2.2, 0.0, 2.2, 4.4, 6.6, 8.8];
  var BH = [1.6, 1.6, 1.6, 1.6, 1.6, 1.6, 1.6, 1.6, 1.6];
  var BD = [4.54, 5.96, 7.08, 7.60, 8.14, 7.54, 5.69, 4.54, 4.54];
  var BARM = [0, 1, 2, 3, 4, 5, 7, 0, 0];   /* 每筐的正解力臂档位 */
  var MZ = 6.40;
  var START = [0.0, 8.40];

  var deck = K.slab(K.rect(0, 1.20, 22.0, 15.0), Y_DECK, '#6d6759', '#3a4048');
  var lipS = K.slab(K.rect(0, 8.72, 22.0, 0.30), Y_DECK + 0.08, '#73705c', '#323942');
  var lipN = K.slab(K.rect(0, -6.32, 22.0, 0.30), Y_DECK + 0.08, '#73705c', '#323942');

  var machines = [];
  var lamps = [];
  var guides = [];
  var i;

  for (i = 0; i < 9; i++) {
    var d = BD[i], h = BH[i];
    var tz = +(MZ - LAUNCH_BACK - d).toFixed(2);
    machines.push({
      id: i,
      x: MX[i],
      z: MZ,
      h: h,
      m: 2,
      dist: d,
      arm: BARM[i],
      pcolor: '#8a6a48',
      target: { x: MX[i], z: tz, y: Y_DECK + h, h: h }
    });
    guides.push(K.slab(K.rect(MX[i], +((MZ - LAUNCH_BACK + tz) / 2).toFixed(2), 0.80, +Math.abs(MZ - LAUNCH_BACK - tz).toFixed(2)),
      Y_DECK + 0.01, '#b3a487', '#3a4048'));
    lamps.push({ x: MX[i], y: Y_DECK + h + 0.55, z: tz, id: i, side: false });
  }

  var P = K.propsBuilder(lamps, START);
  P.scatter(-8.8, 7.6, 0.9, 0.5, 3, { y: Y_DECK + 0.02, tint: '#6b6455', seed: 4, clear: 0.75 });
  P.scatter(0.0, 7.9, 1.4, 0.5, 4, { y: Y_DECK + 0.02, tint: '#6b6455', seed: 10, clear: 0.85 });
  P.scatter(8.8, 7.6, 0.9, 0.5, 3, { y: Y_DECK + 0.02, tint: '#6b6455', seed: 16, clear: 0.75 });
  P.scatter(0.0, 2.0, 3.0, 0.5, 4, { y: Y_DECK + 0.02, tint: '#5f5849', seed: 22, clear: 0.9 });

  var blockers = MX.map(function (x) { return { x: x, z: MZ, r: 0.72 }; })
    .concat(machines.map(function (mm) { return { x: mm.target.x, z: mm.target.z, r: 0.34 }; }));

  window.ISLAND = {
    id: '16',
    title: '夜岛·一百零八盏灯 · 16',
    speed: 2.6,
    noEnemies: true,
    cellJitter: 0.05,
    crowdDark: true,
    pruneSpikes: true,
    cliffStrata: true,
    rimFrom: [-10, 7, 16], rimIntensity: 0.64, fillScale: 0.50,
    layout: {
      worldSize: 36,
      waterY: 0,
      timeout: 90,
      par: 62,
      zones: [deck, lipS, lipN].concat(guides)
    },
    treb: {
      mode: 'arm',
      arms: ARMS,
      armL0: L0,
      armDmax: DMAX,
      hitR: HITR,
      g: 9.8,
      deckY: Y_DECK,
      releaseY: Y_DECK + 1.20,
      launchBack: LAUNCH_BACK,
      machines: machines
    },
    camera: { focus: [0.0, 2.6, 1.4], offset: [12.6, 10.6, 15.8], fov: 36 },
    palette: {
      skyTop: '#0c1a30', skyBottom: '#1f334e', fog: '#25304e',
      stoneDry: '#57534a', stoneLit: '#6b6559', wet: '#2b414c',
      cliffRock: '#6f6555',
      water: '#1d4f6b', lamp: '#ffc463'
    },
    path: [[0.0, 8.4], [0.0, 6.6], [-2.2, 6.6], [2.2, 6.6], [-4.4, 6.6], [4.4, 6.6],
      [-6.6, 6.6], [6.6, 6.6], [-8.8, 6.6], [8.8, 6.6], [0.0, 6.6]],
    lamps: lamps,
    crowd: [],
    props: P.list,
    scenery: [],
    shimmer: [
      { x: -18.0, z: 14.0, w: 19.0, l: 1.35, opacity: 0.19 },
      { x: -30.0, z: 4.0, w: 16.0, l: 1.15, opacity: 0.16 },
      { x: 2.0, z: 17.2, w: 17.0, l: 1.05, opacity: 0.20, tint: '#d6e4f6' }
    ],
    gulls: [],
    fireLights: [
      { x: -8.8, y: Y_DECK + 1.30, z: MZ, tint: '#ffa757', power: 1.7, radius: 8.6 },
      { x: -4.4, y: Y_DECK + 1.30, z: MZ, tint: '#ffa757', power: 1.9, radius: 9.0 },
      { x: 0.0, y: Y_DECK + 1.30, z: MZ, tint: '#ffa757', power: 1.9, radius: 9.0 },
      { x: 4.4, y: Y_DECK + 1.30, z: MZ, tint: '#ffa757', power: 1.9, radius: 9.0 },
      { x: 8.8, y: Y_DECK + 1.30, z: MZ, tint: '#ffa757', power: 1.7, radius: 8.6 }
    ],
    glows: [
      { x: -14.0, y: 6.14, z: -28.0, size: 3.0, tint: '#dceaff', opacity: 0.48 },
      { x: 0.0, y: Y_DECK + 0.42, z: MZ, size: 1.1, tint: '#ffce7c', opacity: 0.30 }
    ],
    blockers: blockers,
    start: START,
    wetBandMaxY: -1,
    lampLight: true, lampLightRadius: 3.4, lampLightPower: 2.0,
    expoK: 1.14,
    propK: 0.60,
    rimK: 0.32, deckK: 0.56,
    fogK: [1.10, 2.30],
    waterOpacity: 0.46
  };
} catch (e) { window.__islandErr = e.message + ' || ' + (e.stack || '').split('\n').slice(0, 2).join(' | '); }
})();
