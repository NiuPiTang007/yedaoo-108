/* 夜岛·一百零八盏灯 — 音频层（window.__SFX）
 *
 * 定位：全部程序化合成，不引入任何外部音频文件（单文件网页 ≤1.2 MB、无版权、108 关可按关换配器）。
 *
 * 三条轨：
 *   1. BGM   ：夜海 pad（失谐三角/锯齿过低通，7.5 s 呼吸）+ 稀疏铃音（D 小调五声，每 4–8 s 一次）。
 *              无鼓点、无旋律 hook；60 s 窗口内铃音全在 56 s 前收尾 → 导出文件可无缝循环。
 *   2. 环境  ：浪（双路去相关噪声 + 慢 LFO）/ 风（带通噪声 + 随机阵风）/ 芦苇（高频噪声，按 shore 加权）。
 *              三条独立增益，各自相位错开。
 *   3. 音效  ：start / lantern / hit / win / lose 五个事件，全部短、圆、不削波。
 *
 * 引擎契约（src/game.js 第 6 节）：
 *   引擎只调 window.__SFX('start'|'lantern'|'hit'|'win'|'lose')，并且自己先判 muted —— 本层不重复判。
 *   引擎另有一套极简 blip() 兜底，本层用更厚的音色、更靠下的频段把它盖住，而不是叠成噪声。
 *
 * 离线性：window.__renderAudioWav(seconds, opts) → 16-bit PCM WAV（base64 / dataURL），
 *         供 __step 逐帧抓图后用 ffmpeg 把声音合进 60 s 演示片。
 *
 * 声画同步：window.__step 被外部驱动时（headless 录帧），本层记 filmClock，并把 __SFX 事件按
 *         filmClock 写进 cues；__renderAudioWav(60, {cues: __audioCues()}) 即可与画面严格对齐。
 *
 * 口径：主音量 −18 dB；任何单次音效峰值 ≤ −3 dBFS；操作到出声 ≤100 ms（实际调度提前量 6 ms）。
 */
