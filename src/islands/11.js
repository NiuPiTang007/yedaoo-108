/* 11 岛布局（D-158）：主题「配重投石」——02-B 族，总表里 P3 一直没做的那一支。
 *
 * 知识线（三科在场）：
 *   物理给机制  配重下落把势能灌进臂，射程随「配重质量 × 挂点臂长比」一起长；
 *   数学给反解  靶距 d = 2.0 + m·r，已知 d 与 m，r 只有一档对得上，九台九解；
 *   材料给分档  同一块石头挂近端与挂远端是两个结果 —— 石头没变，是力臂变了。
 *
 * 数值（与 sim-11 / 引擎 TREB 段同一份，四处不许各写一套）：
 *   射程 d = BASE + m · r，BASE = 2.0 m；
 *   m ∈ {1,2,3}（轻/中/重三档石头，每台固定）；
 *   挂点 r ∈ {1.0, 1.6, 2.2}（近/中/远三档，每台各档用三次）；
 *   命中窗口 |d_shot − d_target| ≤ 0.55 m。
 *
 * 九台正解（每台只需选对一档，选错落点就偏出 0.6 m 以上，不会误判）：
 *   台 0  m1 近 3.0     台 1  m1 中 3.6     台 2  m1 远 4.2
 *   台 3  m2 远 6.4     台 4  m2 近 4.0     台 5  m2 中 5.2
 *   台 6  m3 中 6.8     台 7  m3 远 8.6     台 8  m3 近 5.0
 *
 * 地形（1 m 网格，世界 34×34，水线 y=0，台面 Y_DECK=1.60）：
 *   九台投石机沿 x 一字排开在 z=4.6 的南台上，各自朝北（-z）射；
 *   每台正前方一根靶柱，柱顶一盏灯 —— 打中靶柱，灯亮一盏。
 */
