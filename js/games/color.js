/* =============================================================
 * 🌈 色一把（V3）—— 用色环调出目标颜色
 * 取色器：CIELAB 感知均匀色环 + 明度条
 *   · 色环角度 = 色相 h，半径 = 彩度 C，明度 L 由下方滑条控制
 *   · 色环首尾相接（红色只有一个位置），没有线性色相条 0°/360° 的接缝；
 *     角度与半径都在感知空间里等距划分，相同拖动距离在不同色相上产生的
 *     ΔE 基本一致，红色系不再因为 HSV 的非线性而「一像素跳一大截」
 *   · 评分仍为 CIEDE2000；结算的 明度 / 彩度 / 色相 偏差与三个操作轴一一对应
 * ============================================================= */
(function () {
  'use strict';

  const {
    el, hide, show, setText, setHTML, css, clamp, tip, closeModal, on,
    battleRound, soloFeedback, finalModal, bindBo, clearResult, roundText, setScores,
    drag, grade, buzz, replayClass, createTracker, sfx, dpr, localPoint,
  } = window.G;

  /* ---------------- 配置 ---------------- */
  // 基于 CIEDE2000 色差的评级（1.0 ≈ 人眼刚可分辨的差异）
  const GRADE = [
    [1.5, 'S+', 'text-skyblue'],
    [3, 'S', 'text-orange'],
    [6, 'A', 'text-purple'],
    [10, 'B', 'text-blue'],
    [15, 'C', 'text-red'],
  ];

  const WHEEL_SIZE = 220;      // 色环画布逻辑尺寸
  const CX = WHEEL_SIZE / 2;
  const CY = WHEEL_SIZE / 2;
  const R = 100;               // 色环半径（外圈留 10px 给描边）
  const HUE_OFFSET = 40;       // 屏幕 0°（正右）对应 Lab 色相 40°（正红）

  const tracker = createTracker('color', { format: v => Number(v).toFixed(1) });

  const state = {
    mode: 'solo',
    bo: -1,
    round: 0,
    maxRounds: 999,
    targetR: 0, targetG: 0, targetB: 0,
    p1: { L: 62, f: 0.55, h: 40 },
    p2: { L: 62, f: 0.55, h: 40 },
    p1Score: 0, p2Score: 0,
    roundActive: false,
    log: [],
  };

  const models = { 1: null, 2: null };

  /* ---------------- 色彩空间：LCh ↔ sRGB ---------------- */
  // XYZ → 线性 sRGB（标准 sRGB/D65 逆矩阵，与下方 rgbToLab 的正向矩阵互逆）
  const LAB_INV = [
    [3.2404542, -1.5371385, -0.4985314],
    [-0.9692660, 1.8760108, 0.0415560],
    [0.0556434, -0.2040259, 1.0572252],
  ];

  const srgbCompand = v => {
    v = clamp(v, 0, 1);
    return v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
  };

  /** LCh（L 0~100，C 彩度，h 色相角 0~360）→ 线性 sRGB（可能超出 0~1 色域） */
  function lchToLinear(L, C, h) {
    const hr = h * Math.PI / 180;
    const a = C * Math.cos(hr);
    const b = C * Math.sin(hr);
    const fy = (L + 16) / 116;
    const fx = fy + a / 500;
    const fz = fy - b / 200;
    const finv = t => { const t3 = t * t * t; return t3 > 0.008856 ? t3 : (t - 16 / 116) / 7.787; };
    const X = 0.95047 * finv(fx);
    const Y = finv(fy);
    const Z = 1.08883 * finv(fz);
    return [
      LAB_INV[0][0] * X + LAB_INV[0][1] * Y + LAB_INV[0][2] * Z,
      LAB_INV[1][0] * X + LAB_INV[1][1] * Y + LAB_INV[1][2] * Z,
      LAB_INV[2][0] * X + LAB_INV[2][1] * Y + LAB_INV[2][2] * Z,
    ];
  }

  function inGamut(L, C, h) {
    const v = lchToLinear(L, C, h);
    const e = 1e-4;
    return v[0] >= -e && v[0] <= 1 + e && v[1] >= -e && v[1] <= 1 + e && v[2] >= -e && v[2] <= 1 + e;
  }

  /** 给定明度与色相，sRGB 色域内允许的最大彩度（二分查找） */
  function maxChroma(L, h) {
    if (L <= 0.05 || L >= 99.95) return 0;
    let lo = 0, hi = 160;
    for (let i = 0; i < 18; i++) {
      const mid = (lo + hi) / 2;
      if (inGamut(L, mid, h)) lo = mid; else hi = mid;
    }
    return lo;
  }

  /** LCh → sRGB（自动把彩度压到色域内） */
  function lchToRgb(L, C, h) {
    L = clamp(L, 0, 100);
    C = clamp(C, 0, maxChroma(L, h));
    const v = lchToLinear(L, C, h);
    return [
      Math.round(255 * srgbCompand(v[0])),
      Math.round(255 * srgbCompand(v[1])),
      Math.round(255 * srgbCompand(v[2])),
    ];
  }

  function rgbToHex(r, g, b) {
    return '#' + [r, g, b]
      .map(v => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0'))
      .join('').toUpperCase();
  }

  /** sRGB → CIE Lab（D65） */
  function rgbToLab(r, g, b) {
    const toLin = c => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
    const rn = toLin(r / 255), gn = toLin(g / 255), bn = toLin(b / 255);
    const X = (rn * 0.4124 + gn * 0.3576 + bn * 0.1805) / 0.95047;
    const Y = (rn * 0.2126 + gn * 0.7152 + bn * 0.0722);
    const Z = (rn * 0.0193 + gn * 0.1192 + bn * 0.9505) / 1.08883;
    const f = t => (t > 0.008856 ? Math.cbrt(t) : (7.787 * t) + 16 / 116);
    return [116 * f(Y) - 16, 500 * (f(X) - f(Y)), 200 * (f(Y) - f(Z))];
  }

  /**
   * CIEDE2000 色差（Sharma 实现口径）
   * 返回 { dE, dL, dC, dH }：dE 为总色差；dL / dC / dH 为加权后的
   * 明度差、彩度差、色相差分量（带符号，第二个颜色相对第一个）。
   */
  function ciede2000(lab1, lab2) {
    const L1 = lab1[0], a1 = lab1[1], b1 = lab1[2];
    const L2 = lab2[0], a2 = lab2[1], b2 = lab2[2];
    const RAD = Math.PI / 180;
    const pow7 = x => Math.pow(x, 7);

    const C1 = Math.hypot(a1, b1);
    const C2 = Math.hypot(a2, b2);
    const Cbar = (C1 + C2) / 2;
    const G = 0.5 * (1 - Math.sqrt(pow7(Cbar) / (pow7(Cbar) + pow7(25))));
    const a1p = (1 + G) * a1;
    const a2p = (1 + G) * a2;
    const C1p = Math.hypot(a1p, b1);
    const C2p = Math.hypot(a2p, b2);

    const hueOf = (ap, bp) => {
      if (Math.abs(ap) < 1e-12 && Math.abs(bp) < 1e-12) return 0;
      const h = Math.atan2(bp, ap) / RAD;
      return h < 0 ? h + 360 : h;
    };
    const h1p = hueOf(a1p, b1);
    const h2p = hueOf(a2p, b2);

    const dLp = L2 - L1;
    const dCp = C2p - C1p;
    let dhp = 0;
    if (C1p * C2p !== 0) {
      dhp = h2p - h1p;
      if (dhp > 180) dhp -= 360;
      else if (dhp < -180) dhp += 360;
    }
    const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin((dhp / 2) * RAD);

    const Lbp = (L1 + L2) / 2;
    const Cbp = (C1p + C2p) / 2;
    let hbp;
    if (C1p * C2p === 0) {
      hbp = h1p + h2p;
    } else if (Math.abs(h1p - h2p) <= 180) {
      hbp = (h1p + h2p) / 2;
    } else if (h1p + h2p < 360) {
      hbp = (h1p + h2p + 360) / 2;
    } else {
      hbp = (h1p + h2p - 360) / 2;
    }

    const T = 1
      - 0.17 * Math.cos((hbp - 30) * RAD)
      + 0.24 * Math.cos((2 * hbp) * RAD)
      + 0.32 * Math.cos((3 * hbp + 6) * RAD)
      - 0.20 * Math.cos((4 * hbp - 63) * RAD);
    const dTheta = 30 * Math.exp(-Math.pow((hbp - 275) / 25, 2));
    const Rc = 2 * Math.sqrt(pow7(Cbp) / (pow7(Cbp) + pow7(25)));
    const Sl = 1 + (0.015 * Math.pow(Lbp - 50, 2)) / Math.sqrt(20 + Math.pow(Lbp - 50, 2));
    const Sc = 1 + 0.045 * Cbp;
    const Sh = 1 + 0.015 * Cbp * T;
    const Rt = -Math.sin(2 * dTheta * RAD) * Rc;

    const tL = dLp / Sl;
    const tC = dCp / Sc;
    const tH = dHp / Sh;
    const dE = Math.sqrt(tL * tL + tC * tC + tH * tH + Rt * tC * tH);
    return { dE, dL: tL, dC: tC, dH: tH };
  }

  /** 计算两个 RGB 的 CIEDE2000（目标色 → 玩家色） */
  function deltaE(targetRgb, playerRgb) {
    return ciede2000(
      rgbToLab(targetRgb[0], targetRgb[1], targetRgb[2]),
      rgbToLab(playerRgb[0], playerRgb[1], playerRgb[2])
    );
  }

  function breakdownHtml(res) {
    const sign = v => (v >= 0 ? '+' : '') + v.toFixed(1);
    const cls = v => (Math.abs(v) < 0.05 ? '' : v > 0 ? ' up' : ' down');
    return `<div class="de-breakdown">`
      + `<span>明度<b class="${cls(res.dL)}">${sign(res.dL)}</b></span>`
      + `<span>彩度<b class="${cls(res.dC)}">${sign(res.dC)}</b></span>`
      + `<span>色相<b>${Math.abs(res.dH).toFixed(1)}</b></span>`
      + `</div>`;
  }

  /* ---------------- 色环逐像素渲染（离屏缓存 + 查表） ---------------- */
  // 12-bit sRGB 编码查表，避免逐像素 Math.pow
  const LUT_N = 4096;
  const LUT = new Uint8Array(LUT_N + 1);
  for (let i = 0; i <= LUT_N; i++) LUT[i] = Math.round(255 * srgbCompand(i / LUT_N));
  const COS = new Float64Array(360);
  const SIN = new Float64Array(360);
  for (let i = 0; i < 360; i++) {
    const r = i * Math.PI / 180;
    COS[i] = Math.cos(r);
    SIN[i] = Math.sin(r);
  }

  /** 按当前明度 L 重建色环位图：屏幕角度 s → Lab 色相 (s + HUE_OFFSET)，半径 → 彩度比例 */
  function buildWheelCache(m, L) {
    const mc = new Float32Array(360);
    for (let i = 0; i < 360; i++) mc[i] = maxChroma(L, i);

    const img = m.cacheCtx.createImageData(WHEEL_SIZE, WHEEL_SIZE);
    const data = img.data;
    const fy = (L + 16) / 116;
    const fy3 = fy * fy * fy;
    const Y = fy3 > 0.008856 ? fy3 : (fy - 16 / 116) / 7.787;
    let idx = 0;

    for (let py = 0; py < WHEEL_SIZE; py++) {
      const dy = py + 0.5 - CY;
      for (let px = 0; px < WHEEL_SIZE; px++, idx += 4) {
        const dx = px + 0.5 - CX;
        const r = Math.sqrt(dx * dx + dy * dy);
        if (r > R + 0.5) continue;                       // 圆外保持透明

        let sdeg = Math.atan2(dy, dx) * 180 / Math.PI;
        if (sdeg < 0) sdeg += 360;
        const hi = Math.round(sdeg) % 360;
        const h = (hi + HUE_OFFSET) % 360;
        const C = Math.min(r / R, 1) * mc[h];
        const a = C * COS[h];
        const b = C * SIN[h];

        const fx = fy + a / 500;
        const fz = fy - b / 200;
        const fx3 = fx * fx * fx;
        const fz3 = fz * fz * fz;
        const X = 0.95047 * (fx3 > 0.008856 ? fx3 : (fx - 16 / 116) / 7.787);
        const Z = 1.08883 * (fz3 > 0.008856 ? fz3 : (fz - 16 / 116) / 7.787);

        const rl = LAB_INV[0][0] * X + LAB_INV[0][1] * Y + LAB_INV[0][2] * Z;
        const gl = LAB_INV[1][0] * X + LAB_INV[1][1] * Y + LAB_INV[1][2] * Z;
        const bl = LAB_INV[2][0] * X + LAB_INV[2][1] * Y + LAB_INV[2][2] * Z;

        data[idx] = LUT[Math.round(clamp(rl, 0, 1) * LUT_N)];
        data[idx + 1] = LUT[Math.round(clamp(gl, 0, 1) * LUT_N)];
        data[idx + 2] = LUT[Math.round(clamp(bl, 0, 1) * LUT_N)];
        data[idx + 3] = Math.round(clamp(R - r + 0.5, 0, 1) * 255);  // 边缘抗锯齿
      }
    }
    m.cacheCtx.putImageData(img, 0, 0);
    m.cacheL = L;
  }

  function drawWheel(p) {
    const m = models[p];
    if (!m || !m.ctx || !m.cacheCtx) return;
    const L = getP(p).L;
    if (m.cacheL === null || Math.abs(m.cacheL - L) > 0.02) buildWheelCache(m, L);

    const ctx = m.ctx;
    ctx.clearRect(0, 0, WHEEL_SIZE, WHEEL_SIZE);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(m.cache, 0, 0, WHEEL_SIZE, WHEEL_SIZE);

    // 外圈描边
    ctx.beginPath();
    ctx.arc(CX, CY, R + 0.75, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  // 明度连续拖动时，色环每帧最多重绘一次
  const raf = window.requestAnimationFrame
    ? window.requestAnimationFrame.bind(window)
    : fn => setTimeout(fn, 16);
  let wheelRaf = 0;
  const wheelDirty = { 1: false, 2: false };
  function scheduleWheel(p) {
    wheelDirty[p] = true;
    if (wheelRaf) return;
    wheelRaf = raf(() => {
      wheelRaf = 0;
      [1, 2].forEach(k => {
        if (wheelDirty[k]) { wheelDirty[k] = false; drawWheel(k); }
      });
    });
  }

  /* ---------------- 界面切换 ---------------- */
  function showGame() {
    hide('modeSelect', 'boSelect', 'ruleTip');
    show('gameContainer');
  }

  function backToModeSelect() {
    closeModal();
    show('modeSelect', 'ruleTip');
    hide('boSelect', 'gameContainer');
    resetGame();
  }

  function startSolo() {
    state.mode = 'solo';
    state.bo = 1;
    state.maxRounds = 999;
    showGame();
    initUI(1);
    tip('点击「开始」生成目标颜色');
    show('btnStart');
    hide('btnConfirm', 'btnNext');
    sfx.tap();
  }

  function startBattle(bo) {
    state.mode = 'battle';
    state.bo = bo;
    state.maxRounds = bo > 0 ? bo : 999;
    showGame();
    initUI(2);
    tip('双人 Battle 已就绪！点击「开始」生成目标颜色');
    show('btnStart');
    hide('btnConfirm', 'btnNext');
    sfx.tap();
  }

  bindBo(startBattle);

  /* ---------------- 初始化 ---------------- */
  function initUI(count) {
    hide('targetLabel', 'targetSwatch', 'playersArea', 'compareArea', 'roundInfo', 'scoreBoard');
    clearResult();
    setHTML('compareArea', '');
    setText('progressText', '');
    state.p1Score = 0;
    state.p2Score = 0;
    state.round = 0;
    state.roundActive = false;
    state.log = [];
    tracker.reset();
    setScores(0, 0);
    models[1] = null;
    models[2] = null;
    wheelDirty[1] = false;
    wheelDirty[2] = false;
    buildPlayers(count);
  }

  function resetGame() {
    state.round = 0;
    state.p1Score = 0;
    state.p2Score = 0;
    state.roundActive = false;
    state.log = [];
    setScores(0, 0);
  }

  /* ---------------- 玩家颜色读写 ---------------- */
  // 每个玩家的颜色存为 { L, f, h }：
  //   L 明度（0~100）、h 色相（Lab 色相角）、f 彩度比例（0~1，占该色相在 sRGB 中最大彩度的比例）
  // 用比例而非绝对彩度，是为了拖动明度条经过极暗 / 极亮端时不会把彩度永久压成 0，
  // 来回拖动可以还原出原来的鲜艳度。
  const getP = p => (p === 1 ? state.p1 : state.p2);

  function setColor(p, L, f, h) {
    const s = getP(p);
    s.L = clamp(L, 0, 100);
    s.h = ((h % 360) + 360) % 360;
    s.f = clamp(f, 0, 1);
  }

  const chromaOf = s => s.f * maxChroma(s.L, s.h);

  const playerRgb = p => {
    const s = getP(p);
    return lchToRgb(s.L, chromaOf(s), s.h);
  };

  function randomStart(p) {
    const L = 40 + Math.random() * 38;                  // 40~78
    const h = Math.random() * 360;
    const f = 0.35 + Math.random() * 0.5;               // 该色相最大彩度的 35%~85%
    setColor(p, L, f, h);
  }

  /**
   * 目标色：在 LCh 空间采样（明度适中、彩度不低于该色相最大值的 35%，
   * 避开过灰、过暗的难色），并尽量远离两位玩家的初始色，避免「开局就蒙对」
   */
  function pickTarget() {
    const starts = [playerRgb(1), playerRgb(2)];
    let best = null;
    let bestMin = -1;
    for (let i = 0; i < 16; i++) {
      const L = 32 + Math.random() * 50;                // 32~82
      const h = Math.random() * 360;
      const C = (0.35 + Math.random() * 0.6) * maxChroma(L, h);
      const rgb = lchToRgb(L, C, h);
      let minD = Infinity;
      starts.forEach(s => {
        const d = deltaE(rgb, s).dE;
        if (d < minD) minD = d;
      });
      if (minD > bestMin) { bestMin = minD; best = rgb; }
      if (minD >= 12) break;
    }
    return best || lchToRgb(62, 45, 40);
  }

  function initWheel(p) {
    const canvas = el(`wheel_p${p}`);
    models[p] = null;
    if (!canvas || !canvas.getContext) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const ratio = dpr();
    canvas.width = Math.round(WHEEL_SIZE * ratio);
    canvas.height = Math.round(WHEEL_SIZE * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);

    const cache = document.createElement('canvas');
    cache.width = WHEEL_SIZE;
    cache.height = WHEEL_SIZE;
    const cacheCtx = cache.getContext ? cache.getContext('2d') : null;
    if (!cacheCtx || !cacheCtx.createImageData) return;

    models[p] = { canvas, ctx, cache, cacheCtx, cacheL: null };
  }

  function buildPlayers(count) {
    const area = el('playersArea');
    if (!area) return;
    area.innerHTML = '';

    for (let i = 0; i < count; i++) {
      const p = i + 1;
      const cls = p === 1 ? 'p1' : 'p2';
      const wrap = document.createElement('div');
      wrap.className = 'player-panel';
      wrap.innerHTML = `
        <div class="player-name ${cls}">${count === 1 ? '🌈 你的调色盘' : `玩家 ${p}`}</div>
        <div class="color-preview" id="preview_p${p}"></div>
        <div class="picker-wrap">
          <div class="wheel-wrap">
            <canvas class="color-wheel" id="wheel_p${p}" tabindex="0" role="slider"
                    aria-label="色环：角度选色相，离圆心距离选彩度（方向键微调）"></canvas>
            <div class="wheel-thumb" id="wheelThumb_p${p}"></div>
          </div>
          <div class="light-bar" id="lightBar_p${p}" tabindex="0" role="slider"
               aria-label="明度（方向键微调）" aria-valuemin="0" aria-valuemax="100">
            <div class="light-thumb" id="lightThumb_p${p}"></div>
          </div>
          <div class="hue-label" id="hueLabel_p${p}">L 62 · C 40 · H 40°</div>
        </div>`;
      area.appendChild(wrap);
      initWheel(p);
      bindPicker(p);
      updatePreview(p);
    }
  }

  function updatePreview(p) {
    const s = getP(p);
    const mc = maxChroma(s.L, s.h);
    const C = s.f * mc;
    const rgb = lchToRgb(s.L, C, s.h);
    css(`preview_p${p}`, 'backgroundColor', rgbToHex(rgb[0], rgb[1], rgb[2]));
    setText(`hueLabel_p${p}`, `L ${Math.round(s.L)} · C ${Math.round(C)} · H ${Math.round(s.h)}°`);

    // 色环手柄：角度 = 色相，半径 = 彩度比例
    const frac = mc > 0.5 ? clamp(s.f, 0, 1) : 0;
    const hr = (s.h - HUE_OFFSET) * Math.PI / 180;
    const thumb = el(`wheelThumb_p${p}`);
    if (thumb) {
      thumb.style.left = ((CX + Math.cos(hr) * R * frac) / WHEEL_SIZE * 100) + '%';
      thumb.style.top = ((CY + Math.sin(hr) * R * frac) / WHEEL_SIZE * 100) + '%';
    }

    // 明度条：按当前色相与彩度比例，取 0~100 明度的实际颜色做渐变
    const bar = el(`lightBar_p${p}`);
    if (bar) {
      const stops = [];
      for (let i = 0; i <= 10; i++) {
        const L = i * 10;
        const c = lchToRgb(L, s.f * maxChroma(L, s.h), s.h);
        stops.push(`${rgbToHex(c[0], c[1], c[2])} ${i * 10}%`);
      }
      bar.style.background = `linear-gradient(to right, ${stops.join(', ')})`;
      bar.setAttribute('aria-valuenow', Math.round(s.L));
    }
    const lightThumb = el(`lightThumb_p${p}`);
    if (lightThumb) lightThumb.style.left = (s.L / 100 * 100) + '%';

    const wheel = el(`wheel_p${p}`);
    if (wheel) {
      wheel.setAttribute('aria-valuetext', `色相 ${Math.round(s.h)} 度，彩度 ${Math.round(C)}，明度 ${Math.round(s.L)}`);
    }

    scheduleWheel(p);
  }

  function bindPicker(p) {
    const wheel = el(`wheel_p${p}`);
    const bar = el(`lightBar_p${p}`);
    if (!wheel || !bar) return;

    const pickWheel = e => {
      const s = getP(p);
      const pt = localPoint(wheel, e, WHEEL_SIZE);
      const dx = pt.x - CX;
      const dy = pt.y - CY;
      const r = Math.hypot(dx, dy);
      if (r < 1) {
        setColor(p, s.L, 0, s.h);                       // 圆心：无彩色，保留色相
      } else {
        const sdeg = (Math.atan2(dy, dx) * 180 / Math.PI + 360) % 360;
        const h = (sdeg + HUE_OFFSET) % 360;
        setColor(p, s.L, clamp(r / R, 0, 1), h);
      }
      updatePreview(p);
    };
    const pickLight = e => {
      const rect = bar.getBoundingClientRect();
      const ratio = clamp((e.clientX - rect.left) / (rect.width || 1), 0, 1);
      const s = getP(p);
      setColor(p, ratio * 100, s.f, s.h);               // 明度变化时保留彩度比例
      updatePreview(p);
    };

    // 指针捕获：拖动时不会因移出元素而“断线”，也不会重复绑定 document 监听
    drag(wheel, {
      start: e => {
        if (!state.roundActive) return false;
        pickWheel(e);
        sfx.tick();
        return true;
      },
      move: pickWheel,
    });
    drag(bar, {
      start: e => {
        if (!state.roundActive) return false;
        pickLight(e);
        sfx.tick();
        return true;
      },
      move: pickLight,
    });

    // 键盘：色环 ← → 色相 ±1°、↑ ↓ 彩度 ±1；明度条 ← → / ↑ ↓ 明度 ±1（Shift ×5）
    on(wheel, 'keydown', e => {
      if (!state.roundActive) return;
      const step = e.shiftKey ? 5 : 1;
      const s = getP(p);
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        setColor(p, s.L, s.f, s.h + (e.key === 'ArrowRight' ? step : -step));
        updatePreview(p);
        sfx.tick();
      } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        // 彩度按绝对值 ±step，再换算回占最大彩度的比例
        const fStep = step / Math.max(maxChroma(s.L, s.h), 1);
        setColor(p, s.L, s.f + (e.key === 'ArrowUp' ? fStep : -fStep), s.h);
        updatePreview(p);
        sfx.tick();
      }
    });
    on(bar, 'keydown', e => {
      if (!state.roundActive) return;
      const step = e.shiftKey ? 5 : 1;
      const s = getP(p);
      let L = s.L;
      if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') L -= step;
      else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') L += step;
      else return;
      e.preventDefault();
      setColor(p, L, s.f, s.h);
      updatePreview(p);
      sfx.tick();
    });
  }

  function renderCompare(items) {
    setHTML('compareArea', items.map((it, i) =>
      `<div class="compare-item">
        <div class="compare-label">${it.label}</div>
        <div class="compare-swatch" id="cmpSw_${i}"></div>
        ${it.sub ? `<div class="compare-sub">${it.sub}</div>` : ''}
      </div>`).join(''));
    items.forEach((it, i) => css('cmpSw_' + i, 'backgroundColor', it.hex));
    show('compareArea');
  }

  /* ---------------- 回合流程 ---------------- */
  function startRound() {
    state.round++;
    randomStart(1);
    randomStart(2);
    const t = pickTarget();
    state.targetR = t[0];
    state.targetG = t[1];
    state.targetB = t[2];
    state.roundActive = true;

    show('targetLabel', 'targetSwatch', 'playersArea');
    css('targetSwatch', 'backgroundColor', rgbToHex(state.targetR, state.targetG, state.targetB));
    replayClass('targetSwatch', 'pop');
    hide('compareArea');
    setHTML('compareArea', '');
    clearResult();

    updatePreview(1);
    if (state.mode === 'battle') updatePreview(2);

    hide('btnStart', 'btnNext');
    show('btnConfirm');

    if (state.mode === 'solo') {
      tip('🌈 目标颜色已生成！在色环上选色相与彩度，再用明度条调整明暗');
      setText('progressText', `第 ${state.round} 回合`);
    } else {
      tip('🌈 目标颜色已生成！两名玩家分别调配，准备好后点「确定」');
      show('roundInfo', 'scoreBoard');
      setText('roundInfo', roundText(state.round, state.bo));
      setText('progressText', '');
    }
    sfx.press();
  }

  function confirmColor() {
    if (!state.roundActive) return;
    state.roundActive = false;
    buzz();
    sfx.lock();

    const rgb1 = playerRgb(1);
    const res1 = deltaE([state.targetR, state.targetG, state.targetB], rgb1);
    if (state.mode === 'solo') {
      handleSoloResult(res1, rgb1);
    } else {
      const rgb2 = playerRgb(2);
      const res2 = deltaE([state.targetR, state.targetG, state.targetB], rgb2);
      handleBattleResult(res1, res2, rgb1, rgb2);
    }
  }

  function nextRound() {
    if (state.mode === 'battle' && state.round >= state.maxRounds) { showBattleFinal(); return; }
    startRound();
  }

  function handleSoloResult(res, rgb) {
    const de = res.dE;
    const g0 = grade(GRADE, de);
    tracker.push(de, de <= 3);
    renderCompare([
      { label: '目标', hex: rgbToHex(state.targetR, state.targetG, state.targetB), sub: '' },
      { label: '你的', hex: rgbToHex(rgb[0], rgb[1], rgb[2]), sub: 'ΔE ' + de.toFixed(1) },
    ]);
    soloFeedback('ΔE ' + de.toFixed(1), de.toFixed(1), g0, breakdownHtml(res) + tracker.summary());
    hide('btnConfirm');
    show('btnNext');
    tip('点击「下一回合」继续挑战，或返回菜单结束游戏');
    sfx.grade(g0.label);
  }

  function handleBattleResult(res1, res2, rgb1, rgb2) {
    const d1 = res1.dE, d2 = res2.dE;
    let winner = 0;
    if (d1 < d2) { winner = 1; state.p1Score++; }
    else if (d2 < d1) { winner = 2; state.p2Score++; }
    state.log.push(winner);
    setScores(state.p1Score, state.p2Score);

    renderCompare([
      { label: '目标', hex: rgbToHex(state.targetR, state.targetG, state.targetB), sub: '' },
      { label: '玩家1', hex: rgbToHex(rgb1[0], rgb1[1], rgb1[2]), sub: 'ΔE ' + d1.toFixed(1) },
      { label: '玩家2', hex: rgbToHex(rgb2[0], rgb2[1], rgb2[2]), sub: 'ΔE ' + d2.toFixed(1) },
    ]);

    battleRound({
      p1: { text: `ΔE ${d1.toFixed(1)}`, color: diffClass(d1) },
      p2: { text: `ΔE ${d2.toFixed(1)}`, color: diffClass(d2) },
      winner,
      s1: state.p1Score,
      s2: state.p2Score,
      note: `🎯 目标色 ${rgbToHex(state.targetR, state.targetG, state.targetB)} · 按 CIEDE2000 色差评分`,
    });

    hide('btnConfirm');
    if (state.round >= state.maxRounds) {
      hide('btnNext');
      setTimeout(showBattleFinal, 900);
    } else {
      show('btnNext');
    }
    tip('点击「下一回合」继续比赛！');
    if (winner) sfx.win(); else sfx.tap();
  }

  function diffClass(d) { return d <= 3 ? 'text-green' : d <= 10 ? 'text-yellow' : 'text-red'; }

  function showBattleFinal() {
    finalModal(state.p1Score, state.p2Score, 'backToModeSelect()', state.log);
    hide('btnNext');
    show('btnStart');
  }

  // 窗口尺寸变化时校正手柄位置（百分比定位，这里只重绘色环）
  window.addEventListener('resize', () => {
    scheduleWheel(1);
    if (state.mode === 'battle') scheduleWheel(2);
  });

  /* ---------------- 对外暴露 ---------------- */
  window.startSolo = startSolo;
  window.backToModeSelect = backToModeSelect;
  window.startRound = startRound;
  window.confirmColor = confirmColor;
  window.nextRound = nextRound;
  window.closeModal = closeModal;
  window.showBoSelect = () => { hide('modeSelect'); show('boSelect'); };
})();
