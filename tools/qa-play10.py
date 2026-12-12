#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
qa-play10.py — 第 10 关「整局自动判通」验收器（D-155）

跟旧脚本的根本区别：旧脚本用 __placeHero 把人瞬移到站位，测不出绕障与真实耗时；
本脚本在页内自己建栅格图、跑 A*（把三口煤斗当圆形障碍绕开），然后用真按键
（__press 8 向）一步步走过去，全程吃引擎的碰撞与平滑，测出来的时间就是机器真走的。

只依赖 __qa 契约（D-155 固版）+ __advance/__press/__step/__placeHero，
不读任何内部变量名，玩法改了照样能跑。

用法：
    python3 tools/qa-play10.py              # 跑一遍，打印每趟耗时与终局
    python3 tools/qa-play10.py --shots      # 另外存一张通关帧到 成品/10-热胀/
"""
import os
import json
import sys
import time
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
URL = "file://" + ROOT + "/play-10.html"
SHOTS = "--shots" in sys.argv

# 页内验收器：建图 → A* → 真按键走位 → 按正解下煤
QA_JS = r"""
(async () => {
  const qa = window.__qa;
  if (!qa) return { fatal: 'no __qa contract' };
  const M = qa.meta();

  /* ---------- 1. 栅格地图 ---------- */
  const STEP = 0.20;
  const B = M.bounds;
  const GX0 = B.minx - 0.4, GZ0 = B.minz - 0.4;
  const NX = Math.round((B.maxx - B.minx + 0.8) / STEP) + 1;
  const NZ = Math.round((B.maxz - B.minz + 0.8) / STEP) + 1;
  const W = new Uint8Array(NX * NZ);      /* 可走 */
  const CL = new Float32Array(NX * NZ);   /* 离最近圆形障碍的距离 */
  const IX = (x) => Math.min(NX - 1, Math.max(0, Math.round((x - GX0) / STEP)));
  const IZ = (z) => Math.min(NZ - 1, Math.max(0, Math.round((z - GZ0) / STEP)));
  const WX = (i) => GX0 + i * STEP;
  const WZ = (j) => GZ0 + j * STEP;
  let walkCells = 0;
  for (let i = 0; i < NX; i++) for (let j = 0; j < NZ; j++) {
    const k = i * NZ + j;
    W[k] = qa.walkable(WX(i), WZ(j)) ? 1 : 0;
    CL[k] = qa.clearance(WX(i), WZ(j));
    if (W[k]) walkCells++;
  }

  /* ---------- 2. A* ---------- */
  const gScore = new Float32Array(NX * NZ);
  const fScore = new Float32Array(NX * NZ);
  const from = new Int32Array(NX * NZ);
  const state = new Uint8Array(NX * NZ);   /* 0 未入 1 open 2 closed */
  function snapCell(i, j) {
    if (W[i * NZ + j]) return [i, j];
    for (let r = 1; r <= 8; r++) {
      for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) {
        if (Math.abs(a) !== r && Math.abs(b) !== r) continue;
        const ni = i + a, nj = j + b;
        if (ni < 0 || nj < 0 || ni >= NX || nj >= NZ) continue;
        if (W[ni * NZ + nj]) return [ni, nj];
      }
    }
    return null;
  }
  function astar(sx, sz, tx, tz) {
    const s0 = snapCell(IX(sx), IZ(sz));
    const t0 = snapCell(IX(tx), IZ(tz));
    if (!s0 || !t0) return null;
    const s = s0[0] * NZ + s0[1], t = t0[0] * NZ + t0[1];
    gScore.fill(Infinity); fScore.fill(Infinity); state.fill(0); from.fill(-1);
    const H = (i, j) => Math.hypot(i - t0[0], j - t0[1]);
    const open = [s];
    gScore[s] = 0; fScore[s] = H(s0[0], s0[1]); state[s] = 1;
    let guard = 0;
    while (open.length && guard++ < 400000) {
      let bi = 0;
      for (let k = 1; k < open.length; k++) if (fScore[open[k]] < fScore[open[bi]]) bi = k;
      const cur = open.splice(bi, 1)[0];
      state[cur] = 2;
      if (cur === t) break;
      const ci = Math.floor(cur / NZ), cj = cur % NZ;
      for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
        if (!di && !dj) continue;
        const ni = ci + di, nj = cj + dj;
        if (ni < 0 || nj < 0 || ni >= NX || nj >= NZ) continue;
        const nk = ni * NZ + nj;
        if (!W[nk] || state[nk] === 2) continue;
        /* 斜走不许切角：两个正交邻格都得通 */
        if (di && dj && (!W[(ci + di) * NZ + cj] || !W[ci * NZ + (cj + dj)])) continue;
        /* 贴墙罚项：离障碍越近越贵，路径自然会走通道中线，不蹭着斗边直角拐 */
        const wall = Math.max(0, 0.30 - CL[nk]);
        const cost = (di && dj ? 1.4142 : 1) + wall * 4;
        const ng = gScore[cur] + cost;
        if (ng < gScore[nk] - 1e-9) {
          gScore[nk] = ng; from[nk] = cur; fScore[nk] = ng + H(ni, nj);
          if (state[nk] !== 1) { open.push(nk); state[nk] = 1; }
        }
      }
    }
    if (t !== s && from[t] < 0) return null;
    const path = [];
    let c = t;
    while (c !== -1) { path.push(c); if (c === s) break; c = from[c]; }
    path.reverse();
    return path.map((k) => ({ x: WX(Math.floor(k / NZ)), z: WZ(k % NZ) }));
  }

  /* ---------- 3. 视线简化（把格子台阶拉成直线段） ---------- */
  function los(a, b) {
    const d = Math.hypot(b.x - a.x, b.z - a.z);
    const n = Math.max(1, Math.ceil(d / 0.12));
    for (let k = 1; k <= n; k++) {
      const x = a.x + (b.x - a.x) * k / n, z = a.z + (b.z - a.z) * k / n;
      if (!qa.walkable(x, z)) return false;
      if (qa.clearance(x, z) < 0.28) return false;   /* 0.3 身位，留 2 cm */
    }
    return true;
  }
  function smooth(path) {
    if (!path || path.length < 2) return path || [];
    const out = [path[0]];
    let i = 0;
    while (i < path.length - 1) {
      let j = path.length - 1;
      for (; j > i + 1; j--) if (los(path[i], path[j])) break;
      out.push(path[j]); i = j;
    }
    return out;
  }

  /* ---------- 4. 8 向按键驱动 ---------- */
  const K = { W: 'KeyW', A: 'KeyA', S: 'KeyS', D: 'KeyD' };
  function setDir(dx, dz) {
    const m = Math.hypot(dx, dz) || 1, cx = dx / m, cz = dz / m;
    const T = 0.383;   /* sin22.5°：落在哪个 22.5° 扇区就按哪几个键 */
    __press(K.D, cx > T); __press(K.A, cx < -T);
    __press(K.S, cz > T); __press(K.W, cz < -T);
  }
  function clearKeys() { __press(K.W, false); __press(K.A, false); __press(K.S, false); __press(K.D, false); }

  function walkDirect(tx, tz, maxSec) {
    const maxF = Math.round(maxSec * 60);
    let prev = qa.pos(), still = 0;
    for (let f = 0; f < maxF; f++) {
      const p = qa.pos();
      const dx = tx - p.x, dz = tz - p.z, d = Math.hypot(dx, dz);
      if (d < 0.16) { clearKeys(); return { ok: true, frames: f, d: +d.toFixed(2) }; }
      setDir(dx, dz);
      qa.sim(1 / 60, 1);
      const q = qa.pos();
      if (Math.hypot(q.x - prev.x, q.z - prev.z) < 0.003) still++; else still = 0;
      prev = q;
      if (still > 45) { clearKeys(); return { ok: false, why: 'stuck', at: [q.x, q.z], d: +d.toFixed(2) }; }
    }
    clearKeys();
    return { ok: false, why: 'seg-timeout' };
  }

  function goTo(tx, tz, maxSec) {
    const p = qa.pos();
    const raw = astar(p.x, p.z, tx, tz);
    if (!raw) return { ok: false, why: 'nopath', from: [p.x, p.z], to: [tx, tz] };
    const path = smooth(raw);
    let legs = 0;
    for (let i = 1; i < path.length; i++) {
      const seg = Math.hypot(path[i].x - path[i - 1].x, path[i].z - path[i - 1].z);
      const r = walkDirect(path[i].x, path[i].z, Math.max(1.5, seg / 1.5 + 1.2));
      legs++;
      if (!r.ok) return { ok: false, why: r.why, leg: legs, at: r.at, d: r.d };
    }
    /* 最后一段的落点误差：网格吸附会留一点,再补一程 */
    const q = qa.pos();
    if (Math.hypot(q.x - tx, q.z - tz) > 0.30) {
      const r2 = walkDirect(tx, tz, 2.5);
      if (!r2.ok) return { ok: false, why: r2.why, leg: 'final', d: r2.d };
    }
    return { ok: true, cells: raw.length, legs };
  }

  /* ---------- 5. 正解计划（6 趟：铁 3 / 铜 2 / 铝 1） ---------- */
  const BX = { 0: -3.5, 1: 0, 2: 3.5 };
  const HOPS = [{ x: -3.5, z: 4.02 }, { x: 0, z: 4.12 }, { x: 3.5, z: 4.02 }];
  const PLAN = [
    { hop: 0, drops: [[0, -0.98, 3]] },                     /* 铁北根 3 盆 */
    { hop: 0, drops: [[0, 0.00, 3]] },                      /* 铁中根 3 盆 */
    { hop: 0, drops: [[0, 0.98, 3]] },                      /* 铁南根 3 盆 */
    { hop: 1, drops: [[1, -0.98, 2], [1, 0.00, 1]] },       /* 铜北根 2 + 铜中根 1 */
    { hop: 1, drops: [[1, 0.00, 1], [1, 0.98, 2]] },        /* 铜中根补 1 + 铜南根 2 */
    { hop: 2, drops: [[2, -0.98, 1], [2, 0.00, 1], [2, 0.98, 1]] }  /* 铝三根各 1 */
  ];

  /* ---------- 6. 跑 ---------- */
  __advance();
  for (let i = 0; i < 6; i++) qa.sim(1 / 60, 1);
  const t0 = qa.state();
  const legs = [];
  const trips = [];

  for (let ti = 0; ti < PLAN.length; ti++) {
    const T = PLAN[ti];
    const hp = HOPS[T.hop];
    const need = T.drops.reduce((a, b) => a + b[2], 0);
    const before = qa.state();

    /* 6.1 走到斗边（正南 1.18 m，取煤半径 2.5 内、断不贴碰撞圈） */
    const r1 = goTo(hp.x, hp.z + 1.18, 16);
    legs.push({ trip: ti + 1, leg: 'to-hop', ok: r1.ok, why: r1.why || null, d: r1.d || null });

    /* 6.2 装煤：一次 E 装满一篮（3 盆），直到手上够本趟要下的数 */
    let picked = 0;
    for (let k = 0; k < 4; k++) {
      if (qa.state().carry >= need) break;
      qa.act('pick'); qa.sim(1 / 60, 2); picked++;
    }
    const afterPick = qa.state();

    /* 6.3 逐根下煤
     * 站位分两步，跟真人一致：先走到杆的**正面**（z + 0.95，走直线，路径最短），
     * 再朝杆贴半步把身转过去（引擎的 E 现在是「先认正对着的那根」，不转身就可能认到身后）。
     * 贴到 0.42 m：距目标 0.42，距同束邻杆 0.98-0.42=0.56 且背对 → 不会被抢。 */
    let dumped = 0, misdrop = 0;
    for (let di = 0; di < T.drops.length; di++) {
      const band = T.drops[di][0], z = T.drops[di][1], n = T.drops[di][2];
      const rx = BX[band];
      const r2 = goTo(rx, z + 0.95, 14);
      legs.push({ trip: ti + 1, leg: 'to-rod', band: band, z: z, stand: [+rx.toFixed(2), +(z + 0.95).toFixed(2)],
                  ok: r2.ok, why: r2.why || null, d: r2.d || null });
      /* 转身：朝杆走一小步（真人也是走近一点再按 E；这一步不到位就可能有歧义） */
      const turn = walkDirect(rx, z + 0.42, 1.2);
      legs.push({ trip: ti + 1, leg: 'face-rod', band: band, z: z, ok: turn.ok, why: turn.why || null });
      for (let k = 0; k < n; k++) {
        const pre = qa.state().rods.filter((r) => r.band === band && Math.abs(r.z - z) < 0.01)[0];
        const actRet = qa.act('dump'); qa.sim(1 / 60, 2);
        legs.push({ trip: ti + 1, leg: 'act', ok: true, band: band, z: z, k: k,
                    pos: qa.pos(), ret: actRet });
        const post = qa.state().rods.filter((r) => r.band === band && Math.abs(r.z - z) < 0.01)[0];
        if (!pre || !post || post.coal !== pre.coal + 1) {
          misdrop++;
          legs.push({ trip: ti + 1, leg: 'dump-miss', ok: false, band: band, z: z,
                      want: (pre ? pre.coal + 1 : null), got: (post ? post.coal : null),
                      carry: qa.state().carry });
        } else dumped++;
      }
    }
    const after = qa.state();
    trips.push({
      trip: ti + 1, hop: T.hop, need: need,
      carryIn: before.carry, carryAfterPick: afterPick.carry, carryOut: after.carry,
      picked: picked, dumped: dumped, misdrop: misdrop,
      t: +(after.elapsed - before.elapsed).toFixed(2),
      timeLeft: after.time,
      phase: after.phase
    });
    if (after.phase === 'won') break;
    if (after.time <= 0.1) break;
    if (!r1.ok) break;
  }

  /* 6.4 结算：再推 0.5 s 让闸/灯判定落地 */
  qa.sim(1 / 60, 30);
  const end = qa.state();
  const gs = window.__gameState();
  clearKeys();

  return {
    meta: { island: M.island, speed: M.speed, timeout: M.timeout, par: M.par,
            start: M.start, blockers: M.blockers, carryMax: M.carryMax,
            pickR: M.pickR, dumpR: M.dumpR },
    grid: { nx: NX, nz: NZ, step: STEP, walkCells: walkCells, walkArea: +(walkCells * STEP * STEP).toFixed(1) },
    trips: trips,
    legs: legs,
    final: {
      phase: end.phase, won: end.won, score: end.score,
      elapsed: end.elapsed, timeLeft: end.time, walked: gs.walked,
      hero: end.hero, carry: end.carry,
      hoppers: end.hoppers, rods: end.rods,
      lampsLit: end.lampsLit, gates: end.gates
    },
    startSnapshot: { t: t0.time, phase: t0.phase }
  };
})()
"""


def main():
    out = {}
    errs = []
    with sync_playwright() as p:
        browser = p.chromium.launch(args=[
            "--enable-unsafe-swiftshader", "--use-gl=angle", "--use-angle=swiftshader",
        ])
        page = browser.new_page(viewport={"width": 1280, "height": 720})
        page.on("pageerror", lambda e: errs.append(str(e)))
        page.on("console", lambda m: errs.append("console:" + m.text) if m.type == "error" else None)
        page.goto(URL, wait_until="load")
        page.wait_for_function("window.__gameState && window.__gameState().phase", timeout=60000)
        page.evaluate("window.__step(1/60,3)")

        t_wall = time.time()
        out = page.evaluate(QA_JS)
        wall = time.time() - t_wall

        if SHOTS:
            import os
            dst = ROOT + "/成品/10-热胀"
            if os.path.isdir(dst):
                page.evaluate("window.__step(1/60,2)")
                page.screenshot(path=dst + "/10关-机器人通关-1211.png")

        browser.close()

    if out.get("fatal"):
        print("FATAL:", out["fatal"])
        return 1

    m = out["meta"]
    print("== 契约 ==")
    print("  island %s  speed %.2f m/s  timeout %ss  par %ss  carryMax %s" % (
        m["island"], m["speed"], m["timeout"], m["par"], m["carryMax"]))
    print("  blockers %s" % m["blockers"])
    g = out["grid"]
    print("  栅格 %dx%d step %.2f 可走 %d 格 = %.1f m²" % (g["nx"], g["nz"], g["step"], g["walkCells"], g["walkArea"]))

    print("\n== 每趟 ==")
    for t in out["trips"]:
        print("  趟%d 斗%d 需%d盆 | 装后手%d 剩手%d | 下%d次 | 本趟 %.2fs 剩 %.1fs %s" % (
            t["trip"], t["hop"], t["need"], t["carryAfterPick"], t["carryOut"],
            t["dumped"], t["t"], t["timeLeft"], "WON" if t["phase"] == "won" else ""))

    bad = [l for l in out["legs"] if l.get("ok") is False]
    print("\n== 走位 ==")
    print("  段数 %d，失败 %d" % (len(out["legs"]), len(bad)))
    for b in bad[:8]:
        print("   FAIL", b)

    f = out["final"]
    print("\n== 终局 ==")
    print("  phase=%s score=%s 用时 %.2fs 剩 %.2fs 走了 %.1f m" % (
        f["phase"], f["score"], f["elapsed"], f["timeLeft"], f["walked"]))
    print("  人 (%.2f, %.2f) 手 %d/%d 灯 %d/9" % (
        f["hero"]["x"], f["hero"]["z"], f["carry"], m["carryMax"], f["lampsLit"]))
    print("  斗 %s" % f["hoppers"])
    for r in f["rods"]:
        print("    rod %s band %d coal %d ok %s" % (r["id"], r["band"], r["coal"], r["ok"]))
    print("  闸 %s" % f["gates"])
    print("\n墙钟 %.1fs  pageerror %d" % (wall, len(errs)))
    for e in errs[:5]:
        print("  ERR", e)

    ok = (f["phase"] == "won" and f["score"] >= 9 and f["lampsLit"] == 9
          and not bad and len(errs) == 0
          and f["elapsed"] <= m["timeout"])
    print("\nRESULT: %s" % ("PASS" if ok else "FAIL"))
    with open("/tmp/qa-play10.json", "w") as fh:
        json.dump(out, fh, ensure_ascii=False, indent=1)
    return 0 if ok else 2


if __name__ == "__main__":
    sys.exit(main())
