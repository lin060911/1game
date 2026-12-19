/* =============================================================
 * 💧 水一把（V2）—— 用无刻度杯子接住目标水位
 * V2 升级：带起势的水流、波动液面 / 气泡 / 溢出飞溅粒子、
 *           水龙头与玻璃杯质感、键盘长按、揭晓读数、成绩追踪
 * ============================================================= */
(function () {
  'use strict';

  const {
    el, hide, show, setText, clamp, lerp, tip, closeModal, on,
    battleRound, soloFeedback, finalModal, bindBo, clearResult, roundText, setScores,
    prepCanvas, drag, loop, grade, buzz, bagInt, createTracker, sfx,
  } = window.G;

  /* ---------------- 配置 ---------------- */
  const GRADE = [
    [1, 'S+', 'text-skyblue'],
    [3, 'S', 'text-orange'],
    [5, 'A', 'text-purple'],
    [10, 'B', 'text-blue'],
    [20, 'C', 'text-red'],
  ];
  const W = 180;
  const H = 300;
  const RIM_Y = 46;          // 杯口
  const BOT_Y = 270;         // 杯底
  const CUP_L = 34;
  const CUP_R = 146;
  const CUP_RAD = 16;
  const IN_L = CUP_L + 4;
  const IN_R = CUP_R - 4;
  // 水位刻度与「杯体视觉高度」严格对齐：0% = 杯底线，100% = 杯口线
  // 这样任何百分比下，水面高度占整只杯子的比例恰好就是该百分比
  const IN_TOP = RIM_Y;
  const IN_BOT = BOT_Y;
  const IN_H = IN_BOT - IN_TOP;
  const MAX_PCT = 110;       // 允许溢出一点，最终按 100 封顶
  const FILL_SPEED = 24;     // 全速：每秒 24%
  const RAMP_TIME = 0.45;    // 起势时间：水流由 55% 渐增至全速
  const MIN_TARGET = 10;
  const MAX_TARGET = 95;

  const nextTarget = bagInt(MIN_TARGET, MAX_TARGET);
  const tracker = createTracker('water', { format: v => Number(v).toFixed(1) + '%' });

  const state = {
    mode: 'solo',
    bo: -1,
    round: 0,
    maxRounds: 999,
    targetPct: 0,
    p1Score: 0,
    p2Score: 0,
    roundActive: false,
    log: [],
  };

  const cups = { 1: null, 2: null };
  let pourSoundOn = false;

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
    tip('点击「开始」生成目标水位');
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
    tip('双人 Battle 已就绪！点击「开始」生成目标水位');
    show('btnStart');
    hide('btnConfirm', 'btnNext');
    sfx.tap();
  }

  bindBo(startBattle);

  /* ---------------- 初始化 ---------------- */
  function initUI(count) {
    hide('targetLabel', 'targetDisplay', 'cupsArea', 'roundInfo', 'scoreBoard');
    clearResult();
    setText('progressText', '');
    stopAll();
    [1, 2].forEach(p => { cups[p] = null; });
    state.p1Score = 0;
    state.p2Score = 0;
    state.round = 0;
    state.roundActive = false;
    state.log = [];
    tracker.reset();
    setScores(0, 0);
    buildCups(count);
  }

  function resetGame() {
    stopAll();
    state.round = 0;
    state.p1Score = 0;
    state.p2Score = 0;
    state.roundActive = false;
    state.log = [];
    setScores(0, 0);
  }

  function buildCups(count) {
    const area = el('cupsArea');
    if (!area) return;
    area.innerHTML = '';

    for (let i = 0; i < count; i++) {
      const p = i + 1;
      const wrap = document.createElement('div');
      wrap.className = 'cup-wrapper';
      const keyHint = count === 1 ? '或按住 <kbd>空格</kbd>' : `或按住 <kbd>${p === 1 ? 'F' : 'J'}</kbd>`;
      wrap.innerHTML = `
        <div class="cup-name ${p === 1 ? 'p1' : 'p2'}">${count === 1 ? '🥤 你的水杯' : `玩家 ${p}`}</div>
        <div class="canvas-container"><canvas id="canvas_p${p}" aria-label="玩家${p}水杯"></canvas></div>
        <div class="hold-hint">长按水杯 ${keyHint} 注水 ↑</div>`;
      area.appendChild(wrap);
      cups[p] = mountCup(`canvas_p${p}`, p);
    }
  }

  /* ---------------- 几何 / 物理辅助 ---------------- */
  const rawOf = p => (cups[p] ? cups[p].raw : 0);

  function cupPath(ctx, l, r, top, bot, rad) {
    ctx.beginPath();
    ctx.moveTo(l, top);
    ctx.lineTo(l, bot - rad);
    ctx.quadraticCurveTo(l, bot, l + rad, bot);
    ctx.lineTo(r - rad, bot);
    ctx.quadraticCurveTo(r, bot, r, bot - rad);
    ctx.lineTo(r, top);
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  const levelY = m => IN_BOT - (clamp(m.raw, 0, 100) / 100) * IN_H;
  const waveY = (m, x, lvl, amp) =>
    lvl + Math.sin(x * 0.085 + m.phase * 5.2) * amp + Math.sin(x * 0.19 - m.phase * 3.6) * amp * 0.45;

  function spawnBubble(m) {
    const lvl = levelY(m);
    const top = Math.max(lvl + 8, IN_TOP + 10);
    if (IN_BOT - 8 <= top) return;
    m.bubbles.push({
      x: lerp(IN_L + 8, IN_R - 8, Math.random()),
      y: lerp(top, IN_BOT - 8, Math.random()),
      r: 1 + Math.random() * 1.8,
      vy: 16 + Math.random() * 28,
      a: 0.18 + Math.random() * 0.24,
      seed: Math.random() * 6.28,
    });
  }

  function spawnDrop(m) {
    const side = Math.random() < 0.5 ? -1 : 1;
    m.drops.push({
      x: side < 0 ? CUP_L + 2 : CUP_R - 2,
      y: RIM_Y - 2,
      vx: side * (16 + Math.random() * 34),
      vy: -26 - Math.random() * 26,
      r: 1.4 + Math.random() * 1.6,
      life: 0.85,
    });
  }

  /* ---------------- 单杯挂载 + 交互 ---------------- */
  function mountCup(canvasId, p) {
    const canvas = el(canvasId);
    const ctx = prepCanvas(canvas, W, H);
    if (!canvas || !ctx) return null;

    const m = {
      p, canvas, ctx,
      raw: 0,
      holding: false,
      holdT: 0,
      phase: Math.random() * 10,
      ignite: 0,
      waveAmp: 0,
      revealed: false,
      bubbles: [],
      drops: [],
      loop: null,
    };

    m.loop = loop(dt => {
      tickCup(m, dt);
      drawCup(m);
      return false;
    }, { pauseOnHidden: true, onPause: () => setHold(p, false) });

    drag(canvas, {
      start: () => {
        if (!state.roundActive) return false;
        setHold(p, true);
        return true;
      },
      end: () => setHold(p, false),
    });

    drawCup(m);
    return m;
  }

  function tickCup(m, dt) {
    m.phase += dt;

    if (m.holding) {
      m.holdT += dt;
      // 起势：前 0.45s 由 55% 平滑升至全速，松手前需要预留一点提前量
      const ramp = 0.55 + 0.45 * Math.min(1, m.holdT / RAMP_TIME);
      m.raw = Math.min(MAX_PCT, m.raw + FILL_SPEED * ramp * dt);
      m.waveAmp = lerp(m.waveAmp, 3.6, 1 - Math.exp(-dt * 9));
      m.ignite = Math.min(1, m.ignite + dt * 8);

      if (Math.random() < dt * 22 && m.bubbles.length < 26) spawnBubble(m);
      if (m.raw > 99.5 && Math.random() < dt * 32 && m.drops.length < 24) spawnDrop(m);

      if (m.raw >= MAX_PCT) {
        buzz(14);
        setHold(m.p, false);
      }
    } else {
      m.holdT = 0;
      m.waveAmp *= Math.exp(-dt * 4.2);
      m.ignite = Math.max(0, m.ignite - dt * 9);
    }

    const lvl = levelY(m);
    for (let i = m.bubbles.length - 1; i >= 0; i--) {
      const b = m.bubbles[i];
      b.y -= b.vy * dt;
      b.x += Math.sin(m.phase * 3 + b.seed) * 9 * dt;
      if (b.y < lvl + 2) m.bubbles.splice(i, 1);
    }
    for (let i = m.drops.length - 1; i >= 0; i--) {
      const d = m.drops[i];
      d.vy += 430 * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.life -= dt;
      if (d.life <= 0 || d.y > H + 6) m.drops.splice(i, 1);
    }
  }

  function drawCup(m) {
    const ctx = m.ctx;
    const raw = clamp(m.raw, 0, MAX_PCT);
    const pct = clamp(raw, 0, 100);
    const lvl = IN_BOT - (pct / 100) * IN_H;
    ctx.clearRect(0, 0, W, H);

    /* 1. 杯底投影 */
    ctx.beginPath();
    ctx.ellipse(W / 2, BOT_Y + 8, 44, 4.5, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
    ctx.fill();

    /* 2. 玻璃杯壁反光（只保留贴边的窄高光，杯腔中部保持透明，
     *    避免整只杯子泛灰被误看成「水已经注到杯口」） */
    ctx.save();
    cupPath(ctx, CUP_L, CUP_R, RIM_Y, BOT_Y, CUP_RAD);
    ctx.clip();
    const glass = ctx.createLinearGradient(CUP_L, 0, CUP_R, 0);
    glass.addColorStop(0, 'rgba(255,255,255,0.16)');
    glass.addColorStop(0.035, 'rgba(255,255,255,0.05)');
    glass.addColorStop(0.11, 'rgba(255,255,255,0)');
    glass.addColorStop(0.88, 'rgba(255,255,255,0)');
    glass.addColorStop(0.955, 'rgba(255,255,255,0.04)');
    glass.addColorStop(1, 'rgba(255,255,255,0.12)');
    ctx.fillStyle = glass;
    ctx.fillRect(CUP_L, RIM_Y, CUP_R - CUP_L, BOT_Y - RIM_Y);
    ctx.restore();

    /* 3. 水体（裁剪在杯内壁） */
    if (pct > 0.15) {
      ctx.save();
      cupPath(ctx, IN_L, IN_R, IN_TOP, IN_BOT, CUP_RAD - 5);
      ctx.clip();

      const g = ctx.createLinearGradient(0, lvl, 0, IN_BOT);
      g.addColorStop(0, 'rgba(96, 232, 255, 0.58)');
      g.addColorStop(0.45, 'rgba(42, 168, 255, 0.64)');
      g.addColorStop(1, 'rgba(22, 92, 224, 0.82)');
      ctx.fillStyle = g;

      const amp = m.waveAmp;
      const STEPS = 18;
      ctx.beginPath();
      ctx.moveTo(IN_L, IN_BOT + 2);
      for (let i = 0; i <= STEPS; i++) {
        const x = IN_L + ((IN_R - IN_L) * i) / STEPS;
        ctx.lineTo(x, waveY(m, x, lvl, amp));
      }
      ctx.lineTo(IN_R, IN_BOT + 2);
      ctx.closePath();
      ctx.fill();

      // 水面高光
      ctx.beginPath();
      for (let i = 0; i <= STEPS; i++) {
        const x = IN_L + ((IN_R - IN_L) * i) / STEPS;
        const y = waveY(m, x, lvl, amp);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = 'rgba(196, 246, 255, 0.85)';
      ctx.lineWidth = 2;
      ctx.stroke();

      // 气泡
      for (let i = 0; i < m.bubbles.length; i++) {
        const b = m.bubbles[i];
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(214, 246, 255, ${b.a})`;
        ctx.fill();
      }

      // 柱面高光
      const hl = ctx.createLinearGradient(IN_L, 0, IN_R, 0);
      hl.addColorStop(0, 'rgba(255,255,255,0)');
      hl.addColorStop(0.14, 'rgba(255,255,255,0.22)');
      hl.addColorStop(0.28, 'rgba(255,255,255,0)');
      hl.addColorStop(0.82, 'rgba(255,255,255,0)');
      hl.addColorStop(0.92, 'rgba(255,255,255,0.12)');
      hl.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = hl;
      ctx.fillRect(IN_L, lvl, IN_R - IN_L, IN_BOT - lvl + 2);

      // 满杯时的液面亮闪
      if (raw >= 99.5) {
        ctx.fillStyle = `rgba(255,255,255,${0.07 + 0.05 * Math.sin(m.phase * 10)})`;
        ctx.fillRect(IN_L, IN_TOP - 4, IN_R - IN_L, IN_BOT - IN_TOP + 8);
      }
      ctx.restore();

      // 液面椭圆（水面平静时可见）
      if (pct > 1 && m.waveAmp < 0.9) {
        ctx.beginPath();
        ctx.ellipse(W / 2, lvl, (IN_R - IN_L) / 2 - 2, 3, 0, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(190, 242, 255, 0.16)';
        ctx.fill();
      }
    }

    /* 4. 水龙头 + 水流 */
    drawFaucet(ctx, m, lvl);

    /* 5. 杯身轮廓 */
    cupPath(ctx, CUP_L, CUP_R, RIM_Y, BOT_Y, CUP_RAD);
    ctx.strokeStyle = 'rgba(236, 244, 255, 0.62)';
    ctx.lineWidth = 2.6;
    ctx.lineJoin = 'round';
    ctx.stroke();

    // 杯口椭圆
    ctx.beginPath();
    ctx.ellipse(W / 2, RIM_Y, (CUP_R - CUP_L) / 2, 5.5, 0, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.46)';
    ctx.lineWidth = 1.8;
    ctx.stroke();

    // 玻璃反光
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(CUP_L + 10, RIM_Y + 20);
    ctx.lineTo(CUP_L + 10, BOT_Y - 44);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(CUP_L + 17, RIM_Y + 28);
    ctx.lineTo(CUP_L + 17, RIM_Y + 54);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.15)';
    ctx.lineWidth = 2;
    ctx.stroke();

    /* 6. 溢出飞溅 */
    for (let i = 0; i < m.drops.length; i++) {
      const d = m.drops[i];
      ctx.beginPath();
      ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(120, 220, 255, ${clamp(d.life, 0, 1) * 0.75})`;
      ctx.fill();
    }

    /* 7. 揭晓读数 */
    if (m.revealed) {
      ctx.font = '700 15px "Segoe UI", Roboto, "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = '#eef2f8';
      ctx.fillText(Math.round(pct) + '%', W / 2, H - 6);
    }
  }

  function drawFaucet(ctx, m, lvl) {
    const nx = W / 2;
    const bottomY = 24;

    // 金属出水口
    const mg = ctx.createLinearGradient(0, 6, 0, 24);
    mg.addColorStop(0, '#e8eef8');
    mg.addColorStop(0.55, '#a9b6c9');
    mg.addColorStop(1, '#6f7c91');
    ctx.fillStyle = mg;
    roundRect(ctx, nx - 30, 7, 60, 9, 4.5);
    ctx.fill();
    roundRect(ctx, nx - 8, 11, 16, bottomY - 11, 4);
    ctx.fill();
    ctx.strokeStyle = 'rgba(13, 15, 20, 0.35)';
    ctx.lineWidth = 1;
    roundRect(ctx, nx - 30, 7, 60, 9, 4.5);
    ctx.stroke();

    // 水流
    if (m.ignite > 0.02) {
      const endY = Math.max(lvl, bottomY + 2);
      const a = m.ignite;
      const wob = Math.sin(m.phase * 14) * 0.9;
      const mid = (endY - bottomY);
      ctx.beginPath();
      ctx.moveTo(nx - 1, bottomY);
      ctx.bezierCurveTo(nx - 2 + wob, bottomY + mid * 0.4, nx - 3 - wob, bottomY + mid * 0.75, nx - 2.6, endY);
      ctx.lineTo(nx + 2.6, endY);
      ctx.bezierCurveTo(nx + 3 + wob, bottomY + mid * 0.75, nx + 2 - wob, bottomY + mid * 0.4, nx + 1, bottomY);
      ctx.closePath();
      const sg = ctx.createLinearGradient(0, bottomY, 0, endY);
      sg.addColorStop(0, `rgba(214, 248, 255, ${0.9 * a})`);
      sg.addColorStop(1, `rgba(96, 208, 255, ${0.55 * a})`);
      ctx.fillStyle = sg;
      ctx.fill();

      // 落点涟漪
      ctx.beginPath();
      const rx = 5 + Math.abs(Math.sin(m.phase * 12)) * 3;
      ctx.ellipse(nx, endY, rx, 1.6, 0, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(210, 248, 255, ${0.55 * a})`;
      ctx.lineWidth = 1.2;
      ctx.stroke();
    } else {
      // 待机时出水口挂着的一滴小水珠
      const drip = (m.phase * 0.35) % 1;
      ctx.beginPath();
      ctx.arc(nx, bottomY + 2 + drip * 4, 1.8, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(170, 235, 255, ${0.65 - drip * 0.45})`;
      ctx.fill();
    }
  }

  /* ---------------- 注水控制 ---------------- */
  function setHold(p, onFlag) {
    const m = cups[p];
    if (!m) return;
    if (onFlag) {
      if (!state.roundActive || m.holding || m.raw >= MAX_PCT) return;
      m.holding = true;
      m.holdT = 0;
      m.loop.start();
      sfx.press();
    } else {
      if (!m.holding) return;
      m.holding = false;
      sfx.tap();
    }
    syncPour();
  }

  function syncPour() {
    const active = [cups[1], cups[2]].filter(c => c && c.holding);
    if (active.length) {
      if (!pourSoundOn) { sfx.pourStart(); pourSoundOn = true; }
      let top = 0;
      active.forEach(c => { if (c.raw > top) top = c.raw; });
      sfx.pourLevel(top);
    } else if (pourSoundOn) {
      sfx.pourStop();
      pourSoundOn = false;
    }
  }

  function stopAll() {
    [1, 2].forEach(p => {
      const m = cups[p];
      if (!m) return;
      m.holding = false;
      if (m.loop) m.loop.stop();
    });
    syncPour();
  }

  function startAll() {
    [1, 2].forEach(p => {
      const m = cups[p];
      if (m && m.loop) m.loop.start();
    });
  }

  /* ---------------- 模拟键盘长按 ---------------- */
  function keyToPlayer(e) {
    if (state.mode === 'solo') return e.code === 'Space' ? 1 : 0;
    if (e.code === 'KeyF') return 1;
    if (e.code === 'KeyJ') return 2;
    return 0;
  }

  on(document, 'keydown', e => {
    if (e.repeat || !state.roundActive) return;
    const p = keyToPlayer(e);
    if (!p) return;
    e.preventDefault();
    setHold(p, true);
  });
  on(document, 'keyup', e => {
    const p = keyToPlayer(e);
    if (p) setHold(p, false);
  });
  on(window, 'blur', () => {
    setHold(1, false);
    setHold(2, false);
  });

  /* ---------------- 回合流程 ---------------- */
  function startRound() {
    state.round++;
    state.targetPct = nextTarget();
    state.roundActive = true;

    [1, 2].forEach(p => {
      const m = cups[p];
      if (!m) return;
      m.raw = 0;
      m.holding = false;
      m.holdT = 0;
      m.ignite = 0;
      m.waveAmp = 0;
      m.revealed = false;
      m.bubbles.length = 0;
      m.drops.length = 0;
    });
    syncPour();

    show('targetLabel', 'targetDisplay', 'cupsArea');
    setText('targetDisplay', state.targetPct + '%');
    hide('btnStart', 'btnNext');
    show('btnConfirm');
    clearResult();
    startAll();

    if (state.mode === 'solo') {
      tip('💧 目标已生成！长按水杯注水，松手锁定，尽量接近目标');
      setText('progressText', `第 ${state.round} 回合`);
    } else {
      tip('💧 目标已生成！两名玩家分别长按各自杯子注水，准备好后点「确定」');
      show('roundInfo', 'scoreBoard');
      setText('roundInfo', roundText(state.round, state.bo));
      setText('progressText', '');
    }
    sfx.press();
  }

  function confirmWater() {
    if (!state.roundActive) return;
    state.roundActive = false;
    stopAll();
    buzz();
    sfx.lock();

    // 结算口径：取整后的百分比（成绩与杯底读数都用它）
    const p1 = Math.round(clamp(rawOf(1), 0, 100));
    const p2 = Math.round(clamp(rawOf(2), 0, 100));
    const d1 = Math.abs(p1 - state.targetPct);

    // 揭晓真实读数：把水位吸附到结算用的整数百分比上，
    // 让锁定的水面高度、杯底读数、成绩文字三者完全一致
    [1, 2].forEach(p => {
      const m = cups[p];
      if (!m) return;
      m.raw = p === 1 ? p1 : p2;
      m.revealed = true;
      drawCup(m);
    });

    if (state.mode === 'solo') {
      handleSoloResult(p1, d1);
    } else {
      handleBattleResult(p1, p2, d1, Math.abs(p2 - state.targetPct));
    }
  }

  function nextRound() {
    if (state.mode === 'battle' && state.round >= state.maxRounds) { showBattleFinal(); return; }
    startRound();
  }

  function handleSoloResult(pct, diff) {
    const g = grade(GRADE, diff);
    tracker.push(diff, diff <= 3);   // S 及以上计为精英回合
    soloFeedback(pct + '%', diff.toFixed(1) + '%', g, tracker.summary());
    hide('btnConfirm');
    show('btnNext');
    tip('点击「下一回合」继续挑战，或返回菜单结束游戏');
    sfx.grade(g.label);
  }

  function handleBattleResult(v1, v2, d1, d2) {
    let winner = 0;
    if (d1 < d2) { winner = 1; state.p1Score++; }
    else if (d2 < d1) { winner = 2; state.p2Score++; }
    state.log.push(winner);
    setScores(state.p1Score, state.p2Score);

    battleRound({
      p1: { text: `${v1}%<span class="text-gray">（误差 ${d1.toFixed(1)}%）</span>`, color: diffClass(d1) },
      p2: { text: `${v2}%<span class="text-gray">（误差 ${d2.toFixed(1)}%）</span>`, color: diffClass(d2) },
      winner,
      s1: state.p1Score,
      s2: state.p2Score,
      note: `🎯 目标水位 ${state.targetPct}%`,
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

  /* ---------------- 对外暴露（供 HTML onclick 使用） ---------------- */
  window.startSolo = startSolo;
  window.backToModeSelect = backToModeSelect;
  window.startRound = startRound;
  window.confirmWater = confirmWater;
  window.nextRound = nextRound;
  window.closeModal = closeModal;
  window.showBoSelect = () => { hide('modeSelect'); show('boSelect'); };
})();
