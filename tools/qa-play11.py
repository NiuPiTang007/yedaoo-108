#!/usr/bin/env python3
"""第 11 关（配重投石）整局验收器 —— 仿 qa-play10.py 的口径：只走 __qa 契约 + 真按键。

流程：逐台走到机器旁 → 用 act('cycle') 拨到正解档 → act('fire') 发射 → 推帧到落地
      → 回读 lit / score。九台全中才算 PASS，中途任何一台打不中、或落点误判，都记失败。

用法：
  python3 tools/qa-play11.py            # 横屏 1280x720
  python3 tools/qa-play11.py --port     # 竖屏 390x844
"""
import json, sys, os
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PAGE = "file://" + os.path.join(ROOT, "play-11.html")
PORT = "--port" in sys.argv

def main():
    fails, errs = [], []
    with sync_playwright() as p:
        b = p.chromium.launch(args=["--enable-unsafe-swiftshader", "--use-gl=angle", "--use-angle=swiftshader"])
        pg = b.new_page(viewport={"width": 390, "height": 844} if PORT else {"width": 1280, "height": 720})
        pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.on("console", lambda m: errs.append("CONSOLE:" + m.text) if m.type == "error" else None)
        pg.goto(PAGE); pg.wait_for_timeout(1800)
        if pg.evaluate("window.__islandErr || null"):
            fails.append("islandErr: " + str(pg.evaluate("window.__islandErr")))
        pg.evaluate("window.__advance()"); pg.evaluate("window.__step(1/60,4)")

        meta = pg.evaluate("window.__qa.meta()")
        machines = pg.evaluate("window.__trebAll()")
        if len(machines) != 9:
            fails.append("机器数 %d != 9" % len(machines))

        LAMP_TOTAL = 9
        for m in machines:
            mid, mx_, mz_ = m["id"], m["target"]["x"], None
            # 站到这台机器南侧 1.4 m
            pg.evaluate("window.__placeHero(%f, 5.9)" % m["target"]["x"])
            pg.evaluate("window.__step(1/60,2)")
            # 拨到正解档：answer 与 tiers 的索引由射程反推
            want = m["answer"]
            for _ in range(3):
                cur = pg.evaluate("window.__trebAll()[%d]" % mid)
                if abs(cur["shot"] - m["dist"]) < 1e-6:
                    break
                pg.evaluate("window.__qa.act('cycle')")
                pg.evaluate("window.__step(1/60,2)")
            cur = pg.evaluate("window.__trebAll()[%d]" % mid)
            if abs(cur["shot"] - m["dist"]) > 0.55:
                fails.append("台 %d 拨不到正解：shot %.2f vs dist %.2f" % (mid, cur["shot"], m["dist"]))
                continue
            ret = pg.evaluate("window.__qa.act('fire')")
            if not ret.get("ok"):
                fails.append("台 %d 发射失败 %s" % (mid, ret))
                continue
            pg.evaluate("window.__step(1/60, 120)")
            after = pg.evaluate("window.__trebAll()[%d]" % mid)
            if not after["lit"]:
                fails.append("台 %d 未点亮（shot %.2f / dist %.2f）" % (mid, after["shot"], after["dist"]))
            score = pg.evaluate("window.__gameState().score")
            if score != mid + 1:
                fails.append("台 %d 后 score=%s，应为 %d" % (mid, score, mid + 1))

        st = pg.evaluate("window.__gameState()")
        pg.wait_for_timeout(600)
        st2 = pg.evaluate("window.__gameState()")
        lamps = pg.evaluate("window.__lampState().lamps")
        lit = sum(1 for l in lamps if l["lit"])
        if lit != 9: fails.append("亮灯 %d/9" % lit)
        if st2["phase"] != "won": fails.append("phase=%s（应 won）" % st2["phase"])
        if errs: fails.append("页面报错 %d 条：%s" % (len(errs), errs[:3]))

        out = {"pass": not fails, "fails": fails, "score": st2["score"], "phase": st2["phase"],
               "elapsed": st2["elapsed"], "lit": lit, "viewport": "390x844" if PORT else "1280x720"}
        print(json.dumps(out, ensure_ascii=False, indent=1))
        with open("/tmp/qa-play11.json", "w", encoding="utf-8") as f:
            json.dump(out, f, ensure_ascii=False, indent=1)
        b.close()
    return 0 if not fails else 1

if __name__ == "__main__":
    sys.exit(main())
