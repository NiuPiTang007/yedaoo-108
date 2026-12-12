/* 13 岛布局（D-162）：主题「涨潮跳石」——108 总表 02-C-3 岛主赛，对标《超级马里奥》。
 *
 * 为什么在这一关放"对手"：108 关 92 关同题榜、4 关计时赛、12 关岛主赛，
 * 一关"对手在场"都没有（对标清单第五章的诊断）。岛主赛是唯一该有人在场的场合。
 *
 * 三股压力叠在同一块石头上：
 *   对手在追   —— AI 每 5.2 s 过一块，47 s 到终点，慢就是输；
 *   潮水在涨   —— 水位按时间漫过石顶，淹掉的石头落上去就是掉水；
 *   自己会错   —— 蓄力差一档，落点就是水里。
 * 石头一块没动，能踩的时间在变少 —— 这就是 02-C-3 的"时间窗"。
 *
 * 与 12 关共用：石头尺寸、九段间距、45° 蓄力跳（同一套 JUMP 段）。
 * 新增只有两样：tide（涨潮）与 race（对手）。

 *
 * 为什么接这一支：第 11 关是"选档"（离散、静态、想清楚再按），
 * 这一关必须是"蓄力"（连续、时机、按久了就过了）——两关手感正交，
 * 玩家才不会觉得"又是同一件事换个皮"。
 *
 * 知识线：
 *   物理给机制  45° 抛射，落点 d = v²/g —— 蓄力只改一个量，就是起跳速度 v；
 *   数学给反解  d 已知（下一块石头多远），v = √(g·d)，力度只有一个窗口；
 *   材料给分档  干石不打滑、湿石（潮线以下）摩擦小 —— 本关只用干石，湿石留给 02-C-2。
 *
 * 数值（与引擎 JUMP 段同一份，两处不许各写一套）：
 *   石头顶面 Y_TOP = 1.00 m；石头 1.8 × 1.8，命中半宽 HIT_R = 0.85；
 *   九段间距 2.20 → 3.40 递增（每段 +0.15），跳距与蓄力一一对应；
 *   v ∈ [3.2, 7.0]，蓄力 0→1 用 1.8 s（手慢也能停住）。
 *
 * 布局：一条直线沿 -z 排开，起点石在 z=7.2，九块目标石一路排到 z≈-17.9。
 * 每块目标石顶部一盏灯 —— 跳上去，灯亮。
 */
