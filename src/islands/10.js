/* 10 岛布局（D-151）：主题「热怎么顶起东西」。
 *
 * 知识线（三科在场，去掉任一科就解不开）：
 *   物理给判据  ΔL = α · L · ΔT，窗口 ΔL ∈ [2.40, 3.45] mm 才顶得开石闸；
 *   数学给配比  十八盆煤分给九根杆，每根杆的盆数要同时满足"够长"和"不超窗"；
 *   化学给机制  金属受热是晶格振动加剧、原子间距变大 —— α 是键强决定的，
 *               键越弱（铝）同样的温度胀得越多，所以"好材质要的火反而少"。
 *
 * 数值（与 sim-10 同一份，四处不许各写一套）：
 *   每盆煤 ΔT = 40 ℃（基础 20 ℃，不受热时 ΔL 恒为 0）；
 *   铁 α = 12e-6、铜 α = 17e-6、铝 α = 23e-6；
 *   杆长 L 三档：铁 2.0 m、铜 2.4 m、铝 2.8 m（1 m 体素网格写不出细杆，杆径 0.7 m）；
 *   窗口 [2.40, 3.45] mm；煤总量 18 盆。
 *
 * 九根杆的正解（唯一一组，且每档煤数不同）：
 *   铁 2.0 m × 3 盆 → 0.96 / 1.92 / 2.88 mm，第三盆才进窗；
 *   铜 2.4 m × 2 盆 → 1.63 / 3.26 mm，第二盆进窗，第三盆就超；
 *   铝 2.8 m × 1 盆 → 2.58 mm，一盆就够，两盆 5.15 顶弯。
 *   合计 3×3 + 3×2 + 3×1 = 18 盆，一盆不剩，一盆不够。
 *
 * 地形（1 m 网格，世界 34×34，水线 y=0，台面 Y_DECK=1.60）：
 *   九根杆沿三排三列排在中央台上，每根杆顶压一块石闸（闸开则灯亮）；
 *   南侧是煤场（三只煤斗），玩家来回取煤；北侧是收灯的门。
 */
