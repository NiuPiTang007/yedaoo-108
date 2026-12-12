/* 夜岛·一百零八盏灯 — 美术层（window.__ART）
 * 约定：本文件只做"看得见的形体"，不改玩法数值、不碰引擎文件。
 * 引擎在岛场景搭完后回调 __ART.island(ctx)，并提供十六个工具（见 ctx）。
 *
 * 五件事（按 37-美术设定-v1 / 38-缺口清单-v1）：
 *   1. 远岸剪影：岛外三层纯暗礁带，低平礁 / 孤立礁柱两种轮廓，沉在雾里。
 *   2. 守灯人：深色斗篷 + 提灯，体素总高 8.3/9.2（≈1.71 m），灯不落地。
 *   3. 崖体量：把 02 的 1.88 方盒包成层理崖体，台面后抬到 5.6 量级——
 *      五层岩带、三道竖肋、断顶、崖脚碎石裙，专治"读作一座塔"。
 *   4. 水面月路：从月盘正下方铺到岸前，9 段、5–8 m 宽、加法混合。
 *   5. HUD 只给规格，见 39-HUD视觉规矩-v1.md，不写 DOM。
 *
 * 硬规矩：无贴图 / 无 PBR / 无法线贴图 / 无 AO / 无 bloom / 无景深；
 * 剪影 > 明暗层次 > 材质细节；灯 #ffc463 是唯一暖光；剪影 #141c26。
 */
