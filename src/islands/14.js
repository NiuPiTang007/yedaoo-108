/* 14 岛：02-A-1 抛物线投篮（抛石滩 1 号）。
 *
 * 知识线：力度固定，只能调出手角。
 *   同一个出手速度、同一个筐 —— 45° 不是永远最远，筐越高、最优角越往上走。
 *   矮筐（0.8 m）42° 附近最远，高筐（2.4 m）要到 50° 附近才最远。
 *
 * 数值（引擎 game.js 的 TREB 段 angle 模式消费，四处不许各写一套）：
 *   出手速度 v0 = 10.0 m/s（固定，不能调），g = 9.8，出手高 1.20 m；
 *   角度档 10°~54°，每 4° 一档，共 12 档；
 *   命中窗口 |落点 − 筐心| ≤ 0.32 m。
 *
 * 九筐（距离 = 该档精确落点，所以每筐只有一档能进；同一个角度最多中两筐）：
 *   0.8 m 带：6.06 / 7.97 / 9.48   ← 14° / 22° / 30°
 *   1.6 m 带：5.90 / 7.11 / 8.83   ← 22° / 26° / 34°
 *   2.4 m 带：5.49 / 7.09 / 8.00   ← 30° / 34° / 38°
 *
 * 地形：世界 34×34，台面 Y_DECK=1.60；九台投篮机沿 x 一字排开在 z=6.4，
 * 各朝北（-z）投；正前方 d 米处一个筐，筐口高 h、筐上方一盏灯。
 */
(function () {
try {
  'use strict';

  var K = window.KIT;
  var Y_DECK = 1.60;

  var V0 = 10.0;
  var ANGLES = [10, 14, 18, 22, 26, 30, 34, 38, 42, 46, 50, 54];
  var HITR = 0.32;

  var MX = [-8.8, -6.6, -4.4, -2.2, 0.0, 2.2, 4.4, 6.6, 8.8];
  var BD = [6.06, 7.97, 9.48, 5.90, 7.11, 8.83, 5.49, 7.09, 8.00];
  var BH = [0.8, 0.8, 0.8, 1.6, 1.6, 1.6, 2.4, 2.4, 2.4];
  var BA = [14, 22, 30, 22, 26, 34, 30, 34, 38];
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
      angle: BA[i],          /* 正解档（引擎验收用，不给玩家看） */
      dist: d,
      pcolor: ['#7a8c96', '#8a6a48', '#5c5c66'][Math.round((h - 0.8) / 0.8)],
      target: { x: MX[i], z: tz, y: Y_DECK + h, h: h }
    });
    /* 瞄准带：从投篮机脚下一路铺到筐下的立柱，九个筐远近不一时靠这条带子认门 */
    guides.push(K.slab(K.rect(MX[i], +((MZ - 0.86 + tz) / 2).toFixed(2), 0.80, +Math.abs(MZ - 0.86 - tz).toFixed(2)),
      Y_DECK + 0.01, '#b3a487', '#3a4048'));
    /* 灯挂在筐口上方 0.55 m：投进一只，这只筐的灯亮 */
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
    id: '14',
    title: '夜岛·一百零八盏灯 · 14',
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
      par: 56,
      zones: [deck, lipS, lipN].concat(guides)
    },
    /* 投篮子系统（引擎 treb 段，mode=angle） */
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