(function () {
  'use strict';

  var AC = window.AudioContext || window.webkitAudioContext;
  var OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;

  var VERSION = 'audio-v1';
  var MASTER_DB = -18;        // 主音量（口径），约 0.126 线性
  var RENDER_PEAK_DB = -3.5;  // 离线导出归一化峰值，比 −3 dBFS 再留 0.5 dB
  var SEED = 108;
  var PRE = 0.006;            // 一次性音效调度提前量：6 ms，远低于 100 ms 上限

  var state = {
    live: null,
    filmMode: false,
    filmClock: 0,
    cues: [],
    errors: [],
    shore: 0.25,
    pendingStart: false,
    engineMuted: null,
    lastRender: null
  };

  /* ======================================================================
     0. 基础工具
     ====================================================================== */

  function db(v) { return Math.pow(10, v / 20); }
  function dbfs(x) { return x > 0 ? 20 * Math.log10(x) : -Infinity; }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function r2(v) { return Math.round(v * 100) / 100; }

  /* mulberry32：定种子 → 每次导出的铃音/阵风位置完全一致（可复现） */
  function rng(seed) {
    var s = (seed >>> 0) || 1;
    return function () {
      s = (s + 0x6D2B79F5) >>> 0;
      var t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function gn(ctx, v) { var g = ctx.createGain(); g.gain.value = v; return g; }

  function bq(ctx, type, f, q) {
    var b = ctx.createBiquadFilter();
    b.type = type;
    b.frequency.value = f;
    if (q != null) b.Q.value = q;
    return b;
  }

  function pan(ctx, v) {
    if (!ctx.createStereoPanner) return null;
    var p = ctx.createStereoPanner();
    p.pan.value = clamp(v, -1, 1);
    return p;
  }

  /* 白噪缓冲：带循环折返，循环点不出咔哒（低通之后本来也听不见） */
  function noiseBuffer(ctx, sec, seed) {
    var n = Math.max(2048, Math.floor(ctx.sampleRate * sec));
    var f = Math.min(n >> 2, Math.floor(ctx.sampleRate * 0.04));
    var buf = ctx.createBuffer(1, n, ctx.sampleRate);
    var d = buf.getChannelData(0);
    var r = rng(seed);
    var tmp = new Float32Array(n + f);
    for (var i = 0; i < tmp.length; i++) tmp[i] = r() * 2 - 1;
    for (var j = 0; j < n; j++) d[j] = tmp[j];
    for (var k = 0; k < f; k++) {
      var w = k / f;
      d[k] = tmp[k] * w + tmp[n + k] * (1 - w);
    }
    return buf;
  }

  /* 混响 IR：指数衰减噪声 + 一阶低通压暗；双声道去相关，尾音不刺 */
  function impulseBuffer(ctx, sec, seed, decay) {
    var n = Math.max(1024, Math.floor(ctx.sampleRate * sec));
    var buf = ctx.createBuffer(2, n, ctx.sampleRate);
    var r = rng(seed);
    for (var c = 0; c < 2; c++) {
      var d = buf.getChannelData(c);
      var lp = 0;
      for (var i = 0; i < n; i++) {
        var t = i / n;
        var env = Math.pow(1 - t, 2.2) * Math.exp(-t * decay);
        var x = r() * 2 - 1;
        lp = lp * 0.58 + x * 0.42;
        d[i] = (i < 64 ? 0 : lp) * env;
      }
    }
    return buf;
  }

  function toBase64(u8) {
    var chunk = 0x8000, out = '';
    for (var i = 0; i < u8.length; i += chunk) {
      out += String.fromCharCode.apply(null, u8.subarray(i, i + chunk));
    }
    try { return btoa(out); } catch (e) { return null; }
  }

  /* ======================================================================
     1. 合成器骨架：总线 / 限幅 / 混响 / 噪声源
     ====================================================================== */

  function createSynth(ctx, cfg) {
    cfg = cfg || {};
    var s = {
      ctx: ctx,
      cfg: cfg,
      seed: cfg.seed || SEED,
      keep: [],
      started: false,
      startedAt: 0,
      lastLantern: -9
    };

    /* 主音量 → 兜底限幅 → 输出。限幅阈值 −3 dBFS、20:1，正常混音下从不触发。 */
    var master = gn(ctx, db(cfg.masterDb == null ? MASTER_DB : cfg.masterDb));
    var lim = ctx.createDynamicsCompressor();
    lim.threshold.value = -3;
    lim.knee.value = 0;
    lim.ratio.value = 20;
    lim.attack.value = 0.002;
    lim.release.value = 0.12;
    master.connect(lim);
    lim.connect(ctx.destination);
    s.master = master;
    s.limiter = lim;

    /* 混响送出：程序化 IR 2.6 s；老浏览器没有 Convolver 就退化干声 */
    s.send = gn(ctx, 0.34);
    if (cfg.reverb !== false && ctx.createConvolver) {
      var conv = ctx.createConvolver();
      conv.buffer = impulseBuffer(ctx, 2.6, s.seed ^ 0x9E37, 2.3);
      s.send.connect(conv);
      conv.connect(master);
      s.verb = conv;
    }

    /* 三条独立总线 */
    s.bgmOut = gn(ctx, 0.82);
    s.ambOut = gn(ctx, 1.80);
    s.sfxOut = gn(ctx, 1.80);
    s.bgmOut.connect(master);
    s.ambOut.connect(master);
    s.sfxOut.connect(master);

    /* BGM 侧链：音效出现时最多压 3 dB、0.2 s 回弹，不让 BGM 抢灯亮，也不压到听不见 */
    s.duck = gn(ctx, 1);
    s.duck.connect(s.bgmOut);

    /* 分轨试听（只用于测量与混音，不参与游戏） */
    if (cfg.solo === 'bgm') { s.ambOut.gain.value = 0; s.sfxOut.gain.value = 0; }
    if (cfg.solo === 'amb') { s.bgmOut.gain.value = 0; s.sfxOut.gain.value = 0; }
    if (cfg.solo === 'sfx') { s.bgmOut.gain.value = 0; s.ambOut.gain.value = 0; }

    s.noise = noiseBuffer(ctx, 4, s.seed ^ 0x51F3);
    return s;
  }

  function startBeds(s, at) {
    if (s.started) return s.startedAt;
    var t0 = at == null ? s.ctx.currentTime + 0.02 : at;
    s.started = true;
    s.startedAt = t0;
    buildPad(s, t0);
    buildAmbience(s, t0);
    return t0;
  }

  /* ---------------- BGM 1/2：夜海 pad ---------------- */

  function buildPad(s, t0) {
    var ctx = s.ctx;

    var lp = bq(ctx, 'lowpass', 560, 0.55);
    var pg = gn(ctx, 0.0001);
    lp.connect(pg);
    pg.connect(s.duck);

    /* 2.6 s 淡入，不炸耳；loop 模式直接满幅（接上一轮尾巴，不能淡） */
    var padFade = s.cfg.fadeIn == null ? 2.6 : Math.max(0, s.cfg.fadeIn);
    if (s.cfg.loop || padFade === 0) {
      pg.gain.setValueAtTime(0.86, t0);
    } else {
      pg.gain.setValueAtTime(0.0001, t0);
      pg.gain.linearRampToValueAtTime(0.86, t0 + padFade);
    }

    /* 呼吸 LFO：7.5 s 一个周期 → 60 s 里正好 8 个整周期，导出可循环 */
    var lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 1 / 7.5;
    var lg = gn(ctx, 0.10);
    lfo.connect(lg);
    lg.connect(pg.gain);
    lfo.start(t0);
    s.keep.push(lfo);

    /* 两条极慢失谐漂移：金属感只在耳朵边缘，不形成颤音 */
    var d1 = ctx.createOscillator(); d1.frequency.value = 1 / 23;
    var dg1 = gn(ctx, 3.2); d1.connect(dg1); d1.start(t0);
    var d2 = ctx.createOscillator(); d2.frequency.value = 1 / 31;
    var dg2 = gn(ctx, 2.4); d2.connect(dg2); d2.start(t0);
    s.keep.push(d1, d2);

    /* D2 / A2 / D3 / F3 / D1：D 小调，只有根、五度、小三度，没有旋律倾向 */
    var VOICES = [
      [73.42, 0.42, 'triangle', dg1],
      [110.00, 0.24, 'triangle', dg2],
      [146.83, 0.13, 'sawtooth', null],
      [174.61, 0.09, 'sine', null],
      [36.71, 0.07, 'sine', null]
    ];
    for (var i = 0; i < VOICES.length; i++) {
      var v = VOICES[i];
      var o = ctx.createOscillator();
      o.type = v[2];
      /* loop 模式把基频对齐到 60 s 内整数个周期，循环接缝相位不跳（音高变化 <0.01%） */
      o.frequency.value = s.cfg.loop ? Math.max(1, Math.round(v[0] * 60) / 60) : v[0];
      if (v[3]) v[3].connect(o.detune);
      var g = gn(ctx, v[1]);
      o.connect(g);
      g.connect(lp);
      o.start(t0);
      s.keep.push(o);
    }

    s.pad = { lp: lp, gain: pg };
    s.padLevel = s.cfg.padGain == null ? 0.86 : s.cfg.padGain;
  }

  /* ---------------- BGM 2/2：稀疏铃音 ---------------- */

  var PENTA = [587.33, 698.46, 783.99, 880.00, 1046.50, 1174.66]; /* D5 F5 G5 A5 C6 D6 */

  function pickBell(r) {
    var u = r();
    if (u < 0.30) return PENTA[0];
    if (u < 0.52) return PENTA[3];
    if (u < 0.70) return PENTA[1];
    if (u < 0.84) return PENTA[4];
    if (u < 0.93) return PENTA[2];
    return PENTA[5];
  }

  function scheduleBell(s, t, f, amp, pv) {
    var ctx = s.ctx;
    var mix = gn(ctx, 1);
    var p = pan(ctx, pv == null ? 0 : pv);
    if (p) { mix.connect(p); p.connect(s.bgmOut); } else mix.connect(s.bgmOut);
    var sg = gn(ctx, 0.45);
    mix.connect(sg);
    sg.connect(s.send);

    var PART = [[1, 1.00, 2.6], [2.00, 0.30, 1.5], [2.76, 0.20, 1.05], [5.40, 0.075, 0.55]];
    for (var i = 0; i < PART.length; i++) {
      var o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = f * PART[i][0];
      var g = gn(ctx, 0.0001);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0004, amp * PART[i][1]), t + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, t + PART[i][2]);
      o.connect(g);
      g.connect(mix);
      o.start(t);
      o.stop(t + PART[i][2] + 0.03);
    }

    /* 击点：3.2 kHz 极短噪声，给铃声一个"敲上去"的边，不然只有嗡嗡 */
    var n = ctx.createBufferSource();
    n.buffer = s.noise;
    n.loop = true;
    var bp = bq(ctx, 'bandpass', 3200, 0.9);
    var ng = gn(ctx, 0.0001);
    ng.gain.setValueAtTime(0.0001, t);
    ng.gain.exponentialRampToValueAtTime(0.0004 + 0.03 * amp, t + 0.003);
    ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.055);
    n.connect(bp);
    bp.connect(ng);
    ng.connect(mix);
    n.start(t, (t * 0.37) % 3.5);
    n.stop(t + 0.08);
  }

  /* ---------------- 环境三路 ---------------- */

  function buildAmbience(s, t0) {
    var ctx = s.ctx;
    var amb = s.ambOut;
    var FADE = s.cfg.loop ? 0 : (s.cfg.fadeIn == null ? 3.2 : Math.max(0.05, s.cfg.fadeIn * 1.2));

    /* --- 浪：两路去相关噪声，幅度 LFO 相位差 1/4 周期（1.875 s）→ 立体声宽面 --- */
    var waveBus = gn(ctx, 0.0001);
    waveBus.connect(amb);
    if (FADE) {
      waveBus.gain.setValueAtTime(0.0001, t0);
      waveBus.gain.linearRampToValueAtTime(0.72, t0 + FADE);
    } else {
      waveBus.gain.setValueAtTime(0.72, t0);
    }

    for (var i = 0; i < 2; i++) {
      var n = ctx.createBufferSource();
      n.buffer = s.noise;
      n.loop = true;
      var lp = bq(ctx, 'lowpass', 760, 0.7);
      var g = gn(ctx, 0.30);
      var p = pan(ctx, i === 0 ? -0.62 : 0.62);
      n.connect(lp);
      lp.connect(g);
      if (p) { g.connect(p); p.connect(waveBus); } else g.connect(waveBus);

      var fl = ctx.createOscillator();
      fl.type = 'sine';
      fl.frequency.value = 1 / 7.5;
      var fg = gn(ctx, 330);
      fl.connect(fg);
      fg.connect(lp.frequency);

      var al = ctx.createOscillator();
      al.type = 'sine';
      al.frequency.value = 1 / 7.5;
      var ag = gn(ctx, 0.22);
      al.connect(ag);
      ag.connect(g.gain);

      var off = i * 1.875;
      n.start(t0, 0.37 + i * 1.11);
      fl.start(t0 + off);
      al.start(t0 + off);
      s.keep.push(n, fl, al);
    }

    /* --- 风：带通噪声 + 慢中心频率摆动；阵风由调度器额外抬 --- */
    var wn = ctx.createBufferSource();
    wn.buffer = s.noise;
    wn.loop = true;
    var bp = bq(ctx, 'bandpass', 620, 1.1);
    var wg = gn(ctx, 0.0001);
    var WBASE = 0.10;
    if (FADE) {
      wg.gain.setValueAtTime(0.0001, t0);
      wg.gain.linearRampToValueAtTime(WBASE, t0 + FADE);
    } else {
      wg.gain.setValueAtTime(WBASE, t0);
    }
    var wp = pan(ctx, -0.18);
    wn.connect(bp);
    bp.connect(wg);
    if (wp) { wg.connect(wp); wp.connect(amb); } else wg.connect(amb);

    var wfl = ctx.createOscillator();
    wfl.type = 'sine';
    wfl.frequency.value = 1 / 15;
    var wfg = gn(ctx, 210);
    wfl.connect(wfg);
    wfg.connect(bp.frequency);
    wn.start(t0, 2.2);
    wfl.start(t0);
    s.keep.push(wn, wfl);
    s.wind = { param: wg.gain, node: wg, base: WBASE };

    /* --- 芦苇：3.8 kHz 以上噪声，极低音量；只在镜头靠岸（shore 大）时才明显 --- */
    var rn = ctx.createBufferSource();
    rn.buffer = s.noise;
    rn.loop = true;
    var hp = bq(ctx, 'highpass', 3800, 0.7);
    var rg = gn(ctx, 0.0001);
    var rp = pan(ctx, 0.42);
    rn.connect(hp);
    hp.connect(rg);
    if (rp) { rg.connect(rp); rp.connect(amb); } else rg.connect(amb);
    rn.start(t0, 3.1);
    s.keep.push(rn);
    s.reed = { param: rg.gain, node: rg };
  }

  function scheduleGust(s, t, dur, depth) {
    if (!s.wind) return;
    var g = s.wind.param, base = s.wind.base;
    var rise = Math.min(2.4, dur * 0.45);
    var fall = Math.max(0.6, dur - rise);
    g.setValueAtTime(base, t);
    g.linearRampToValueAtTime(base + depth, t + rise);
    g.linearRampToValueAtTime(base, t + rise + fall);
  }

  function scheduleReed(s, t, dur, depth) {
    if (!s.reed) return;
    var lvl = depth * clamp(state.shore, 0, 1);
    if (lvl < 0.002) return;
    var g = s.reed.param;
    g.setValueAtTime(0.0001, t);
    g.linearRampToValueAtTime(lvl, t + dur * 0.4);
    g.linearRampToValueAtTime(0.0001, t + dur);
  }

  /* ======================================================================
     2. 事件音效（五个，全部短、圆、峰值低）
     ====================================================================== */

  function duck(s, t, depthDb) {
    var g = s.duck.gain;
    g.cancelScheduledValues(t);
    g.setValueAtTime(1, t);
    g.linearRampToValueAtTime(db(-depthDb), t + 0.04);
    g.setTargetAtTime(1, t + 0.10, 0.16);
  }

  function noiseTick(s, t, f, q, amp, dur, pv) {
    var ctx = s.ctx;
    var n = ctx.createBufferSource();
    n.buffer = s.noise;
    n.loop = true;
    var b = bq(ctx, 'bandpass', f, q);
    var g = gn(ctx, 0.0001);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0005, amp), t + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    n.connect(b);
    b.connect(g);
    var p = pan(ctx, pv || 0);
    if (p) { g.connect(p); p.connect(s.sfxOut); } else g.connect(s.sfxOut);
    n.start(t, (t * 0.41) % 3.5);
    n.stop(t + dur + 0.02);
  }

  /* 钟类音色：基频 + 2.0 / 2.76 / 5.4 泛音，高泛音衰减更快 */
  function bellTone(s, t, f, amp, dur, pv) {
    var ctx = s.ctx;
    var mix = gn(ctx, 1);
    var p = pan(ctx, pv == null ? 0.22 : pv);
    if (p) { mix.connect(p); p.connect(s.sfxOut); } else mix.connect(s.sfxOut);
    var sg = gn(ctx, 0.30);
    mix.connect(sg);
    sg.connect(s.send);

    var PART = [[1, 1.00], [2.00, 0.26], [2.76, 0.16], [5.40, 0.05]];
    for (var i = 0; i < PART.length; i++) {
      var o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = f * PART[i][0];
      var g = gn(ctx, 0.0001);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0004, amp * PART[i][1]), t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur * (i === 0 ? 1 : 0.55));
      o.connect(g);
      g.connect(mix);
      o.start(t);
      o.stop(t + dur + 0.03);
    }
  }

  function toneSoft(s, t, f, amp, dur, type, pv) {
    var ctx = s.ctx;
    var mix = gn(ctx, 1);
    var p = pan(ctx, pv == null ? 0 : pv);
    if (p) { mix.connect(p); p.connect(s.sfxOut); } else mix.connect(s.sfxOut);
    var sg = gn(ctx, 0.34);
    mix.connect(sg);
    sg.connect(s.send);

    var o = ctx.createOscillator();
    o.type = type || 'sine';
    o.frequency.value = f;
    var lp = bq(ctx, 'lowpass', 2600, 0.6);
    var g = gn(ctx, 0.0001);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0005, amp), t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(lp);
    lp.connect(mix);
    o.start(t);
    o.stop(t + dur + 0.03);
  }

  function playStart(s, t) {
    /* 一声轻响：木块 + 一口气。避开引擎 blip 的 520→780 Hz，不打架 */
    var ctx = s.ctx;
    var o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(233, t);
    o.frequency.exponentialRampToValueAtTime(196, t + 0.09);
    var g = gn(ctx, 0.0001);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.36, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
    var lp = bq(ctx, 'lowpass', 1200, 0.7);
    o.connect(g);
    g.connect(lp);
    lp.connect(s.sfxOut);
    o.start(t);
    o.stop(t + 0.26);
    noiseTick(s, t, 1400, 0.9, 0.05, 0.05, 0);
  }

  function playLantern(s, t) {
    /* 点灯：清脆、短、带金属余韵；连点（<160 ms）自动削一档，防"叮叮叮"叠成刺 */
    var gap = t - s.lastLantern;
    var dense = gap < 0.16;
    var a = dense ? 0.55 : 1;
    s.lastLantern = t;
    bellTone(s, t, 1174.66, 0.70 * a, 0.55, 0.22);
    bellTone(s, t + 0.010, 1760.00, 0.28 * a, 0.40, 0.30);
    if (!dense) noiseTick(s, t, 3600, 1.0, 0.07, 0.045, 0.30);
    duck(s, t, 3);
  }

  function playHit(s, t) {
    /* 受伤：闷、低频、不刺耳。没有点击声，起音 6 ms */
    var ctx = s.ctx;
    var o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(112, t);
    o.frequency.exponentialRampToValueAtTime(52, t + 0.17);
    var g = gn(ctx, 0.0001);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.62, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.34);
    var lp = bq(ctx, 'lowpass', 320, 0.8);
    o.connect(g);
    g.connect(lp);
    lp.connect(s.sfxOut);
    o.start(t);
    o.stop(t + 0.38);

    var n = ctx.createBufferSource();
    n.buffer = s.noise;
    n.loop = true;
    var nl = bq(ctx, 'lowpass', 260, 0.9);
    var ng = gn(ctx, 0.0001);
    ng.gain.setValueAtTime(0.0001, t);
    ng.gain.exponentialRampToValueAtTime(0.22, t + 0.004);
    ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
    n.connect(nl);
    nl.connect(ng);
    ng.connect(s.sfxOut);
    n.start(t, 1.3);
    n.stop(t + 0.14);

    duck(s, t, 2.5);
  }

  function playCoal(s, t) {
    /* 煤落进杆（D-157）：一盆碎煤倒进铁桶 —— 先一声闷底（桶壁），再一层沙沙（煤粒）。
       频段全压在 200 Hz 以下，与点灯 1174 Hz 的铃、闸开的石撞各占一块，
       闭着眼也分得出"倒进去了""这盏亮了""这一束通了"是三件事。 */
    var ctx = s.ctx;
    var o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(172, t);
    o.frequency.exponentialRampToValueAtTime(58, t + 0.13);
    var g = gn(ctx, 0.0001);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.46, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.26);
    var lp = bq(ctx, 'lowpass', 420, 0.7);
    o.connect(g); g.connect(lp); lp.connect(s.sfxOut);
    o.start(t); o.stop(t + 0.3);
    noiseTick(s, t + 0.012, 900, 0.6, 0.05, 0.14, 0);   /* 煤粒摩擦的那一下沙 */
    duck(s, t, 2);
  }

  function playGate(s, t) {
    /* 闸开（D-157）：石闸被顶起来。两段 —— 起势的石面摩擦（上行噪声）＋ 落定的一声石撞。
       比点灯更重、更低：这是这一关唯一一次"整束九根里的三根同时进窗"的确认，
       耳朵上就该比点亮一盏更沉。 */
    noiseTick(s, t, 520, 0.5, 0.075, 0.22, -0.35);        /* 石面摩擦上行 */
    toneSoft(s, t + 0.15, 96, 0.44, 0.32, 'sine', 0);     /* 石撞闷响 */
    toneSoft(s, t + 0.15, 148, 0.18, 0.24, 'triangle', 0);
    duck(s, t, 4);
  }

  function playWin(s, t) {
    /* 通关：上行三音 A4 → C5 → D5，克制；不加颤音、不铺满 */
    var seq = [[440.00, 0.00, 0.42, 0.58], [523.25, 0.17, 0.44, 0.66], [587.33, 0.34, 0.62, 0.76]];
    for (var i = 0; i < seq.length; i++) {
      toneSoft(s, t + seq[i][1], seq[i][0], seq[i][3], seq[i][2], 'triangle', 0);
    }
    toneSoft(s, t + 0.34, 146.83, 0.30, 0.90, 'sine', 0);
    duck(s, t, 3);
  }

  function playLose(s, t) {
    /* 失败：下行两音 D5 → A4，收住，不悲鸣 */
    toneSoft(s, t, 587.33, 0.78, 0.52, 'sine', 0);
    toneSoft(s, t + 0.40, 440.00, 0.86, 0.90, 'sine', 0);
    duck(s, t, 2.5);
  }

  var PLAY = {
    start: playStart,
    lantern: playLantern,
    coal: playCoal,
    gate: playGate,
    hit: playHit,
    win: playWin,
    lose: playLose
  };

  /* ======================================================================
     3. 时间轴：铃音 / 阵风 / 芦苇都在这里生成（定种子，可复现）
     ====================================================================== */

  var BELL_GAPS = [5.7, 4.5, 6.6, 5.5, 6.2, 5.3, 6.6, 5.1, 4.7]; /* 4.1–7.1 s，符合"每 4–8 s" */

  function buildPlan(s, span) {
    var r = rng(s.seed ^ 0x2F19);
    var bells = [], gusts = [], reeds = [];
    var t = 3.4, gi = 0;

    /* 铃音：最后一个必须在 span−3.8 s 前，尾音收在窗口内 → 60 s 导出可无缝循环 */
    while (t < span - 3.8) {
      bells.push({
        t: clamp(t + (r() - 0.5) * 0.5, 1.2, span - 3.6),
        f: pickBell(r),
        a: 0.34 + r() * 0.16,
        p: (r() - 0.5) * 1.0
      });
      t += BELL_GAPS[gi++ % BELL_GAPS.length] * (0.93 + r() * 0.14);
    }

    t = 6.0;
    while (t < span - 4) {
      gusts.push({ t: t, d: 3.4 + r() * 3.6, a: 0.14 + r() * 0.20 });
      t += 7.5 + r() * 5.5;
    }

    t = 8.5;
    while (t < span - 5) {
      reeds.push({ t: t, d: 4.5 + r() * 3.5, a: 0.085 });
      t += 11 + r() * 5;
    }

    return { bells: bells, gusts: gusts, reeds: reeds };
  }

  /* 演示片的默认事件表：60 s 版按点灯节奏排，短于 60 s 时按比例压缩并丢掉超出段 */
  function defaultCues(sec) {
    var k = sec / 60;
    var base = [
      { name: 'start', t: 0.7 },
      { name: 'lantern', t: 7.6 },
      { name: 'lantern', t: 13.1 },
      { name: 'lantern', t: 19.4 },
      { name: 'lantern', t: 26.2 },
      { name: 'lantern', t: 32.5 },
      { name: 'lantern', t: 39.1 },
      { name: 'lantern', t: 45.3 },
      { name: 'win', t: 52.4 }
    ];
    var out = [];
    for (var i = 0; i < base.length; i++) {
      var t = base[i].t * k;
      if (t < sec - 1.2) out.push({ name: base[i].name, t: +t.toFixed(3) });
    }
    return out;
  }

  /* ======================================================================
     4. 实时层：首次手势后建 context、恢复、起三条轨
     ====================================================================== */

  function ensureLive() {
    if (!AC) return null;
    if (state.live) return state.live;
    var ctx;
    try {
      ctx = new AC({ latencyHint: 'interactive' });
    } catch (e) {
      try { ctx = new AC(); } catch (e2) {
        state.errors.push('AudioContext: ' + (e2 && e2.message));
        return null;
      }
    }
    var syn = createSynth(ctx, { seed: SEED, masterDb: MASTER_DB });
    state.live = { ctx: ctx, syn: syn, started: false, timer: null, planAt: 0 };
    return state.live;
  }

  function wake() {
    var L = ensureLive();
    if (!L) return;
    function go() {
      if (L.started) return;
      L.started = true;
      startBeds(L.syn);
      startScheduler(L);
      /* 首帧的 start 事件常发生在 resume 兑现之前：补一次，别让开局没声 */
      if (state.pendingStart) {
        state.pendingStart = false;
        playStart(L.syn, L.ctx.currentTime + 0.05);
      }
    }
    if (L.ctx.state === 'running') go();
    else if (L.ctx.resume) L.ctx.resume().then(go, function () { /* 设备被关掉也不报错 */ });
  }

  function startScheduler(L) {
    if (L.timer || !L.syn.startedAt) return;
    var syn = L.syn, ctx = L.ctx;
    var plan = buildPlan(syn, 300);
    var i = 0, j = 0, k = 0;

    L.timer = setInterval(function () {
      if (ctx.state !== 'running') return;
      var now = ctx.currentTime, horizon = now + 0.35;
      var base = syn.startedAt;
      while (i < plan.bells.length && base + plan.bells[i].t < horizon) {
        var b = plan.bells[i++];
        if (base + b.t > now - 0.08) scheduleBell(syn, Math.max(now + 0.01, base + b.t), b.f, b.a, b.p);
      }
      while (j < plan.gusts.length && base + plan.gusts[j].t < horizon) {
        var u = plan.gusts[j++];
        if (base + u.t > now - 0.08) scheduleGust(syn, Math.max(now + 0.01, base + u.t), u.d, u.a);
      }
      while (k < plan.reeds.length && base + plan.reeds[k].t < horizon) {
        var v = plan.reeds[k++];
        if (base + v.t > now - 0.08) scheduleReed(syn, Math.max(now + 0.01, base + v.t), v.d, v.a);
      }
    }, 150);
  }

  /* ======================================================================
     5. WAV 编码（16-bit PCM）
     ====================================================================== */

  function encodeWav(buf, opts, cues) {
    opts = opts || {};
    var ch = Math.min(2, buf.numberOfChannels);
    var full = buf.length;
    var rate = buf.sampleRate;

    /* loop：多渲出来的那截尾巴（混响/铃音余韵）折回开头，接缝处相位与能量都连续 */
    var fold = Math.min(opts.foldFrames || 0, Math.floor(full / 2));
    var n = full - fold;
    if (fold > 0) {
      for (var fc = 0; fc < ch; fc++) {
        var fd = buf.getChannelData(fc);
        for (var fi = 0; fi < fold; fi++) fd[fi] += fd[n + fi];
      }
    }

    var L = buf.getChannelData(0);
    var R = ch > 1 ? buf.getChannelData(1) : L;

    var peak = 0, sq = 0, i;
    for (i = 0; i < n; i++) {
      var a = L[i] < 0 ? -L[i] : L[i];
      var b = R[i] < 0 ? -R[i] : R[i];
      if (a > peak) peak = a;
      if (b > peak) peak = b;
      sq += L[i] * L[i] + R[i] * R[i];
    }
    var rms = Math.sqrt(sq / Math.max(1, n * (ch > 1 ? 2 : 1)));
    var target = opts.peakDb == null ? RENDER_PEAK_DB : opts.peakDb;
    var norm = opts.normalize === false ? 1 : Math.min(8, db(target) / Math.max(peak, 1e-9));

    var fi = opts.loop ? 0 : Math.floor(rate * 0.02);
    var fo = opts.loop ? 0 : Math.floor(rate * 0.09);

    var bytes = 44 + n * ch * 2;
    var ab = new ArrayBuffer(bytes);
    var v = new DataView(ab);
    function tag(off, str) { for (var q = 0; q < str.length; q++) v.setUint8(off + q, str.charCodeAt(q)); }
    tag(0, 'RIFF'); v.setUint32(4, bytes - 8, true); tag(8, 'WAVE');
    tag(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, ch, true);
    v.setUint32(24, rate, true); v.setUint32(28, rate * ch * 2, true);
    v.setUint16(32, ch * 2, true); v.setUint16(34, 16, true);
    tag(36, 'data'); v.setUint32(40, n * ch * 2, true);

    var at = 44, clipped = 0;
    for (i = 0; i < n; i++) {
      var fade = 1;
      if (fi && i < fi) fade = i / fi;
      if (fo && i > n - fo) fade = (n - i) / fo;
      var g = norm * fade;
      var l = L[i] * g, rr = R[i] * g;
      if (l > 0.999) { l = 0.999; clipped++; } else if (l < -0.999) { l = -0.999; clipped++; }
      if (rr > 0.999) { rr = 0.999; clipped++; } else if (rr < -0.999) { rr = -0.999; clipped++; }
      v.setInt16(at, Math.round(l * 32767), true);
      at += 2;
      if (ch > 1) { v.setInt16(at, Math.round(rr * 32767), true); at += 2; }
    }

    var b64 = toBase64(new Uint8Array(ab));
    var out = {
      ok: !!b64,
      version: VERSION,
      sampleRate: rate,
      channels: ch,
      seconds: Math.round((n / rate) * 1000) / 1000,
      samples: n,
      bytes: bytes,
      peakDbRaw: +dbfs(peak).toFixed(2),
      rmsDbRaw: +dbfs(rms).toFixed(2),
      gainDb: +dbfs(norm).toFixed(2),
      peakDbOut: +dbfs(Math.min(1, peak * norm)).toFixed(2),
      clippedSamples: clipped,
      cues: cues,
      base64: b64
    };
    return out;
  }

  function renderOffline(seconds, opts) {
    seconds = Math.max(1, Math.min(600, Number(seconds) || 60));
    opts = opts || {};
    var Octx = OAC;
    if (!Octx) return Promise.reject(new Error('OfflineAudioContext 不可用'));
    var rate = Number(opts.sampleRate) || 48000;

    var tail = opts.loop ? 2.7 : 0;
    var octx = new Octx(2, Math.ceil((seconds + tail) * rate), rate);
    var syn = createSynth(octx, {
      seed: SEED,
      masterDb: opts.masterDb == null ? MASTER_DB : opts.masterDb,
      solo: opts.solo || null,
      loop: !!opts.loop,
      fadeIn: opts.fadeIn,
      duration: seconds
    });

    if (opts.shore != null) state.shore = clamp(Number(opts.shore), 0, 1);

    startBeds(syn, 0);

    var plan = buildPlan(syn, seconds);
    var i;
    for (i = 0; i < plan.bells.length; i++) {
      scheduleBell(syn, plan.bells[i].t, plan.bells[i].f, plan.bells[i].a, plan.bells[i].p);
    }
    for (i = 0; i < plan.gusts.length; i++) {
      scheduleGust(syn, plan.gusts[i].t, plan.gusts[i].d, plan.gusts[i].a);
    }
    for (i = 0; i < plan.reeds.length; i++) {
      scheduleReed(syn, plan.reeds[i].t, plan.reeds[i].d, plan.reeds[i].a);
    }

    var cues = opts.cues || defaultCues(seconds);
    for (i = 0; i < cues.length; i++) {
      var fn = PLAY[cues[i].name];
      if (fn) fn(syn, Math.max(0.05, Number(cues[i].t) || 0));
    }

    return octx.startRendering().then(function (buf) {
      var out = encodeWav(buf, { foldFrames: Math.floor(tail * rate), loop: !!opts.loop, peakDb: opts.peakDb, normalize: opts.normalize }, cues);
      if (opts.dataUrl) out.dataUrl = 'data:audio/wav;base64,' + out.base64;
      state.lastRender = out;
      return out;
    });
  }

  /* ======================================================================
     6. 对外的门：__SFX / 测量 / 渲染
     ====================================================================== */

  window.__SFX = function (name) {
    try {
      if (state.filmMode && state.cues.length < 400) {
        state.cues.push({ name: name, t: +state.filmClock.toFixed(3) });
      }
      var L = state.live;
      if (!L) return;
      if (!L.started || L.ctx.state !== 'running') {
        if (name === 'start') state.pendingStart = true;
        return;
      }
      var fn = PLAY[name];
      if (!fn) return;
      fn(L.syn, L.ctx.currentTime + PRE);
    } catch (e) {
      state.errors.push('sfx:' + name + ':' + (e && e.message));
    }
  };

  window.__audioState = function () {
    var L = state.live, s = L && L.syn;
    return {
      version: VERSION,
      engine: 'procedural',
      context: L ? L.ctx.state : (AC ? 'none' : 'unsupported'),
      sampleRate: L ? L.ctx.sampleRate : null,
      started: !!(L && L.started),
      masterDb: MASTER_DB,
      masterGain: s ? Math.round(s.master.gain.value * 10000) / 10000 : null,
      buses: s ? {
        bgm: Math.round(s.bgmOut.gain.value * 1000) / 1000,
        amb: Math.round(s.ambOut.gain.value * 1000) / 1000,
        sfx: Math.round(s.sfxOut.gain.value * 1000) / 1000
      } : null,
      bed: s ? { pad: !!s.pad, wind: !!s.wind, reed: !!s.reed, reverb: !!s.verb } : null,
      filmMode: state.filmMode,
      filmClock: Math.round(state.filmClock * 100) / 100,
      cues: state.cues.length,
      shore: state.shore,
      engineMuted: state.engineMuted,
      lastRender: state.lastRender ? {
        seconds: state.lastRender.seconds,
        peakDbOut: state.lastRender.peakDbOut,
        rmsDbRaw: state.lastRender.rmsDbRaw
      } : null,
      errors: state.errors.slice(0, 8)
    };
  };

  window.__audioCues = function () { return state.cues.slice(); };

  window.__audioCuesClear = function () { state.cues.length = 0; return true; };

  /* 给引擎一行接线用：M 键静音时把整层（含 BGM/环境）一起压掉。不传则保持现状。 */
  window.__audioSetMuted = function (on) {
    state.engineMuted = !!on;
    var L = state.live;
    if (!L) return false;
    var g = L.syn.master.gain, t = L.ctx.currentTime;
    try {
      g.cancelScheduledValues(t);
      g.setValueAtTime(g.value, t);
      g.linearRampToValueAtTime(on ? 0.0001 : db(MASTER_DB), t + 0.15);
    } catch (e) { return false; }
    return true;
  };

  /* 镜头靠岸程度 0–1：只影响芦苇这一层，其他不动 */
  window.__audioShore = function (v) {
    state.shore = clamp(Number(v) || 0, 0, 1);
    return state.shore;
  };

  window.__audioLastRender = function () { return state.lastRender; };

  window.__renderAudioWav = function (seconds, opts) {
    return renderOffline(seconds, opts);
  };

  /* ======================================================================
     7. 接线：手势解锁 + __step 胶片时钟（引擎在本文件之后才定义 __step）
     ====================================================================== */

  var GESTURES = ['pointerdown', 'keydown', 'touchstart', 'touchend', 'click'];
  for (var gi = 0; gi < GESTURES.length; gi++) {
    window.addEventListener(GESTURES[gi], wake, true);
  }

  (function hookStep() {
    try {
      var real = window.__step;
      var wrapper = null;

      function makeWrap(fn) {
        return function (dt, n) {
          var out = fn.apply(window, arguments);
          state.filmMode = true;
          state.filmClock += (dt || 1 / 60) * (n || 1);
          return out;
        };
      }

      Object.defineProperty(window, '__step', {
        configurable: true,
        enumerable: true,
        get: function () {
          if (!real) return real;
          if (!wrapper) wrapper = makeWrap(real);
          return wrapper;
        },
        set: function (fn) { real = fn; wrapper = null; }
      });
    } catch (e) {
      state.errors.push('stepHook:' + (e && e.message));
    }
  })();
})();