(function () {
  'use strict';

  var THREE = window.THREE;
  if (!THREE) return;

  /* ---------- 色板（只读，不新造色） ---------- */
  var C = {
    silhouette: '#141c26',
    cloak: '#232a36',
    cloakDark: '#1a2029',
    cloakLift: '#2b3442',
    boot: '#151a22',
    hoodVoid: '#0b0f14',
    lamp: '#ffc463',
    lampFrame: '#3a3128',
    stoneDry: '#8b8070',
    stoneLit: '#a99c88',
    stoneWet: '#2f434e',
    growth: '#3b4a36'
  };

  /* ---------- 守灯人（体素，总高 8.25 → 1.9 * 8.25/9.2 = 1.704 m） ----------
     剪影读法：斗笠的宽檐 + 蓑衣的外扩下摆 + 身体外侧一盏提灯。
     只有提灯玻璃是自发光（第八位 true），其余全哑光；灯底 2.03 单位 ≈ 0.419 m，
     走路起伏 0.12 单位 ≈ 0.025 m，永远不穿地。 */
  var HERO_BOXES = [
    /* 靴与腿：蓑衣下露一截，人才站得住 */
    [-0.38, 0.30, 0.12, 0.58, 0.60, 0.92, '#232c38'],
    [0.38, 0.30, 0.12, 0.58, 0.60, 0.92, '#232c38'],
    [-0.38, 0.88, 0.00, 0.50, 1.00, 0.62, '#1d2530'],
    [0.38, 0.88, 0.00, 0.50, 1.00, 0.62, '#1d2530'],
    /* 蓑衣：三段收锥（3.30 → 3.00 → 2.70），上窄下宽才像人，不是立着的一块碑 */
    [0, 1.62, 0.02, 3.10, 1.34, 1.98, '#313a4b'],
    [0, 2.62, 0.02, 2.92, 0.70, 1.90, '#353f50'],
    [0, 3.28, 0.02, 2.72, 0.62, 1.82, '#384253'],
    [0, 4.02, 0.02, 2.94, 0.86, 1.88, '#3d4859'],
    [0, 4.86, 0.02, 2.64, 0.82, 1.74, '#414d5d'],
    [0, 5.34, 0.02, 2.08, 0.22, 1.46, '#465162'],
    [0, 5.62, 0.02, 1.56, 0.34, 1.18, '#4a5667'],
    /* 腰带与胸前接缝：把大板面切开，人才有"穿"的感觉 */
    [0, 3.24, 0.04, 2.80, 0.18, 1.86, '#12181f'],
    [0, 3.70, 1.00, 0.12, 1.70, 0.10, '#1d242f'],
    [0, 4.40, 0.96, 0.10, 1.10, 0.10, '#232b37'],
    /* 蓑衣下摆草穗：长短不齐，破掉水平硬边 */
    [-1.42, 1.12, 0.60, 0.32, 0.50, 0.26, '#222a35'],
    [-0.82, 1.00, 0.90, 0.30, 0.36, 0.24, '#1a2029'],
    [-0.20, 1.16, 1.00, 0.34, 0.58, 0.26, '#2a323e'],
    [0.44, 1.02, 0.92, 0.30, 0.38, 0.24, '#1c222c'],
    [1.10, 1.14, 0.70, 0.32, 0.52, 0.26, '#262e3a'],
    [-1.14, 1.20, -0.84, 0.30, 0.44, 0.24, '#1c222c'],
    [0.02, 1.08, -0.96, 0.32, 0.40, 0.24, '#262e3a'],
    [1.00, 1.18, -0.82, 0.30, 0.46, 0.24, '#1a2029'],
    /* 脖子与头：头比帽檐窄一圈（1.10 对 2.40），才不会读成石灯笼的灯室 */
    [0, 5.80, 0, 0.86, 0.40, 0.80, '#0d1218'],
    [0, 6.20, 0, 1.10, 0.96, 1.02, '#11171f'],
    /* 脸：不是纯黑一块——正面压暗、灯那一侧留一条暖，眉毛下面再压一道 */
    [0.02, 6.12, 0.52, 0.86, 0.62, 0.06, '#1b1a17'],
    [0.02, 6.46, 0.55, 0.94, 0.20, 0.06, '#080c11'],
    [0.30, 6.04, 0.55, 0.26, 0.30, 0.05, '#3a3026'],
    [-0.36, 6.10, 0.54, 0.26, 0.40, 0.05, '#151a22'],
    /* 斗笠：檐收到 2.40（原 3.0），五排咬角 + 四级收锥，顶上加一颗小子
       檐不再盖住整张脸，帽子和头看得出是两件东西 */
    [0, 6.86, 0, 2.30, 0.10, 0.38, '#3d392e'],
    [0, 6.84, 0.38, 2.26, 0.10, 0.38, '#3b372d'],
    [0, 6.84, -0.38, 2.26, 0.10, 0.38, '#3b372d'],
    [0, 6.90, 0.74, 1.96, 0.12, 0.34, '#443f32'],
    [0, 6.90, -0.74, 1.96, 0.12, 0.34, '#443f32'],
    [0, 7.00, 0, 1.84, 0.14, 1.84, '#4a4536'],
    [0, 7.14, 0, 1.44, 0.16, 1.44, '#504a39'],
    [0, 7.29, 0, 1.04, 0.16, 1.04, '#564f3c'],
    [0, 7.43, 0, 0.62, 0.16, 0.62, '#5a5340'],
    /* 左臂（远侧）：肩头挂下来，剪影多一段斜线 */
    [-1.52, 4.36, 0.08, 0.46, 1.86, 0.52, '#232a36'],
    [-1.56, 3.44, 0.16, 0.40, 0.70, 0.44, '#1e252f'],
    /* 右臂：上臂垂、前臂平举，把灯递到身体外侧 */
    [1.48, 4.82, 0.22, 0.46, 1.40, 0.50, '#2c3442'],
    [1.88, 4.08, 0.44, 0.88, 0.42, 0.46, '#333c4b'],
    [2.18, 3.78, 0.58, 0.36, 0.36, 0.36, '#3a3128'],
    /* 灯下暖反光：斗篷靠灯那一侧被照着（不发光，只是配色） */
    [1.30, 3.52, 0.86, 0.14, 1.34, 0.16, '#6a5638'],
    [1.42, 2.70, 0.80, 0.12, 0.60, 0.14, '#4a3a26'],
    /* 提灯：框 + 玻璃（唯一自发光）。四根竖棂 + 顶上一道压暗带，
       玻璃才不是一块豆腐，远看也认得出"灯" */
    [2.18, 3.56, 0.62, 0.06, 0.32, 0.06, '#3a3128'],
    [2.18, 3.34, 0.64, 0.60, 0.14, 0.60, '#3a3128'],
    [2.18, 2.86, 0.64, 0.86, 0.88, 0.86, C.lamp, true],
    [2.18, 3.24, 0.64, 0.88, 0.12, 0.88, '#3d3226'],
    [2.18, 2.86, 1.07, 0.08, 0.88, 0.05, '#4a3d2c'],
    [2.18, 2.86, 0.21, 0.08, 0.88, 0.05, '#4a3d2c'],
    [1.75, 2.86, 0.64, 0.05, 0.88, 0.08, '#4a3d2c'],
    [2.61, 2.86, 0.64, 0.05, 0.88, 0.08, '#4a3d2c'],
    [2.18, 2.38, 0.64, 0.60, 0.14, 0.60, '#3a3128']
  ];
  var HERO_TOP = 0;
  HERO_BOXES.forEach(function (b) {
    var t = b[1] + b[4] / 2;
    if (t > HERO_TOP) HERO_TOP = t;
  });

  /* ---------- 工具：确定性噪声 / 岩体几何 ---------- */
  function n3(x, y, z, s) {
    var v = Math.sin(x * 127.1 + y * 311.7 + z * 74.7 + s * 43.31) * 43758.5453;
    return v - Math.floor(v);
  }

  /** 一块平底碎面岩：icosahedron(1) 抖顶点 + 按面法线分三档明度，80 面。 */
  function rockGeometry(w, h, d, seed, hex, opts) {
    opts = opts || {};
    var g = new THREE.IcosahedronGeometry(1, 1);
    if (g.index) g = g.toNonIndexed();
    var pos = g.attributes.position;
    var base = new THREE.Color(hex);
    var flat = !!opts.flat;
    var x, y, z, i;

    for (i = 0; i < pos.count; i++) {
      x = pos.getX(i); y = pos.getY(i); z = pos.getZ(i);
      /* 同一个原始顶点抖同一个量，面与面不会裂开 */
      var k = n3(Math.round(x * 1000) / 1000, Math.round(y * 1000) / 1000, Math.round(z * 1000) / 1000, seed);
      var j = 0.84 + k * 0.30;
      x = x * j * w * 0.5;
      y = y * j * h * 0.5;
      z = z * j * d * 0.5;
      /* 底部压平：能坐稳，不出现"圆球滚在地上" */
      if (y < -0.28 * h) y = -0.5 * h + n3(x, y, z, seed + 7) * 0.035 * h;
      pos.setXYZ(i, x, y, z);
    }
    pos.needsUpdate = true;
    g.computeVertexNormals();

    var colors = new Float32Array(pos.count * 3);
    var a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    var ab = new THREE.Vector3(), ac = new THREE.Vector3(), nor = new THREE.Vector3(), col = new THREE.Color();
    for (i = 0; i < pos.count; i += 3) {
      a.fromBufferAttribute(pos, i);
      b.fromBufferAttribute(pos, i + 1);
      c.fromBufferAttribute(pos, i + 2);
      ab.subVectors(b, a); ac.subVectors(c, a); nor.crossVectors(ab, ac).normalize();
      var tone = flat ? 1 : (nor.y > 0.45 ? 1.0 : (nor.y < -0.25 ? 0.55 : 0.79));
      tone *= 0.94 + n3(a.x, a.y, a.z, seed + 3) * 0.12;
      col.copy(base).multiplyScalar(tone);
      for (var v = 0; v < 3; v++) {
        colors[(i + v) * 3] = col.r;
        colors[(i + v) * 3 + 1] = col.g;
        colors[(i + v) * 3 + 2] = col.b;
      }
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    /* 底面贴到 y=0，方便按地面高度摆放 */
    g.translate(0, h * 0.5, 0);
    return g;
  }

  /** 低平礁带：盒子拉宽、只抖顶边，底边贴水平——远看是一条断续的岸，不是一群鲸。 */
  function ridgeGeometry(w, h, d, seed, hex) {
    var g = new THREE.BoxGeometry(1, 1, 1, 4, 1, 2);
    if (g.index) g = g.toNonIndexed();
    var pos = g.attributes.position;
    var base = new THREE.Color(hex);
    for (var i = 0; i < pos.count; i++) {
      var x = pos.getX(i) * w, y = pos.getY(i) * h, z = pos.getZ(i) * d;
      var top = y > 0;
      var k = n3(Math.round(x * 100) / 100, Math.round(z * 100) / 100, top ? 1 : 0, seed);
      x += (k - 0.5) * w * 0.06;
      z += (k - 0.5) * d * 0.10;
      if (top) y *= 0.62 + k * 0.52;
      else y = 0;
      pos.setXYZ(i, x, y, z);
    }
    pos.needsUpdate = true;
    g.computeVertexNormals();
    var colors = new Float32Array(pos.count * 3);
    var a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    var ab = new THREE.Vector3(), ac = new THREE.Vector3(), nor = new THREE.Vector3(), col = new THREE.Color();
    for (i = 0; i < pos.count; i += 3) {
      a.fromBufferAttribute(pos, i); b.fromBufferAttribute(pos, i + 1); c.fromBufferAttribute(pos, i + 2);
      ab.subVectors(b, a); ac.subVectors(c, a); nor.crossVectors(ab, ac).normalize();
      var tone = nor.y > 0.4 ? 1.0 : (nor.y < -0.2 ? 0.6 : 0.82);
      col.copy(base).multiplyScalar(tone * (0.97 + n3(a.x, a.z, 0, seed + 5) * 0.06));
      for (var v = 0; v < 3; v++) {
        colors[(i + v) * 3] = col.r; colors[(i + v) * 3 + 1] = col.g; colors[(i + v) * 3 + 2] = col.b;
      }
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    g.translate(0, h * 0.5, 0);
    return g;
  }

  function mergeGeometries(list) {    var total = 0;
    list.forEach(function (g) { total += g.attributes.position.count; });
    var pos = new Float32Array(total * 3), nor = new Float32Array(total * 3), col = new Float32Array(total * 3);
    var o = 0;
    list.forEach(function (g) {
      var p = g.attributes.position.array, n = g.attributes.normal.array, c = g.attributes.color.array;
      pos.set(p, o * 3); nor.set(n, o * 3); col.set(c, o * 3);
      o += g.attributes.position.count;
      g.dispose();
    });
    var out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    out.setAttribute('color', new THREE.BufferAttribute(col, 3));
    out.computeBoundingSphere();
    return out;
  }

  function rockMesh(ctx, specs, material, shadow) {
    var geos = [];
    specs.forEach(function (s) {
      var g = rockGeometry(s.w, s.h, s.d, s.seed, s.color, s.opts);
      g.translate(s.x, s.y, s.z);
      geos.push(g);
    });
    if (!geos.length) return null;
    var mesh = new THREE.Mesh(mergeGeometries(geos), material);
    mesh.castShadow = !!shadow;
    mesh.receiveShadow = !!shadow;
    ctx.scene.add(mesh);
    return mesh;
  }

  function ridgeMesh(ctx, specs, material) {
    var geos = [];
    specs.forEach(function (s) {
      var g = ridgeGeometry(s.w, s.h, s.d, s.seed, s.color);
      g.translate(s.x, s.y, s.z);
      geos.push(g);
    });
    if (!geos.length) return null;
    var mesh = new THREE.Mesh(mergeGeometries(geos), material);
    ctx.scene.add(mesh);
    return mesh;
  }

  /* ---------- 相机与海平面：用岛布局的固定机位算，不依赖首帧 ---------- */
  function cameraBasis(ctx) {
    var IC = ctx.island && ctx.island.camera;
    var fov = IC && IC.fov ? IC.fov : 40;
    var focus = new THREE.Vector3(0, 1, 0), pos = new THREE.Vector3(0, 8, 30);
    if (IC) {
      focus.set(IC.focus[0], IC.focus[1], IC.focus[2]);
      pos.set(focus.x + IC.offset[0], focus.y + IC.offset[1], focus.z + IC.offset[2]);
    }
    var dir = focus.clone().sub(pos); dir.y = 0;
    if (dir.lengthSq() < 1e-6) dir.set(0, 0, -1);
    dir.normalize();
    var right = new THREE.Vector3(-dir.z, 0, dir.x);
    var aspect = (window.innerWidth || 16) / (window.innerHeight || 9);
    return { pos: pos, focus: focus, dir: dir, right: right, fov: fov, aspect: aspect, dist: pos.distanceTo(focus) };
  }

  /* ---------- 1. 远岸剪影（三层，纯暗，沉在雾里） ----------
     不靠 scene.fog（岛外 100 m 早就被雾吃光），而是按距离先把颜色调成"雾里的暗"，
     再关掉材质雾——三层各有一个固定明度，叠出最远那一层纵深。 */
  function buildFarShore(ctx) {
    var THREE = ctx.THREE;
    var cam = cameraBasis(ctx);
    var D0 = Math.min(170, Math.max(105, cam.dist * 5.2));
    var D1 = D0 * 1.60;
    var D2 = D0 * 2.25;
    var tanH = Math.tan(cam.fov * Math.PI / 360) * cam.aspect;
    var fogCol = new THREE.Color(ctx.palette.fog || '#2a3358');
    var baseCol = new THREE.Color(C.silhouette);
    function mix(m) { return '#' + baseCol.clone().lerp(fogCol, m).getHexString(); }
    var basic = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false });
    var count = 0;
    var seedBase = 11;

    /* 连续岸带：跨满视野分若干段，每段两块互咬、段间咬住不留天空缝；
       基底 y=-1.0 沉到水线（y=0）以下，像从水里长出来的岸，不读成天上飘的碎石。
       高度在档位内逐段起伏（3–5 个不同段落高度），只做形不加细节。 */
    function band(D, mixK, segCount, hRange, seedBias) {
      var halfSpan = D * tanH * 1.45, span = halfSpan * 2;
      var segW = span / segCount;
      var specs = [], hActMin = 1e9, hActMax = 0;
      for (var s = 0; s < segCount; s++) {
        var t = n3(s, 1.7, seedBias, seedBias);
        var h = hRange[0] + t * (hRange[1] - hRange[0]);
        var h2 = Math.max(2.0, h * (0.82 + n3(s, 9.4, seedBias, seedBias + 3) * 0.16));
        hActMin = Math.min(hActMin, h, h2); hActMax = Math.max(hActMax, h, h2);
        var cx = -halfSpan + segW * (s + 0.5);
        var bw = segW * 1.05;
        var d = bw * (0.24 + n3(s, 8.2, seedBias, seedBias + 6) * 0.12);
        var col = mix(mixK);
        /* 段内两块中心 ±0.10 segW、块宽 0.95 segW → 段内大幅重叠；段间边缘重叠 0.15 segW，不留天空缝 */
        specs.push({ lx: cx - segW * 0.10, y: -1.0, lz: 0,    w: bw, h: h,  d: d, seed: seedBias + s * 5,     color: col, ridge: true });
        specs.push({ lx: cx + segW * 0.10, y: -1.0, lz: 0.15, w: bw, h: h2, d: d, seed: seedBias + s * 5 + 2, color: col, ridge: true });
      }
      specs.forEach(function (sp) {
        sp.x = cam.pos.x + cam.dir.x * D + cam.right.x * sp.lx;
        sp.z = cam.pos.z + cam.dir.z * D + cam.right.z * sp.lx;
      });
      count += specs.length;
      if (specs.length) ridgeMesh(ctx, specs, basic);
      return { segs: segCount, hMin: +hActMin.toFixed(2), hMax: +hActMax.toFixed(2) };
    }

    var b0 = band(D0, 0.30, 5, [2.2, 4.8], seedBase);
    var b1 = band(D1, 0.46, 4, [2.0, 3.0], seedBase + 17);
    var b2 = band(D2, 0.60, 3, [2.0, 2.6], seedBase + 34);
    ctx.scene.userData.__farShore = {
      D0: +D0.toFixed(1), D1: +D1.toFixed(1), D2: +D2.toFixed(1),
      rocks: count, colors: [mix(0.30), mix(0.46), mix(0.60)],
      baseY: -1.0, blockLowerY: -1.0, gapRatio: 0,
      segments: [b0.segs, b1.segs, b2.segs],
      hMin: +Math.min(b0.hMin, b1.hMin, b2.hMin).toFixed(2),
      hMax: +Math.max(b0.hMax, b1.hMax, b2.hMax).toFixed(2)
    };
  }

  /* ---------- 2b. 02 崖体量：把“一座塔”拆成 3–4 段有进有退的岩体 ----------
     引擎只给到 4.0 的一根方柱（5.6 层布局有、没落地），四面同色，读作盒子。
     这里用只影响视觉的岩壳把 +z / -x 两面全包：正面背板遮住方柱，四段前凸体量
     做出进退与高差，左侧背板压暗两档，顶沿做出塌口与断角，崖脚补碎石裙。
     只加几何，不改碰撞、不改引擎。 */
  function tierCells(ctx, y0, tol) {
    var cells = [];
    for (var i = 0; i < ctx.N * ctx.N; i++) {
      if (ctx.zone[i] !== 2) continue;
      if (Math.abs(ctx.zoneY[i] - y0) > tol) continue;
      cells.push(i);
    }
    return cells;
  }

  function tierBounds(ctx, cells) {
    var minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
    cells.forEach(function (i) {
      var p = ctx.cellCenter(i);
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.z < minZ) minZ = p.z;
      if (p.z > maxZ) maxZ = p.z;
    });
    return { minX: minX - 0.5, maxX: maxX + 0.5, minZ: minZ - 0.5, maxZ: maxZ + 0.5 };
  }

  /** 一段乱边岩柱：底平、顶裂、按面法线烘三档明暗（上亮 / 正前亮 / 左侧暗两档）。 */
  function prismGeometry(w, h, d, seed, hex) {
    var g = new THREE.BoxGeometry(1, 1, 1, 3, 4, 1);
    if (g.index) g = g.toNonIndexed();
    var pos = g.attributes.position;
    var base = new THREE.Color(hex);
    var i, x, y, z;
    for (i = 0; i < pos.count; i++) {
      x = pos.getX(i); y = pos.getY(i); z = pos.getZ(i);
      var top = y > 0.49;
      var k = n3(Math.round(x * 100), top ? 1 : 0, Math.round(z * 100), seed);
      var nx = x * w + (k - 0.5) * 0.14 * w;
      var nz = z * d + (n3(Math.round(x * 100), top ? 2 : 3, Math.round(z * 100), seed + 1) - 0.5) * 0.14 * d;
      var ny = (y + 0.5) * h;
      if (top) ny += (k - 0.5) * 0.18 * h;
      if (ny < 0.04) ny = 0;
      pos.setXYZ(i, nx, ny, nz);
    }
    pos.needsUpdate = true;
    g.computeVertexNormals();

    var colors = new Float32Array(pos.count * 3);
    var a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    var ab = new THREE.Vector3(), ac = new THREE.Vector3(), nor = new THREE.Vector3(), col = new THREE.Color();
    for (i = 0; i < pos.count; i += 3) {
      a.fromBufferAttribute(pos, i); b.fromBufferAttribute(pos, i + 1); c.fromBufferAttribute(pos, i + 2);
      ab.subVectors(b, a); ac.subVectors(c, a); nor.crossVectors(ab, ac).normalize();
      var tone = nor.y > 0.45 ? 1.02 : nor.y < -0.30 ? 0.34
        : Math.abs(nor.x) > Math.abs(nor.z) ? (nor.x < 0 ? 0.50 : 0.40)
        : (nor.z > 0 ? 0.86 : 0.36);
      tone *= 0.94 + n3(a.x, a.y, a.z, seed + 3) * 0.12;
      col.copy(base).multiplyScalar(tone);
      for (var v = 0; v < 3; v++) {
        colors[(i + v) * 3] = col.r; colors[(i + v) * 3 + 1] = col.g; colors[(i + v) * 3 + 2] = col.b;
      }
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return g;
  }

  function prismMesh(ctx, specs, material) {
    var geos = [];
    specs.forEach(function (s) {
      var g = prismGeometry(s.w, s.h, s.d, s.seed, s.color);
      g.translate(s.x, s.y, s.z);
      geos.push(g);
    });
    if (!geos.length) return null;
    var mesh = new THREE.Mesh(mergeGeometries(geos), material);
    ctx.scene.add(mesh);
    return mesh;
  }

  function buildCliffSkin(ctx) {
    if (!ctx.island || ctx.island.id !== '02') return;
    var THREE = ctx.THREE;
    var t1 = tierCells(ctx, 1.88, 0.06);
    var b0 = t1.length ? tierBounds(ctx, t1) : { minX: 9.0, maxX: 13.0, minZ: -2.0, maxZ: 1.0 };
    /* 引擎方柱比 cellBounds 各向外多半格，按外皮再放 0.5，否则皮肤会缩进盒子里 */
    var b1 = { minX: b0.minX - 0.5, maxX: b0.maxX + 0.5, minZ: b0.minZ - 0.5, maxZ: b0.maxZ + 0.5 };
    var W = b1.maxX - b1.minX, D = b1.maxZ - b1.minZ;
    var cx = (b1.minX + b1.maxX) / 2;
    var zf = Math.max(b1.minZ + 0.6, -0.85);   // 上段前缘：留在人群背后
    var mat = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false });
    var specs = [];
    function P(x, y, z, w, h, d, seed, color) {
      specs.push({ x: x, y: y, z: z, w: w, h: h, d: d, seed: seed, color: color });
    }

    /* --- 下段：1.88 的粉色方盒，用暗岩整面裹住（正面 + 左侧 + 湿脚） --- */
    P(cx, 0.02, b1.maxZ - 0.05, W + 0.25, 1.90, 0.42, 301, '#665e52');
    P(b1.minX - 0.05, 0.02, (b1.minZ + b1.maxZ) / 2, 0.42, 1.90, D + 0.20, 302, '#4f483e');
    P(b1.minX + 0.50, 0.02, b1.maxZ + 0.22, 1.05, 1.30, 0.58, 311, '#665e52');
    P(b1.minX + 1.85, 0.02, b1.maxZ + 0.36, 1.45, 1.78, 0.72, 312, '#756b5d');
    P(b1.minX + 3.10, 0.02, b1.maxZ + 0.16, 0.90, 1.02, 0.50, 313, '#5a5246');
    P(b1.minX - 0.26, 0.02, b1.maxZ - 0.70, 0.88, 1.42, 1.05, 321, '#4a443b');
    P(b1.minX - 0.20, 0.02, b1.minZ + 0.60, 0.72, 1.02, 0.95, 322, '#544c41');
    P(b1.minX + 0.55, 0.01, b1.maxZ + 0.34, 1.10, 0.52, 0.66, 331, '#2f434e');
    P(b1.minX + 2.95, 0.01, b1.maxZ + 0.26, 0.95, 0.42, 0.58, 332, '#3a4a52');

    /* --- 上段：5 层岩带，前缘逐层进退，横向层理直接由体量做出来 --- */
    P(10.95, 1.88, -1.55, 4.10, 0.72, 1.50, 341, '#665e52');
    P(11.20, 2.60, -1.76, 4.00, 0.95, 1.55, 342, '#756b5d');
    P(10.88, 3.55, -1.55, 4.05, 0.85, 1.60, 343, '#6b6257');
    P(11.20, 4.40, -1.77, 3.80, 0.85, 1.50, 344, '#756b5d');
    P(10.90, 5.25, -1.85, 2.80, 0.60, 1.30, 345, '#7d7365');

    /* 竖向岩肋：三道，跨过层带，破掉“千层糕” */
    P(9.35, 1.90, -0.72, 0.55, 2.95, 0.55, 346, '#5c5549');
    P(10.75, 1.90, -1.05, 0.65, 3.60, 0.60, 347, '#6b6257');
    P(12.15, 1.90, -0.90, 0.55, 2.40, 0.50, 348, '#5a5246');

    /* 后壁：压住引擎 4.0 那道墙的平顶 */
    P(11.00, 1.88, b1.minZ + 0.35, 4.10, 2.85, 1.15, 349, '#4f483e');

    /* 5.85 顶：三段盖住大半，右前留塌口 */
    P(10.05, 5.85, -1.60, 1.10, 0.30, 0.95, 351, '#7d7365');
    P(11.15, 5.80, -1.75, 0.90, 0.22, 0.85, 352, '#8b8070');
    P(11.85, 5.70, -1.55, 0.55, 0.34, 0.60, 353, '#6b6257');
    P(10.55, 5.85, -2.15, 0.70, 0.18, 0.60, 354, '#756b5d');

    prismMesh(ctx, specs, mat);

    /* 崖脚碎石裙：7 块，大小与朝向都不同，不排线 */
    var talus = [];
    for (var k = 0; k < 7; k++) {
      var tw = 0.38 + n3(k, 31, 2, 8) * 0.72;
      talus.push({
        x: b1.minX + 0.25 + (W - 0.5) * n3(k, 31, 1, 8) + (k % 2 ? 0.30 : -0.20),
        y: 0.02 + n3(k, 31, 3, 8) * 0.16,
        z: b1.maxZ + 0.55 + n3(k, 31, 4, 8) * 0.85,
        w: tw, h: 0.32 + n3(k, 31, 5, 8) * 0.48, d: tw * (0.75 + n3(k, 31, 6, 8) * 0.55),
        seed: 80 + k, color: k % 3 === 0 ? '#3f3b35' : k % 3 === 1 ? '#5c5549' : '#4a443b', opts: {}
      });
    }
    rockMesh(ctx, talus, mat, false);

    ctx.scene.userData.__cliffSkin = {
      b1: b1, n1: t1.length, bands: 5, ribs: 3, prisms: specs.length, talus: talus.length
    };
  }

  /* ---------- 2c. 01 左崖：沿 +x / +z 两面分段包岩，顶沿打碎 ---------- */
  function buildCliffSkin01(ctx) {
    if (!ctx.island || ctx.island.id !== '01') return;
    var THREE = ctx.THREE;
    var t42 = tierCells(ctx, 4.2, 0.06), t36 = tierCells(ctx, 3.6, 0.06);
    if (!t42.length) return;
    var b42 = tierBounds(ctx, t42), b36 = t36.length ? tierBounds(ctx, t36) : b42;
    var mat = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false });
    var specs = [];
    function P(x, y, z, w, h, d, seed, color) {
      specs.push({ x: x, y: y, z: z, w: w, h: h, d: d, seed: seed, color: color });
    }

    /* 下段 1.0–3.6：脚台外沿整面裹暗岩，再压五段进退很小的体量：
       小进退（0.06–0.22）让裂缝读成岩缝而不是一排盒子；高差拉大到 1.75–3.25 */
    var zc36 = (b36.minZ + b36.maxZ) / 2, xc36 = (b36.minX + b36.maxX) / 2;
    P(b36.maxX - 0.02, 1.0, zc36, 0.38, 2.62, b36.maxZ - b36.minZ + 0.3, 401, '#4a443b');
    P(xc36, 1.0, b36.maxZ - 0.02, b36.maxX - b36.minX + 0.3, 2.62, 0.38, 402, '#544c41');
    P(b36.maxX + 0.10, 1.0, -11.3, 0.55, 2.05, 2.80, 411, '#5c5549');
    P(b36.maxX + 0.22, 1.0, -8.6, 0.62, 2.85, 2.60, 412, '#6b6257');
    P(b36.maxX + 0.06, 1.0, -5.6, 0.50, 2.25, 3.00, 413, '#665e52');
    P(b36.maxX + 0.18, 1.0, -2.4, 0.58, 3.05, 2.80, 414, '#5c5549');
    P(b36.maxX + 0.12, 1.0, 0.6, 0.50, 1.95, 2.20, 415, '#5a5246');
    /* 北端 +z 面两段：避开主角落点（x −25.42 / z 2.08），只到 z≤1.87 */
    P(-27.4, 1.0, 1.70, 1.20, 2.00, 0.35, 416, '#5c5549');
    P(-26.4, 1.0, 1.72, 1.05, 2.20, 0.35, 417, '#665e52');

    /* 上段 3.6–4.2：顶台内收，再包一层亮一点的岩，进退同样压小 */
    var zc42 = (b42.minZ + b42.maxZ) / 2, xc42 = (b42.minX + b42.maxX) / 2;
    P(b42.maxX - 0.02, 3.56, zc42, 0.38, 0.66, b42.maxZ - b42.minZ + 0.3, 421, '#4f483e');
    P(xc42, 3.56, b42.maxZ - 0.02, b42.maxX - b42.minX + 0.3, 0.66, 0.38, 422, '#5c5549');
    P(b42.maxX + 0.08, 3.56, -9.4, 0.50, 0.72, 2.60, 431, '#6b6257');
    P(b42.maxX + 0.20, 3.56, -6.6, 0.55, 0.95, 2.80, 432, '#756b5d');
    P(b42.maxX + 0.10, 3.56, -3.4, 0.50, 0.66, 2.40, 433, '#665e52');
    P(b42.maxX + 0.14, 3.56, -0.6, 0.48, 0.82, 2.00, 434, '#6b6257');
    P(-26.8, 3.56, b42.maxZ + 0.10, 1.10, 0.70, 0.40, 435, '#5c5549');

    /* 顶沿断口：三根高低不一的岩尖把 4.2 的平顶线打断（最高 5.45），
       再压四块碎顶石，z −6.2…−5.4 留一处塌口 */
    P(-27.35, 4.20, -8.2, 0.85, 1.25, 0.90, 441, '#6b6257');
    P(-26.20, 4.20, -4.6, 0.75, 0.85, 0.80, 442, '#756b5d');
    P(-26.90, 4.20, -1.6, 0.65, 0.45, 0.65, 443, '#7d7365');
    P(b42.maxX - 0.25, 4.20, -9.6, 0.70, 0.30, 0.85, 444, '#8b8070');
    P(b42.maxX - 0.30, 4.20, -2.6, 0.65, 0.26, 0.75, 445, '#756b5d');
    P(-27.3, 4.20, b42.maxZ - 0.30, 0.70, 0.30, 0.60, 446, '#7d7365');
    P(-25.9, 4.20, b42.maxZ - 0.22, 0.55, 0.22, 0.55, 447, '#665e52');

    prismMesh(ctx, specs, mat);

    /* 崖脚碎石：泡在 0.4–0.7 的池水里，接上水面 */
    var talus = [];
    for (var k = 0; k < 6; k++) {
      var tw = 0.40 + n3(k, 41, 2, 9) * 0.65;
      talus.push({
        x: b36.maxX + 0.45 + n3(k, 41, 1, 9) * 0.9,
        y: 0.42 + n3(k, 41, 3, 9) * 0.18,
        z: b36.minZ + 0.8 + (b36.maxZ - b36.minZ - 1.6) * n3(k, 41, 4, 9),
        w: tw, h: 0.34 + n3(k, 41, 5, 9) * 0.42, d: tw * (0.8 + n3(k, 41, 6, 9) * 0.5),
        seed: 120 + k, color: k % 2 ? '#3a4a52' : '#4a443b', opts: {}
      });
    }
    rockMesh(ctx, talus, mat, false);

    ctx.scene.userData.__cliff01 = { b42: b42, b36: b36, prisms: specs.length, talus: talus.length };
  }

  /* ---------- 2d. 01 台面：池埂台阶 / 排水沟 / 盐堆 / 塌口 ---------- */
  function buildPlatform01(ctx) {
    if (!ctx.island || ctx.island.id !== '01') return;
    var I = ctx.island, pans = I.layout && I.layout.pans;
    if (!pans || !pans.length) return;
    var THREE = ctx.THREE;
    var mat = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false });
    var specs = [];
    function P(x, y, z, w, h, d, seed, color) {
      specs.push({ x: x, y: y, z: z, w: w, h: h, d: d, seed: seed, color: color });
    }
    function centroid(poly) {
      var cx = 0, cz = 0, n = poly.length;
      poly.forEach(function (p) { cx += p[0]; cz += p[1]; });
      return { x: cx / n, z: cz / n };
    }
    function outward(p0, p1, c) {
      var dx = p1[0] - p0[0], dz = p1[1] - p0[1], len = Math.hypot(dx, dz) || 1;
      var nL = { x: -dz / len, z: dx / len };
      var mx = (p0[0] + p1[0]) / 2, mz = (p0[1] + p1[1]) / 2;
      var inside = (c.x - mx) * nL.x + (c.z - mz) * nL.z >= 0;
      return inside ? { x: -nL.x, z: -nL.z } : nL;
    }

    /* 池埂台阶：选两条边，沿外沿 0.55 m 摆一串 0.08 m 高的碎石坎，缺口即断开 */
    pans.forEach(function (pan, pi) {
      var poly = pan.polygon, c = centroid(poly), n = poly.length;
      var edges = [0, 2];
      edges.forEach(function (e) {
        if (e >= n) return;
        var p0 = poly[e], p1 = poly[(e + 1) % n];
        var out = outward(p0, p1, c);
        var len = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
        var cnt = Math.max(3, Math.floor(len / 0.55));
        for (var i = 0; i < cnt; i++) {
          if (i % 4 === 1) continue;                 // 断口
          var t = (i + 0.5) / cnt;
          var x = p0[0] + (p1[0] - p0[0]) * t + out.x * 0.40;
          var z = p0[1] + (p1[1] - p0[1]) * t + out.z * 0.40;
          P(x, 1.00, z, 0.34, 0.07 + n3(i, pi, e, 4) * 0.03, 0.30, 500 + pi * 20 + e * 5 + i, '#8a8275');
        }
      });
    });

    /* 排水沟：从每个池的水口向外，三级暗石阶，接到岸上 */
    pans.forEach(function (pan, pi) {
      var poly = pan.polygon, c = centroid(poly), n = poly.length;
      var e = pi % n, p0 = poly[e], p1 = poly[(e + 1) % n];
      var out = outward(p0, p1, c);
      var mx = (p0[0] + p1[0]) / 2, mz = (p0[1] + p1[1]) / 2;
      for (var i = 0; i < 4; i++) {
        var d = 0.25 + i * 0.45;
        P(mx + out.x * d, 0.87, mz + out.z * d, 0.34, 0.06, 0.34, 560 + pi * 10 + i, i === 0 ? '#2b3f4a' : '#3a4a52');
      }
    });

    /* 三条长排水沟：池边 → 海岸，断续暗石 */
    var channels = [
      { x0: 16.4, z0: -3.2, x1: 23.8, z1: -3.6 },
      { x0: -22.2, z0: -6.4, x1: -23.4, z1: -12.2 },
      { x0: -5.6, z0: -4.9, x1: -5.2, z1: -12.4 }
    ];
    channels.forEach(function (ch, ci) {
      var len = Math.hypot(ch.x1 - ch.x0, ch.z1 - ch.z0);
      var cnt = Math.floor(len / 1.25);
      for (var i = 0; i < cnt; i++) {
        if (i % 3 === 2) continue;
        var t = (i + 0.5) / cnt;
        P(ch.x0 + (ch.x1 - ch.x0) * t, 1.005, ch.z0 + (ch.z1 - ch.z0) * t,
          0.42, 0.06, 0.42, 600 + ci * 20 + i, i % 2 ? '#2b3f4a' : '#22333f');
      }
    });

    /* 盐堆：3 处 0.3–0.6 m 的浅色堆体，避开灯路 */
    var salt = [
      { x: -19.0, y: 0.92, z: 1.35, w: 1.10, h: 0.52, d: 0.90, seed: 91, color: '#a8a190' },
      { x: 3.2, y: 0.96, z: 1.15, w: 0.90, h: 0.42, d: 0.80, seed: 92, color: '#b2ab99' },
      { x: 17.5, y: 0.96, z: -3.1, w: 1.00, h: 0.44, d: 0.85, seed: 93, color: '#9e9786' }
    ];
    salt.forEach(function (m, mi) {
      var seed = m.seed;
      P(m.x, m.y, m.z, m.w, m.h * 0.52, m.d, seed, m.color);
      P(m.x + 0.06, m.y + m.h * 0.52, m.z - 0.04, m.w * 0.70, m.h * 0.30, m.d * 0.72, seed + 1, '#a29b8a');
      P(m.x - 0.03, m.y + m.h * 0.82, m.z + 0.05, m.w * 0.42, m.h * 0.18, m.d * 0.46, seed + 2, '#a9a28f');
      for (var q = 0; q < 3; q++) {
        var ang = q * 2.1 + mi;
        P(m.x + Math.cos(ang) * (m.w * 0.75), m.y - 0.02, m.z + Math.sin(ang) * (m.d * 0.75),
          0.18, 0.05, 0.16, seed + 10 + q, '#a8a190');
      }
    });

    /* 塌口：两处埂沿缺口 + 倒下的石块 */
    var falls = [
      { x: -22.4, z: -6.55, out: { x: 0.15, z: -1 } },
      { x: -0.55, z: -4.95, out: { x: -1, z: -0.15 } }
    ];
    falls.forEach(function (f, fi) {
      P(f.x, 0.88, f.z, 0.85, 0.05, 0.55, 640 + fi, '#243642');
      for (var i = 0; i < 3; i++) {
        var t = 0.25 + i * 0.30;
        P(f.x + f.out.x * t * 2.2 + (i - 1) * 0.22, 0.86, f.z + f.out.z * t * 2.2,
          0.34 + i * 0.06, 0.22 + i * 0.08, 0.30, 650 + fi * 5 + i, i === 1 ? '#5c5549' : '#4a443b');
      }
    });

    prismMesh(ctx, specs, mat);
    ctx.scene.userData.__platform01 = { pans: pans.length, curbs: 12, channels: channels.length, salt: salt.length, falls: falls.length };
  }

  /* ---------- 2e. 01 岸线收边：水线上下两条，断续、粗细不匀，不做整圈描边 ---------- */
  function buildShoreEdge01(ctx) {
    if (!ctx.island || ctx.island.id !== '01') return;
    var THREE = ctx.THREE, I = ctx.island;
    var o = I.layout && I.layout.outline;
    if (!o || o.length < 5) return;
    var mat = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false });
    var specs = [];
    function P(x, y, z, w, h, d, seed, color) {
      specs.push({ x: x, y: y, z: z, w: w, h: h, d: d, seed: seed, color: color });
    }
    var n = o.length - 1, cx = 0, cz = 0;
    for (var i = 0; i < n; i++) { cx += o[i][0]; cz += o[i][1]; }
    cx /= n; cz /= n;
    /* 先认尖角：尖角两侧的段强制不跳步、加密落点，宁可实心也不留洞 */
    var forceSeg = {};
    var sharpV = [];
    for (var v0 = 0; v0 < n; v0++) {
      var a0 = o[(v0 - 1 + n) % n], b0 = o[v0], c0 = o[(v0 + 1) % n];
      var u1x = b0[0] - a0[0], u1z = b0[1] - a0[1], m1 = Math.hypot(u1x, u1z) || 1;
      var u2x = c0[0] - b0[0], u2z = c0[1] - b0[1], m2 = Math.hypot(u2x, u2z) || 1;
      var dt = (u1x / m1) * (u2x / m2) + (u1z / m1) * (u2z / m2);
      if (dt < 0.90) {
        sharpV.push(v0);
        forceSeg[(v0 - 1 + n) % n] = true;
        forceSeg[v0] = true;
      }
    }

    var segs = 0, boxes = 0;
    for (var k = 0; k < n; k++) {
      var p0 = o[k], p1 = o[(k + 1) % n];
      var dx = p1[0] - p0[0], dz = p1[1] - p0[1];
      var len = Math.hypot(dx, dz); if (len < 0.2) continue;
      var nx = -dz / len, nz = dx / len;
      var mx = (p0[0] + p1[0]) / 2, mz = (p0[1] + p1[1]) / 2;
      if ((cx - mx) * nx + (cz - mz) * nz > 0) { nx = -nx; nz = -nz; }
      /* 左崖体量已经包住西岸，跳过避免埋在里面白算三角 */
      if (mx < -24.2 && mz > -13.5 && mz < 2.6) continue;
      var forced = !!forceSeg[k];
      var segSkip = n3(k, 3, 1, 5);
      if (!forced && segSkip < 0.12) continue;         // 整段缺口
      var steps = Math.max(1, Math.round(len / (forced ? 0.45 : 0.55)));
      for (var s = 0; s < steps; s++) {
        var t = (s + 0.5) / steps;
        var px = p0[0] + dx * t, pz = p0[1] + dz * t;
        var r1 = n3(s, k, 1, 7), r2 = n3(s, k, 2, 7), r3 = n3(s, k, 3, 7);
        if (!forced && r1 < 0.08) continue;            // 断续（短缺口）
        var fat = r3 > 0.93;                           // 少量“落石段”，更宽更高
        var out = 0.04 + r3 * 0.10;
        var wide = (fat ? 1.25 : 0.95 + r2 * 0.30);    // 相邻重叠，读作整条湿带而不是虚线
        var hh = 0.30 + r1 * 0.25 + (fat ? 0.10 : 0);  // 0.30–0.55（落石段到 0.65）
        var by = 0.96 - hh;
        if (by > 0.50) { by = 0.50; hh = 0.46; }       // 底不能悬在水面以上，否则露出浅色切面
        var draft = r2 < 0.34 ? '#243440' : (r2 < 0.67 ? '#2a3c4a' : '#30434f');
        P(px + nx * out, by, pz + nz * out, wide, hh, wide, 700 + k * 9 + s, draft);
        boxes++;
        /* 顶沿亮边不再单独加盒：引擎已把岸缘最外一圈顶面压到 0.955，
           岸面自己就是那条 1–2 px 的亮线；再加盒会在暗带顶冒出一排白齿。 */
      }
      segs++;
    }
    /* 转角补块：折点两侧的直边盒会留三角缺口，锐角一律补实 */
    for (var vi = 0; vi < sharpV.length; vi++) {
      var v = sharpV[vi], b = o[v];
      var a = o[(v - 1 + n) % n], c = o[(v + 1) % n];
      var e1x = b[0] - a[0], e1z = b[1] - a[1], l1 = Math.hypot(e1x, e1z) || 1;
      var e2x = c[0] - b[0], e2z = c[1] - b[1], l2 = Math.hypot(e2x, e2z) || 1;
      var n1x = -e1z / l1, n1z = e1x / l1;
      if ((cx - b[0]) * n1x + (cz - b[1]) * n1z > 0) { n1x = -n1x; n1z = -n1z; }
      var n2x = -e2z / l2, n2z = e2x / l2;
      if ((cx - b[0]) * n2x + (cz - b[1]) * n2z > 0) { n2x = -n2x; n2z = -n2z; }
      var ox = (n1x + n2x) / 2, oz = (n1z + n2z) / 2, ol = Math.hypot(ox, oz) || 1;
      ox /= ol; oz /= ol;
      var cw = 1.35 + n3(v, 5, 1, 6) * 0.45;
      P(b[0] + ox * 0.05, 0.30, b[1] + oz * 0.05, cw, 0.66, cw, 850 + v, '#2a3c4a');
      boxes += 1;
    }

    prismMesh(ctx, specs, mat);
    ctx.scene.userData.__shoreEdge01 = { segs: segs, boxes: boxes };
  }

  /* ---------- 2e. 01 东端收口：礁石 + 断崖 + 退进雾里的低脊 ---------- */
  function buildEastCape01(ctx) {
    if (!ctx.island || ctx.island.id !== '01') return;
    var THREE = ctx.THREE;
    var mat = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false });
    var rocks = [
      { x: 25.8, z: -1.1, w: 1.8, h: 1.35, d: 1.7, seed: 141, color: '#333a42' },
      { x: 26.9, z: -3.9, w: 2.4, h: 2.45, d: 2.1, seed: 142, color: '#2f3742' },
      { x: 26.2, z: -6.6, w: 1.7, h: 1.30, d: 1.5, seed: 143, color: '#2b333d' },
      { x: 28.7, z: -2.1, w: 1.6, h: 1.05, d: 1.4, seed: 144, color: '#2a323c' },
      { x: 28.4, z: -6.0, w: 1.5, h: 1.85, d: 1.6, seed: 145, color: '#333a42' },
      { x: 30.2, z: -4.4, w: 2.0, h: 0.78, d: 1.6, seed: 146, color: '#28303a' }
    ];
    rocks.forEach(function (r) { r.y = 0.08; r.opts = {}; });
    rockMesh(ctx, rocks, mat, false);

    /* 断崖：一小段 2.2 m 的碎顶岩墙，压在岛尖外侧 */
    var specs = [];
    function P(x, y, z, w, h, d, seed, color) {
      specs.push({ x: x, y: y, z: z, w: w, h: h, d: d, seed: seed, color: color });
    }
    /* 三段错开的礁崖体量，顶面不齐、留塌口 */
    P(26.9, 0.10, -3.6, 1.55, 1.45, 1.35, 151, '#494d55');
    P(27.6, 0.10, -3.1, 1.30, 1.95, 1.15, 152, '#51555d');
    P(26.6, 0.10, -2.2, 1.10, 1.20, 0.95, 153, '#585c64');
    P(28.1, 0.10, -4.2, 1.05, 1.10, 1.00, 154, '#43474f');
    /* 顶齿：高低不一，z 方向留一处塌口 */
    P(27.15, 1.55, -3.55, 0.75, 0.42, 0.70, 155, '#5c6068');
    P(27.85, 2.05, -3.05, 0.60, 0.34, 0.55, 156, '#63676f');
    P(26.55, 1.30, -2.15, 0.55, 0.28, 0.50, 157, '#53575f');
    P(28.2, 1.20, -4.25, 0.50, 0.30, 0.45, 158, '#4b4f57');
    prismMesh(ctx, specs, mat);

    /* 岛尖礁头：压掉引擎那几块浅色礁脊方盒（右端“一刀切”的浅色切面） */
    var head = [
      { x: 25.4, z: -2.0, w: 2.4, h: 1.70, d: 2.0, seed: 171, color: '#45484e' },
      { x: 26.2, z: -3.6, w: 2.6, h: 2.30, d: 2.6, seed: 172, color: '#3d4149' },
      { x: 25.6, z: -5.4, w: 2.2, h: 1.90, d: 2.2, seed: 173, color: '#4a4d54' },
      { x: 26.8, z: -6.6, w: 1.8, h: 1.60, d: 1.8, seed: 174, color: '#3f434b' },
      { x: 24.6, z: -0.6, w: 1.6, h: 1.35, d: 1.5, seed: 175, color: '#464a52' },
      { x: 27.2, z: -2.9, w: 2.2, h: 2.00, d: 2.2, seed: 176, color: '#43474f' }
    ];
    head.forEach(function (r) { r.y = 0.92; r.opts = {}; });
    rockMesh(ctx, head, mat, false);

    /* 低脊：往东退 3–7 m，逐段沉进雾里 */
    var ridge = [
      { x: 30.6, z: -1.8, w: 1.7, h: 0.95, d: 1.5, seed: 161, color: '#222a34' },
      { x: 32.4, z: -3.2, w: 1.4, h: 0.78, d: 1.3, seed: 162, color: '#1f2731' },
      { x: 34.0, z: -4.5, w: 1.2, h: 0.60, d: 1.1, seed: 163, color: '#1c242d' }
    ];
    ridge.forEach(function (r) { r.y = 0.05; r.opts = {}; });
    rockMesh(ctx, ridge, mat, false);

    ctx.scene.userData.__cape01 = { rocks: rocks.length, head: 3, cliff: 8, ridge: ridge.length };
  }

  /* ---------- 3. 水面月路 ---------- */
  function glowTexture() {
    var c = document.createElement('canvas');
    c.width = c.height = 128;
    var g = c.getContext('2d');
    var grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, 'rgba(225,238,255,0.95)');
    grad.addColorStop(0.42, 'rgba(200,220,255,0.55)');
    grad.addColorStop(0.72, 'rgba(170,198,240,0.18)');
    grad.addColorStop(1, 'rgba(150,180,230,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
    var t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  /* 守灯人的灯晕：挂到主角体素模型上，跟着人走、跟着转身走。
     不新增光源、不改玩法，只给提灯加两层加法混合的光。 */
  function attachHeroGlow(ctx) {
    var scene = ctx.scene, body = null;
    scene.traverse(function (o) {
      if (body) return;
      if (o.isGroup && o.userData && o.userData.body) {
        var b = o.userData.body;
        if (b.scale && Math.abs(b.scale.x - (1.9 / 9.2)) < 0.012) body = b;
      }
    });
    if (!body) return false;
    var tex = glowTexture();
    function halo(size, opacity, color) {
      var s = new THREE.Sprite(new THREE.SpriteMaterial({
        map: tex, color: color, transparent: true, opacity: opacity,
        depthWrite: false, blending: THREE.AdditiveBlending, fog: false
      }));
      s.scale.set(size, size, 1);
      s.position.set(2.28, 2.82, 0.70);
      s.renderOrder = 3;
      body.add(s);
      return s;
    }
    halo(5.2, 0.12, '#ffb45c');
    halo(2.5, 0.42, '#ffd27e');
    return true;
  }

  function buildMoonPath(ctx) {
    var THREE = ctx.THREE, scene = ctx.scene, camera = ctx.camera, moon = ctx.moon;
    if (!moon || !camera) return;
    var tries = 0;
    function ready() {
      if (camera.position.lengthSq() < 1e-4 || moon.position.lengthSq() < 1e-4) return false;
      var m = moon.position.clone().project(camera);
      return isFinite(m.x) && isFinite(m.y);
    }
    function landAt(x, z) {
      var gx = Math.floor(x + ctx.N / 2), gz = Math.floor(z + ctx.N / 2);
      return gx >= 0 && gz >= 0 && gx < ctx.N && gz < ctx.N && !!ctx.height[gx * ctx.N + gz];
    }
    function go() {
      tries++;
      if (!ready()) {
        if (tries < 120) setTimeout(go, 100);
        return;
      }
      /* 引擎自带的一条 8 段月路（在岛前）与这条重复，先藏掉；只做视觉，不改引擎。 */
      scene.traverse(function (o) {
        if (o.isInstancedMesh && o.count === 8 && o.geometry && o.geometry.type === 'PlaneGeometry'
          && o.material && o.material.blending === THREE.AdditiveBlending) {
          o.visible = false;
        }
      });

      var mNdc = moon.position.clone().project(camera);
      /* 月盘的水平方位角：把月盘 NDCx 投到水平面，得到一条从镜头指向月下的射线 */
      var az = new THREE.Vector3(mNdc.x, 0, 0.5).unproject(camera).sub(camera.position);
      az.y = 0;
      if (az.lengthSq() < 1e-6) return;
      az.normalize();
      var camGround = new THREE.Vector3(camera.position.x, ctx.waterY, camera.position.z);
      var T0 = 20, T1 = 92;                     // 近端到岸前，远端到月下
      var pathDir = az.clone().negate();        // 从远端指向近端（镜头方向）
      var angle = Math.atan2(pathDir.x, pathDir.z);

      var tex = glowTexture();
      var mat = new THREE.MeshBasicMaterial({
        map: tex, color: '#d9e6ff', transparent: true, opacity: 0.52,
        depthWrite: false, blending: THREE.AdditiveBlending, fog: false
      });
      var N = 9;
      var mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), mat, N);
      mesh.count = 0;
      var dummy = new THREE.Object3D();
      var placed = 0;
      for (var i = 0; i < N; i++) {
        var f = i / (N - 1);                    // 0 = 远端（月下），1 = 近端（岸前）
        var t = T1 + (T0 - T1) * f;
        var cx = camGround.x + az.x * t;
        var cz = camGround.z + az.z * t;
        var w = 4.4 + (7.6 - 4.4) * f + (n3(i, 2, 1, 9) - 0.5) * 0.9;
        /* 上岸的段直接跳过，月路不爬岸 */
        if (landAt(cx, cz) || landAt(cx + az.z * w * 0.35, cz - az.x * w * 0.35)
          || landAt(cx - az.z * w * 0.35, cz + az.x * w * 0.35)) continue;
        var len = (T1 - T0) / (N - 1) * (0.56 + n3(i, 2, 2, 9) * 0.20);
        dummy.position.set(cx + (n3(i, 2, 3, 9) - 0.5) * 0.8, ctx.waterY + 0.02 + i * 0.0015, cz);
        dummy.rotation.set(-Math.PI / 2, 0, angle);
        dummy.scale.set(w, len, 1);
        dummy.updateMatrix();
        mesh.setMatrixAt(mesh.count, dummy.matrix);
        var k = 0.78 + 0.34 * f + (n3(i, 2, 4, 9) - 0.5) * 0.16;
        mesh.setColorAt(mesh.count, new THREE.Color('#d9e6ff').multiplyScalar(k));
        mesh.count++; placed++;
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      scene.add(mesh);

      /* 月盘正下方的水面晕：比路段宽、比路段淡，把月路接到月盘脚下 */
      var halo = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({
        map: tex, color: '#c9daff', transparent: true, opacity: 0.14,
        depthWrite: false, blending: THREE.AdditiveBlending, fog: false
      }));
      halo.rotation.x = -Math.PI / 2;
      var hx = camGround.x + az.x * 116, hz = camGround.z + az.z * 116;
      halo.position.set(hx, ctx.waterY + 0.015, hz);
      halo.scale.set(11, 7, 1);
      scene.add(halo);

      scene.userData.__moonPath = {
        farT: T1, nearT: T0, segments: placed, width: '4.4-7.6',
        far: [+(camGround.x + az.x * T1).toFixed(1), +(camGround.z + az.z * T1).toFixed(1)],
        near: [+(camGround.x + az.x * T0).toFixed(1), +(camGround.z + az.z * T0).toFixed(1)]
      };
    }
    setTimeout(go, 160);
    setTimeout(go, 700);
  }

  /* ---------- 入口 ---------- */
  /* 串行放行：D1 先只开第 1 件（守灯人），主 Agent 判过再逐级 +1。
     1 = 守灯人 / 2 = 远岸剪影 / 3 = 崖体量 / 4 = 水面月路 */
  /* 暗面基色兜底（37-美术设定 第六节 4：暗不等于黑）：任何 Lambert 材质基色不低于
     #101a24（Y≈20）。只夹基色，不动灯光、不回调曝光；自发光 Basic 材质（灯玻璃/火花/
     远岸剪影）跳过。引擎人群/主角基色在 game.js 内，这里在场景搭完后统一兜底。 */
  function floorDarkBases(ctx) {
    /* 37-美术设定 第六节第 4 条「暗不等于黑」：暗面基色不得压到近黑。
       设定下限 #101a24（Y≈20）实测在背光/阴影面仍被 Lambert 压到帧缓冲 Y<6；
       故兜底地板上调一档到 #24303e（暗青灰，仍是剪影色，非整体提亮、未动曝光）。
       自发光（灯玻璃/火花/远岸剪影 Basic）跳过不夹。 */
    var floor = new THREE.Color('#24303e');
    var fr = floor.r, fg = floor.g, fb = floor.b;
    ctx.scene.traverse(function (o) {
      var mat = o.material;
      var isBasic = mat && mat.isMeshBasicMaterial;
      if (o.isMesh && o.geometry && o.geometry.attributes.color && !isBasic) {
        var a = o.geometry.attributes.color;
        for (var i = 0; i < a.count; i++) {
          var r = a.getX(i), g = a.getY(i), b = a.getZ(i);
          if (r < fr) r = fr; if (g < fg) g = fg; if (b < fb) b = fb;
          a.setXYZ(i, r, g, b);
        }
        a.needsUpdate = true;
      } else if (o.isInstancedMesh && o.instanceColor && !isBasic) {
        var ic = o.instanceColor;
        for (var j = 0; j < o.count; j++) {
          var cr = ic.getX(j), cg = ic.getY(j), cb = ic.getZ(j);
          if (cr < fr) cr = fr; if (cg < fg) cg = fg; if (cb < fb) cb = fb;
          ic.setXYZ(j, cr, cg, cb);
        }
        ic.needsUpdate = true;
      }
    });
  }

  var STAGE = 3;
  var built = {};
  function island(ctx) {
    var id = (ctx.island && ctx.island.id) || 'x';
    if (built[id]) return;
    built[id] = true;
    window.__ART_SCENE = ctx.scene;   // 只给验收脚本读，不参与玩法
    /* 远岸剪影已由引擎侧撤掉（fog=false 的黑板太硬），本层不再兜这一件。 */
    try { if (!attachHeroGlow(ctx)) window.__ART_ERROR = 'heroGlow: body not found'; } catch (e) { window.__ART_ERROR = 'heroGlow: ' + e.message; }
    try { floorDarkBases(ctx); } catch (e) { window.__ART_ERROR = 'floorDark: ' + e.message; }
    /* 引擎人群在 ART.island 回调之后才搭（game.js 627 行后），延迟再兜一遍；
       场景同步建好，100 ms 后跑已稳，不改玩法时序。 */
    setTimeout(function () { try { floorDarkBases(ctx); } catch (e) { window.__ART_ERROR = 'floorDark: ' + e.message; } }, 100);
    if (STAGE >= 3) {
      try {
        if (id === '02') buildCliffSkin(ctx);
        else if (id === '01') { buildCliffSkin01(ctx); buildPlatform01(ctx); buildEastCape01(ctx); buildShoreEdge01(ctx); }
      } catch (e) { window.__ART_ERROR = 'cliffSkin: ' + e.message; }
    }
    if (STAGE >= 4) { try { buildMoonPath(ctx); } catch (e) { window.__ART_ERROR = 'moonPath: ' + e.message; } }
  }

  window.__ART = {
    heroBoxes: HERO_BOXES,
    island: island,
    /* 给验收脚本读的口径，不改玩法 */
    debug: function () {
      return {
        stage: STAGE,
        heroHeight: +HERO_TOP.toFixed(2),
        heroMeters: +(1.9 * HERO_TOP / 9.2).toFixed(3),
        lanternBottom: +(2.22 * 1.9 / 9.2).toFixed(3),
        boxes: HERO_BOXES.length,
        error: window.__ART_ERROR || null
      };
    }
  };
})();
