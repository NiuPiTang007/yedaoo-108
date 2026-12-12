# 第三方组件声明

本仓库包含以下第三方作品。它们各自的许可与版权声明如下，原文照录。

---

## 1. three.js r187

- 文件：`tools/three.js`（打包时内联进 `play-10.html`）
- 来源：https://github.com/mrdoob/three.js
- 许可：MIT
- 版权声明（取自文件首行）：

```
three.js 0.187.0 | MIT License | Copyright 2010-2025 three.js authors | https://threejs.org/
```

MIT 许可全文：

```
The MIT License

Copyright © 2010-2025 three.js authors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
```

---

## 2. dsh-game-studio（`template/voxel` 体素底座）

- 来源：https://github.com/ZSeven-W/dsh-game-studio
- npm：`@zseven-w/dsh-game-studio`
- 许可：MIT
- 本仓库的 `src/game.js`、`src/game.json`、`shared/ui/hud.js`、`build.mjs` 由该包的 `template/voxel`
  模板演化而来（该模板原名 Lantern Isle）。原包在其 README 中声明模板、精灵图与体素模型为本项目原创。
- 版权持有人：ZSeven-W（`package.json` 未单列 author 字段，版权归属见上游仓库与 LICENSE 文件）。

MIT 许可全文（同上，版权所有者为上游作者）：

```
The MIT License

Copyright (c) ZSeven-W

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
```

---

## 3. 本仓库自身的改动

在底座之上重写/新增的部分，版权归 NiuPiTang007，同样以 MIT 发布：

- 整关玩法与数值：取煤链路、闸压活塞、热膨胀判定、九灯落地、限时与配平
- `src/islands/10.js`（第 10 关布局，全新）、`src/islands/_kit.js`（关卡几何原语层）
- `src/game.js` 中的触屏动作键、碰撞脱困、灭灯压暗、`window.__qa` 验收契约层
- `tools/qa-play10.py`（页内 A* 寻路 + 真按键驱动的整局验收器）
