/* 夜岛线共享 HUD —— 体素底座与一百零八项目共用同一份实现。
 *
 * 唯一实现。两条线各自的 build.mjs 用相对路径读进来内联：
 *   gameAi/shared/ui/hud.js
 * 位置在仓库根的 shared/ 下，因为两个工程都没有公共 src/，而两边都是
 * 「源码内联进单文件 HTML」的构建。
 *
 * 设计约束（别改坏）：
 *   1. CSS 类名与视觉与原 `夜岛一百零八-项目/src/kit/hud.js` 逐字一致 ——
 *      108 的 19 关已经在这套外观上跑过 42 条自检，换过去不能有一像素差别。
 *   2. 接口按 108 现成的样子定，不重新发明：
 *      createHUD(host, spec, cb) → { el, setReadout, setBand, setControl,
 *                                    showCard, hideCard, plot, banner, inputs }
 *   3. 模块自己不认「潮位」「坡度」这类词 —— 样式与文案全部从 spec 进来。
 *   4. 出片用的 canvas 版渲染器也在本文件（renderFilmHUD），
 *      与 DOM 版读同一份 spec/state，杜绝「可玩页和成片长得不一样」。
 *
 * 2026-12-05：自 夜岛一百零八-项目/src/kit/hud.js 抽出并泛化。
 */
window.YD = window.YD || {};

