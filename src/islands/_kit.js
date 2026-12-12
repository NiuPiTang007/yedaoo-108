/* 关卡模板层（D-87）：把 01/02 反复手写的几何原语抽成公用件，03 起的关卡只描述"摆什么"。
 * 只放纯函数与常量，不碰引擎、不读 window.ISLAND。build.mjs 会在岛文件之前内联本文件。
 * 世界坐标：+x 向右，+z 朝镜头，水线 y=0，1 m 一格。
 */
window.KIT = (function () {
  'use strict';

  function rect(cx, cz, w, d) {
    return [[cx - w / 2, cz - d / 2], [cx + w / 2, cz - d / 2], [cx + w / 2, cz + d / 2], [cx - w / 2, cz + d / 2]];
  }

  function hashN(a, b) { var v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v); }

  function ring(cx, cz, r, n, rot) {
    var pts = [], i, a;
    for (i = 0; i < n; i++) {
      a = rot + (i / n) * Math.PI * 2;
      pts.push([+(cx + Math.cos(a) * r).toFixed(2), +(cz + Math.sin(a) * r).toFixed(2)]);
    }
    return pts;
  }

  function ellipse(cx, cz, rx, rz, n) {
    var pts = [], i, a;
    for (i = 0; i < n; i++) {
      a = (i / n) * Math.PI * 2;
      pts.push([+(cx + Math.cos(a) * rx).toFixed(2), +(cz + Math.sin(a) * rz).toFixed(2)]);
    }
    return pts;
  }

  /* —— zone 工厂：地面三件套 + 崖壁 + 坡 —— */
  function shore(poly, y, tint) { return { kind: 'shore', poly: poly, y: y, tint: tint }; }
  function slab(poly, y, tint, sideTint) { return { kind: 'slab', poly: poly, y: y, tint: tint, sideTint: sideTint }; }
  function cliff(poly, y, tint) { return { kind: 'cliff', poly: poly, y: y, tint: tint }; }

  /* 台阶坡：沿 axis 铺 steps 级，每级 rise 米、每级一格深，返回 slab 数组。
   * 这是 03 岛"坡度"知识点的地形载体，也是 1 m 网格里唯一能做连续高差的办法。 */
  function stair(opts) {
    var out = [], i, poly;
    var along = opts.along || 'x';
    for (i = 0; i < opts.steps; i++) {
      var y = opts.y0 + (i + 1) * opts.rise;
      if (along === 'x') {
        poly = rect(opts.x0 + i * opts.step, opts.zc, opts.step, opts.wide);
      } else {
        poly = rect(opts.xc, opts.z0 + i * opts.step, opts.wide, opts.step);
      }
      out.push(slab(poly, +y.toFixed(2), opts.tint, opts.sideTint));
    }
    return out;
  }

  /* 崖壁围墙：给一块台地四周封一圈实心墙，只在缺口处留坡口。
   * gaps: [[中心x, 中心z, 半宽], ...]，用矩形挖口太麻烦，改成"跳过落在缺口内的墙格"不必——
   * 1 m 网格下直接按边分四段，缺口用分段留空实现。 */
  function wallRing(cx, cz, w, d, y, tint, gaps) {
    var t = 1.0, parts = [];
    gaps = gaps || [];
    function blocked(x, z) {
      for (var i = 0; i < gaps.length; i++) {
        if (Math.abs(x - gaps[i][0]) <= gaps[i][2] && Math.abs(z - gaps[i][1]) <= gaps[i][3]) return true;
      }
      return false;
    }
    var stepX = 1.0;
    for (var x = cx - w / 2; x <= cx + w / 2; x += stepX) {
      if (!blocked(x, cz - d / 2)) parts.push(cliff(rect(x, cz - d / 2, t, t), y, tint));
      if (!blocked(x, cz + d / 2)) parts.push(cliff(rect(x, cz + d / 2, t, t), y, tint));
    }
    for (var z = cz - d / 2 + stepX; z <= cz + d / 2 - stepX; z += stepX) {
      if (!blocked(cx - w / 2, z)) parts.push(cliff(rect(cx - w / 2, z, t, t), y, tint));
      if (!blocked(cx + w / 2, z)) parts.push(cliff(rect(cx + w / 2, z, t, t), y, tint));
    }
    return parts;
  }

  /* 道具摆放器：离灯、离起点太近的一律丢掉，尺寸只允许 0.15–0.40 m（D-85 的教训）。 */
  function propsBuilder(lamps, start) {
    var list = [];
    function near(x, z, r) {
      var i;
      for (i = 0; i < lamps.length; i++) if (Math.hypot(x - lamps[i][0], z - lamps[i][1]) < r) return true;
      return start ? Math.hypot(x - start[0], z - start[1]) < r : false;
    }
    return {
      list: list,
      put: function (x, z, y, sx, sy, sz, ry, tint) {
        if (!(sx >= 0.12 && sx <= 0.42 && sy >= 0.08 && sy <= 0.42 && sz >= 0.12 && sz <= 0.42)) {
          throw new Error('KIT.put 尺寸越界: ' + [sx, sy, sz]);
        }
        list.push({ x: +x.toFixed(2), z: +z.toFixed(2), y: +y.toFixed(2), sx: sx, sy: sy, sz: sz, ry: ry || 0, tint: tint });
      },
      scatter: function (cx, cz, rx, rz, n, opts) {
        for (var i = 0; i < n; i++) {
          var a = hashN(i, opts.seed || 7) * Math.PI * 2;
          var rr = 0.35 + hashN(i, (opts.seed || 7) + 6) * 0.65;
          var x = cx + Math.cos(a) * rx * rr, z = cz + Math.sin(a) * rz * rr;
          if (near(x, z, opts.clear || 0.5)) continue;
          var g = 0.16 + hashN(i, 19) * 0.18;
          list.push({ x: +x.toFixed(2), z: +z.toFixed(2), y: +(opts.y + g * 0.5).toFixed(2),
            sx: g, sy: g * 0.7, sz: g * 0.85, ry: a, tint: opts.tint });
        }
      },
      near: near
    };
  }

  return {
    rect: rect, ring: ring, ellipse: ellipse, hashN: hashN,
    shore: shore, slab: slab, cliff: cliff, stair: stair, wallRing: wallRing,
    propsBuilder: propsBuilder
  };
})();
