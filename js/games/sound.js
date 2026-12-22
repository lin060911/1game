/* =============================================================
 * 🎧 声一把（V1.2）—— 只调振频
 * 每回合由算法现场合成一段约 6 秒的原创小曲作为「题目原音」；
 * 调音台里是同一段音频被整体变速变调（振频偏移）后的版本，循环监听。
 * 原音每人 3 次机会，玩家用 ◀▶ 把振频调回原音；成绩 = |振频误差|（半音）。
 * 示波器只画调音台波形；锁定后叠加正弦曲线对比疏密（频率）。
 * 双人 Battle：同一段原音，两人轮流调各自的振频，各面对不同的隐藏偏移。
 * ============================================================= */
(function () {
  'use strict';

  const {
    el, hide, show, setText, setHTML, clamp, tip, closeModal, on,
    battleRound, soloFeedback, finalModal, bindBo, clearResult, roundText, setScores,
    grade, buzz, createTracker, sfx, dpr, bagInt, loop,
  } = window.G;

  /* ---------------- 配置 ---------------- */
  // 评价门槛：单位 0.1 半音，1 档 = 0.2 半音 = 2 个单位
  const GRADE = [
    [0, 'S+', 'text-skyblue'],
    [2, 'S', 'text-orange'],
    [6, 'A', 'text-purple'],
    [10, 'B', 'text-blue'],
    [20, 'C', 'text-red'],
  ];
  // 单人档位更细（每档 0.1 半音、±40 档、题目偏移更大），双人保持 0.2 半音 / ±20 档
  const CFG = {
    solo:   { st: 0.1, limit: 40, hidden: [12, 32] },  // ±1.2 ~ ±3.2 半音
    battle: { st: 0.2, limit: 20, hidden: [6, 14] },   // ±1.2 ~ ±2.8 半音
  };
  const cfg = () => CFG[state.mode];
  const LISTENS = 3;            // 每人原音播放机会
  const PEAK = 0.45;            // 原音归一化峰值
  const H_PAD = 14;

  const tracker = createTracker('sound', { format: v => Number(v).toFixed(1) });
  const hiddenBags = {
    solo: bagInt(CFG.solo.hidden[0], CFG.solo.hidden[1]),
    battle: bagInt(CFG.battle.hidden[0], CFG.battle.hidden[1]),
  };

  const state = {
    mode: 'solo',
    bo: -1,
    round: 0,
    maxRounds: 999,
    roundActive: false,
    handover: false,      // 双人交接等待
    turn: 0,              // 当前调频的玩家下标
    hidden: [0, 0],       // 各自的题目振频偏移（档）
    u: [0, 0],            // 各自的修正（档）
    listens: [LISTENS, LISTENS],
    locked: [false, false],
    monitor: true,
    p1Score: 0,
    p2Score: 0,
    log: [],
  };

  /* =============================================================
   * 算法作曲：约 6 秒的小曲（马林巴旋律 + 贝斯 + 铺底 + 轻鼓）
   * 纯 JS 逐采样合成进 Float32Array，无任何音频素材。
   * 旋律只用一个 8 分音符动机反复三遍，每遍只改 1 个音，整首变化很小。
   * ============================================================= */
  const D2R = Math.PI * 2;
  const midiHz = m => 440 * Math.pow(2, (m - 69) / 12);

  function composeClip(sr) {
    const total = 5.9 + Math.random() * 1.1;        // 5.9 ~ 7.0 秒
    const tail = 0.7;
    const BARS = 3;
    const beat = (total - tail) / (BARS * 4);       // 3 小节 × 4 拍
    const eighth = beat / 2;
    const n = Math.ceil(total * sr);
    const mix = new Float32Array(n);

    /* ---- 调性与音阶 ---- */
    const roots = [55, 57, 60, 62, 64, 65];         // G3 A3 C4 D4 E4 F4
    const root = roots[(Math.random() * roots.length) | 0];
    const minor = Math.random() < 0.5;
    const scale = minor ? [0, 3, 5, 7, 10] : [0, 2, 4, 7, 9];
    const third = minor ? 3 : 4;
    const degMidi = d => root + 12 + 12 * Math.floor(d / 5) + scale[d % 5];

    /* ---- 1) 旋律动机（8 个八分音符 = 1 小节） ---- */
    const chordDegs = [0, 2, 3, 5, 7, 8];
    const snapChord = d => {
      let best = chordDegs[0];
      chordDegs.forEach(c => { if (Math.abs(c - d) < Math.abs(best - d)) best = c; });
      return best;
    };
    function genMotif(startDeg, endDeg) {
      const arr = new Array(8).fill(null);
      let d = startDeg;
      for (let i = 0; i < 8; i++) {
        if (i === 0) { arr[i] = d; continue; }
        if (i === 7) { arr[i] = endDeg; continue; }
        const r = Math.random();
        const mv = r < 0.45 ? 1 : r < 0.90 ? -1 : r < 0.95 ? 2 : -2;
        d = clamp(d + mv, 0, 9);
        if (i === 4) d = snapChord(d);
        if (i !== 4 && Math.random() < (i % 2 === 0 ? 0.16 : 0.34)) { arr[i] = null; continue; }
        arr[i] = d;
      }
      return arr;
    }
    function mutateMotif(m, endDeg) {
      const a = m.slice();
      a[7] = endDeg;
      const i = 1 + ((Math.random() * 5) | 0);      // 每遍只改 1 个音
      if (a[i] == null) {
        const prev = a[i - 1] != null ? a[i - 1] : 3;
        a[i] = snapChord(clamp(prev + (Math.random() < 0.5 ? 1 : -1), 0, 9));
      } else {
        a[i] = clamp(a[i] + (Math.random() < 0.5 ? 1 : -1), 0, 9);
      }
      return a;
    }
    const mA = genMotif(3 + ((Math.random() * 3) | 0), 3);
    const mA2 = mutateMotif(mA, Math.random() < 0.5 ? 3 : 0);
    const mA3 = mutateMotif(mA, 0);
    const melody = mA.concat(mA2, mA3);             // 同一动机反复 3 小节

    /* ---- 马林巴 / 音乐盒式音色 ---- */
    function marimba(t, midi, vel) {
      const i0 = Math.max(0, Math.floor(t * sr));
      if (i0 >= n) return;
      const f = midiHz(midi);
      const parts = [
        [1.0, 1.00, 0.26, 0.004],
        [2.0, 0.10, 0.14, 0.003],
        [4.0, 0.16, 0.06, 0.002],
      ];
      for (let pi = 0; pi < parts.length; pi++) {
        const ratio = parts[pi][0], pa = parts[pi][1], decay = parts[pi][2], atk = parts[pi][3];
        const pf = f * ratio;
        if (pf > sr * 0.45) continue;
        const len = Math.min(n - i0, Math.ceil(decay * 5 * sr));
        if (len <= 0) continue;
        const w = D2R * pf / sr;
        const aN = Math.max(1, Math.round(atk * sr));
        const amp = pa * vel * 0.30;
        const tau = decay * sr;
        for (let i = 0; i < len; i++) {
          const env = (i < aN ? i / aN : 1) * Math.exp(-i / tau);
          mix[i0 + i] += Math.sin(w * i) * env * amp;
        }
      }
    }
    for (let i = 0; i < melody.length; i++) {
      const d = melody[i];
      if (d == null) continue;
      const t = Math.max(0, i * eighth + (Math.random() - 0.5) * 0.012);
      const accent = i % 4 === 0 ? 1 : i % 2 === 0 ? 0.82 : 0.68;
      marimba(t, degMidi(d), accent * (0.9 + Math.random() * 0.2));
    }

    /* ---- 旋律回声：附点八分延迟 3 次 ---- */
    const dry = mix.slice();
    const dS = Math.round(1.5 * eighth * sr);
    let echoGain = 0.15;
    for (let k = 1; k <= 3; k++) {
      const shift = dS * k;
      for (let i = shift; i < n; i++) mix[i] += dry[i - shift] * echoGain;
      echoGain *= 0.42;
    }

    /* ---- 2) 贝斯 ---- */
    function bass(t, midi, vel, dur) {
      const i0 = Math.max(0, Math.floor(t * sr));
      if (i0 >= n) return;
      const len = Math.min(n - i0, Math.floor(dur * sr));
      if (len <= 0) return;
      const f = midiHz(midi);
      const w = D2R * f / sr;
      const atk = Math.max(1, Math.round(0.012 * sr));
      const rel = Math.max(1, Math.round(0.07 * sr));
      const amp = vel * 0.26;
      const tau = len * 0.9;
      for (let i = 0; i < len; i++) {
        let e = i < atk ? i / atk : 1;
        if (i > len - rel) e *= (len - i) / rel;
        e *= Math.exp(-i / tau);
        const ph = w * i;
        mix[i0 + i] += (Math.sin(ph) + 0.30 * Math.sin(ph * 2) + 0.08 * Math.sin(ph * 3)) * e * amp;
      }
    }
    for (let b = 0; b < BARS; b++) {
      const t0 = b * 4 * beat;
      bass(t0, root - 12, 0.95, beat * 1.7);
      bass(t0 + 2 * beat, root - 12 + (b % 2 === 0 ? 0 : 7), 0.82, beat * 1.25);
      if (b < BARS - 1 || Math.random() < 0.6) bass(t0 + 3.5 * beat, root - 12 + 7, 0.55, beat * 0.5);
    }

    /* ---- 3) 柔和铺底和弦 ---- */
    function pad(t, freqs, dur, amp) {
      const i0 = Math.max(0, Math.floor(t * sr));
      if (i0 >= n) return;
      const len = Math.min(n - i0, Math.floor(dur * sr));
      if (len <= 0) return;
      const atk = Math.min(len * 0.35, 0.45 * sr);
      const rel = Math.min(len * 0.30, 0.5 * sr);
      for (let fi = 0; fi < freqs.length; fi++) {
        for (let k = 0; k < 2; k++) {
          const det = k === 0 ? -0.003 : 0.003;
          const w = D2R * freqs[fi] * (1 + det) / sr;
          const ph0 = (fi + k) * 1.7;
          for (let i = 0; i < len; i++) {
            let e = i < atk ? i / atk : 1;
            if (i > len - rel) e *= (len - i) / rel;
            mix[i0 + i] += (Math.sin(w * i + ph0) + 0.25 * Math.sin(w * 2 * i + ph0)) * e * amp * 0.5;
          }
        }
      }
    }
    for (let b = 0; b < BARS; b++) {
      const chord = [midiHz(root + 12), midiHz(root + 12 + third), midiHz(root + 12 + 7)];
      pad(b * 4 * beat, chord, 4 * beat * 0.98, 0.030);
    }

    /* ---- 4) 轻鼓：底鼓 + 踩镲 ---- */
    function kick(t, vel) {
      const i0 = Math.max(0, Math.floor(t * sr));
      if (i0 >= n) return;
      const len = Math.min(n - i0, Math.floor(0.26 * sr));
      let ph = 0;
      for (let i = 0; i < len; i++) {
        const f = 46 + 100 * Math.exp(-i / (0.032 * sr));
        ph += D2R * f / sr;
        mix[i0 + i] += Math.sin(ph) * Math.exp(-i / (0.085 * sr)) * 0.30 * vel;
      }
    }
    function hat(t, vel) {
      const i0 = Math.max(0, Math.floor(t * sr));
      if (i0 >= n) return;
      const len = Math.min(n - i0, Math.floor(0.045 * sr));
      let prev = 0;
      for (let i = 0; i < len; i++) {
        const x = Math.random() * 2 - 1;
        const hp = x - prev * 0.9;
        prev = x;
        mix[i0 + i] += hp * Math.exp(-i / (0.010 * sr)) * 0.03 * vel;
      }
    }
    for (let b = 0; b < BARS; b++) {
      const t0 = b * 4 * beat;
      kick(t0, 0.95);
      kick(t0 + 2 * beat, 0.8);
      for (let k = 0; k < 8; k++) hat(t0 + k * eighth, k % 2 === 1 ? 1 : 0.42);
    }

    /* ---- 5) 归一化 + 首尾淡入淡出（循环无爆音） ---- */
    let peak = 0;
    for (let i = 0; i < n; i++) { const a = Math.abs(mix[i]); if (a > peak) peak = a; }
    const g = peak > 1e-6 ? PEAK / peak : 1;
    const fi = Math.max(1, Math.round(0.006 * sr));
    const fo = Math.max(1, Math.round(0.08 * sr));
    for (let i = 0; i < n; i++) {
      let e = 1;
      if (i < fi) e = i / fi;
      else if (i > n - fo) e = (n - i) / fo;
      mix[i] = mix[i] * g * e;
    }
    return { samples: mix, sr, duration: n / sr };
  }

  /* =============================================================
   * 音频引擎：原音通道 / 调音台通道，共用一条 限幅 → 静音 链
   * ============================================================= */
  const audio = {
    ctx: null, limiter: null, outGain: null,
    buffer: null, clip: null,
    src: null, srcGain: null,
    channel: 'none',        // 'none' | 'console' | 'original'
    channelStart: 0,
    lastRate: 1,
    token: 0,
    timer: null,            // 原音结束兜底计时
  };

  function ensureCtx() {
    if (!audio.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      try {
        audio.ctx = new AC();
        const comp = audio.ctx.createDynamicsCompressor();
        comp.threshold.value = -3;
        comp.knee.value = 4;
        comp.ratio.value = 12;
        comp.attack.value = 0.003;
        comp.release.value = 0.2;
        const out = audio.ctx.createGain();
        out.gain.value = sfx.muted ? 0.0001 : 1;
        comp.connect(out);
        out.connect(audio.ctx.destination);
        audio.limiter = comp;
        audio.outGain = out;
      } catch (_) {
        audio.ctx = null;
        return null;
      }
    }
    if (audio.ctx.state === 'suspended') { try { audio.ctx.resume(); } catch (_) { /* 忽略 */ } }
    return audio.ctx;
  }

  /** 当前玩家的调音台速率（隐藏偏移 + 修正） */
  const activeRate = () => Math.pow(2, (state.hidden[state.turn] + state.u[state.turn]) * cfg().st / 12);
  const rateOf = steps => Math.pow(2, steps * cfg().st / 12);

  function stopCurrent(fade) {
    const c = audio.ctx, src = audio.src, g = audio.srcGain;
    audio.src = null;
    audio.srcGain = null;
    if (!c || !src) return;
    const f = fade == null ? 0.025 : fade;
    const t = c.currentTime;
    try {
      src.onended = null;
      if (g) {
        g.gain.cancelScheduledValues(t);
        const cur = Math.max(0.0001, g.gain.value);
        g.gain.setValueAtTime(cur, t);
        g.gain.linearRampToValueAtTime(0.0001, t + f);
      }
      src.stop(t + f + 0.02);
    } catch (_) {
      try { src.stop(); } catch (__) { /* 忽略 */ }
    }
  }

  /** 切换并播放某一通道（'console' 当前玩家的调音台 / 'original' 题目原音） */
  function playChannel(kind) {
    const c = ensureCtx();
    if (!c || !audio.buffer) { audio.channel = 'none'; renderChannels(); return; }
    const token = ++audio.token;
    clearTimeout(audio.timer);
    audio.timer = null;
    const hadOld = !!audio.src;
    stopCurrent(0.025);
    audio.channel = kind;
    renderChannels();

    const go = () => {
      if (token !== audio.token || !state.roundActive) return;
      try {
        const src = c.createBufferSource();
        src.buffer = audio.buffer;
        const g = c.createGain();
        src.connect(g);
        g.connect(audio.limiter);
        const t = c.currentTime + 0.01;

        if (kind === 'original') {
          src.loop = false;
          src.playbackRate.value = 1;
          g.gain.setValueAtTime(0.0001, t);
          g.gain.linearRampToValueAtTime(1, t + 0.025);
          audio.src = src;
          audio.srcGain = g;
          audio.channelStart = t;
          src.onended = () => {
            if (audio.src === src) { audio.src = null; audio.srcGain = null; }
            if (token !== audio.token) return;
            finishOriginal(token);
          };
          src.start(t);
          // 兜底：个别浏览器切后台时 onended 可能迟到
          audio.timer = setTimeout(() => {
            if (token === audio.token && audio.channel === 'original') {
              stopCurrent(0.02);
              finishOriginal(token);
            }
          }, (audio.buffer.duration + 0.8) * 1000);
        } else {
          src.loop = true;
          const rate = activeRate();
          src.playbackRate.setValueAtTime(rate, t);
          audio.lastRate = rate;
          g.gain.setValueAtTime(0.0001, t);
          g.gain.linearRampToValueAtTime(1, t + 0.03);
          audio.src = src;
          audio.srcGain = g;
          audio.channelStart = t;
          src.start(t);
        }
      } catch (_) {
        if (token === audio.token) { audio.channel = 'none'; renderChannels(); }
      }
    };
    if (hadOld) setTimeout(go, 30); else go();
  }

  function finishOriginal(token) {
    if (token !== audio.token) return;
    clearTimeout(audio.timer);
    audio.timer = null;
    if (!state.roundActive || state.handover) { audio.channel = 'none'; renderChannels(); return; }
    if (state.monitor) playChannel('console');
    else { audio.channel = 'none'; renderChannels(); }
    tip(roundTip());
  }

  function stopAllAudio() {
    audio.token++;
    clearTimeout(audio.timer);
    audio.timer = null;
    stopCurrent(0.02);
    audio.channel = 'none';
    renderChannels();
  }

  /** 调整时实时改调音台速率（平滑过渡，无爆音） */
  function applyLive() {
    if (!audio.ctx || audio.channel !== 'console' || !audio.src) return;
    const t = audio.ctx.currentTime;
    try { audio.src.playbackRate.setTargetAtTime(activeRate(), t, 0.012); } catch (_) { /* 忽略 */ }
    audio.lastRate = activeRate();
  }

  /* =============================================================
   * 示波器
   *   · 监听调音台时：只画当前玩家的调制波形（疏密随振频变化）
   *   · 播放题目原音时：不画波形，只有走带光点（仅听不看）
   *   · 锁定后：叠加正弦曲线，疏密差就是振频差
   * ============================================================= */
  const scope = { ctx: null, w: 620, h: 112, grad: null, gradOrig: null, gradP2: null };

  function initScope() {
    const cv = el('scopeCanvas');
    if (!cv || !cv.getContext) return;
    const ratio = dpr();
    cv.width = Math.round(scope.w * ratio);
    cv.height = Math.round(scope.h * ratio);
    const c = cv.getContext('2d');
    if (!c) return;
    c.setTransform(ratio, 0, 0, ratio, 0, 0);
    scope.ctx = c;
    const g = c.createLinearGradient(0, 0, scope.w, 0);
    g.addColorStop(0, '#5b9cff');
    g.addColorStop(1, '#7fd4ff');
    scope.grad = g;
    const g2 = c.createLinearGradient(0, 0, scope.w, 0);
    g2.addColorStop(0, '#ffd45e');
    g2.addColorStop(1, '#ffab4d');
    scope.gradOrig = g2;
    const g3 = c.createLinearGradient(0, 0, scope.w, 0);
    g3.addColorStop(0, '#35e39b');
    g3.addColorStop(1, '#7fe8c0');
    scope.gradP2 = g3;
  }

  function paintGrid(c, W, H) {
    c.clearRect(0, 0, W, H);
    c.strokeStyle = 'rgba(255,255,255,0.05)';
    c.lineWidth = 1;
    for (let y = 28; y < H; y += 28) {
      c.beginPath(); c.moveTo(0, y + 0.5); c.lineTo(W, y + 0.5); c.stroke();
    }
    for (let x = 0; x <= W; x += W / 10) {
      c.beginPath(); c.moveTo(x + 0.5, 0); c.lineTo(x + 0.5, H); c.stroke();
    }
  }

  function paintBaseline(c, W, H) {
    const mid = H / 2;
    c.beginPath();
    c.moveTo(0, mid + 0.5);
    c.lineTo(W, mid + 0.5);
    c.strokeStyle = 'rgba(255,255,255,0.14)';
    c.lineWidth = 1;
    c.stroke();
  }

  function paintProgress(c, W, H, frac, color) {
    c.fillStyle = 'rgba(255,255,255,0.12)';
    c.fillRect(0, H - 3, W, 2);
    c.fillStyle = color;
    c.fillRect(0, H - 3, clamp(frac, 0, 1) * W, 2);
  }

  function drawIdleLine() {
    const c = scope.ctx;
    if (!c) return;
    paintGrid(c, scope.w, scope.h);
    paintBaseline(c, scope.w, scope.h);
  }

  function drawScope() {
    const c = scope.ctx;
    if (!c) return;
    const clip = audio.clip, ctxA = audio.ctx;
    if (!clip || !ctxA || audio.channel === 'none') { drawIdleLine(); return; }
    const elapsed = ctxA.currentTime - audio.channelStart;
    if (elapsed < 0) { drawIdleLine(); return; }

    const W = scope.w, H = scope.h, mid = H / 2;
    paintGrid(c, W, H);

    /* 题目原音：不给波形，只沿中线走一颗光点 */
    if (audio.channel === 'original') {
      paintBaseline(c, W, H);
      const frac = clamp(elapsed / clip.duration, 0, 1);
      const x = frac * W;
      const halo = c.createRadialGradient(x, mid, 0, x, mid, 15);
      halo.addColorStop(0, 'rgba(255,212,94,0.95)');
      halo.addColorStop(0.35, 'rgba(255,212,94,0.42)');
      halo.addColorStop(1, 'rgba(255,212,94,0)');
      c.fillStyle = halo;
      c.beginPath(); c.arc(x, mid, 15, 0, D2R); c.fill();
      c.fillStyle = '#fff1c4';
      c.beginPath(); c.arc(x, mid, 2.4, 0, D2R); c.fill();
      paintProgress(c, W, H, frac, 'rgba(255,212,94,0.75)');
      return;
    }

    /* 调音台：当前玩家调制后的波形，波峰疏密随总速率变化 */
    const rate = activeRate();
    const into = (elapsed * rate) % clip.duration;
    const pos = into * clip.sr;
    const stepS = (0.045 * rate * clip.sr) / W;
    const n = clip.samples.length;
    const k = H * 0.36 / PEAK;
    const lim = mid - 3;
    paintBaseline(c, W, H);

    c.beginPath();
    for (let x = 0; x < W; x++) {
      const idx = Math.floor(pos + x * stepS) % n;
      let v = clip.samples[idx] * k;
      if (v > lim) v = lim; else if (v < -lim) v = -lim;
      const y = mid - v;
      if (x === 0) c.moveTo(x, y); else c.lineTo(x, y);
    }
    c.lineJoin = 'round';
    c.strokeStyle = 'rgba(91,156,255,0.2)';
    c.lineWidth = 4.5;
    c.stroke();
    c.strokeStyle = scope.grad;
    c.lineWidth = 1.6;
    c.stroke();

    paintProgress(c, W, H, into / clip.duration, 'rgba(127,212,255,0.75)');
  }

  /** 锁定后：金色原音示意 + 各玩家调制正弦，同相位同振幅，只看疏密 */
  function drawCompare(curves) {
    const c = scope.ctx;
    if (!c) return;
    const W = scope.w, H = scope.h, mid = H / 2;
    paintGrid(c, W, H);
    paintBaseline(c, W, H);
    const cycles = 2.25, A0 = H * 0.24;

    const paint = (freq, glow, grad, width) => {
      c.beginPath();
      for (let x = 0; x <= W; x += 1) {
        const y = mid - A0 * Math.sin(D2R * cycles * freq * (x / W));
        if (x === 0) c.moveTo(x, y); else c.lineTo(x, y);
      }
      c.lineJoin = 'round';
      c.strokeStyle = glow;
      c.lineWidth = 6;
      c.stroke();
      c.strokeStyle = grad;
      c.lineWidth = width;
      c.stroke();
    };
    paint(1, 'rgba(255,212,94,0.2)', scope.gradOrig, 2.6);
    curves.forEach(cv => paint(rateOf(cv.steps), cv.glow, cv.grad, cv.width));
  }

  let scopeLoop = null;
  function startScope() {
    if (!scope.ctx) initScope();
    if (!scope.ctx) return;
    if (!scopeLoop) scopeLoop = loop(() => { drawScope(); return false; }, { pauseOnHidden: true });
    scopeLoop.start();
  }
  function stopScope() {
    if (scopeLoop) scopeLoop.stop();
  }

  /* =============================================================
   * 界面渲染
   * ============================================================= */
  const fmtNum = (v, d) => (v >= 0 ? '+' : '-') + Math.abs(v).toFixed(d == null ? 1 : d);
  const fmtSt = steps => fmtNum(steps * cfg().st) + ' 半音';

  function roundTip() {
    return state.mode === 'battle'
      ? `🎧 玩家${state.turn + 1} 调频中 · 原音剩 ${state.listens[state.turn]} 次`
      : `🎧 ◀▶ 调振频，把变调的音频调回原音`;
  }

  const cards = [];
  const stepStops = [];

  function buildPlayers() {
    const area = el('playersArea');
    if (!area) return;
    const duo = state.mode === 'battle';
    area.classList.toggle('is-duo', duo);
    area.innerHTML = '';
    cards.length = 0;
    stepStops.length = 0;
    for (let i = 0; i < (duo ? 2 : 1); i++) {
      const p = i + 1;
      const card = document.createElement('div');
      card.className = 'freq-card p' + p;
      card.innerHTML = `
        <div class="freq-head">
          <div class="freq-who">${duo ? '玩家' + p : '调频台'}<em>${duo ? 'PLAYER ' + p : 'FREQ'}</em></div>
          <div class="freq-state">调频中</div>
        </div>
        <div class="freq-readout"></div>
        <div class="h-fader-row">
          <button class="fader-btn" id="freqDown${p}" type="button" aria-label="降低振频">◀</button>
          <div class="h-fader"><div class="h-fader-fill"></div><div class="h-fader-thumb"></div></div>
          <button class="fader-btn" id="freqUp${p}" type="button" aria-label="提高振频">▶</button>
        </div>
        <div class="freq-sub"></div>`;
      area.appendChild(card);
      cards.push({
        card,
        readout: card.querySelector('.freq-readout'),
        state: card.querySelector('.freq-state'),
        fill: card.querySelector('.h-fader-fill'),
        thumb: card.querySelector('.h-fader-thumb'),
        fader: card.querySelector('.h-fader'),
        sub: card.querySelector('.freq-sub'),
      });
      bindStepButton('freqDown' + p, () => stepFreq(i, -1));
      bindStepButton('freqUp' + p, () => stepFreq(i, 1));
    }
  }

  function renderPlayers() {
    cards.forEach((c, i) => {
      const u = state.u[i];
      const st = cfg().st, limit = cfg().limit;
      const frac = (u + limit) / (limit * 2);
      c.readout.innerHTML = fmtNum(u * st) + '<small>半音</small>';
      const W = (c.fader && c.fader.clientWidth) || 240;
      const x = H_PAD + frac * Math.max(20, W - H_PAD * 2);
      c.thumb.style.left = x + 'px';
      c.fill.style.width = x + 'px';
      c.sub.textContent = '振频 ×' + rateOf(u).toFixed(3) + ' · 每档 ' + st.toFixed(1) + ' 半音';
      c.fader.setAttribute('aria-valuenow', u);
      c.fader.setAttribute('aria-valuetext', fmtSt(u));
      const locked = state.locked[i];
      const active = i === state.turn && !state.handover;
      c.card.classList.toggle('is-locked', locked);
      c.card.classList.toggle('is-active', active);
      c.card.classList.toggle('is-waiting', !locked && !active);
      c.state.textContent = locked ? '已锁定' : active ? '调频中' : state.handover ? '待交接' : '等待';
    });
  }

  function renderChannels() {
    const left = state.listens[state.turn];
    setText('listenLeft', left > 0 ? `剩 ${left} 次` : '已用完');
    const pips = el('listenPips');
    if (pips) {
      for (let i = 0; i < pips.children.length; i++) {
        pips.children[i].classList.toggle('is-used', i >= left);
      }
    }
    const origBtn = el('btnOriginal');
    if (origBtn) {
      origBtn.classList.toggle('is-empty', left <= 0);
      origBtn.classList.toggle('is-playing', audio.channel === 'original');
      origBtn.setAttribute('aria-disabled', left <= 0 ? 'true' : 'false');
    }
    const monBtn = el('btnMonitor');
    if (monBtn) {
      monBtn.classList.toggle('is-on', state.monitor);
      monBtn.classList.toggle('is-playing', audio.channel === 'console');
      monBtn.setAttribute('aria-pressed', state.monitor ? 'true' : 'false');
    }
    setText('monitorText', !state.monitor ? '已暂停' : audio.channel === 'console' ? '监听中' : '监听开启');

    const now = el('scopeNow');
    if (now) {
      const stageEl = el('soundStage');
      const locked = !!(stageEl && stageEl.classList.contains('is-locked'));
      now.classList.toggle('is-orig', !locked && audio.channel === 'original');
      now.classList.toggle('is-cons', !locked && audio.channel === 'console');
      now.textContent = locked ? '波形对比 · 原音 vs 调制'
        : audio.channel === 'original' ? '题目原音'
          : audio.channel === 'console' ? '调音台波形' : '静音';
    }
  }

  function renderAll() {
    renderPlayers();
    renderChannels();
  }

  /* =============================================================
   * 调参（每人两个按钮 + 键盘）
   * ============================================================= */
  function stepFreq(i, delta) {
    if (!state.roundActive || state.handover || i !== state.turn || state.locked[i]) return;
    const next = clamp(state.u[i] + delta, -cfg().limit, cfg().limit);
    if (next === state.u[i]) return;
    state.u[i] = next;
    renderPlayers();
    applyLive();
    buzz(4);
  }

  function bindStepButton(id, fn) {
    const btn = el(id);
    if (!btn) return;
    let holdT = null, repT = null;
    const stop = () => { clearTimeout(holdT); clearInterval(repT); holdT = repT = null; };
    stepStops.push(stop);
    on(btn, 'pointerdown', e => {
      if (e.button != null && e.button !== 0) return;
      if (e.cancelable) e.preventDefault();
      stop();
      fn();
      holdT = setTimeout(() => { repT = setInterval(fn, 85); }, 380);
    });
    ['pointerup', 'pointerleave', 'pointercancel', 'blur'].forEach(ev => on(btn, ev, stop));
    on(btn, 'click', e => { if (e.detail === 0) fn(); });   // 键盘 Enter / 空格触发的 click
    on(btn, 'contextmenu', e => e.preventDefault());
  }
  window.addEventListener('blur', () => stepStops.forEach(fn => fn()));

  on('btnOriginal', 'click', playOriginal);
  on('btnMonitor', 'click', toggleMonitor);

  /* =============================================================
   * 通道控制
   * ============================================================= */
  function playOriginal() {
    if (!state.roundActive || state.handover) return;
    if (audio.channel === 'original') return;               // 播放中，不重复扣次数
    const i = state.turn;
    if (state.listens[i] <= 0) { tip('🎧 原音次数已用完'); sfx.miss(); return; }
    if (sfx.muted) { tip('🔇 请先点右上角 🔊 打开声音'); return; }
    ensureCtx();
    state.listens[i]--;
    playChannel('original');
    tip(`🎧 题目原音 · 还剩 ${state.listens[i]} 次`);
  }

  function toggleMonitor() {
    if (!state.roundActive || state.handover) return;
    if (audio.channel === 'original') {
      // 原音播放中只切换「播完后是否回到调音台」，不打断原音
      state.monitor = !state.monitor;
      renderChannels();
      return;
    }
    if (state.monitor) {
      state.monitor = false;
      stopAllAudio();
      tip('🎚 已暂停监听');
    } else {
      state.monitor = true;
      if (sfx.muted) { renderChannels(); tip('🔇 请先点右上角 🔊 打开声音'); return; }
      playChannel('console');
      tip(roundTip());
    }
    sfx.tap();
  }

  /* =============================================================
   * 模式切换与初始化
   * ============================================================= */
  function showGame() {
    hide('modeSelect', 'boSelect', 'ruleTip');
    show('gameContainer');
  }

  function backToModeSelect() {
    closeModal();
    stopScope();
    hide('gameContainer');
    show('modeSelect', 'ruleTip');
    hide('boSelect');
    resetGame();
  }

  function startSolo() {
    state.mode = 'solo';
    state.bo = 1;
    state.maxRounds = 999;
    showGame();
    initUI();
    tip('🎧 请打开声音，点「开始」生成题目');
    show('btnStart');
    hide('btnConfirm', 'btnNext');
    sfx.tap();
  }

  function startBattle(bo) {
    state.mode = 'battle';
    state.bo = bo;
    state.maxRounds = bo > 0 ? bo : 999;
    showGame();
    initUI();
    tip('🎧 双人轮流调频，点「开始」生成题目');
    show('btnStart');
    hide('btnConfirm', 'btnNext');
    sfx.tap();
  }
  bindBo(startBattle);

  function initUI() {
    stopAllAudio();
    stopScope();
    clearResult();
    hide('roundInfo', 'scoreBoard', 'soundStage', 'scopeLegend');
    const stage = el('soundStage');
    if (stage) stage.classList.remove('is-locked');
    state.p1Score = 0;
    state.p2Score = 0;
    state.round = 0;
    state.roundActive = false;
    state.handover = false;
    state.turn = 0;
    state.hidden = [0, 0];
    state.u = [0, 0];
    state.listens = [LISTENS, LISTENS];
    state.locked = [false, false];
    state.monitor = true;
    state.log = [];
    audio.buffer = null;
    audio.clip = null;
    tracker.reset();
    setScores(0, 0);
    setText('btnConfirm', '✓ 锁定');
    buildPlayers();
    renderAll();
    drawIdleLine();
  }

  function resetGame() {
    stopAllAudio();
    stopScope();
    hide('scopeLegend');
    state.round = 0;
    state.p1Score = 0;
    state.p2Score = 0;
    state.roundActive = false;
    state.handover = false;
    state.turn = 0;
    state.locked = [false, false];
    state.log = [];
    setText('btnConfirm', '✓ 锁定');
    setScores(0, 0);
  }

  /* =============================================================
   * 回合流程
   * ============================================================= */
  function pickHidden() {
    return hiddenBags[state.mode]() * (Math.random() < 0.5 ? -1 : 1);
  }

  function startRound() {
    const c = ensureCtx();
    if (!c) { tip('⚠️ 浏览器不支持 Web Audio'); return; }
    if (sfx.muted) sfx.toggle();                 // 本游戏靠耳朵，自动开启声音
    sfx.unlock();

    state.round++;
    state.roundActive = true;
    state.handover = false;
    state.turn = 0;
    state.u = [0, 0];
    state.locked = [false, false];
    state.listens = [LISTENS, LISTENS];
    state.monitor = true;
    state.hidden[0] = pickHidden();
    if (state.mode === 'battle') {
      state.hidden[1] = pickHidden();
      // 两人偏移必须不同，避免互相泄题
      let guard = 0;
      while (state.hidden[1] === state.hidden[0] && guard++ < 20) state.hidden[1] = pickHidden();
      if (state.hidden[1] === state.hidden[0]) state.hidden[1] = -state.hidden[0] || 6;
    } else state.hidden[1] = 0;

    // 生成本回合题目音频（双人共用同一段）
    const clip = composeClip(c.sampleRate);
    const buf = c.createBuffer(1, clip.samples.length, c.sampleRate);
    buf.getChannelData(0).set(clip.samples);
    audio.clip = clip;
    audio.buffer = buf;

    clearResult();
    setText('progressText', '');
    hide('btnStart', 'btnNext');
    show('soundStage', 'btnConfirm');
    hide('scopeLegend');
    setText('btnConfirm', '✓ 锁定');
    const stage = el('soundStage');
    if (stage) stage.classList.remove('is-locked');

    renderAll();
    drawIdleLine();

    if (state.mode === 'solo') {
      setText('progressText', `第 ${state.round} 回合`);
    } else {
      show('roundInfo', 'scoreBoard');
      setText('roundInfo', roundText(state.round, state.bo));
      setScores(state.p1Score, state.p2Score);
    }
    tip(roundTip());
    startScope();
    playChannel('console');
    sfx.press();
  }

  const stepClass = s => (s <= 1 ? 'text-green' : s <= 4 ? 'text-yellow' : 'text-red');
  const errText = n => n === 0 ? '精准命中' : `偏${n > 0 ? '高' : '低'} ${(Math.abs(n) * cfg().st).toFixed(1)} 半音`;

  /** 交接后开始玩家2 的回合 */
  function beginTurn() {
    state.handover = false;
    state.turn = 1;
    state.locked = [true, false];
    setText('btnConfirm', '✓ 锁定');
    stopAllAudio();
    renderAll();
    tip(roundTip());
    startScope();
    playChannel('console');
    sfx.tap();
  }

  function showCompare(nets) {
    const stage = el('soundStage');
    if (stage) stage.classList.add('is-locked');
    const curves = state.mode === 'solo'
      ? [{ steps: nets[0], glow: 'rgba(91,156,255,0.22)', grad: scope.grad, width: 1.9 }]
      : [
          { steps: nets[0], glow: 'rgba(91,156,255,0.22)', grad: scope.grad, width: 1.9 },
          { steps: nets[1], glow: 'rgba(53,227,155,0.22)', grad: scope.gradP2, width: 1.9 },
        ];
    drawCompare(curves);
    const legend = '<span class="lg lg-orig"><i></i>原音示意</span>' + (state.mode === 'solo'
      ? `<span class="lg lg-p1"><i></i>你的调制 <b>×${rateOf(nets[0]).toFixed(3)}</b></span>`
      : `<span class="lg lg-p1"><i></i>玩家1 <b>×${rateOf(nets[0]).toFixed(3)}</b></span>`
        + `<span class="lg lg-p2"><i></i>玩家2 <b>×${rateOf(nets[1]).toFixed(3)}</b></span>`);
    setHTML('scopeLegend', legend);
    show('scopeLegend');
    renderChannels();
  }

  function lockIn() {
    if (!state.roundActive) return;
    if (state.handover) { beginTurn(); return; }   // 交接确认

    state.locked[state.turn] = true;
    stepStops.forEach(fn => fn());
    buzz(12);
    sfx.lock();
    stopScope();
    stopAllAudio();
    renderAll();

    // 双人：玩家1 锁定后先交接，避免玩家2 听到玩家1 的调音结果
    if (state.mode === 'battle' && state.turn === 0) {
      state.handover = true;
      state.turn = 1;
      setText('btnConfirm', '▶ 玩家2 开始');
      renderAll();
      tip('🔁 玩家1 已锁定，请把设备交给玩家2');
      return;
    }

    const nets = [state.hidden[0] + state.u[0], state.hidden[1] + state.u[1]];
    showCompare(nets);
    if (state.mode === 'solo') handleSolo(nets[0]);
    else handleBattle(nets);
  }

  function handleSolo(net) {
    const tenths = Math.abs(net) * cfg().st * 10;   // 统一换算成 0.1 半音单位
    const total = tenths / 10;                     // 半音
    const g = grade(GRADE, tenths);
    tracker.push(total, tenths <= 2);
    hide('btnConfirm');
    show('btnNext');
    const cls = net === 0 ? '' : net > 0 ? ' up' : ' down';
    soloFeedback('修正 ' + fmtSt(state.u[0]), total.toFixed(1) + ' 半音', g,
      `<div class="de-breakdown sound-breakdown"><span>结果<b class="${cls}">${errText(net)}</b></span>`
      + `<span>题目振频<b>${fmtSt(state.hidden[0])}</b></span></div>` + tracker.summary());
    tip('点「下一回合」继续');
    sfx.grade(g.label);
  }

  function handleBattle(nets) {
    const s1 = Math.abs(nets[0]), s2 = Math.abs(nets[1]);
    let winner = 0;
    if (s1 < s2) { winner = 1; state.p1Score++; }
    else if (s2 < s1) { winner = 2; state.p2Score++; }
    state.log.push(winner);
    setScores(state.p1Score, state.p2Score);

    battleRound({
      p1: { text: `${errText(nets[0])}（${s1} 档）`, color: stepClass(s1) },
      p2: { text: `${errText(nets[1])}（${s2} 档）`, color: stepClass(s2) },
      winner,
      s1: state.p1Score,
      s2: state.p2Score,
      note: `🎚 题目振频：玩家1 ${fmtSt(state.hidden[0])} · 玩家2 ${fmtSt(state.hidden[1])} · 每 ${cfg().st.toFixed(1)} 半音记 1 档`,
    });

    hide('btnConfirm');
    if (state.round >= state.maxRounds) {
      hide('btnNext');
      setTimeout(showBattleFinal, 900);
    } else {
      show('btnNext');
    }
    tip('点「下一回合」继续');
    if (winner) sfx.win(); else sfx.tap();
  }

  function nextRound() {
    if (state.mode === 'battle' && state.round >= state.maxRounds) { showBattleFinal(); return; }
    startRound();
  }

  function showBattleFinal() {
    finalModal(state.p1Score, state.p2Score, 'backToModeSelect()', state.log);
    hide('btnNext');
    show('btnStart');
  }

  /* =============================================================
   * 全局事件：键盘 / 静音 / 切后台 / 窗口尺寸
   * ============================================================= */
  on(document, 'keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const overlay = el('modalOverlay');
    if (overlay && !overlay.classList.contains('hidden')) return;
    const box = el('gameContainer');
    if (!box || box.classList.contains('hidden')) return;
    if (!state.roundActive) return;
    const step = e.shiftKey ? 2 : 1;
    let handled = true;
    if (e.key === 'ArrowRight') stepFreq(state.turn, step);
    else if (e.key === 'ArrowLeft') stepFreq(state.turn, -step);
    else handled = false;
    if (handled) e.preventDefault();
  });

  on(document, '1game:mute', e => {
    const muted = !!(e && e.detail);
    if (audio.ctx && audio.outGain) {
      const t = audio.ctx.currentTime;
      try {
        audio.outGain.gain.cancelScheduledValues(t);
        audio.outGain.gain.setTargetAtTime(muted ? 0.0001 : 1, t, 0.02);
      } catch (_) { /* 忽略 */ }
    }
    if (!state.roundActive) return;
    tip(muted ? '🔇 已静音，请点右上角 🔊 打开声音' : roundTip());
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (state.roundActive) { stopAllAudio(); drawIdleLine(); }
    } else if (state.roundActive && !state.handover) {
      drawIdleLine();
      startScope();
      if (state.monitor) playChannel('console');
    }
  });

  window.addEventListener('resize', () => { if (!state.roundActive) return; renderPlayers(); });

  /* ---------------- 启动 ---------------- */
  initScope();
  buildPlayers();
  renderAll();
  drawIdleLine();

  /* ---------------- 对外暴露 ---------------- */
  window.startSolo = startSolo;
  window.backToModeSelect = backToModeSelect;
  window.startRound = startRound;
  window.lockIn = lockIn;
  window.nextRound = nextRound;
  window.closeModal = closeModal;
  window.showBoSelect = () => { hide('modeSelect'); show('boSelect'); };
})();
