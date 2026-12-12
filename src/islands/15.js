/* 15 岛：02-A-2 两倍角（抛石滩 2 号）。
 *
 * 知识线：同一个落点有两条弧。
 *   低平的那条擦着过去，高抛的那条砸下来 —— 两条都真实存在，能不能用要看中间挡没挡东西。
 *   出手速度仍然固定（v0 = 10.0），只有角度能动，但这一次每只筐有两个解。
 *
 * 数值（引擎 game.js 的 TREB 段 angle 模式 + beam 判定）：
 *   v0 = 10.0 m/s、出手高 1.20 m、g = 9.8，角度档 20°~70° 每 5°（11 档）；
 *   每筐两条弧的落点差 ≤ 0.6，所以两条都进同一只筐；
 *   筐前 1.5 m 一根横梁：梁高 1.10 的两只筐（高筐）两弧都过得去，
 *   梁高 2.35 的六只筐（矮筐、中筐）低弧会撞梁，只有高弧能进。
 *
 * 九筐：
 *   2.4 高：5.79(30/70)  7.28(35/65)  8.49(40/55)   ← 梁 1.10，两弧都通
 *   0.8 低：7.76(20/65)  8.83(25/60)  9.67(30/55)   ← 梁 2.35，只高弧
 *   1.6 中：6.62(25/70)  7.85(30/65)  8.34(30/60)   ← 梁 2.35，只高弧
 */
(function () {
try {
  'use strict';

  var K = window.KIT;
  var Y_DECK = 1.60;

  var V0 = 10.0;
  var ANGLES = [20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70];
  var HITR = 0.30;
  var BEAM_BACK = 1.50;

  var MX = [-8.8, -6.6, -4.4, -2.2, 0.0, 2.2, 4.4, 6.6, 8.8];
  /* 每筐：高等、距离、低弧、高弧、梁高 */
  var BH = [2.4, 2.4, 2.4, 0.8, 0.8, 0.8, 1.6, 1.6, 1.6];
  var BD = [5.79, 7.28, 8.49, 7.76, 8.83, 9.67, 6.62, 7.85, 8.34];
  var BLO = [30, 35, 40, 20, 25, 30, 25, 30, 30];
  var BHI = [70, 65, 55, 65, 60, 55, 70, 65, 60];
  var BBEAM = [1.10, 1.10, 1.10, 2.35, 2.35, 2.35, 2.35, 2.35, 2.35];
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
    var tz = +(MZ - 0.86 - d).toFixed(2);
    machines.push({
      id: i,
      x: MX[i],
      z: MZ,
      h: h,
      angle: BLO[i],          /* 低弧（验收用） */
      angle2: BHI[i],         /* 高弧 */
      dist: d,
      pcolor: BBEAM[i] < 2 ? '#7a8c96' : '#8a6a48',
      beam: { h: BBEAM[i], back: BEAM_BACK },
      target: { x: MX[i], z: tz, y: Y_DECK + h, h: h }
    });
    guides.push(K.slab(K.rect(MX[i], +((MZ - 0.86 + tz) / 2).toFixed(2), 0.80, +Math.abs(MZ - 0.86 - tz).toFixed(2)),
      Y_DECK + 0.01, '#b3a487', '#3a4048'));
    lamps.push({ x: MX[i], y: Y_DECK + h + 0.55, z: tz, id: i, side: false });
  }

  var P = K.propsBuilder(lamps, START);
  P.scatter(-8.8, 7.6, 0.9, 0.5, 3, { y: Y_DECK + 0.02, tint: '#6b6455', seed: 3, clear: 0.75 });
  P.scatter(0.0, 7.9, 1.4, 0.5, 4, { y: Y_DECK + 0.02, tint: '#6b6455', seed: 9, clear: 0.85 });
  P.scatter(8.8, 7.6, 0.9, 0.5, 3, { y: Y_DECK + 0.02, tint: '#6b6455', seed: 15, clear: 0.75 });
  P.scatter(0.0, 2.0, 3.0, 0.5, 4, { y: Y_DECK + 0.02, tint: '#5f5849', seed: 21, clear: 0.9 });

  var blockers = MX.map(function (x) { return { x: x, z: MZ, r: 0.72 }; })
    .concat(machines.map(function (mm) { return { x: mm.target.x, z: mm.target.z, r: 0.34 }; }));

  window.ISLAND = {
    id: '15',
    title: '夜岛·一百零八盏灯 · 15',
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
      par: 60,
      zones: [deck, lipS, lipN].concat(guides)
    },
    treb: {
      mode: 'angle',
      v0: V0,
      angles: ANGLES,
      hitR: HITR,
      g: 9.8,
      deckY: Y_DECK,
      releaseY: Y_DECK + 1.20,
      launchBack: 0.86,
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