(function () {
try {
  'use strict';

  var K = window.KIT;
  var Y_DECK = 1.60;

  var BASE = 2.0;
  var TIERS = [1.0, 1.6, 2.2];
  var HIT_R = 0.55;

  var MX = [-8.8, -6.6, -4.4, -2.2, 0.0, 2.2, 4.4, 6.6, 8.8];
  var MS = [1, 1, 1, 2, 2, 2, 3, 3, 3];
  var MR = [1.0, 1.6, 2.2, 2.2, 1.0, 1.6, 1.6, 2.2, 1.0];
  var MZ = 4.60;                 /* 机器所在的 z（南台） */
  var START = [0.0, 7.60];

  /* —— 主台：南北 17 m，九台机器占 z=4.6 一线，靶柱铺到 z≈-4.0 —— */
  var deck = K.slab(K.rect(0, 0, 22.0, 17.0), Y_DECK, '#6d6759', '#3a4048');
  var lipS = K.slab(K.rect(0, 8.42, 22.0, 0.30), Y_DECK + 0.08, '#73705c', '#323942');
  var lipN = K.slab(K.rect(0, -8.42, 22.0, 0.30), Y_DECK + 0.08, '#73705c', '#323942');

  /* 三档挂点在机器上的视觉位置（引擎消费：臂上三个绳结） */
  var TIER_X = [0.58, 0.92, 1.26];   /* 距立柱的水平偏移，远档更靠臂端 */

  var machines = [];
  var lamps = [];
  var targetPosts = [];
  var guides = [];   /* 瞄准带：每台一条，从底座直通自己的靶柱 */
  var i;

  for (i = 0; i < 9; i++) {
    var m = MS[i], r = MR[i];
    var d = +(BASE + m * r).toFixed(2);
    var tz = +(MZ - d).toFixed(2);

    machines.push({
      id: i,
      x: MX[i],
      z: MZ,
      m: m,                 /* 石头质量档（刻在石头上，玩家看得见） */
      answer: r,            /* 正解挂点（引擎只在验收/读数里用，不给玩家看） */
      dist: d,
      pcolor: ['#6b7a86', '#8a6a48', '#4c4c54'][m - 1],
      target: { x: MX[i], z: tz, y: Y_DECK + 1.24 }
    });

    /* 靶柱由引擎建 mesh（zone 是整层高度图，写不出 1.24 m 的细柱：round(2.22)=2 与台面同层，
     * 会完全看不见 —— D-158 踩过这一脚）。这里只记颜色档。 */
    var PCOL = ['#6b7a86', '#8a6a48', '#4c4c54'];   /* 轻/中/重三档各自的靶柱色 */
    targetPosts.push(PCOL[m - 1]);

    /* 瞄准带：一条 0.16 m 宽的浅色石带，从机器底座一直铺到靶柱脚下。
     * 九台机器各自朝北，从斜俯视角看不出"哪根柱是我的" —— 这条带子就是那根线。 */
    guides.push(K.slab(K.rect(MX[i], +((MZ + tz) / 2).toFixed(2), 0.90, +Math.abs(MZ - tz).toFixed(2)),
      Y_DECK + 0.01, '#b3a487', '#3a4048'));

    /* 九盏灯：一盏一个靶柱，灯亮 = 这台打中了 */
    lamps.push({ x: MX[i], y: Y_DECK + 1.60, z: tz, id: i, side: false });
  }

  /* —— 机器底座与靶柱：都由引擎建 mesh（见 game.js 的 trebBuild），不走 zones —— */

  /* 北侧不再砌防波堤（D-158）：3 层高的墙在低机位下只剩一块"悬在天上的黑平板"，
   * 竖屏截图上最抢眼的就是它。边界交给 walkable 判定，视觉交给远处那几块礁。 */

  /* —— 碎石：沿台面撒细石，只做质感，不挡路 —— */
  var P = K.propsBuilder(lamps, START);
  P.scatter(-8.8, 5.9, 0.9, 0.6, 3, { y: Y_DECK + 0.02, tint: '#6b6455', seed: 3, clear: 0.75 });
  P.scatter(0.0, 6.6, 1.4, 0.7, 4, { y: Y_DECK + 0.02, tint: '#6b6455', seed: 9, clear: 0.85 });
  P.scatter(8.8, 5.9, 0.9, 0.6, 3, { y: Y_DECK + 0.02, tint: '#6b6455', seed: 15, clear: 0.75 });
  P.scatter(0.0, -6.0, 3.2, 0.6, 4, { y: Y_DECK + 0.02, tint: '#5f5849', seed: 21, clear: 0.9 });

  /* —— 远景点缀：三块碎岩台，压住海平线 —— */
  var S = [];
  function sc(x, y, z, sx, sy, sz, tint) {
    S.push({ x: x, y: y, z: z, sx: sx, sy: sy, sz: sz, tint: tint });
  }
  sc(19.0, 0.30, -9.0, 6.0, 1.5, 3.0, '#15202a');
  sc(-14.0, 0.28, 12.0, 4.0, 1.4, 2.6, '#121c25');
  /* 北面礁石也撤了（D-158 二改）：低机位下它们浮在海天交界，读成一块悬空的黑板，
   * 比原来那道防波堤更抢戏。北面只留水线，剪影交给天空。 */

  var blockers = MX.map(function (x) { return { x: x, z: MZ, r: 0.72 }; })
    .concat(machines.map(function (mm) { return { x: mm.target.x, z: mm.target.z, r: 0.40 }; }));

  window.ISLAND = {
    id: '11',
    title: '夜岛·一百零八盏灯 · 11',
    speed: 2.6,
    noEnemies: true,
    cellJitter: 0.05,
    crowdDark: true,
    pruneSpikes: true,
    cliffStrata: true,
    rimFrom: [-10, 7, 16], rimIntensity: 0.64, fillScale: 0.50,
    layout: {
      worldSize: 34,
      waterY: 0,
      timeout: 90,
      par: 64,
      zones: [deck, lipS, lipN].concat(guides)
    },
    /* 投石机子系统（引擎 treb 段消费） */
    treb: {
      base: BASE,
      tiers: TIERS,
      tierX: TIER_X,
      hitR: HIT_R,
      g: 9.8,
      deckY: Y_DECK,
      releaseY: Y_DECK + 1.18,     /* 兜口释放高度 */
      launchBack: 1.55,            /* 靶距从兜口前 1.55 m 起算 */
      machines: machines
    },
    camera: { focus: [0.0, 2.4, 0.2], offset: [12.0, 10.2, 15.5], fov: 36 },
    palette: {
      skyTop: '#0c1a30', skyBottom: '#1f334e', fog: '#25304e',
      stoneDry: '#57534a', stoneLit: '#6b6559', wet: '#2b414c',
      cliffRock: '#6f6555',
      water: '#1d4f6b', lamp: '#ffc463'
    },
    /* 走位：从南沿进，先碰中间三台（m2），再往两侧走 */
    path: [[0.0, 7.6], [0.0, 5.9], [-2.2, 5.9], [2.2, 5.9], [-4.4, 5.9], [4.4, 5.9],
      [-6.6, 5.9], [6.6, 5.9], [-8.8, 5.9], [8.8, 5.9], [0.0, 5.9]],
    lamps: lamps,
    crowd: [],
    props: P.list,
    scenery: S,
    shimmer: [
      { x: -18.0, z: 14.0, w: 19.0, l: 1.35, opacity: 0.19 },
      { x: -30.0, z: 4.0, w: 16.0, l: 1.15, opacity: 0.16 },
      { x: 2.0, z: 17.2, w: 17.0, l: 1.05, opacity: 0.20, tint: '#d6e4f6' }
    ],
    gulls: [
      { cx: 2.0, cz: -2.0, r: 12.0, y: 6.8, speed: 0.22, bob: 0.34, t0: 0.9, tint: '#1c2836' }
    ],
    /* 火盆点光：五簇，沿九台机器拉开，整条南台都要照到（三簇只够照中间三台） */
    fireLights: [
      { x: -8.8, y: Y_DECK + 1.30, z: MZ, tint: '#ffa757', power: 1.7, radius: 8.6 },
      { x: -4.4, y: Y_DECK + 1.30, z: MZ, tint: '#ffa757', power: 1.9, radius: 9.0 },
      { x: 0.0, y: Y_DECK + 1.30, z: MZ, tint: '#ffa757', power: 1.9, radius: 9.0 },
      { x: 4.4, y: Y_DECK + 1.30, z: MZ, tint: '#ffa757', power: 1.9, radius: 9.0 },
      { x: 8.8, y: Y_DECK + 1.30, z: MZ, tint: '#ffa757', power: 1.7, radius: 8.6 }
    ],
    glows: [
      { x: -14.0, y: 6.14, z: -28.0, size: 3.0, tint: '#dceaff', opacity: 0.48 },
      /* 台面上不再放可见光晕：这一关没有火盆实物，sprite 凭空亮就是一根怪光柱。
       * 照亮交给 fireLights 的点光，画面里只留月亮那一枚。 */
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
