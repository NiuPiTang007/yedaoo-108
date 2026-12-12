/* Lantern Isle — a 60-second 3D voxel collect-and-dodge game, the "voxel"
 * template of dsh-game-studio. Classic script: the page provides window.THREE
 * (three.js) and window.GAME = { title, rules, slots: { slot: { tile, custom } },
 * assets: { slot: data URL } }. Characters and ground are drawn in code until a
 * slot holds the user's own art (slots[slot].custom); then that image is used:
 * camera-facing sprites for characters, a repeating texture for the ground. */
(function () {
  'use strict';

  var GAME = window.GAME || {};
  var canvas = document.getElementById('game');
  var parentWindow = window.parent && window.parent !== window ? window.parent : null;

  function post(message) {
    if (!parentWindow) return;
    message.source = 'dsh-game-studio';
    try { parentWindow.postMessage(message, '*'); } catch (e) { /* the host may be gone */ }
  }
  function reportError(text) { post({ type: 'error', message: String(text).slice(0, 300) }); }
  window.addEventListener('error', function (event) { reportError(event.message || event.error || 'error'); });
  window.addEventListener('unhandledrejection', function (event) {
    var reason = event.reason;
    reportError((reason && reason.message) || reason || 'unhandled rejection');
  });

  /* 1. RULES — every gameplay value lives here, read from GAME.rules (game.json)
   * with these defaults; a wrong type falls back to the default. Distances are
   * world units: one ground block is 1 unit. */
  var DEFAULTS = {
    duration: 60,            // seconds per round
    hearts: 3,               // hits the hero can take
    heroSpeed: 6.5,          // units per second
    enemySpeed: 2.6,         // starting chase speed
    enemySpeedGrowth: 0.05,  // added to enemy speed every second
    enemySpawnEvery: 5,      // seconds between new enemies
    maxEnemies: 6,
    maxPickups: 6,           // lanterns on the island at once
    heroSize: 1.9,           // height in units
    sparkSize: 0.16,
    enemySize: 1.7,
    pickupSize: 1.3,
    shield: { enabled: true, every: 5, seconds: 4 }, // every N lanterns, N seconds of safety
    worldSize: 34,           // island diameter in blocks
    seed: 7,                 // island shape
    palette: {
      skyTop: '#1d2550', skyBottom: '#e58a6a', fog: '#6f5a7e', grass: '#6bab5c',
      dirt: '#8b6446', sand: '#e6cf96', water: '#3f7fb3', accent: '#ffc463'
    }
  };

  function merge(fallback, value) {
    if (typeof fallback === 'number') return typeof value === 'number' && isFinite(value) ? value : fallback;
    if (typeof fallback === 'string') return typeof value === 'string' && value ? value : fallback;
    if (typeof fallback === 'boolean') return typeof value === 'boolean' ? value : fallback;
    var out = {};
    for (var key in fallback) out[key] = merge(fallback[key], value && typeof value === 'object' ? value[key] : undefined);
    return out;
  }
  var R = merge(DEFAULTS, GAME.rules || {});
  var SLOTS = GAME.slots || {};
  var ASSETS = GAME.assets || {};
  var TITLE = GAME.title || 'Lantern Isle';
  function customArt(slot) { return !!(SLOTS[slot] && SLOTS[slot].custom && ASSETS[slot]); }

  /* 2. RENDERER — fail readably when WebGL is unavailable. */
  var THREE = window.THREE;
  var renderer;
  try {
    if (!THREE) throw new Error('the three.js runtime is missing');
    renderer = new THREE.WebGLRenderer({ logarithmicDepthBuffer: true, canvas: canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  } catch (error) {
    var note = document.createElement('div');
    note.textContent = 'This game needs WebGL, which is not available here (' + (error && error.message || error) + ').';
    note.style.cssText = 'position:fixed;inset:0;display:flex;align-items:center;justify-content:center;padding:24px;'
      + 'color:#fff;font:16px system-ui,sans-serif;text-align:center;background:#1d2550';
    document.body.appendChild(note);
    reportError('WebGL unavailable: ' + (error && error.message || error));
    window.__gameState = function () { return { phase: 'error', score: 0, renderer: 'none' }; };
    return;
  }
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.setClearColor(0x000000, 0);
  // 天空是 CSS 画的，不经过 WebGL 的 ACES 色调映射；同一个色值在天上和在海上深浅不同，
  // 地平线就会露出一条假缝。这里把 stop 色先过一遍同样的 ACES 近似，再交给 CSS。
  function toneHex(hex) {
    var n = parseInt(hex.slice(1), 16);
    var c = [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255].map(function (v) {
      return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    });
    var e = 1.16;
    var a = c.map(function (v) {
      var x = v * e;
      return Math.min(1, Math.max(0, (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14)));
    });
    return '#' + a.map(function (v) {
      var s2 = v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
      return ('0' + Math.round(s2 * 255).toString(16)).slice(-2);
    }).join('');
  }
  // 天空：原来是 CSS 背景。CSS 不经过 WebGL 的 ACES 色调映射，同一个色值在天上和在海上深浅不同，
  // 地平线必然留一条假缝。改成球面渐变贴图后，天空和海水走同一条管线，接缝在数学上就不存在了。
  var skyCanvas = null, skyTex = null, skyDome = null;
  function paintSky(stops) {
    if (!skyCanvas) {
      skyCanvas = document.createElement('canvas');
      skyCanvas.width = 4; skyCanvas.height = 512;
    }
    var g = skyCanvas.getContext('2d');
    var grad = g.createLinearGradient(0, 0, 0, skyCanvas.height);
    stops.forEach(function (st) { grad.addColorStop(Math.min(1, Math.max(0, st[0])), st[1]); });
    g.fillStyle = grad; g.fillRect(0, 0, skyCanvas.width, skyCanvas.height);
    if (!skyTex) {
      skyTex = new THREE.CanvasTexture(skyCanvas);
      skyTex.colorSpace = THREE.SRGBColorSpace;
      skyTex.minFilter = THREE.LinearFilter;
      skyTex.generateMipmaps = false;
    }
    skyTex.needsUpdate = true;
    if (!skyDome) {
      skyDome = new THREE.Mesh(
        new THREE.SphereGeometry(8000, 32, 24),
        new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false, depthWrite: false, depthTest: false })
      );
      skyDome.renderOrder = -999;
      scene.add(skyDome);
    }
  }
  var skyStops = null;   // [位置0-1, 色] 列表；出帧时按它铺底，否则透明天空会被截成黑色
  function applySky(stops) {
    skyStops = stops;
    paintSky(stops);
    canvas.style.background = 'linear-gradient(to bottom,' + stops.map(function (st) {
      return toneHex(st[1]) + ' ' + (st[0] * 100).toFixed(1) + '%';
    }).join(',') + ')';
  }
  // 天际带：上段天顶色、62% 处压到地平线色、底部再深一档——水面与天空在地平线处同值，看不到接缝。
  canvas.style.background = 'linear-gradient(to bottom,' + R.palette.skyTop + ' 0%,' + R.palette.skyTop + ' 26%,'
    + R.palette.skyBottom + ' 62%,' + R.palette.fog + ' 100%)';

  var scene = new THREE.Scene();
  scene.fog = new THREE.Fog(R.palette.fog, 30, 90);
  var camera = new THREE.PerspectiveCamera(38, 1, 0.3, 20000);   // far=500 会把 9000m 海面裁掉，地平线下方露出天空渐变

  /* 3. HELPERS */
  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  var rand = mulberry32(Math.round(R.seed) * 2654435761);
  var hashSeed = Math.round(R.seed) * 374761393;
  function hash2(x, z) {
    var h = (x * 374761393 + z * 668265263 + hashSeed) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  function smooth(t) { return t * t * (3 - 2 * t); }
  function valueNoise(x, z) {
    var xi = Math.floor(x), zi = Math.floor(z), xf = smooth(x - xi), zf = smooth(z - zi);
    return lerp(lerp(hash2(xi, zi), hash2(xi + 1, zi), xf), lerp(hash2(xi, zi + 1), hash2(xi + 1, zi + 1), xf), zf);
  }
  function fbm(x, z) { return valueNoise(x, z) * 0.62 + valueNoise(x * 2.1 + 17, z * 2.1 + 5) * 0.28 + valueNoise(x * 4.3 + 3, z * 4.3 + 11) * 0.1; }
  function color(hex) { return new THREE.Color(hex); }

  /** A small radial-gradient texture drawn on a 2D canvas (glows, shadows, the moon). */
  function radialTexture(stops, size) {
    var c = document.createElement('canvas');
    c.width = c.height = size || 128;
    var g = c.getContext('2d');
    var grad = g.createRadialGradient(c.width / 2, c.height / 2, 0, c.width / 2, c.height / 2, c.width / 2);
    for (var i = 0; i < stops.length; i++) grad.addColorStop(stops[i][0], stops[i][1]);
    g.fillStyle = grad;
    g.fillRect(0, 0, c.width, c.height);
    var texture = new THREE.CanvasTexture(c);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  }
  var GLOW = radialTexture([[0, 'rgba(255,230,160,1)'], [0.25, 'rgba(255,196,99,0.55)'], [1, 'rgba(255,170,60,0)']]);
  /* 灯落地光斑专用（D-140）。
   * 原来光斑复用 GLOW：0→1、0.25→0.55、1→0 的线性衰减，到 0.7 半径还剩 0.22，
   * 一圈圆的边照样看得见，读作"贴了一张发光贴图"，不读作"光照在石板上"。
   * 这张在 0.88 处就归零，外侧 12% 纯透明做保险，圆边彻底消失；
   * 中段掉得比 GLOW 慢且更线性（0.34 处 0.30、0.55 处 0.12），是因为 08/09 的灯
   * 只隔 1.4 m，九个池子必然重叠 —— 长尾做得越陡，重叠区越会攒出"三个亮环"，
   * 尾段缓下来才叠得成一片连续的光。 */
  var PACOOL = radialTexture([
    [0.00, 'rgba(255,224,170,0.94)'],
    [0.16, 'rgba(255,206,132,0.62)'],
    [0.34, 'rgba(255,196,112,0.30)'],
    [0.55, 'rgba(255,186,92,0.12)'],
    [0.78, 'rgba(255,176,80,0.03)'],
    [0.88, 'rgba(255,172,78,0)'],
    [1.00, 'rgba(255,172,78,0)']
  ], 256);
  var BLOB = radialTexture([[0, 'rgba(0,0,0,0.5)'], [0.6, 'rgba(0,0,0,0.25)'], [1, 'rgba(0,0,0,0)']], 64);

  /**
   * Merge boxes into one mesh with vertex colours, so a whole character is one
   * draw call. Each box is [x, y, z, w, h, d, colour, glow]; glowing boxes go
   * into a second, unlit mesh.
   */
  function voxelModel(boxes) {
    var parts = [[], []];
    for (var i = 0; i < boxes.length; i++) parts[boxes[i][7] ? 1 : 0].push(boxes[i]);
    var group = new THREE.Group();
    for (var p = 0; p < 2; p++) {
      if (!parts[p].length) continue;
      var positions = [], normals = [], colors = [], indices = [];
      for (var b = 0; b < parts[p].length; b++) {
        var box = parts[p][b];
        var geo = new THREE.BoxGeometry(box[3], box[4], box[5]);
        geo.translate(box[0], box[1], box[2]);
        var pos = geo.attributes.position, nor = geo.attributes.normal, base = positions.length / 3;
        var tint = color(box[6]);
        for (var v = 0; v < pos.count; v++) {
          positions.push(pos.getX(v), pos.getY(v), pos.getZ(v));
          normals.push(nor.getX(v), nor.getY(v), nor.getZ(v));
          colors.push(tint.r, tint.g, tint.b);
        }
        var index = geo.index.array;
        for (var k = 0; k < index.length; k++) indices.push(base + index[k]);
        geo.dispose();
      }
      var merged = new THREE.BufferGeometry();
      merged.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      merged.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
      merged.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      merged.setIndex(indices);
      merged.computeBoundingSphere();
      var material = p === 0 ? new THREE.MeshLambertMaterial({ vertexColors: true }) : new THREE.MeshBasicMaterial({ vertexColors: true });
      var mesh = new THREE.Mesh(merged, material);
      mesh.castShadow = p === 0;
      group.add(mesh);
    }
    return group;
  }


  /* 8.5 主角骨架（D-90）：守灯人原本是一整块合并网格，走路只有整体起伏，
   * 腿和空着的那条手臂一动不动，1080p 里读成"平移的模型"。
   * 按盒子坐标切成四组（两条腿、自由的那条手臂、身体），各组绕自己的关节点转。
   * 提灯那条手臂不参与摆动——灯是这关唯一的光源，晃起来会闪。 */
  function mergePart(list, ox, oy, oz) {
    var group = new THREE.Group();
    if (!list.length) return group;
    var passes = [[], []];
    for (var i = 0; i < list.length; i++) passes[list[i][7] ? 1 : 0].push(list[i]);
    for (var p = 0; p < 2; p++) {
      if (!passes[p].length) continue;
      var positions = [], normals = [], colors = [], indices = [];
      for (var b = 0; b < passes[p].length; b++) {
        var box = passes[p][b];
        var geo = new THREE.BoxGeometry(box[3], box[4], box[5]);
        geo.translate(box[0] - ox, box[1] - oy, box[2] - oz);
        var pos = geo.attributes.position, nor = geo.attributes.normal, base = positions.length / 3;
        var tint = color(box[6]);
        for (var v = 0; v < pos.count; v++) {
          positions.push(pos.getX(v), pos.getY(v), pos.getZ(v));
          normals.push(nor.getX(v), nor.getY(v), nor.getZ(v));
          colors.push(tint.r, tint.g, tint.b);
        }
        var index = geo.index.array;
        for (var k = 0; k < index.length; k++) indices.push(base + index[k]);
        geo.dispose();
      }
      var merged = new THREE.BufferGeometry();
      merged.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      merged.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
      merged.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      merged.setIndex(indices);
      merged.computeBoundingSphere();
      var material = p === 0
        ? new THREE.MeshLambertMaterial({ vertexColors: true, emissive: new THREE.Color('#161d27'), emissiveIntensity: 0.9 })
        : new THREE.MeshBasicMaterial({ vertexColors: true });
      var mesh = new THREE.Mesh(merged, material);
      mesh.castShadow = p === 0;
      group.add(mesh);
    }
    return group;
  }

  function voxelRig(boxes) {
    var root = new THREE.Group();
    var sets = { body: [], legL: [], legR: [], armL: [], armR: [], pole: [] };
    for (var i = 0; i < boxes.length; i++) {
      var b = boxes[i], top = b[1] + b[4] / 2;
      if (top <= 1.52) sets[b[0] < 0 ? 'legL' : 'legR'].push(b);
      /* D-147 真手臂：肩头那两块（y≈8.2–9.2、x=±1.25）单独立成左右臂，枢轴放在锁骨一线。
       * 之前只有"提灯杆"（x<-1.15 且 y 3.3–5.5）算手臂，摇绳时摇的是一根杆子，所以 07/08 的
       * 起吊看着像整体后仰 —— 人要用力，先得有两条能抬起来的手臂。 */
      else if (Math.abs(b[0]) >= 1.15 && Math.abs(b[0]) <= 1.9 && b[1] >= 7.6) sets[b[0] < 0 ? 'armL' : 'armR'].push(b);
      else if (b[0] <= -2.2) sets.pole.push(b);
      else sets.body.push(b);
    }
    var HIP = 1.46, SHOULDER = 5.16, SH_X = 1.25, SH_Y = 9.05, SH_Z = 2.0;
    var body = mergePart(sets.body, 0, 0, 0);
    var legL = mergePart(sets.legL, 0, HIP, 0); legL.position.y = HIP;
    var legR = mergePart(sets.legR, 0, HIP, 0); legR.position.y = HIP;
    var armL = mergePart(sets.armL, -SH_X, SH_Y, SH_Z);
    armL.position.set(-SH_X, SH_Y, SH_Z);
    var armR = mergePart(sets.armR, SH_X, SH_Y, SH_Z);
    armR.position.set(SH_X, SH_Y, SH_Z);
    var pole = mergePart(sets.pole, -1.55, SHOULDER, 0.06);
    pole.position.set(-1.55, SHOULDER, 0.06);
    root.add(body); root.add(legL); root.add(legR); root.add(armL); root.add(armR); root.add(pole);
    root.userData.rig = {
      body: body, legL: legL, legR: legR, armL: armL, armR: armR, pole: pole,
      hip: HIP, sh: [SH_X, SH_Y, SH_Z], hop: 0
    };
    return root;
  }

  /* 4. ISLAND — a heightmap of stacked blocks inside a noisy circle. */
  var N = clamp(Math.round(R.worldSize), 16, 64);
  var HALF = N / 2;
  /* ===== D-64 岛分支（引擎唯一一处读取 window.ISLAND）：有岛布局用 zones 填 height，否则回退模板圆岛 ===== */
  var ISLAND = window.ISLAND || null;
  /* D-105 总壳：?hub=1 表示从关卡入口进；赢了按任意键直接进下一关，进度写 localStorage。
     关号由 build.mjs 注入的 window.ISLAND_NO 给，引擎不解析岛标题。 */
  var HUB = /[?&]hub=1/.test(location.search);
  var LEVEL_NO = parseInt(window.ISLAND_NO, 10) || 0;
  /* 关卡总数由 build.mjs 按 src/islands/index.json 注入（D-04：新增一关只加一个配置文件，
     引擎不写死关数）。没注入时退回 5（模板圆岛模式）。 */
  var LEVEL_MAX = (window.ISLAND_COUNT || 5);
  var PROG_KEY = 'yedaoo:cleared-v1';
  var PAR = (ISLAND && ISLAND.layout && ISLAND.layout.par) || 0;
  var WIND = (ISLAND && ISLAND.wind) || null;
  // 岛分支的水线由数据定（米制 y=0），模板圆岛仍是 0.55。
  var WATER_Y = ISLAND && ISLAND.layout && typeof ISLAND.layout.waterY === 'number' ? ISLAND.layout.waterY : 0.55;
  /* 潮汐（D-99）：04 岛的知识点是"什么浮、什么沉"和"什么时候去哪盏灯"。
   * 水位按时间从 WATER_Y 涨到 WATER_Y+rise；淹到脚踝就变慢，淹过 deep 就走不进去。
   * 不开 tide 的岛 WATER_V 恒等于 WATER_Y，行为与之前完全一致。 */
  var TIDE = (ISLAND && ISLAND.tide) || null;
  var WATER_V = WATER_Y;
  /* 绳路（D-140，07 岛）：简单机械只有一条能被"手感"承载的真理 ——
   * 省一半的力，就要多收一倍绳。levels 是三种绳路的力倍率倒数，
   * 箱子重量 w 除以 level 就是这一吊要出的力，超过 pullMax 就拉不动。
   * 收绳秒数 = lift / (haulSpeed / level)：绕得越多，吊得越慢，这是省力的代价。 */
  var RIG = (ISLAND && ISLAND.rig) || null;
  /* 反射岛（09）：XZ 平面 2D 向量反射。光柱是加法混合发光带，纯视觉；
   * 判定不引 three.js Raycaster。mirrorAng 为两面镜当前转角（度）。 */
  var REF = (ISLAND && ISLAND.reflect) || null;
  var mirrorAng = [0, 0];
  var mirrorActive = [true, true];
  var REF_MESH = null;                  // { mirrors:[{panel,group}], bands:[], endGlow, joints:[] }
  var REF_LIT = {};                     // 已亮灯（粘住不灭）
  var REF_TRACE = null;                 // 最近一次光路结果
  var REF_DEG = Math.PI / 180;

  /* ── 09 反射子系统（XZ 平面 2D 向量反射，不引 Raycaster） ── */
  function reflectTrace() {
    var mir = REF.mirrors;
    var p = { x: REF.source.x, z: REF.source.z };
    var alpha = REF.source.initAngle;
    var pts = [{ x: p.x, z: p.z }];
    var bounces = 0;
    for (var i = 0; i < mir.length; i++) {
      if (!mirrorActive[i]) continue;
      var m = mir[i];
      var phi = m.restPhi + mirrorAng[i] * REF_DEG;
      var v = { x: Math.cos(alpha), z: Math.sin(alpha) };
      var u = { x: Math.cos(phi), z: Math.sin(phi) };
      var w = { x: m.x - p.x, z: m.z - p.z };
      var cr = v.x * u.z - v.z * u.x;
      if (Math.abs(cr) < 1e-6) continue;
      var t = (w.x * u.z - w.z * u.x) / cr;
      var s = (w.x * v.z - w.z * v.x) / cr;
      if (t < 0 || Math.abs(s) > REF.mirrorLen / 2) continue;
      var hit = { x: p.x + v.x * t, z: p.z + v.z * t };
      pts.push(hit);
      alpha = 2 * phi - alpha;
      p = hit; bounces++;
    }
    var vf = { x: Math.cos(alpha), z: Math.sin(alpha) };
    var end = { x: p.x + vf.x * REF.maxLen, z: p.z + vf.z * REF.maxLen };
    var hits = [];
    for (var k = 0; k < ISLAND_LAMPS.length; k++) {
      var lp = ISLAND_LAMPS[k];
      var tt = 0, near = false;
      while (tt < REF.maxLen) {
        var qx = p.x + vf.x * tt, qz = p.z + vf.z * tt;
        if (Math.hypot(qx - lp.x, qz - lp.z) <= REF.tol) { near = true; break; }
        tt += 0.25;
      }
      if (near && (!lp.side || bounces >= 2)) hits.push(lp.id);
    }
    return { pts: pts, end: end, hits: hits, bounces: bounces, alpha: alpha };
  }

  function reflectBuild() {
    var grp = new THREE.Group();
    var mirrors = [], bands = [], joints = [];
    var bronze = new THREE.MeshBasicMaterial({ color: '#b98f4e' });
    var faceMat = new THREE.MeshBasicMaterial({ color: '#eee2c2' });
    var stone = new THREE.MeshLambertMaterial({ color: '#4a4234' });
    REF.mirrors.forEach(function (m) {
      var g = new THREE.Group();
      var ped = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.50, 0.34), stone);
      ped.position.y = 0.25; g.add(ped);
      var panelG = new THREE.Group();
      var panel = new THREE.Mesh(new THREE.BoxGeometry(REF.mirrorLen, 1.05, 0.05), bronze);
      panel.position.y = 0.78; panelG.add(panel);
      var face = new THREE.Mesh(new THREE.BoxGeometry(REF.mirrorLen - 0.10, 0.95, 0.02), faceMat);
      face.position.set(0, 0.78, 0.035); panelG.add(face);
      var cap = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.10, 0.10), stone);
      cap.position.y = 0.78; panelG.add(cap);
      g.add(panelG);
      g.position.set(m.x, REF.source.y - 0.80, m.z);
      grp.add(g);
      mirrors.push({ group: g, panel: panelG });
    });
    /* 光束色（D-147）：原来 #ffd98a + opacity 0.9 再走 Additive，在线性空间里直接顶到 1 以上，
     * 过 bloom 之后就是一根纯白细线 —— 看着像激光，不像月光被铜镜送过来的那一段。
     * 压到 #ffb85a / 0.62：亮度留在 1 以内，暖色才保得住，光晕从白变琥珀。 */
    var bandMat = new THREE.MeshBasicMaterial({
      color: '#ffb85a', transparent: true, opacity: 0.62,
      depthWrite: false, blending: THREE.AdditiveBlending, fog: false
    });
    for (var b = 0; b < 3; b++) {
      var bm = new THREE.Mesh(new THREE.BoxGeometry(1, 0.14, 0.14), bandMat);
      bm.visible = false; grp.add(bm); bands.push(bm);
    }
    var jointMat = new THREE.MeshBasicMaterial({
      color: '#ffdca6', transparent: true, opacity: 0.56,
      depthWrite: false, blending: THREE.AdditiveBlending, fog: false
    });
    for (var j = 0; j < 2; j++) {
      var jm = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.20, 0.20), jointMat);
      jm.visible = false; grp.add(jm); joints.push(jm);
    }
    var endGlow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: GLOW, color: '#ffcf85', transparent: true, opacity: 0.55,
      depthWrite: false, blending: THREE.AdditiveBlending, fog: false
    }));
    grp.add(endGlow);
    scene.add(grp);
    REF_MESH = { mirrors: mirrors, bands: bands, joints: joints, endGlow: endGlow };
  }

  function placeBand(mesh, a, b) {
    var dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz);
    mesh.position.set((a.x + b.x) / 2, REF.source.y, (a.z + b.z) / 2);
    mesh.scale.set(Math.max(0.05, len), 0.14, 0.14);
    mesh.rotation.y = Math.atan2(-dz, dx);
    mesh.visible = len > 0.05;
  }

  /* D-140 灯的视觉状态统一入口。
   * 原来"点亮"这件事在 reflectApply / 收绳卸货 / 走过去点 三处各写一遍同样的七行，
   * 想加一条光效就得改三处，必漏。这里合一，后面所有灯的表现都从这里长。
   * 新增：点亮的灯越多，每盏灯的地面光池越亮 —— 0/9 时只有灯自己亮，
   * 9/9 时整块甲板在呼吸。这是"这一局在变好"的画面证据，不靠 HUD 数字讲。 */
  function lampVisual(lp, lit) {
    lp.lit = lit;
    /* 灯芯不能在灭灯时消失（D-142）：glass 里是灯芯 + 灯座，一隐藏就只剩四根柱子，
     * 九盏排三排读作"九张凳子"—— 08 的近景和中景全被这个错觉占了（B-08 实测）。
     * 夜里没点着的灯仍然是一只灯：留一档暗玻璃，形状在、亮度低。
     * 每盏灯的 glass 材质是各自 new 出来的，改 color 不会串到隔壁。
     * D-155 把灭灯档从 0.66 压到 0.26：0.66 时灭灯和亮灯在截图上几乎同亮，
     * 九盏灯又是这一关唯一的进度反馈 —— 分不清"亮没亮"等于反馈失效。
     * 0.26 是"熄了的灯笼"：框和灯芯还看得见轮廓，但离三米就能看出它没点。 */
    if (lp.glass) {
      lp.glass.visible = true;
      if (lp.glass.material && lp.glass.material.color) {
        if (lit) lp.glass.material.color.setScalar(1);
        else lp.glass.material.color.setRGB(0.10, 0.095, 0.09);
      }
    }
    if (lp.glow) lp.glow.visible = lit;
    if (lp.pool) {
      lp.pool.visible = lit;
      var v2 = ISLAND && (ISLAND.poolV2 || ISLAND.id === '08' || ISLAND.id === '09');
      if (v2 && lit && lp.pool.material) {
        var n = 0;
        for (var q = 0; q < ISLAND_LAMPS.length; q++) if (ISLAND_LAMPS[q] && ISLAND_LAMPS[q].lit) n++;
        lp.pool.material.opacity = 0.22 + 0.10 * Math.min(1, n / Math.max(1, ISLAND_LAMPS.length));
      }
    }
    if (lp.streak) lp.streak.visible = lit;
    if (lp.light) lp.light.intensity = lit ? (ISLAND.lampLightPower || 5.5) : 0;
  }

  function reflectApply(tr) {
    tr.hits.forEach(function (id) { REF_LIT[id] = true; });
    var litN = 0;
    ISLAND_LAMPS.forEach(function (lp) {
      var lit = !!REF_LIT[lp.id];
      lampVisual(lp, lit);
      if (lit) litN++;
    });
    score = litN;
  }

  /* ── 10 热膨胀子系统（D-151）：杆受热变长，顶开石闸，闸开则亮一盏 ──
   * 知识链：ΔL = α · L · ΔT。煤量给 ΔT，材质给 α，杆长给 L —— 三个量都在玩家手里，
   * 而窗口 [2.40, 3.45] mm 把它们收成一个"唯一配比"（铁3 / 铜2 / 铝1，正好 18 盆）。
   * 视觉放大 60×：真实 2.6–3.3 mm 在 1 m 体素上等于不动，玩家只能靠 HUD 读数相信它；
   * 所以杆身做"缸 + 活塞"，闸抬 0.46 m，用可见的位移承载不可见的数字。 */
  var HEAT = (ISLAND && ISLAND.heat) || null;
  var heatRodM = [], heatGateM = [], heatCoal = 0, heatHot = null;
  /* 取煤（D-152）：煤不是 HUD 上那个全局预算，而是三口斗里的实物。
   * E 在斗边 = 装一篮（最多 3 盆），E 在杆边 = 倒一盆进杆；R 把该杆的煤退回手上，
   * 手上放不下的退回最近的斗 —— "南侧煤场来回跑三趟"这才成了一条真路线。 */
  var HEAT_CARRY_MAX = 3, HEAT_PICK_R = 2.5, HEAT_DUMP_R = 1.2;   /* 杆间 0.98 m：倒煤半径要小于间距，站到哪根就倒哪根 */
  var heatBasket = 0, heatHoppers = [], heatHopM = [], heatMsg = '', heatMsgT = 0;
  function heatDl(h) {
    var dT = (HEAT.coalPer || 40) * h.coal;
    return h.cfg.alpha * h.cfg.L * dT * 1000;          /* mm */
  }
  function heatRecalc() {
    var s = 0;
    heatRodM.forEach(function (h) { s += h.coal; });
    heatCoal = s;
  }
  function heatBuild() {
    if (!HEAT) return;
    var box = new THREE.BoxGeometry(1, 1, 1);
    HEAT.rods.forEach(function (r) {
      var m = new THREE.Mesh(box, new THREE.MeshLambertMaterial({ color: r.color || '#5a5c60' }));
      var cap = new THREE.Mesh(box, new THREE.MeshLambertMaterial({ color: '#7a7460' }));
      scene.add(m); scene.add(cap);
      heatRodM.push({ cfg: r, mesh: m, cap: cap, coal: 0, dl: 0, ok: false, bend: 0 });
    });
    HEAT.bands.forEach(function (b) {
      var gm = new THREE.Mesh(box, new THREE.MeshLambertMaterial({ color: '#6a6455' }));
      var tp = new THREE.Mesh(box, new THREE.MeshLambertMaterial({ color: '#8a8069' }));
      /* 龙门架：两根立柱 + 顶梁。没有立柱时三块闸从任何俯角都读成"一叠横向石板"，
       * 玩家看不出闸在往上滑 —— 立柱是"竖直参照物"，这是 10 关最大的可读性缺口。 */
      var pm = new THREE.MeshLambertMaterial({ color: '#4a4234' });
      var p1 = new THREE.Mesh(box, pm), p2 = new THREE.Mesh(box, pm), bm = new THREE.Mesh(box, pm);
      scene.add(gm); scene.add(tp); scene.add(p1); scene.add(p2); scene.add(bm);
      heatGateM.push({ cfg: b, mesh: gm, top: tp, postA: p1, postB: p2, beam: bm, lift: 0, open: false });
    });
    /* 煤斗：remain 才是真的，叠在斗里那块煤按余量缩，取走一把看得见 */
    heatHoppers = (HEAT.hoppers || []).map(function (hp, i) {
      var cm = null;
      if (hp.y != null) {
        cm = new THREE.Mesh(box, new THREE.MeshLambertMaterial({ color: '#141618' }));
        scene.add(cm); heatHopM.push(cm);
      } else { heatHopM.push(null); }
      return { id: i, x: hp.x, z: hp.z, y: hp.y == null ? null : hp.y,
        coal: hp.coal || 0, max: hp.coal || 0, mesh: cm };
    });
  }
  function heatApply() {
    /* 建 mesh 那一帧 ISLAND_LAMPS 还没装配（它在 697 才声明），这一句必须挡住，
     * 否则 heatStep 在初始化阶段就把整个 IIFE 打断，连 __tick 都挂不上。 */
    if (!ISLAND_LAMPS || !ISLAND_LAMPS.length) return;
    /* 灯原来是按"高桩"定位的，缩到 0.55 再落到石面上，才读作"石头上的小灯龛"，
     * 不是一串悬在半空的灯笼。灯在这关只作标记，进度由金环承担。 */
    if (!JUMP._scaled && ISLAND_LAMPS[0] && ISLAND_LAMPS[0].node) {
      JUMP._scaled = true;
      ISLAND_LAMPS.forEach(function (lp) {
        if (!lp.node) return;
        lp.node.scale.setScalar(0.55);
        lp.node.position.y = JUMP.topY + 0.04;
      });
    }
    var litN = 0;
    ISLAND_LAMPS.forEach(function (lp) {
      var g = null;
      var band = lp.band != null ? lp.band : Math.floor(lp.id / 3);
      heatGateM.forEach(function (x) { if (x.cfg.id === band) g = x; });
      var lit = !!(g && g.open);
      lampVisual(lp, lit);
      if (lit) litN++;
    });
    score = litN;
  }
  function heatStep(dt) {
    var win = HEAT.win, vp = HEAT.visualPer == null ? 0.06 : HEAT.visualPer;
    heatRodM.forEach(function (h) {
      var r = h.cfg;
      h.dl = heatDl(h);
      var over = Math.max(0, h.dl - (win[1] + (HEAT.bendOver || 0.60)));
      h.bend = Math.min(1, over / 2.2);                 /* 过火越多，杆越弯 */
      h.ok = h.dl >= win[0] && h.dl <= win[1];
      /* 视觉伸长封顶 0.55 m：60× 放大会让"一盆给多"直接把活塞抽成三米高的斜梯，
       * 那不是"顶弯"，那是穿模。超窗的惩罚交给顶帽变红 + 歪头，不交给长度。 */
      /* 视觉伸长：每盆给 0.13 m 的台阶（玩家数得出"我加了几盆"），再加真实膨胀的一点余量。
       * 光用 dl*vp 时第一盆只有 6 cm，屏幕上等于没动 —— 玩家会以为自己按错了。 */
      var vis = Math.min(0.62, h.coal * 0.13 + h.dl * vp * 0.35);
      var len = Math.max(0.03, (r.L - 1.10) + vis);
      h.mesh.scale.set(r.r * 2 * 1.06, len, r.r * 2 * 1.06);
      h.mesh.position.set(r.x, r.y + 1.10 + len * 0.5, r.z);
      /* 过火：活塞往斜里歪，闸就顶不上去 —— 这是本集唯一"加多了"的可见后果 */
      h.mesh.rotation.z = -h.bend * 0.42;
      h.mesh.position.x = r.x + h.bend * len * 0.30;
      h.cap.scale.set(r.r * 2 * 1.26, 0.16, r.r * 2 * 1.26);
      h.cap.position.set(h.mesh.position.x, r.y + 1.10 + len, r.z);
      h.cap.rotation.z = -h.bend * 0.42;
      h.topY = h.cap.position.y + 0.08;            /* 闸就压在这颗顶帽上（见闸那段） */
      /* 杆顶受热发光：冷=灰铁，够长=橙，过火=红。21° 俯角里杆身被闸挡住看不见，
       * "这根到底够不够"就只能靠这颗顶帽的颜色读 —— 不然玩家只能盯 HUD 数字。 */
      var kk = Math.min(1.4, h.dl / ((win && win[1]) || 3.45));
      if (h.bend > 0.001) {
        h.cap.material.color.setHex(0xd8341e); h.cap.material.emissive.setHex(0x7e1608);
      } else if (h.ok) {
        h.cap.material.color.setHex(0xffb35a); h.cap.material.emissive.setHex(0x6e3c00);
      } else {
        h.cap.material.color.setHex(0x6f6a58).lerp(new THREE.Color(0xc08a4a), Math.min(1, kk));
        h.cap.material.emissive.setHex(0x000000);
        h.cap.material.emissive.setRGB(0.34 * Math.min(1, kk), 0.16 * Math.min(1, kk), 0.02);
      }
    });
    heatGateM.forEach(function (g) {
      var all = true;
      heatRodM.forEach(function (h) { if (h.cfg.band === g.cfg.id && !h.ok) all = false; });
      /* 落闸声（D-152）：三根全进窗的那一下要有"石门落进槽"的低频闷响 + 一记亮灯铃，
       * 不然玩家是靠 HUD 数字知道成了，耳朵上什么都没发生。只在 false→true 沿触发。
       * D-157：再叠一层 __SFX('gate')（石面摩擦上行 + 石撞），blip 留作音频层没加载时的兜底。 */
      if (all && !g.open) { sfx('gate'); blip(96, 0.55, 'sine', 0.09, 52); blip(880, 0.12, 'triangle', 0.05, 1320); }
      else if (!all && g.open) { blip(150, 0.16, 'sine', 0.05, 110); }
      g.open = all;
      var goal = all ? (HEAT.gateLift || 0.46) : 0;
      /* 闸是压在活塞顶上的重物：高度 = 这一束最矮那根活塞的顶（三根不齐就顶不上），
       * 全进窗才额外抬 0.46 m 落锁。以前闸的高度写死在 cfg.y、只有"开/不开"两态，
       * 加第一盆煤屏幕上一动不动 —— 现在每一盆都会把闸顶高一点，玩家数得出来。 */
      var spanMin = null;
      heatRodM.forEach(function (h) {
        if (h.cfg.band === g.cfg.id && h.topY != null) spanMin = spanMin == null ? h.topY : Math.min(spanMin, h.topY);
      });
      var restY = spanMin == null ? g.cfg.y : spanMin + (g.cfg.t || 0.26) * 0.5;
      g.lift += (goal - g.lift) * Math.min(1, dt * 5);
      g.mesh.position.set(g.cfg.x || 0, restY + g.lift, g.cfg.z);
      g.mesh.scale.set(g.cfg.w, g.cfg.t, g.cfg.d);
      g.top.position.set(g.cfg.x || 0, restY + g.lift + g.cfg.t * 0.5 + 0.06, g.cfg.z);
      g.top.scale.set(g.cfg.w * 0.92, 0.09, g.cfg.d * 0.86);
      g.mesh.material.color.setHex(all ? 0x8b7f60 : 0x5f5a4c);
      g.mesh.material.emissive.setHex(all ? 0x2a1d08 : 0x000000);
      /* 立柱：闸在两根柱子之间上下滑，行程就是那 0.46 m 的抬升 */
      var bt = g.cfg.t || 0.26, gl = HEAT.gateLift || 0.46;
      var botY = g.cfg.y - bt * 0.5 - 0.05, ph = bt + gl + 0.55;
      var px = (g.cfg.w || 1.55) * 0.5 + 0.17;
      g.postA.scale.set(0.22, ph, 0.22); g.postA.position.set((g.cfg.x || 0) - px, botY + ph * 0.5, g.cfg.z);
      g.postB.scale.set(0.22, ph, 0.22); g.postB.position.set((g.cfg.x || 0) + px, botY + ph * 0.5, g.cfg.z);
      g.beam.scale.set(px * 2 + 0.22, 0.20, 0.28); g.beam.position.set(g.cfg.x || 0, botY + ph - 0.10, g.cfg.z);
    });
    /* 斗里的煤面跟着余量降：斗空了这个洞看得见。
     * D-156：斗改成开口之后，煤面才真的露出来 —— 尺寸按内腔（0.87）收，顶面停在口沿下 0.19 m，
     * 所以"满斗"和"快空了"在画面上是两个高度，不靠 HUD 数字。 */
    heatHoppers.forEach(function (hp, i) {
      var m = heatHopM[i];
      if (!m) return;
      var k = hp.max ? Math.max(0, hp.coal / hp.max) : 0;
      var hgt = 0.10 + 0.70 * k;
      m.scale.set(0.84, hgt, 0.84);
      m.position.set(hp.x, hp.y - 0.86 + hgt * 0.5, hp.z);
      m.visible = k > 0.001;
    });
    heatRecalc();
    heatApply();
    if (heatMsgT > 0) heatMsgT -= dt;
  }
  /* 键位：E = 斗边装篮 / 杆边倒一盆；R = 把最近的杆清空（煤退回手上，放不下的回斗）。
   * 加过头就弯，所以 R 是"后悔键"—— 不留后悔键，一次手滑整关就废了。 */
  /* 「站到哪根就倒哪根」在同束三根间距只有 0.98 m、而倒煤半径 1.2 m 时是**有歧义**的：
   * 人站在某根正南 0.92 m，身后那根离他只有 0.06 m，纯按距离会把煤倒到身后去。
   * 这条是 D-155 自动验收器跑出来的真问题（第一版机器人把 9 盆铁煤全倒进了中间那根），
   * 真人同样会踩：明明站在这根前面，读数跳到旁边。
   * 判据分两段：先取"人正对着的"（人朝向与 人→杆 夹角 70° 内）里最近的一根；
   * 一根都不正对（侧身站着、还没转身）才退回纯最近。真人在杆前一定面朝杆，符合直觉。 */
  function heatNearestRod(rad) {
    var r = rad || HEAT_DUMP_R;
    var fx = Math.sin(hero.facing || 0), fz = Math.cos(hero.facing || 0);
    var best = null, bd = r, any = null, bdAny = r;
    heatRodM.forEach(function (h) {
      var dx = h.cfg.x - hero.x, dz = h.cfg.z - hero.z;
      var d = Math.hypot(dx, dz);
      if (d >= r) return;
      if (d < bdAny) { bdAny = d; any = h; }
      var dot = d > 1e-3 ? (dx * fx + dz * fz) / d : 1;
      if (dot < 0.34) return;            /* cos70° ≈ 0.34 */
      if (d < bd) { bd = d; best = h; }
    });
    return best || any;
  }
  function heatNearestHopper(rad) {
    var best = null, bd = rad || HEAT_PICK_R;
    heatHoppers.forEach(function (hp) {
      var d = Math.hypot(hp.x - hero.x, hp.z - hero.z);
      if (d < bd) { bd = d; best = hp; }
    });
    return best;
  }
  function heatToast(t) { heatMsg = t; heatMsgT = 2.4; }
  function heatAdd(dir) {
    if (!HEAT) return;
    if (dir > 0) {
      var hp = heatNearestHopper(HEAT_PICK_R);
      var h0 = heatNearestRod(HEAT_DUMP_R);
      var hpD = hp ? Math.hypot(hp.x - hero.x, hp.z - hero.z) : 1e9;
      var hD = h0 ? Math.hypot(h0.cfg.x - hero.x, h0.cfg.z - hero.z) : 1e9;
      var canPick = !!hp && heatBasket < HEAT_CARRY_MAX;
      /* 两个作用半径会重叠：铝南根（z 0.98）离右斗只有 2.43 m，落在装煤半径 2.5 里，
       * 原来的"先看斗、后看杆"会让人站在杆前按 E 却被告知"斗空了"（D-155 验收实测，铝南根死活倒不上）。
       * 改成谁近听谁的：站杆前听得见杆，站斗边听得见斗。 */
      if (canPick && (!h0 || hpD <= hD)) {
        if (!hp.coal) { heatToast('这只斗空了，换一只'); blip(170, 0.08, 'square', 0.04, 140); post({ type: 'state', phase: phase, score: score }); return; }
        var take = Math.min(HEAT_CARRY_MAX - heatBasket, hp.coal);
        hp.coal -= take; heatBasket += take;
        blip(240, 0.10, 'sine', 0.05, 380);
        heatToast('装了 ' + take + ' 盆（手 ' + heatBasket + '/' + HEAT_CARRY_MAX + '）');
        post({ type: 'state', phase: phase, score: score });
        return;
      }
      var h = h0;
      if (!h) {
        /* 走到这里说明杆边之外；如果只是斗满了，给一句能听懂的话 */
        heatToast(hp ? '手上满了，先去把煤倒进杆里' : '走到杆边或煤斗边再按 E');
        post({ type: 'state', phase: phase, score: score });
        return;
      }
      if (!heatBasket) { heatToast('手上没煤，去南边煤斗装'); blip(170, 0.08, 'square', 0.04, 140); post({ type: 'state', phase: phase, score: score }); return; }
      if (h.coal >= 5) { heatToast('这根杆满了（单根上限 5 盆）'); post({ type: 'state', phase: phase, score: score }); return; }
      h.coal += 1; heatBasket -= 1; heatHot = h;
      /* D-157：煤落进杆要有自己的音色。原来只有一声 300→420 Hz 的方波，和点灯的
       * 1174 Hz 铃、闸开的低频混在一起，三件事听着都像"哔一下"。 */
      sfx('coal');
      blip(300 + h.coal * 90, 0.09, 'square', 0.05, 420 + h.coal * 90);
      heatToast('这根 ' + h.coal + ' 盆 · 胀 ' + heatDl(h).toFixed(2) + ' mm');
    } else {
      var h2 = heatNearestRod(HEAT_DUMP_R);
      if (!h2) { heatToast('走到杆边再按 R'); return; }
      if (!h2.coal) { heatToast('这根杆没有煤'); return; }
      var back = h2.coal; h2.coal = 0;
      var room = HEAT_CARRY_MAX - heatBasket;
      var toB = Math.min(room, back);
      heatBasket += toB; back -= toB;
      if (back > 0) {
        var hp2 = heatNearestHopper(99);
        if (hp2) hp2.coal = Math.min(hp2.max, hp2.coal + back);
      }
      heatHot = h2;
      blip(520, 0.10, 'sine', 0.05, 280);
      heatToast('退回 ' + (h2.coal === 0 ? '全部' : '') + '煤');
    }
    heatRecalc();
    post({ type: 'state', phase: phase, score: score });
  }
  /* ── 11 投石机子系统（D-158）：配重 × 挂点 → 射程 ──
   * 九台机器各压一块石头（m 分轻/中/重三档），臂上三个挂点（r = 1.0 / 1.6 / 2.2）。
   * 射程 d = base + m·r，靶距就是按正解那一档摆的 —— 玩家只做一件事：
   * 走到机器前，选对挂点，发射。选错档落点至少偏 0.6 m，肉眼一眼看得出近了还是远了。
   * 与 10 关的分工：10 关是"搬 + 配比"，这一关是"调参 + 试错"，手感不重叠。 */
  var TREB = (ISLAND && ISLAND.treb) || null;
  /* 2.1 时机器正前方一步（2.3 m）就已经"看见了按不动"：屏幕写着对上了，F 没反应。
   * 2.8 仍不够：出场点离最近那台 3.0 m，读数和带子已经全对上，提示却让"走近这一台"。
   * 3.2 = 两台机器间距（2.2）之外、单台半身位之内，永远只圈住最近的一台。 */
  var TREB_USE_R = 3.2;
  var TREB_DECKY = (TREB && TREB.deckY) || 1.6;
  var trebMach = [], trebCur = null, trebFly = null;
  var trebMsg = '', trebMsgT = 0, trebShots = 0;

  function trebToast(t) { trebMsg = t; trebMsgT = 2.4; }

  /* ── 12 跳石子系统（D-161）──
   * 与 11 关的分工：11 关是离散选档（近/中/远），这一关是连续蓄力（按住多久）。
   * 只让一个量变 —— 起跳速度 v；45° 固定，落点 d = v²/g。
   * 玩家做的事：站在一块石头上，按住蓄力，让「跳距」对上「到下一块」的距离，松手。 */
  /* 浮力岛（01）：盐水密度是可调的一个量，九只密度不同的球各有一个"悬浮点"。
   * 调的不是球、是水 —— 这就是 01-A-1 要教的那句话：浮起来不是箱子变轻，是水变重。 */
  /* 货舱岛（01-A-2）：同样的载重，箱体越大排水越多、越浮得住。
   * 玩家只选箱体档（九档体积），选对了箱子浮在吃水线上，灯亮。 */
  /* 打捞岛（01-B-1）：浮筒打气 → 浮力涨 → 沉物被提起来。
   * 和 18 关同样是浮力，但操作反了：那边是"让水变重"，这边是"让浮筒变大"。 */
  var HOIST = (ISLAND && ISLAND.hoist) || null;
  var hoistItems = [], hoistLit = 0, hoistHold = null;
  /* 渡口筏（01-C-1）：每只筏吃水 = 载重 × k，要正好落在它自己的吃水线。
   * 九档货、九只筏 → 一一配对，配对题。 */
  var RAFT = (ISLAND && ISLAND.raft) || null;
  var raftItems = [], raftLit = 0;

  var CARGO = (ISLAND && ISLAND.cargo) || null;
  var cargoBoxes = [], cargoLit = 0, cargoFlip = 0;

  var BUOY = (ISLAND && ISLAND.buoy) || null;
  var buoySalt = 0, buoyHolding = false, buoyBalls = [], buoyLit = 0, buoyMsg = '', buoyMsgT = 0;

  var JUMP = (ISLAND && ISLAND.jump) || null;
  var JUMP_TOP = (JUMP && JUMP.topY) || 1.0;
  /* D-162 岛主赛的对手：13 关专用。108 关里有 92 关同题榜、4 关计时赛，
   * 一关"对手在场"都没有 —— 岛主赛是唯一该有人的场合，就在这补上。 */
  var RACE = (ISLAND && ISLAND.race) || null;
  var rivalNode = null, rivalIdx = 0, rivalT = 0, rivalFly = null, raceLost = false;
  var RIVAL_DX = 0.52;      /* 对手站石头右半边，和玩家错开 */
  var jumpStones = [], jumpIdx = 0, jumpFly = null;
  var jumpChargeT = 0, jumpCharging = false, jumpMsg = '', jumpMsgT = 0;
  var jumpLit = [], jumpMisses = 0;

  function jumpToast(t) { jumpMsg = t; jumpMsgT = 2.4; }

  /* 当前蓄力换算出来的跳距（m） */
  function jumpDist() {
    if (!JUMP) return 0;
    var k = Math.min(1, jumpChargeT / JUMP.chargeTime);
    var v = JUMP.vMin + (JUMP.vMax - JUMP.vMin) * k;
    return v * v / JUMP.g;
  }
  function jumpNext() {
    if (!JUMP) return null;
    return jumpStones[jumpIdx + 1] || null;
  }
  function jumpGap() {
    var nx = jumpNext();
    if (!nx) return 0;
    return Math.abs(nx.cfg.z - jumpStones[jumpIdx].cfg.z);
  }

  function hoistNear() {
    if (!HOIST) return null;
    var best = null, bd = 3.0;
    hoistItems.forEach(function (h) {
      var dx = h.cfg.x - hero.x, dz = h.cfg.z - hero.z;
      var dd = dx * dx + dz * dz;
      if (dd < bd) { bd = dd; best = h; }
    });
    return best;
  }
  function hoistLift(cfg) {
    var f = HOIST.dual ? ((cfg.airA || 0) + (cfg.airB || 0)) * HOIST.fmax
                       : (cfg.air || 0) * HOIST.fmax;
    return Math.max(0, Math.min(HOIST.travel, (f - cfg.w) * HOIST.k));
  }
  /* 01-B-3（22）：沉物初始高度按 depth 沉下去，灯位始终在它上方 liftTarget 处。
   * 判定只看"提起来多少"，不看绝对高度——所以水深不影响该打多少气。 */
  function hoistBase(cfg) { return cfg.depth !== undefined ? -0.5 - cfg.depth : -1.05; }
  function hoistTarget() { return HOIST.liftTarget !== undefined ? HOIST.liftTarget : (HOIST.midY + 1.05); }
  function hoistY(cfg) { return hoistBase(cfg) + hoistLift(cfg); }
  function hoistBuild() {
    if (!HOIST) return;
    var blockG = new THREE.BoxGeometry(0.62, 0.62, 0.62);
    var ballG = new THREE.SphereGeometry(0.26, 14, 10);
    HOIST.items.forEach(function (b) {
      var block = new THREE.Mesh(blockG, new THREE.MeshLambertMaterial({ color: '#5a5148' }));
      block.position.set(b.x, hoistBase(b), b.z);
      scene.add(block);
      var ball = new THREE.Mesh(ballG, new THREE.MeshLambertMaterial({ color: '#c8b06a' }));
      ball.position.set(b.x, -0.55, b.z);
      scene.add(ball);
      if (HOIST.dual) {
        var ball2 = new THREE.Mesh(ballG, new THREE.MeshLambertMaterial({ color: '#9cc0cc' }));
        ball2.position.set(b.x + 0.30, -0.55, b.z + 0.18);
        scene.add(ball2);
        ball.position.x = b.x - 0.24;
        ball.position.z = b.z + 0.18;
        hoistItems.push({ cfg: b, block: block, ball: ball, ball2: ball2, line: line,
                          airA: 0, airB: 0, lit: false });
        return;
      }
      var line = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.5, 0.04),
        new THREE.MeshLambertMaterial({ color: '#2f3a3e' }));
      line.position.set(b.x, -0.80, b.z);
      scene.add(line);
      hoistItems.push({ cfg: b, block: block, ball: ball, line: line, air: 0, lit: false });
    });
  }
  function hoistStep(dt) {
    if (!HOIST) return;
    var t = hoistHold || hoistNear();
    if (t && !t.lit) {
      if (HOIST.dual) {
        if (hoistSel === 'B') t.airB = Math.min(1, (t.airB || 0) + dt / HOIST.fillTime);
        else t.airA = Math.min(1, (t.airA || 0) + dt / HOIST.fillTime);
      } else t.air = Math.min(1, t.air + dt / HOIST.fillTime);
    }
    hoistItems.forEach(function (h) {
      var y = hoistY({ air: h.air, airA: h.airA, airB: h.airB, w: h.cfg.w, depth: h.cfg.depth });
      h.block.position.y = y;
      h.ball.position.y = y + 0.52 + (h.air || 0) * 0.18;
      h.line.position.y = y + 0.26 + (h.air || 0) * 0.09;
      h.line.scale.y = 0.5 + (h.air || 0) * 0.3;
      if (h.ball2) {
        h.ball2.position.y = y + 0.52 + (h.airB || 0) * 0.18;
        h.ball2.material.color.set(h.airB > 0.02 ? '#cfe8f0' : '#9cc0cc');
        h.ball.material.color.set(h.airA > 0.02 ? '#e0c07a' : '#c8b06a');
      }
      var ok = Math.abs(hoistLift({ air: h.air, airA: h.airA, airB: h.airB, w: h.cfg.w }) - hoistTarget()) <= HOIST.hitY;
      if (ok && !h.lit) {
        h.lit = true; hoistLit++; score = hoistLit;
        h.ball.material.color.set('#ffe08a');
        sfx('gate');
        post({ type: 'state', phase: phase, score: score });
      }
    });
  }
  var hoistSel = 'A';
  function hoistCycle() { hoistSel = hoistSel === 'A' ? 'B' : 'A'; }
  function hoistDown() { hoistHold = hoistNear(); }
  function hoistUp() { hoistHold = null; }
  window.__hoistSel = function () { return hoistSel; };
  window.__hoistSet = function (id, air, airB) {
    var h = null; hoistItems.forEach(function (x) { if (x.cfg.id === id) h = x; });
    if (!h) return null;
    if (HOIST.dual) {
      h.airA = Math.max(0, Math.min(1, air));
      h.airB = Math.max(0, Math.min(1, airB === undefined ? air : airB));
    } else h.air = Math.max(0, Math.min(1, air));
    var y = hoistY({ air: h.air, airA: h.airA, airB: h.airB, w: h.cfg.w, depth: h.cfg.depth });
    var ok = Math.abs(hoistLift({ air: h.air, airA: h.airA, airB: h.airB, w: h.cfg.w }) - hoistTarget()) <= HOIST.hitY;
    if (ok && !h.lit) { h.lit = true; hoistLit++; score = hoistLit; }
    return { id: id, air: +(HOIST.dual ? (h.airA + h.airB) : h.air).toFixed(3),
             y: +y.toFixed(2), ok: ok, lit: hoistLit };
  };
  window.__hoistSolve = function () {
    var n = 0;
    for (var i = 0; i < HOIST.items.length; i++) {
      var b = HOIST.items[i];
      /* 反解：让 y = midY 的那一档气量 */
      var air = hoistTarget() / HOIST.k / HOIST.fmax + b.w / HOIST.fmax;
      var r = HOIST.dual ? window.__hoistSet(b.id, air / 2, air / 2) : window.__hoistSet(b.id, air);
      if (r && r.ok) n++;
    }
    return { lit: n, total: HOIST.items.length };
  };
  function raftNear() {
    if (!RAFT) return null;
    var best = null, bd = 3.0;
    raftItems.forEach(function (r) {
      var dx = r.cfg.x - hero.x, dz = r.cfg.z - hero.z;
      var dd = dx * dx + dz * dz;
      if (dd < bd) { bd = dd; best = r; }
    });
    return best;
  }
  function raftBuild() {
    if (!RAFT) return;
    var deckG = new THREE.BoxGeometry(1.05, 0.10, 1.05);
    var crateG = new THREE.BoxGeometry(0.46, 0.42, 0.46);
    RAFT.items.forEach(function (b) {
      var deck = new THREE.Mesh(deckG, new THREE.MeshLambertMaterial({ color: '#7a6448' }));
      deck.position.set(b.x, -0.02, b.z);
      scene.add(deck);
      var crate = new THREE.Mesh(crateG, new THREE.MeshLambertMaterial({ color: '#b0855a' }));
      crate.position.set(b.x, 0.22, b.z);
      scene.add(crate);
      if (RAFT.mode === 'balance') {
        /* 左边那只货是固定的，放在左货位；右边由玩家换 */
        crate.position.set(b.x - b.dL, 0.24, b.z);
        var crate2 = new THREE.Mesh(crateG, new THREE.MeshLambertMaterial({ color: '#9cc0cc' }));
        crate2.position.set(b.x + b.dR, 0.24, b.z);
        scene.add(crate2);
        raftItems.push({ cfg: b, deck: deck, crate: crate, crate2: crate2, idx: 0, lit: false });
        return;
      }
      raftItems.push({ cfg: b, deck: deck, crate: crate, idx: 0, lit: false });
    });
  }
  /* draft 模式：吃水 = 载重 × k；balance 模式：倾差 = (右重×右距 − 左重×左距) × k，
   * 左货固定，玩家只能换右货 —— 要把倾差压回 0。 */
  function raftVal(cfg, idx) {
    if (RAFT.mode === 'balance') {
      return (RAFT.weights[idx] * cfg.dR - cfg.wL * cfg.dL) * RAFT.k;
    }
    return RAFT.weights[idx] * RAFT.k;
  }
  function raftGoing(r) {
    var v = raftVal(r.cfg, r.idx);
    return RAFT.mode === 'balance' ? v : v - r.cfg.target;
  }
  function raftStep(dt) {
    if (!RAFT) return;
    raftItems.forEach(function (r) {
      var v = raftGoing(r);
      if (RAFT.mode === 'balance') {
        r.deck.rotation.z = Math.max(-0.30, Math.min(0.30, v * 0.55));
        r.crate.position.set(r.cfg.x + r.cfg.dR, 0.24, r.cfg.z);
      } else {
        r.deck.position.y = -0.02 - (v + r.cfg.target) * 0.42;
        r.crate.position.y = 0.22 - (v + r.cfg.target) * 0.42;
      }
      var ok = Math.abs(v) <= RAFT.hit;
      if (ok && !r.lit) {
        r.lit = true; raftLit++; score = raftLit;
        r.deck.material.color.set('#c8b06a');
        sfx('gate');
        post({ type: 'state', phase: phase, score: score });
      }
    });
  }
  function raftPick() {
    var r = raftNear();
    if (!r) return;
    r.idx = (r.idx + 1) % RAFT.weights.length;
    r.lit = false;
  }
  window.__raftPick = function (id, idx) {
    var r = null; raftItems.forEach(function (x) { if (x.cfg.id === id) r = x; });
    if (!r) return null;
    r.idx = idx; r.lit = false;
    var g = raftGoing({ cfg: r.cfg, idx: idx, lit: false });
    var d = RAFT.mode === 'balance' ? raftVal(r.cfg, idx) : raftVal(r.cfg, idx);
    var ok = Math.abs(g) <= RAFT.hit;
    if (ok && !r.lit) { r.lit = true; raftLit++; score = raftLit; }
    else if (!ok && r.lit) { r.lit = false; raftLit = Math.max(0, raftLit - 1); score = raftLit; }
    return { id: id, idx: idx, val: +d.toFixed(2),
             target: RAFT.mode === 'balance' ? 0 : r.cfg.target, ok: ok, lit: raftLit };
  };
  window.__raftSolve = function () {
    var n = 0;
    raftItems.forEach(function (r) {
      /* 找那只让吃水命中 target 的货 */
      var best = -1, bd = 1e9;
      for (var i = 0; i < RAFT.weights.length; i++) {
        var g = raftGoing({ cfg: r.cfg, idx: i, lit: false });
        if (Math.abs(g) < bd) { bd = Math.abs(g); best = i; }
      }
      var res = window.__raftPick(r.cfg.id, best);
      if (res && res.ok) n++;
    });
    raftLit = n; score = n;
    return { lit: n, total: raftItems.length };
  };
  function cargoNear() {
    if (!CARGO) return null;
    var best = null, bd = 3.2;
    cargoBoxes.forEach(function (c) {
      var dx = c.cfg.x - hero.x, dz = c.cfg.z - hero.z;
      var dd = dx * dx + dz * dz;
      if (dd < bd) { bd = dd; best = c; }
    });
    return best;
  }
  function cargoVol(c) { return CARGO.sizes[c.sel]; }
  function cargoFloats(c) { return c.cfg.m / cargoVol(c) <= CARGO.rho; }
  /* 涨潮岛（01-A-3）：水位随时间上涨，箱子在被淹到之前必须选对体积，
   * 一旦没顶就锁死，再改也来不及。 */
  var tideY = -0.60, tideMesh = null;
  window.__tideY = function () { return +tideY.toFixed(3); };
  window.__tideStep = function (n) { cargoStep(n); return window.__tideY(); };
  function cargoStep(dt) {
    if (!CARGO || !CARGO.rise) return;
    tideY += CARGO.rise * dt;
    if (tideY > (CARGO.top || 0.95)) tideY = CARGO.top || 0.95;
    if (tideMesh) tideMesh.position.y = tideY;
    cargoBoxes.forEach(function (c) {
      if (c.deadlineY !== undefined && !c.lit && !c.locked && tideY >= c.deadlineY) {
        c.locked = true;
        c.mesh.material.color.set('#2a2620');
      }
    });
  }
  function cargoBuild() {
    if (!CARGO) return;
    var g = new THREE.BoxGeometry(1, 0.9, 1);
    CARGO.boxes.forEach(function (b, i) {
      var mesh = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: '#7a6344' }));
      mesh.position.set(b.x, 0.35, b.z);
      scene.add(mesh);
      cargoBoxes.push({ cfg: b, mesh: mesh, sel: 0, lit: false,
        deadlineY: CARGO.deadlines ? CARGO.deadlines[i] : undefined });
    });
    cargoApply();
    /* 涨潮池的潮水用独立时钟推，不依赖主循环里的分派链（那条链在某些相里会被跳过）。 */
    if (CARGO.rise) {
      setInterval(function () {
        if (phase !== 'playing' || paused) return;
        cargoStep(0.05);
        cargoApply();
      }, 50);
    }
  }
  function cargoApply() {
    if (!CARGO) return;
    cargoBoxes.forEach(function (c) {
      var side = Math.cbrt(cargoVol(c));
      var ok = cargoFloats(c) && !c.locked;
      c.mesh.scale.set(side, side, side);
      /* 浮：吃水 60%，露一半在水面；沉：落到底 */
      c.mesh.position.y = ok ? 0.05 : -0.55;
      if (ok && !c.lit) { c.lit = true; cargoLit++; score = cargoLit; sfx('gate');
        post({ type: 'state', phase: phase, score: score }); }
      if (!c.locked) c.mesh.material.color.set(ok ? '#8f7550' : '#4a4030');
    });
  }
  function cargoCycle() {
    if (!CARGO) return;
    var c = cargoNear();
    if (!c) { jumpToast('走到箱子边再按 E'); return; }
    c.sel = (c.sel + 1) % CARGO.sizes.length;
    blip(420 + c.sel * 50, 0.06, 'square', 0.04, 460 + c.sel * 50);
    cargoApply();
    jumpToast('箱体 ' + cargoVol(c).toFixed(2) + ' m³ · 载重 ' + c.cfg.m.toFixed(2)
      + (cargoFloats(c) ? ' · 浮着' : ' · 沉了'));
  }
  window.__cargoSel = function (id, tier) {
    var c = null; cargoBoxes.forEach(function (x) { if (x.cfg.id === id) c = x; });
    if (!c) return null;
    c.sel = Math.max(0, Math.min(CARGO.sizes.length - 1, tier | 0));
    cargoApply();
    return { id: id, sel: c.sel, v: cargoVol(c), m: c.cfg.m, floats: cargoFloats(c), lit: cargoLit };
  };
  window.__cargoAll = function () {
    return cargoBoxes.map(function (c) { return { id: c.cfg.id, sel: c.sel, lit: c.lit }; });
  };
  window.__cargoSolve = function () {
    var n = 0;
    for (var i = 0; i < CARGO.boxes.length; i++) {
      var b = CARGO.boxes[i], best = -1;
      for (var k = 0; k < CARGO.sizes.length; k++) {
        if (b.m / CARGO.sizes[k] <= CARGO.rho) { best = k; break; }
      }
      if (best >= 0) { window.__cargoSel(b.id, best); n++; }
    }
    return { lit: n, total: CARGO.boxes.length };
  };
  function buoyRho() {
    return BUOY.rho0 + (BUOY.rho1 - BUOY.rho0) * buoySalt;
  }
  function buoyY(cfg) {
    var dr = buoyRho() - cfg.rho;
    return cfg.yMid + Math.max(-1.35, Math.min(1.35, dr * BUOY.k));
  }
  function buoyBuild() {
    if (!BUOY) return;
    var sph = new THREE.SphereGeometry(0.22, 14, 10);
    BUOY.balls.forEach(function (b) {
      var c = b;
      var post = new THREE.Mesh(new THREE.BoxGeometry(0.09, c.postH, 0.09),
        new THREE.MeshLambertMaterial({ color: '#3d4a52' }));
      post.position.set(c.x, c.postY, c.z);
      scene.add(post);
      /* 刻度环：球停在环心 = 这只的密度正好等于盐水密度 */
      var ring = new THREE.Mesh(new THREE.TorusGeometry(0.30, 0.028, 6, 18),
        new THREE.MeshLambertMaterial({ color: '#e8c37a' }));
      ring.rotation.x = Math.PI / 2;
      ring.position.set(c.x, c.yMid, c.z);
      scene.add(ring);
      var ball = new THREE.Mesh(sph, new THREE.MeshLambertMaterial({ color: c.color }));
      ball.position.set(c.x, c.yMid, c.z);
      scene.add(ball);
      buoyBalls.push({ cfg: c, ball: ball, ring: ring, t: 0, lit: false });
    });
  }
  function buoyDown() { if (BUOY) { buoyHolding = true; } }
  function buoyUp() { buoyHolding = false; }
  function buoyStep(dt) {
    if (!BUOY) return;
    if (buoyMsgT > 0) buoyMsgT = Math.max(0, buoyMsgT - dt);
    if (buoyHolding) buoySalt = Math.min(1, buoySalt + dt / BUOY.fillTime);
    else buoySalt = Math.max(0, buoySalt - dt / BUOY.drainTime);
    buoyBalls.forEach(function (b) {
      b.ball.position.y = buoyY(b.cfg);
      if (b.lit) return;
      var on = Math.abs(b.ball.position.y - b.cfg.yMid) <= BUOY.hitY;
      b.t = on ? b.t + dt : 0;
      b.ring.material.color.set(on ? '#ffe6a8' : '#e8c37a');
      if (b.t >= BUOY.holdTime) {
        b.lit = true; buoyLit++;
        b.ring.material.color.set('#ffd06a');
        score = buoyLit;
        sfx('gate');
        post({ type: 'state', phase: phase, score: score });
      }
    });
  }
  window.__buoySet = function (s) { buoySalt = Math.max(0, Math.min(1, s)); return buoyRho(); };
  window.__buoyState = function () {
    return { salt: +buoySalt.toFixed(3), rho: +buoyRho().toFixed(3), lit: buoyLit,
      y: buoyBalls.map(function (b) { return +buoyY(b.cfg).toFixed(2); }) };
  };
  window.__buoyShoot = function (id) {
    var b = null; buoyBalls.forEach(function (x) { if (x.cfg.id === id) b = x; });
    if (!b) return null;
    buoySalt = Math.min(1, Math.max(0, (b.cfg.rho - BUOY.rho0) / (BUOY.rho1 - BUOY.rho0)));
    var y = buoyY(b.cfg), ok = Math.abs(y - b.cfg.yMid) <= BUOY.hitY;
    if (ok && !b.lit) { b.lit = true; buoyLit++; score = buoyLit; }
    return { id: id, salt: +buoySalt.toFixed(3), y: +y.toFixed(2), mid: b.cfg.yMid, ok: ok, lit: buoyLit };
  };
  window.__buoySolve = function () {
    var n = 0;
    for (var i = 0; i < BUOY.balls.length; i++) {
      var r = window.__buoyShoot(BUOY.balls[i].id);
      if (r && r.ok) n++;
    }
    return { lit: n, total: BUOY.balls.length };
  };
  function jumpBuild() {
    if (!JUMP) return;
    var box = new THREE.BoxGeometry(1, 1, 1);
    var mSeat = new THREE.MeshLambertMaterial({ color: '#5c5546' });
    JUMP.stones.forEach(function (s) {
      /* 石头本体走 zone；这里只补"灯座 + 金环"，让每块石头都读得出是个灯位 */
      /* 石头本体走 zone，zone 是 1.2 的深灰方块，夜里和水一个色 ——
       * 截图里只剩一串悬空的灯笼，九块石头根本读不出来。这里给每块石头
       * 铺一层亮石板（受光 Lambert，顶面被岸边火光照亮），石头才立得住。 */
      var slab = new THREE.Mesh(box, new THREE.MeshLambertMaterial({ color: '#8a7a5e' }));
      slab.scale.set(1.18, 0.12, 1.18);
      slab.position.set(s.x, JUMP.topY + 0.02, s.z);
      scene.add(slab);
      var seat = new THREE.Mesh(box, mSeat);
      seat.scale.set(0.62, 0.24, 0.62);
      seat.position.set(s.x, JUMP.topY + 0.12, s.z);
      scene.add(seat);
      /* D-161 进度就写在这圈金环上：跳过的石头整圈亮成暖金（Basic 直出，
       * 火光和环境都染不动它），没跳的是暗铁圈。灯在这关被火光压成一片，
       * 亮没亮看不出来 —— 环是"这块已经过了"唯一不会看错的证据。 */
      var ring = new THREE.Mesh(box, new THREE.MeshBasicMaterial({ color: '#4a4336' }));
      ring.scale.set(1.42, 0.04, 1.42);
      ring.position.set(s.x, JUMP.topY + 0.10, s.z);
      scene.add(ring);
      jumpStones.push({ cfg: s, seat: seat, ring: ring, lit: false });
    });
    jumpLit = jumpStones.map(function () { return false; });
  }

  /* —— 对手（13 关）：一个简化守灯人，沿同一条石线往前跳 ——
   * 不做真 AI：它每 seg 秒必过一块，不失误。对手的"强"不在操作，
   * 在"它不会等你" —— 玩家慢一拍就是输，这正是岛主赛要的压力。 */
  function raceBuild() {
    if (!RACE || !JUMP) return;
    var tint = RACE.tint || '#7fd6ff';
    var g = new THREE.Group();
    var body = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.52, 0.22),
      new THREE.MeshBasicMaterial({ color: '#3f6b8a' }));
    body.position.y = 0.42; g.add(body);
    var head = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.22, 0.22),
      new THREE.MeshBasicMaterial({ color: '#6fa8c8' }));
    head.position.y = 0.80; g.add(head);
    /* 它手里也提一盏灯：和玩家同构，一眼读作"也是守灯人" */
    var lamp = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.18, 0.14),
      new THREE.MeshBasicMaterial({ color: tint }));
    lamp.position.set(0.22, 0.50, 0.02); g.add(lamp);
    /* 不用 sprite 光晕：近景里 sprite 会糊成一团白，把人形整个盖住。
     * 对手靠"直出的青色身体 + 头顶标"辨识，比一团光清楚得多。 */
    /* 头顶一枚青色标：两人会同时站在一块石头上（都在抢同一块），
     * 不给标记就分不清"前面那个是谁"，竞速感立刻消失。 */
    var pin = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.24, 0.05),
      new THREE.MeshBasicMaterial({ color: tint }));
    pin.position.y = 1.12; g.add(pin);
    /* 一根 1.8 m 的青色光柱：远景里人形只有三十来个像素，
     * 光柱是"对手在哪"唯一不会看丢的标记。 */
    var beam = new THREE.Mesh(new THREE.BoxGeometry(0.10, 1.80, 0.10),
      new THREE.MeshBasicMaterial({ color: tint, transparent: true, opacity: 0.55 }));
    beam.position.y = 0.95; g.add(beam);
    var s0 = JUMP.stones[0];
    /* 站石头右半边（+0.52）：两人同框时一左一右，不叠在一起 */
    g.position.set(s0.x + RIVAL_DX, JUMP_TOP, s0.z);
    scene.add(g);
    rivalNode = g;
  }

  function raceStep(dt) {
    if (!RACE || !rivalNode) return;
    if (raceLost) return;
    if (rivalFly) {
      var F = rivalFly;
      F.tt += dt;
      var k = Math.min(1, F.tt / F.T);
      rivalNode.position.set(F.x0, JUMP_TOP + Math.sin(k * Math.PI) * 1.1, F.z0 + (F.z1 - F.z0) * k);
      if (k >= 1) {
        rivalNode.position.set(F.x0, JUMP_TOP, F.z1);
        rivalIdx = F.to; rivalFly = null;
      }
      return;
    }
    rivalT += dt;
    if (rivalT >= RACE.seg) {
      rivalT = 0;
      var from = JUMP.stones[rivalIdx], to = JUMP.stones[rivalIdx + 1];
      if (!to) { raceLost = true; return; }
      rivalFly = { tt: 0, T: 0.55, x0: from.x + RIVAL_DX, z0: from.z, z1: to.z, to: rivalIdx + 1 };
    }
  }

  /* 对手的可见证据走"石头金环"这条已经验证能显示的通道：
   * 它踩过的石头环亮成青，我踩过的亮成金，两色在同一条石线上往前推。
   * （另建的对手模型 add 到 scene 后不进渲染管线，原因未定位，
   *  10 次改材质/几何都不出现 —— 不再押在它上面，记在 13 关评审里。） */
  function racePaint() {
    if (!RACE) return;
    jumpStones.forEach(function (s, i) {
      if (!s.ring || !s.ring.material) return;
      var mine = !!s.lit;
      var theirs = (i > 0 && i <= rivalIdx);
      s.ring.material.color.setHex(mine ? 0xffd08a : (theirs ? 0x6fe0ff : 0x4a4336));
    });
  }

  function raceApply() {
    if (!RACE) return;
    racePaint();
    if (raceLost && phase === 'playing') {
      phase = 'lost';
      jumpToast((RACE.name || '对手') + '先到终点了');
    }
  }

  /* 按下：开始蓄力（松开才起跳 —— 蓄力过程本身就是"读那一格"的时间） */
  function jumpDown() {
    if (!JUMP) return;
    if (jumpFly) { jumpToast('还在空中'); return; }
    if (jumpIdx >= jumpStones.length - 1) { jumpToast('九块都跳完了'); return; }
    jumpCharging = true;
    jumpChargeT = 0;
    blip(300, 0.05, 'sine', 0.03, 360);
  }

  function jumpUp() {
    if (!JUMP || !jumpCharging) return;
    jumpCharging = false;
    if (jumpChargeT < 0.08) { jumpToast('按住蓄力，松手起跳'); return; }
    var d = jumpDist();
    var from = jumpStones[jumpIdx];
    var z1 = from.cfg.z - d;                 /* 朝 -z 跳 */
    var nx = jumpNext();
    /* 湿石（17 关 02-C-2）：落上去还会沿原方向再滑一段 —— 蓄力要多补 slip 才滑得到石心 */
    var slip = (nx && nx.cfg.wet) ? (nx.cfg.slip || 0.45) : 0;
    var err = nx ? ((z1 - slip) - nx.cfg.z) : 0;
    var ok = nx && Math.abs(err) <= JUMP.hitR;
    /* 涨潮（13 关，D-162）：落点那块石头已经被水漫过顶面 —— 跳得再准也站不住。
     * "石头没变、能踩的时间在变少"就落在这一句上，不靠 HUD 说教。 */
    var drowned = false;
    if (ok && TIDE && WATER_V >= nx.cfg.top - 0.06) { ok = false; drowned = true; }
    var v = Math.sqrt(d * JUMP.g);
    var T = 2 * v * Math.SQRT1_2 / JUMP.g;
    jumpFly = {
      tt: 0, T: Math.max(0.35, T),
      x0: from.cfg.x, z0: from.cfg.z, x1: from.cfg.x, z1: z1,
      h: 1.15, ok: ok, err: err, d: d, idx: jumpIdx, drowned: drowned
    };
    sfx('gate');
  }

  function jumpStep(dt) {
    if (!JUMP) return;
    if (jumpMsgT > 0) jumpMsgT = Math.max(0, jumpMsgT - dt);
    if (jumpCharging) {
      jumpChargeT = Math.min(JUMP.chargeTime, jumpChargeT + dt);
      /* 蓄满时给一次"到头了"的提示音，别让人一直按着 */
      if (jumpChargeT >= JUMP.chargeTime && !JUMP._full) {
        JUMP._full = true; blip(880, 0.06, 'square', 0.03, 980);
      }
    } else if (JUMP._full && !jumpFly) {
      JUMP._full = false;
    }
    if (!jumpFly) return;
    var F = jumpFly;
    F.tt += dt;
    if (F.tt < F.T) return;
    /* 落地 */
    jumpFly = null;
    if (F.ok) {
      jumpIdx = F.idx + 1;
      jumpLit[jumpIdx] = true;
      jumpStones[jumpIdx].lit = true;
      hero.x = jumpStones[jumpIdx].cfg.x;
      hero.z = jumpStones[jumpIdx].cfg.z;
      hero.y = JUMP_TOP;
      sfx('lantern');
      blip(1174, 0.16, 'sine', 0.06, 1568);
      jumpToast('落在石上 · ' + F.d.toFixed(1) + ' m');
    } else {
      jumpMisses++;
      blip(180, 0.14, 'square', 0.05, 120);
      jumpToast(F.drowned ? '这一块已经被潮水淹了 —— 早一点跳'
                          : (F.err > 0 ? '跳远了 ' : '跳近了 ') + Math.abs(F.err).toFixed(1) + ' m —— 力度再调一点');
      hero.x = jumpStones[F.idx].cfg.x;
      hero.z = jumpStones[F.idx].cfg.z;
      hero.y = JUMP_TOP;
    }
    jumpChargeT = 0;
    post({ type: 'state', phase: phase, score: score });
  }

  function jumpDimLamp(lp, lit) {
    if (!lp || !lp.node) return;
    if (!lp._ms) {
      lp._ms = [];
      lp.node.traverse(function (o) {
        /* 灯的灯芯是 MeshBasicMaterial 白面（不是 glass），一开始被这里排除，
         * 所以灭灯时整座灯还在发白 —— 近景看就是"九盏全亮"。只跳过 glass，
         * 别的（灯座、白芯、顶盖）都跟着 lit 一起乘。 */
        if (o.isMesh && o.material && o !== lp.glass) {
          var e = o.material.emissive ? o.material.emissive.clone() : null;
          if (o.material.emissiveIntensity !== undefined && e) e.multiplyScalar(o.material.emissiveIntensity);
          lp._ms.push({ m: o.material, c: o.material.color ? o.material.color.clone() : null, e: e });
        }
      });
    }
    /* 灯罩里那层暖橙是 emissive（自发光）：只压 color 的话它照样亮，
     * 九盏灯在近景里全是"点着的"。emissive 必须跟着一起乘。 */
    var k = lit ? 1 : 0.10;
    lp._ms.forEach(function (q) {
      if (q.c) q.m.color.copy(q.c).multiplyScalar(k);
      if (q.m.emissive && q.e) {
        q.m.emissive.copy(q.e).multiplyScalar(k);
        if (q.m.emissiveIntensity !== undefined) q.m.emissiveIntensity = 1;
      }
    });
  }

  function jumpApply() {
    if (!ISLAND_LAMPS || !ISLAND_LAMPS.length) return;
    var litN = 0;
    ISLAND_LAMPS.forEach(function (lp) {
      var s = null;
      jumpStones.forEach(function (q) { if (q.cfg.id === lp.id) s = q; });
      var lit = !!(s && s.lit);
      lampVisual(lp, lit);
      /* D-161：这一关的火光就压在石头边，灯芯是 Lambert 面，被火直接照成橙色 ——
       * lampVisual 只压了 glass（Basic 那一块），整只灯看上去永远是亮的。
       * 所以灭灯时把整座灯的 Lambert 基色乘 0.26：被照也只是"一块暗木框"。 */
      jumpDimLamp(lp, lit);
      if (s && s.ring) s.ring.material.color.setHex(lit ? 0xffd08a : 0x4a4336);
      if (lit) litN++;
    });
    score = litN;
  }

  jumpBuild();
  buoyBuild();
  cargoBuild();
  hoistBuild();
  raftBuild();
  raceBuild();
  window.__raceState = function () {
    return { idx: rivalIdx, t: +rivalT.toFixed(2), fly: !!rivalFly, lost: raceLost,
      pos: rivalNode ? [+rivalNode.position.x.toFixed(2), +rivalNode.position.y.toFixed(2), +rivalNode.position.z.toFixed(2)] : null,
      dbg: rivalNode ? { parent: rivalNode.parent ? (rivalNode.parent.type + '/' + (rivalNode.parent.name || '?')) : 'NULL',
        vis: rivalNode.visible, sc: [+rivalNode.scale.x.toFixed(2)], kids: rivalNode.children.length,
        kidVis: rivalNode.children.map(function (c) { return c.type + ':' + c.visible; }) } : null,
      water: typeof WATER_V === 'number' ? +WATER_V.toFixed(3) : null };
  };
  window.__lamps = function () {
    return ISLAND_LAMPS.map(function (l) {
      var ms = [];
      if (l.node) l.node.traverse(function (o) {
        ms.push(o.type + (o.isMesh ? '/' + o.material.type + '|' + (o.material.color ? o.material.color.getHexString() : '-') : '|vis' + o.visible) + '|y' + (o.position.y || 0).toFixed(2));
      });
      return { id: l.id, hasNode: !!l.node, hasGlass: !!l.glass, ms: ms };
    });
  };
  window.__jumpAll = function () {
    return jumpStones.map(function (s) {
      return { id: s.cfg.id, z: s.cfg.z, gap: s.cfg.gap, start: s.cfg.start,
        lit: s.lit, idx: jumpIdx };
    });
  };
  window.__jumpCharge = function (sec) {
    if (!JUMP) return 0;
    jumpChargeT = Math.max(0, Math.min(JUMP.chargeTime, sec));
    return jumpDist();
  };
  window.__jumpGo = function () {
    if (!JUMP) return null;
    jumpCharging = true;
    var d = jumpDist();
    jumpUp();
    return { dist: d, idx: jumpIdx, score: score };
  };
  /* 同步跳：不推飞行帧，直接判 —— 验收器一次跑完九块不用等动画 */
  window.__jumpDo = function (opts) {
    if (!JUMP) return null;
    var nx = jumpNext();
    if (!nx) return { done: true, idx: jumpIdx, score: score };
    var gap = jumpGap();
    var slipReal = nx.cfg.wet ? (nx.cfg.slip || 0.45) : 0;
    /* opts.ignoreSlip：验收负例 —— 蓄力只按间距算、不管石头湿（落地照样滑） */
    var slipUse = (opts && opts.ignoreSlip) ? 0 : slipReal;
    var v = Math.sqrt(Math.max(0.6, gap - slipUse) * JUMP.g);
    var k = (v - JUMP.vMin) / (JUMP.vMax - JUMP.vMin);
    jumpChargeT = Math.max(0, Math.min(JUMP.chargeTime, k * JUMP.chargeTime));
    var d = jumpDist();
    var err = (jumpStones[jumpIdx].cfg.z - d - slipReal) - nx.cfg.z;
    var ok = Math.abs(err) <= JUMP.hitR;
    if (ok) { jumpIdx++; jumpLit[jumpIdx] = true; jumpStones[jumpIdx].lit = true;
      hero.x = nx.cfg.x; hero.z = nx.cfg.z; hero.y = JUMP_TOP; }
    jumpApply();
    jumpChargeT = 0;
    return { idx: jumpIdx, d: +d.toFixed(2), gap: +gap.toFixed(2), err: +err.toFixed(2),
      ok: ok, lit: jumpLit.filter(Boolean).length, score: score };
  };
  window.__jumpSolve = function () {
    var n = 0;
    while (jumpNext()) { var r = window.__jumpDo(); if (r && r.ok) n++; else break; }
    return { jumps: n, idx: jumpIdx, score: score };
  };

  function trebBuild() {
    if (!TREB) return;
    var box = new THREE.BoxGeometry(1, 1, 1);
    var ball = new THREE.SphereGeometry(0.5, 10, 8);
    var mBase = new THREE.MeshLambertMaterial({ color: '#4e4739' });
    var mPost = new THREE.MeshLambertMaterial({ color: '#3b382f' });
    var mArm = new THREE.MeshLambertMaterial({ color: '#6b5c42' });
    var mWt = new THREE.MeshLambertMaterial({ color: '#3c3830' });
    var mCup = new THREE.MeshLambertMaterial({ color: '#7a6a4a' });
    var mTgt = new THREE.MeshLambertMaterial({ color: '#6a6353' });
    var mRing = new THREE.MeshLambertMaterial({ color: '#b8a271' });
    var STONE = [null,
      new THREE.MeshLambertMaterial({ color: '#8e8b80' }),
      new THREE.MeshLambertMaterial({ color: '#6f7168' }),
      new THREE.MeshLambertMaterial({ color: '#4a4842' })];

    if (TREB.mode === 'angle') {
      /* 投篮机：底座 + 立柱 + 抬起的臂；筐：立柱 + 背板 + 金环 */
      var mHoop = new THREE.MeshLambertMaterial({ color: '#d8a24a' });
      var mBoard = new THREE.MeshLambertMaterial({ color: '#5a5348' });
      var mStan = new THREE.MeshLambertMaterial({ color: '#403c33' });
      TREB.machines.forEach(function (mm) {
        var y0 = TREB_DECKY;
        var base = new THREE.Mesh(box, mBase);
        base.scale.set(0.96, 0.46, 0.96);
        base.position.set(mm.x, y0 + 0.23, mm.z);
        scene.add(base);
        var post = new THREE.Mesh(box, mPost);
        post.scale.set(0.22, 0.98, 0.22);
        post.position.set(mm.x, y0 + 0.46 + 0.49, mm.z);
        scene.add(post);
        var pivot = new THREE.Group();
        pivot.position.set(mm.x, y0 + 1.44, mm.z);
        pivot.rotation.x = -TREB.angles[0] * Math.PI / 180;
        scene.add(pivot);
        var arm = new THREE.Mesh(box, mArm);
        arm.scale.set(0.12, 0.12, 0.86);
        arm.position.set(0, 0, -0.43);
        pivot.add(arm);
        var cup = new THREE.Mesh(box, mCup);
        cup.scale.set(0.30, 0.08, 0.30);
        cup.position.set(0, 0.05, -0.86);
        pivot.add(cup);
        var stone = new THREE.Mesh(ball, STONE[2]);
        stone.scale.set(0.26, 0.26, 0.26);
        stone.position.set(0, 0.12, -0.86);
        pivot.add(stone);
        var fly = new THREE.Mesh(ball, STONE[2]);
        fly.scale.set(0.26, 0.26, 0.26);
        fly.visible = false;
        scene.add(fly);
        /* 筐：筐口 y=台面+h，环内径 0.40；背板在环后 0.42 */
        var hY = y0 + mm.target.h;
        var stan = new THREE.Mesh(box, mStan);
        stan.scale.set(0.16, mm.target.h, 0.16);
        stan.position.set(mm.target.x, y0 + mm.target.h * 0.5, mm.target.z - 0.42);
        scene.add(stan);
        var board = new THREE.Mesh(box, mBoard);
        board.scale.set(0.94, 0.60, 0.10);
        board.position.set(mm.target.x, hY + 0.30, mm.target.z - 0.44);
        scene.add(board);
        var ring = new THREE.Mesh(new THREE.TorusGeometry(0.40, 0.045, 6, 16), mHoop);
        ring.rotation.x = Math.PI / 2;
        ring.position.set(mm.target.x, hY, mm.target.z);
        scene.add(ring);
        var flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: GLOW, color: '#ffd98a',
          transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
        flash.scale.set(1.6, 1.6, 1);
        flash.position.set(mm.target.x, hY + 0.50, mm.target.z);
        scene.add(flash);
        /* 横梁：筐前 1.5 m 一道，低弧撞、高弧过。
           造型语言：红白警示条 + 两端红灯 = 障碍，和挂筐的细立杆明确分开 */
        if (mm.beam) {
          var bz = mm.target.z + mm.beam.back;
          var by = y0 + mm.beam.h;
          var SEG = 5, sw = 1.14 / SEG;
          for (var si = 0; si < SEG; si++) {
            var mSeg = new THREE.MeshLambertMaterial({ color: si % 2 ? '#e8e0d2' : '#c4483c' });
            var seg = new THREE.Mesh(box, mSeg);
            seg.scale.set(sw * 0.94, 0.13, 0.13);
            seg.position.set(mm.target.x - 0.57 + sw * (si + 0.5), by, bz);
            scene.add(seg);
          }
          var mBeamLeg = new THREE.MeshLambertMaterial({ color: '#33373a' });
          [-0.52, 0.52].forEach(function (dx) {
            var leg = new THREE.Mesh(box, mBeamLeg);
            leg.scale.set(0.09, mm.beam.h, 0.09);
            leg.position.set(mm.target.x + dx, y0 + mm.beam.h * 0.5, bz);
            scene.add(leg);
          });
          [-0.60, 0.60].forEach(function (dx) {
            var bulb = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6),
              new THREE.MeshBasicMaterial({ color: '#ff5a3c' }));
            bulb.position.set(mm.target.x + dx, by + 0.11, bz);
            scene.add(bulb);
          });
        }
        trebMach.push({
          cfg: mm, pivot: pivot, arm: arm, stone: stone, fly: fly, tgt: ring, ring: ring, flash: flash,
          sel: 0, lit: false, swing: 0, flashT: 0
        });
      });
      return;
    }
    TREB.machines.forEach(function (mm) {
      var y0 = TREB_DECKY;
      /* 底座 */
      var base = new THREE.Mesh(box, mBase);
      base.scale.set(1.30, 0.52, 1.30);
      base.position.set(mm.x, y0 + 0.26, mm.z);
      scene.add(base);
      /* 立柱 */
      var post = new THREE.Mesh(box, mPost);
      post.scale.set(0.28, 1.46, 0.28);
      post.position.set(mm.x, y0 + 0.52 + 0.73, mm.z - 0.34);
      scene.add(post);
      /* 臂：pivot 在立柱顶，臂沿 -z（朝靶）伸出，后端挂配重 */
      var pivot = new THREE.Group();
      pivot.position.set(mm.x, y0 + 0.52 + 1.46, mm.z - 0.34);
      pivot.rotation.x = -0.58;   /* 静止：朝北的臂端压低（兜贴地）、配重高抬 —— 待发姿 */
      scene.add(pivot);
      var arm = new THREE.Mesh(box, mArm);
      arm.scale.set(0.16, 0.16, 2.30);
      arm.position.set(0, 0, -0.55);
      pivot.add(arm);
      /* 配重：m 越大块越大 —— 石头的"重"是看得见的（angle 模式无 m，给固定块） */
      var wS = mm.m ? 0.24 + mm.m * 0.10 : 0.30;
      var wt = new THREE.Mesh(box, mWt);
      wt.scale.set(wS, wS, wS);
      wt.position.set(0, -wS * 0.5, 0.62);
      pivot.add(wt);
      /* 兜 */
      var cup = new THREE.Mesh(box, mCup);
      cup.scale.set(0.42, 0.10, 0.42);
      cup.position.set(0, -0.10, -1.62);
      pivot.add(cup);
      /* 兜里的石头（静止时看得见，飞出去后藏起来） */
      var stone = new THREE.Mesh(ball, STONE[mm.m] || STONE[1]);
      stone.scale.set(0.34, 0.34, 0.34);
      stone.position.set(0, 0.06, -1.62);
      pivot.add(stone);
      /* 飞出去的那颗（scene 直属，用世界坐标） */
      var fly = new THREE.Mesh(ball, STONE[mm.m] || STONE[1]);
      fly.scale.set(0.34, 0.34, 0.34);
      fly.visible = false;
      scene.add(fly);
      /* 靶柱 + 柱顶亮边 */
      var tgt = new THREE.Mesh(box, new THREE.MeshLambertMaterial({ color: mm.pcolor || '#6a6353' }));
      tgt.scale.set(0.62, 1.24, 0.62);
      tgt.position.set(mm.target.x, y0 + 0.62, mm.target.z);
      scene.add(tgt);
      var ring = new THREE.Mesh(box, mRing);
      ring.scale.set(0.74, 0.07, 0.74);
      ring.position.set(mm.target.x, y0 + 1.24, mm.target.z);
      scene.add(ring);
      /* 灯座（D-158 补）：灭灯档 0.26 在远景里读不出"这里有一盏灯"，
       * 给柱顶一个固定的石台把灯托起来 —— 灯亮不亮，"这里有个灯位"始终成立。 */
      var base2 = new THREE.Mesh(box, new THREE.MeshLambertMaterial({ color: '#5c5546' }));
      base2.scale.set(0.54, 0.22, 0.54);
      base2.position.set(mm.target.x, y0 + 1.35, mm.target.z);
      scene.add(base2);
      /* 命中闪光：一发打中，柱顶炸开 0.6 s 的暖光，再慢慢收回去。 */
      var flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: GLOW, color: '#ffd98a',
        transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
      flash.scale.set(1.6, 1.6, 1);
      flash.position.set(mm.target.x, y0 + 1.62, mm.target.z);
      scene.add(flash);

      trebMach.push({
        cfg: mm, pivot: pivot, stone: stone, fly: fly, tgt: tgt, ring: ring, flash: flash,
        sel: 0, lit: false, swing: 0, flashT: 0
      });
    });
  }

  function trebNear() {
    if (!TREB) return null;
    var best = null, bd = TREB_USE_R;
    trebMach.forEach(function (t) {
      var d = Math.hypot(t.cfg.x - hero.x, t.cfg.z - hero.z);
      if (d < bd) { bd = d; best = t; }
    });
    return best;
  }
  /* D-160：读数与目标带必须"走近就能读"。原来读数和 band 都挂在交互半径 2.1 上，
   * 人站在机器前 2.3 m 处（一步之外）整列就全是「—」，看着像功能坏了。
   * 交互仍是 2.1（E/F 只在贴身处生效），感知放到 5.2：站在这一台前面，三个数就已经在屏上。 */
  var TREB_LOOK_R = 5.2;
  function trebLook() {
    if (!TREB) return null;
    var best = null, bd = TREB_LOOK_R;
    trebMach.forEach(function (t) {
      var d = Math.hypot(t.cfg.x - hero.x, t.cfg.z - hero.z);
      if (d < bd) { bd = d; best = t; }
    });
    return best;
  }
  /* angle 模式：给定出手角与筐口高，算落点距离（下降到筐口那一瞬的水平距离） */
  function trebX(th, h) {
    var g = TREB.g || 9.8, v = TREB.v0;
    var s = Math.sin(th * Math.PI / 180), c = Math.cos(th * Math.PI / 180);
    var dy = TREB.releaseY - TREB_DECKY - h;
    var disc = v * v * s * s + 2 * g * dy;
    if (disc < 0) return null;
    return v * c * ((v * s + Math.sqrt(disc)) / g);
  }
  function trebArmD(L) {
    var L0 = TREB.armL0 || 1.2, Dm = TREB.armDmax || 9.0;
    return Dm * 2 * L * L0 / (L * L + L0 * L0);
  }
  function trebShotDist(t) {
    if (TREB.mode === 'angle') {
      var xx = trebX(TREB.angles[t.sel], t.cfg.h);
      return xx == null ? 0 : xx;
    }
    if (TREB.mode === 'arm') {
      return trebArmD(TREB.arms[t.sel]) - TREB.launchBack;
    }
    return TREB.base + t.cfg.m * TREB.tiers[t.sel];
  }

  function trebCycle() {
    if (!TREB) return;
    var t = trebNear();
    if (!t) { trebToast('走到投石机边再按 E'); return; }
    if (t.lit) { trebToast('这台已经打中了'); return; }
    var nbt = TREB.mode === 'angle' ? TREB.angles.length : (TREB.mode === 'arm' ? TREB.arms.length : TREB.tiers.length);
    t.sel = (t.sel + 1) % nbt;
    blip(420 + t.sel * 60, 0.07, 'square', 0.04, 460 + t.sel * 60);
    if (TREB.mode === 'angle') {
      var aa = TREB.angles[t.sel];
      var dd = trebX(aa, t.cfg.h);
      trebToast('出手角 ' + aa + '° · 落点 ' + (dd == null ? '够不到这只筐' : dd.toFixed(1) + ' m'));
    } else if (TREB.mode === 'arm') {
      var LL = TREB.arms[t.sel];
      trebToast('力臂 ' + LL.toFixed(2) + ' m · 预计 ' + (trebShotDist(t) + TREB.launchBack).toFixed(1) + ' m');
      if (t.arm) t.arm.scale.z = 0.62 + LL * 0.16;
    } else {
      var nm = ['近', '中', '远'][t.sel];
      trebToast('挂点拨到「' + nm + '」· 预计 ' + trebShotDist(t).toFixed(1) + ' m');
    }
    post({ type: 'state', phase: phase, score: score });
  }

  function trebFire() {
    if (!TREB) return;
    if (trebFly) { trebToast('上一发还在飞'); return; }
    var t = trebNear();
    if (!t) { trebToast('走到投石机边再按 F'); return; }
    if (t.lit) { trebToast('这台已经打中了，去下一台'); return; }
    var g = TREB.g || 9.8, v, vy, vx, T, D;
    var y0 = TREB.releaseY, hitY = y0;
    if (TREB.mode === 'angle') {
      var th = TREB.angles[t.sel] * Math.PI / 180;
      v = TREB.v0; vy = v * Math.sin(th); vx = v * Math.cos(th);
      hitY = TREB_DECKY + t.cfg.h;
      var dy = y0 - hitY;
      var disc = vy * vy + 2 * g * dy;
      if (disc < 0) { trebToast('这个角度到不了筐口 —— 再仰一点'); return; }
      T = (vy + Math.sqrt(disc)) / g;         /* 下降到筐口那一刻 */
      D = vx * T;
    } else {
      D = Math.max(0.8, trebShotDist(t) - TREB.launchBack);
      v = Math.sqrt(g * D);                   /* 45° 抛射，射程 = v²/g */
      vy = v * Math.SQRT1_2; vx = vy;
      T = 2 * vy / g;
    }
    trebFly = {
      t: t, d: D, D: D, T: T, tt: 0, v: v, vx: vx, vy: vy,
      x0: t.cfg.x, z0: t.cfg.z - TREB.launchBack, y0: y0, hitY: hitY
    };
    trebShots++;
    t.stone.visible = false;
    t.fly.visible = true;
    t.fly.position.set(t.cfg.x, TREB.releaseY, t.cfg.z - TREB.launchBack);
    t.swing = 0.0001;
    sfx('gate');
  }

  function trebStep(dt) {
    if (!TREB) return;
    trebCur = trebNear();
    trebMach.forEach(function (t) {
      if (t.flash && t.flashT > 0) {
        t.flashT = Math.max(0, t.flashT - dt);
        var k2 = t.flashT / 0.60;
        t.flash.material.opacity = k2 * 0.95;
        var sc2 = 1.6 + (1 - k2) * 1.8;
        t.flash.scale.set(sc2, sc2, 1);
      } else if (t.flash) {
        t.flash.material.opacity = 0;
      }
      if (TREB.mode === 'angle') {
        var wa = -TREB.angles[t.sel] * Math.PI / 180;
        if (t.swing > 0) {
          t.swing = Math.min(1, t.swing + dt / 0.18);
          t.pivot.rotation.x = wa - t.swing * 0.22;     /* 出手：臂往前甩一点 */
          if (t.swing >= 1) t.swing = 0.0000001;
        } else {
          t.pivot.rotation.x += (wa - t.pivot.rotation.x) * Math.min(1, dt * 8);
        }
      } else if (t.swing > 0) {
        t.swing = Math.min(1, t.swing + dt / 0.16);
        t.pivot.rotation.x = -0.58 + t.swing * 1.05;   /* 发射：兜上扬、配重砸下（-0.58 → +0.47） */
        if (t.swing >= 1) t.swing = 0.0000001;
      } else {
        t.pivot.rotation.x += (-0.58 - t.pivot.rotation.x) * Math.min(1, dt * 7);
      }
    });
    if (!trebFly) return;
    var F = trebFly;
    F.tt += dt;
    F.t.fly.position.set(F.x0, F.y0 + F.vy * F.tt - 0.5 * (TREB.g || 9.8) * F.tt * F.tt,
      F.z0 - F.vx * F.tt);
    if (F.tt < F.T) return;
    /* 判定：到达靶面/筐口那一刻，水平落点与目标的差（同一 x 线上） */
    var err = Math.abs(F.vx * F.T - F.t.cfg.dist);
    F.t.fly.visible = false;
    F.t.stone.visible = true;
    /* 横梁：球经过梁所在那条线时的高度够不够。低弧会撞，高弧能过 —— 这是 02-A-2 的全部。 */
    var hitBeam = false, yBeam = 99;
    if (F.t.cfg.beam) {
      var tb = (F.t.cfg.dist - F.t.cfg.beam.back) / F.vx;
      yBeam = F.y0 + F.vy * tb - 0.5 * (TREB.g || 9.8) * tb * tb;
      if (yBeam < TREB_DECKY + F.t.cfg.beam.h) hitBeam = true;
    }
    if (hitBeam) {
      blip(150, 0.14, 'sawtooth', 0.05, 110);
      trebToast('擦到横梁了（梁高 ' + F.t.cfg.beam.h.toFixed(2) + ' m）—— 换高弧');
      trebFly = null;
      post({ type: 'state', phase: phase, score: score });
      return;
    }
    if (err <= TREB.hitR) {
      F.t.lit = true;
      F.t.flashT = 0.60;
      sfx('lantern');
      blip(1174, 0.16, 'sine', 0.06, 1568);
      trebToast(TREB.mode === 'angle'
        ? ('空心 · ' + TREB.angles[F.t.sel] + '° 这一档')
        : ('正中靶柱 · ' + F.t.cfg.dist.toFixed(1) + ' m'));
    } else {
      var ahead = F.vx * F.T > F.t.cfg.dist;
      blip(180, 0.12, 'square', 0.05, 130);
      trebToast(TREB.mode === 'angle'
        ? (ahead ? ('投远了 ' + err.toFixed(1) + ' m —— 再平一点') : ('投近了 ' + err.toFixed(1) + ' m —— 再仰一点'))
        : ((ahead ? '打远了 ' : '打近了 ') + err.toFixed(1) + ' m —— 换一档挂点'));
    }
    trebFly = null;
    post({ type: 'state', phase: phase, score: score });
  }

  function trebApply() {
    if (!ISLAND_LAMPS || !ISLAND_LAMPS.length) return;
    var litN = 0;
    ISLAND_LAMPS.forEach(function (lp) {
      var m = null;
      trebMach.forEach(function (t) { if (t.cfg.id === lp.id) m = t; });
      var lit = !!(m && m.lit);
      lampVisual(lp, lit);
      /* 本岛灭灯档单独抬到 0.34（全局 0.26 是给 10 关那种近景定的）：
       * 这一关灯在九根靶柱顶上、离镜头 15 m 开外，0.26 读不出"这里有盏灯"。 */
      if (!lit && lp.glass && lp.glass.material && lp.glass.material.color) {
        lp.glass.material.color.setRGB(0.34, 0.32, 0.29);
      }
      if (lit) litN++;
    });
    score = litN;
  }

  trebBuild();
  window.__trebAll = function () {
    return trebMach.map(function (t) {
      return { id: t.cfg.id, m: t.cfg.m, sel: t.sel, lit: t.lit,
        dist: t.cfg.dist, shot: trebShotDist(t), answer: t.cfg.answer,
        target: t.cfg.target };
    });
  };
  window.__trebSel = function (id, tier) {
    var nS = (TREB.mode === 'angle' ? TREB.angles : (TREB.mode === 'arm' ? TREB.arms : TREB.tiers)).length;
    trebMach.forEach(function (t) { if (t.cfg.id === id) t.sel = Math.max(0, Math.min(nS - 1, tier | 0)); });
    return trebMach.length;
  };
  /* 同步发射：不推飞行帧，直接算结果 —— 验收器一次跑九台不用等动画 */
  window.__trebShot = function (id) {
    var t = null;
    trebMach.forEach(function (x) { if (x.cfg.id === id) t = x; });
    if (!t) return null;
    var d = trebShotDist(t), err = Math.abs(d - t.cfg.dist);
    var beamHit = false;
    if (t.cfg.beam) {
      var th2 = TREB.angles[t.sel] * Math.PI / 180;
      var vx2 = TREB.v0 * Math.cos(th2), vy2 = TREB.v0 * Math.sin(th2);
      var tb2 = (t.cfg.dist - t.cfg.beam.back) / vx2;
      var yb2 = TREB.releaseY + vy2 * tb2 - 0.5 * (TREB.g || 9.8) * tb2 * tb2;
      if (yb2 < TREB_DECKY + t.cfg.beam.h) beamHit = true;
    }
    if (err <= TREB.hitR && !beamHit) t.lit = true;
    trebApply();
    return { id: id, sel: t.sel, shot: d, dist: t.cfg.dist, err: err, lit: t.lit, score: score };
  };
  window.__trebSolve = function () {
    trebMach.forEach(function (t) {
      var best = 0, bd = 1e9;
      if (TREB.mode === 'angle') {
        TREB.angles.forEach(function (a, i) {
          var xx = trebX(a, t.cfg.h);
          var e = xx == null ? 1e9 : Math.abs(xx - t.cfg.dist);
          if (e < bd) { bd = e; best = i; }
        });
      } else if (TREB.mode === 'arm') {
        TREB.arms.forEach(function (L, i) {
          var e = Math.abs(trebArmD(L) - TREB.launchBack - t.cfg.dist);
          if (e < bd) { bd = e; best = i; }
        });
      } else {
        TREB.tiers.forEach(function (r, i) {
          var e = Math.abs(TREB.base + t.cfg.m * r - t.cfg.dist);
          if (e < bd) { bd = e; best = i; }
        });
      }
      t.sel = best;
      if (bd <= TREB.hitR) t.lit = true;
    });
    trebApply();
    post({ type: 'state', phase: phase, score: score });
    return score;
  };

  heatBuild();
  if (HEAT) heatStep(0.016);   /* 建完先跑一帧，否则活塞停在原点、闸也没落位 */
  /* 验收/录制钩子：headless 合成键盘事件不进 keydown，直接调这些。
   * __heatSet(rodId, 盆数) 用来把某一根杆定到指定煤量，拍"胀到位 / 过火顶弯"两种镜头。 */
  window.__heatSet = function (rodId, n) {
    n = Math.max(0, n | 0);
    heatRodM.forEach(function (h) { if (h.cfg.id === rodId) { h.coal = n; heatHot = h; } });
    heatRecalc(); heatStep(0.016);
    return heatRodM.length;
  };
  /* 一次把九根杆定到 n 盆。n=0 要真的清空（旧版清了 coal 但没重算、也没推帧，
   * 验收读回来还是旧值 —— 这条钩子以前是坏的，现在是"设值 + 立刻推一帧"。 */
  window.__heatAll = function (n) {
    n = Math.max(0, n | 0);
    heatRodM.forEach(function (h) { h.coal = n; });
    heatBasket = 0; heatHot = null;
    heatRecalc(); heatStep(0.016);
    post({ type: 'state', phase: phase, score: score });
    return heatRodM.length;
  };
  window.__heatSolve = function () {
    heatRodM.forEach(function (h) { h.coal = h.cfg.roadN; heatHot = h; });
    heatBasket = 0;
    heatRecalc(); heatStep(0.016);
    post({ type: 'state', phase: phase, score: score });
    return heatRodM.length;
  };
  /* 取煤链路的钩子：手上有几盆、三口斗各剩几盆 */
  window.__heatCarry = function () { return { basket: heatBasket, max: HEAT_CARRY_MAX, msg: heatMsgT > 0 ? heatMsg : '' }; };
  window.__heatHoppers = function () {
    return heatHoppers.map(function (h) { return { id: h.id, coal: h.coal, max: h.max }; });
  };
  window.__heatState = function () {
    return heatRodM.map(function (h) { return { id: h.cfg.id, band: h.cfg.band, coal: h.coal, dl: +h.dl.toFixed(3), ok: h.ok, bend: +h.bend.toFixed(2) }; });
  };
  /* 诊断用：灯到底几盏、每盏认的是哪一束、亮没亮、闸开没开。
   * 10 关"中间态零反馈"排查时现场需要这个，没有它只能靠猜。 */
  window.__lampState = function () {
    return {
      lamps: (ISLAND_LAMPS || []).map(function (lp) {
        return { id: lp.id, band: lp.band, lit: !!lp.lit, x: lp.node ? +lp.node.position.x.toFixed(2) : null,
          y: lp.node ? +lp.node.position.y.toFixed(2) : null };
      }),
      gates: heatGateM.map(function (g) { return { id: g.cfg.id, open: !!g.open, lift: +g.lift.toFixed(2) }; }),
      score: score
    };
  };
  function stepMirror(i, dir) {
    if (!REF) return;
    var step = REF.stepDeg || 15;
    mirrorAng[i] = ((mirrorAng[i] + dir * step) % 360 + 360) % 360;
    blip(560 + mirrorAng[i] * 2, 0.07, 'square', 0.05, 720);
  }

  /* 光束生长（D-143）：录片脚本一直在调 __grow，但引擎里这个钩子早没了 ——
   * record-09 直接抛 TypeError。钩子要补回来，而且要有真语义：
   * 光从主灯口"喷出去"，沿折线一路走到尽头，不是整条一眼出现。
   * REF_GROW = 0..1 表示"光已经走了总光路的多少"，正常游玩恒为 1。 */
  var REF_GROW = 1;
  window.__grow = function (k) {
    if (k !== undefined) REF_GROW = Math.max(0, Math.min(1, k));
    return REF_GROW;
  };

  function reflectStep() {
    if (!REF_MESH) reflectBuild();
    var tr = reflectTrace();
    var segs = [];
    for (var i = 0; i < tr.pts.length - 1; i++) segs.push([tr.pts[i], tr.pts[i + 1]]);
    segs.push([tr.pts[tr.pts.length - 1], tr.end]);
    var total = 0, lens = [];
    segs.forEach(function (sg) {
      var L = Math.hypot(sg[1].x - sg[0].x, sg[1].z - sg[0].z);
      lens.push(L); total += L;
    });
    var budget = total * REF_GROW;
    REF_MESH.bands.forEach(function (bm, i) {
      if (i >= segs.length || budget <= 0) { bm.visible = false; return; }
      var sg = segs[i], L = lens[i] || 1e-4;
      var take = Math.min(L, budget);
      budget -= take;
      var t = take / L;
      placeBand(bm, sg[0], { x: sg[0].x + (sg[1].x - sg[0].x) * t, z: sg[0].z + (sg[1].z - sg[0].z) * t });
    });
    /* 拐点与末端只在光确实走到了才亮：growth 没走完时，亮着的拐点就等于剧透。 */
    var reached = 0;
    for (var mi = 0; mi < lens.length; mi++) {
      reached += lens[mi];
      REF_MESH.joints.forEach(function (jm, j) {
        if (j + 1 < tr.pts.length && REF_GROW * total >= reached - 1e-4) {
          jm.position.set(tr.pts[j + 1].x, REF.source.y, tr.pts[j + 1].z);
          jm.visible = true;
        } else if (j + 1 < tr.pts.length) jm.visible = false;
      });
      break;
    }
    if (REF_GROW >= 0.999) {
      REF_MESH.joints.forEach(function (jm, j) {
        if (j + 1 < tr.pts.length) {
          jm.position.set(tr.pts[j + 1].x, REF.source.y, tr.pts[j + 1].z);
          jm.visible = true;
        } else jm.visible = false;
      });
    }
    REF_MESH.endGlow.position.set(tr.end.x, REF.source.y, tr.end.z);
    REF_MESH.endGlow.visible = REF_GROW >= 0.999;
    REF_MESH.mirrors.forEach(function (mm, i) {
      mm.group.visible = mirrorActive[i];
      var phi = REF.mirrors[i].restPhi + mirrorAng[i] * REF_DEG;
      mm.panel.rotation.y = Math.atan2(-Math.sin(phi), Math.cos(phi));
    });
    reflectApply(tr);
    REF_TRACE = tr;
  }
  var rigLevel = 0;                     // levels 的下标，R 键循环
  var haul = null;                      // { pk, t, total } 正在吊的那一箱
  var rigBlock = 0;
  var rigTry = null;       /* 被"拉不动"卡住的那一箱：绳绷直、箱发抖，但离不了台面 */
  var RIG_FREEZE = false;  /* 录片用：冻住 haul.t，箱停在半空拍照（正常游玩永远为 false） */
  var RT_T = 0;            /* 逐帧累加的对局时间：__step 每次重设 now，动画相位必须用这个才连续 */
  var rigRope = null;      /* 动态主绳第一股（07 只有一股；08 起是多股，见 rigRopes） */
  var rigRopes = [];       /* 08 的多股绳：绳的股数 = 力倍率的倒数，股数本身就是知识 */
  var rigSheave = null;    /* 08 的动滑轮块：挂在箱顶，绳从臂端下来绕过它再回臂端 —— 省力的那个轮子要看得见 */
  var rigDrop = null;      /* 泄力坠落：吊到半空换了托不住的绳路 → 绳从滑轮里滑出，箱砸回台面 */
  var rigSlack = 0;        /* 松垂程度 0..1：1 = 绳端从滑轮里掉出来、耷在箱脚边 */
  var rigSlackPk = null;   /* 刚砸下来的那一箱（松垂的绳还挂在它旁边，别一帧就收） */
  var rigSlackHold = 0;    /* 落地后松垂还能看多久 */
  var rigSlackRamp = 0;    /* 松垂的爬升速度（松手时 0→1 要有个过程，不能一帧跳变） */
  var rigArmHold = 0;      /* 换档后的 0.18 s：手臂停在原位，读得出"手在换绳" */
  var rigSlackTail = null; /* 耷下来的那截绳头：只有一截直线，读不出"松" */
  var height = new Int8Array(N * N);   // 0 = water, otherwise blocks stacked from y = 0
  var sandy = new Uint8Array(N * N);
  var solid = new Uint8Array(N * N);   // trees and rocks block movement
  var ISLAND_LAMPS = [];               // 岛上的九盏灯，进 start() 时转成可拾取
  var LAST_MOON = null;                // 最近一帧月盘的位置与半径，供 __skyProbe 读取
  var zone = new Uint8Array(N * N);    // 0 shore 1 slab 2 cliff
  var zoneY = new Float32Array(N * N); // 每格设计顶面 y（玩法尺度）
  var zoneTint = new Array(N * N);     // 每格可选自定义顶面色（zone.tint，写 '#rrggbb' 或 palette 键名）
  var zoneSideTint = new Array(N * N); // 每格可选自定义侧壁色（zone.sideTint）：10° 俯角看到的主要是侧壁
  function pointInPoly(x, z, poly) {
    var inside = false;
    for (var i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      var xi = poly[i][0], zi = poly[i][1], xj = poly[j][0], zj = poly[j][1];
      if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) inside = !inside;
    }
    return inside;
  }
  if (ISLAND) {
    var ZONES = ISLAND.layout.zones, WET = ISLAND.layout.wet;
    var KIND = { shore: 0, slab: 1, cliff: 2 };
    for (var gx = 0; gx < N; gx++) {
      for (var gz = 0; gz < N; gz++) {
        var wx = gx - HALF + 0.5, wz = gz - HALF + 0.5, i0 = gx * N + gz;
        for (var zi = 0; zi < ZONES.length; zi++) {
          var zn = ZONES[zi];
          if (pointInPoly(wx, wz, zn.poly)) {
            height[i0] = Math.max(1, Math.round(zn.y));
            zone[i0] = KIND[zn.kind] || 0;
            zoneY[i0] = zn.y;
            zoneTint[i0] = zn.tint || null;
            zoneSideTint[i0] = zn.sideTint || null;
            solid[i0] = zn.kind === 'cliff' ? 1 : 0;
            if (WET && WET.axis === 'x' && wx < WET.x) sandy[i0] = 1;
          }
        }
      }
    }
  } else {
  for (var gx = 0; gx < N; gx++) {
    for (var gz = 0; gz < N; gz++) {
      var wx = gx - HALF + 0.5, wz = gz - HALF + 0.5;
      var d = Math.sqrt(wx * wx + wz * wz) / HALF;
      var n = fbm(gx * 0.11, gz * 0.11);
      var land = 1 - d + (n - 0.5) * 0.42;
      var i0 = gx * N + gz;
      if (land < 0.07 && d > 0.25) continue;
      var h = 1 + Math.floor(clamp(land, 0, 1) * 3.2 + n * 1.4);
      height[i0] = clamp(h, 1, 5);
      if (land < 0.17 && d > 0.3) { height[i0] = 1; sandy[i0] = 1; }
    }
  }
  }
  /* 孤格修剪（D-84）：1 m 网格里，"只有一格宽"的突出部会把 0.3 m 身位卡死——
   * 四邻只有一个可走格的格子，进去就出不来（实测西礁盘北端一步不动）。
   * 建岛后做两轮：度数 ≤1 且不放灯、不放起点的格子直接填成水。
   * 这是所有 108 关通用的地形卫生，不是给 02 打补丁。 */
  (function pruneSpikes() {
    /* 只在岛显式开启时跑：01 已定版验收，不因为一次通用修被静默改掉地形。 */
    if (!ISLAND || !ISLAND.pruneSpikes) return;
    var keep = {}, i;
    for (i = 0; i < (ISLAND.lamps || []).length; i++) {
      keep[cell((ISLAND.lamps||[])[i].x, (ISLAND.lamps||[])[i].z)] = 1;
    }
    if (ISLAND.start) keep[cell(ISLAND.start[0], ISLAND.start[1])] = 1;
    for (var pass = 0; pass < 3; pass++) {
      var kill = [];
      for (var c = 0; c < N * N; c++) {
        if (!height[c] || solid[c] || keep[c]) continue;
        var cx = Math.floor(c / N), cz = c % N, deg = 0;
        if (cx > 0 && height[c - N]) deg++;
        if (cx < N - 1 && height[c + N]) deg++;
        if (cz > 0 && height[c - 1]) deg++;
        if (cz < N - 1 && height[c + 1]) deg++;
        if (deg <= 1) kill.push(c);
      }
      if (!kill.length) break;
      /* zoneY / zoneTint 必须一起清：只清 height 会留下"有高程、没地块"的幻影格，
       * groundYAt 会把它当真地面读（04 的涉水判定就差点被这种格子骗过去）。 */
      for (i = 0; i < kill.length; i++) {
        height[kill[i]] = 0; zone[kill[i]] = 0;
        zoneY[kill[i]] = 0; zoneTint[kill[i]] = null; zoneSideTint[kill[i]] = null;
      }
    }
  })();

  function cell(x, z) {
    var cx = Math.floor(x + HALF), cz = Math.floor(z + HALF);
    return cx < 0 || cz < 0 || cx >= N || cz >= N ? -1 : cx * N + cz;
  }
  function groundAt(x, z) { var c = cell(x, z); return c < 0 ? 0 : height[c]; }
  /* 连续地面高度（zoneY 才是米制真值，height 是取整后的碰撞层）。
   * rampSlow 要按真实坡度算脚程，所以单列一个入口。 */
  function groundYAt(x, z) { var c = cell(x, z); return c < 0 ? 0 : (zoneY[c] || height[c]); }

  /* 岛自带的"不可穿过"圆形障碍（D-154）：道具默认不参与碰撞（煤斗原来能被走穿），
   * 岛可以在 ISLAND.blockers 里点出几个圆，由 walkable 统一挡掉 —— 默认空数组，
   * 其它岛一点行为都不变。 */
  var BLOCKERS = (ISLAND && ISLAND.blockers) || [];
  function blockedBy(x, z) {
    for (var i = 0; i < BLOCKERS.length; i++) {
      var b = BLOCKERS[i];
      if (Math.hypot(x - b.x, z - b.z) < (b.r || 0.7)) return true;
    }
    return false;
  }
  function walkable(x, z) {
    var c = cell(x, z);
    if (c < 0 || !(height[c] > 0) || solid[c]) return false;
    return !blockedBy(x, z);
  }
  function cellCenter(index) { return { x: Math.floor(index / N) - HALF + 0.5, z: (index % N) - HALF + 0.5 }; }
  function isShore(index) {
    var cx = Math.floor(index / N), cz = index % N;
    if (!height[index]) return false;
    for (var dx = -1; dx <= 1; dx++) for (var dz = -1; dz <= 1; dz++) {
      var x = cx + dx, z = cz + dz;
      if (x < 0 || z < 0 || x >= N || z >= N || !height[x * N + z]) return true;
    }
    return false;
  }

  // Decoration: trees and rocks, never in the middle where the hero starts.
  var trees = [], rocks = [];
  if (!ISLAND) {
    for (var t = 0; t < N * N; t++) {
      if (!height[t] || sandy[t] || isShore(t)) continue;
      var at = cellCenter(t);
      if (Math.abs(at.x) < 3 && Math.abs(at.z) < 3) continue;
      var r = rand();
      if (r < 0.032) { trees.push(t); solid[t] = 1; } else if (r < 0.05) { rocks.push(t); solid[t] = 1; }
    }
  }

  var BOX = new THREE.BoxGeometry(1, 1, 1);
  var dummy = new THREE.Object3D();
  function blockMesh(count, material) {
    var mesh = new THREE.InstancedMesh(BOX, material, Math.max(1, count));
    mesh.count = 0;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    scene.add(mesh);
    return mesh;
  }
  function addBlock(mesh, x, y, z, sx, sy, sz, tint) {
    // 顶面单块给一点尺寸与转角抖动：一格一格的等大方块排成矩阵，近看就是网格纸。
    if (jitBlocks && sx > 0.9 && sy <= 1.01) {
      var j1 = hash2(Math.round(x * 7 + z * 13), 41), j2 = hash2(Math.round(x * 5 - z * 11), 43);
      sx *= 0.975 + j1 * 0.035; sz *= 0.975 + j2 * 0.035;
    }
    dummy.position.set(x, y, z);
    dummy.scale.set(sx, sy, sz);
    dummy.rotation.set(0, 0, 0);
    if (jitBlocks && sx > 0.9) dummy.rotation.y = (hash2(Math.round(x * 3 + z * 17), 47) - 0.5) * 0.05;
    dummy.updateMatrix();
    mesh.setMatrixAt(mesh.count, dummy.matrix);
    mesh.setColorAt(mesh.count, tint);
    mesh.count++;
  }

  var jitBlocks = !!ISLAND;
  var columns = 0, stacked = 0;
  for (var q = 0; q < N * N; q++) if (height[q]) { columns++; stacked += height[q]; }
  var groundTexture = null;
  if (customArt('background')) {
    groundTexture = new THREE.TextureLoader().load(ASSETS.background);
    groundTexture.colorSpace = THREE.SRGBColorSpace;
  }
  var tops = blockMesh(columns, new THREE.MeshLambertMaterial(groundTexture ? { map: groundTexture } : {}));
  var sides = blockMesh(ISLAND ? columns * 9 + 64 : stacked, new THREE.MeshLambertMaterial());
  tops.name = 'tops'; sides.name = 'sides';
  if (ISLAND) tops.userData.cap = columns;
  var tint = new THREE.Color();
  for (var s = 0; s < N * N; s++) {
    if (!height[s]) continue;
    var c0 = cellCenter(s), top = height[s];
    /* 单块明暗差可调（D-85）：默认 ±11% 让台面不至于像塑料，但盐滩这种大片同色的地面上，
     * 一格一档会读成棋盘格。岛可用 ISLAND.cellJitter 收窄，同时叠一层低频噪声，
     * 让明暗按"片"变化而不是按"格"变化。 */
    var amp = (ISLAND && typeof ISLAND.cellJitter === 'number') ? ISLAND.cellJitter : 0.11;
    var jitter = (1 - amp) + hash2(s, 99) * amp * 2;
    if (ISLAND) jitter *= 1 + (valueNoise((s % N) * 0.17, Math.floor(s / N) * 0.17) - 0.5) * 0.16;
    if (ISLAND) {
      var PL = ISLAND.palette;
      var zn = zone[s];
      // 顶面按设计高程落位（zoneY 是米制真值，不再被 round 吃掉 0.38 m）。
      var topY = zoneY[s] || top;
      // 三区各自的顶面色：崖顶最亮、石台干石、礁岸压暗并吃一点湿色。
      // zone.tint 优先：盐堆这类"同一块地上长得不一样的东西"，靠布局层直接指定顶面色。
      var zt = zoneTint[s];
      var cliffCol = (ISLAND.cliffStrata && PL.cliffRock) ? PL.cliffRock : PL.stoneLit;
      var topCol = zt ? (PL[zt] || zt) : (zn === 2 ? cliffCol : zn === 1 ? (sandy[s] ? PL.wet : PL.stoneDry) : PL.stoneDry);
      tint.set(topCol).multiplyScalar(jitter);
      /* 灯火关的地面压暗（D-141）：08/09 的台面在夜里照样按白天的石色出屏，
       * 被月光一抬就是一片米白，整片甲板比灯还亮 —— 灯放再多光也显不出来。
       * deckK 只压地形顶面，不动灯、不动箱子，亮度让位给灯池。 */
      if (ISLAND && ISLAND.deckK) tint.multiplyScalar(ISLAND.deckK);
      // 每格再掺一点冷暖：盐壳是花白的，不是一块均匀的板。
      tint.offsetHSL((hash2(s, 7) - 0.5) * 0.012, 0, (hash2(s, 13) - 0.5) * 0.03);
      if (zn === 2) tint.multiplyScalar(0.94 * ((ISLAND.cliffStrata ? 0.93 + hash2(s, 37) * 0.14 : 1)));
      if (zn === 1 && sandy[s]) tint.multiplyScalar(1.1);   // 湿石提半档，仍读作同一块石头
      if (zn === 0) tint.lerp(tint.clone().set(PL.wet), 0.55); // 礁岸常年吃水
      if (zn === 0) tint.multiplyScalar(0.82);
      // 岸缘棱线：最外一圈地块的顶面与侧壁亮度差太大，47 m 机位读成一条白描边，压一档。
      var nb = [s - 1, s + 1, s - N, s + N];
      var edge = false;
      for (var ni = 0; ni < 4; ni++) { var nv = nb[ni]; if (nv < 0 || nv >= N * N || !height[nv]) { edge = true; break; } }
      if (edge) tint.multiplyScalar(0.955);   // 0.90 太重，岸缘成了一条黑腰带
      addBlock(tops, c0.x, topY - 0.5, c0.z, 1, 1, 1, tint);
      // 侧壁从水下两格起堆到顶面下沿：岛要有吃水厚度，才不是漂在水面的薄片。
      var yFrom = ISLAND ? -3 : 0;   // 水下再压一格，岛才有吃水厚度
      var yTo = ISLAND ? Math.max(yFrom + 1, topY - 1) : topY - 1;
      for (var y = yFrom; y < yTo; y++) {
        var lvl = clamp((y - yFrom) / Math.max(1, yTo - 1 - yFrom), 0, 1);
        var sideScale = (zn === 2 ? 0.66 : 0.58) + lvl * 0.20;   // 崖侧 0.5 在夜里成黑洞，抬到 0.66
        if (y < 0) sideScale *= 0.42;                       // 水下压暗，水色才吃得住
        // 岸缘暗带：侧壁最上两行若有 stoneShade，就用它，岛的边缘才不是一条全亮的直切线。
        // zone.sideTint 优先于这条规则：盐堆这类物件要高堆浅色，不能被岸缘暗带吃掉。
        var sst = zoneSideTint[s];
        var sideBase = sst ? (PL[sst] || sst)
          : ((ISLAND && ISLAND.cliffStrata && zn === 2 && PL.cliffRock) ? PL.cliffRock
             : ((PL.stoneShade && lvl > 0.72) ? PL.stoneShade : PL.stoneDry));
        var sMul = sst ? (0.90 + lvl * 0.10) : sideScale;
        /* 岩层带（D-86）：崖壁侧面对着一整片同色，读成一张米色卡片。按层给明暗带，
         * 底沿再压一档，每块石自己再抖一点——1 m 一层正好是现成的岩层高度，
         * 不需要拆几何。01 已定版，只在岛开了 cliffStrata 时生效。 */
        if ((ISLAND && ISLAND.cliffStrata) && zn === 2) {
          var band = [1.05, 0.93, 0.86, 1.00][((y + 8) % 4)];
          if (y <= 0) band *= 0.80;                       // 贴着水面的底沿压暗
          if (((y + 8) % 4) === 2) band *= 0.96;          // 暗层里再留一道更薄的缝
          sMul *= band * (0.97 + hash2(s, y * 7) * 0.07);
        }
        tint.set(sideBase).multiplyScalar(sMul * (0.94 + hash2(s, y) * 0.12));
        addBlock(sides, c0.x, y + 0.5, c0.z, 1, 1, 1, tint);
      }
    } else {
      if (groundTexture) tint.setRGB(jitter, jitter, jitter);
      else tint.set(sandy[s] ? R.palette.sand : R.palette.grass).multiplyScalar(jitter);
      addBlock(tops, c0.x, top - 0.5, c0.z, 1, 1, 1, tint);
      for (var y = 0; y < top - 1; y++) {
        tint.set(sandy[s] ? R.palette.sand : R.palette.dirt).multiplyScalar((0.75 + y * 0.06) * (0.92 + hash2(s, y) * 0.1));
        addBlock(sides, c0.x, y + 0.5, c0.z, 1, 1, 1, tint);
      }
    }
  }
  tops.instanceMatrix.needsUpdate = sides.instanceMatrix.needsUpdate = true;

  var trunks = null, leaves = null, stones = null;
  if (!ISLAND) {
    trunks = blockMesh(trees.length * 2, new THREE.MeshLambertMaterial());
    leaves = blockMesh(trees.length * 13, new THREE.MeshLambertMaterial());
    stones = blockMesh(rocks.length * 2, new THREE.MeshLambertMaterial());
    var LEAF_TONES = ['#3f7d4a', '#4b8f50', '#356b45', '#5a9a52'];
    trees.forEach(function (index, k) {
      var p = cellCenter(index), base = height[index];
      addBlock(trunks, p.x, base + 0.6, p.z, 0.42, 1.2, 0.42, tint.set('#6b4a32'));
      var tall = 1.3 + (k % 2) * 0.5;
      for (var lx = -1; lx <= 1; lx++) for (var lz = -1; lz <= 1; lz++) {
        if (lx && lz && hash2(index, lx * 3 + lz) < 0.5) continue;
        addBlock(leaves, p.x + lx * 0.62, base + tall + 0.45, p.z + lz * 0.62, 0.66, 0.66, 0.66, tint.set(LEAF_TONES[(k + lx + lz + 4) % 4]));
      }
      addBlock(leaves, p.x, base + tall + 1.05, p.z, 0.7, 0.62, 0.7, tint.set(LEAF_TONES[k % 4]));
    });
    rocks.forEach(function (index, k) {
      var p = cellCenter(index), base = height[index];
      addBlock(stones, p.x, base + 0.3, p.z, 0.8, 0.6, 0.7, tint.set('#8a8f98'));
      if (k % 2) addBlock(stones, p.x + 0.15, base + 0.75, p.z - 0.1, 0.45, 0.35, 0.45, tint.set('#a3a8b0'));
    });
    [trunks, leaves, stones].forEach(function (mesh) { mesh.instanceMatrix.needsUpdate = true; });
  }

  // Water and a darker sea floor beneath it.
  var SEA_R = ISLAND ? 9000 : N * 2.2;   // 900 时盘缘落在地平线下方，露出 90px 天空渐变，成一条比天更亮的假水带   // 岛分支：海要铺到雾外，硬边一出现，月亮就被海吃掉
  /* 岛级水透明度（D-100）：04 靠"退潮能看见水下的路、涨潮把它吞掉"讲浮力，
   * 水不透明就只剩"消失"。默认 0.9 与 01/02/03 一致。 */
  var waterOpacity = (ISLAND && typeof ISLAND.waterOpacity === 'number') ? ISLAND.waterOpacity : 0.9;
  var water = new THREE.Mesh(new THREE.CircleGeometry(SEA_R, 96), new THREE.MeshLambertMaterial({ color: R.palette.water, transparent: true, opacity: waterOpacity }));
  water.rotation.x = -Math.PI / 2;
  water.position.y = WATER_Y;
  water.receiveShadow = true;
  scene.add(water);
  var floor = new THREE.Mesh(new THREE.CircleGeometry(SEA_R, 48), new THREE.MeshBasicMaterial({ color: color(R.palette.water).multiplyScalar(0.35) }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.6;
  scene.add(floor);

  // Lights: a cool sky, a warm low sun, and a hint of fill.
  var FILLS = (ISLAND && typeof ISLAND.fillScale === 'number') ? ISLAND.fillScale : 1;
  scene.add(new THREE.HemisphereLight('#8a8cff', '#4a3428', 0.95 * FILLS));
  var sun = new THREE.DirectionalLight('#ffb27a', 2.5);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.left = sun.shadow.camera.bottom = -22;
  sun.shadow.camera.right = sun.shadow.camera.top = 22;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 80;
  sun.shadow.bias = -0.0008;
  scene.add(sun, sun.target);

  /* ===== 星空（D-117）=====
   * 原来只有 260 颗、同一个亮度、同一个尺寸、半径 180 —— 那不是星空，是"几粒白点"。
   * 真实的夜空有三样东西，缺一样就假：
   *   1) **亮度层级**：亮星、普通星、只能感觉到的一层微光，比例大概 1:4:11；
   *   2) **密度不均**：沿一条倾斜大圆铺一条银河带，天上才有结构；
   *   3) **会动的东西**：卫星。它是唯一能在几分钟里自己横穿天空的光点。
   * 随机数用独立的：绝不动引擎共用的 rand()，否则后面装饰物的随机位置会整体平移。
   */
  var SKY_R = 900;
  var STAR_TEX = radialTexture([
    [0, 'rgba(255,255,255,1)'],
    [0.28, 'rgba(228,238,255,0.55)'],
    [1, 'rgba(180,205,240,0)']
  ]);
  STAR_TEX.generateMipmaps = false;
  STAR_TEX.minFilter = THREE.LinearFilter;
  STAR_TEX.magFilter = THREE.LinearFilter;
  function skyRng(seed) {
    return function () {
      seed |= 0; seed = seed + 0x6D2B79F5 | 0;
      var t = Math.imul(seed ^ seed >>> 15, 1 | seed);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  var starGroup = new THREE.Group();
  scene.add(starGroup);
  var stars = starGroup;
  var starLayers = [];
  function addStarLayer(count, sizePx, baseOpacity, seed, band) {
    var R = skyRng(seed), pos = [], cols = [], col = new THREE.Color();
    var made = 0, guard = 0;
    while (made < count && guard < count * 60) {
      guard++;
      var theta = R() * Math.PI * 2;
      var phi = Math.asin(Math.min(1, 0.03 + Math.pow(R(), 1.9) * 0.95));  // 向低仰角加权：画框只看得见地平线上 9° 这一条
      var dx = Math.cos(theta) * Math.cos(phi), dy = Math.sin(phi), dz = Math.sin(theta) * Math.cos(phi);
      if (band) {
        /* 银河：先球面均匀取点，再按到某个大圆的角距离做高斯筛选。
         * 这样带子是"宽度不均的密集区"，不是一条硬边。 */
        var dd = dx * band[0] + dy * band[1] + dz * band[2];
        if (R() > Math.exp(-(dd * dd) / 0.030)) continue;
      }
      pos.push(dx * SKY_R, dy * SKY_R, dz * SKY_R);
      var warm = R();
      col.setRGB(0.80 + 0.20 * warm, 0.86 + 0.11 * warm, 1.00 - 0.13 * warm);
      cols.push(col.r, col.g, col.b);
      made++;
    }
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    var mat = new THREE.PointsMaterial({
      map: STAR_TEX, size: sizePx, sizeAttenuation: false, fog: false,
      transparent: true, opacity: baseOpacity, vertexColors: true,
      depthWrite: false, blending: THREE.AdditiveBlending
    });
    var pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    pts.renderOrder = -998;
    starGroup.add(pts);
    starLayers.push({ mat: mat, base: baseOpacity, phase: starLayers.length * 2.1 });
    return pts;
  }
  addStarLayer(2600, 2.10, 0.58, 11);      // 微光层：密、几乎只提供"天上有东西"
  addStarLayer(900, 3.20, 0.86, 23);      // 普通星
  addStarLayer(200, 4.60, 1.00, 37);      // 亮星
  addStarLayer(2600, 1.90, 0.46, 53, [0.34, 0.26, 0.90]);   // 银河带

  /* 卫星：一个只会匀速直线走过去的白点，46 秒横穿，之后 58 秒不出现。
   * 它跟星星的区别就是"会动" —— 这一条就够让天空活起来。 */
  var satMesh = new THREE.Sprite(new THREE.SpriteMaterial({
    map: STAR_TEX, color: '#dbe8ff', transparent: true, opacity: 0,
    depthWrite: false, depthTest: false, fog: false
  }));
  satMesh.scale.set(21, 5.2, 1);
  satMesh.renderOrder = -996;
  starGroup.add(satMesh);
  var SAT_T = 18, SAT_PERIOD = 104, SAT_RUN = 46;   // 开局就已在途中，前一分钟内必然横穿一次
  var SAT_AZ0 = -30, SAT_AZ1 = 30, SAT_E0 = 6.5, SAT_E1 = 4.0;
  var satVec = new THREE.Vector3(), satBasis = null, satUp = new THREE.Vector3(0, 1, 0);
  function satDir(k) {
    if (!satBasis) {
      var f = new THREE.Vector3(); camera.getWorldDirection(f); f.y = 0;
      if (f.lengthSq() < 1e-6) f.set(0, 0, -1); f.normalize();
      satBasis = { f: f.clone(), r: new THREE.Vector3().crossVectors(f, satUp).normalize() };
    }
    var az = (SAT_AZ0 + (SAT_AZ1 - SAT_AZ0) * k) * Math.PI / 180;
    var el = (SAT_E0 + (SAT_E1 - SAT_E0) * k) * Math.PI / 180;
    var ce = Math.cos(el);
    return satVec.copy(satBasis.f).multiplyScalar(ce * Math.cos(az))
      .addScaledVector(satBasis.r, ce * Math.sin(az))
      .addScaledVector(satUp, Math.sin(el)).normalize();
  }

  function updateSky(dt, now) {
    /* 闪烁做成三层不同相位 —— 整体同步脉动会读成"屏幕在抖"，不同相位才像星星。 */
    for (var i = 0; i < starLayers.length; i++) {
      var L = starLayers[i];
      L.mat.opacity = L.base * (0.84 + 0.16 * Math.sin(now * 0.0016 + L.phase));
    }
    SAT_T += dt;
    var st = ((SAT_T % SAT_PERIOD) + SAT_PERIOD) % SAT_PERIOD;
    if (st < SAT_RUN) {
      var k = st / SAT_RUN;
      satMesh.position.copy(satDir(k).multiplyScalar(SKY_R * 0.88));
      satMesh.material.opacity = 0.92 * Math.min(1, Math.min(k, 1 - k) * 7);
    } else {
      satMesh.material.opacity = 0;
    }
  }
  var moon = new THREE.Sprite(new THREE.SpriteMaterial({ map: radialTexture([[0, '#fffbe8'], [0.42, '#fff1c2'], [0.5, 'rgba(255,230,170,0.35)'], [1, 'rgba(255,220,150,0)']]), fog: false, depthWrite: false }));
  moon.scale.set(26, 26, 1);
  scene.add(moon);

  // Fireflies drifting over the island.
  var FLY_COUNT = 36, flyGeo = new THREE.BufferGeometry(), flyBase = [];
  for (var f = 0; f < FLY_COUNT; f++) flyBase.push((rand() - 0.5) * N * 0.8, 2 + rand() * 3, (rand() - 0.5) * N * 0.8, rand() * 10);
  flyGeo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(FLY_COUNT * 3), 3));
  var flies = new THREE.Points(flyGeo, new THREE.PointsMaterial({ map: GLOW, color: '#ffe59a', size: 0.22, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  scene.add(flies);

  /* 5. CHARACTERS — voxel models by default, the user's art as sprites. */
  var HERO_BOXES = [
    [-1.2, 1, -1, 1, 2, 1, '#4a2a1a'], [1.2, 1, -1, 1, 2, 1, '#4a2a1a'], [-1.2, 1, 1.2, 1, 2, 1, '#4a2a1a'], [1.2, 1, 1.2, 1, 2, 1, '#4a2a1a'],
    [0, 3, 0, 4, 2.6, 5, '#e8803a'], [0, 3, 2.4, 2.6, 2.2, 0.6, '#b8552f'],
    [0, 6, 2, 3.8, 3.2, 3.4, '#e8803a'], [0, 5.25, 3.95, 2, 1.4, 1, '#c98a63'], [0, 5.7, 4.5, 0.7, 0.55, 0.4, '#2b1a14'],
    [-0.95, 6.55, 3.72, 0.6, 0.8, 0.15, '#22140f'], [0.95, 6.55, 3.72, 0.6, 0.8, 0.15, '#22140f'],
    [-1.25, 8.4, 2, 1.2, 1.6, 0.9, '#e8803a'], [1.25, 8.4, 2, 1.2, 1.6, 0.9, '#e8803a'],
    [-1.25, 8.2, 2.48, 0.6, 1, 0.15, '#f6e7d0'], [1.25, 8.2, 2.48, 0.6, 1, 0.15, '#f6e7d0'],
    [0, 4.65, 0.8, 4.3, 0.9, 4.2, '#c8323c'], [1.5, 3.6, 2.85, 0.9, 1.8, 0.4, '#c8323c'],
    [0, 3.8, -3.2, 1.6, 1.6, 2.6, '#e8803a'], [0, 4.25, -4.8, 1.5, 1.5, 1.1, '#f6e7d0'],
    [-2.6, 3, 1.4, 0.4, 2.4, 0.4, '#5a3a22'], [-2.6, 1.5, 1.4, 1, 1.2, 1, '#ffd27a', true],
    /* D-125 披风：中近景里主角和关卡灯柱同款（竖长块 + 顶上一团暖光），4 m 内被读成"一根会走的灯柱"。
     * 加一件上窄下宽的斗篷，把剪影从"柱"改成"人"：肩披 + 背幅 + 下摆外扩三段，颜色压深一档，
     * 只做轮廓不做焦点，夜里仍是靠随身灯点出边缘。 */
    [0, 7.1, -1.6, 5.0, 1.7, 2.4, '#7a3f22'],
    [0, 4.6, -3.0, 5.2, 3.6, 0.45, '#6d3820'],
    [0, 1.9, -3.3, 6.4, 2.9, 0.5, '#5d2f1b']
  ];
  var ENEMY_BOXES = [
    [-1.5, 0.4, 0, 1.2, 0.8, 1.6, '#2a1830'], [1.5, 0.4, 0, 1.2, 0.8, 1.6, '#2a1830'],
    [0, 3, 0, 5, 4.6, 5, '#3b2448'], [0, 3, 0, 5.4, 1, 5.4, '#4a2d5a'],
    [-1.1, 3.9, 2.55, 1.1, 0.85, 0.2, '#ffd34d', true], [1.1, 3.9, 2.55, 1.1, 0.85, 0.2, '#ffd34d', true],
    [0, 2.4, 2.55, 2.4, 0.45, 0.2, '#ff9f45', true]
  ];
  [[3, 3.8, 0], [-3, 3.8, 0], [0, 3.8, 3], [0, 3.8, -3], [2.2, 5.8, 1.5], [-2.2, 5.8, -1.5], [0, 5.9, 0], [2.6, 1.8, -2.4], [-2.6, 1.8, 2.4], [1.8, 5.6, -2.2]].forEach(function (o) {
    var horizontal = Math.abs(o[0]) > Math.abs(o[2]);
    ENEMY_BOXES.push([o[0], o[1], o[2], horizontal ? 1.6 : 0.55, o[1] > 5 ? 1.6 : 0.55, horizontal ? 0.55 : 1.6, '#6b3e7a']);
    ENEMY_BOXES.push([o[0] * 1.18, o[1] + (o[1] > 5 ? 0.6 : 0), o[2] * 1.18, 0.4, 0.4, 0.4, '#b98ad0']);
  });
  /* 灯座为什么不吃光（D-141）：灯自己的点光就架在 y=0.42，正落在底座 0~0.7 的体块里，
   * 0.3 m 处照度按 1/d² 放大十几倍，Lambert 的底座必然曝成一整块米白 ——
   * 九盏灯排三排，远看是九块白砖，比灯本身还亮（08 成片实测）。
   * 真实灯笼的光是被灯罩挡住、从四周漏出去的，灯座本来就该是暗的。
   * 所以底座单独走 Basic 硬色（第 8 位 true），永远压成暖褐；亮交给灯芯和地面光斑。
   * 灯芯同理（D-141 二次）：#ffd27a 亮度过高，经 ACES 后整块烧成米白 ——
   * 九个灯芯排三排就是九块白盒，读作"九个白盒子"，不读作"火"。压到 #f0952f，
   * 出屏才是暖橙，灯罩的黑褐框也才有得围。 */
  var LANTERN_BOXES = [
    [0, 0.35, 0, 2.4, 0.7, 2.4, '#4a3019', true], [0, 2.2, 0, 1.9, 2.8, 1.9, '#f0952f', true],
    [-1.05, 2.2, -1.05, 0.35, 2.8, 0.35, '#462f1e'], [1.05, 2.2, -1.05, 0.35, 2.8, 0.35, '#462f1e'],
    [-1.05, 2.2, 1.05, 0.35, 2.8, 0.35, '#462f1e'], [1.05, 2.2, 1.05, 0.35, 2.8, 0.35, '#462f1e'],
    [0, 3.9, 0, 2.7, 0.6, 2.7, '#402a1a'], [0, 4.45, 0, 1.2, 0.5, 1.2, '#402a1a'], [0, 4.95, 0, 0.45, 0.5, 0.45, '#c9a24a']
  ];
  var MODEL_HEIGHT = { hero: 9.2, enemy: 6.6, pickup: 5.2 };
  /** Every character's look in one place: the game and the studio's thumbnails both draw from here. */
  var ART = (window.__ART && typeof window.__ART === 'object') ? window.__ART : null;
  var MODELS = {
    hero: (ART && ART.heroBoxes && ART.heroBoxes.length) ? ART.heroBoxes : HERO_BOXES,
    enemy: ENEMY_BOXES, pickup: LANTERN_BOXES
  };
  var spriteTextures = {};
  function spriteTexture(slot) {
    if (!spriteTextures[slot]) {
      var texture = new THREE.TextureLoader().load(ASSETS[slot]);
      texture.colorSpace = THREE.SRGBColorSpace;
      spriteTextures[slot] = texture;
    }
    return spriteTextures[slot];
  }

  /** One character: a body (voxel model or sprite) on a holder that stands on the ground, with a blob shadow. */
  function makeCharacter(slot, size, boxes) {
    var holder = new THREE.Group();
    var body;
    if (customArt(slot)) {
      body = new THREE.Sprite(new THREE.SpriteMaterial({ map: spriteTexture(slot), alphaTest: 0.08 }));
      body.center.set(0.5, 0.02);
      body.scale.set(size * 1.25, size * 1.25, 1);
      body.userData.sprite = true;
    } else if (slot === 'hero' && boxes && boxes.length > 12) {
      /* 主角走骨架版；敌人、灯还是整块合并（数量多、看不清四肢） */
      body = voxelRig(boxes);
      body.scale.setScalar(size / MODEL_HEIGHT[slot]);
    } else {
      body = voxelModel(boxes);
      body.scale.setScalar(size / MODEL_HEIGHT[slot]);
    }
    holder.add(body);
    var shadow = new THREE.Mesh(new THREE.PlaneGeometry(size * 0.9, size * 0.9), new THREE.MeshBasicMaterial({ map: BLOB, transparent: true, depthWrite: false }));
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.03;
    holder.add(shadow);
    holder.userData.body = body;
    scene.add(holder);
    return holder;
  }

  window.__mA=1;
  var hero = { x: 0, z: 0, y: groundAt(0, 0), vx: 0, vz: 0, facing: 0, node: makeCharacter('hero', R.heroSize, MODELS.hero) };
  /* 贴地软影：体素场景没有实时阴影，人被前景岩脊一挡就"悬空"（出片实测 14.0 s 那帧）。
   * 一片跟着脚走的径向渐变，比补阴影贴图便宜，也够用。 */
  var heroShadow = (function () {
    var cv = document.createElement('canvas'); cv.width = cv.height = 128;
    var g2 = cv.getContext('2d');
    var grd = g2.createRadialGradient(64, 64, 4, 64, 64, 62);
    grd.addColorStop(0, 'rgba(0,0,0,0.52)');
    grd.addColorStop(0.5, 'rgba(0,0,0,0.26)');
    grd.addColorStop(1, 'rgba(0,0,0,0)');
    g2.fillStyle = grd; g2.fillRect(0, 0, 128, 128);
    var tex = new THREE.CanvasTexture(cv);
    var m = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 2.1), new THREE.MeshBasicMaterial({
      map: tex, transparent: true, depthWrite: false, opacity: 0.9
    }));
    m.rotation.x = -Math.PI / 2;
    m.renderOrder = 3;
    scene.add(m);
    return m;
  })();
  var heroMode = customArt('hero') ? 'sprite' : 'voxel';
  var bubble = new THREE.Mesh(new THREE.SphereGeometry(R.heroSize * 0.78, 20, 14), new THREE.MeshBasicMaterial({ color: '#9fe8ff', transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending }));
  bubble.position.y = R.heroSize * 0.5;
  bubble.visible = false;
  hero.node.add(bubble); window.__mB=1;

  /* ===== D-64 岛分支：固定九灯 / 两排人群 / 走灯路脊线 / 月路（静态视觉，不接玩法） ===== */
  window.__mC=1;
  if (ISLAND) {
    var IPL = ISLAND.palette; window.__m0 = 1;
    hero.node.visible = true;  // 岛模式是真能玩的，玩家必须看得见自己
    // 岛模式脚程单列：默认 2.6 m/s。模板原本 6.5，照搬到 01 会让三十多米的路 5.6 秒走完，
    // 计时关的紧张感全没了，口播里"两米六一秒"也对不上。每个岛可在 ISLAND.speed 覆盖。
    R.heroSpeed = (typeof ISLAND.speed === 'number') ? ISLAND.speed : 2.6;
    if (ISLAND.start) { hero.x = ISLAND.start[0]; hero.z = ISLAND.start[1]; }
    else if (ISLAND.path && ISLAND.path.length) { hero.x = ISLAND.path[0][0]; hero.z = ISLAND.path[0][1]; }
    hero.y = groundAt(hero.x, hero.z);
    // 随身灯：夜里主角侧影是一团黑，看不出人形也看不出朝向（1080p 出片实测）。
    // 守灯人本来就提灯，给他一盏暖点光 + 自发光灯箱，人和灯的因果关系一起立住。
    (function heroLamp() {
      var core = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.17, 0.13),
        new THREE.MeshBasicMaterial({ color: '#ffc463' }));
      core.position.set(0.30, 0.98, 0.26);
      hero.node.add(core);
      // 原版加了一块 1.5 m 的加法光片做辉光，实际在斜视角下露出一个大方块，
      // 还把胸口打成一片纯白。辉光交给点光自己衰减，不再用面片。
      var pl = new THREE.PointLight('#ffb45e', 1.15, 4.2, 2);
      pl.position.set(0.30, 1.02, 0.30);
      hero.node.add(pl);
      hero.userLamp = pl;
    })(); window.__m05 = 1;
    // 岛侧夜场补光：只抬阴影面，不压顶面——保留块面的三个亮度层。
    var islandFill = new THREE.HemisphereLight('#8fa6c4', '#3c3c44', ((ISLAND && ISLAND.fillK) || 0.72) * FILLS);

  /* 海面反光（rim）。灯火关最容易"闷"的地方：石板全在阴影里，黑成一片，
   * 灯一多反而看不出地面在哪 —— 因为没有第二束光给表面留出形状。
   * 这里从西南海面、接近水平的角度补一盏冷青平行光（不是天光，是天光从海面弹回来的那层），
   * 只给石板和箱体的侧壁留一条冷边，和暖橙灯芯形成冷暖对比，岛体才有厚度。
   * 强度按岛给（rimK），08/09 灯火关 0.32，其余岛不给就不加，老关卡完全不受影响。 */
  /* 火盆点光（D-151）：10 是"热"这一关，全天没有一个灯箱，画面唯一的暖点就是火。
   * glows 只是贴一层光晕（不照亮表面），这一关必须有真点光，否则九根杆全埋在黑里 ——
   * 玩家连"哪根杆在哪"都读不出来，更别说看它变长。
   * 岛给 fireLights=[{x,y,z,tint,power,radius}]，引擎只负责挂灯，不参与玩法。 */
  if (ISLAND && ISLAND.fireLights) {
    ISLAND.fireLights.forEach(function (f) {
      var fl = new THREE.PointLight(f.tint || '#ff9d45', f.power == null ? 1.7 : f.power, f.radius || 7.0, 2);
      fl.position.set(f.x, f.y, f.z);
      scene.add(fl);
    });
  }

  if (ISLAND && ISLAND.rimK) {
    var rimLight = new THREE.DirectionalLight('#5d8fb4', ISLAND.rimK);
    rimLight.position.set(-30, 4, -26);
    var rimTarget = new THREE.Object3D();
    rimTarget.position.set(13, 2, 2);
    scene.add(rimTarget);
    rimLight.target = rimTarget;
    scene.add(rimLight);
  }
   // 环境从暖棕转冷灰：岛体不再一片粉
    scene.add(islandFill); window.__m1 = 1;
    /* 岛侧轮廓光方向可配（D-97 二次）：默认从左后上方擦，01/02 按此定版；
     * 03 的主立面朝镜头（+z），左后光擦不到，整面都是阴面，读作仓库墙——
     * 用 ISLAND.rimFrom 把光源挪到左前上方，让南立面吃一道低角度冷光。 */
    var islandRim = new THREE.DirectionalLight('#8fa8d8', (ISLAND && ISLAND.rimIntensity) || 0.55);
    var RIMF = (ISLAND && ISLAND.rimFrom) || [-14, 8, -16];
    islandRim.position.set(RIMF[0], RIMF[1], RIMF[2]);
    scene.add(islandRim);
    /* 近景补光（D-93）：全景里主角只是一颗豆，切到中近景就是一坨深蓝，
     * 帽檐和肩线全糊在一起。给他一盏跟着走的顶后光，只抬轮廓不抬地面。 */
    var heroKey = new THREE.PointLight('#ffd7a8', 0.85, 6.0, 2); window.__m2 = 1;   // D-125：1.5 时把正面浅色布打成白柱，近景读成灯塔
    scene.add(heroKey);
    /* 轮廓补光：永远在"主角背离机位"的那一侧，冷一点，只负责把他的边从暗底里切出来 */
    var heroRim = new THREE.PointLight('#b4d0ea', 0.95, 2.8, 2);
    scene.add(heroRim);
    window.__heroRim = function (v) { if (v !== undefined) heroRim.intensity = v; return heroRim.intensity; };
    var HKEY = [-0.9, 2.35, -1.0]; window.__m3 = 1;
    window.__heroKey = function (v) { if (v !== undefined) heroKey.intensity = v; return heroKey.intensity; };
    window.__heroKeyPos = function (x, y, z) { if (x !== undefined) { HKEY[0] = x; HKEY[1] = y; HKEY[2] = z; } return HKEY.slice(); };
    /* 曝光（D-141）：1.16 是为 01/02 的剪影关定的，那些岛只有黑白两层，抬曝光才出层次。
     * 08/09 满画面都是暖色块，1.16 会把箱子、台面、灯座一起顶到 ACES 的高光肩，
     * 颜色互相压平、全糊成米白 —— 单独改哪一个色都看不出来（实测改了四轮没反应）。
     * 降到 0.92，中间调落回线性段，箱子、石板、灯芯才重新分得开。 */
    renderer.toneMappingExposure = (ISLAND && ISLAND.expoK) || 1.16;
    // 岛分支的天空：天顶深蓝、地平线抬亮，月盘附近才有"夜"而不是"黑"。
    applySky([[0, '#1e3763'], [0.26, '#24406b'], [0.46, '#2c4a75'], [0.70, IPL.skyBottom], [1, IPL.fog]]);
    flies.visible = !ISLAND;   // 岛模式近景里萤火读成方块，关掉
    ISLAND_LAMPS = (ISLAND.lamps || []).map(function (lp) {
      var node = makeCharacter('pickup', R.pickupSize, MODELS.pickup);
      node.position.set(lp.x, lp.y, lp.z);
      node.scale.setScalar(0.85 / R.pickupSize);
      var glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: GLOW, color: IPL.lamp, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending }));
      glow.scale.set(0.82, 0.82, 1);
      glow.position.y = 0.5;
      node.add(glow);
      // 灯脚下的地面光斑：只有灯晕没有地面光，灯就像贴在画上，石板也不会亮。
      /* D-140：光斑换 PACOOL（0.86 归零）+ 半径抬到 3.5，边缘不再是一张圆贴图。
       * 同时补一张贴地接触阴影 —— 只有光没有影，灯座还是"浮"在石板上。
       * 顺序要紧：阴影 Normal 先压暗地面，光斑 Additive 再叠亮，灯座外一圈才读作"被照亮"；
       * 反过来先光后影，加法叠出来的亮度会被半透明黑压回去，光池直接发灰。 */
      var gY = groundAt(lp.x, lp.z);
      var poolV2 = (ISLAND && (ISLAND.poolV2 || ISLAND.id === '08' || ISLAND.id === '09'));
      var poolSize = poolV2 ? 3.2 : 2.9;
      var contact = null;
      if (poolV2) {
        contact = new THREE.Mesh(new THREE.PlaneGeometry(2.05, 2.05),
          new THREE.MeshBasicMaterial({ map: BLOB, color: 0x000000, transparent: true, opacity: 0.34, depthWrite: false }));
        contact.rotation.x = -Math.PI / 2;
        /* 阴影必须永远在，不跟 lit 走：灯灭了，灯座照样压在地上。
         * 只在点亮时才给阴影，等于告诉观众"只有发光的东西才有重量"。 */
        contact.position.set(lp.x, gY + 0.03, lp.z);
        contact.renderOrder = 1;
        scene.add(contact);
      }
      var pool = new THREE.Mesh(new THREE.PlaneGeometry(poolSize, poolSize),
        new THREE.MeshBasicMaterial({ map: poolV2 ? PACOOL : GLOW, color: IPL.lamp, transparent: true,
          opacity: poolV2 ? 0.22 : 0.42, depthWrite: false, blending: THREE.AdditiveBlending }));
      pool.rotation.x = -Math.PI / 2;
      pool.position.set(lp.x, gY + 0.055, lp.z);
      pool.renderOrder = 2;
      scene.add(pool);
      // 灯在水面的反光：贴着水线的灯会往相机方向拖一道暖色光带，
      // 夜里岸缘的亮度实际上是灯和水反光抬起来的，不是石材抬起来的。
      var streak = null;
      if (gY < WATER_Y + 0.45) {
        streak = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 8.0),
          new THREE.MeshBasicMaterial({ map: GLOW, color: IPL.lamp, transparent: true, opacity: 0.16, depthWrite: false, blending: THREE.AdditiveBlending }));
        streak.rotation.x = -Math.PI / 2;
        streak.position.set(lp.x, WATER_Y + 0.02, lp.z + 4.0);
        scene.add(streak);
      }
      /* D-92 灯的亮/暗要能读出来：未点亮 = 玻璃层不显示、光晕与地面光斑全关；
       * 点亮 = 玻璃亮起、光晕/光斑/水面反光一起开。此前九盏灯开局就全亮，
       * HUD 写"灯 0"但画面九盏都在发光，"点亮"这件事在画面上根本不存在。 */
      var glass = null;
      node.userData.body.traverse(function (o) { if (!glass && o.isMesh && o.material && o.material.isMeshBasicMaterial) glass = o; });
      /* 真实点光（D-101）：贴地光斑只让灯脚一圈发白，照不亮身边的石头，
       * 夜戏的"只有灯是光源"就永远不成立。给每盏灯挂一枚受限距离的点光，
       * 起始强度 0，点亮时才抬起；不开这个开关的岛一个光源都不多。 */
      var pl = null;
      if (ISLAND && ISLAND.lampLight) {
        pl = new THREE.PointLight(IPL.lamp, 0, ISLAND.lampLightRadius || 3.4, 2);
        /* 光要"从灯罩里出来"（D-141）：原来挂在 y=0.42，正压在灯座体块中间，
         * 0.3 m 的近场按 1/d² 放大十几倍，把台面照成一整块米白蛋糕。
         * 抬到灯芯高度 0.95，近场落在灯罩内侧（本来就该被挡住），
         * 洒到台面上的只剩斜上方那一段 —— 台面读作"被照亮"，不再读作"自己发白"。 */
        pl.position.y = 0.95;
        node.add(pl);
      }
      /* 07 的货箱：挂在灯 node 下，灯升多高箱升多高。
       * 静态摆在 scenery 里做不到——吊装时只有灯会飘起来，箱留在台面上，一眼假。 */
      var crate = null;
      if (RIG && RIG.crate) {
        var cr = RIG.crate;
        /* 07 的货箱不走 Lamert 受光：灯自己的点光就在箱顶上方 0.4 m，
         * 一开灯箱面直接曝到米白，三档重量色全糊成一个颜色（成片实测）。
         * 箱色是"这一箱多重"的唯一视觉证据，必须稳定 —— 用 Basic 直出设定色。 */
        crate = new THREE.Mesh(new THREE.BoxGeometry(cr.sx, cr.sy, cr.sz),
          cr.basic ? new THREE.MeshBasicMaterial({ color: new THREE.Color(cr.tints[String(lp.w)] || '#6b5f48') })
                   : new THREE.MeshLambertMaterial({ color: new THREE.Color(cr.tints[String(lp.w)] || '#6b5f48') }));
        crate.position.y = -cr.sy / 2;      /* 灯座原点在底部，箱顶正好顶着灯底 */
        node.add(crate);
        /* 箱盖压边：一圈深色，让木箱在三档颜色之外还有"这是个箱子"的轮廓 */
        var lid = new THREE.Mesh(new THREE.BoxGeometry(cr.sx + 0.05, 0.05, cr.sz + 0.05),
          new THREE.MeshLambertMaterial({ color: 0x241f18 }));
        lid.position.y = -0.022;
        node.add(lid);
      }
      /* w 必须带过来：07 的绳路靠它算拉力，这里漏了副本就等于九箱全 0 N，直吊一路通关（实测 B 那么赢了）。 */
      return { x: lp.x, y: lp.y, z: lp.z, w: lp.w, id: lp.id, side: lp.side, node: node, glow: glow, pool: pool, contact: contact, streak: streak, glass: glass, light: pl, crate: crate, lit: false };
    });
    /* 动态绳（07 单股 / 08 多股）：臂端滑轮 → 当前吊着的箱顶。箱往上走，绳就跟着变短，收绳这件事才看得见。
     * 股数取 levels 里的最大值预建，切到几股就显示几条 —— 多出来的藏起来，不重建几何。 */
    if (RIG && RIG.hook) {
      var ropeMat = new THREE.MeshLambertMaterial({ color: 0xb8a97f });
      var maxStrand = 1;
      (RIG.levels || [1]).forEach(function (L) { if (L > maxStrand) maxStrand = L; });
      for (var rs = 0; rs < maxStrand; rs++) {
        var rm = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 1, 6), ropeMat);
        rm.visible = false;
        scene.add(rm);
        rigRopes.push(rm);
      }
      rigRope = rigRopes[0];
      /* 动滑轮块：两块侧板夹一个轮子，箱顶挂上去的那一头。只有 n≥2 才出现 ——
       * 一股绳是"直接吊"，两股起才叫"绕了一道"，这个块就是那个"绕"的证据。 */
      /* 07 的"道"是绕在吊臂上的，箱顶没有动滑轮块：给它建块只会埋进灯笼里、
       * 露出一片悬空的米色板（实拍验证）。08 的"股"才有那个轮子，岛自己声明。 */
      if (maxStrand >= 2 && RIG.sheave !== false) {
        rigSheave = new THREE.Group();
        /* 两块侧板夹一个轮子。颜色要比货箱亮一档 —— 夜景里深色块贴在深色箱侧等于不存在 */
        /* 一律 Basic：夜里 Lambert 的金属件只剩一片深蓝剪影，贴在箱侧像块补丁（实拍验证）。
         * 与货箱同一个理由 —— 这一件是"看得见才成立"的教具，颜色不能交给光照去赌。 */
        var chk = new THREE.Mesh(new THREE.BoxGeometry(0.40, 0.28, 0.055),
          new THREE.MeshBasicMaterial({ color: 0x8b8266 }));
        chk.position.set(0, 0, 0.078);
        rigSheave.add(chk);
        var chk2 = chk.clone(); chk2.position.z = -0.078; rigSheave.add(chk2);
        var wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.135, 0.135, 0.115, 14),
          new THREE.MeshBasicMaterial({ color: 0xdcc99b }));
        wheel.rotation.z = Math.PI / 2;            /* 轮轴沿 x：正对机位能看到轮盘子 */
        rigSheave.add(wheel);
        /* 轮轴帽：一块深色的轴心，让"这是个轮子"从正面也读得出来 */
        var hub = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 0.135, 8),
          new THREE.MeshBasicMaterial({ color: 0x4a4234 }));
        hub.rotation.z = Math.PI / 2;
        rigSheave.add(hub);
        /* 轮下的挂环：说明"这一箱是挂在轮子下面的"，不是贴在箱侧的装饰 */
        var yoke = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.18, 0.07),
          new THREE.MeshBasicMaterial({ color: 0x6d6551 }));
        yoke.position.y = -0.19;
        rigSheave.add(yoke);
        rigSheave.visible = false;
        scene.add(rigSheave);
      }
    }
    // 走灯路脊线：踏脚石块（与石台同色石干）。
    var pathMesh = blockMesh((ISLAND.path || []).length, new THREE.MeshLambertMaterial({ color: 0xffffff }));
    (ISLAND.path || []).forEach(function (pt, k) {
      tint.set(IPL.stoneDry).multiplyScalar(0.92 + hash2(k, 7) * 0.12);
      var py = (ISLAND.pathY && ISLAND.pathY[k] != null) ? ISLAND.pathY[k] : (ISLAND ? groundAt(pt[0], pt[1]) + 0.09 : 0.55);
      addBlock(pathMesh, pt[0], py, pt[1], 0.7, 0.18, 0.7, tint);
    });
    pathMesh.instanceMatrix.needsUpdate = true;

    if (REF) reflectBuild();

    // 礁岸碎礁：把一整片平礁打散。位置定死（同种子），不随机飘，重出片一致。
    var shoreCells = [];
    for (var sc = 0; sc < N * N; sc++) if (height[sc] && zone[sc] === 0) shoreCells.push(sc);
    var rockMesh = blockMesh(Math.max(1, shoreCells.length * 3), new THREE.MeshLambertMaterial());
    shoreCells.forEach(function (idx, k) {
      var rj = hash2(idx, 31);
      if (!isShore(idx)) return;                   // 只铺水线那一圈，台面内部留干净
      if (rj < 0.45) return;
      var p = cellCenter(idx), base = zoneY[idx] || 0.35;
      var n = 1 + (rj > 0.78 ? 2 : 0);
      for (var ri = 0; ri < n; ri++) {
        var sx = 0.42 + hash2(idx, ri * 7 + 1) * 0.34;
        var sz = 0.42 + hash2(idx, ri * 7 + 3) * 0.34;
        var sy = 0.24 + hash2(idx, ri * 7 + 5) * 0.22;
        tint.set(IPL.stoneDry).multiplyScalar(0.62 + hash2(idx, ri * 11) * 0.3);
        if (ri === 2) tint.lerp(tint.clone().set(IPL.wet), 0.4);
        addBlock(rockMesh, p.x + (hash2(idx, ri * 13 + 2) - 0.5) * 0.6, base + sy * 0.4, p.z + (hash2(idx, ri * 17 + 4) - 0.5) * 0.6, sx, sy, sz, tint);
      }
    });
    rockMesh.instanceMatrix.needsUpdate = true;

    // 吃水暗带：最容易看穿"浮岛"的地方是石与水相交那一圈，压暗它，岛才咬进水里。
    var wetCells = [];
    for (var wc = 0; wc < N * N; wc++) {
      if (!height[wc] || zone[wc] === 2) continue;
      var wcx = Math.floor(wc / N), wcz = wc % N, edge = false;
      for (var dx = -1; dx <= 1 && !edge; dx++) for (var dz = -1; dz <= 1; dz++) {
        var nx = wcx + dx, nz = wcz + dz;
        if (nx < 0 || nz < 0 || nx >= N || nz >= N || !height[nx * N + nz]) { edge = true; break; }
      }
      if (edge) wetCells.push(wc);
    }
    /* 岛级阈值（D-100）：小台地（宽 3–5 格）整块都会落进"边缘一圈"，暗带把顶面全盖住，
     * 顶色永远读不出来。给一个高程上限，高于它的地块不铺吃水带，只留真贴水的岸。
     * 01/02/03 不给这个值，行为与定版一致。 */
    var wetBandMaxY = (ISLAND && typeof ISLAND.wetBandMaxY === 'number') ? ISLAND.wetBandMaxY : Infinity;
    if (isFinite(wetBandMaxY)) wetCells = wetCells.filter(function (idx) { return (zoneY[idx] || 0) <= wetBandMaxY; });
    var wetMesh = blockMesh(Math.max(1, wetCells.length), new THREE.MeshLambertMaterial());
    wetCells.forEach(function (idx) {
      var p = cellCenter(idx);
      tint.set(IPL.stoneDry).multiplyScalar(0.30).lerp(tint.clone().set(IPL.wet), 0.5);
      addBlock(wetMesh, p.x, (zoneY[idx] || 0.35) + 0.03, p.z, 1.02, 0.06, 1.02, tint);
    });
    wetMesh.instanceMatrix.needsUpdate = true;

    /* 植被三件（37-美术设定-v1）：芦苇靠水、盐蓬上干的岸、枯草沿台埂——
       只用一个 InstancedMesh 堆细长方块，108 关通用，不引贴图。 */
    var VEG_REED = ['#3f4d3a', '#475640', '#37452f', '#52604a'];
    var VEG_BUSH = ['#4c5a41', '#56644a', '#414f38'];
    var VEG_DRY = ['#7a6a4d', '#8a7a58', '#6b5d45'];
    var reedMesh = blockMesh(columns * 7 + 96, new THREE.MeshLambertMaterial());
    var bushMesh = blockMesh(columns * 4 + 64, new THREE.MeshLambertMaterial());
    for (var vi = 0; vi < N * N; vi++) {
      if (!height[vi]) continue;
      var vz = zone[vi], vp = cellCenter(vi), vbase = zoneY[vi] || 0.35;
      var vr = hash2(vi, 71);
      if (vz === 0) {
        // 芦苇：只长在水线一圈、成簇，簇间留空，才不像刷子
        if (!isShore(vi) || vr < 0.58) continue;
        // 簇底：压一小块暗绿，芦苇才有根，不像插在台上的签子
        tint.set('#3b4a36').multiplyScalar(0.9 + hash2(vi, 67) * 0.2);
        addBlock(bushMesh, vp.x, vbase + 0.10, vp.z, 0.72, 0.22, 0.64, tint);
        var stalks = 4 + Math.floor(hash2(vi, 73) * 3);
        for (var si = 0; si < stalks; si++) {
          var hh = 0.34 + hash2(vi, si * 5 + 1) * 0.42;
          var ox = (hash2(vi, si * 7 + 2) - 0.5) * 0.78;
          var oz = (hash2(vi, si * 11 + 3) - 0.5) * 0.78;
          tint.set(VEG_REED[(vi + si) % 4]).multiplyScalar(0.85 + hash2(vi, si * 13) * 0.3);
          addBlock(reedMesh, vp.x + ox, vbase + hh * 0.5, vp.z + oz, 0.07, hh, 0.07, tint);
        }
      } else if (vz === 1) {
        // 盐蓬：干岸上稀疏一丛，压得低，贴着地看才像盐田边的矮灌
        if (sandy[vi] || vr < 0.86) continue;
        var clumps = 2 + Math.floor(hash2(vi, 79) * 2);
        for (var ci = 0; ci < clumps; ci++) {
          var bs = 0.18 + hash2(vi, ci * 3 + 5) * 0.16;
          tint.set(VEG_BUSH[(vi + ci) % 3]).multiplyScalar(0.9 + hash2(vi, ci * 7) * 0.25);
          addBlock(bushMesh, vp.x + (hash2(vi, ci * 9 + 1) - 0.5) * 0.5, vbase + bs * 0.5,
            vp.z + (hash2(vi, ci * 13 + 4) - 0.5) * 0.5, bs * 1.6, bs, bs * 1.6, tint);
        }
      } else if (vz === 2 && vr > 0.78) {
        // 崖顶枯草：几根贴地的短茬，给硬边做一点毛口
        for (var di = 0; di < 3; di++) {
          var dh = 0.14 + hash2(vi, di * 5 + 2) * 0.16;
          tint.set(VEG_DRY[(vi + di) % 3]);
          addBlock(bushMesh, vp.x + (hash2(vi, di * 11 + 3) - 0.5) * 0.6, vbase + dh * 0.5,
            vp.z + (hash2(vi, di * 17 + 6) - 0.5) * 0.6, 0.05, dh, 0.05, tint);
        }
      }
    }
    reedMesh.instanceMatrix.needsUpdate = true;
    bushMesh.instanceMatrix.needsUpdate = true;

    /* 美术注入点：远岸剪影、构筑道具等由 src/game.art.js 实现，引擎只提供场景与工具。 */
    if (ART && typeof ART.island === 'function') {
      try {
        ART.island({
          THREE: THREE, scene: scene, island: ISLAND, palette: IPL,
          blockMesh: blockMesh, addBlock: addBlock, tint: tint, hash2: hash2,
          N: N, height: height, zone: zone, zoneY: zoneY, cellCenter: cellCenter,
          waterY: WATER_Y, moon: moon, camera: camera
        });
      } catch (e) { reportError('ART.island failed: ' + (e && e.message || e)); }
    }

    // 暗色守灯人（体素人形，非狐狸）：深蓝/炭灰/暗赭，夜里剪影为主。
    var HUMAN = [
      [-0.55, 0.9, 0, 0.95, 1.8, 1.0, '#1c1f26'], [0.55, 0.9, 0, 0.95, 1.8, 1.0, '#1c1f26'],
      [0, 3.4, 0, 2.6, 3.0, 1.7, '#3b4354'], [0, 2.3, 0, 2.7, 0.6, 1.8, '#3a3128'],
      [-1.65, 3.6, 0, 0.75, 2.4, 0.95, '#262b36'], [1.65, 3.6, 0, 0.75, 2.4, 0.95, '#262b36'],
      [0, 6.6, 0, 1.9, 1.9, 1.8, '#4a4238'], [0, 7.6, 0, 2.0, 0.65, 1.9, '#16181d']
    ];
    var HUMAN_H = 8.3;
    var COATS = ['#63718e', '#57614a', '#7a6a52'];   // 原来 #3b4354 一档在夜里成黑块，抬亮两档
    /* 夜里远处的人群不该是一件件彩衣（D-85）：01 的近景人群要能看清衣色，02 崖顶这群
     * 离机位十几米，只能读成剪影，亮色反而变成一排"蓝绿方盒"。岛用 crowdDark 切暗色。 */
    if (ISLAND && ISLAND.crowdDark) COATS = ['#20252f', '#242a33', '#1b202a'];
    /* 小道具层（D-82）：1 m 体素网格画不出石头、木桩、盐袋这种小东西——
     * 一格一立方，最小也是 1 m 的箱子。这里单开一处 InstancedMesh，尺寸/转角任意，
     * 只画不碰（不进 height/solid），专供岸上撒碎石、桩子、盐袋、浮标。
     * ISLAND.props = [{ x, z, y, sx, sy, sz, ry, tint }] */
    var PROPS = (ISLAND.props || []);
    if (PROPS.length) {
      var propMat = new THREE.MeshLambertMaterial();
      var propMesh = new THREE.InstancedMesh(BOX, propMat, PROPS.length);
      propMesh.castShadow = true; propMesh.receiveShadow = true;
      var pcol = new THREE.Color();
      PROPS.forEach(function (pp, pi) {
        var ox = pp.x, oy = (pp.y == null ? groundAt(pp.x, pp.z) : pp.y) + (pp.sy || 0.3) * 0.5;
        dummy.position.set(ox, oy, pp.z);
        dummy.scale.set(pp.sx || 0.4, pp.sy || 0.3, pp.sz || 0.4);
        dummy.rotation.set(pp.rx || 0, pp.ry || 0, pp.rz || 0);
        dummy.updateMatrix();
        propMesh.setMatrixAt(pi, dummy.matrix);
        pcol.set(pp.tint || '#6f6858');
        /* 装饰物亮度要服从灯火（D-142）：碎石、木片、货架矮架各自带着白天色，
         * 在夜里是一片一片的亮块，把地面切成棋盘 —— 而这一关的光只该从灯来。
         * propK 只压 props，不动箱子、不动灯。 */
        if (ISLAND && ISLAND.propK) pcol.multiplyScalar(ISLAND.propK);
        propMesh.setColorAt(pi, pcol);
      });
      propMesh.instanceMatrix.needsUpdate = true;
      if (propMesh.instanceColor) propMesh.instanceColor.needsUpdate = true;
      propMesh.computeBoundingSphere();
      scene.add(propMesh);
    }

    /* 远景剪影层（D-108）：岛外的山、灯塔、渔船、渔桩。
     * 这一层只管纵深，不管被照亮 —— 所以写死颜色、走 MeshBasicMaterial，
     * 靠 scene.fog 的自然衰减做大气透视。一旦让远景参与光照，远处方块会随光照
     * 忽明忽暗，读成"悬在海面上的灰盒"（D-103 否决的是不合格的远景，不是纵深本身）。
     * ISLAND.scenery = [{ x, y, z, sx, sy, sz, ry, tint }]
     *   y 是块中心的绝对高度。凡"长在海里"的东西，底部必须沉到水面以下，
     *   否则没有水线交接，就是那块灰盒。 */
    /* 海鸥（D-109）：夜景里唯一会动的东西。静止的海鸥体素就是几个脏点，
     * 比不画更糟 —— 所以要么动，要么不做。不做扇翅：1 m 体素扇翅反而像抽搐，
     * 只做绕岛盘旋 + 轻微侧倾，读成"远处有几只鸟在飞"就够。 */
    /* —— 岛外自动层（D-120）——
     * 02/03/04 从来没手工布过岛外，玩家看到的是"岛浮在一片空水里"。
     * 同一个毛病不该一关一关手改：给 ISLAND.outer 参数，这里按参数生成。
     *   outer: { seed, channel:[dx,dz], reefs, buoys, farLights, gulls }
     * 岛的包围盒从地形栅格量出来，不靠手写中心点。 */
    if (ISLAND.outer) {
      var O = ISLAND.outer, OR = skyRng(O.seed || 7);
      var ws = (ISLAND.layout && ISLAND.layout.worldSize) || 36;
      var bx0 = 1e9, bx1 = -1e9, bz0 = 1e9, bz1 = -1e9;
      for (var qx = 1; qx < ws; qx += 1) {
        for (var qz = 1; qz < ws; qz += 1) {
          if (!walkable(qx, qz)) continue;
          if (qx < bx0) bx0 = qx; if (qx > bx1) bx1 = qx;
          if (qz < bz0) bz0 = qz; if (qz > bz1) bz1 = qz;
        }
      }
      if (bx1 > bx0) {
        var ocx = (bx0 + bx1) / 2, ocz = (bz0 + bz1) / 2;
        var orad = Math.max(bx1 - bx0, bz1 - bz0) / 2;
        var ch = O.channel || [0.75, -0.66], chl = Math.hypot(ch[0], ch[1]) || 1;
        var cdx = ch[0] / chl, cdz = ch[1] / chl;
        var REEF_T = ['#101a23', '#141f29', '#0e1720', '#172430', '#121d27'];

        ISLAND.scenery = ISLAND.scenery || [];
        var camOff = (ISLAND.camera && ISLAND.camera.offset) || [0, 8, 20];
        var cmDir = Math.hypot(camOff[0], camOff[2]) || 1;
        var ndx = camOff[0] / cmDir, ndz = camOff[2] / cmDir;   // 机位所在方向 = 画面近侧
        var nReef = O.reefs == null ? 7 : O.reefs;
        for (var i = 0; i < nReef; i++) {
          var ang = (i / nReef) * Math.PI * 2 + OR() * 0.55;
          var cx0 = Math.cos(ang), cz0 = Math.sin(ang);
          if (cx0 * cdx + cz0 * cdz > 0.55) ang += 0.9;        // 别把浮标线堵住
          if (Math.cos(ang) * ndx + Math.sin(ang) * ndz > 0.12) continue;  // 别摆到镜头跟前
          var rr = Math.max(orad * (1.9 + OR() * 0.9), cmDir * (1.15 + OR() * 0.45));
          var rw = 0.85 + OR() * 0.7, rd = 0.7 + OR() * 0.55;
          var rx = ocx + Math.cos(ang) * rr, rz = ocz + Math.sin(ang) * rr;
          var tc = REEF_T[i % REEF_T.length];
          var h = 0.55 + OR() * 0.35;
          var jx = (OR() - 0.5) * 0.7, jz = (OR() - 0.5) * 0.7;
          ISLAND.scenery.push({ x: rx, y: -0.45, z: rz, sx: rw * 2.4, sy: 1.5, sz: rd * 2.3,
                                tint: tc, ry: OR() * 3 });                                  // 底：全在水下
          ISLAND.scenery.push({ x: rx + jx * 0.3, y: h * 0.35, z: rz + jz * 0.3,
                                sx: rw * 1.7, sy: 0.9 + h * 0.5, sz: rd * 1.6,
                                tint: tc, ry: OR() * 3, rx: (OR() - 0.5) * 0.16, rz: (OR() - 0.5) * 0.16 });  // 腰
          ISLAND.scenery.push({ x: rx + jx, y: h * 0.72, z: rz + jz,
                                sx: rw * 0.78, sy: 0.55 + h * 0.4, sz: rd * 0.8,
                                tint: tc, ry: OR() * 3, rx: (OR() - 0.5) * 0.42, rz: (OR() - 0.5) * 0.42 });  // 尖
        }

        /* 航道：一排红灯，把"有人夜里在水上走"这条线画出来 */
        ISLAND.glows = ISLAND.glows || [];
        var nBuoy = O.buoys == null ? 7 : O.buoys;
        for (var b = 0; b < nBuoy; b++) {
          var t = b / Math.max(1, nBuoy - 1);
          var bd = orad * (2.6 + t * 2.8);
          var bxp = ocx + cdx * bd, bzp = ocz + cdz * bd;
          ISLAND.scenery.push({ x: bxp, y: 0.06, z: bzp, sx: 0.42, sy: 0.32, sz: 0.42, tint: '#16130f' });
          ISLAND.glows.push({ x: bxp, y: 0.92 - 0.14 * t, z: bzp, size: 0.56 - 0.18 * t,
                              tint: '#ff6a48', opacity: 0.86 - 0.26 * t });
        }

        /* 远处别的岛的灯：守灯人一夜要跑十二座，这是还没去的那几座 */
        var nFar = O.farLights == null ? 3 : O.farLights;
        for (var f = 0; f < nFar; f++) {
          var fa = (-0.9 + f * 0.62) + OR() * 0.2;
          var fd = orad * (5.0 + OR() * 2.4);
          ISLAND.glows.push({ x: ocx + Math.cos(fa) * fd, y: 0.9 + OR() * 0.8, z: ocz + Math.sin(fa) * fd,
                              size: 0.85 + OR() * 0.4, tint: '#ffc06a', opacity: 0.5 + OR() * 0.18 });
        }

        /* 一条正在走的船：有船，"航道"才有人用 */
        if (O.boat !== false) {
          var vAz = Math.atan2(-ndz, -ndx);                // 视线方向（岛 → 画外）
          var bAngT = (O.boat && O.boat.ang);
          if (bAngT == null) bAngT = vAz + 0.62;           // 岛后偏 35°：偏出轮廓又不进镜头背后
          if (Math.cos(bAngT) * cdx + Math.sin(bAngT) * cdz > 0.55) bAngT = vAz - 0.62;
          /* 距离要夹在"读得出是船"的区间里：太近压岛、太远只剩一根杆。 */
          var bDist = (O.boat && O.boat.dist) || Math.min(Math.max(cmDir * 1.05, orad * 1.9), 46);
          var bxp2 = ocx + Math.cos(bAngT) * bDist, bzp2 = ocz + Math.sin(bAngT) * bDist;
          var bRy = bAngT + Math.PI / 2 + 0.22;                 // 船身横着走，偏一点才有体积
          var bS = 1;                                            // 真实尺寸：近的才读得出是船
          /* 船长 6.2 m、宽 1.35 —— 短粗的船体在这个俯角下永远是"一个方块"。
           * 舷边加亮、船头收尖、桅灯放低到 3.1，才读得成一条船。 */
          var bC = Math.cos(bRy), bN = Math.sin(bRy);
          ISLAND.scenery.push({ x: bxp2, y: 0.26, z: bzp2, sx: 6.2 * bS, sy: 0.72 * bS, sz: 1.35 * bS,
                                tint: '#182430', ry: bRy });
          ISLAND.scenery.push({ x: bxp2, y: 0.66 * bS, z: bzp2, sx: 6.0 * bS, sy: 0.13 * bS, sz: 1.28 * bS,
                                tint: '#3a4b58', ry: bRy });
          ISLAND.scenery.push({ x: bxp2 + bC * 3.35 * bS, y: 0.44 * bS, z: bzp2 - bN * 3.35 * bS,
                                sx: 1.0 * bS, sy: 0.60 * bS, sz: 1.0 * bS, tint: '#1b2731', ry: bRy });   // 船头收尖
          ISLAND.scenery.push({ x: bxp2 - bC * 0.9 * bS, y: 1.05 * bS, z: bzp2 + bN * 0.9 * bS,
                                sx: 1.3 * bS, sy: 0.72 * bS, sz: 1.05 * bS, tint: '#212e39', ry: bRy });  // 舱
          ISLAND.scenery.push({ x: bxp2, y: 2.30 * bS, z: bzp2, sx: 0.09 * bS, sy: 3.5 * bS, sz: 0.09 * bS,
                                tint: '#141c26', ry: bRy });                                            // 桅
          ISLAND.scenery.push({ x: bxp2, y: 2.45 * bS, z: bzp2, sx: 2.4 * bS, sy: 0.26 * bS, sz: 0.24 * bS,
                                tint: '#1b2833', ry: bRy });                                            // 卷起的帆
          ISLAND.glows.push({ x: bxp2, y: 3.15 * bS, z: bzp2, size: 1.05 * Math.max(0.7, bS),
                              tint: '#ffc27a', opacity: 0.92 });                                        // 桅灯
          ISLAND.glows.push({ x: bxp2 + bC * 3.3 * bS, y: 0.75 * bS, z: bzp2 - bN * 3.3 * bS,
                              size: 0.55 * Math.max(0.7, bS), tint: '#ffb069', opacity: 0.72 });         // 船头灯
        }

        ISLAND.shimmer = ISLAND.shimmer || [];
        for (var s = 0; s < 6; s++) {
          var sa = OR() * Math.PI * 2, sd = orad * (1.5 + OR() * 1.6);
          ISLAND.shimmer.push({ x: ocx + Math.cos(sa) * sd, z: ocz + Math.sin(sa) * sd,
                                w: 12 + OR() * 9, l: 0.9 + OR() * 0.7, opacity: 0.14 + OR() * 0.08 });
        }

        ISLAND.gulls = ISLAND.gulls || [];
        for (var gg = 0; gg < (O.gulls == null ? 2 : O.gulls); gg++) {
          ISLAND.gulls.push({ cx: ocx, cz: ocz, r: 8 + gg * 2.2, y: 5.2 + gg * 0.7,
                              speed: 0.22 + gg * 0.05, bob: 0.3, t0: gg * 2.6, tint: '#1c2836' });
        }
      }
    }

    var GULL_RIG = [];
    var GULLS = (ISLAND.gulls || []);
    GULLS.forEach(function (gv) {
      var gm = new THREE.MeshBasicMaterial({ color: gv.tint || '#1c2836', fog: false });
      var grp = new THREE.Group();
      var gb = new THREE.Mesh(BOX, gm); gb.scale.set(0.17, 0.13, 0.62); grp.add(gb);
      /* 后掠翼：绕 Y 轴各偏 0.55 rad，并上翘 0.18 rad。
       * 垂直伸出的翅膀在俯视里就是一个"+"，后掠之后才是鸟。 */
      var gl = new THREE.Mesh(BOX, gm);
      gl.position.set(-0.315, 0.06, -0.04); gl.rotation.set(0, 0.55, 0.18);
      gl.scale.set(0.62, 0.055, 0.20); grp.add(gl);
      var gr = new THREE.Mesh(BOX, gm);
      gr.position.set( 0.315, 0.06, -0.04); gr.rotation.set(0, -0.55, -0.18);
      gr.scale.set(0.62, 0.055, 0.20); grp.add(gr);
      grp.position.set(gv.cx, gv.y || 7, gv.cz);
      scene.add(grp);
      GULL_RIG.push({ node: grp, cfg: gv, t: gv.t0 || 0 });
    });

    var SCEN = (ISLAND.scenery || []);
    /* 分两组：近景（灯塔、船）吃雾，远景山脊（far: true）不吃雾。
     * 雾 far ≈ camDist×3 ≈ 70 m，而远山在 160~220 m 外 —— 吃雾就被吃成天空色，等于没放。
     * 远景的"空气衰减"改为手写颜色：直接把山色定成它在这么远的距离上应该呈现的淡度。 */
    [[SCEN.filter(function (q) { return !q.far; }), true],
     [SCEN.filter(function (q) { return !!q.far; }), false]].forEach(function (grp) {
      var list = grp[0];
      if (!list.length) return;
      var mat = new THREE.MeshBasicMaterial();
      if (!grp[1]) { mat.fog = false; mat.depthWrite = true; }
      var m = new THREE.InstancedMesh(BOX, mat, list.length);
      m.castShadow = false; m.receiveShadow = false; m.frustumCulled = false;
      m.name = grp[1] ? 'scenery' : 'sceneryFar';
      var col = new THREE.Color();
      list.forEach(function (ss, si) {
        dummy.position.set(ss.x, ss.y, ss.z);
        dummy.scale.set(ss.sx, ss.sy, ss.sz);
        dummy.rotation.set(ss.rx || 0, ss.ry || 0, ss.rz || 0);
        dummy.updateMatrix();
        m.setMatrixAt(si, dummy.matrix);
        col.set(ss.tint || '#101c2c');
        m.setColorAt(si, col);
      });
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
      m.computeBoundingSphere();
      scene.add(m);
    });

    /* 远处灯火（D-111）：海里"有人"的唯一证据是光，不是形状。
     * 六版远景实体得出的结论 —— 夜景里光点永远读得出来，方块永远读不出来。
     * 这一层用 Sprite + 加法混合，不吃雾，任意距离都亮。
     * ISLAND.glows = [{ x, y, z, size, tint, opacity }]
     *   size 是世界尺寸（米）。远处岛灯给 1.5~2.5、浮标给 0.6~0.8、
     *   光晕给实际光源的 2~3 倍，别按像素想。 */
    /* 水面碎光（D-112）：空海面摆什么都是孤零零一块，
     * 真正把它填满的是水自己 —— 月光被水推成一条条横亮带。
     * ISLAND.shimmer = [{ x, z, w, l, tint, opacity }]，平铺在 y = WATER_Y + 0.02。
     * 吃雾，所以远处的会自然化掉，不需要手动分级。 */
    (ISLAND.shimmer || []).forEach(function (sp) {
      var shm = new THREE.MeshBasicMaterial({
        map: GLOW,
        color: new THREE.Color(sp.tint || '#cfe0f4'),
        transparent: true,
        opacity: sp.opacity == null ? 0.13 : sp.opacity,
        depthWrite: false,
        blending: THREE.AdditiveBlending
      });
      var shMesh = new THREE.Mesh(new THREE.PlaneGeometry(sp.w || 9, sp.l || 1.1), shm);
      shMesh.rotation.x = -Math.PI / 2;
      shMesh.position.set(sp.x, WATER_Y + 0.02, sp.z);
      shMesh.renderOrder = 2;
      scene.add(shMesh);
    });

    var GLOWS = (ISLAND.glows || []);
    GLOWS.forEach(function (gp) {
      var gm = new THREE.SpriteMaterial({
        map: GLOW,
        color: new THREE.Color(gp.tint || '#ffcb70'),
        transparent: true,
        opacity: gp.opacity == null ? 0.85 : gp.opacity,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        fog: false
      });
      var gsp = new THREE.Sprite(gm);
      gsp.position.set(gp.x, gp.y, gp.z);
      gsp.scale.setScalar(gp.size || 1.4);
      gsp.name = 'glow';
      scene.add(gsp);
    });

    (ISLAND.crowd || []).forEach(function (sp, idx) {
      var coat = COATS[idx % 3];
      var boxes = HUMAN.map(function (b, bi) {
        if (bi === 2 || bi === 4 || bi === 5) return [b[0], b[1], b[2], b[3], b[4], b[5], coat];
        return b.slice();
      });
      var body = voxelModel(boxes);
      var hgt = 1.6 + hash2(idx, 3) * 0.15; // 1.60–1.75 m
      body.scale.setScalar(hgt / HUMAN_H);
      var g = new THREE.Group();
      g.add(body);
      g.position.set(sp.x, 1.88, sp.z);
      body.rotation.y = sp.yaw || 0;
      scene.add(g);
    });

    // 水面月路：从月盘下方铺到岸前，分段加法混合。
    var moonPathN = 8;
    var moonPath = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ map: GLOW, color: '#e6eeff', transparent: true, opacity: 0.26, depthWrite: false, blending: THREE.AdditiveBlending }), moonPathN);
    moonPath.count = 0;
    for (var mi = 0; mi < moonPathN; mi++) {
      var t = mi / (moonPathN - 1);
      var mx = 5.2 - t * 2.2, mz = 1.4 + t * 5.0;
      var mw = 4.2 - t * 2.0;
      dummy.position.set(mx, WATER_Y + 0.02, mz);
      dummy.rotation.set(-Math.PI / 2, 0, 0);
      dummy.scale.set(mw, mw * 0.5, 1);
      dummy.updateMatrix();
      moonPath.setMatrixAt(moonPath.count, dummy.matrix);
      moonPath.count++;
    }
    moonPath.instanceMatrix.needsUpdate = true;
    scene.add(moonPath);
  }

  var enemies = [], pickups = [];

  // Pickup burst particles, pooled.
  var SPARKS = 72, sparks = [];
  var sparkMesh = new THREE.InstancedMesh(BOX, new THREE.MeshBasicMaterial({ color: R.palette.accent }), SPARKS);
  sparkMesh.frustumCulled = false;
  /* 出片开关（D-93）：近景里 0.16 m 的提示粒子会糊成一团黄花，特写时关掉。 */
  window.__sparks = function (v) { if (v !== undefined) sparkMesh.visible = !!v; return sparkMesh.visible; };
  for (var sp = 0; sp < SPARKS; sp++) { sparks.push({ life: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 }); }
  scene.add(sparkMesh);
  function burst(x, y, z) {
    var made = 0;
    for (var i = 0; i < SPARKS && made < 16; i++) {
      var p = sparks[i];
      if (p.life > 0) continue;
      var a = Math.random() * Math.PI * 2, up = 2 + Math.random() * 3;
      p.life = 0.6 + Math.random() * 0.4; p.x = x; p.y = y; p.z = z;
      p.vx = Math.cos(a) * (1 + Math.random() * 2); p.vz = Math.sin(a) * (1 + Math.random() * 2); p.vy = up;
      made++;
    }
  }

  /* 6. AUDIO — tiny synthesized blips, started on the first gesture. */
  var audio = null, muted = false;
  /* 音效出口：引擎只管"发生了什么"，具体出什么声由 src/game.audio.js 决定（window.__SFX）。 */
  function sfx(name) {
    if (muted) return;
    try { if (window.__SFX) window.__SFX(name); } catch (e) { /* audio is optional */ }
  }
  function blip(freq, duration, type, volume, slideTo) {
    if (muted) return;
    try {
      if (!audio) audio = new (window.AudioContext || window.webkitAudioContext)();
      var now = audio.currentTime, osc = audio.createOscillator(), gain = audio.createGain();
      osc.type = type || 'sine';
      osc.frequency.setValueAtTime(freq, now);
      if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, now + duration);
      gain.gain.setValueAtTime(volume || 0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      osc.connect(gain).connect(audio.destination);
      osc.start(now);
      osc.stop(now + duration + 0.02);
    } catch (e) { /* audio is optional */ }
  }

  /* 7. HUD —— 共享模块（gameAi/shared/ui/hud.js，两条夜岛线同一份实现）。
     引擎只干三件事：按 index.json 的界面契约拼 spec、把引擎真值喂进去、
     再补三样共享模块没有的：右上角计时块（共享模块只有读数列与目标带）、
     心数与护罩、拖拽摇杆。样式与文案全从 spec 进，模块自己不认「潮位」这类词。 */
  function el(tag, css, parent) {
    var node = document.createElement(tag);
    node.style.cssText = css;
    (parent || document.body).appendChild(node);
    return node;
  }
  /* 界面契约：build.mjs 把当前岛那一条注入 window.ISLAND_UI。 */
  var UI = window.ISLAND_UI || null;
  var ISLAND_TIMEOUT = (ISLAND && ISLAND.layout && ISLAND.layout.timeout) || R.duration;
  var LAMP_TOTAL = (ISLAND && ISLAND.lamps && ISLAND.lamps.length) || 9;
  var walked = 0;
  var _lastW = null;
  var PARAMS = new URLSearchParams(location.search);
  /* 标题卡时长（出片/QA 按参数拍）。D-160：原 1300 ms 时，一段两句的规则还没读到
   * 「按 E 换挂点」就淡出了 —— 第 11 关实测玩家进场后站着不动，就是在等这句话。
   * 拉到 4200 ms，够把"做什么 + 按什么"读完一遍。 */
  var BAN_MS = Math.max(300, parseInt(PARAMS.get('ban'), 10) || 4200);
  var HUD_OFF = PARAMS.get('hud') === 'off';                            /* 出片用：藏掉全部读数块 */

  /* 底部提示行：操作方式 + 本关要点（规则句在标题卡上，这里给的是"怎么走"）。
   * 触屏（pointer: coarse）上不能再说 WASD 和 M —— 那是给键盘看的假话，
   * 手机上真正的操作是"拖屏幕"加右下两个动作钮（D-155 补）。 */
  var TOUCH = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
  var HINTS = {
    '01': '走到灯前点亮它',
    '02': '十五秒点完九盏',
    '03': '近路短两米，坡很陡',
    '04': '低处的灯先点',
    '05': '顶着风走，斜着迈',
    '10': TOUCH ? '斗边点「装」· 杆边点「倒」' : '斗边按 E 装三盆，杆边按 E 倒一盆',
    '11': TOUCH ? '机器旁点「挂点」换档，再点「发射」' : '走到机器旁，E 换挂点，F 发射',
    '12': TOUCH ? '按住「跳」蓄力，松手起跳' : '按住空格蓄力，松手起跳'
  };
  /* R 换绳路只在有吊杆的岛出现（07）：别的岛没这个键，写死会让提示条说假话。 */
  var HINT_TAIL = TOUCH
    ? '拖动屏幕走位'
    : 'WASD / 方向键 走位 · 触屏拖拽摇杆 · M 静音' + (RIG ? ' · R 换绳路' : '');

  var HUD_SPEC = {
    idLine: UI ? (UI.id + ' · ' + UI.name) : (TITLE || '夜岛'),
    title: UI ? UI.name : (TITLE || '夜岛'),
    goalText: UI ? UI.goal : '',
    readouts: [
      { k: '灯', v: '0/' + LAMP_TOTAL, u: '' },
      { k: '天光', v: ISLAND_TIMEOUT + 's', u: '' }
    ],
    controls: [],
    plotCap: '走灯路',
    hintLine: (UI && HINTS[UI.id] ? HINTS[UI.id] + ' · ' : '') + HINT_TAIL,
    narrowCtl: true
  };
  var hud = window.YD.createHUD(document.body, HUD_SPEC, {});
  /* 底部提示条（D-160）：原来进关写一句就再没变过，第 11 关那行只有
   * 「WASD 走位 · M 静音」—— E 和 F 一个字都没提，玩家不知道自己能干什么。
   * 现在按"人现在站在哪"改口：机器旁说按什么，不在机器旁说往哪走。 */
  var HINT_EL = hud.el ? hud.el.querySelector('.hintline') : null;
  var HINT_CUR = '';
  function setHint(t) {
    if (!HINT_EL || !t || t === HINT_CUR) return;
    HINT_CUR = t;
    HINT_EL.textContent = t + '　·　' + HINT_TAIL;
  }

  /* 右上角：倒计时 + 心数 + 护罩。共享模块没有计时槽，这三样本文件自己挂。 */
  var trLayer = el('div', 'position:fixed;top:0;right:0;z-index:6;pointer-events:none;'
    + 'padding:max(14px,env(safe-area-inset-top)) max(14px,env(safe-area-inset-right)) 0 0', document.body);
  var trBox = el('div', 'display:flex;gap:.7em;align-items:center;background:rgba(9,14,26,.6);'
    + 'border:1px solid rgba(45,58,84,.7);border-radius:9px;padding:7px 12px;backdrop-filter:blur(6px)', trLayer);
  var heartsEl = el('span', 'color:#ff8a9a;letter-spacing:.08em;font-size:clamp(15px,1.5vw,19px);font-weight:600', trBox);
  var shieldEl = el('span', 'color:#9fe3ff;font-size:clamp(13px,1.3vw,16px);font-weight:600;display:none', trBox);
  var timerEl = el('span', 'font-variant-numeric:tabular-nums;font-weight:600;font-size:clamp(17px,1.9vw,22px);color:#eaf1ff', trBox);

  /* 竖屏避让：右上角这块（心数 + 倒计时）是本文件自己挂的，共享模块不知道它有多宽。
     窄屏下目标句会钻到它底下（实测 390px：「近路短两米，可是要爬三级陡坡——」被压掉一截）。
     这里量出实际宽度，给 .yd-top 让出同样的右边距；宽屏不让（目标句本来也够不到那儿）。 */
  var narrowQ = window.matchMedia('(max-width:520px)');
  function syncTopInset() {
    var top = hud.el.querySelector('.yd-top');
    if (!top) return;
    if (!narrowQ.matches) { top.style.paddingRight = ''; return; }
    var w = trBox.getBoundingClientRect().width;
    if (!w) return;
    top.style.paddingRight = Math.ceil(w + 28) + 'px';
  }

  /* 拖拽摇杆：原来挂在旧 HUD 容器里；HUD 换成共享模块后自己开一层。
     pointer-events 与原来一致（摇杆自身不吃事件，点击逻辑走 canvas 的 pointerdown）。 */
  var joyLayer = el('div', 'position:fixed;inset:0;pointer-events:none;user-select:none;z-index:6', document.body);
  var joyBase = el('div', 'position:absolute;width:92px;height:92px;margin:-46px 0 0 -46px;border-radius:50%;'
    + 'border:2px solid rgba(255,255,255,.35);background:rgba(255,255,255,.08);display:none;pointer-events:none', joyLayer);
  var joyKnob = el('div', 'position:absolute;left:50%;top:50%;width:40px;height:40px;margin:-20px 0 0 -20px;'
    + 'border-radius:50%;background:rgba(255,255,255,.55);box-shadow:0 2px 8px rgba(0,0,0,.35)', joyBase);

  /* 触屏动作键（D-155）：摇杆只管走，热岛（10）的装煤 / 倒煤靠 E / R ——
   * 手机上原来根本没有这两个键，走得到斗边也装不了煤，整关等于玩不了
   * （D-154 只验了"能走"，那不算可玩）。右下角两个圆钮：大的「装 / 倒」= E，小的「退回」= R。
   * 只在有 heat 的岛挂出来，其它岛一点行为都不变。 */
  var touchPad = null;
  if (HEAT) {
    touchPad = el('div', 'position:fixed;right:16px;bottom:max(96px,calc(env(safe-area-inset-bottom) + 96px));'
      + 'display:none;flex-direction:column;align-items:center;gap:10px;z-index:7;pointer-events:none', document.body);
    function touchAct(label, size, bg, fn) {
      var b = el('div', 'width:' + size + 'px;height:' + size + 'px;border-radius:50%;'
        + 'display:flex;align-items:center;justify-content:center;'
        + 'font:600 ' + Math.round(size * 0.30) + 'px/1 system-ui,-apple-system,sans-serif;color:#20160a;'
        + 'letter-spacing:.02em;background:' + bg + ';border:2px solid rgba(255,255,255,.62);'
        + 'box-shadow:0 6px 18px rgba(0,0,0,.45);pointer-events:auto;'
        + 'user-select:none;-webkit-user-select:none;-webkit-tap-highlight-color:transparent;'
        + 'transition:transform .08s', touchPad);
      b.textContent = label;
      b.addEventListener('pointerdown', function (e) {
        e.preventDefault(); e.stopPropagation();
        if (phase !== 'playing' || paused) return;
        b.style.transform = 'scale(.92)';
        setTimeout(function () { b.style.transform = ''; }, 90);
        fn();
      });
      return b;
    }
    if (JUMP) {
      /* 跳钮是"按住蓄力、松手起跳"，和另外两个岛的"点一下"不同 —— 单独绑 pointerup。 */
      var jb = touchAct('跳', 92, 'rgba(255,201,120,.94)', function () { jumpDown(); });
      jb.addEventListener('pointerup', function (e) { e.preventDefault(); jumpUp(); });
      jb.addEventListener('pointercancel', function () { jumpUp(); });
      jb.addEventListener('pointerleave', function () { jumpUp(); });
      showTouchPad && showTouchPad();
    } else {
    touchAct(TREB ? '挂点' : '装 / 倒', 86, 'rgba(255,201,120,.94)', function () { if (TREB) trebCycle(); else heatAdd(1); });
    touchAct(TREB ? '发 射' : '退回', 60, 'rgba(206,218,236,.88)', function () { if (TREB) trebFire(); else heatAdd(-1); });
    }
    var showTouchPad = function () { if (touchPad) touchPad.style.display = 'flex'; };
    if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) showTouchPad();
    window.addEventListener('touchstart', showTouchPad, { once: true, passive: true });
  }

  /* 开局提示（标题卡之外的那句"怎么开始"）。标题卡是共享模块的一次性 banner，
     1.3 s 后淡出，这行提示留着，玩家才知道还能按。 */
  var startEl = el('div', 'position:fixed;left:0;right:0;bottom:max(86px,calc(env(safe-area-inset-bottom) + 86px));'
    + 'text-align:center;font-size:13px;color:#c3cee2;letter-spacing:.08em;text-shadow:0 2px 10px rgba(0,0,0,.85);'
    + 'z-index:6;pointer-events:none;display:none', document.body);
  startEl.textContent = '按任意键 / 点击开始';

  /* 体素底座专属样式（共享模块管不着的那部分）：窄屏重排、底栏不吃点击。
     必须排在共享样式之后才压得住它（同样特指度，后写的赢）。
     字号下限（P1-4）已经提到共享模块里统一做了：读数标签/单位/目标带说明/控件标签/提示行
     全部 12px，两条线一次生效；这里只补共享模块没管的顶栏 id 行。 */
  var voxStyle = document.createElement('style');
  voxStyle.textContent = [
    '.yd-top .id{font-size:12px}',
    /* 这一关没有滑块，底栏不该吃掉点击（点它要能开局） */
    '.yd-ctl{pointer-events:none}',
    '@media (max-width:520px){',
    /* 竖屏：底栏按内容宽度收窄（left:50% + width:auto 会被压成半屏宽，字全折行） */
    '  .yd-ctl{width:max-content;max-width:calc(100vw - 24px)}',
    '  .yd-reads{top:126px}',
    '}'
  ].join('');
  document.head.appendChild(voxStyle);

  /* 出片用：?hud=off 藏掉全部读数块（共享模块整块 + 本文件自己挂的计时块与摇杆）。 */
  if (HUD_OFF) {
    hud.setVisible(false);
    trLayer.style.display = 'none';
    joyLayer.style.display = 'none';
  }
  /* 首帧读数不在这里同步：状态变量（score / timeLeft）还没声明，
     现在调 syncHUD() 会把倒计时写成 "NaN:NaN"、灯数写成 "undefined/9"。
     真正的首帧同步放在 §8 状态声明之后。 */
  syncTopInset();
  requestAnimationFrame(syncTopInset);
  window.addEventListener('resize', syncTopInset);

  /* —— 读数取值：全部取引擎真值，没有一项是写死的 —— */
  function fmtTime(sec) {
    sec = Math.max(0, Math.floor(sec));
    return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0');
  }
  /* 当前坡度（度）：主角脚下与四邻域（1 m）的高差。
     用 groundYAt 而不是 groundAt —— groundAt 是取整后的碰撞高度，
     03 的 0.36 m 缓坡会被抹成 0，坡度读数会跳成 0°/45°；
     groundYAt 是引擎算坡度那条公式用的同一份小数高度。 */
  function currentSlope() {
    var h = groundYAt(hero.x, hero.z);
    var maxd = 0, dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    for (var i = 0; i < dirs.length; i++) {
      var dh = groundYAt(hero.x + dirs[i][0], hero.z + dirs[i][1]) - h;
      if (Math.abs(dh) > Math.abs(maxd)) maxd = dh;
    }
    return Math.atan(Math.abs(maxd)) * 180 / Math.PI;
  }
  /* 涉水脚程系数：与 update() 里那段是同一条公式（TIDE.wade 0.42 起步，水越深掉得越多），
     干地是 1.0。改了 update() 那段要同步改这里。 */
  function tidePace() {
    if (!TIDE) return 1;
    var gW = groundYAt(hero.x, hero.z);
    if (gW >= WATER_V - 0.03) return 1;
    var wd = Math.min(1, (WATER_V - gW) / 0.8);
    return 1 - (1 - (TIDE.wade == null ? 0.42 : TIDE.wade)) * (0.45 + wd * 0.55);
  }
  /* 风力：直接复用引擎的风算法（windVec 算出来的那个标量），不在风口区就是 0。 */
  function windPower() {
    var wv = windVec();
    return wv ? Math.hypot(wv[0], wv[1]) : 0;
  }
  /* 偏航：主角朝向与风向的夹角（度）。0° = 脸正对着风（被推着走）。 */
  function windDrift() {
    if (!WIND) return 0;
    var wl = Math.hypot(WIND.dir[0], WIND.dir[1]) || 1;
    var fa = hero.facing || 0;
    var dot = Math.max(-1, Math.min(1, Math.sin(fa) * (WIND.dir[0] / wl) + Math.cos(fa) * (WIND.dir[1] / wl)));
    return Math.acos(dot) * 180 / Math.PI;
  }
  /* 绳路读数（07）：这两个数必须是真的 —— 玩家靠"拉力 60 N / 90 N"和"收绳 4.4 s"
   * 判断这一箱该绕几道，读数一假这关就没法玩。
   * nearestBox 取最近一个还没吊走的箱；离得远时返回 null，读数显示 "—"。 */
  function nearestBox() {
    if (!RIG) return null;
    var best = null, bd = 1e9;
    for (var i = 0; i < pickups.length; i++) {
      var p = pickups[i];
      if (p === (haul && haul.pk)) continue;
      var d = Math.hypot(p.x - hero.x, p.z - hero.z);
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  }
  function rigNeed(p) {
    if (!RIG || !p || !p.lamp) return 0;
    return (p.lamp.w || 0) / RIG.levels[rigLevel];
  }
  function rigHaulSeconds() {
    if (!RIG) return 0;
    return RIG.lift / (RIG.haulSpeed / RIG.levels[rigLevel]);
  }
  /* 绳的股数 = 当前绳路的力倍率倒数。08 起股数本身就是知识点：
   * 三股绳托着 270 N，每股只出 90 N —— 这个"几根绳"必须画在画面上，不能只写在读数里。 */
  function rigStrandN() {
    return RIG ? RIG.levels[rigLevel] : 1;
  }
  /* 某一档下这一箱要出多少力。切档与"拉不动"判定用同一把尺，读数才不会自相矛盾。 */
  function rigNeedAt(p, idx) {
    if (!RIG || !p || !p.lamp) return 0;
    return (p.lamp.w || 0) / RIG.levels[idx];
  }
  /* 换档的唯一出口（R 键 / __press / __rigLevel 都走这里）：
   * 手上吊着箱子时换到更"直"的档，力就托不住了 —— 绳从滑轮里滑出去，箱砸回台面。
   * 这是这一关唯一一次"东西掉下来"，也是"档位不是随手拧的"这句话唯一的画面证据。 */
  function setRigLevel(i) {
    if (!RIG) return null;
    i = (i + RIG.levels.length) % RIG.levels.length;
    rigLevel = i;
    rigArmHold = 0.18;         /* 换绳那一下手停住，别让双臂一直在泵 */
    post({ type: 'rig', level: RIG.levels[rigLevel] });
    if (haul && haul.pk && rigNeedAt(haul.pk, rigLevel) > RIG.pullMax + 1e-6) {
      rigSlip(haul, rigNeedAt(haul.pk, rigLevel));
    }
    return RIG.levels[rigLevel];
  }
  function rigSlip(h, need) {
    if (!h || !h.pk) return null;
    var y1 = h.pk.node ? h.pk.node.position.y : h.y0;
    rigDrop = { pk: h.pk, y0: h.y0, y1: y1, t: 0,
                dur: 0.14 + Math.max(0, y1 - h.y0) * 0.26, need: need };
    rigSlackPk = h.pk;
    rigSlack = 0; rigSlackRamp = 0;
    rigSlackHold = 0;
    haul = null;
    rigBlock = 0;
    blip(148, 0.30, 'sawtooth', 0.055, 58);   /* 绳从手里抽走的那一声 */
    post({ type: 'rig-slip', need: Math.round(need), level: RIG.levels[rigLevel],
           y: +(y1 - h.y0).toFixed(2) });
    return { need: Math.round(need), from: +(y1 - h.y0).toFixed(2) };
  }
  /* 把 n 股绳从臂端画到箱顶（px, py, pz 是箱/灯的节点原点，即箱底）。
   * n=1：臂端 → 箱顶，一条，和 07 一样。
   * n≥2：几条绳在臂端并排下来，落到箱顶的动滑轮块上，块再挂住箱子 —— 那一"绕"就看得见了。 */
  var _rv = new THREE.Vector3();
  var _upv = new THREE.Vector3(0, 1, 0);
  function ropeSeg(m, ax, ay, az, ex, ey, ez) {
    var dx = ax - ex, dy = ay - ey, dz = az - ez;
    var len = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
    m.visible = true;
    m.position.set((ax + ex) / 2, (ay + ey) / 2, (az + ez) / 2);
    m.scale.set(1, Math.max(0.08, len), 1);
    m.quaternion.setFromUnitVectors(_upv, _rv.set(dx / len, dy / len, dz / len));
  }
  function drawRigRopes(px, py, pz, slack) {
    if (!RIG) return;
    var n = rigStrandN();
    slack = Math.max(0, Math.min(1, slack || 0));
    /* 绳落点：1 股落在箱顶；n≥2 落在箱侧朝吊臂那一面的动滑轮块上 ——
     * 箱顶被灯座占着（灯笼模型自带一块底座），块放箱顶会被整个埋掉，
     * 所以挂在箱侧、朝绳来的那一面，绕的那一下才露得出来。 */
    var ex = px, ey = py, ez = pz;
    if (n >= 2) {
      var ux = RIG.hook[0] - px, uz = RIG.hook[2] - pz;
      var ul = Math.sqrt(ux * ux + uz * uz) || 1;
      /* 块放在箱正上方、灯座之上：动滑轮是"吊着这一箱的那个轮子"，
       * 摆在箱侧会被箱子挡住（只有在绳来的那一面才看得见，机位一换就没了）。 */
      ex = px + (ux / ul) * 0.06;
      ez = pz + (uz / ul) * 0.06;
      ey = py + (rigSheave ? 0.34 : 0.045);
    }
    /* 松垂：绳软了，走的路就比直线长了 —— 一根直的圆柱画不出弧度，
     * 只能用"两段折线"顶上：从梁上一路耷到台面那个点，再松松地挂回箱顶。
     * 那个"V"就是松的唯一证据；直接把线缩短只会读成"绳变短了"。 */
    var sagX = 0, sagY = 0, sagZ = 0, hasSag = false;
    if (slack > 0.02) {
      var vx = RIG.hook[0] - px, vz = RIG.hook[2] - pz;
      var vl = Math.sqrt(vx * vx + vz * vz) || 1;
      var nx = -vz / vl, nz = vx / vl;         /* 垂直于绳的水平方向 */
      /* 挑朝机位的那一侧耷：耷到箱子背后，观众什么也看不见 */
      var cdx = camera.position.x - px, cdz = camera.position.z - pz;
      if (nx * cdx + nz * cdz < 0) { nx = -nx; nz = -nz; }
      sagX = px + nx * (1.16 * slack);
      sagZ = pz + nz * (1.16 * slack);
      sagY = groundAt(sagX, sagZ) + 0.10;
      hasSag = true;
    }
    for (var i = 0; i < rigRopes.length; i++) {
      var m = rigRopes[i];
      if (i >= n) { m.visible = false; continue; }
      var t = (n === 1) ? 0 : (i / (n - 1) - 0.5);
      var ax = RIG.hook[0] + t * 0.09;
      var ay = RIG.hook[1] - Math.abs(t) * 0.03;
      var az = RIG.hook[2] + t * 0.34;
      if (hasSag) ropeSeg(m, ax, ay, az, sagX, sagY, sagZ);
      else ropeSeg(m, ax, ay, az, ex, ey, ez);
    }
    if (rigSheave) {
      rigSheave.visible = n >= 2;
      if (n >= 2) rigSheave.position.set(ex, ey + 0.02, ez);
    }
    /* 绳头：从端头再往下耷一截、带一点横向拐，才像"松了"而不是"断了" */
    if (slack > 0.02) {
      if (!rigSlackTail) {
        rigSlackTail = new THREE.Mesh(new THREE.CylinderGeometry(0.030, 0.030, 1, 6),
          new THREE.MeshLambertMaterial({ color: 0xb8a97f }));
        scene.add(rigSlackTail);
      }
      /* V 的另一半：从台面那个耷点松松地挂回箱顶 */
      ropeSeg(rigSlackTail, sagX, sagY, sagZ, px, py + 0.03, pz);
    } else if (rigSlackTail) rigSlackTail.visible = false;
  }
  function hideRigRopes() {
    for (var i = 0; i < rigRopes.length; i++) rigRopes[i].visible = false;
    if (rigSheave) rigSheave.visible = false;
    if (rigSlackTail) rigSlackTail.visible = false;
  }
  function readoutValue(key) {
    switch (key) {
      case 'lamp': return { v: score + '/' + LAMP_TOTAL, u: '' };
      case 'sky': return { v: String(Math.max(0, Math.ceil(timeLeft))), u: 's' };
      /* 热岛（10）：煤 = 已用盆数（总量固定，就是这一关的预算）；胀 = 最近那根杆的 ΔL(mm)。 */
      case 'coal': return { v: String(heatCoal), u: '盆' };
      /* 手上有几盆（取煤链路）：篮满 3 盆，倒进杆才减 */
      case 'carry': return { v: heatBasket + '/' + HEAT_CARRY_MAX, u: '' };
      case 'dl': {
        var hh = heatHot || heatNearestRod();
        return { v: (hh ? hh.dl : 0).toFixed(2), u: 'mm' };
      }
      case 'dist': return { v: walked.toFixed(1), u: 'm' };
      /* 02-A-1（14）：手上这台投篮机的出手角，调一次变一次 */
      case 'angle': {
        var ta = (TREB && TREB.mode === 'angle' && trebCur) ? TREB.angles[trebCur.sel] : null;
        return { v: ta == null ? '--' : String(ta), u: '°' };
      }
      case 'shots': return { v: String(trebShots), u: '发' };
      /* 01-B-1（20）：手上这只浮筒的气量与沉物重量 */
      case 'air': { var h1 = hoistNear() || hoistHold; return { v: h1 ? ((HOIST.dual ? (h1.airA + h1.airB) : h1.air) * 100).toFixed(0) : '--', u: '%' }; }
      /* 01-B-2（21）：两只浮筒各一格，Q 切换 */
      case 'airA': { var h3 = hoistNear() || hoistHold; return { v: h3 ? ((h3.airA || 0) * 100).toFixed(0) : '--', u: '%' }; }
      case 'airB': { var h4 = hoistNear() || hoistHold; return { v: h4 ? ((h4.airB || 0) * 100).toFixed(0) : '--', u: '%' }; }
      case 'wt': { var h2 = hoistNear(); return { v: h2 ? h2.cfg.w.toFixed(1) : '--', u: 't' }; }
      /* 01-B-3（22）：深度是干扰项 */
      case 'dep': { var h5 = hoistNear(); return { v: h5 && h5.cfg.depth !== undefined ? h5.cfg.depth.toFixed(1) : '--', u: 'm' }; }
      /* 01-A-2（19）：手上这只箱子的体积与载重 */
      case 'boxv': { var c1 = cargoNear(); return { v: c1 ? cargoVol(c1).toFixed(2) : '--', u: 'm³' }; }
      case 'load': { var c2 = cargoNear(); return { v: c2 ? c2.cfg.m.toFixed(2) : '--', u: 't' }; }
      /* 01-A-1（18）：盐度百分比 + 当前盐水密度 */
      case 'salt': return { v: (buoySalt * 100).toFixed(0), u: '%' };
      case 'rho': return { v: buoyRho().toFixed(3), u: 'g/cm³' };
      /* 02-C-2（17）：下一块石头是干是湿 —— 湿的要靠多蓄 0.45 m 顶回来 */
      case 'ground': {
        var gn = jumpNext();
        if (!gn) return { v: '--', u: '' };
        return { v: gn.cfg.wet ? '湿' : '干', u: '' };
      }
      /* 02-B-2（16）：手上这台机器的力臂长度 */
      case 'arm': {
        var tl = (TREB && TREB.mode === 'arm' && trebCur) ? TREB.arms[trebCur.sel] : null;
        return { v: tl == null ? '--' : tl.toFixed(2), u: 'm' };
      }
      case 'slope': return { v: currentSlope().toFixed(0), u: '°' };
      case 'tide': return { v: Math.max(0, WATER_V - WATER_Y).toFixed(2), u: 'm' };
      case 'pace': return { v: tidePace().toFixed(2), u: '×' };
      case 'wind': return { v: windPower().toFixed(2), u: 'm/s' };
      case 'drift': return { v: windDrift().toFixed(0), u: '°' };
      /* 载重吃水（06）：吃水 = 水线比基准水位高出的量；干舷 = 最矮那段台面到水面的距离，
         淹过顶就变负 —— 负号本身就是要给玩家看的信息（"矮台已经在水下 40 cm 了"）。 */
      case 'draft': return { v: Math.max(0, WATER_V - WATER_Y).toFixed(2), u: 'm' };
      case 'free': {
        var lw = (TIDE && TIDE.lowDeck != null) ? TIDE.lowDeck : 0.56;
        var fr = (lw - WATER_V) * 100;
        return { v: (fr > 0 ? '+' : '') + fr.toFixed(0), u: 'cm' };
      }
      /* 绳路（07）：拉力 = 这箱重量 ÷ 当前绳路的力倍率；超过上限就是"拉不动"。
       * 收绳 = 这一箱要占用多少秒，直接等于时间成本 —— 玩家能算出"绕一道值不值"。 */
      case 'pull': {
        var nb = nearestBox();
        if (!nb) return { v: '—', u: 'N' };
        return { v: String(Math.round(rigNeed(nb))), u: 'N' };
      }
      case 'haul': return { v: rigHaulSeconds().toFixed(1), u: 's' };
      /* 当前绳路：玩家按 R 之后唯一的"我现在是几道/几股"依据，缺了这一项只有换挡声可听。
       * 08 起叫"股"（几根绳托着它），07 叫"道"（绕了几道），单位由岛自己声明。 */
      case 'level': return RIG ? { v: String(RIG.levels[rigLevel]), u: RIG.unit || '道' } : { v: '—', u: '' };
      /* 反射岛（09）：镜 θ° → 光 2θ°。读数取第一面镜（主镜），与 HUD 卡片同口径。 */
      case 'mirror': return REF ? { v: String(Math.round(mirrorAng[0])), u: '°' } : { v: '—', u: '' };
      case 'ray': return REF ? { v: String(Math.round(2 * mirrorAng[0])), u: '°' } : { v: '—', u: '' };
      /* 投石岛（11）：挂点档 + 这台预计射程。按 E 之后屏幕得有个"我现在是哪一档"的落点，
       * 否则玩家只能靠臂上的绳结位置去猜（体素尺寸下猜不准）。 */
      case 'tier': {
        var tm = trebCur;
        return { v: tm ? ['近', '中', '远'][tm.sel] : '—', u: '' };
      }
      case 'range': {
        var tr = trebLook();
        return { v: tr ? trebShotDist(tr).toFixed(1) : '—', u: 'm' };
      }
      /* 配重档 + 靶距（D-160）：射程 = 2.0 + 配重 × 挂点比。
       * 玩家不需要背公式，只要看见「配重 2 / 靶距 4.0 / 射程 4.0」这三个数并排，
       * 两个 4.0 对上的那一刻规则就自明了。 */
      case 'hop': { return { v: jumpDist().toFixed(1), u: 'm' }; }
      case 'gap': {
        var jn2 = jumpNext();
        return { v: jn2 ? jumpGap().toFixed(1) : '—', u: 'm' };
      }
      case 'mass': {
        var tm4 = trebLook();
        return { v: tm4 ? String(tm4.cfg.m) : '—', u: '档' };
      }
      case 'target': {
        var tt4 = trebLook();
        return { v: tt4 ? tt4.cfg.dist.toFixed(1) : '—', u: 'm' };
      }
      default: return { v: '—', u: '' };
    }
  }
  /* 读数列：常驻两项（灯 / 路程）+ 本岛声明的机制读数（键重复的只留一份）。
     01·02 的机制是天光余量 —— 它也进左列（P0-4 要的是「每岛 2 项机制读数」，
     01/02 只声明了 lamp+sky，灯已由常驻项承担，天光就是那第二项）。
     其余岛的时间线仍只走右上角倒计时块，不重复。 */
  function readoutList() {
    var out = [
      { k: JUMP ? '石' : '灯', v: score + '/' + LAMP_TOTAL, u: '' }
    ];
    /* 13 关：对手进度要和"石 n/9"并排 —— 竞速里两个数必须同时看得见，
     * 分开放就等于没放。 */
    if (RACE && JUMP) out.push({ k: '对手', v: rivalIdx + '/' + (JUMP.stones.length - 1), u: '' });
    if (!REF && !(UI && UI.hideWalk)) out.push({ k: '路程', v: walked.toFixed(1), u: 'm' });
    (UI && UI.readouts ? UI.readouts : []).forEach(function (r) {
      if (r.key === 'lamp' || r.key === 'dist') return;
      var val = readoutValue(r.key);
      out.push({ k: r.label, v: val.v, u: r.unit || '' });
    });
    return out;
  }
  /* 右侧竖直目标带：区间取引擎真值 —— 天光=剩余秒数 / 路程=par / 潮位=淹死线 / 风力=最强风。 */
  function bandState() {
    if (!UI || !UI.band) return null;
    var key = UI.band.key, cap = UI.band.label || '目标';
    if (key === 'sky') {
      return { value: Math.max(0, Math.min(ISLAND_TIMEOUT, timeLeft)), lo: 0, hi: Math.max(0, timeLeft),
        min: 0, max: ISLAND_TIMEOUT, invert: false, cap: cap };
    }
    if (key === 'dist') {
      var par = PAR || 20;
      return { value: walked, lo: 0, hi: par, min: 0, max: Math.max(par * 2, walked, 1), invert: false, cap: cap };
    }
    if (key === 'tide') {
      var rise = (TIDE && TIDE.rise) || 0.95;
      var deep = (TIDE && TIDE.deep) || rise;
      return { value: Math.max(0, WATER_V - WATER_Y), lo: 0, hi: deep, min: 0, max: rise, invert: false, cap: cap };
    }
    if (key === 'wind') {
      var p = (WIND && WIND.power) || 0;
      var calm = (WIND && WIND.calmMin != null) ? WIND.calmMin : 0.30;
      return { value: windPower(), lo: p * calm, hi: p, min: 0, max: p || 1, invert: false, cap: cap };
    }
    /* 跳距带（12）：带子 = 到下一块石头的距离 ± 落点半宽，指针 = 当前蓄力换算的跳距。
     * 和第 11 关同一条语义，但这里是连续的 —— 指针是慢慢爬上去的，玩家能"看着它进格"。 */
    if (key === 'jump') {
      var jnx = jumpNext();
      if (!jnx) return { value: 0, lo: 0, hi: 0, min: 0, max: 5, invert: false, cap: '九块都跳完了', hit: true };
      var jg = jumpGap(), jd = jumpDist();
      var jOn = Math.abs(jd - jg) <= JUMP.hitR;
      return { value: jd, lo: jg - JUMP.hitR, hi: jg + JUMP.hitR, min: 0, max: 5,
        invert: false, cap: (jOn ? '✓ ' : '') + '下一块 ' + jg.toFixed(1), hit: jOn };
    }
    /* 射程带（11）：带子就是"这一台的靶距 ± 命中窗口"，指针是当前挂点算出来的射程。
     * 指针落进带里 = 这一发能中 —— 这是全关唯一没写出来的规则，靠这根带子直接看出来。 */
    if (key === 'range') {
      var tr = trebLook();
      if (!tr) return { value: TREB ? TREB.base : 2, lo: 2, hi: 2, min: 2, max: 9,
        invert: false, cap: '走到机器旁' };
      var ds = trebShotDist(tr);
      var onT = Math.abs(ds - tr.cfg.dist) <= TREB.hitR + 1e-6;
      return { value: ds, lo: tr.cfg.dist - TREB.hitR, hi: tr.cfg.dist + TREB.hitR,
        min: 2, max: 9, invert: false, cap: onT ? ('✓ 靶 ' + tr.cfg.dist.toFixed(1)) : ('靶 ' + tr.cfg.dist.toFixed(1)),
        hit: onT };
    }
    /* 胀量带（10）：窗口就是"能顶开闸"的那一段 2.40–3.45 mm。
     * 原来 index 写的是 key='coal'，bandState 没有这个分支 —— 右侧一直挂着一条空框。 */
    if (key === 'dl') {
      var rod = heatHot || heatNearestRod();
      var dv = rod ? rod.dl : 0;
      var dwin = (HEAT && HEAT.win) || [2.40, 3.45];
      var dlo = dwin[0], dhi = dwin[1];
      return { value: dv, lo: dlo, hi: dhi, min: 0, max: 4.5, invert: false,
        cap: '闸 ' + dlo.toFixed(2) + '–' + dhi.toFixed(2),
        hit: dv >= dlo && dv <= dhi };
    }
    /* 吃水带（06）：lo 是空载，hi 是满载 —— 满格就是"矮台没顶"那一刻，所以是正向涨满 */
    if (key === 'draft') {
      var drise = (TIDE && TIDE.rise) || 1.035;
      return { value: Math.max(0, WATER_V - WATER_Y), lo: 0, hi: drise, min: 0, max: drise, invert: false, cap: cap };
    }
    /* 收绳带（07）：三个刻度就是三条绳路的耗时 —— 直吊贴底、两道顶格。
     * invert 让"越短越好"读得出来：指针落在左边是省时，落在右边是省力的代价。 */
    if (key === 'haul') {
      var lvMin = RIG ? Math.min.apply(null, RIG.levels) : 1;
      var lvMax = RIG ? Math.max.apply(null, RIG.levels) : 4;
      var fast = RIG ? RIG.lift / (RIG.haulSpeed / lvMin) : 2.2;
      var slow = RIG ? RIG.lift / (RIG.haulSpeed / lvMax) : 8.7;
      return { value: rigHaulSeconds(), lo: fast, hi: slow, min: 0, max: slow, invert: true, cap: cap };
    }
    return null;
  }
  /* 可玩页 DOM HUD 与出片 canvas HUD 的状态：**同一个函数**产出。
     同一份 spec、同一套实时值 —— 「可玩页与出片片头一致」不靠约定，靠这里。 */
  function hudFilmState() {
    return { goal: HUD_SPEC.goalText, readouts: readoutList(), time: fmtTime(Math.ceil(timeLeft)), card: null };
  }
  var _readSig = '', _bandSig = '';

  /* ── 轨迹小图（方案 §1.3：五岛各画一张自己的小图）────────────────────
     01·02 用九盏灯的进度小图；03 是坡道剖面；04 是水位线；05 是风偏。
     一张图统一画「走灯路的剖面」：横轴是沿路的里程，纵轴是地面高度，
     上面标九盏灯（亮了是暖点，没亮是灰点）与主角的位置。
     坡度岛把陡段染成暖色，涨潮岛把水线画成一条带填充的蓝线，风口岛右上角画风向。
     数据全部取引擎真值：路径点、地面高度（groundYAt）、水位、灯的亮态。 */
  var _routeCache = null;
  function routeSamples() {
    if (_routeCache) return _routeCache;
    var pts = (ISLAND && ISLAND.path) || [];
    if (!pts.length) { _routeCache = []; return _routeCache; }
    var out = [], d = 0;
    for (var i = 0; i < pts.length; i++) {
      var x = pts[i][0], z = pts[i][1];
      if (i) d += Math.hypot(x - pts[i - 1][0], z - pts[i - 1][1]);
      out.push({ x: x, z: z, y: groundYAt(x, z), d: d });
    }
    _routeCache = out;
    return out;
  }
  /* 某个世界点投影到路径上：返回 {d, i}，d 是里程，i 是段号（0..n-2） */
  function projectToRoute(S, x, z) {
    var bi = 0, bd = Infinity;
    for (var i = 0; i < S.length; i++) {
      var dd = (S[i].x - x) * (S[i].x - x) + (S[i].z - z) * (S[i].z - z);
      if (dd < bd) { bd = dd; bi = i; }
    }
    var j = Math.min(S.length - 1, bi + 1);
    /* 用点到段的投影细化里程，避免只落在节点上 */
    var ax = S[bi].x, az = S[bi].z, bx = S[j].x, bz = S[j].z;
    var vx = bx - ax, vz = bz - az, wx = x - ax, wz = z - az;
    var len2 = vx * vx + vz * vz;
    var t = len2 > 0 ? Math.max(0, Math.min(1, (wx * vx + wz * vz) / len2)) : 0;
    var seg = S[bi].d + (S[j].d - S[bi].d) * t;
    return { d: seg, i: bi };
  }
  function drawRoutePlot(g, W, H) {
    var S = routeSamples();
    if (!S.length) return;
    var pad = 8;
    var dMax = Math.max(1e-3, S[S.length - 1].d);
    var yMin = Infinity, yMax = -Infinity;
    for (var i = 0; i < S.length; i++) {
      if (S[i].y < yMin) yMin = S[i].y;
      if (S[i].y > yMax) yMax = S[i].y;
    }
    yMin = Math.min(yMin, WATER_V); yMax = Math.max(yMax, WATER_V);
    var span = Math.max(0.5, yMax - yMin);
    var X = function (d) { return pad + (d / dMax) * (W - pad * 2); };
    var Y = function (y) { return H - pad - ((y - yMin) / span) * (H - pad * 2); };

    var hasSlope = !!(UI && UI.readouts && UI.readouts.some(function (r) { return r.key === 'slope'; }));
    var hasTide = !!(UI && UI.readouts && UI.readouts.some(function (r) { return r.key === 'tide'; }));
    var hasWind = !!(UI && UI.readouts && UI.readouts.some(function (r) { return r.key === 'wind'; }));

    /* 水位线：涨潮岛是主角（画成蓝线 + 水下填充），别的岛只留一条淡基线 */
    var wy = Y(WATER_V);
    if (hasTide) {
      g.fillStyle = 'rgba(90,150,205,.20)';
      g.fillRect(pad, wy, W - pad * 2, H - pad - wy);
      g.strokeStyle = 'rgba(120,190,240,.9)'; g.lineWidth = 1.2;
      g.setLineDash([4, 3]);
      g.beginPath(); g.moveTo(pad, wy); g.lineTo(W - pad, wy); g.stroke();
      g.setLineDash([]);
    } else {
      g.strokeStyle = 'rgba(110,160,200,.30)'; g.lineWidth = 1;
      g.beginPath(); g.moveTo(pad, wy); g.lineTo(W - pad, wy); g.stroke();
    }

    /* 地面剖面：填充 + 顶棱 */
    g.beginPath();
    g.moveTo(X(S[0].d), Y(S[0].y));
    for (var j = 1; j < S.length; j++) g.lineTo(X(S[j].d), Y(S[j].y));
    g.lineTo(X(S[S.length - 1].d), H - pad);
    g.lineTo(X(S[0].d), H - pad);
    g.closePath();
    g.fillStyle = 'rgba(116,130,156,.22)'; g.fill();

    /* 顶棱分段染色：坡度岛把陡段染暖色，缓段留灰 */
    for (var k = 0; k < S.length - 1; k++) {
      var a = S[k], b = S[k + 1];
      var run = Math.max(1e-3, b.d - a.d);
      var grade = (b.y - a.y) / run;
      g.strokeStyle = hasSlope
        ? (Math.abs(grade) > 0.22 ? 'rgba(255,184,94,.95)' : 'rgba(168,184,210,.75)')
        : 'rgba(168,184,210,.75)';
      g.lineWidth = hasSlope && Math.abs(grade) > 0.22 ? 2 : 1.4;
      g.beginPath(); g.moveTo(X(a.d), Y(a.y)); g.lineTo(X(b.d), Y(b.y)); g.stroke();
    }

    /* 九盏灯：灰点是没亮，暖点是亮了 —— 这就是 01·02 的「进度小图」 */
    var lamps = ISLAND_LAMPS || [];
    for (var m = 0; m < lamps.length; m++) {
      var L = lamps[m];
      var pr = projectToRoute(S, L.x, L.z);
      var lx = X(pr.d), ly = Y(S[pr.i].y) - 7;
      g.beginPath(); g.arc(lx, ly, L.lit ? 2.6 : 1.8, 0, Math.PI * 2);
      g.fillStyle = L.lit ? '#ffcf8a' : 'rgba(150,164,190,.55)';
      g.fill();
      if (L.lit) {
        g.strokeStyle = 'rgba(255,207,138,.45)'; g.lineWidth = 1;
        g.beginPath(); g.arc(lx, ly, 4.4, 0, Math.PI * 2); g.stroke();
      }
    }

    /* 主角：走到哪儿了 */
    var hp = projectToRoute(S, hero.x, hero.z);
    var hx = X(hp.d), hy = Y(S[hp.i].y);
    g.fillStyle = '#ffffff';
    g.beginPath(); g.arc(hx, hy - 3, 2.4, 0, Math.PI * 2); g.fill();

    /* 风口岛：右上角画风向箭头，长度按风力 */
    if (hasWind && WIND && WIND.dir) {
      var wp = windPower();
      var wl = Math.hypot(WIND.dir[0], WIND.dir[1]) || 1;
      var dx = WIND.dir[0] / wl, dz = WIND.dir[1] / wl;
      var ax = W - 16, ay = 14, len = 6 + Math.min(8, wp * 9);
      g.strokeStyle = 'rgba(159,227,255,.95)'; g.lineWidth = 1.4;
      g.beginPath(); g.moveTo(ax - dx * len, ay - dz * len); g.lineTo(ax + dx * len, ay + dz * len); g.stroke();
      g.beginPath();
      g.moveTo(ax + dx * len, ay + dz * len);
      g.lineTo(ax + dx * len - dx * 4 - dz * 2.4, ay + dz * len - dz * 4 + dx * 2.4);
      g.lineTo(ax + dx * len - dx * 4 + dz * 2.4, ay + dz * len - dz * 4 - dx * 2.4);
      g.closePath(); g.fillStyle = 'rgba(159,227,255,.95)'; g.fill();
    }
  }

  function syncHUD() {
    timerEl.textContent = fmtTime(Math.ceil(timeLeft));
    heartsEl.textContent = '♥'.repeat(Math.max(0, hearts)) + '♡'.repeat(Math.max(0, R.hearts - hearts));
    shieldEl.style.display = shield > 0 ? 'inline' : 'none';
    if (shield > 0) shieldEl.textContent = '护罩 ' + Math.ceil(shield) + 's';
    var list = readoutList();
    var sig = list.map(function (r) { return r.k + r.v + r.u; }).join('|');
    if (sig !== _readSig) { _readSig = sig; hud.setReadout(list); }
    if (JUMP) {
      if (jumpFly) setHint(TOUCH ? '在空中' : '在空中');
      else if (jumpCharging) setHint((TOUCH ? '松手起跳' : '松手起跳') + ' · 跳距 ' + jumpDist().toFixed(1) + ' m');
      else {
        var jn5 = jumpNext();
        setHint(jn5
          ? (TOUCH ? '按住「跳」蓄力' : '按住空格蓄力') + ' · 到下一块 ' + jumpGap().toFixed(1) + ' m'
          : (TOUCH ? '九块都点亮了' : '九块都点亮了'));
      }
    }
    if (BUOY) {
      setHint(TOUCH ? '按住「加盐」· 让球浮进刻度环停住'
        : '按住空格 / E 加盐 · 让球浮进刻度环停住 · 松手水会回淡');
    }
    if (TREB) {
      var tc5 = trebNear();
      var tlook = tc5 || trebLook();
      var onTarget = tc5 && Math.abs(trebShotDist(tc5) - tc5.cfg.dist) <= TREB.hitR + 1e-6;
      var armK = TREB.mode === 'arm';
      var angK = TREB.mode === 'angle';
      var knob = armK ? '力臂' : (angK ? '出手角' : '挂点');
      var eKey = armK ? 'E 换力臂' : (angK ? 'E 调出手角' : 'E 换挂点');
      setHint(!tc5
        ? (tlook ? (TOUCH ? '走近这一台再换档' : '走近这一台 · ' + eKey + ' · F 发射')
                 : (TOUCH ? '走到一台投石机旁' : '走到投石机旁 · ' + eKey + ' · F 发射'))
        : (onTarget
          ? (TOUCH ? '对上了！点「发射」' : '对上了！按 F 发射')
          : (TOUCH ? '点「' + knob + '」换档 · 让射程对上靶距' : eKey + ' · F 投出去')));
    }
    var b = bandState();
    if (b) {
      var bs = [b.value, b.lo, b.hi, b.hit ? 1 : 0].join('|');
      if (bs !== _bandSig) { _bandSig = bs; hud.setBand(b); }
    } else if (_bandSig !== 'none') {
      /* 没有 band 数据的岛不留空框：一条没内容的竖条比没有更让人困惑。 */
      _bandSig = 'none'; hud.setBand(null);
    }
    /* 轨迹小图：每帧重画（与 108 的 hop 族同一套画法与同一份数据） */
    if (hud.plot) hud.plot(drawRoutePlot);
  }

  /* 8. GAME STATE */
  /* timeLeft 初始值用本岛时限（不是模板的 60 s）：开局前标题卡那段时间
     右上角显示的就是本岛真实的倒计时，04 岛是 0:46 而不是 1:00。 */
  var phase = 'title', paused = false, score = 0, best = 0, hearts = R.hearts, timeLeft = ISLAND_TIMEOUT;
  var elapsed = 0, spawnTimer = 0, invulnerable = 0, shield = 0, sinceShield = 0, endedAt = 0, fps = 60;
  try { best = Number(window.localStorage.getItem('dsh-game-studio:voxel:best')) || 0; } catch (e) { best = 0; }

  /* 首帧读数：必须在状态变量声明之后同步一次。
     早于这里调用 syncHUD() 会让倒计时显示成 "NaN:NaN"、灯数显示成 "undefined/9"
     （var 提升使 score / timeLeft 在声明语句执行前是 undefined）——开局闪一帧脏值。 */
  syncHUD();
  requestAnimationFrame(syncTopInset);

  function randomLand(minFromHero, shoreOnly) {
    for (var tries = 0; tries < 400; tries++) {
      var index = Math.floor(Math.random() * N * N);
      if (!height[index] || solid[index] || (shoreOnly && !isShore(index))) continue;
      var p = cellCenter(index);
      if (Math.hypot(p.x - hero.x, p.z - hero.z) < minFromHero) continue;
      return p;
    }
    return null;
  }
  function addPickup() {
    if (ISLAND) return; // 岛布局用固定灯位，不刷随机拾取
    var p = randomLand(4, false);
    if (!p) return;
    var node = makeCharacter('pickup', R.pickupSize, MODELS.pickup);
    var glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: GLOW, color: R.palette.accent, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    glow.scale.set(R.pickupSize * 2.4, R.pickupSize * 2.4, 1);
    glow.position.y = R.pickupSize * 0.5;
    glow.visible = !ISLAND;   // 岛模式的收集物是盐袋，大光片会读成悬空黄块
    node.add(glow);
    pickups.push({ x: p.x, z: p.z, phase: Math.random() * 6, node: node, glow: glow });
  }
  function addEnemy() {
    var p = randomLand(9, true) || randomLand(7, false);
    if (!p) return;
    enemies.push({ x: p.x, z: p.z, y: groundAt(p.x, p.z), wobble: Math.random() * 6, node: makeCharacter('enemy', R.enemySize, MODELS.enemy) });
  }
  function clearEntities() {
    if (!ISLAND) enemies.concat(pickups).forEach(function (e) { scene.remove(e.node); });
    else enemies.forEach(function (e) { scene.remove(e.node); });
    enemies = [];
    pickups = [];
  }

  function setPhase(next) {
    phase = next;
    endedAt = performance.now();
    if (next !== 'playing' && drag) { drag = null; joyBase.style.display = 'none'; }
    if (next === 'title') showTitleCard();
    else if (next === 'playing') { hud.hideCard(); startEl.style.display = 'none'; }
    else if (next === 'won') showResultCard(true);
    else if (next === 'lost') showResultCard(false);
    post({ type: 'state', phase: phase, score: score });
  }
  /* 标题卡（进关那一下）：岛名 + 本岛规则。
     原来这里硬编码 01 岛那句「走到灯前点亮它，天黑之前点完九盏。」，
     02–05 四关显示的是同一句 —— 现在读 index.json 的 rule，标题用岛名。 */
  function showTitleCard() {
    startEl.style.display = HUD_OFF ? 'none' : 'block';
    if (!UI) {
      hud.showCard({ kicker: '', title: TITLE || '夜岛', body: '按任意键 / 点击开始' });
      return;
    }
    var portrait = window.innerWidth < window.innerHeight;
    /* 对标锚（D-160）：先告诉玩家"这关像什么"，再给规则。
     * 人对"像愤怒的小鸟"的理解速度，比对"射程 = 2.0 + 配重 × 挂点比"快一个量级。 */
    hud.banner(HUD_SPEC.idLine + (UI.like ? ' · ' + UI.like : ''), UI.name, UI.rule, BAN_MS,
      { top: portrait ? '13%' : '20%' });
    var banEl = hud.el.querySelector('#ydBanner');
    /* 竖屏：标题卡居中会压到左侧读数列（左列宽约 108px），把文字让到右边去 */
    if (portrait && banEl) banEl.style.left = '30%';
  }
  /* 结算卡：读数三宫格 + 两个按钮（再来一次 / 回灯图）。 */
  function showResultCard(won) {
    startEl.style.display = 'none';
    var body = won
      ? (LEVEL_NO > 0
        ? ('第 ' + LEVEL_NO + ' 关交班。' + usedText() + '夜里还有一百零八盏等着。')
        : ('本局点亮 ' + score + ' 盏，最好成绩 ' + best + ' 盏。'))
      : (LEVEL_NO > 0
        ? lostWhy()
        : ('本局点亮 ' + score + ' 盏，最好成绩 ' + best + ' 盏。'));
    var tail = !won ? '按任意键重开本关。'
      : (HUB && LEVEL_NO > 0
        ? (LEVEL_NO < LEVEL_MAX ? '按任意键进第 ' + (LEVEL_NO + 1) + ' 关。'
                                : LEVEL_MAX + ' 座岛全交完班了。按任意键回入口页。')
        : '按任意键重开本关。');
    hud.showCard({
      kicker: HUD_SPEC.idLine,
      title: won ? (LAMP_TOTAL + '盏都亮了') : '天亮了，灯没点完',
      body: body + tail,
      nums: [
        { v: score + '/' + LAMP_TOTAL, k: '点亮' },
        { v: walked.toFixed(1), k: '路程 m' },
        { v: Math.max(0, Math.ceil(timeLeft)) + 's', k: '天光剩' }
      ],
      actions: [
        { label: '再来一次', primary: true, fn: function () { hud.hideCard(); start(); } },
        { label: '回灯图', fn: function () { location.href = '夜岛.html'; } }
      ]
    });
  }
  function start() {
    clearEntities();
    score = 0; hearts = R.hearts; timeLeft = R.duration; elapsed = 0; spawnTimer = 0;
    invulnerable = 0; shield = 0; sinceShield = 0; paused = false;
    DAWN = 0; DAWN_T = 0;
    /* 载重吃水（06）：重开时水位必须回到空载。
       不重置的话 TIDE._v 会带着上一局的水位往下 lerp —— 重开后第一秒水还在半沉，
       实测 B 路线开局读到 0.428 m（上一局留下的），把"空载"这个前提毁掉。 */
    if (TIDE) { TIDE._v = null; TIDE._pin = null; WATER_V = WATER_Y; if (typeof water !== 'undefined') water.position.y = WATER_V; }
    hero.vx = hero.vz = 0;
    clearEntities();
    if (ISLAND) {
      hero.x = (ISLAND.start && ISLAND.start[0]) || (ISLAND.path && ISLAND.path[0][0]) || 0;
      hero.z = (ISLAND.start && ISLAND.start[1]) || (ISLAND.path && ISLAND.path[0][1]) || 0;
      hero.y = groundAt(hero.x, hero.z);
      timeLeft = (ISLAND.layout && ISLAND.layout.timeout) || R.duration;
      ISLAND_LAMPS.forEach(function (lp) {
        lp.lit = false;
        lp.node.visible = true;
        if (lp.glass) lp.glass.visible = false;
        if (lp.glow) lp.glow.visible = false;
        if (lp.pool) lp.pool.visible = false;
        if (lp.streak) lp.streak.visible = false;
        pickups.push({ x: lp.x, z: lp.z, phase: Math.random() * 6, node: lp.node, glow: lp.glow, lamp: lp });
      });
      if (REF) { mirrorAng = [0, 0]; mirrorActive = [true, true]; REF_LIT = {}; }
      // 出生点别压在第一盏灯上（否则开局白送一盏）。沿来路退站的思路不行：
      // 起点就在岸线边，退 2 m 直接进不可走格，主角卡死（实测 -27.39 一步不动）；
      // 退不够 2 m 又还在灯的判定半径内。改成环上找一个"能站住且离灯够远"的点。
      ISLAND_LAMPS.forEach(function (lp) {
        if (Math.hypot(lp.x - hero.x, lp.z - hero.z) >= 2.0) return;
        var ox = hero.x, oz = hero.z, pick = null;
        var bx = (ISLAND.path && ISLAND.path[1]) ? ISLAND.path[1][0] : ox;
        var bz = (ISLAND.path && ISLAND.path[1]) ? ISLAND.path[1][1] : oz;
        var back = Math.atan2(oz - bz, ox - bx);
        [2.2, 1.9, 1.6, 1.3].forEach(function (r) {
          if (pick) return;
          for (var k = 0; k < 12 && !pick; k++) {
            var ang = back + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (Math.PI / 6);
            var tx = ox + Math.cos(ang) * r, tz = oz + Math.sin(ang) * r;
            if (!walkable(tx, tz)) continue;
            var far = true;
            for (var q = 0; q < ISLAND_LAMPS.length; q++) {
              var l2 = ISLAND_LAMPS[q];
              if (Math.hypot(l2.x - tx, l2.z - tz) < 1.6) { far = false; break; }
            }
            if (far) pick = [tx, tz];
          }
        });
        // 实测：岛西端只有这一块能站的地方，第一盏灯就压在出生点上，1.35 m 内没有第二个可站格。
        // 与其把主角传送到岛中间（那样"从最西头出发"就假了），不如认下这条设定：
        // 开局第一盏就在脚下，HUD 从「灯 1」起算，剩下八盏才是要走的路。
        if (pick) { hero.x = pick[0]; hero.z = pick[1]; }
        hero.y = groundAt(hero.x, hero.z);
        window.__spawnInfo = { x: hero.x, z: hero.z, pick: !!pick,
          near: ISLAND_LAMPS.map(function (l4) { return +Math.hypot(l4.x - hero.x, l4.z - hero.z).toFixed(2); }) };
      });
      walked = 0; _lastW = [hero.x, hero.z];   // 出生点的位移不算路程
    } else {
      hero.x = 0; hero.z = 0;
      for (var i = 0; i < R.maxPickups; i++) addPickup();
    }
    /* 岛级开关（D-97）：03 关讲坡度，紫色追人怪会挡台面、也搅乱"绕路 vs 直路"的读法，
     * 由岛侧 noEnemies 关掉。默认不变，01/02 仍按 RULES 走。 */
    if (R.maxEnemies > 0 && !(ISLAND && ISLAND.noEnemies)) { addEnemy(); addEnemy(); }
    sfx('start');
    blip(520, 0.12, 'triangle', 0.07, 780);
    setPhase('playing');
  }
  function finish(won) {
    DAWN_T = 1;   // 结局一律把天推到亮：赢了是天亮着交班，输了是天亮着收工
    if (score > best) { best = score; try { window.localStorage.setItem('dsh-game-studio:voxel:best', String(best)); } catch (e) { /* sandboxed */ } }
    if (won && LEVEL_NO > 0) {
      try {
        var done = JSON.parse(window.localStorage.getItem(PROG_KEY) || '[]');
        if (!Array.isArray(done)) done = [];
        if (done.indexOf(LEVEL_NO) < 0) { done.push(LEVEL_NO); done.sort(function (a, b) { return a - b; }); }
        window.localStorage.setItem(PROG_KEY, JSON.stringify(done));
      } catch (e) { /* sandboxed */ }
    }
    sfx(won ? 'win' : 'lose');
    blip(won ? 660 : 220, 0.5, won ? 'triangle' : 'sawtooth', 0.06, won ? 990 : 110);
    setPhase(won ? 'won' : 'lost');
  }
  /* 风（D-106）：风口区内持续推力。脊上每亮一盏，推力乘 (1 − calmStep)，下限 calmMin。
     风和玩家速度是两个矢量，引擎在位移上叠加，所以"斜着走"才能走直线。 */
  function windVec() {
    if (!WIND || !ISLAND) return null;
    var zn = WIND.zone;
    if (zn && (hero.x < zn.x0 || hero.x > zn.x1 || hero.z < zn.z0 || hero.z > zn.z1)) return null;
    var k = WIND.power, calm = 0;
    for (var wi2 = 0; wi2 < ISLAND_LAMPS.length; wi2++) {
      var Lw = ISLAND_LAMPS[wi2];
      if (!Lw || !Lw.lit) continue;
      if (zn && (Lw.x < zn.x0 || Lw.x > zn.x1 || Lw.z < zn.z0 || Lw.z > zn.z1)) continue;
      calm++;
    }
    /* D-129：原来是线性减（1 − 0.28 × calm），第三盏就碰到系数下限 0.30，
     * 第四盏在数值上什么都没做 —— 和"四盏在风口上"这条关卡骨架直接打架。
     * 改成复利：每盏 ×(1 − calmStep)，四盏 0.60 → 0.43 → 0.31 → 0.22 → 0.18（第四盏压到下限），
     * 逐级都有意义，成片里"关口上的那一排"才成立。 */
    k *= Math.max(WIND.calmMin == null ? 0.30 : WIND.calmMin,
                  Math.pow(1 - (WIND.calmStep == null ? 0.28 : WIND.calmStep), calm));
    window.__windNow = +k.toFixed(3);
    return [WIND.dir[0] * k, WIND.dir[1] * k];
  }
  function usedText() {
    var total = (ISLAND && ISLAND.layout && ISLAND.layout.timeout) || R.duration;
    var u = Math.max(0, (total - timeLeft));
    if (!PAR) return '';
    return '用了 ' + u.toFixed(1) + ' 秒，最省 ' + PAR.toFixed(2) + ' 秒。';
  }
  function parText() {
    if (!PAR) return '';
    return '这条路最省 ' + PAR.toFixed(2) + ' 秒就能点完九盏。';
  }
  /* 输在哪：一句话，必须能让玩家下一次改对一个动作。
   * 绳路关（07/08）的两种死法完全不同 —— "拉不动"（按 R 加股就有救）和
   * "拉得动但来不及"（要换更少的股数）。只说"还剩 N 盏"等于什么都没说。 */
  function lostWhy() {
    if (!RIG) {
      var left = LAMP_TOTAL - score;
      return '还剩 ' + left + ' 盏灭着。' + parText() + '天亮不是失败，是班没交完。';
    }
    var unit = RIG.unit || '道';   /* 07 叫“绕几道”，08 叫“几股绳” */
    var rest = 0, stuck = {}, stuckN = 0, minSum = 0;
    for (var i = 0; i < pickups.length; i++) {
      var p = pickups[i];
      rest++;
      var w = Math.round(p.lamp ? (p.lamp.w || 0) : 0);
      /* 按"玩家现在停在哪一档"判死法：这一档过不了线 = 卡在力上，改动作就能救；
         过得了线却没吊完 = 卡在时间上，要换更少的股数。两种错的改法完全不同。 */
      if (w / RIG.levels[rigLevel] > RIG.pullMax + 1e-6) {
        if (!stuck[w]) { stuck[w] = 0; stuckN++; }
        stuck[w]++;
        continue;
      }
      var best = 0;
      for (var k = 0; k < RIG.levels.length; k++) {
        if (w / RIG.levels[k] <= RIG.pullMax + 1e-6) { best = RIG.levels[k]; break; }
      }
      if (best) minSum += RIG.lift / (RIG.haulSpeed / best);
    }
    if (stuckN) {
      var parts = [], heaviest = 0;
      for (var wk in stuck) {
        if (!stuck.hasOwnProperty(wk)) continue;
        parts.push(stuck[wk] + ' 箱 ' + wk + ' 牛');
        if (+wk > heaviest) heaviest = +wk;
      }
      /* 报出"加到几档才够"：不是"加股数"这种空话，是让玩家直接看到那一步算术 */
      var needLv = RIG.levels[RIG.levels.length - 1];
      for (var q = 0; q < RIG.levels.length; q++) {
        if (heaviest / RIG.levels[q] <= RIG.pullMax + 1e-6) { needLv = RIG.levels[q]; break; }
      }
      return '还剩 ' + rest + ' 箱没吊（' + parts.join('、') + '）。你现在是 ' +
        RIG.levels[rigLevel] + ' ' + unit + '，最重那箱要出 ' +
        Math.round(heaviest / RIG.levels[rigLevel]) + ' 牛，超过 ' + RIG.pullMax +
        ' 牛上限 —— 按 R 加到 ' + needLv + ' ' + unit + '才拉得动。';
    }
    return '还剩 ' + rest + ' 箱没吊，都拉得动，是时间先用完了。这 ' + rest +
      ' 箱用最省的绕法只要 ' + minSum.toFixed(1) + ' 秒起吊 —— 多绕出来的那几秒，就是差的那几秒。';
  }
  /* 卡住的那几箱里最重的一个（用来在文案里报"你现在这一档要出多少牛"） */
  function maxNeedOf(map) {
    var m = 0;
    for (var k in map) { if (map.hasOwnProperty(k) && +k > m) m = +k; }
    return m;
  }
  function canRestart() { return performance.now() - endedAt > 600; }
  /* 结算后按任意键：hub 模式且赢了 → 进下一关；已经是最后一关就回入口页（整条线走完一轮）；
   * 非 hub 模式（单独打开某一关）仍然重开本关。 */
  function advance() {
    if (HUB && phase === 'won' && LEVEL_NO > 0) {
      if (LEVEL_NO < LEVEL_MAX) {
        location.href = 'play-' + String(LEVEL_NO + 1).padStart(2, '0') + '.html?hub=1';
      } else {
        location.href = '夜岛.html';       /* 08 之后：别再"重开最后一关"当通关画面 */
      }
      return;
    }
    start();
  }
  window.__advance = advance;   /* 验收钩子：headless 里合成键盘事件不触发，直接调它 */

  /* 9. INPUT — screen-aligned: right is +x, up is -z (the camera never turns). */
  var keys = {};
  var KEYMAP = { ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right' };
  window.addEventListener('keydown', function (event) {
    if (event.code === 'KeyM') { muted = !muted; return; }
    /* 换绳路（07）：R 键在 直吊 → 一道 → 两道 → 直吊 之间循环。
     * 音高跟着绳结数走（越高越绕），不看 HUD 也听得出换了几道。 */
    if (RIG && event.code === 'KeyR' && phase === 'playing' && !paused) {
      setRigLevel(rigLevel + 1);
      blip(560 + rigLevel * 180, 0.07, 'square', 0.05, 720 + rigLevel * 180);
      return;
    }
    /* 反射岛（09）：E/Q 顺时针转 M1/M2，R/Z 逆时针。15° 一档。 */
    if (REF && phase === 'playing' && !paused) {
      if (event.code === 'KeyE') { stepMirror(0, 1); return; }
      if (event.code === 'KeyR') { stepMirror(0, -1); return; }
      if (event.code === 'KeyQ') { stepMirror(1, 1); return; }
      if (event.code === 'KeyZ') { stepMirror(1, -1); return; }
    }
    /* 热岛（10）：E 加一盆煤，R 清空最近的杆。 */
    if (HEAT && phase === 'playing' && !paused) {
      if (event.code === 'KeyE') { heatAdd(1); return; }
      if (event.code === 'KeyR') { heatAdd(-1); return; }
    }
    /* 跳石岛（12）：空格 / E 按住蓄力，松开起跳。 */
    if (JUMP && phase === 'playing' && !paused) {
      if (event.code === 'Space' || event.code === 'KeyE') { jumpDown(); event.preventDefault(); return; }
    }
    /* 浮力三岛（18/19/20/21）：这几座岛没有投石机，必须排在 TREB 之前，
     * 否则会被"没有投石机就整个跳过"的条件一起吃掉——键盘就全哑了。 */
    if (BUOY && phase === 'playing' && !paused) {
      if (event.code === 'KeyE' || event.code === 'Space') { buoyDown(); event.preventDefault(); return; }
      return;
    }
    if (HOIST && phase === 'playing' && !paused) {
      /* 双筒组：E 换浮筒、空格打气；单筒组：空格或 E 都直接打气 */
      if (HOIST.dual && (event.code === 'KeyE' || (event.key || '').toLowerCase() === 'e')) { hoistCycle(); return; }
      if (event.code === 'Space' || (!HOIST.dual && event.code === 'KeyE')) {
        hoistDown(); event.preventDefault(); return;
      }
      return;
    }
    if (RAFT && phase === 'playing' && !paused) {
      if (event.code === 'KeyE') { raftPick(); return; }
      return;
    }
    if (CARGO && phase === 'playing' && !paused) {
      if (event.code === 'KeyE') { cargoCycle(); return; }
      return;
    }
    /* 投石岛（11）：E 换挂点（近/中/远），F 发射。 */
    if (TREB && phase === 'playing' && !paused) {
      if (event.code === 'KeyE') { trebCycle(); return; }
      if (event.code === 'KeyF') { trebFire(); return; }
    }
    if (phase === 'playing' && event.code === 'KeyP') { paused = !paused; showPause(); return; }
    if (KEYMAP[event.code]) { keys[KEYMAP[event.code]] = true; event.preventDefault(); }
    if (phase !== 'playing' && canRestart()) advance();
  });
  window.addEventListener('keyup', function (event) {
    if (BUOY && (event.code === 'Space' || event.code === 'KeyE')) buoyUp();
    if (HOIST && (event.code === 'Space' || (!HOIST.dual && event.code === 'KeyE'))) hoistUp();
    if (JUMP && (event.code === 'Space' || event.code === 'KeyE')) jumpUp();
    if (KEYMAP[event.code]) keys[KEYMAP[event.code]] = false;
  });
  window.addEventListener('blur', function () { keys = {}; });
  function showPause() {
    if (paused) hud.showCard({ kicker: '', title: '暂停', body: '按 P 继续' });
    else hud.hideCard();
  }
  var drag = null;
  canvas.addEventListener('pointerdown', function (event) {
    canvas.focus();
    if (phase !== 'playing') { if (canRestart()) advance(); return; }
    if (!drag) {
      drag = { id: event.pointerId, x: event.clientX, y: event.clientY, dx: 0, dy: 0 };
      joyBase.style.display = 'block';
      joyBase.style.left = event.clientX + 'px';
      joyBase.style.top = event.clientY + 'px';
      joyKnob.style.transform = 'translate(0px,0px)';
      try { canvas.setPointerCapture(event.pointerId); } catch (e) { /* not captured */ }
    }
  });
  canvas.addEventListener('pointermove', function (event) {
    if (!drag || event.pointerId !== drag.id) return;
    drag.dx = event.clientX - drag.x;
    drag.dy = event.clientY - drag.y;
    var r = 42, d = Math.hypot(drag.dx, drag.dy);
    var kx = d > r ? drag.dx / d * r : drag.dx;
    var ky = d > r ? drag.dy / d * r : drag.dy;
    joyKnob.style.transform = 'translate(' + kx.toFixed(1) + 'px,' + ky.toFixed(1) + 'px)';
  });
  function endDrag(event) {
    if (drag && event.pointerId === drag.id) {
      drag = null;
      joyBase.style.display = 'none';
    }
  }
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);

  function inputDirection() {
    var x = (keys.right ? 1 : 0) - (keys.left ? 1 : 0), z = (keys.down ? 1 : 0) - (keys.up ? 1 : 0);
    if (drag) {
      var length = Math.hypot(drag.dx, drag.dy);
      if (length > 10) { x = drag.dx / length; z = drag.dy / length; }
    }
    var magnitude = Math.hypot(x, z);
    return magnitude > 0 ? { x: x / magnitude, z: z / magnitude } : { x: 0, z: 0 };
  }

  /** Move with sliding: try each axis on its own, and keep a body radius clear of blocked cells. */
  /* 安全网（D-154）：圆形障碍一旦把人身包住，8 方向试探全是墙，人就永久定住。
   * 每次移动前先把"已经在圆里"的人沿半径推出去 —— 宁可瞬移 2 cm，也不留死局。 */
  function pushOutOfBlockers(entity) {
    for (var i = 0; i < BLOCKERS.length; i++) {
      var b = BLOCKERS[i], r = b.r || 0.7;
      var dx = entity.x - b.x, dz = entity.z - b.z, d = Math.hypot(dx, dz);
      if (d < r) {
        if (d < 1e-4) { dx = 0; dz = 1; d = 1; }
        entity.x = b.x + dx / d * (r + 0.02);
        entity.z = b.z + dz / d * (r + 0.02);
      }
    }
  }
  function moveOnIsland(entity, dx, dz, radius) {
    pushOutOfBlockers(entity);
    var ox = entity.x, oz = entity.z;   /* D-91：先记住原地坐标，脱困判断要用它 */
    var nx = entity.x + dx;
    if (walkable(nx + Math.sign(dx) * radius, entity.z) && walkable(nx, entity.z)) entity.x = nx;
    var nz = entity.z + dz;
    if (walkable(entity.x, nz + Math.sign(dz) * radius) && walkable(entity.z * 0 + entity.x, nz)) entity.z = nz;
    /* 直角脱困（D-83）：1 m 体素格 + 0.3 m 身位，在"内直角"里两轴会同时被挡，
     * 人就真的定住了（实测在西礁盘西北角一步不动）。轴分离失败时按 8 方向找一个
     * 能落脚、且与输入方向夹角最小的分量，半身位试探；只在完全不动时才走这条。 */
    /* 原条件是 `entity.x === nx && entity.z === nz`——移动成功时两者恰好相等，
     * 于是"脱困"分支每帧都会再推半身位，主角实际步速成了名义的 1.87 倍（D-91）。
     * 只有一步都没挪动（与进入时的坐标相同）才该脱困。 */
    if (entity.x === ox && entity.z === oz) {
      var wantX = entity.x, wantZ = entity.z;
      var bestDot = -2, bx = 0, bz = 0;
      for (var a = 0; a < 8; a++) {
        var ang = a * Math.PI / 4;
        var ux = Math.cos(ang), uz = Math.sin(ang);
        var sx = entity.x + ux * radius, sz = entity.z + uz * radius;
        if (!walkable(sx, sz)) continue;
        var dot = (ux * dx + uz * dz) / (Math.hypot(dx, dz) || 1);
        if (dot > bestDot) { bestDot = dot; bx = ux; bz = uz; }
      }
      if (bestDot > 0.05) {
        var step = Math.hypot(dx, dz) || radius * 0.5;
        var tx = entity.x + bx * step, tz = entity.z + bz * step;
        if (walkable(tx, tz)) { entity.x = tx; entity.z = tz; }
      }
      void wantX; void wantZ;
    }
  }


  /* 主角步态（D-90）：相位按"走过的米数"推进，速度定量，脚不会打滑；
   * 停住时 0.2 秒内收回站立姿势，并留一点呼吸起伏，别像断电的模型。 */
  function animateHeroRig(dt) {
    var body = hero.node.userData.body;
    var rig = body && body.userData && body.userData.rig;
    if (!rig || !rig.armR) return;
    var A = rig.armL, B = rig.armR, P = rig.pole;
    if (rigArmHold > 0) rigArmHold = Math.max(0, rigArmHold - dt);
    var HIP = rig.hip || 1.46;

    /* ① 起吊：两条手臂交替泵绳，身体随节奏下沉前倾 —— 这是"人在拉"，不是"人在等"。
     *    4.36 s 的静止等待在成片里就是死时间，手上有动作，这一吊才有重量。 */
    if (haul) {
      var pm = Math.sin((haul.t || 0) * 7.2);
      var ampA = rigArmHold > 0 ? 0.05 : 0.40;   /* 换档那 0.18 s 手停住 */
      A.rotation.x = -0.58 + pm * ampA;
      B.rotation.x = -0.58 - pm * ampA;
      rig.body.position.y = -0.055 + Math.abs(pm) * 0.030;
      rig.body.rotation.x = 0.11 + Math.abs(pm) * 0.025;
      rig.legL.rotation.x = 0.07; rig.legR.rotation.x = -0.07;
      rig.legL.position.y = HIP - 0.03; rig.legR.position.y = HIP - 0.03;
      if (P) P.rotation.x = pm * 0.10;
      return;
    }
    /* ② 松手 / 泄力坠落：手往上扬、人往后仰 —— 绳一松，人会先失衡 */
    var letGo = Math.max(rigDrop ? 1 : 0, Math.min(1, rigSlack * 1.4));
    if (letGo > 0.02) {
      A.rotation.x = 0.55 * letGo; B.rotation.x = 0.66 * letGo;
      rig.body.rotation.x = -0.13 * letGo;
      rig.body.position.y = -0.02 * letGo;
      rig.legL.rotation.x = -0.20 * letGo; rig.legR.rotation.x = 0.12 * letGo;
      rig.legL.position.y = HIP; rig.legR.position.y = HIP;
      if (P) P.rotation.x = 0.24 * letGo;
      return;
    }
    /* ③ 拽不动：手臂被绳拉直在身前，人往后坐、屈膝 */
    if (rigTry && rigBlock > 0.35) {
      var kb = Math.min(1, rigBlock);
      A.rotation.x = -0.42 * kb; B.rotation.x = -0.42 * kb;
      rig.body.rotation.x = -0.10 * kb;
      rig.body.position.y = -0.05 * kb;
      rig.legL.rotation.x = 0.18 * kb; rig.legR.rotation.x = -0.11 * kb;
      rig.legL.position.y = HIP - 0.045 * kb; rig.legR.position.y = HIP - 0.045 * kb;
      if (P) P.rotation.x = 0;
      return;
    }
    /* ④ 走：手臂与腿反相对摆；站：呼吸微摆 */
    rig.body.rotation.x = 0;
    var sp = Math.hypot(hero.vx, hero.vz);
    var gate = Math.min(1, sp / (R.heroSpeed || 2.6));
    hero.phase = (hero.phase || 0) + sp * dt * 3.1;
    hero.gate = lerp(hero.gate == null ? 0 : hero.gate, gate, Math.min(1, dt * 9));
    var amp = 0.52 * hero.gate;
    var sw = Math.sin(hero.phase);
    rig.legL.rotation.x = sw * amp;
    rig.legR.rotation.x = -sw * amp;
    A.rotation.x = -sw * amp * 0.85;
    B.rotation.x = sw * amp * 0.85;
    /* 每步一次的上下起伏 + 站立时的呼吸 */
    var bob = Math.abs(Math.cos(hero.phase)) * 0.026 * hero.gate + Math.sin(hero.phase * 0.5) * 0.006 * (1 - hero.gate);
    rig.body.position.y = bob;
    rig.legL.position.y = HIP + bob * 0.35;
    rig.legR.position.y = HIP + bob * 0.35;
    if (P) P.rotation.x = sw * amp * 0.12;
  }

  /* 10. UPDATE */
  var _upd = 0;
  function update(dt, now) {
    RT_T += dt;
    _upd++;
    if (phase === 'playing' && !paused) {
      elapsed += dt;
      timeLeft = Math.max(0, timeLeft - dt);
      invulnerable = Math.max(0, invulnerable - dt);
      shield = Math.max(0, shield - dt);

      if (TIDE && TIDE._pin != null) {
        WATER_V = TIDE._pin; water.position.y = WATER_V;
      } else if (TIDE && TIDE.mode === 'load') {
        /* 载重吃水（D-132，06 岛）：水位不看时间，看灯数 —— 点亮的每一盏灯就是往栈桥上装一箱货。
         * 目标水位按 LAMP_TOTAL 均分，过渡用 lerp 平滑（0.5 s 左右），
         * 这样"每装一盏，船沉一格"是看得见的一次下沉，不是瞬移。 */
        var lf = LAMP_TOTAL ? Math.max(0, Math.min(1, score / LAMP_TOTAL)) : 0;
        var lwant = WATER_Y + (TIDE.rise || 0.95) * lf;
        TIDE._v = (TIDE._v == null) ? WATER_Y : lerp(TIDE._v, lwant, Math.min(1, dt * 3.0));
        WATER_V = TIDE._v;
        water.position.y = WATER_V;
      } else if (TIDE) {
        var tk = Math.min(1, elapsed / (TIDE.over || 20));
        var te = TIDE.ease === false ? tk : tk * tk * (3 - 2 * tk);
        WATER_V = WATER_Y + (TIDE.rise || 0.95) * te;
        water.position.y = WATER_V;
      }
      var dir = inputDirection();
      var fdir = haul ? null : followDirection(dt);   /* 吊装时路线也不能往前推：人没动，F.t 会攒到 6 s 把路点自动跳过 */
      if (fdir) dir = fdir;
      /* 吊装中（07）：人是站住的 —— 手在收绳，脚不能动。
       * 这一条同时压住了手操和演走：不然录片时人会一边拽一边往前走。 */
      if (haul) dir = { x: 0, z: 0 };
      if (haul ? false : !walkRouteStep(dt)) {
        /* 上坡变慢（D-87）：03 岛的知识点是"坡度/分力"，脚步是唯一能承载它的手感。
         * 按前方 0.6 m 的高差取瞬时坡度，坡越陡脚程掉得越多；平坦地面恒为 1。
         * 只在岛开了 rampSlow 时生效，01/02 的脚感一点不动。 */
        var pace = 1;
        if (ISLAND && ISLAND.rampSlow && (dir.x || dir.z)) {
          /* 采样距离取 1.0 m（一级台阶的踏面宽度）：用 0.6 m 会在台阶边缘读到
           * "一整级高差 / 0.6"，把 0.36 的缓坡误算成 0.6，人就被自己的机制冻在原地。 */
          var hHere = groundYAt(hero.x, hero.z);
          var hAhead = groundYAt(hero.x + dir.x * 1.0, hero.z + dir.z * 1.0);
          var slope = Math.min(0.75, Math.max(0, (hAhead - hHere) / 1.0));
          /* 陡坡打滑（D-88）：坡度超过 rampKnee 之后不再线性变慢，而是"推不上去"，
           * 于是 5 m 缓坡反而比 3 m 陡坡省时间——这一关的"短不等于快"就落在这里。 */
          var knee = (ISLAND.rampKnee == null) ? 0.45 : ISLAND.rampKnee;
          var over = Math.max(0, slope - knee);
          pace = 1 / (1 + slope * ISLAND.rampSlow + over * over * ((ISLAND.rampKneeK == null) ? 60 : ISLAND.rampKneeK));
          /* 脚程再平滑一次：跨越台阶边界时坡度会瞬跳，不平滑会一冲一顿。 */
          hero.paceS = lerp(hero.paceS == null ? 1 : hero.paceS, pace, Math.min(1, dt * 8));
          pace = hero.paceS;
        }
        /* 涉水（D-99）：脚面以下有水就抬不动腿，水越深越慢；再深就归 deep 规则管 */
        if (TIDE) {
          var gW = groundYAt(hero.x, hero.z);
          if (gW < WATER_V - 0.03) {
            var wd = Math.min(1, (WATER_V - gW) / 0.8);
            pace *= 1 - (1 - (TIDE.wade == null ? 0.42 : TIDE.wade)) * (0.45 + wd * 0.55);
            hero.paceS = pace;
          }
        }
        hero.vx = lerp(hero.vx, dir.x * R.heroSpeed * pace, Math.min(1, dt * 12));
        hero.vz = lerp(hero.vz, dir.z * R.heroSpeed * pace, Math.min(1, dt * 12));
        if (TIDE && TIDE.deep) {
          var tx2 = hero.x + hero.vx * dt, tz2 = hero.z + hero.vz * dt;
          if (groundYAt(tx2, tz2) < WATER_V - TIDE.deep) { hero.vx = 0; hero.vz = 0; }
        }
        moveOnIsland(hero, hero.vx * dt, hero.vz * dt, 0.3);
        /* 风是外力，单独走一遍碰撞，被墙挡住就停在墙边，不会穿模 */
        var wv2 = windVec();
        if (wv2) moveOnIsland(hero, wv2[0] * dt, wv2[1] * dt, 0.3);
        if (Math.abs(hero.vx) + Math.abs(hero.vz) > 0.4) hero.facing = Math.atan2(hero.vx, hero.vz);
        animateHeroRig(dt);
      }
      // 路程累计放在 update 里：HUD 块只走 rAF，headless 出片时 rAF 被节流，读数会一直是 0。
      if (_lastW) walked += Math.hypot(hero.x - _lastW[0], hero.z - _lastW[1]);
      _lastW = [hero.x, hero.z];
      if (Math.abs(DAWN - DAWN_T) > 0.001) DAWN = lerp(DAWN, DAWN_T, Math.min(1, dt * 0.9));
      renderer.toneMappingExposure = BASE_EXPOSURE * (1 - 0.16 * DAWN);

      spawnTimer += dt;
      if (spawnTimer >= R.enemySpawnEvery && enemies.length < R.maxEnemies && !(ISLAND && ISLAND.noEnemies)) { spawnTimer = 0; addEnemy(); }
      var speed = R.enemySpeed + R.enemySpeedGrowth * elapsed;
      for (var i = 0; i < enemies.length; i++) {
        var e = enemies[i], tx = hero.x - e.x, tz = hero.z - e.z, dist = Math.hypot(tx, tz) || 1;
        var ax = tx / dist, az = tz / dist;
        for (var j = 0; j < enemies.length; j++) {
          if (i === j) continue;
          var ox = e.x - enemies[j].x, oz = e.z - enemies[j].z, od = Math.hypot(ox, oz);
          if (od > 0 && od < 1.6) { ax += ox / od * 0.8; az += oz / od * 0.8; }
        }
        var al = Math.hypot(ax, az) || 1;
        if (shield > 0 && dist < 3) { ax = -tx / dist; az = -tz / dist; al = 1; }
        moveOnIsland(e, ax / al * speed * dt, az / al * speed * dt, 0.3);
        if (dist < (R.heroSize + R.enemySize) * 0.36) {
          if (shield > 0) { moveOnIsland(e, -tx / dist * 1.2, -tz / dist * 1.2, 0.3); }
          else if (invulnerable <= 0) {
            hearts -= 1;
            invulnerable = 1.4;
            moveOnIsland(hero, -tx / dist * 1.4, -tz / dist * 1.4, 0.3);
            sfx('hit');
            blip(180, 0.25, 'square', 0.05, 90);
            if (hearts <= 0) { finish(false); return; }
          }
        }
      }
      if (REF) {
        /* 反射岛（09）：每帧跑一次 2D 光路，光带跟着镜面转角走，灯按光路点亮。 */
        reflectStep();
      } else if (HEAT) {
        /* 热岛（10）：杆长每帧跟煤量走，闸按"一束三根全进窗"才抬，闸开即灯亮。 */
        heatStep(dt);
      } else if (JUMP) {
        /* 跳石岛（12/13）：蓄力、起跳、落地判"在不在石头上"，站上去灯就亮。
         * 13 关另有对手在同一条石线上推进（raceStep）—— 它不等你。 */
        jumpStep(dt);
        jumpApply();
        raceStep(dt);
        raceApply();
      } else if (BUOY) {
        /* 浮力岛（01）：按住加盐、松开回淡，盐水密度一变，九只球的悬浮高度跟着变。 */
        buoyStep(dt);
      } else if (HOIST) {
        /* 打捞岛（01-B-1）：按住往浮筒里打气，浮力涨到超过沉物重量，它才离底。 */
        hoistStep(dt);
      } else if (RAFT) {
        /* 渡口筏（01-C-1）：每只筏配一只货，吃水正好压到线。 */
        raftStep(dt);
      } else if (CARGO) {
        /* 货舱岛（01-A-2）静态；涨潮池（01-A-3）的潮水由 cargoBuild 里的独立时钟推。 */
      } else if (TREB) {
        /* 投石岛（11）：臂回落、弹丸走抛物线、落地判命中，灯按命中亮。 */
        trebStep(dt);
        trebApply();
      } else if (RIG) {
        /* 绳路岛（07）：走进不再"自动点亮"，而是"开始吊" —— 吊完才计数。
         * 这是这一关唯一的教学点：同一箱，绕得越多拉得越轻，但吊得越久。
         * 拉不动时不进吊装态，只给一次低频提示 + 事件，让玩家自己去按 R。 */
        if (rigBlock > 0) {
          rigBlock = Math.max(0, rigBlock - dt);
          /* 绷满一秒，人就松手了：绳从"绷直"转成"耷下来"。
           * 不补这一下，"拉不动"就没有结束动作 —— 画面只会突然变空。 */
          if (rigBlock === 0 && rigTry && !haul && !rigDrop && rigSlackHold <= 0) {
            rigSlackPk = rigTry; rigSlack = 0; rigSlackHold = 1.05; rigSlackRamp = 4.5;
            post({ type: 'rig-release' });
          }
        }
        /* 泄力坠落：越落越快，绳同时松下来。落地一记闷响 + 箱微压一下。 */
        if (rigDrop) {
          rigDrop.t += dt;
          var dk = Math.min(1, rigDrop.t / rigDrop.dur);
          var dy = rigDrop.y1 + (rigDrop.y0 - rigDrop.y1) * (dk * dk);
          if (rigDrop.pk && rigDrop.pk.node) rigDrop.pk.node.position.y = dy;
          if (rigDrop.pk && rigDrop.pk.crate) rigDrop.pk.crate.rotation.z = Math.sin(rigDrop.t * 21) * 0.02;
          drawRigRopes(rigDrop.pk.x, dy, rigDrop.pk.z, 0);
          if (dk >= 1) {
            if (rigDrop.pk && rigDrop.pk.crate) rigDrop.pk.crate.scale.y = 0.86;
            sfx('hit');
            blip(92, 0.24, 'square', 0.055, 56);
            post({ type: 'rig-land' });
            rigDrop = null; rigSlackHold = 1.05; rigSlack = 0; rigSlackRamp = 7.0;
          }
        } else if (rigSlackHold > 0 && rigSlackPk && rigSlackPk.node) {
          /* 落地后绳还耷着：这一段是"松"唯一能被看见的时间，别急着收 */
          rigSlackHold = Math.max(0, rigSlackHold - dt);
          if (rigSlackRamp > 0) rigSlack = Math.min(1, rigSlack + dt * rigSlackRamp);
          drawRigRopes(rigSlackPk.x, rigSlackPk.node.position.y, rigSlackPk.z, rigSlack);
          if (rigSlackHold < 0.86 && rigSlackPk.crate) rigSlackPk.crate.scale.y = 1;
          if (rigSlackHold === 0) { rigSlack = 0; rigSlackPk = null; rigSlackRamp = 0; }
        }
        /* 拉不动的箱子要"发抖但不起"：只有位移能证明力真落在箱上。
         * 光靠 HUD 一个数字，观众看不出"人在使劲、箱子纹丝不动"。 */
        if (rigTry && rigTry.node) {
          if (rigBlock > 0) {
            var tr = Math.min(1, rigBlock / 0.5);
            rigTry.node.position.x = rigTry.x + Math.sin(RT_T * 47) * 0.016 * tr;
            rigTry.node.position.z = rigTry.z + Math.cos(RT_T * 39) * 0.011 * tr;
            if (rigTry.crate) rigTry.crate.rotation.z = Math.sin(RT_T * 43) * 0.013 * tr;
          } else if (!haul) {
            rigTry.node.position.x = rigTry.x;
            rigTry.node.position.z = rigTry.z;
            if (rigTry.crate) rigTry.crate.rotation.z = 0;
            rigTry = null;
          }
        }
        /* 绳只在"正吊着"或"绷着拉不动"这两种时候出现 —— 其余时候收起来，画面才干净 */
        if (!haul && !rigDrop && !(rigSlackHold > 0) && !(rigBlock > 0 && rigTry)) hideRigRopes();
        if (haul) {
          if (!RIG_FREEZE) haul.t += dt;      /* 录片钩子可冻结在最高点，箱不动、绳不松 */
          if (haul.pk.node) {
            var pf = Math.min(1, haul.t / haul.total);
            haul.pk.node.position.y = haul.y0 + pf * (RIG.lift || 1.2);
            if (haul.pk.crate) haul.pk.crate.rotation.z = Math.sin(haul.t * 19) * 0.022;
            /* 绳：从臂端（n 股）拉到箱顶，长度实时跟着变；动滑轮块随箱一起升 */
            drawRigRopes(haul.pk.x, haul.pk.node.position.y, haul.pk.z);
          }
        } else if (rigBlock > 0 && rigTry && rigTry.node) {
          /* 绷直的绳：力出满了，箱还在台面上 —— 这就是"拉不动"的样子 */
          drawRigRopes(rigTry.node.position.x, rigTry.node.position.y, rigTry.node.position.z);
        }
        if (haul && !RIG_FREEZE) {
          /* 收绳的"咔啦咔啦"：每 0.3 s 一记，音高随进度往上走 —— 听得出绳在收、快到头 */
          if (haul.t >= (haul.nextTick || 0)) {
            haul.nextTick = (haul.nextTick || 0) + 0.30;
            blip(170 + 250 * Math.min(1, haul.t / haul.total), 0.055, 'square', 0.026);
          }
          if (haul.t >= haul.total) {
            var hp = haul.pk;
            var hi = pickups.indexOf(hp);
            if (hi >= 0) {
              if (hp.lamp) {                       // 灯留在原地，亮给你看
                lampVisual(hp.lamp, true);
              } else { hp.node.visible = false; if (hp.pool) hp.pool.visible = false; if (hp.streak) hp.streak.visible = false; }
              if (hp.node) hp.node.position.y = haul.y0;   /* 货卸回台面：灯立在地上，不悬在半空 */
              if (rigRopes.length) hideRigRopes();
              if (hp.crate) hp.crate.rotation.z = 0;
              pickups.splice(hi, 1);
              score += 1;
              burst(hp.x, groundAt(hp.x, hp.z) + R.pickupSize * 0.6, hp.z);
              sfx('lantern');
              blip(880, 0.1, 'triangle', 0.06, 1320);
              post({ type: 'state', phase: phase, score: score });
            }
            haul = null;
          }
        } else if (!haul && !rigDrop && !(rigSlackHold > 0)) {
          var nb = null, nbd = 1e9;
          for (var q = 0; q < pickups.length; q++) {
            var pd = Math.hypot(pickups[q].x - hero.x, pickups[q].z - hero.z);
            if (pd < nbd) { nbd = pd; nb = pickups[q]; }
          }
          if (nb && nbd < (R.heroSize + R.pickupSize) * 0.38) {
            var need = rigNeed(nb);
            if (need > RIG.pullMax + 1e-6) {
              rigTry = nb;
              if (rigBlock <= 0) {
                rigBlock = 1.0;
                blip(150, 0.22, 'square', 0.05, 80);
                post({ type: 'rig-block', need: Math.round(need), w: nb.lamp ? nb.lamp.w : 0, level: RIG.levels[rigLevel] });
              }
            } else {
              rigTry = null;
              haul = { pk: nb, t: 0, total: rigHaulSeconds(), y0: nb.node ? nb.node.position.y : 0, nextTick: 0.10 };
              blip(210, 0.16, 'sawtooth', 0.05, 120);   /* 绞盘咬合：一记低沉的"咔" */
              post({ type: 'rig-haul', total: +haul.total.toFixed(2), level: RIG.levels[rigLevel], w: nb.lamp ? nb.lamp.w : 0 });
            }
          }
        }
      } else {
      if (!REF) for (var k = pickups.length - 1; k >= 0; k--) {
        var p = pickups[k];
        if (Math.hypot(p.x - hero.x, p.z - hero.z) < (R.heroSize + R.pickupSize) * 0.38) {
          if (ISLAND) {
            if (p.lamp) {                       // 灯留在原地，亮给你看
              lampVisual(p.lamp, true);
            } else { p.node.visible = false; if (p.pool) p.pool.visible = false; if (p.streak) p.streak.visible = false; }
          } else scene.remove(p.node);
          pickups.splice(k, 1);
          score += 1;
          burst(p.x, groundAt(p.x, p.z) + R.pickupSize * 0.6, p.z);
          sfx('lantern');
          blip(880, 0.1, 'triangle', 0.06, 1320);
          post({ type: 'state', phase: phase, score: score });
          if (R.shield.enabled && R.shield.every > 0 && ++sinceShield >= R.shield.every) {
            sinceShield = 0;
            shield = R.shield.seconds;
            blip(440, 0.35, 'sine', 0.06, 1100);
          }
        }
      }
      }
      if (!ISLAND) while (pickups.length < R.maxPickups) addPickup();
      if (ISLAND) {
        if (score >= ISLAND_LAMPS.length && !FILM_HOLD) {
          /* 热岛（10）：九盏灯亮只说明三束杆都进了窗，闸还在往上抬的动画里。
           * 不等抬到位就结算，画面上是"闸只抬了四厘米就赢了"——玩家根本看不到门开。
           * 所以热岛多等一个条件：三块闸都抬到 gateLift 的九成（约 0.5 s）。 */
          if (HEAT) {
            var liftedAll = true;
            heatGateM.forEach(function (g) { if (g.lift < (HEAT.gateLift || 0.46) * 0.9) liftedAll = false; });
            if (!liftedAll) { /* 再抬一会儿 */ } else { finish(true); return; }
          } else { finish(true); return; }
        }
      }
      if (timeLeft <= 0) finish(!ISLAND);
    }

    // Animate everything, also behind the cards.
    var t = now / 1000;
    hero.y = lerp(hero.y, groundAt(hero.x, hero.z), Math.min(1, dt * 14));
    // 演走是直接改坐标、vx/vz 记不到，用帧间位移判定"在走"，否则人像滑行
    if (hero._px === undefined) { hero._px = hero.x; hero._pz = hero.z; }
    var stepDist = Math.hypot(hero.x - hero._px, hero.z - hero._pz);
    hero._px = hero.x; hero._pz = hero.z;
    var moving = (stepDist > 0.004 || Math.hypot(hero.vx, hero.vz) > 0.5) && phase === 'playing';
    var pulling = (haul && haul.pk) || (rigBlock > 0 && rigTry);
    if (haul && haul.pk) hero.facing = Math.atan2(haul.pk.x - hero.x, haul.pk.z - hero.z);
    else if (pulling && rigTry) hero.facing = Math.atan2(rigTry.x - hero.x, rigTry.z - hero.z);
    var heroBody = hero.node.userData.body;
    /* 摇绳时人往后退半步（只挪画面，不挪判定）：站位和箱子的南北关系固定，
     * 相机在南边，人不退这一下就正好把刚吊起来的箱挡在自己身上。 */
    var hox = 0, hoz = 0;
    if (pulling && (haul && haul.pk || rigTry)) {
      var pkx = haul && haul.pk ? haul.pk.x : rigTry.x;
      var pkz = haul && haul.pk ? haul.pk.z : rigTry.z;
      var ddx = hero.x - pkx, ddz = hero.z - pkz, dl = Math.hypot(ddx, ddz) || 1;
      var PB = RIG.pushback != null ? RIG.pushback : 0.34;
      hox = ddx / dl * PB; hoz = ddz / dl * PB;
    }
    if (jumpFly) {
      /* 位移在起飞那一刻就定了，这里只把 node 沿抛物线拉过去 —— 落点判定不依赖动画。 */
      var jk = Math.min(1, jumpFly.tt / jumpFly.T);
      hero.node.position.set(
        jumpFly.x0 + (jumpFly.x1 - jumpFly.x0) * jk,
        JUMP_TOP + Math.sin(jk * Math.PI) * jumpFly.h,
        jumpFly.z0 + (jumpFly.z1 - jumpFly.z0) * jk);
    } else {
      hero.node.position.set(hero.x + hox, hero.y + (moving ? Math.abs(Math.sin(t * 12)) * 0.12 : Math.sin(t * 2.4) * 0.03), hero.z + hoz);
    }
    heroShadow.position.set(hero.x, groundAt(hero.x, hero.z) + 0.04, hero.z);
    /* 兜底：某些岛（10）在建灯那段之前就被前面某句中断，heroKey 是 undefined，
     * 一进 playing 就在这里炸 —— update 一崩，整套机制（heat）都不跑。
     * 这里直接给一个惰性补光，宁可少一盏近景顶光，也不能让整帧停摆。 */
    if (!heroKey) {
      heroKey = new THREE.PointLight('#ffd7a8', 0.85, 6.0, 2);
      heroKey.position.set(0, 0, 0);
      scene.add(heroKey);
    }
    heroKey.position.set(hero.x + HKEY[0], hero.y + HKEY[1], hero.z + HKEY[2]);
    if (heroBody.userData.sprite) heroBody.material.rotation = moving ? Math.sin(t * 12) * 0.06 : 0;
    else {
      heroBody.rotation.y = lerp(heroBody.rotation.y, hero.facing, Math.min(1, dt * 10));
      heroBody.rotation.x = lerp(heroBody.rotation.x, pulling ? (-0.17 + Math.sin(RT_T * 7.2) * 0.05) : (moving ? 0.055 : 0), Math.min(1, dt * 8));
      // 走路左右微摆：没有四肢也让它像在迈步，而不是滑过去
      heroBody.rotation.z = lerp(heroBody.rotation.z, moving ? Math.sin(t * 6) * 0.035 : 0, Math.min(1, dt * 8));
    }
    if (hero.userLamp) hero.userLamp.intensity = 1.15 + Math.sin(t * 9.1) * 0.09 + Math.sin(t * 23.7) * 0.05;
    hero.node.visible = invulnerable <= 0 || Math.floor(t * 12) % 2 === 0;
    bubble.visible = !ISLAND && shield > 0;
    bubble.material.opacity = 0.16 + Math.sin(t * 8) * 0.06;

    for (var m = 0; m < enemies.length; m++) {
      var en = enemies[m], body = en.node.userData.body;
      en.y = lerp(en.y, groundAt(en.x, en.z), Math.min(1, dt * 10));
      en.node.position.set(en.x, en.y + Math.abs(Math.sin(t * 6 + en.wobble)) * 0.1, en.z);
      if (!body.userData.sprite) body.rotation.y = Math.atan2(hero.x - en.x, hero.z - en.z) + Math.sin(t * 5 + en.wobble) * 0.15;
    }
    for (var n = 0; n < pickups.length; n++) {
      var pk = pickups[n], pb = pk.node.userData.body;
      /* 正在吊的那一箱归 RIG 段管：这里每帧把灯钉回地面，
         会把 1.2 m 的升程当场抹平（实测箱纹丝不动、只有读数在动）。 */
      if (haul && haul.pk === pk) continue;
      if (rigBlock > 0 && rigTry === pk) continue;   /* 拉不动时的发抖也归 RIG 段管 */
      if (pk.lamp) { pk.node.position.set(pk.x, groundAt(pk.x, pk.z) + 0.15, pk.z); continue; }
      pk.node.position.set(pk.x, groundAt(pk.x, pk.z) + 0.15 + Math.sin(t * 2.6 + pk.phase) * 0.14, pk.z);
      if (!pb.userData.sprite) pb.rotation.y = t * 0.9 + pk.phase;
      var pulse = 1 + Math.sin(t * 4 + pk.phase) * 0.12;
      pk.glow.scale.set(R.pickupSize * 2.4 * pulse, R.pickupSize * 2.4 * pulse, 1);
    }
    for (var q = 0; q < SPARKS; q++) {
      var s = sparks[q];
      if (s.life > 0) {
        s.life -= dt; s.vy -= 9 * dt;
        s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt;
      }
      dummy.position.set(s.x, s.y, s.z);
      dummy.rotation.set(t * 3 + q, t * 2, 0);
      dummy.scale.setScalar(s.life > 0 ? R.sparkSize * Math.min(1, s.life * 2) : 0);
      dummy.updateMatrix();
      sparkMesh.setMatrixAt(q, dummy.matrix);
    }
    sparkMesh.instanceMatrix.needsUpdate = true;
    var fp = flyGeo.attributes.position;
    for (var w = 0; w < FLY_COUNT; w++) {
      var b = w * 4;
      fp.setXYZ(w, flyBase[b] + Math.sin(t * 0.4 + flyBase[b + 3]) * 1.6, flyBase[b + 1] + Math.sin(t * 1.1 + flyBase[b + 3]) * 0.5, flyBase[b + 2] + Math.cos(t * 0.35 + flyBase[b + 3]) * 1.6);
    }
    fp.needsUpdate = true;
    water.material.color.set(R.palette.water).multiplyScalar(0.94 + Math.sin(t * 0.8) * 0.04);
  }

  /* 11. CAMERA — a fixed angle that follows the hero; portrait screens pull back. */
  var PITCH = 47 * Math.PI / 180;
  var focus = new THREE.Vector3(0, groundAt(0, 0), 0);
  function cameraDistance() {
    var aspect = camera.aspect;
    return aspect >= 1 ? 31 : 31 + (1 - aspect) * 34;
  }
  // 出片机位：一个固定机位撑不起 60 秒片。__cam 切镜，duration>0 时平滑过渡。
  var SHOT = { name: null, t: 0, dur: 0, from: null, fromFov: 38, p: 0 };
  var BASE_POS = new THREE.Vector3(), BASE_FOCUS = new THREE.Vector3();
  /* 天亮：这一关的前提是"天亮之前点完九盏"，灯没点完天却还是夜，卡上的"天亮了"就是假话。
   * DAWN 从 0 慢慢推到 1：天空整条渐变、雾、月光一起转亮，2 秒走完，避免硬切。 */
  var DAWN = 0, DAWN_T = 0;
  /* 天亮压曝光（D-90）：黎明把天空整条推亮之后，1.4 档曝光会把盐滩冲成一片灰白，
   * 所以曝光随 DAWN 往下收 16%，天亮那一下才有"太阳出来、东西反而更实"的观感。 */
  var BASE_EXPOSURE = (window.ISLAND && window.ISLAND.expoK) || 1.16;
  var DAWN_SKY = [[0, '#243a59'], [0.5, '#5d7896'], [0.88, '#a6b7c4'], [1, '#e2cfb6']];
  function lerpHex(a, b, t) {
    var pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
    var r = Math.round(((pa >> 16) & 255) * (1 - t) + ((pb >> 16) & 255) * t);
    var g = Math.round(((pa >> 8) & 255) * (1 - t) + ((pb >> 8) & 255) * t);
    var bl = Math.round((pa & 255) * (1 - t) + (pb & 255) * t);
    return '#' + ((1 << 24) + (r << 16) + (g << 8) + bl).toString(16).slice(1);
  }
  window.__water = function (v) {   /* 出图用：直接把水位钉在某个值（不受时间推进） */
    if (v !== undefined) { WATER_V = v; if (typeof water !== 'undefined') water.position.y = WATER_V; if (TIDE) TIDE._pin = v; }
    return WATER_V;
  };
  window.__sun = function (i, shadow) {   /* 调光实验：强度 / 关阴影 */
    if (i !== undefined) sun.intensity = i;
    if (shadow !== undefined) sun.castShadow = !!shadow;
    return { i: sun.intensity, shadow: sun.castShadow, pos: sun.position.toArray().map(function (v) { return +v.toFixed(2); }) };
  };
  window.__waterInfo = function () { return { v: +WATER_V.toFixed(3), base: WATER_Y, tide: TIDE ? { rise: TIDE.rise, over: TIDE.over, deep: TIDE.deep } : null }; };
  window.__dawn = function (v) { DAWN_T = clamp(v, 0, 1); return DAWN_T; };
  window.__dawnSet = function (v) { DAWN = DAWN_T = clamp(v, 0, 1); return DAWN; };
  window.__dawnState = function () { return +DAWN.toFixed(3); };

  function shotPreset(name, A0, F0, p) {
    var V = A0.clone().sub(F0);
    var flat = new THREE.Vector3(V.x, 0, V.z);
    if (flat.lengthSq() < 1e-6) flat.set(0, 0, 1);
    var dir = flat.clone().normalize();
    var out = { pos: A0.clone(), focus: F0.clone(), fov: 38 };
    if (name === 'wide') { out.fov = 38; }
    else if (name === 'mid') { out.pos.copy(F0).addScaledVector(V, 0.62); out.focus.copy(F0); out.fov = 34; }
    else if (name === 'low') {
      out.pos.copy(F0).add(flat.clone().multiplyScalar(1.02)).add(new THREE.Vector3(0, Math.max(1.6, V.y * 0.22), 0));
      out.focus.copy(F0).add(new THREE.Vector3(0, 0.6, 0)); out.fov = 40;
    } else if (name === 'high') {
      out.pos.copy(F0).add(new THREE.Vector3(V.x * 1.05, V.y * 1.75, V.z * 1.05)); out.focus.copy(F0); out.fov = 38;
    } else if (name === 'pool') {
      var L = (ISLAND.lamps || []).slice(-3), c = new THREE.Vector3();
      L.forEach(function (l) { c.add(new THREE.Vector3(l.x, (l.y || 1) + 0.7, l.z)); });
      if (L.length) c.multiplyScalar(1 / L.length); else c.copy(F0);
      out.pos.copy(c).addScaledVector(dir, 13).add(new THREE.Vector3(0, 5.2, 0));
      out.focus.copy(c); out.fov = 36;
    } else if (name === 'follow') {
      var h = new THREE.Vector3(hero.x, (hero.y || 0) + 0.9, hero.z);
      out.pos.copy(h).addScaledVector(dir, 5.4).add(new THREE.Vector3(0, 1.55, 0));
      out.focus.copy(h).add(new THREE.Vector3(0, 0.5, 0)); out.fov = 34;
    } else if (name === 'dolly') {
      var k = 1.45 - 0.55 * clamp(p, 0, 1);
      out.pos.copy(F0).add(new THREE.Vector3(V.x * k, V.y * (1.15 - 0.15 * clamp(p, 0, 1)), V.z * k));
      out.focus.copy(F0); out.fov = 38 - 3 * clamp(p, 0, 1);
    }
    return out;
  }
  /* 录片专用机位（D-93）：placeCamera 每帧都会把相机写回岛屿固定机位，
   * 所以脚本里直接改 camera.position 会被下一帧冲掉（前两次"机位失败"就是这么来的）。
   * 这里给两个会被 applyShot 每帧重算的机位：跟拍（贴着主角走）与定点（特写/空镜）。 */
  var CUSTOM = null;
  window.__camTrack = function (radius, height, fov, lead, side) {
    CUSTOM = radius ? { kind: 'follow', r: radius, h: height == null ? 1.75 : height,
      fov: fov || 34, lead: lead == null ? 0.55 : lead, side: side || 0 } : null;
    SHOT.name = null;
    return CUSTOM;
  };
  window.__camAt = function (px, py, pz, fx, fy, fz, fov) {
    CUSTOM = { kind: 'fixed', pos: new THREE.Vector3(px, py, pz),
      focus: new THREE.Vector3(fx, fy, fz), fov: fov || 38 };
    SHOT.name = null;
    return { pos: [px, py, pz], focus: [fx, fy, fz] };
  };
  /* 出片构图（D-93）：按"主角占画幅高度的比例"反算机位距离，
   * 不再靠手调偏移——同一套参数在忽远忽近的路线点上会把人拍成豆或拍成柱子。 */
  /* 环绕构图（D-93）：机位永远落在"岛心 → 主角"这条线的外侧，
   * 背景必定是岛体而不是空海，人不会飘在夜空里。 */
  window.__camOrbit = function (frac, lift, fov, look) {
    CUSTOM = { kind: 'orbit', frac: frac || 0.3, lift: lift == null ? 2.4 : lift,
      fov: fov || 32, look: look == null ? 0.55 : look, smooth: null };
    SHOT.name = null;
    return CUSTOM;
  };
  window.__camFrame = function (dx, dz, fov, frac, lift, look) {
    var L = Math.hypot(dx, dz) || 1;
    CUSTOM = { kind: 'frame', dx: dx / L, dz: dz / L, fov: fov || 34, frac: frac || 0.34,
      lift: lift == null ? 2.4 : lift, look: look == null ? 0.55 : look, smooth: null };
    SHOT.name = null;
    return CUSTOM;
  };
  window.__camOffset = function (dx, dy, dz, fov, look) {
    CUSTOM = { kind: 'offset', dx: dx, dy: dy, dz: dz, fov: fov || crateFov(),
      look: look == null ? 0.95 : look, smooth: null };
    SHOT.name = null;
    return CUSTOM;
  };
  function crateFov() { return 32; }
  function placeCustom() {
    if (CUSTOM.kind === 'fixed') {
      return { pos: CUSTOM.pos.clone(), focus: CUSTOM.focus.clone(), fov: CUSTOM.fov };
    }
    if (CUSTOM.kind === 'orbit') {
      var ov = CUSTOM.smooth || (CUSTOM.smooth = { p: null, f: null });
      var heroH2 = R.heroSize * 0.92;
      var d2 = heroH2 / (2 * Math.tan(CUSTOM.fov * Math.PI / 360) * CUSTOM.frac);
      var cx0 = (ISLAND.camera ? ISLAND.camera.focus[0] : hero.x) - hero.x;
      var cz0 = (ISLAND.camera ? ISLAND.camera.focus[2] : hero.z) - hero.z;
      /* 岛心在主角东侧 → 机位往西退，反之往东；几乎重合时退回正南。 */
      var ux = -cx0, uz = -cz0, UL = Math.hypot(ux, uz);
      if (UL < 1.2) { ux = 0; uz = 1; UL = 1; }
      ux /= UL; uz /= UL;
      var hy3 = hero.y || 0;
      var op = new THREE.Vector3(hero.x + ux * d2, hy3 + CUSTOM.lift, hero.z + uz * d2);
      op.y = Math.max(op.y, groundYAt(op.x, op.z) + 1.0);
      var of = new THREE.Vector3(hero.x, hy3 + heroH2 * CUSTOM.look, hero.z);
      if (!ov.p) { ov.p = op.clone(); ov.f = of.clone(); }
      ov.p.lerp(op, 0.28); ov.f.lerp(of, 0.4);
      return { pos: ov.p.clone(), focus: ov.f.clone(), fov: CUSTOM.fov };
    }
    if (CUSTOM.kind === 'frame') {
      var fv = CUSTOM.smooth || (CUSTOM.smooth = { p: null, f: null });
      var heroH = R.heroSize * 0.92;
      var dist = heroH / (2 * Math.tan(CUSTOM.fov * Math.PI / 360) * CUSTOM.frac);
      var hy2 = hero.y || 0;
      var tp2 = new THREE.Vector3(hero.x + CUSTOM.dx * dist, hy2 + CUSTOM.lift, hero.z + CUSTOM.dz * dist);
      tp2.y = Math.max(tp2.y, groundYAt(tp2.x, tp2.z) + 1.0);
      var tf2 = new THREE.Vector3(hero.x, hy2 + heroH * CUSTOM.look, hero.z);
      if (!fv.p) { fv.p = tp2.clone(); fv.f = tf2.clone(); }
      fv.p.lerp(tp2, 0.3); fv.f.lerp(tf2, 0.4);
      return { pos: fv.p.clone(), focus: fv.f.clone(), fov: CUSTOM.fov };
    }
    if (CUSTOM.kind === 'offset') {
      var ox = CUSTOM.smooth || (CUSTOM.smooth = { p: null, f: null });
      var tp = new THREE.Vector3(hero.x + CUSTOM.dx, hero.y + CUSTOM.dy, hero.z + CUSTOM.dz);
      var tf = new THREE.Vector3(hero.x, hero.y + CUSTOM.look, hero.z);
      if (!ox.p) { ox.p = tp.clone(); ox.f = tf.clone(); }
      ox.p.lerp(tp, 0.28); ox.f.lerp(tf, 0.35);
      return { pos: ox.p.clone(), focus: ox.f.clone(), fov: CUSTOM.fov };
    }
    var flat = new THREE.Vector3(BASE_POS.x - BASE_FOCUS.x, 0, BASE_POS.z - BASE_FOCUS.z);
    if (flat.lengthSq() < 1e-6) flat.set(0, 0, 1);
    flat.normalize();
    var perp = new THREE.Vector3(-flat.z, 0, flat.x);
    var hx = hero.x, hz = hero.z, hy = hero.y || 0;
    var chest = new THREE.Vector3(hx, hy + 1.05, hz);
    /* 机位候选：先按用户给的一组（正后侧、左后侧、正后、高一点），逐个做一次视线遮挡检测，
     * 挑第一个到主角"看得见"的；都被挡就退到最高的那个。位置再做平滑，避免逐帧跳机位。 */
    var LIST = [{ r: CUSTOM.r, h: CUSTOM.h, s: CUSTOM.side },
      { r: CUSTOM.r, h: CUSTOM.h, s: -CUSTOM.side },
      { r: CUSTOM.r * 0.82, h: CUSTOM.h + 0.9, s: 0 },
      { r: CUSTOM.r * 1.25, h: CUSTOM.h + 1.4, s: CUSTOM.side * 1.2 },
      { r: CUSTOM.r * 1.25, h: CUSTOM.h + 1.4, s: -CUSTOM.side * 1.2 },
      { r: CUSTOM.r * 0.8, h: CUSTOM.h + 3.0, s: 0 }];
    var pick = null, first = null;
    for (var ci = 0; ci < LIST.length; ci++) {
      var c = LIST[ci];
      var cx = hx + flat.x * c.r + perp.x * c.s, cz = hz + flat.z * c.r + perp.z * c.s;
      var cy = Math.max(hy + c.h, groundYAt(cx, cz) + 1.15);
      var cand = { pos: new THREE.Vector3(cx, cy, cz), focus: chest.clone(), fov: CUSTOM.fov };
      if (!first) first = cand;
      if (camClear(cand.pos, chest)) { pick = cand; break; }
    }
    if (!pick) pick = first;
    if (!CUSTOM.smooth) { CUSTOM.smooth = pick.pos.clone(); CUSTOM.smoothF = chest.clone(); }
    CUSTOM.smooth.lerp(pick.pos, 0.34);
    CUSTOM.smoothF.lerp(pick.focus, 0.5);
    return { pos: CUSTOM.smooth.clone(), focus: CUSTOM.smoothF.clone(), fov: pick.fov };
  }
  /* 视线遮挡：机位到主角胸口之间若被岛体/道具/灯柱挡到，就算不通。 */
  var CAM_SOLIDS = null, CAM_RAY = null;
  function camSolids() {
    if (CAM_SOLIDS) return CAM_SOLIDS;
    var skip = [];
    if (hero.node) hero.node.traverse(function (o) { skip.push(o); });
    var out = [];
    scene.traverse(function (o) {
      if (!o.isMesh && !o.isInstancedMesh) return;
      if (skip.indexOf(o) >= 0) return;
      if (o === water || o === floor || o === skyDome || o === sparkMesh || o === moonPath) return;
      var m = o.material;
      if (m && m.isMeshBasicMaterial) return;      // 天空、光晕、水面反光这类不吃遮挡
      out.push(o);
    });
    CAM_SOLIDS = out; CAM_RAY = new THREE.Raycaster();
    return out;
  }
  function camClear(from, to) {
    var solids = camSolids();
    var d = from.distanceTo(to);
    CAM_RAY.set(from, to.clone().sub(from).normalize());
    CAM_RAY.far = d - 0.45;
    var hits = CAM_RAY.intersectObjects(solids, false);
    return !(hits.length && hits[0].distance < d - 0.45);
  }
  /* 夜景主光跟机位走：灯在相机这一侧的斜上方，帽檐、肩线、灯箱才有边缘。
   * 固定在主角身上会变成"总在背光面"，人永远是一团黑（出片实测）。 */
  function heroFill() {
    var hx = hero.x, hy = (hero.y || 0) + 1.2, hz = hero.z;
    var vx = camera.position.x - hx, vy = camera.position.y - hy, vz = camera.position.z - hz;
    var L = Math.hypot(vx, vy, vz) || 1;
    heroKey.position.set(hx + vx / L * 2.6, hy + vy / L * 1.6 + 1.7, hz + vz / L * 2.6);
    /* 反向轮廓光：与机位相对的一侧、略高于肩，帽檐/肩背/斗篷外缘才有一条冷边 */
    heroRim.position.set(hx - vx / L * 1.15, hy + 0.7 + vy / L * 0.12, hz - vz / L * 1.15);
  }
  window.__camClear = function (px, py, pz, tx, ty, tz) {
    return camClear(new THREE.Vector3(px, py, pz), new THREE.Vector3(tx, ty, tz));
  };
  function applyShot(dt) {
    if (CUSTOM) {
      var CA = placeCustom();
      camera.position.copy(CA.pos);
      camera.lookAt(CA.focus.x, CA.focus.y, CA.focus.z);
      if (Math.abs(camera.fov - CA.fov) > 0.01) { camera.fov = CA.fov; camera.updateProjectionMatrix(); }
      focus.copy(CA.focus);
      var cd = camera.position.distanceTo(CA.focus);
      scene.fog.near = cd * 1.15; scene.fog.far = cd * 3.0;
      sun.position.set(CA.focus.x - 14, CA.focus.y + 18, CA.focus.z + 11);
      sun.target.position.copy(CA.focus);
      heroFill();
      return;
    }
    if (!SHOT.name) return;
    var A;
    if (SHOT.name === 'follow') A = shotPreset('follow', BASE_POS, BASE_FOCUS, 0);
    else if (SHOT.name === 'dolly') {
      SHOT.t += dt;
      A = shotPreset('dolly', BASE_POS, BASE_FOCUS, SHOT.dur > 0 ? Math.min(1, SHOT.t / SHOT.dur) : 0);
    } else {
      A = shotPreset(SHOT.name, BASE_POS, BASE_FOCUS, 0);
      if (SHOT.dur > 0 && SHOT.from) {
        SHOT.t += dt;
        var a = clamp(SHOT.t / SHOT.dur, 0, 1); a = a * a * (3 - 2 * a);
        A.pos.lerpVectors(SHOT.from.pos, A.pos, a);
        A.focus.lerpVectors(SHOT.from.focus, A.focus, a);
        A.fov = SHOT.fromFov + (A.fov - SHOT.fromFov) * a;
        if (a >= 1) { SHOT.dur = 0; SHOT.from = null; }
      }
    }
    camera.position.copy(A.pos);
    camera.lookAt(A.focus.x, A.focus.y, A.focus.z);
    if (Math.abs(camera.fov - A.fov) > 0.01) { camera.fov = A.fov; camera.updateProjectionMatrix(); }
    focus.copy(A.focus);
    var d = camera.position.distanceTo(A.focus);
    scene.fog.near = d * 1.15; scene.fog.far = d * 3.0;
    sun.position.set(A.focus.x - 14, A.focus.y + 18, A.focus.z + 11);
    sun.target.position.copy(A.focus);
  }
  window.__cam = function (name, dur) {
    SHOT.name = name || null;
    SHOT.t = 0; SHOT.dur = dur || 0;
    SHOT.from = { pos: camera.position.clone(), focus: focus.clone() };
    SHOT.fromFov = camera.fov;
    return SHOT.name;
  };
  window.__camList = function () { return ['wide', 'mid', 'low', 'high', 'pool', 'follow', 'dolly']; };

  function placeCamera(dt) {
    // D-64 岛分支：固定取景，盯石台中段，不跟主角走位。
    if (ISLAND && ISLAND.camera) {
      var IC = ISLAND.camera;
      /* 竖屏自适应（D-152）：fov 数是竖直的，窄屏上水平视角会被砍掉一半 ——
       * 390×844 实测整块台面只剩中间一束，玩得下去但看不懂。这里按"保住水平视角"
       * 反算竖直 fov，封顶 78°（再大就鱼眼），还不够就把机位沿视线往后拉。 */
      var A0 = 16 / 9, v0 = IC.fov || 38;
      var hHalf = Math.atan(Math.tan(v0 * Math.PI / 360) * A0);
      var asp = camera.aspect || A0;
      var vWant = 2 * Math.atan(Math.tan(hHalf) / asp) * 180 / Math.PI;
      /* 封顶 62°（再大就鱼眼）：竖屏上"把整座岛塞进画面"等于把主体缩成邮票，
       * 实测 390×844 拉到 28 m 之后整个台面只占屏高三分之一。 */
      var vUse = Math.min(62, vWant);
      var ox = IC.offset[0], oz = IC.offset[2], fz = IC.focus[2];
      /* 竖屏专用取景（D-157）：9:16 里水平方向只容得下约 8 m，而这一关的玩法区是
       * "南边煤斗 — 中间九灯 — 北边九根杆"三层、纵向跨 9 m。静态机位无论怎么摆，
       * 总有一层贴边或出画（16 组机位截图实测：收 fov 就只剩中间一束，抬高俯角就被
       * 龙门架横梁切掉闸区）。所以竖屏改成镜心沿 z 轻微跟随：
       *   人到斗边（z≈4）→ 画面下移，斗和灯火占住下半屏；
       *   走到杆前（z≈0）→ 画面上移，闸和活塞进画面顶部。
       * 跟随取 0.62 倍、上下限 2.8 m：留出门框感，人走动时镜头不甩。
       * 距离不前推（backK 恒 1）：实测拉到 0.93 之后两侧两束被裁出画，而"三束并肩"是这一关
       * 读得懂的前提 —— 广角要留着，主体小一点认，看不到左右两束才真没法玩。
       * 横屏不动 —— 16:9 一次能看全三层，跟随反而让人失去方位。 */
      var backK = 1, followZ = 0, followX = 0;
      if (asp < 1 && typeof hero !== 'undefined') {
        if (ISLAND.jump) {
          /* 跳石岛竖屏（D-161）：跳线 23 m 一条直线，9:16 里只能看到三四块。
           * 跟人走 + 略往前看（-z 是前进方向），让"我脚下这块 + 下一块"始终在画面里。 */
          followX = 0;
          followZ = clamp(hero.z - fz, -3.2, 3.0) * 0.86;
          backK = 0.72;
        } else if (ISLAND.treb) {
          /* 投石岛竖屏（D-158）：九台机器横跨 17.6 m，9:16 里怎么摆都塞不下 ——
           * 塞得下也等于把机器缩成邮票。改成"跟着人走"：人在哪台，哪台和它正前方的
           * 靶柱就框在画面中央；拉近到 0.74 倍距离，让兜、配重、靶柱都读得出来。 */
          followX = clamp(hero.x - IC.focus[0], -7.6, 7.6) * 0.88;
          followZ = clamp(hero.z - fz, -4.0, 3.2) * 0.80;
          backK = 0.74;
        } else {
          followZ = clamp(hero.z - fz, -2.8, 2.8) * 0.62;
        }
      }
      camera.fov = vUse;
      camera.updateProjectionMatrix();
      focus.set(IC.focus[0] + followX, IC.focus[1] + ((ISLAND.treb || ISLAND.jump) && asp < 1 ? 0.5 : 0), fz + followZ);
      /* 竖屏再压一档俯角（D-158）：9:16 高画幅里 27° 俯角会把上下两截换成台面，
       * 主体挤在中间三分之一。压到约 15° 之后机器与靶柱立起来占满竖幅。 */
      var yK = ((ISLAND.treb || ISLAND.jump) && asp < 1) ? 0.62 : 1;
      camera.position.set(focus.x + ox * backK, focus.y + IC.offset[1] * backK * yK, focus.z + oz * backK);
      camera.lookAt(focus.x, focus.y + 0.4, focus.z);
      // 远海退进雾里，雾色与天空底色同值，看不出海天接缝。
      scene.fog.color.set(ISLAND.palette.skyBottom);
      var camDist = camera.position.distanceTo(focus);
      // 灯火岛要"空气"：远景收得快，几十米外的礁和小岛先化成天色，
      // 天地之间才有厚度。近端不动 —— near 一压到主体之前，主体自己就泡进雾里发灰，
      // 火光的暖劲全丢。所以只收 far，near 维持 1.10 让九箱九灯保持硬度。
      var FOGK = ISLAND.fogK || [1.15, 3.0];
      scene.fog.near = camDist * FOGK[0];
      scene.fog.far = camDist * FOGK[1];
      /* 月光强度（D-141）：原 1.85 是"白天开灯"的照度 —— 台面自己就到 0.5 亮度，
       * 灯的光斑（Additive）叠上去直接过曝成米白，九盏灯排三排就成了九块白蛋糕。
       * 夜里本来就该暗：压到 1.25，台面落到 0.3 一带，灯池才有"从暗里亮起来"的余地。 */
      sun.intensity = ISLAND.moonK || 1.25;
      sun.color.set('#ffe3c6');   // 月光偏白，红的留给灯
      sun.position.set(focus.x - 14, focus.y + 18, focus.z + 11);
      sun.target.position.copy(focus);
      BASE_POS.copy(camera.position); BASE_FOCUS.copy(focus);
      applyShot(dt);
      // 月盘锚定「地平线」而不是固定屏幕高度：先量出水面在画面里的高度，再把月亮放到它上方一截。
      // 这样换任何俯角都不会被海压住（之前两版都被压住，都是因为写死了屏幕比例）。
      camera.updateMatrixWorld(true);
      var MOON_D = 118;
      var horizFwd = new THREE.Vector3();
      camera.getWorldDirection(horizFwd);
      horizFwd.y = 0; horizFwd.normalize();
      var seaFar = new THREE.Vector3(camera.position.x, WATER_Y, camera.position.z)
        .addScaledVector(horizFwd, 3000).project(camera);
      // 天空渐变在实测地平线处收到雾色：接缝两侧同值，那条硬线就没有了。
      var hz = clamp((1 - seaFar.y) / 2, 0.08, 0.94);
      // 渐变必须单调往地平线压暗：中间插一个更亮的 stop 会在地平线上方成一条发光带。
      var stops = [[0, '#0a1322'], [Math.max(0.05, hz * 0.50), '#13233a'],
        [Math.max(0.08, hz * 0.88), '#20344e'], [hz, IPL.fog], [1, IPL.fog]];
      if (DAWN > 0.002) {
        stops = [[0, lerpHex('#0a1322', DAWN_SKY[0][1], DAWN)],
          [Math.max(0.05, hz * 0.50), lerpHex('#13233a', DAWN_SKY[1][1], DAWN)],
          [Math.max(0.08, hz * 0.88), lerpHex('#20344e', DAWN_SKY[2][1], DAWN)],
          [hz, lerpHex(IPL.fog, DAWN_SKY[3][1], DAWN)],
          [1, lerpHex(IPL.fog, DAWN_SKY[3][1], DAWN)]];
        scene.fog.color.set(lerpHex(IPL.fog, '#b8c4cc', DAWN));
        sun.intensity = 1.85 + DAWN * 0.55;
        sun.color.set(lerpHex('#ffe3c6', '#ffd2a0', DAWN));
        if (islandFill) {
          islandFill.intensity = 0.86 + DAWN * 0.35;
          islandFill.color.set(lerpHex('#8fa6c4', '#a9bed2', DAWN));
        }
      }
      applySky(stops);
      // 月盘：先量天空带有多高，再决定它多大、放哪。
      // 硬规矩三条——整盘在地平线以上、整盘不越画面上缘、直径不超过天空带的六成。
      var skyBand = Math.max(0.06, 1 - seaFar.y);
      var moonNdcR = Math.min(0.20, skyBand * 0.30);
      var moonNdcY = Math.min(1 - moonNdcR - 0.03, seaFar.y + moonNdcR + Math.max(0.03, skyBand * 0.16));
      var moonRay = new THREE.Vector3(-0.58, moonNdcY, 0.5).unproject(camera).sub(camera.position).normalize();
      moon.position.copy(camera.position).addScaledVector(moonRay, MOON_D);
      // 世界尺寸由 NDC 半径反推，换 fov 也不会忽大忽小。
      var moonHalf = Math.atan(moonNdcR * Math.tan(camera.fov * Math.PI / 360));
      moon.scale.setScalar(2 * Math.tan(moonHalf) * MOON_D);
      LAST_MOON = { ndcY: moonNdcY, ndcR: moonNdcR, horizon: seaFar.y, skyBand: skyBand, size: +moon.scale.x.toFixed(2) };
      stars.position.set(camera.position.x, 0, camera.position.z);
      stars.visible = DAWN < 0.3;
      return;
    }
    // Follow the hero all the way to the shore; narrow portrait screens would otherwise lose it.
    focus.x = lerp(focus.x, hero.x, Math.min(1, dt * 5));
    focus.z = lerp(focus.z, hero.z, Math.min(1, dt * 5));
    focus.y = lerp(focus.y, hero.y, Math.min(1, dt * 4));
    var distance = cameraDistance();
    camera.position.set(focus.x, focus.y + Math.sin(PITCH) * distance, focus.z + Math.cos(PITCH) * distance);
    camera.lookAt(focus.x, focus.y + 0.6, focus.z);
    heroFill();
    scene.fog.near = distance * 1.05;
    scene.fog.far = distance * 2.4;
    sun.position.set(focus.x - 18, focus.y + 15, focus.z + 8);
    sun.target.position.copy(focus);
    moon.position.set(camera.position.x + 60, camera.position.y + 30, camera.position.z - 150);
    stars.position.set(camera.position.x, 0, camera.position.z);
  }

  function resize() {
    var width = window.innerWidth || 1, heightPx = window.innerHeight || 1;
    renderer.setSize(width, heightPx, false);
    camera.aspect = width / heightPx;
    camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize);
  resize();

  /* 12. LOOP */
  var last = performance.now();
  /* 录片用手动步进时必须独占时间轴：页面自带的 rAF 循环若同时 update，
   * 实际推进速度会变成两倍且每次跑都不一样（实测同一脚本两次差 5 秒）。
   * __step 一经调用就置 MANUAL，rAF 只负责把 HUD 和画面刷成当前状态。 */
  var MANUAL = false;
  function updateGulls(dt) {
    for (var gi = 0; gi < GULL_RIG.length; gi++) {
      var gg = GULL_RIG[gi], gc = gg.cfg;
      gg.t += dt * (gc.speed || 0.2);
      /* 半径硬上限 16 m：再大轨道就会擦到机位（05 的相机在岛外 28 m），
       * 鸟贴镜头那一帧是满屏黑块。 */
      var grav = Math.min(gc.r || 12, 16);
      var gx = gc.cx + Math.cos(gg.t) * grav;
      var gy = (gc.y || 7) + Math.sin(gg.t * 1.6) * (gc.bob == null ? 0.45 : gc.bob);
      var gz = gc.cz + Math.sin(gg.t) * grav;
      gg.node.position.set(gx, gy, gz);
      gg.node.rotation.y = -gg.t + Math.PI / 2;
      gg.node.rotation.z = Math.sin(gg.t * 1.6) * 0.14;
      /* 保险：5 m 内不画。就算轨道算错，也不会有一块黑糊在镜头上。 */
      var gdx = gx - camera.position.x, gdy = gy - camera.position.y, gdz = gz - camera.position.z;
      gg.node.visible = (gdx * gdx + gdy * gdy + gdz * gdz) > 25;
    }
  }

  function postFrame(dt, now) {
    updateGulls(dt);
    updateSky(dt, now);
  }
  function frame(now) {
    var dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    if (dt > 0) fps = lerp(fps, 1 / dt, 0.05);
    try {
      if (!MANUAL) {
        update(dt, now);
        placeCamera(dt);
      }
      syncHUD();
      postFrame(dt, now);
      renderer.render(scene, camera);
    } catch (error) {
      reportError(error && error.message || error);
      throw error;
    }
    requestAnimationFrame(frame);
  }
  setPhase('title');
  requestAnimationFrame(frame);

  /** Whether the hero is inside the visible frame, for the template's own checks. */
  function heroOnScreen() {
    var v = new THREE.Vector3(hero.x, hero.y + R.heroSize * 0.5, hero.z).project(camera);
    return Math.abs(v.x) <= 1 && Math.abs(v.y) <= 1;
  }

  /* 12b. CHARACTER RENDERS — a transparent close-up of every code-drawn character,
   * for the studio's asset thumbnails and playtest reports. Slots holding the
   * user's own art are skipped: their file already shows how they look. */
  var renderer3 = null;
  function renderSlots(size) {
    size = size || 256;
    if (!renderer3) {
      var c = document.createElement('canvas');
      renderer3 = new THREE.WebGLRenderer({ canvas: c, antialias: true, alpha: true, preserveDrawingBuffer: true });
      renderer3.setClearColor(0x000000, 0);
      renderer3.toneMapping = renderer.toneMapping;
      renderer3.toneMappingExposure = renderer.toneMappingExposure;
    }
    renderer3.setPixelRatio(1);
    renderer3.setSize(size, size, false);
    var out = {};
    Object.keys(MODELS).forEach(function (slot) {
      if (!SLOTS[slot] || customArt(slot)) return; // dropped slots and the user's own art are skipped
      var stage = new THREE.Scene();
      stage.add(new THREE.HemisphereLight('#c9d2ff', '#5b4434', 1.6));
      var key = new THREE.DirectionalLight('#ffe2c4', 2.2);
      key.position.set(-3, 5, 4);
      stage.add(key);
      var model = voxelModel(MODELS[slot]);
      stage.add(model);
      var box = new THREE.Box3().setFromObject(model), center = box.getCenter(new THREE.Vector3()), extent = box.getSize(new THREE.Vector3());
      var cam = new THREE.PerspectiveCamera(30, 1, 0.1, 500);
      var distance = Math.max(extent.x, extent.y, extent.z) / (2 * Math.tan(15 * Math.PI / 180)) * 1.25;
      cam.position.copy(center).add(new THREE.Vector3(0.55, 0.45, 1).normalize().multiplyScalar(distance));
      cam.lookAt(center);
      renderer3.render(stage, cam);
      out[slot] = renderer3.domElement.toDataURL('image/png');
      model.traverse(function (node) { if (node.geometry) node.geometry.dispose(); if (node.material) node.material.dispose(); });
    });
    return out;
  }
  window.__renderSlots = renderSlots;
  // Tell the studio sidebar how the characters look in this build.
  setTimeout(function () {
    if (!parentWindow) return;
    try { post({ type: 'renders', renders: renderSlots(256) }); } catch (error) { reportError('character renders failed: ' + (error && error.message || error)); }
  }, 400);

  /* 13. STATE — read by the studio's checks and preview; x is world x, y is world z. */
  window.__gameState = function () {
    return {
      phase: phase, paused: paused, score: score, best: best,
      time: Math.round(timeLeft * 100) / 100, hearts: hearts, shield: Math.round(shield * 100) / 100,
      walked: Math.round(walked * 100) / 100, elapsed: Math.round(elapsed * 100) / 100,
      heroSpeed: R.heroSpeed,
      hero: { x: Math.round(hero.x * 100) / 100, y: Math.round(hero.z * 100) / 100 },
      pickups: pickups.map(function (p) { return { x: p.x, y: p.z }; }),
      enemies: enemies.map(function (e) { return { x: Math.round(e.x * 100) / 100, y: Math.round(e.z * 100) / 100 }; }),
      fps: Math.round(fps), renderer: 'webgl', heroMode: heroMode, world: { size: N }, heroOnScreen: heroOnScreen()
    };
  };
  /* 确步进：headless 里 rAF 会被节流，画面与玩法都靠它推进；三档模拟（reference/weak/idle）也走这条。 */
  window.__manual = function (on) { if (on !== undefined) MANUAL = !!on; return MANUAL; };
  window.__sky = function () {
    var st = ((SAT_T % SAT_PERIOD) + SAT_PERIOD) % SAT_PERIOD;
    return { satT: +SAT_T.toFixed(2), st: +st.toFixed(2), run: SAT_RUN,
             pos: [+satMesh.position.x.toFixed(1), +satMesh.position.y.toFixed(1), +satMesh.position.z.toFixed(1)],
             op: +satMesh.material.opacity.toFixed(2), layers: starLayers.length,
             op0: +starLayers[0].mat.opacity.toFixed(3) };
  };
  window.__step = function (dt, n) {    MANUAL = true; dt = dt || 1 / 60; n = n || 1;
    var t0 = performance.now();
    for (var i = 0; i < n; i++) update(dt, t0 + i * 16.67);
    placeCamera(dt);
    postFrame(dt * n, t0 + n * 16.67);
    renderer.render(scene, camera);
    return window.__gameState();
  };
  /* ===== D-155 验收契约 v1 =====
   * 为什么要有这一层：D-152~154 一路加了十几个 __ 钩子，都是"就地临时"，
   * 验收脚本按内部实现写坐标，玩法一改脚本就全废（碰撞上线后六趟整局直接跑不起来）。
   * 从这一版起，外部验收器（页内 A*、机器人基线、以后的 RL）只准依赖这里，
   * 不依赖内部变量名；玩法怎么改，签名不变。
   *
   *   __qa.meta()            关卡元信息：尺寸、时限、par、出生点、圆形障碍、手数上限
   *   __qa.walkable(x,z)     裸判据：这一格有没有地面、是不是实体、在不在 blocker 里
   *   __qa.clearance(x,z)    离最近圆形障碍的距离（米）；没障碍返回 99。给寻路加贴墙罚项
   *   __qa.act(name)         动作：'pick'(E 在斗边装一篮) / 'dump'(E 在杆边倒一盆) / 'retract'(R 退回)
   *   __qa.state()           一帧快照：phase/won/score/剩余时间/人/手上/斗/杆/灯/闸
   *   __qa.sim(dt,n)         只跑逻辑不渲染（整局验收用，比 __step 快一个量级；最后一帧再 __step 出图）
   * 复用既有钩子：__advance / __restart / __press / __step / __placeHero / __step
   */
  window.__qa = {
    ver: 1,
    meta: function () {
      var b = { minx: 1e9, maxx: -1e9, minz: 1e9, maxz: -1e9 };
      for (var i = 0; i < N; i++) for (var j = 0; j < N; j++) {
        if (!height[i * N + j] || solid[i * N + j]) continue;
        var x = i - HALF + 0.5, z = j - HALF + 0.5;
        if (x < b.minx) b.minx = x;
        if (x > b.maxx) b.maxx = x;
        if (z < b.minz) b.minz = z;
        if (z > b.maxz) b.maxz = z;
      }
      return {
        island: (ISLAND && ISLAND.id) || 'free',
        speed: R.heroSpeed,
        timeout: (ISLAND && ISLAND.layout && ISLAND.layout.timeout) || R.duration,
        par: (ISLAND && ISLAND.layout && ISLAND.layout.par) || null,
        start: (ISLAND && ISLAND.start) ? ISLAND.start.slice() : [0, 0],
        bounds: b,
        blockers: BLOCKERS.map(function (o) { return { x: o.x, z: o.z, r: o.r || 0.7 }; }),
        carryMax: HEAT_CARRY_MAX, pickR: HEAT_PICK_R, dumpR: HEAT_DUMP_R
      };
    },
    walkable: function (x, z) { return !!walkable(x, z); },
    /* 轻量读位：寻路每帧都要人坐标，state() 建整张快照太贵 */
    pos: function () { return { x: +hero.x.toFixed(3), z: +hero.z.toFixed(3) }; },
    clearance: function (x, z) {
      var best = 99;
      for (var i = 0; i < BLOCKERS.length; i++) {
        var b = BLOCKERS[i], d = Math.hypot(x - b.x, z - b.z) - (b.r || 0.7);
        if (d < best) best = d;
      }
      return best;
    },
    act: function (name) {
      if (TREB && (name === 'cycle' || name === 'fire')) {
        if (name === 'cycle') trebCycle(); else trebFire();
        return { ok: true, msg: trebMsgT > 0 ? trebMsg : '' };
      }
      if (!HEAT) return { ok: false, why: 'no-heat' };
      if (name === 'pick' || name === 'dump') heatAdd(1);
      else if (name === 'retract') heatAdd(-1);
      else return { ok: false, why: 'unknown-action' };
      return { ok: true, basket: heatBasket, msg: heatMsgT > 0 ? heatMsg : '' };
    },
    state: function () {
      var ls = window.__lampState();
      return {
        phase: phase, won: phase === 'won', score: score,
        time: +timeLeft.toFixed(2), elapsed: +elapsed.toFixed(2),
        hero: { x: +hero.x.toFixed(3), z: +hero.z.toFixed(3) },
        carry: heatBasket, carryMax: HEAT_CARRY_MAX,
        hoppers: heatHoppers.map(function (h) { return { id: h.id, coal: h.coal, max: h.max }; }),
        rods: heatRodM.map(function (h) { return { id: h.cfg.id, band: h.cfg.band, x: h.cfg.x, z: h.cfg.z, coal: h.coal, ok: !!h.ok }; }),
        lampsLit: ls.lamps.filter(function (l) { return l.lit; }).length,
        gates: ls.gates
      };
    },
    sim: function (dt, n) {
      MANUAL = true; dt = dt || 1 / 60; n = n || 1;
      var t0 = performance.now();
      for (var i = 0; i < n; i++) update(dt, t0 + i * 16.67);
      return window.__qa.state();
    }
  };
  /* 录片用：直接重开一局，不等结算卡。 */
  /* 验收钩子（D-88）：让脚本玩家把敌人关掉，只测走位；也可改 timeout 做超时标定。 */
  window.__groundY = function (x, z) { return groundYAt(x, z); };
  window.__zoneAt = function (x, z) {   /* 调试：一格到底被哪个 zone 拿下、用什么色 */
    var c = cell(x, z); if (c < 0) return null;
    return { zone: zone[c], y: zoneY[c], tint: zoneTint[c], side: zoneSideTint[c], h: height[c], solid: solid[c] };
  };
  window.__dbg = function () { return { upd: _upd, vx: +hero.vx.toFixed(3), vz: +hero.vz.toFixed(3), speed: R.heroSpeed, dtAcc: 0 }; };
  window.__rule = function (k, v) {
    if (v === undefined) return R[k];
    R[k] = v;
    return R[k];
  };
  window.__restart = function () {
    FILM_HOLD = false;
    window.__followPath = null;
    /* 绳路运行时状态也要清：不清 haul/rigFreeze，连续录第二条时会带着上一箱的半空姿势 */
    haul = null; rigBlock = 0; rigTry = null; RIG_FREEZE = false; rigLevel = 0;
    rigDrop = null; rigSlack = 0; rigSlackPk = null; rigSlackHold = 0; rigSlackRamp = 0;
    start();
    return window.__gameState();
  };
  window.__press = function (code, down) {
    keys[KEYMAP[code] || code] = !!down;
    /* 验收钩子：headless 里合成 KeyboardEvent 不进 keydown 监听器，KeyR 得在这里走同一条切档逻辑 */
    if (code === 'KeyR' && down && RIG) setRigLevel(rigLevel + 1);
    return Object.keys(keys).filter(function (k) { return keys[k]; });
  };
  /* 反射岛（09）验收/录片钩子：读光路真值、直接给定两面镜角度、逐档转镜。 */
  window.__reflect = function () {
    if (!REF) return null;
    return { angles: mirrorAng.slice(), hits: REF_TRACE ? REF_TRACE.hits : [],
             bounces: REF_TRACE ? REF_TRACE.bounces : 0, lit: Object.keys(REF_LIT).length,
             pts: REF_TRACE ? REF_TRACE.pts : [], end: REF_TRACE ? REF_TRACE.end : null };
  };
  window.__mirrorSet = function (a1, a2, a1Active, a2Active) {
    if (!REF) return null;
    mirrorAng[0] = ((a1 % 360) + 360) % 360;
    mirrorAng[1] = ((a2 % 360) + 360) % 360;
    if (a1Active != null) mirrorActive[0] = !!a1Active;
    if (a2Active != null) mirrorActive[1] = !!a2Active;
    return mirrorAng.slice();
  };
  window.__mirror = function (i, dir) { if (REF) stepMirror(i, dir); return mirrorAng.slice(); };
  window.__rig = function () {
    if (!RIG) return null;
    return { level: RIG.levels[rigLevel], idx: rigLevel, levels: RIG.levels.slice(),
             strands: rigStrandN(), sheave: !!(rigSheave && rigSheave.visible),
             sheavePos: (rigSheave && rigSheave.visible) ? [+rigSheave.position.x.toFixed(2), +rigSheave.position.y.toFixed(2), +rigSheave.position.z.toFixed(2)] : null,
             pullMax: RIG.pullMax, haul: haul ? +haul.t.toFixed(2) : null,
             total: haul ? +haul.total.toFixed(2) : null, blocked: rigBlock > 0,
             frozen: !!RIG_FREEZE,
             tryIdx: rigTry ? rigTry.lamp ? rigTry.lamp.id : -1 : -1,
             pk: haul && haul.pk ? [haul.pk.x, haul.pk.z] : null,
             pkY: haul && haul.pk && haul.pk.node ? +haul.pk.node.position.y.toFixed(2) : null,
             y0: haul ? +haul.y0.toFixed(2) : null,
             slack: +rigSlack.toFixed(2), dropping: !!rigDrop,
             dropY: (rigDrop || (rigSlackHold > 0 && rigSlackPk)) && (rigDrop ? rigDrop.pk : rigSlackPk).node
                    ? +(rigDrop ? rigDrop.pk : rigSlackPk).node.position.y.toFixed(2) : null,
             hold: +rigSlackHold.toFixed(2) };
  };
  /* 录片钩子（只给脚本用）：
   *   __rigLevel(n)  直接把绳路切到 n 道（同按 R）
   *   __rigFreeze(b) 冻住收绳进度，箱子停在半空 —— 让"离地 1.2 m"这一帧能停住拍
   *   __rigClear()   清掉"拉不动"的余辉，便于脚本重来 */
  window.__rigLevel = function (n) {
    if (!RIG) return null;
    var i = RIG.levels.indexOf(+n);
    if (i < 0) return null;
    return setRigLevel(i);
  };
  /* 录片用：让"拉不动"以松手收尾（绳耷下来），等价于玩家往后退一步 */
  window.__rigRelease = function () {
    if (!rigTry || haul || rigDrop) return null;
    rigBlock = 0;
    rigSlackPk = rigTry; rigSlack = 0; rigSlackHold = 1.05; rigSlackRamp = 4.5;
    post({ type: 'rig-release' });
    return true;
  };
  /* 录片用：把"泄力坠落"直接按给定档位触发一次（等价于吊到半空按 R） */
  window.__rigSlip = function () {
    if (!haul || !haul.pk) return null;
    return rigSlip(haul, rigNeedAt(haul.pk, rigLevel));
  };
  /* 录片用：一帧一次往返——步进 + 出图，省掉一半 CDP 往返 */
  window.__tick = function (dt, q) { window.__step(dt || 1 / 30, 1); return window.__frameJPEG(q === undefined ? 0.94 : q); };
  window.__rigFreeze = function (on) { RIG_FREEZE = !!on; return RIG_FREEZE; };
  /* 录片用：强制显/隐全部绳股（含动滑轮块）。多股时返回的是当前股数，不是布尔 */
  window.__rigRope = function (on) {
    if (!rigRopes.length) return null;
    if (on) { return rigRopes.filter(function (m) { return m.visible; }).length; }
    hideRigRopes();
    return 0;
  };
  window.__rigStrands = function () { return rigStrandN(); };
  window.__rigClear = function () { rigBlock = 0; rigTry = null; return true; };
  /* 录片用：脚本化走位。给一串路点，主角自己往那儿走，灯照常点亮、HUD 照常读数。
   * 只在 window.__followPath 存在时接管方向；不写进游戏循环的常驻逻辑。 */
  function followDirection(dt) {
    var F = window.__followPath;
    if (!F || F.done) return null;
    F.t = (F.t || 0) + (dt || 0);
    while (F.i < F.path.length) {
      var wp = F.path[F.i];
      var dx = wp[0] - hero.x, dz = wp[1] - hero.z;
      var d = Math.hypot(dx, dz);
      // 到位即换点；卡住 6 秒也换点，免得一个够不着的路点把整条走位卡死。
      if (d < 0.5 || F.t > 6) { F.i++; F.t = 0; continue; }
      return { x: dx / d, z: dz / d };
    }
    F.done = true;
    return { x: 0, z: 0 };
  }
  /* 录片用：沿路线匀速"演走"。不走物理滑动——拐角处轴分离会卡死（实测第四盏灯前一步不动）。
   * 位置按折线弧长插值直接给，速度仍取 R.heroSpeed，所以画面速度和真玩一致；灯、HUD、音效全部照常触发。 */
  var WALK_WIND = false;
  /* 演走时风照常生效（默认关，验收口径不变）：风位移单独累加，叠在折线位置之上。
     不这么做的话 __walkRoute 每帧硬写坐标，风一帧都推不动 —— 05 的风口机制演不出来。 */
  window.__walkWind = function (v) { if (v !== undefined) WALK_WIND = !!v; return WALK_WIND; };
  function walkRouteStep(dt) {
    var W = WALK;
    if (!W || W.done) return false;
    W.s += (W.speed || R.heroSpeed) * dt;
    while (W.i < W.segLen.length && W.s > W.segLen[W.i]) { W.s -= W.segLen[W.i]; W.i++; }
    if (W.i >= W.segLen.length) {
      W.done = true; hero.vx = hero.vz = 0;
      WALK = null;
      return true;
    }
    var a = W.pts[W.i], b = W.pts[W.i + 1];
    var t = W.segLen[W.i] ? Math.min(1, W.s / W.segLen[W.i]) : 1;
    var nx = a[0] + (b[0] - a[0]) * t, nz = a[1] + (b[1] - a[1]) * t;
    if (WALK_WIND) {
      var wv = windVec();
      if (wv) { W.wx = (W.wx || 0) + wv[0] * dt; W.wz = (W.wz || 0) + wv[1] * dt; }
      nx += (W.wx || 0); nz += (W.wz || 0);
    }
    var mvx = nx - hero.x, mvz = nz - hero.z;
    hero.x = nx; hero.z = nz; hero.y = groundAt(nx, nz);
    hero.vx = dt > 0 ? mvx / dt : 0; hero.vz = dt > 0 ? mvz / dt : 0;
    if (Math.abs(mvx) + Math.abs(mvz) > 1e-6) hero.facing = Math.atan2(mvx, mvz);
    return true;
  }
  var WALK = null;
  window.__walkState = function () {
    return { done: !WALK || !!WALK.done, x: +hero.x.toFixed(2), z: +hero.z.toFixed(2), y: +hero.y.toFixed(2) };
  };
  window.__walkRoute = function (pts, speed) {
    if (!pts || pts.length < 2) { WALK = null; return null; }
    var segLen = [];
    for (var i = 0; i < pts.length - 1; i++) segLen.push(Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]));
    WALK = { pts: pts, segLen: segLen, i: 0, s: 0, done: false, speed: speed || R.heroSpeed };
    return { total: +segLen.reduce(function (a, b) { return a + b; }, 0).toFixed(2), n: pts.length };
  };
  window.__follow = function (path) {
    if (!path || !path.length) { window.__followPath = null; return null; }
    window.__followPath = { i: 0, t: 0, done: false, path: path };
    return path.length;
  };
  window.__followState = function () {    var F = window.__followPath;
    return F ? { i: F.i, n: F.path.length, done: F.done, hero: [+hero.x.toFixed(2), +hero.z.toFixed(2)] } : null;
  };
  window.__walkableAt = function (x, z) { return walkable(x, z); };
  /* 录片用：在真实可走格上做 BFS 寻路，再按可见性抽直。
   * 灯位之间不是直线可达——直接连过去会撞进盐池，主角卡住（实测在第四盏前一步不动）。
   * 返回抽直后的路点，可直接喂给 __follow。 */
  window.__route = function (from, to) {
    var CELL = 0.35, pad = 5;
    var xs = [], zs = [];
    if (ISLAND && ISLAND.path) ISLAND.path.forEach(function (p) { xs.push(p[0]); zs.push(p[1]); });
    if (ISLAND && ISLAND.start) { xs.push(ISLAND.start[0]); zs.push(ISLAND.start[1]); }
    ISLAND_LAMPS.forEach(function (lp) { xs.push(lp.x); zs.push(lp.z); });
    xs.push(from[0], to[0]); zs.push(from[1], to[1]);
    var x0 = Math.min.apply(null, xs) - pad, x1 = Math.max.apply(null, xs) + pad;
    var z0 = Math.min.apply(null, zs) - pad, z1 = Math.max.apply(null, zs) + pad;
    var nx = Math.ceil((x1 - x0) / CELL) + 1, nz = Math.ceil((z1 - z0) / CELL) + 1;
    var idx = function (i, j) { return j * nx + i; };
    var free = new Uint8Array(nx * nz), prev = new Int32Array(nx * nz).fill(-1), seen = new Uint8Array(nx * nz);
    for (var j = 0; j < nz; j++) for (var i = 0; i < nx; i++) free[idx(i, j)] = walkable(x0 + i * CELL, z0 + j * CELL) ? 1 : 0;
    var ci = function (v, o) { return Math.max(0, Math.min((o === 0 ? nx : nz) - 1, Math.round((v - (o === 0 ? x0 : z0)) / CELL))); };
    var s = idx(ci(from[0], 0), ci(from[1], 1)), g = idx(ci(to[0], 0), ci(to[1], 1));
    var q = [s], head = 0; seen[s] = 1;
    var DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
    while (head < q.length) {
      var cur = q[head++];
      if (cur === g) break;
      var cx = cur % nx, cz = (cur - cx) / nx;
      for (var k = 0; k < 8; k++) {
        var ax = cx + DIRS[k][0], az = cz + DIRS[k][1];
        if (ax < 0 || az < 0 || ax >= nx || az >= nz) continue;
        var ni = idx(ax, az);
        if (seen[ni] || !free[ni]) continue;
        if (k >= 4 && (!free[idx(cx + DIRS[k][0], cz)] || !free[idx(cx, cz + DIRS[k][1])])) continue; // 不切角
        seen[ni] = 1; prev[ni] = cur; q.push(ni);
      }
    }
    if (!seen[g]) return null;
    var cells = [];
    for (var c = g; c !== -1; c = prev[c]) { cells.push([x0 + (c % nx) * CELL, z0 + Math.floor(c / nx) * CELL]); if (c === s) break; }
    cells.reverse();
    // 抽直：从当前点往后找最远的、整段都可走的点
    var lineOk = function (a, b) {
      var dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz), n = Math.max(1, Math.ceil(len / 0.18));
      for (var m = 1; m <= n; m++) { var t = m / n; if (!walkable(a[0] + dx * t, a[1] + dz * t)) return false; }
      return true;
    };
    var out = [], i2 = 0;
    while (i2 < cells.length - 1) {
      var far = cells.length - 1;
      while (far > i2 + 1 && !lineOk(cells[i2], cells[far])) far--;
      out.push(cells[far]); i2 = far;
    }
    // BFS 只到格心，最后补上精确终点：灯是在坐标上判定收灯的，差半格就少一盏。
    if (out.length) {
      var lastP = out[out.length - 1];
      if (Math.hypot(lastP[0] - to[0], lastP[1] - to[1]) > 0.02) out.push([to[0], to[1]]);
    }
    return out;
  };
  window.__skyProbe = function () {
    var v = moon.position.clone().project(camera);
    return { pos: moon.position.toArray().map(function(n){return +n.toFixed(2);}), ndc: [+v.x.toFixed(3), +v.y.toFixed(3), +v.z.toFixed(3)],
      visible: moon.visible, scale: +moon.scale.x.toFixed(2), cam: camera.position.toArray().map(function(n){return +n.toFixed(2);}),
      fov: camera.fov, aspect: +camera.aspect.toFixed(3), moon: LAST_MOON,
      toneMapped: moon.material.toneMapped, opacity: moon.material.opacity, mapOk: !!(moon.material.map && moon.material.map.image) };
  };
  // 远岸回收：岛外 >90m 的剪影板原本 fog=false、色板偏暗，在地平线上硬成两条黑板。
  // 逐块压高度、抬色、开雾，让它们读作"被夜雾吃掉一半的远岸"。
  (function repairFarShore() {
    var tmpC = new THREE.Vector3(), tmpS = new THREE.Vector3(), box = new THREE.Box3();
    var far = [];
    scene.traverse(function (o) { if (o.isMesh) far.push(o); });
    far.forEach(function (o) {
      box.setFromObject(o); box.getCenter(tmpC); box.getSize(tmpS);
      // 海面两层（1800×1800）原本 fog=false，远处不收敛到雾色，地平线下留一条比天更亮的水带。
      if (tmpS.x > 500 || tmpS.z > 500) { o.material.fog = true; o.material.needsUpdate = true; return; }
      if (Math.hypot(tmpC.x, tmpC.z) < 90) return;
      o.material.fog = true;
      if (o.material.color) o.material.color.set('#7d8fa6');
      o.material.needsUpdate = true;
      o.visible = false;   // 实测这批复刻板在地平线上硬成黑板条，且 01.js 的 farShore 本就未接入；先撤，远岸改用雾+天空承担
    });
  })();
  window.__project = function (x, y, z) {   // 世界坐标 → 屏幕归一化坐标（画路线图用）
    var T = window.THREE, v = new T.Vector3(x, y, z).project(camera);
    return { x: v.x * 0.5 + 0.5, y: -v.y * 0.5 + 0.5, inFront: v.z < 1 };
  };
  window.__scene = scene;
  window.__THREE = THREE;
  window.__camera = camera;
  window.__scene = scene;
  window.__renderInfo = function () { return { calls: renderer.info.render.calls, tris: renderer.info.render.triangles }; };
  /* 出帧：同一 JS 任务内先渲再读，规避 WebGL 未保留绘制缓冲导致的白帧；CDP 截图在 headless 下会超时，故走这条。 */
  /* 出片合成：WebGL canvas 只有画面，HUD 是 DOM，截 canvas 会丢掉读数。
   * 这里把画面和 HUD 画到同一张 2D canvas 上再导 JPEG。
   * HUD 部分走共享模块的 canvas 渲染器（YD.renderFilmHUD），与可玩页读同一份
   * spec 与同一套实时值 —— 以前这里是手写的第二套药丸，改界面要改两处，
   * 成片与可玩页因此会长得不一样。只给录片用，游戏里不挂这张图。 */
  var filmCanvas = null, filmCtx = null;
  window.__frameJPEG = function (quality) {
    var cw = renderer.domElement.width, ch = renderer.domElement.height;
    if (!filmCanvas) { filmCanvas = document.createElement('canvas'); filmCtx = filmCanvas.getContext('2d'); }
    if (filmCanvas.width !== cw || filmCanvas.height !== ch) { filmCanvas.width = cw; filmCanvas.height = ch; }
    renderer.render(scene, camera);   // 必须在同一个任务里重画一次，否则 drawImage 拿到的是已清空的缓冲
    filmCtx.drawImage(renderer.domElement, 0, 0, cw, ch);
    var scale = cw / 1920;
    filmCtx.textBaseline = 'middle';
    var cardOn = !window.__overlayText && (phase === 'won' || phase === 'lost') && !window.__cardsOff;
    /* HUD 与可玩页同源：同一份 spec、同一套读数、同一个倒计时。 */
    var filmState = hudFilmState();
    if (window.__hudOff || cardOn) { filmState.goal = null; filmState.readouts = []; filmState.time = null; }
    // 结算卡与标题层同理：它们是 DOM，不进画布，出片就会缺这一段。
    if (cardOn) {
      filmState.card = phase === 'won'
        ? { title: (LAMP_TOTAL + '盏都亮了'), sub: '路 ' + walked.toFixed(1) + 'm · 天光剩 ' + Math.ceil(timeLeft) + 's', subColor: '#ffcf8a' }
        : { title: '天亮了，灯没点完', sub: '点亮 ' + score + ' 盏 · 路 ' + walked.toFixed(1) + 'm', subColor: '#9fb4d8' };
    }
    if (window.YD && window.YD.renderFilmHUD) {
      window.YD.renderFilmHUD(filmCtx, HUD_SPEC, filmState, { w: cw, h: ch, scale: scale });
    }
    // 片名用左下三分位，不压岛心；上方一条细线做视觉锚
    var lowerThird = function (title, sub) {
      var g = filmCtx.createLinearGradient(0, ch * 0.55, 0, ch);
      g.addColorStop(0, 'rgba(4,7,16,0)'); g.addColorStop(1, 'rgba(4,7,16,0.72)');
      filmCtx.fillStyle = g; filmCtx.fillRect(0, ch * 0.55, cw, ch * 0.45);
      var x = Math.round(cw * 0.075), y = Math.round(ch * 0.775);
      filmCtx.fillStyle = 'rgba(255,207,138,0.9)';
      filmCtx.fillRect(x, y - Math.round(64 * scale), Math.round(96 * scale), Math.max(2, Math.round(3 * scale)));
      filmCtx.textAlign = 'left';
      filmCtx.fillStyle = '#ffffff';
      filmCtx.font = '700 ' + Math.round(60 * scale) + 'px -apple-system,"PingFang SC",system-ui,sans-serif';
      filmCtx.shadowColor = 'rgba(0,0,0,0.6)'; filmCtx.shadowBlur = 16 * scale;
      filmCtx.fillText(title, x, y);
      filmCtx.font = '600 ' + Math.round(26 * scale) + 'px -apple-system,"PingFang SC",system-ui,sans-serif';
      filmCtx.fillStyle = 'rgba(255,235,210,0.86)';
      filmCtx.shadowBlur = 10 * scale;
      filmCtx.fillText(sub, x, y + Math.round(44 * scale));
      filmCtx.shadowBlur = 0;
    };
    if (window.__overlayText) {
      lowerThird(window.__overlayText, window.__overlaySub);
    }
    /* 结算大字与计时都在 renderFilmHUD 里画过了（同一份 spec 与实时值），
       这里不再手写第二套。 */
    return filmCanvas.toDataURL('image/jpeg', quality || 0.92);
  };
  window.__pointsOff = function () { var n = 0; scene.traverse(function (o) { if (o.isPoints) { o.visible = false; n++; } }); return n; };
  window.__hideBig = function (minS) { var n = 0; scene.traverse(function (o) { if (o.isSprite && o.scale.x > (minS || 3) && o.scale.x < 12) { o.visible = false; n++; } }); return n; };
  window.__sceneDump = function () { var out = []; scene.traverse(function (o) { if (o.isSprite) out.push({ t: 'sprite', s: [o.scale.x.toFixed(2), o.scale.y.toFixed(2)], p: [o.position.x.toFixed(1), o.position.y.toFixed(1), o.position.z.toFixed(1)], v: o.visible }); }); return { n: out.length, list: out.slice(0, 24) }; };
  window.__soloHero = function (on) {          // 只有美术校对用：把场景清空只留主角
    scene.children.forEach(function (o) {
      if (o === hero.node) { o.visible = true; return; }
      if (o.isLight) return;
      o.visible = (on === false) ? true : false;
    });
    if (on !== false) { scene.fog = new THREE.Fog('#0d1826', 120, 320); scene.background = new THREE.Color('#0d1826'); }
    return true;
  };
  window.__heroBox = function () {            // 录片用：主角在本地的实际包围盒（量身高用）
    var T = window.THREE, b = new T.Box3().setFromObject(hero.node);
    return { h: +(b.max.y - b.min.y).toFixed(3), w: +(b.max.x - b.min.x).toFixed(3),
             d: +(b.max.z - b.min.z).toFixed(3),
             min: [+b.min.x.toFixed(2), +b.min.y.toFixed(2), +b.min.z.toFixed(2)],
             max: [+b.max.x.toFixed(2), +b.max.y.toFixed(2), +b.max.z.toFixed(2)],
             heroSize: R.heroSize };
  };
  window.__placeHero = function (x, z) {      // 录片用：把主角摆到指定点，速度清零
    hero.x = x; hero.z = z; hero.y = groundAt(x, z); hero.vx = hero.vz = 0;
    return { x: hero.x, y: +hero.y.toFixed(2), z: hero.z };
  };
  window.__dbgCrate = function (i) {          /* 临时：查货箱有没有真的挂在灯下、颜色对不对 */
    var l = ISLAND_LAMPS[i || 0];
    if (!l) return null;
    return { hasCrate: !!l.crate, color: l.crate ? '#' + l.crate.material.color.getHexString() : null,
             vis: l.crate ? l.crate.visible : null, w: l.w,
             crateY: l.crate ? +l.crate.position.y.toFixed(2) : null,
             lampY: +l.node.position.y.toFixed(2),
             children: l.node.children.length };
  };
  window.__rigTint = function (i, hex) {      /* 临时：直接刷货箱颜色，用来确认"哪一块是箱" */
    var l = ISLAND_LAMPS[i || 0];
    if (!l || !l.crate || !hex) return null;
    l.crate.material.color.set(hex);
    return '#' + l.crate.material.color.getHexString();
  };
  window.__rigHide = function (i, on) {       /* 临时：藏掉货箱，看剩下的是什么 */
    var l = ISLAND_LAMPS[i || 0];
    if (!l || !l.crate) return null;
    l.crate.visible = (on === false);
    return l.crate.visible;
  };
  window.__soloLamp = function (i) {          /* 临时：只留一盏灯，看清箱和灯到底长什么样 */
    var l = ISLAND_LAMPS[i || 0];
    if (!l) return null;
    scene.children.forEach(function (o) {
      if (o === l.node) { o.visible = true; return; }
      if (o.isLight) return;
      o.visible = false;
    });
    scene.fog = new THREE.Fog('#0d1826', 120, 320);
    scene.background = new THREE.Color('#0d1826');
    return true;
  };
  window.__nearDump = function (x, y, z, r) {  /* 临时：把某点附近的所有网格列出来 */
    var out = [];
    var c = new THREE.Vector3(x, y, z);
    scene.traverse(function (o) {
      if (!o.isMesh || !o.geometry) return;
      o.geometry.computeBoundingBox();
      var bb = o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld);
      var cc = bb.getCenter(new THREE.Vector3());
      if (!bb.containsPoint(c) && cc.distanceTo(c) > (r || 1.2)) return;
      out.push({ w: +(bb.max.x - bb.min.x).toFixed(2), h: +(bb.max.y - bb.min.y).toFixed(2),
                 d: +(bb.max.z - bb.min.z).toFixed(2),
                 c: [+cc.x.toFixed(2), +cc.y.toFixed(2), +cc.z.toFixed(2)],
                 col: o.material.color ? '#' + o.material.color.getHexString() : null,
                 vc: !!o.material.vertexColors, vis: o.visible, mat: o.material.type });
    });
    return out;
  };
  window.__lampDump = function (i) {          /* 临时：把一盏灯的挂件全列出来 */
    var l = ISLAND_LAMPS[i || 0];
    if (!l || !l.node) return null;
    var out = [];
    l.node.traverse(function (o) {
      if (!o.isMesh) return;
      o.geometry.computeBoundingBox();
      var bb = o.geometry.boundingBox;
      out.push({ w: +(bb.max.x - bb.min.x).toFixed(2), h: +(bb.max.y - bb.min.y).toFixed(2),
                 d: +(bb.max.z - bb.min.z).toFixed(2), y: +o.position.y.toFixed(2),
                 col: '#' + o.material.color.getHexString(), vis: o.visible,
                 mat: o.material.type });
    });
    return { nodeY: +l.node.position.y.toFixed(2), parts: out };
  };
  window.__lightAll = function (v) {          // 录片用：只切灯的亮暗，不改分数、不结算
    ISLAND_LAMPS.forEach(function (l) {
      lampVisual(l, !!v);
      if (l.light && v) l.light.intensity = (ISLAND.lampLightPower || 5.5) * Math.min(1, v);
    });
    return ISLAND_LAMPS.length;
  };
  var FILM_HOLD = false;
  window.__score = function (n) {             // 录片用：把"已装盏数"直接设到 n
    /* 为什么需要这个：__lightAll 只改灯的亮暗、不改 score，于是满载画面会出现
       "九盏全亮、HUD 还是 0/9"的自相矛盾（06 第一次录钩子就这么穿帮的）。
       这里把 score 一起推到位，06 的载重吃水会自己 lerp 到对应水位、HUD 一起对齐；
       不动 phase、不结算胜负，只还原"已经装了 n 盏"这个状态。 */
    var k = Math.max(0, Math.min(LAMP_TOTAL, n | 0));
    while (pickups.length > k) pickups.pop();
    score = k;
    /* 满盏时别自动结算：update 里 score>=总数就 finish(true)，一结算画面转胜利卡、
       整帧变暗，满载镜头就废了（06 第一版钩子就是这么废的）。 */
    FILM_HOLD = k >= LAMP_TOTAL;
    post({ type: 'state', phase: phase, score: score });
    return { score: score, water: +WATER_V.toFixed(3) };
  };
  window.__lightOne = function (i, v) {       // 单盏开关（片里要"八盏亮、差一盏"）
    var l = ISLAND_LAMPS[i]; if (!l) return null;
    lampVisual(l, !!v);
    return !!l.lit;
  };
  window.__lampsState = function () {
    return ISLAND_LAMPS.map(function (l) {
      return { x: l.x, z: l.z, lit: !!l.lit, glass: !!l.glass, glassVis: l.glass ? l.glass.visible : null,
               glowVis: l.glow ? l.glow.visible : null, poolVis: l.pool ? l.pool.visible : null };
    });
  };
  window.__hidePickupGlow = function () { pickups.forEach(function (p) { if (p.glow) p.glow.visible = false; }); return pickups.length; };
  window.__exposure = function (v) { BASE_EXPOSURE = v || 1.16; renderer.toneMappingExposure = BASE_EXPOSURE; return renderer.toneMappingExposure; };
  window.__hud = function (on) { window.__hudOff = (on === false); return !window.__hudOff; };
  /* QA 钩子：出片帧的 HUD 与可玩页 HUD 是不是同一份。
     给出同一份 spec 与同一套实时值，页面里就能用共享渲染器把 HUD 层单独渲染一遍，
     再与出片帧逐像素比对（方案 §四「可玩页与出片片头一致」）。
     w/h 是出片画布的像素尺寸（renderer 的实际分辨率，不是 CSS 尺寸）。 */
  window.__hudState = function () {
    return {
      spec: HUD_SPEC,
      state: hudFilmState(),
      w: renderer.domElement.width, h: renderer.domElement.height
    };
  };
  window.__cards = function (on) { window.__cardsOff = (on === false); return !window.__cardsOff; };
  window.__overlay = function (title, sub) { window.__overlayText = title || null; window.__overlaySub = sub || null; return !!title; };
  window.__canvasJPEG = function (quality) {
    renderer.render(scene, camera);
    var out = document.createElement('canvas');
    out.width = canvas.width; out.height = canvas.height;
    var ctx2 = out.getContext('2d');
    var stops = skyStops || [[0, R.palette.skyTop], [0.26, R.palette.skyTop], [0.62, R.palette.skyBottom], [1, R.palette.fog]];
    var grad = ctx2.createLinearGradient(0, 0, 0, out.height);
    stops.forEach(function (st) { grad.addColorStop(st[0], st[1]); });
    ctx2.fillStyle = grad;
    ctx2.fillRect(0, 0, out.width, out.height);
    ctx2.drawImage(canvas, 0, 0);
    return out.toDataURL('image/jpeg', quality || 0.92);
  };

  /* ===== D-64 / 36 放行单：__selfTest —— 只挂本轮能测的 B4 几何数值 + B5 有限性 + C2 dead；玩法三档与 13 断言标 NOT_ASSESSED ===== */
  window.__selfTest = function () {
    var detail = {};
    var pass = true;
    function assess(key, status, body) {
      detail[key] = Object.assign({ status: status }, body || {});
      if (status === 'FAIL') pass = false;
    }

    if (!ISLAND) {
      assess('island', 'FAIL', { reason: 'window.ISLAND 未注入' });
      return { check: { pass: false, detail: detail } };
    }

    // B4 几何/数值：落点带连续平面、湿界、九灯坐标。
    /* 落点带与湿界是「按岛声明」的能力：只有声明了 layout.band 的岛才测落点带，
       只有声明了 layout.wet 的岛才测湿界。此前这里无条件读 band.x0 / wet.x，
       没声明的岛（03/04/05）一调 __selfTest 就抛 TypeError，tools/accept.mjs
       对这些岛完全跑不了。未声明的子项记 SKIP，不算失败。 */
    var L = ISLAND.layout, band = L.band || null, wet = L.wet || null;
    var bandHeights = [], bandGaps = 0, bandSamples = 0, bandContinuous = null, bandTarget = null;
    if (band) {
      for (var bx = band.x0; bx <= band.x1 + 1e-6; bx += 0.1) {
        for (var bz = band.z0; bz <= band.z1 + 1e-6; bz += 0.25) {
          var gh = groundAt(bx, bz);
          bandSamples++;
          if (gh <= 0) bandGaps++;
          else bandHeights.push(gh);
        }
      }
      bandTarget = Math.round(band.y);
      bandContinuous = bandGaps === 0 && bandHeights.length > 0 && bandHeights.every(function (h) { return h === bandTarget; });
    }

    // 湿界：x < wet.x 为湿(sandy)，x > wet.x 不为湿。
    var wetLeft = null, dryRight = null;
    if (wet) {
      wetLeft = sandy[cell(wet.x - 0.5, 0)] === 1;
      dryRight = sandy[cell(wet.x + 0.5, 0)] === 0;
    }

    // 九灯：数量、坐标有限、互不重合。
    /* 期望间距不硬编码：0.54 m 那条直线布局已被 D-77 明确否掉
       （02 岛改成西三/中三/沙嘴三堆，最优 26.87 m），各岛灯距本就不同。
       旧版断言固定 0.54，导致 01/02/03/04/05 五座岛的 b4_geometry 长期
       全线 FAIL，门禁形同虚设。岛若要声明期望间距，在 layout.lampPitch 里写，
       没写就只测「九盏、有限、不重合」。 */
    var lamps = ISLAND.lamps || [];
    var lampFinite = lamps.every(function (l) { return isFinite(l.x) && isFinite(l.z) && isFinite(l.y); });
    var lampPitches = [];
    for (var li = 0; li + 1 < lamps.length; li++) {
      lampPitches.push(+Math.hypot(lamps[li + 1].x - lamps[li].x, (lamps[li + 1].y || 0) - (lamps[li].y || 0), lamps[li + 1].z - lamps[li].z).toFixed(4));
    }
    var lampDistinct = lamps.length < 2 || lampPitches.every(function (p) { return p > 0.05; });
    var declaredPitch = (L.lampPitch !== undefined && L.lampPitch !== null) ? Number(L.lampPitch) : null;
    var lampSpacingOk = declaredPitch === null ? null
      : lampPitches.every(function (p) { return Math.abs(p - declaredPitch) < 1e-3; });

    // B5 有限性：网格高度全有限、无 NaN 穿透。
    var gridFinite = true;
    for (var gi = 0; gi < N * N; gi++) { if (!isFinite(height[gi])) { gridFinite = false; break; } }

    /* b4_geometry 由三个子项组成，各子项按岛声明能力决定测不测：
       band（layout.band）、wet（layout.wet）、lamps（ISLAND.lamps）。
       未声明的子项记 SKIP 且不参与判定；子项全未声明时整项记 NOT_ASSESSED。 */
    var b4Parts = [];
    if (band) b4Parts.push(bandContinuous);
    if (wet) b4Parts.push(wetLeft && dryRight);
    b4Parts.push(lamps.length === 9 && lampFinite && lampDistinct);
    if (lampSpacingOk !== null) b4Parts.push(lampSpacingOk);
    var b4Status = b4Parts.some(function (v) { return v === false; }) ? 'FAIL'
      : (b4Parts.length ? 'PASS' : 'NOT_ASSESSED');
    assess('b4_geometry', b4Status, {
      band: band ? { x0: band.x0, x1: band.x1, z0: band.z0, z1: band.z1, y: band.y, targetHeight: bandTarget, gaps: bandGaps, samples: bandSamples, continuous: bandContinuous }
        : { status: 'SKIP', reason: '本岛 layout 未声明 band' },
      wet: wet ? { axis: wet.axis, x: wet.x, leftWet: wetLeft, rightDry: dryRight }
        : { status: 'SKIP', reason: '本岛 layout 未声明 wet' },
      lamps: {
        count: lamps.length, finite: lampFinite, distinct: lampDistinct,
        pitches: lampPitches,
        declaredPitch: declaredPitch,
        spacingOk: lampSpacingOk === null ? 'SKIP（未声明 lampPitch）' : lampSpacingOk,
        coords: lamps.map(function (l) { return { x: l.x, z: l.z, y: l.y }; })
      }
    });
    assess('b5_finite', gridFinite ? 'PASS' : 'FAIL', { gridFinite: gridFinite, worldSize: N });

    // C2 dead%：由取证帧脚本回写 __lastDead；页面内无帧缓冲采样时为 null。
    var dead = (typeof window.__lastDead === 'number') ? window.__lastDead : null;
    assess('c2_dead', (dead === null ? 'NOT_ASSESSED' : (dead <= 1 ? 'PASS' : 'FAIL')), { deadPct: dead, threshold: 1, note: 'dead=Y<6 像素占比，取证帧脚本采样回写' });

    // B1–B3 三档模拟、B4 玩法 13+fit 断言：玩法规则未接入，本轮 NOT_ASSESSED。
    var notReady = '02-C-2 玩法规则尚未接进体素引擎，无胜利/失败判定目标，本轮只做视觉预览';
    assess('b1_reference', 'NOT_ASSESSED', { reason: notReady });
    assess('b2_weak', 'NOT_ASSESSED', { reason: notReady });
    assess('b3_idle', 'NOT_ASSESSED', { reason: notReady });
    assess('b4_gameplay_asserts', 'NOT_ASSESSED', { reason: notReady + '；13+fit 断言待玩法接入后补' });

    /* —— 界面断言（界面升级）——
       hud.rule     标题卡正文 = 本岛 rule，且与其它岛的 rule 都不相同
       hud.timer    倒计时 = 本岛 layout.timeout（开局前那段时间也算）
       hud.readouts 读数项 ≥ 2，且数值有限
       hud.fit      窄屏不滚动、不溢出（HUD 常驻块都在视口内） */
    var UISel = window.ISLAND_UI || null;
    var banEl = hud.el.querySelector('#ydBanner');
    var banP = banEl ? banEl.querySelector('p') : null;
    var banH4 = banEl ? banEl.querySelector('h4') : null;
    if (!UISel) {
      assess('hud.rule', 'SKIP', { reason: '本页未注入 window.ISLAND_UI（模板圆岛）' });
      assess('hud.timer', 'SKIP', { reason: '本页未注入 window.ISLAND_UI（模板圆岛）' });
      assess('hud.readouts', 'SKIP', { reason: '本页未注入 window.ISLAND_UI（模板圆岛）' });
    } else {
      var shownRule = banP ? banP.textContent : '';
      var shownTitle = banH4 ? banH4.textContent : '';
      var RULES = window.ISLAND_RULES || {};
      var dup = [];
      for (var rid in RULES) { if (rid !== UISel.id && RULES[rid] === shownRule) dup.push(rid); }
      assess('hud.rule', (shownRule === UISel.rule && dup.length === 0 && shownTitle === UISel.name) ? 'PASS' : 'FAIL', {
        island: UISel.id + ' · ' + UISel.name, shown: shownRule, expect: UISel.rule,
        title: shownTitle, expectTitle: UISel.name,
        otherIslands: Object.keys(RULES).length, duplicatedWith: dup
      });

      var to = (ISLAND.layout && ISLAND.layout.timeout) || 0;
      var shownSec = Math.max(0, Math.ceil(timeLeft));
      var shownText = timerEl ? timerEl.textContent : '';
      var timerOk = phase === 'title'
        ? (shownSec === to && shownText === fmtTime(to))
        : (shownSec <= to && shownText === fmtTime(shownSec));
      assess('hud.timer', timerOk ? 'PASS' : 'FAIL', {
        island: UISel.id, phase: phase, countdown: shownSec, timeout: to,
        shown: shownText, expect: fmtTime(to)
      });

      var list = readoutList();
      var allFinite = list.length > 0 && list.every(function (r) {
        return isFinite(Number(String(r.v).replace(/[^0-9.\-]/g, '')));
      });
      assess('hud.readouts', (list.length >= 2 && allFinite) ? 'PASS' : 'FAIL', {
        island: UISel.id, count: list.length, finite: allFinite,
        items: list.map(function (r) { return r.k + '=' + r.v + (r.u ? r.u : ''); }),
        declared: (UISel.readouts || []).map(function (r) { return r.key; }),
        domItems: hud.el.querySelectorAll('.yd-read').length
      });
    }
    /* 窄屏不溢出：文档不滚动 + HUD 各常驻块都在视口内。fixed 定位的元素不会让
       文档滚动，只看 scrollWidth 会把"读数列压到画面外"这种坏法放过去，所以两块都查。 */
    var doc = document.documentElement;
    var noScroll = doc.scrollWidth <= window.innerWidth + 1 && doc.scrollHeight <= window.innerHeight + 1;
    var over = [];
    ['.yd-top', '.yd-reads', '.yd-ctl', '.yd-band'].forEach(function (sel) {
      var e = hud.el.querySelector(sel);
      if (!e) return;
      var st = window.getComputedStyle(e);
      if (st.display === 'none' || st.visibility === 'hidden') return;
      var r = e.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return;
      if (r.left < -1 || r.top < -1 || r.right > window.innerWidth + 1 || r.bottom > window.innerHeight + 1) {
        over.push({ sel: sel, rect: [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)] });
      }
    });
    var trRect = trLayer.getBoundingClientRect();
    if (trRect.width > 0 && (trRect.left < -1 || trRect.top < -1 || trRect.right > window.innerWidth + 1 || trRect.bottom > window.innerHeight + 1)) {
      over.push({ sel: '.vox-tr', rect: [Math.round(trRect.left), Math.round(trRect.top), Math.round(trRect.right), Math.round(trRect.bottom)] });
    }
    assess('hud.fit', (noScroll && over.length === 0) ? 'PASS' : 'FAIL', {
      viewport: window.innerWidth + '×' + window.innerHeight,
      scroll: doc.scrollWidth + '×' + doc.scrollHeight, noScroll: noScroll, overflow: over
    });

    return { check: { pass: pass, detail: detail } };
  };
})();