(function () {
  'use strict';

  var CSS = `
  .yd-hud{position:fixed;inset:0;pointer-events:none;z-index:5;
    font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif;color:#dfe6f5}
  .yd-top{position:absolute;left:0;right:0;top:0;padding:max(14px,env(safe-area-inset-top)) 20px 0;display:flex;flex-direction:column;gap:4px}
  .yd-top .id{font-size:11px;letter-spacing:.22em;color:#7f8ba6}
  .yd-top .goal{font-size:clamp(15px,2.1vw,20px);font-family:"Songti SC","STSong",serif;letter-spacing:.04em;text-shadow:0 2px 12px rgba(0,0,0,.6)}
  .yd-top .goal b{color:#ffb85e;font-weight:600}
  .yd-reads{position:absolute;left:20px;top:84px;display:flex;flex-direction:column;gap:10px}
  .yd-read{background:rgba(9,14,26,.6);border:1px solid rgba(45,58,84,.7);border-radius:9px;padding:7px 11px;min-width:104px;backdrop-filter:blur(6px)}
  .yd-read span{display:block;font-size:12px;letter-spacing:.14em;color:#93a0b8}
  .yd-read b{font-size:clamp(17px,1.9vw,22px);font-variant-numeric:tabular-nums;font-weight:600}
  .yd-read i{font-style:normal;font-size:12px;color:#93a0b8;margin-left:3px}
  .yd-band{position:absolute;right:22px;top:50%;transform:translateY(-50%);width:58px;height:220px;
    background:rgba(9,14,26,.55);border:1px solid rgba(45,58,84,.75);border-radius:28px;overflow:hidden}
  .yd-band .zone{position:absolute;left:7px;right:7px;background:rgba(255,184,94,.18);
    border-top:2px solid rgba(255,184,94,.95);border-bottom:2px solid rgba(255,184,94,.95);border-radius:2px}
  .yd-band.hit .zone{background:rgba(126,224,138,.20);border-top-color:#8ef0a0;border-bottom-color:#8ef0a0}
  .yd-band.hit .mark{background:#b9ffc6;box-shadow:0 0 14px rgba(140,240,160,1)}
  .yd-band.hit .cap{color:#a8f0b4}
  .yd-band .mark{position:absolute;left:2px;right:2px;height:3px;background:#ffd08a;border-radius:2px;box-shadow:0 0 12px rgba(255,184,94,1),0 0 3px #fff}
  .yd-band .cap{position:absolute;left:-20px;right:-20px;bottom:-19px;text-align:center;font-size:11px;color:#e2c290;letter-spacing:.08em;white-space:nowrap}
  .yd-ctl{position:absolute;left:50%;bottom:max(18px,env(safe-area-inset-bottom));transform:translateX(-50%);
    width:min(560px,calc(100vw - 40px));pointer-events:auto;
    background:linear-gradient(180deg,rgba(13,20,36,.92),rgba(8,12,22,.94));border:1px solid rgba(45,58,84,.85);
    border-radius:14px;padding:12px 16px 10px;backdrop-filter:blur(10px)}
  .yd-ctl .row{display:flex;align-items:center;gap:12px;margin:6px 0}
  .yd-ctl label{font-size:12px;color:#9aa6bf;width:76px;flex:none;letter-spacing:.06em}
  .yd-ctl input[type=range]{flex:1;-webkit-appearance:none;height:26px;background:transparent}
  .yd-ctl input[type=range]::-webkit-slider-runnable-track{height:4px;background:#24304a;border-radius:2px}
  .yd-ctl input[type=range]::-webkit-slider-thumb{-webkit-appearance:none;width:20px;height:20px;margin-top:-8px;border-radius:50%;
    background:radial-gradient(circle at 35% 30%,#ffe1b0,#f0a445);border:1px solid #f7c07a;box-shadow:0 0 12px rgba(240,164,69,.55)}
  .yd-ctl .val{width:66px;text-align:right;font-size:12px;color:#ffd9a3;font-variant-numeric:tabular-nums}
  .yd-ctl .hintline{font-size:12px;color:#93a0b8;letter-spacing:.08em;text-align:center;margin-top:4px}
  .yd-banner{position:absolute;left:0;right:0;top:24%;display:flex;flex-direction:column;align-items:center;gap:8px;
    opacity:0;transition:opacity .45s ease;text-align:center;pointer-events:none}
  .yd-banner.show{opacity:1}
  .yd-banner .k{font-size:11px;letter-spacing:.32em;color:#8ea0bd}
  .yd-banner h4{margin:0;font-family:"Songti SC","STSong",serif;font-size:clamp(26px,4.4vw,44px);font-weight:600;
    letter-spacing:.06em;text-shadow:0 4px 26px rgba(0,0,0,.75)}
  .yd-banner p{margin:2px 0 0;font-size:clamp(12px,1.5vw,15px);color:#c3cee2;letter-spacing:.05em}
  .yd-plot{position:absolute;right:22px;top:calc(50% + 128px);width:132px;padding:6px 8px 7px;
    background:rgba(9,14,26,.62);border:1px solid rgba(45,58,84,.75);border-radius:10px;backdrop-filter:blur(6px)}
  .yd-plot .cap{font-size:9px;letter-spacing:.18em;color:#7f8ba6;margin-bottom:3px}
  .yd-plot canvas{display:block;width:116px;height:64px}
  .yd-card{position:absolute;inset:0;display:none;align-items:center;justify-content:center;pointer-events:auto;
    background:radial-gradient(60% 60% at 50% 45%,rgba(6,10,18,.55),rgba(4,7,12,.88))}
  .yd-card.show{display:flex}
  .yd-card .box{width:min(420px,calc(100vw - 48px));background:linear-gradient(180deg,#101a2e,#0a1120);
    border:1px solid #2a3a5a;border-radius:16px;padding:24px 24px 20px;text-align:center;box-shadow:0 24px 60px rgba(0,0,0,.6)}
  .yd-card .k{font-size:10px;letter-spacing:.3em;color:#7f8ba6}
  .yd-card h3{margin:8px 0 6px;font-family:"Songti SC",serif;font-size:26px;font-weight:600}
  .yd-card p{margin:0 0 14px;font-size:13px;line-height:1.8;color:#b7c2d8}
  .yd-card .nums{display:flex;gap:10px;justify-content:center;margin:14px 0 16px}
  .yd-card .nums div{flex:1;background:#0b1424;border:1px solid #1d2740;border-radius:9px;padding:9px 6px}
  .yd-card .nums b{display:block;font-size:17px;color:#ffb85e;font-variant-numeric:tabular-nums}
  .yd-card .nums span{font-size:10px;color:#7f8ba6}
  .yd-card .btns{display:flex;gap:8px;justify-content:center;margin-top:6px}
  .yd-card button{font:inherit;font-size:12px;padding:9px 16px;min-height:44px;border-radius:8px;cursor:pointer;
    border:1px solid #2a3a5a;background:#131e33;color:#dfe6f5}
  .yd-card button.primary{background:linear-gradient(180deg,#ffc878,#f0a445);border-color:#f0a445;color:#2a1a08;font-weight:600}
  @media (pointer:coarse){ .yd-card button{min-height:48px;padding:12px 18px} }
  @media (prefers-reduced-motion:reduce){ .yd-hud *{transition:none!important;animation:none!important} }
  @media (max-width:520px){
    .yd-reads{top:118px;gap:6px}
    /* 竖屏：老口径是收掉这根刻度（"地上已经有带子"）——那只对 01 关的路径光带成立。
     * 第 11 关（D-160）地上没有带子，这根刻度是"射程有没有对上靶距"的唯一可视化，
     * 竖屏恰恰是主发布形态，不能没有。改成右侧细带 + 半透明底，避开中部石台。 */
    .yd-read{min-width:88px;padding:6px 9px}
    .yd-band{display:block;right:8px;width:44px;height:152px;top:54%;
      background:rgba(10,16,26,.42);border-radius:10px}
    .yd-plot{right:12px;top:auto;bottom:calc(100% - 100vw*0.9);width:104px;display:none}
    .yd-ctl{padding:10px 12px 8px}
    .yd-ctl label{width:58px;font-size:10px}
  }`;

  /* ── 建 HUD ────────────────────────────────────────────────────────── */
  YD.createHUD = function (host, level, cb) {
    cb = cb || {};
    var st = document.createElement('style');
    st.textContent = CSS;
    document.head.appendChild(st);

    var el = document.createElement('div');
    el.className = 'yd-hud';
    el.innerHTML = `
    <div class="yd-top">
      <div class="id"></div>
      <div class="goal" id="ydGoal"></div>
    </div>
    <div class="yd-reads" id="ydReads"></div>
    <div class="yd-band">
      <div class="zone" id="ydZone"></div>
      <div class="mark" id="ydMark"></div>
      <div class="cap" id="ydCap">目标</div>
    </div>
    <div class="yd-banner" id="ydBanner"><div class="k"></div><h4></h4><p></p></div>
    <div class="yd-plot" id="ydPlot"><div class="cap"></div><canvas id="ydPlotCv" width="232" height="128"></canvas></div>
    <div class="yd-ctl" id="ydCtl"></div>
    <div class="yd-card" id="ydCard"></div>`;
    host.appendChild(el);

    var goal = el.querySelector('#ydGoal');
    var reads = el.querySelector('#ydReads');
    var bandEl = el.querySelector('.yd-band');
    var zone = el.querySelector('#ydZone');
    var mark = el.querySelector('#ydMark');
    var cap = el.querySelector('#ydCap');
    var ctl = el.querySelector('#ydCtl');
    var card = el.querySelector('#ydCard');
    var plotEl = el.querySelector('#ydPlot');
    /* 「轨迹」框默认收着：只有真画了曲线才放出来。
       108 的 19 关里只有 hop 族调 hud.plot()，其余各族画不出曲线 ——
       空框挂个「轨迹」标题摆在画面右下，比没有更糟（它宣称有预览，其实没有）。
       框上的小标题按 spec 给（体素底座叫「走灯路」）。 */
    if (plotEl) {
      plotEl.style.display = 'none';
      var plotCap = plotEl.querySelector('.cap');
      if (plotCap) plotCap.textContent = level.plotCap || '轨迹';
    }

    /* 关卡标识行。108 的 main.js 会自己覆写这一行（src/main.js:398），
       这里先按 spec 填一份，spec 给 idLine 就用 idLine。 */
    var idEl = el.querySelector('.yd-top .id');
    if (level.idLine) idEl.textContent = level.idLine;
    else if (level.id) {
      var ps = String(level.id).split('-');
      idEl.textContent = ps[0] + (ps.length > 1 ? ' · ' + ps.slice(1).join('-') : '')
        + (level.family ? ' · ' + level.family : '');
    }

    goal.innerHTML = level.goalText || ('把 ' + level.title + ' 调进目标带');

    /* 控件 */
    var inputs = {};
    var rows = [];
    (level.controls || []).forEach(function (c) {
      var row = document.createElement('div');
      row.className = 'row';
      row.innerHTML = '<label>' + c.label + '</label>' +
        '<input type="range" min="' + c.min + '" max="' + c.max + '" step="' + c.step + '" value="' + c.value + '">' +
        '<div class="val"></div>';
      var inp = row.querySelector('input');
      var val = row.querySelector('.val');
      function fmt(v) {
        const u = c.unit || '';
        return (c.step < 1 ? Number(v).toFixed(2) : Math.round(v)) + (u ? ' ' + u : '');
      }
      val.textContent = fmt(c.value);
      inp.addEventListener('input', function () {
        val.textContent = fmt(inp.value);
        cb.onControl && cb.onControl(c.key, Number(inp.value));
      });
      inp.addEventListener('change', function () {
        cb.onCommit && cb.onCommit(c.key, Number(inp.value));
      });
      inputs[c.key] = { el: inp, val: val, fmt: fmt, cfg: c, row: row };
      ctl.appendChild(row);
      rows.push(row);
    });
    /* 有石头背包时，初速与撒沙由「手里哪块石头」决定：滑块只读，别让玩家以为那是旋钮 */
    if (level.kit) {
      Object.keys(inputs).forEach(function (k) {
        if (k === 'angle') return;
        inputs[k].el.disabled = true;
        inputs[k].row.style.opacity = '0.42';
      });
    }
    var hint = document.createElement('div');
    hint.className = 'hintline';
    /* hintLine 是 spec 的字段名，刻意不叫 hint ——
       108 的 levels.json 里已经有一个 hint 字段（讲道理的长句），
       直接用会把底栏文案换掉，外观就变了。 */
    hint.textContent = level.hintLine || (level.kit
      ? '1/2/3 换石头 · F 捡回台上的石头 · R 重来 · Esc 回灯图'
      : '拖动调一个量 · R 重来 · Esc 回灯图');
    ctl.appendChild(hint);

    /* 没有控件时，底部那条框只留提示行 —— 收窄，别占住半个屏幕。
       走 spec 开关：108 的 01-A-1 虽然也没有控件，但那一关整个 ctl 是藏起来的，
       不必动它，动了就有回归风险。 */
    if (!rows.length && level.narrowCtl) ctl.style.width = 'auto';

    /* 进关标题卡：1.3 秒，把"这是哪、要干嘛"一次说完（视觉基准第七项） */
    var banEl = el.querySelector('#ydBanner');
    var banTimer = 0;
    /* 一律走内联样式：外部 CSS 被别处覆盖时标题卡会静默不显（踩过） */
    if (banEl) banEl.style.cssText = 'position:absolute;left:0;right:0;top:22%;display:flex;flex-direction:column;' +
      'align-items:center;gap:8px;text-align:center;pointer-events:none;z-index:9;color:#eaf1ff;opacity:0;' +
      'transition:opacity .4s ease;text-shadow:0 4px 24px rgba(0,0,0,.8)';
    function banner(kicker, title, sub, ms, opts) {
      if (!banEl) return;
      if (opts && opts.top) banEl.style.top = opts.top;
      banEl.querySelector('.k').textContent = kicker || '';
      var h = banEl.querySelector('h4');
      h.textContent = title || '';
      h.style.cssText = 'margin:0;font-family:"Songti SC","STSong",serif;font-size:clamp(26px,4.2vw,42px);' +
        'font-weight:600;letter-spacing:.06em;color:#f2f6ff';
      var p2 = banEl.querySelector('p');
      p2.textContent = sub || '';
      p2.style.cssText = 'margin:2px 0 0;font-size:clamp(12px,1.4vw,15px);color:#c3cee2;letter-spacing:.05em';
      banEl.querySelector('.k').style.cssText = 'font-size:11px;letter-spacing:.32em;color:#93a5c2';
      banEl.style.opacity = '1';
      clearTimeout(banTimer);
      banTimer = setTimeout(function () { banEl.style.opacity = '0'; }, ms || 1300);
    }

    /* 迷你轨迹图：让「这一手会怎么飞」先于结果发生（视觉基准：面板里要有曲线） */
    var plotCv = el.querySelector('#ydPlotCv');
    function plot(draw) {
      if (!plotCv) return;
      var g = plotCv.getContext('2d');
      g.clearRect(0, 0, plotCv.width, plotCv.height);
      g.save();
      try { draw(g, plotCv.width, plotCv.height); } catch (e) { }
      g.restore();
      /* 画过了才把框放出来（窄屏媒体查询里本来就 display:none，这里清掉内联值即可） */
      if (plotEl && plotEl.style.display === 'none') plotEl.style.display = '';
    }

    function setReadout(list) {
      reads.innerHTML = list.map(function (r) {
        return '<div class="yd-read"><span>' + r.k + '</span><b>' + r.v + '</b><i>' + (r.u || '') + '</i></div>';
      }).join('');
    }
    if (level.readouts && level.readouts.length) setReadout(level.readouts);

    function setBand(b) {
      /* b: {value, lo, hi, min, max, invert, cap, hit}；传 null = 这个岛没有目标带，整条收起 */
      if (!b) { bandEl.style.display = 'none'; return; }
      bandEl.style.display = '';
      var span = b.max - b.min;
      var pct = function (v) {
        var p = (v - b.min) / span;
        return Math.max(0, Math.min(1, b.invert ? 1 - p : p));
      };
      var lo = pct(b.lo), hi = pct(b.hi);
      var a = Math.min(lo, hi), z = Math.max(lo, hi);
      zone.style.top = (a * 100) + '%';
      zone.style.height = ((z - a) * 100) + '%';
      mark.style.top = (pct(b.value) * 100) + '%';
      if (b.cap) cap.textContent = b.cap;
      /* D-160：hit = 指针落进窗口。整条带子转绿 —— 这是"这一发能中"的唯一正反馈，
       * 玩家不用读数字，看见绿了就知道该按 F 了。 */
      if (b.hit === undefined) bandEl.classList.remove('hit');
      else bandEl.classList.toggle('hit', !!b.hit);
    }

    function setControl(key, v) {
      var it = inputs[key];
      if (!it) return;
      it.el.value = v;
      it.val.textContent = it.fmt(v);
    }

    var ctlWasDisplay = null, goalWasDisplay = null;
    function showCard(o) {
      card.innerHTML = '<div class="box">' +
        '<div class="k">' + (o.kicker || '') + '</div>' +
        '<h3>' + o.title + '</h3>' +
        '<p>' + (o.body || '') + '</p>' +
        (o.nums ? '<div class="nums">' + o.nums.map(function (n) {
          return '<div><b>' + n.v + '</b><span>' + n.k + '</span></div>';
        }).join('') + '</div>' : '') +
        '<div class="btns">' + (o.actions || []).map(function (act, i) {
          return '<button data-i="' + i + '" class="' + (act.primary ? 'primary' : '') + '">' + act.label + '</button>';
        }).join('') + '</div></div>';
      card.classList.add('show');
      /* 结算卡出现时收掉进关标题卡：两者都是居中大块，同场会叠在一起
         （开局 2.2 秒内就失败时，实测标题卡压住结算卡 264×37 px）。
         标题卡只负责"这是哪、要干嘛"，结算卡一出现它就没用了。
         淡出要**立刻**完成：带着 0.45 s 的过渡淡出时，这段时间里标题卡正好压在
         结算卡上（01-C-3 实测 360×50 px）。所以先关掉过渡再置 0，之后把过渡还回去，
         下一张标题卡照常淡入。 */
      if (banEl) {
        clearTimeout(banTimer);
        banEl.style.transition = 'none';
        banEl.style.opacity = '0';
        setTimeout(function () { if (banEl) banEl.style.transition = ''; }, 60);
      }
      /* 结算卡出现时收掉控件面板：结算时滑块与按钮已经没有意义，
         而且矮横屏（844×390）上结算卡会直接压在控件行上（实测 470×26 px）。 */
      if (ctl) { ctlWasDisplay = ctl.style.display; ctl.style.display = 'none'; }
      /* 结算卡出现时收掉顶栏目标句：矮横屏（844×390）上结算卡会压住目标句
         （实测 01-C-3「顶着浪过河，全程倾角」被盖掉 114×21 px，句子断在半截）。
         目标句是开局读题用的，结算卡已经把"结果 + 下一步"讲清楚了。 */
      if (goal) { goalWasDisplay = goal.style.display; goal.style.display = 'none'; }
      card.querySelectorAll('button').forEach(function (b) {
        b.onclick = function () {
          var act = o.actions[Number(b.dataset.i)];
          if (act && act.fn) act.fn();
        };
      });
    }
    function hideCard() {
      card.classList.remove('show'); card.innerHTML = '';
      /* 还原控件面板原来的显隐（salt 那关本来就把它收掉了，不能顺手放回来） */
      if (ctl && ctlWasDisplay !== null) { ctl.style.display = ctlWasDisplay; ctlWasDisplay = null; }
      /* 目标句同理还原 */
      if (goal && goalWasDisplay !== null) { goal.style.display = goalWasDisplay; goalWasDisplay = null; }
    }

    /* 整块隐藏（出片用）：?hud=off */
    function setVisible(on) {
      el.style.display = on === false ? 'none' : '';
    }

    return {
      el: el, setReadout: setReadout, setBand: setBand, setControl: setControl,
      showCard: showCard, hideCard: hideCard, plot: plot, banner: banner,
      inputs: inputs, setVisible: setVisible
    };
  };

  /* ── 出片用的 canvas 版：与 DOM 版读同一份 spec/state ────────────────
   *
   * 为什么要有第二个渲染器：HUD 是 DOM，WebGL canvas 抓不到；
   * 体素底座的出片链路（src/game.js 的 film canvas）必须把 HUD 画进画面，
   * 否则成片里没有读数。以前那套是手写的第二份实现（药丸 + 计时 + 结算大字），
   * 改界面要改两处 —— 现在两处读同一份数据。
   *
   * state = { goal, readouts:[{k,v,u}], time:'0:46', card:{title,sub,subColor}|null }
   * opts  = { w, h, scale }   scale = 画布宽 / 1920
   */
  YD.renderFilmHUD = function (ctx, spec, state, opts) {
    var W = opts.w, H = opts.h, s = opts.scale || (W / 1920);
    var FONT = '-apple-system,"PingFang SC",system-ui,sans-serif';
    /* 基线由本函数自己定：**不能靠调用方先设**。
       原来出片路径在调用前设了 textBaseline='middle'，于是出片是对的；
       但任何拿一块新画布来调这个函数的人都会拿到 alphabetic 基线 —— 整条 HUD 往下偏。
       现在两条路径统一。 */
    ctx.textBaseline = 'middle';

    /* 把 <b>高亮</b> 拆成普通段与高亮段，canvas 上分两色画 */
    function runs(html) {
      var out = [], re = /<b>(.*?)<\/b>/g, last = 0, m;
      while ((m = re.exec(html))) {
        if (m.index > last) out.push({ t: html.slice(last, m.index), hi: false });
        out.push({ t: m[1], hi: true });
        last = m.index + m[0].length;
      }
      if (last < html.length) out.push({ t: html.slice(last), hi: false });
      return out.length ? out : [{ t: '', hi: false }];
    }
    function drawRuns(x, y, html, font, color, hiColor, align) {
      ctx.font = font;
      ctx.textAlign = align || 'left';
      var rs = runs(html);
      var total = 0;
      rs.forEach(function (r) { total += ctx.measureText(r.t).width; });
      var cx = x;
      if (align === 'center') cx = x - total / 2;
      else if (align === 'right') cx = x - total;
      rs.forEach(function (r) {
        ctx.fillStyle = r.hi ? hiColor : color;
        ctx.fillText(r.t, cx, y);
        cx += ctx.measureText(r.t).width;
      });
      ctx.textAlign = 'left';
    }

    /* ① 目标句（顶部左） */
    if (state.goal) {
      ctx.shadowColor = 'rgba(0,0,0,.6)';
      ctx.shadowBlur = 10 * s;
      drawRuns(40 * s, 52 * s, state.goal,
        '600 ' + Math.round(26 * s) + 'px "Songti SC",' + FONT,
        '#dfe6f5', '#ffb85e', 'left');
      ctx.shadowBlur = 0;
    }

    /* ② 读数列（左侧） */
    (state.readouts || []).forEach(function (r, i) {
      var y = (96 + i * 62) * s;
      var w = 150 * s, h = 48 * s;
      ctx.fillStyle = 'rgba(9,14,26,.60)';
      ctx.strokeStyle = 'rgba(45,58,84,.70)';
      ctx.lineWidth = Math.max(1, 1 * s);
      roundRect(ctx, 20 * s, y, w, h, 9 * s);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#7f8ba6';
      ctx.font = '500 ' + Math.round(13 * s) + 'px ' + FONT;
      ctx.fillText(r.k, 32 * s, y + 18 * s);
      ctx.fillStyle = '#dfe6f5';
      ctx.font = '600 ' + Math.round(27 * s) + 'px ' + FONT;
      ctx.fillText(String(r.v), 32 * s, y + 40 * s);
      if (r.u) {
        /* 量宽度必须在换成小字号之前量，否则量的是 12px 的字宽，单位会压在值上 */
        var vw = ctx.measureText(String(r.v)).width;
        ctx.fillStyle = '#7f8ba6';
        ctx.font = '400 ' + Math.round(12 * s) + 'px ' + FONT;
        ctx.fillText(r.u, 32 * s + vw + 6 * s, y + 40 * s);
      }
    });

    /* ③ 计时（右上） */
    if (state.time) {
      ctx.font = '600 ' + Math.round(26 * s) + 'px ' + FONT;
      var tw = ctx.measureText(state.time).width;
      var bx = W - 28 * s - tw - 26 * s, by = 22 * s, bw = tw + 26 * s, bh = 44 * s;
      ctx.fillStyle = 'rgba(9,14,26,.55)';
      ctx.strokeStyle = 'rgba(45,58,84,.70)';
      roundRect(ctx, bx, by, bw, bh, bh / 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#eaf1ff';
      ctx.textAlign = 'center';
      ctx.fillText(state.time, bx + bw / 2, by + 30 * s);
      ctx.textAlign = 'left';
    }

    /* ④ 结算卡（居中大字） */
    if (state.card) {
      ctx.fillStyle = 'rgba(6,9,20,0.55)';
      ctx.fillRect(0, 0, W, H);
      ctx.textAlign = 'center';
      ctx.shadowColor = 'rgba(0,0,0,.5)';
      ctx.shadowBlur = 18 * s;
      ctx.fillStyle = '#ffffff';
      ctx.font = '700 ' + Math.round(64 * s) + 'px ' + FONT;
      ctx.fillText(state.card.title, W / 2, H / 2 - (state.card.sub ? 26 * s : 0));
      if (state.card.sub) {
        ctx.font = '600 ' + Math.round(28 * s) + 'px ' + FONT;
        ctx.fillStyle = state.card.subColor || 'rgba(255,255,255,.82)';
        ctx.fillText(state.card.sub, W / 2, H / 2 + 34 * s);
      }
      ctx.shadowBlur = 0;
      ctx.textAlign = 'left';
    }
  };

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
})();