(function () {
try {
  'use strict';

  var K = window.KIT;
  var Y_TOP = 1.00;          /* 石头顶面（一层体素高，hero 站这上面） */
  var HIT_R = 0.60;          /* 落点判定半宽 = 石头半宽（1.2 m 的石） */
  /* 上限不能按"最长一段够得到"定，要按"跨不过一块"定（D-161 踩过）：
   * 短段 1.70 + 长段 3.30 = 5.00，V_MAX=7.0 时满蓄 d=5.00 —— 正好越过
   * 第一块落到第二块，负例能通关。V_MAX=6.30 → d_max=4.05 < 5.00，跨块不可能。 */
  var V_MIN = 3.2, V_MAX = 6.3;

  var START = [0.0, 9.40];
  /* 涨潮：水从 0 漫到 1.35 m。石顶 1.00 —— 水面过 1.00 那一刻，这块石头就踩不得了。
   * 62 s 涨完：约 35 s 淹到石顶（正常跳完 32 s 左右），拖到 40 s 之后
   * 后面的石头就没得踩了 —— 潮水的压力必须落在"这一局"的时间尺度上，不能只是背景。 */
  var TIDE_RISE = 1.55, TIDE_OVER = 62;
  var Z0 = 9.00;             /* 起点石中心 */
  /* 间距必须"短-长"交替，不能单调递增：
   * 单调时相邻两段的窗口只差 0.15 m，而落点窗口本身有 ±0.6 m —— 九个窗口全部重叠，
   * 一个力度能连跳好几块，"唯一解"根本不成立（D-161 第一版就是死在这）。
   * 短 1.7 / 长 3.3：窗口 [1.1,2.3] 与 [2.7,3.9]，中间留 0.4 m 死区，力度差一档必掉水。 */
  var GAPS = [1.70, 3.30, 1.70, 3.30, 1.70, 3.30, 1.70, 3.30, 1.70];

  var stones = [];           /* 起点石 + 九块目标石 */
  var lamps = [];
  var zones = [];
  var i, z = Z0;

  for (i = 0; i <= GAPS.length; i++) {
    if (i > 0) z = +(z - GAPS[i - 1]).toFixed(2);
    var isStart = (i === 0);
    stones.push({
      id: i,
      x: 0.0,
      z: z,
      w: 1.20,
      d: 1.20,
      top: Y_TOP,
      start: isStart,
      gap: isStart ? 0 : GAPS[i - 1]     /* 从上一块到这一块的距离 —— 正解就藏在这 */
    });
    /* 石头本体走 zone（1.0 m 高正好是一层体素，round(1.0)=1，不会像 11 关的细柱那样消失） */
    zones.push(K.slab(K.rect(0.0, z, 1.20, 1.20), Y_TOP, isStart ? '#7a7466' : '#6e6a5e', '#333a42'));
    if (!isStart) {
      /* 灯就坐在石面上（+0.55 = 灯座高度），不是悬在石头上方一米：
       * 悬空的灯笼在夜景里读作"挂着的灯"，与"这块石头已经过了"没关系。 */
      lamps.push({ x: 0.0, y: Y_TOP + 0.55, z: z, id: i, side: false, stone: true });
    }
  }

  /* —— 水面上零散小礁：只做"这是潮间带"的读法，不挡跳线（x 全部让开 ±1.6） —— */
  var P = K.propsBuilder(lamps, START);
  P.scatter(-4.2, 3.0, 1.6, 0.5, 3, { y: 0.06, tint: '#5a5a52', seed: 5, clear: 1.2 });
  P.scatter(4.4, -1.5, 1.6, 0.5, 3, { y: 0.06, tint: '#5a5a52', seed: 11, clear: 1.2 });
  P.scatter(-4.6, -9.0, 1.8, 0.5, 3, { y: 0.06, tint: '#54544c', seed: 17, clear: 1.2 });
  P.scatter(4.2, -14.5, 1.8, 0.5, 3, { y: 0.06, tint: '#54544c', seed: 23, clear: 1.2 });

  window.ISLAND = {
    id: '13',
    title: '夜岛·一百零八盏灯 · 13',
    speed: 2.4,                 /* 这一关本来就不用跑，速度给低一点，人不会一抖就滑出石头 */
    noEnemies: true,
    cellJitter: 0.03,
    crowdDark: true,
    pruneSpikes: true,
    cliffStrata: true,
    rimFrom: [-10, 6, 16], rimIntensity: 0.58, fillScale: 0.48,
    layout: {
      worldSize: 34,            /* 世界是 34 格（±17）—— 跳线压在 23.3 m，末端 z=-14.3 仍在界内 */
      waterY: 0,
      timeout: 110,
      par: 75,
      zones: zones
    },
    /* 跳石子系统（引擎 jump 段消费） */
    jump: {
      vMin: V_MIN,
      vMax: V_MAX,
      hitR: HIT_R,
      g: 9.8,
      angel: 45,                /* 固定 45°：只让力度变，不让人同时算两个量 */
      topY: Y_TOP,
      chargeTime: 1.8,          /* 蓄满要 1.8 s —— 手慢也停得住 */
      stones: stones
    },
    /* 涨潮（引擎 TIDE 段消费）：不给 mode，走"按时间涨"那条；deep 让淹掉的石头
     * 直接拦人不让走，wade 让浅水拖慢腿脚。 */
    tide: { rise: TIDE_RISE, over: TIDE_OVER, deep: 0.55, wade: 0.35 },
    /* 对手（引擎 RACE 段消费）：每 seg 秒过一块。9 段 × 4.2 ≈ 43 s 到终点，
     * 玩家正常 32 s 左右，压力够但追得上。seg 4.2 时 9 段约 43 s 到终点。 */
    race: { seg: 4.2, tint: '#7fd6ff', name: '抢灯的人' },
    camera: { focus: [0.0, 1.0, -4.0], offset: [11.0, 9.0, 15.0], fov: 38 },
    palette: {
      skyTop: '#0b1729', skyBottom: '#1d2f47', fog: '#233049',
      stoneDry: '#5d594e', stoneLit: '#726b5c', wet: '#2b414c',
      cliffRock: '#6b6252',
      water: '#1b4a64', lamp: '#ffc463'
    },
    /* 走位：只在起点石上站住，不鼓励乱跑（石头只有 1.8 宽，走出去就是水） */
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
    /* 三簇火光沿跳线摆（D-161 二改）：只给起点一簇时，第四块往后的石头全在黑里，
     * 玩家看不见"下一块在哪"——这关本来就是靠看落点跳的。 */
    fireLights: [
      { x: 0.0, y: 0.55, z: 9.0, tint: '#ffa757', power: 1.5, radius: 7.0 },
      { x: 0.0, y: 0.55, z: 1.0, tint: '#ffa757', power: 1.7, radius: 8.0 },
      { x: 0.0, y: 0.55, z: -7.0, tint: '#ffa757', power: 1.6, radius: 8.0 }
    ],
    glows: [
      { x: -13.0, y: 5.60, z: -28.0, size: 3.0, tint: '#dceaff', opacity: 0.46 }
    ],
    blockers: stones.map(function (s) { return { x: s.x, z: s.z, r: s.start ? 0.55 : 0.30 }; }),
    /* 主角站在第一块石头上，不是南岸 —— 这一关的"岸"就是石头本身 */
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