(function () {
try {
  'use strict';

  var K = window.KIT;
  var Y_DECK = 1.60;

  /* —— 主台：九根杆占中段，四周留出取煤的走道 —— */
  /* 台面南边界（P0，12-10 夜）：原来 z 只铺到 4.4，而出生点是 (0,5.0) —— 人一开局就站在
   * 没有地面的格子上，WASD 四向全死，整关动不了（headless 用 __placeHero 跳点测试把这条盖住了）。
   * 现在把台面南沿推到 6.6，出生点在台面上，南侧煤场是台面自己的南半段。 */
  var deck = K.slab(K.rect(0, 0.70, 11.2, 11.8), Y_DECK, '#5b574d', '#2d333b');
  var lipS = K.slab(K.rect(0, 6.52, 11.2, 0.22), Y_DECK + 0.07, '#73705c', '#323942');
  var lipN = K.slab(K.rect(0, -5.02, 11.2, 0.22), Y_DECK + 0.07, '#73705c', '#323942');

  /* 北侧门架：九根杆全顶开，石门才抬起来 —— 本集的"赢" */
  var doorW = K.cliff(K.rect(-3.3, -5.86, 0.9, 1.2), Y_DECK + 3.4, '#514a3c');
  var doorE = K.cliff(K.rect(3.3, -5.86, 0.9, 1.2), Y_DECK + 3.4, '#514a3c');
  var doorLintel = K.cliff(K.rect(0, -5.86, 6.7, 0.9), Y_DECK + 3.4, '#5b5344');

  /* —— 九根杆：三排三列，材质按排分（北排铁、中排铜、南排铝） ——
   * 排序从北到南，玩家从南侧煤场进来先碰铝（最容易胀、也最容易顶弯），
   * 最后才碰铁（最费煤）—— 先易后难，而且第一根就会教他"多给煤是错的"。 */
  var BX = [-3.50, 0.0, 3.50];     /* 三束沿 x 横排：镜头从南往北看，左右分得开 */
  var ROD_X = [-0.98, 0.0, 0.98]; /* 束内三根沿 z 前后排 */
  var ROD_Z = [-0.98, 0.0, 0.98];
  var MAT = [
    { id: 'iron', name: '铁', alpha: 12e-6, L: 2.0, tint: '#6e7078', roadN: 3 },
    { id: 'copper', name: '铜', alpha: 17e-6, L: 2.4, tint: '#8a5238', roadN: 2 },
    { id: 'alu', name: '铝', alpha: 23e-6, L: 2.8, tint: '#a8abb0', roadN: 1 }
  ];
  var ROD_R = 0.46;                 /* 杆径（0.7 m 体素） */
  var GATE_W = 1.55, GATE_T = 0.26, GATE_D = 3.10;

  /* 九根杆按材质分成三束（一束 = 同料三根并排 + 一块大闸 + 一盏灯）。
   * D-151 改过一版"九根杆各配一块小闸"，1 m 体素下直接读成"一堆方块" ——
   * 九个小件的信息密度超过体素能承载的，改成三束之后"三种料、三种脾气"一眼分得开。 */
  var rods = [];
  var zi;
  for (zi = 0; zi < 3; zi++) {
    for (var xi = 0; xi < 3; xi++) {
      var m = MAT[2 - zi];        /* z 从北到南：zi=0 是北排 = 铁 */
      rods.push({
        id: rods.length,
        x: BX[2 - zi],
        z: ROD_Z[xi],
        y: Y_DECK,
        mat: m.id,
        L: m.L,
        alpha: m.alpha,
        coal: m.roadN,            /* 正解盆数，仅用于对照表与 sim */
        gateY: Y_DECK + m.L + GATE_T * 0.5,
        band: 2 - zi              /* 束号 = 材质索引：0 铁 / 1 铜 / 2 铝（与 BANDS.id 对齐） */
      });
    }
  }
  /* 三束闸：一块大闸压三根杆，闸抬起 = 这一束全部顶开 */
  var BANDS = MAT.map(function (mt, idx) {
    return {
      id: idx, mat: mt.id, name: mt.name,
      x: BX[2 - idx],
      z: 0.0,
      y: Y_DECK + mt.L + GATE_T * 0.5,
      w: GATE_W, d: GATE_D, t: GATE_T,
      coalNeeded: mt.roadN * 3,   /* 一束三根，每根都要够 */
      lampX: 0.0
    };
  });

  /* —— 煤斗：南侧三口，一排一斗，共 18 盆 —— */
  var HOPPERS = [
    { x: -3.50, z: 4.02, id: 0, coal: 9, y: Y_DECK + 0.98 },
    { x: 0.0, z: 4.12, id: 1, coal: 6, y: Y_DECK + 0.98 },
    { x: 3.50, z: 4.02, id: 2, coal: 3, y: Y_DECK + 0.98 }
  ];

  /* —— 道具 —— */
  var P = K.propsBuilder([[0, 0], [0, 5.0]], [5.0, 6.0]);
  var put = function (x, z, y, sx, sy, sz, ry, tint) {
    P.list.push({ x: +x.toFixed(2), z: +z.toFixed(2), y: +y.toFixed(2),
      sx: +sx.toFixed(3), sy: +sy.toFixed(3), sz: +sz.toFixed(3), ry: ry || 0, tint: tint });
  };

  /* 杆：分三段叠（杆身 / 受热段 / 顶帽），受热段才是真正变长的那一截，
   * 这样镜头推近时"哪一截在胀"一眼就能读出来，不会只看到整根杆变高。 */
  /* 杆只画固定那半截（底脚 + 缸体），活塞杆和顶帽交给引擎 heat 段每帧拉起来 ——
   * 膨胀量真实只有 2.6–3.3 mm，1 m 体素上等于看不见，所以视觉上放大 60× 表现。
   * 玩家看到的是"杆从缸里顶出来、把闸顶起来"，HUD 读数再报真实毫米数。 */
  rods.forEach(function (r) {
    var mt = null;
    MAT.forEach(function (x) { if (x.id === r.mat) mt = x; });
    put(r.x, r.z, Y_DECK + 0.10, ROD_R * 2, 0.20, ROD_R * 2, 0, '#3a3c40');              /* 底脚 */
    put(r.x, r.z, Y_DECK + 0.60, ROD_R * 2 * 1.02, 1.00, ROD_R * 2 * 1.02, 0, mt.tint);  /* 缸体 */
    put(r.x, r.z, Y_DECK + 1.11, ROD_R * 2 * 1.24, 0.10, ROD_R * 2 * 1.24, 0, '#6f6a58'); /* 缸口法兰 */
  });

  /* 石闸：三块大闸不在这里画 —— 它要跟着杆顶一起抬，只能由引擎 heat 段建动态 mesh。 */

  /* 煤斗：1.45 → 1.15 m，整排后移到台沿外一步 —— 原来三个大黑块把杆束前的台面吃掉一半。
   * 斗里的煤层不在这里画：它要跟着余量降，由引擎 heat 段每帧按 remain/max 缩放。
   *
   * D-156：原来是一整块 1.15×1.00×1.15 的实心方块 —— 煤面被它自己的顶面盖住，
   * "取一篮，煤面下沉"这个 D-152 做的读数从头到尾没人看得见，近距离就是三个黑箱。
   * 改成开口的斗：底板 + 四面墙 + 一圈亮口沿，内腔 0.87 m 露出来，煤面才读得到。
   * 外轮廓仍是 1.15（= 碰撞圆 0.58×2），走位一分不差。 */
  var HOP_WALL = 0.14, HOP_OUT = 1.15, HOP_IN = HOP_OUT - HOP_WALL * 2;
  HOPPERS.forEach(function (h) {
    var y0 = Y_DECK;
    put(h.x, h.z, y0 + 0.06, HOP_OUT, 0.12, HOP_OUT, 0, '#33363a');            /* 底板 */
    put(h.x, h.z + 0.505, y0 + 0.56, HOP_OUT, 1.00, HOP_WALL, 0, '#3f4145');   /* 南墙 */
    put(h.x, h.z - 0.505, y0 + 0.56, HOP_OUT, 1.00, HOP_WALL, 0, '#3f4145');   /* 北墙 */
    put(h.x + 0.505, h.z, y0 + 0.56, HOP_WALL, 1.00, HOP_IN, 0, '#383b40');    /* 东墙 */
    put(h.x - 0.505, h.z, y0 + 0.56, HOP_WALL, 1.00, HOP_IN, 0, '#383b40');    /* 西墙 */
    /* 口沿：比墙亮两档，是这个道具唯一的"这不是箱子"的记号；内收 0.02 免得和墙打架 */
    put(h.x, h.z, y0 + 1.04, 1.30, 0.14, 1.30, 0, '#a08a5c');
    /* 四角护板：把方箱切成"有骨架的斗"，21° 俯角下靠这个认出边界 */
    [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(function (c) {
      put(h.x + c[0] * 0.505, h.z + c[1] * 0.505, y0 + 0.52, 0.19, 0.92, 0.19, 0, '#5a5346');
    });
  });

  /* 台面薄片 */
  (function () {
    var dry = ['#5f5a4e', '#736c5d', '#544f44', '#7d7565', '#67614f'];
    function tile(x, z, y, k) {
      if (K.hashN(x * 4.3 + z * 6.1, 41 + k) < 0.55) return;
      put(x, z, y + 0.010, 0.9, 0.010, 0.9, 0,
          dry[Math.floor(K.hashN(x * 2.9 + k, z * 5.7) * 4.99)]);
    }
    for (var a = -6; a <= 6; a++) { for (var b = -5; b <= 6; b++) tile(a, b, Y_DECK, 1); }
  }());

  /* —— 远景剪影层（与 07/08/09 同一片夜海，机位朝北） —— */
  var S = [];
  var sc = function (x, y, z, sx, sy, sz, tint, far, ry) {
    S.push({ x: x, y: y, z: z, sx: sx, sy: sy, sz: sz, tint: tint, far: !!far, ry: ry || 0 });
  };
  sc(-30.0, 0.35, 2.0, 3.0, 2.4, 26.0, '#16222c');
  sc(-30.0, 1.35, 2.0, 3.2, 0.30, 26.0, '#1d2b37');
  sc(-14.0, -1.0, -28.0, 3.2, 5.2, 2.8, '#16222c');
  sc(-14.0, 3.60, -28.0, 0.9, 4.2, 0.9, '#4a5b68');
  sc(-14.0, 6.10, -28.0, 0.8, 0.8, 0.8, '#e2eeff');
  sc(-14.0, 6.70, -28.0, 1.2, 0.32, 1.2, '#1a242f');
  sc(-6.0, 0.60, -26.0, 5.4, 1.4, 3.0, '#15202c');
  sc(6.0, 1.20, -27.0, 2.6, 2.4, 2.4, '#182531');
  sc(18.0, 0.30, 8.0, 3.0, 1.5, 2.8, '#121c25');
  sc(-17.0, 0.28, 9.0, 3.4, 1.7, 2.8, '#15202a');

  window.ISLAND = {
    id: '10',
    title: '夜岛·一百零八盏灯 · 10',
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
      timeout: 48,
      par: 32,
      zones: [deck, lipS, lipN, doorW, doorE, doorLintel]
    },
    /* 热膨胀子系统（引擎 heat 段消费）：
     * coalPer = 每盆煤升温 40 ℃；baseT = 20 ℃；win 是能顶开石闸的区间；
     * bend = 超过 win 上限的余量，杆会弯、闸顶死（本集唯一"过火"惩罚）。 */
    heat: {
      coalPer: 40,
      baseT: 20,
      win: [2.40, 3.45],      /* mm */
      bendOver: 0.60,         /* 超窗上限 0.60 mm 以上判顶弯 */
      gateLift: 0.46,         /* 闸抬起来的高度（视觉；真实只胀 3 mm） */
      visualPer: 0.060,       /* 每毫米真实膨胀 → 6 cm 视觉位移（放大 60×） */
      coalTotal: 18,
      rods: rods.map(function (r) {
        return { id: r.id, x: r.x, z: r.z, y: r.y, L: r.L, alpha: r.alpha,
          mat: r.mat, roadN: r.coal, gateY: r.gateY, band: r.band,
          color: (function(){ var c='#5a5c60'; MAT.forEach(function(x){ if(x.id===r.mat) c=x.tint; }); return c; }()),
          r: ROD_R };
      }),
      bands: BANDS.map(function (b) {
        return { id: b.id, x: b.x, z: b.z, y: b.y, w: b.w, d: b.d, t: b.t, coalNeeded: b.coalNeeded };
      }),
      hoppers: HOPPERS
    },
    /* 机位（D-152 二改）：台面南沿推到 6.6 之后，原来的 8.2/4.6/9.8 把煤场裁在画外、
     * 出生的人被中间那只煤斗挡住。往后拉、把注视点抬到煤场与杆束之间。 */
    camera: { focus: [0.0, 2.0, 1.2], offset: [8.8, 4.8, 10.8], fov: 36 },
    palette: {
      skyTop: '#0c1a30', skyBottom: '#1f334e', fog: '#25304e',
      stoneDry: '#57534a', stoneLit: '#6b6559', wet: '#2b414c',
      cliffRock: '#6f6555',
      water: '#1d4f6b', lamp: '#ffc463'
    },
    /* 走位：南侧煤场 → 南排铝杆 → 中排铜杆 → 北排铁杆 → 北门 */
    path: [[1.9, 5.1], [-3.2, 2.6], [0.0, 2.6], [3.2, 2.6], [-3.2, 0.0], [0.0, 0.0], [3.2, 0.0], [-3.2, -2.6], [0.0, -2.6], [3.2, -2.6], [0.0, -5.2]],
    /* 九盏灯：每根杆旁一盏，闸开则亮（与 08/09 同一套灯箱语言） */
    /* 九盏灯挂在三块闸的正面：一束三盏，闸一抬这束三盏一起亮 ——
     * 系列符号"九盏"保住，同时把"一束三根杆顶一块闸"的关系挂在灯上（灯亮=这束通了）。 */
    lamps: (function () {
      var L = [];
      /* 一束三盏，九盏才立得住系列符号（game.js 的验收判据写死 lamps.length === 9）。
       * 位置：挂在闸的南侧面（z = 闸前表面 +0.07）、高度跟各自闸顶走（原来写死 Y_DECK+2.24，
       * 铝束的闸比它高 0.6 m，灯就悬在半空）；束内三盏间距 0.95 > 灯体 0.85，不叠。 */
      BANDS.forEach(function (b, i) {
        for (var j = 0; j < 3; j++) {
          L.push({
            x: +(b.x + (j - 1) * 0.95).toFixed(2),
            y: +(Y_DECK + 0.45).toFixed(2),
            z: +((b.d || 3.10) * 0.5 + 0.72).toFixed(2),
            id: i * 3 + j, band: i, side: false
          });
        }
      });
      return L;
    })(),
    crowd: [],
    props: P.list,
    scenery: S,
    shimmer: [
      { x: -18.0, z: 14.0, w: 19.0, l: 1.35, opacity: 0.19 },
      { x: -30.0, z: 4.0, w: 16.0, l: 1.15, opacity: 0.16 },
      { x: -14.0, z: -8.0, w: 15.0, l: 1.05, opacity: 0.16 },
      { x: -26.0, z: -16.0, w: 21.0, l: 1.45, opacity: 0.20 },
      { x: 2.0, z: 17.2, w: 17.0, l: 1.05, opacity: 0.20, tint: '#d6e4f6' },
      { x: 8.0, z: 20.4, w: 15.0, l: 0.90, opacity: 0.17, tint: '#cfe0f4' }
    ],
    gulls: [
      { cx: 2.0, cz: 0.0, r: 11.0, y: 6.4, speed: 0.22, bob: 0.34, t0: 0.9, tint: '#1c2836' },
      { cx: -3.0, cz: -1.0, r: 8.6, y: 5.6, speed: 0.30, bob: 0.26, t0: 3.6, tint: '#22303e' }
    ],
    /* 火盆点光：真照亮台面。三簇火，位置在斗口上方 0.15 m，半径 7 m 罩住整排杆。 */
    fireLights: [
      { x: -3.50, y: Y_DECK + 1.16, z: 4.02, tint: '#ffa757', power: 2.0, radius: 7.6 },
      { x: 0.0, y: Y_DECK + 1.16, z: 4.12, tint: '#ffa757', power: 2.0, radius: 7.6 },
      { x: 3.50, y: Y_DECK + 1.16, z: 4.02, tint: '#ffa757', power: 2.0, radius: 7.6 }
    ],
    glows: [
      { x: -14.0, y: 6.14, z: -28.0, size: 3.0, tint: '#dceaff', opacity: 0.48 },
      /* 煤斗火口（本集的"主灯"）：三口斗各一簇，暖橙，给画面一个暖点 ——
       * 08/09 靠灯箱当锚点，这一关没有灯箱，火就是锚点。 */
      { x: -3.50, y: Y_DECK + 0.98, z: 4.02, size: 1.5, tint: '#ffce7c', opacity: 0.9 },
      { x: -3.50, y: Y_DECK + 0.98, z: 4.02, size: 3.2, tint: '#ff9d45', opacity: 0.22 },
      { x: 0.0, y: Y_DECK + 0.98, z: 4.12, size: 1.5, tint: '#ffce7c', opacity: 0.9 },
      { x: 0.0, y: Y_DECK + 0.98, z: 4.12, size: 3.2, tint: '#ff9d45', opacity: 0.22 },
      { x: 3.50, y: Y_DECK + 0.98, z: 4.02, size: 1.5, tint: '#ffce7c', opacity: 0.9 },
      { x: 3.50, y: Y_DECK + 0.98, z: 4.02, size: 3.2, tint: '#ff9d45', opacity: 0.22 }
    ],
    /* 煤斗不吃碰撞的年代，人能从斗角穿过去（D-154）。半径取 0.58 = 斗口半宽 0.575：
     * walkable 的判定还会再加 0.3 身位，所以人最终停在离斗心 0.88 m 处，正好贴壁。
     * 一开始写 0.82，结果人生在 0.88 m 处就已经"在墙里"，一步都迈不出去。 */
    blockers: HOPPERS.map(function (h) { return { x: h.x, z: h.z, r: 0.58 }; }),
    start: [1.9, 5.1],
    wetBandMaxY: -1,
    lampLight: true, lampLightRadius: 3.7, lampLightPower: 2.1,
    expoK: 1.02,
    propK: 0.60,
    rimK: 0.32, deckK: 0.56,
    fogK: [1.10, 2.30],
    waterOpacity: 0.46
  };
} catch (e) { window.__islandErr = e.message + ' || ' + (e.stack||'').split('\n').slice(0,2).join(' | '); }
})();
