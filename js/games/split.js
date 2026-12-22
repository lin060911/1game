/* =============================================================
 * 🪚 分一把（V1.1）—— 一刀把随机多边形切成面积最接近的两半
 * 题目：极坐标星形简单多边形（与「重一把」同源的视觉语言）
 * 操作：确定起点 / 终点（自动吸附到图形边缘），只沿两点之间的线段下刀；
 *       线段完全在图形内 → 一刀两半；中途穿出图形 → 会切出 3 块以上，振动拒绝
 * 单人：确认后播放锯片推进 + 两半分离的切割动画
 * 评分：偏差 = |小块占比 - 50%|（百分点），越小越好
 * 双人：共用同一张图，各自独立下刀，偏差更小者胜
 * ============================================================= */
(function () {
  'use strict';

  const G = window.G;
  const {
    el, hide, show, setText, setHTML, tip, closeModal, on,
    battleRound, soloFeedback, finalModal, bindBo, clearResult, roundText, setScores,
    prepCanvas, localPoint, grade, buzz, randInt, randFloat, createTracker, sfx, replayClass,
  } = G;
  // 多边形几何来自公共层 geometry.js（与「重一把」共用）
  const {
    signedArea, polygonCentroid, pointInPolygon, closestOnSegment,
    snapToBoundary, segmentCrossings, splitByChord, splitBySegment,
  } = G.Geo;
  // 分一把的星形多边形沿用自己更收敛的凸凹参数（默认值见 geometry.js）
  const SPLIT_STAR_OPTS = {
    jitter: 0.26, peakRange: [1.20, 1.32], valleyRange: [0.18, 0.27],
    nearValleyScale: 1.18, nearPeakScale: 0.78,
  };
  const starPolygon = (cx, cy, count, minR, maxR, opts) =>
    G.Geo.starPolygon(cx, cy, count, minR, maxR, Object.assign({}, SPLIT_STAR_OPTS, opts));


  /* ---------------- 配置 ---------------- */
  const SIZE = 440;
  const CX = SIZE / 2;
  const CY = SIZE / 2;
  const OUTER_R = 168;

  const P1_COLOR = '#5b9cff';
  const P2_COLOR = '#35e39b';
  const SOLO_COLOR = '#8fd5ff';
  const GOLD = '#ffd45e';
  const PIECE_A = 'rgba(91, 156, 255, 0.24)';
  const PIECE_B = 'rgba(53, 227, 155, 0.20)';

  // 偏差（百分点）评级
  const GRADE = [
    [1, 'S+', 'text-skyblue'],
    [2, 'S', 'text-orange'],
    [4, 'A', 'text-purple'],
    [8, 'B', 'text-blue'],
    [15, 'C', 'text-red'],
  ];

  const CUT_DURATION = 0.72; // 单人切割动画时长（秒）
  const fmtPct = v => Number(v).toFixed(1) + '%';
  const tracker = createTracker('split', { format: fmtPct });

  const state = {
    mode: 'solo',
    bo: -1,
    round: 0,
    maxRounds: 999,
    shape: null,          // { outer, area, edges }
    draft: { a: null, b: null, active: 'a' },
    cuts: [null, null],   // 每名玩家：{ a, b, parts, areas, percents, err }
    activePlayer: 1,
    phase: 'menu',        // menu | placing | handing | cutting | revealed
    cutAnim: null,        // { cut, t, lastTick }
    p1Score: 0,
    p2Score: 0,
    log: [],
    viewPlayer: 1,
  };

  let animLoop = null;

  /* =============================================================
   * 题目生成（分一把）
   * 星形多边形生成器与切割几何见 js/geometry.js
   * ============================================================= */

  function generateShape() {
    const count = randInt(5, 8);
    const outer = starPolygon(CX, CY, count, OUTER_R * 0.58, OUTER_R * 0.82);
    return { outer, area: Math.abs(signedArea(outer)), edges: count };
  }

  /* =============================================================
   * 界面切换
   * ============================================================= */
  function stopAnim() {
    if (animLoop) { animLoop.stop(); animLoop = null; }
    state.cutAnim = null;
  }

  function showGame() {
    hide('modeSelect', 'boSelect', 'ruleTip');
    show('gameContainer');
  }

  function backToModeSelect() {
    stopAnim();
    closeModal();
    show('modeSelect', 'ruleTip');
    hide('boSelect', 'gameContainer', 'stageWrap', 'viewTabs');
    resetGame();
  }

  function startSolo() {
    state.mode = 'solo';
    state.bo = 1;
    state.maxRounds = 999;
    showGame();
    initUI(1);
    tip('点击「开始」生成随机多边形');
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
    tip('双人 Battle 已就绪！两人共用同一张图，轮流下刀');
    show('btnStart');
    hide('btnConfirm', 'btnNext');
    sfx.tap();
  }

  bindBo(startBattle);

  function initUI(count) {
    stopAnim();
    hide('stageWrap', 'roundInfo', 'scoreBoard', 'viewTabs');
    clearResult();
    setText('progressText', '');
    state.p1Score = 0;
    state.p2Score = 0;
    state.round = 0;
    state.cuts = [null, null];
    state.phase = 'menu';
    state.log = [];
    state.viewPlayer = 1;
    tracker.reset();
    setScores(0, 0);
    buildLegend(count);
  }

  function resetGame() {
    stopAnim();
    state.round = 0;
    state.p1Score = 0;
    state.p2Score = 0;
    state.cuts = [null, null];
    state.phase = 'menu';
    state.log = [];
    setScores(0, 0);
  }

  function buildLegend(count) {
    const node = el('canvasLegend');
    if (!node) return;
    if (count === 1) {
      node.innerHTML =
        `<span class="lg"><i style="background:${SOLO_COLOR}"></i>你的切割线</span>` +
        `<span class="lg"><i style="background:${GOLD}"></i>起点 / 终点</span>`;
    } else {
      node.innerHTML =
        `<span class="lg"><i style="background:${P1_COLOR}"></i>玩家1 切割线</span>` +
        `<span class="lg"><i style="background:${P2_COLOR}"></i>玩家2 切割线</span>` +
        `<span class="lg"><i style="background:${GOLD}"></i>起点 / 终点</span>`;
    }
  }

  function cutColor(player) {
    if (state.mode === 'solo') return SOLO_COLOR;
    return player === 1 ? P1_COLOR : P2_COLOR;
  }

  function hexRgba(hex, alpha) {
    const h = hex.replace('#', '');
    const r = parseInt(h.slice(0, 2), 16);
    const g = parseInt(h.slice(2, 4), 16);
    const b = parseInt(h.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  /* =============================================================
   * 画布绘制
   * ============================================================= */
  let drawStage = () => {};

  function mountStage() {
    const canvas = el('splitCanvas');
    const ctx = prepCanvas(canvas, SIZE, SIZE);
    if (!canvas || !ctx) return;

    function tracePoly(poly) {
      if (!poly || poly.length < 2) return;
      ctx.moveTo(poly[0].x, poly[0].y);
      for (let i = 1; i < poly.length; i++) ctx.lineTo(poly[i].x, poly[i].y);
      ctx.closePath();
    }

    function drawStageFrame() {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.018)';
      ctx.fillRect(0, 0, SIZE, SIZE);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
      ctx.lineWidth = 1;
      ctx.strokeRect(0.5, 0.5, SIZE - 1, SIZE - 1);
    }

    /** 带点阵材质的单个多边形块，可按 (ox, oy) 位移，用于切割动画的分离效果 */
    function drawMaterialPiece(poly, ox, oy, grad0, grad1) {
      ctx.save();
      ctx.translate(ox, oy);
      ctx.beginPath();
      tracePoly(poly);
      ctx.save();
      ctx.clip();
      const grad = ctx.createLinearGradient(0, 0, SIZE, SIZE);
      grad.addColorStop(0, grad0);
      grad.addColorStop(1, grad1);
      ctx.fillStyle = grad;
      ctx.fillRect(-24, -24, SIZE + 48, SIZE + 48);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.13)';
      for (let y = 12; y < SIZE; y += 15) {
        for (let x = 12; x < SIZE; x += 15) {
          ctx.beginPath();
          ctx.arc(x, y, 0.9, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
      ctx.strokeStyle = 'rgba(180, 214, 255, 0.9)';
      ctx.lineWidth = 2.2;
      ctx.lineJoin = 'round';
      ctx.shadowColor = 'rgba(91, 156, 255, 0.32)';
      ctx.shadowBlur = 10;
      ctx.stroke();
      ctx.restore();
    }

    function drawShapeBase() {
      const s = state.shape;
      if (!s) return;
      drawStageFrame();
      // 图形填充 + 均匀点阵（与「重一把」完全一致的实心均匀材质）
      ctx.save();
      ctx.beginPath();
      tracePoly(s.outer);
      ctx.clip();
      const grad = ctx.createLinearGradient(0, 0, SIZE, SIZE);
      grad.addColorStop(0, 'rgba(91, 156, 255, 0.22)');
      grad.addColorStop(1, 'rgba(53, 227, 155, 0.10)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, SIZE, SIZE);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
      for (let y = 12; y < SIZE; y += 15) {
        for (let x = 12; x < SIZE; x += 15) {
          ctx.beginPath();
          ctx.arc(x, y, 0.95, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();

      // 轮廓
      ctx.save();
      ctx.beginPath();
      tracePoly(s.outer);
      ctx.strokeStyle = 'rgba(180, 214, 255, 0.92)';
      ctx.lineWidth = 2.4;
      ctx.lineJoin = 'round';
      ctx.shadowColor = 'rgba(91, 156, 255, 0.4)';
      ctx.shadowBlur = 14;
      ctx.stroke();
      ctx.restore();
    }

    function drawPieces(cut, ox, oy) {
      const dx = ox || 0, dy = oy || 0;
      ctx.save();
      [PIECE_A, PIECE_B].forEach((color, i) => {
        ctx.beginPath();
        ctx.translate(dx, dy);
        tracePoly(cut.parts[i]);
        ctx.fillStyle = color;
        ctx.fill();
        ctx.translate(-dx, -dy);
      });
      ctx.restore();
    }

    function drawCutLine(a, b, color, solid) {
      if (!a || !b) return;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.strokeStyle = hexRgba(color, 0.18);
      ctx.lineWidth = 8;
      ctx.lineCap = 'round';
      ctx.stroke();
      ctx.beginPath();
      ctx.setLineDash(solid ? [] : [8, 5]);
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.6;
      ctx.lineCap = 'round';
      ctx.stroke();
      ctx.restore();
    }

    function drawEndpoint(p, label, color) {
      if (!p) return;
      ctx.save();
      ctx.beginPath();
      ctx.arc(p.x, p.y, 7, 0, Math.PI * 2);
      ctx.fillStyle = '#141821';
      ctx.fill();
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(p.x, p.y, 2.2, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.font = '700 11px ' + getComputedStyle(document.body).fontFamily;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = color;
      ctx.fillText(label, p.x, p.y - 16);
      ctx.restore();
    }

    function drawPieceLabel(poly, text, ox, oy) {
      const c = polygonCentroid(poly);
      const font = '800 14px ' + getComputedStyle(document.body).fontFamily;
      ctx.save();
      ctx.font = font;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const w = ctx.measureText(text).width + 14;
      const lx = c.x + (ox || 0), ly = c.y + (oy || 0);
      ctx.fillStyle = 'rgba(10, 14, 22, 0.86)';
      ctx.fillRect(lx - w / 2, ly - 11, w, 22);
      ctx.fillStyle = '#eef2f8';
      ctx.fillText(text, lx, ly);
      ctx.restore();
    }

    /** 单人切割动画：锯片沿 A→B 推进，已切部分逐渐分离 + 火花 */
    function drawCutting() {
      const anim = state.cutAnim;
      if (!anim || !anim.cut) return;
      const cut = anim.cut;
      const p = G.clamp(anim.t, 0, 1);
      const A = cut.a, B = cut.b;
      const dx = B.x - A.x, dy = B.y - A.y;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len, ny = dx / len;
      const sep = G.easeOutCubic(p) * 8;
      const head = { x: A.x + dx * p, y: A.y + dy * p };

      drawStageFrame();
      drawMaterialPiece(cut.parts[0], -nx * sep, -ny * sep,
        'rgba(91, 156, 255, 0.26)', 'rgba(91, 156, 255, 0.10)');
      drawMaterialPiece(cut.parts[1], nx * sep, ny * sep,
        'rgba(53, 227, 155, 0.20)', 'rgba(53, 227, 155, 0.08)');

      // 已锯开的缝隙：从起点到锯片当前位置
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(A.x, A.y);
      ctx.lineTo(head.x, head.y);
      ctx.strokeStyle = GOLD;
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.shadowColor = GOLD;
      ctx.shadowBlur = 12;
      ctx.stroke();
      ctx.restore();

      // 锯片火花
      ctx.save();
      for (let i = 0; i < 7; i++) {
        const phase = (p * 24 + i * 0.91) % (Math.PI * 2);
        const r = 7 + (i % 3) * 4 + Math.sin(phase * 2) * 2;
        const sx = head.x + nx * Math.cos(phase) * r + (dx / len) * Math.sin(phase) * 5;
        const sy = head.y + ny * Math.cos(phase) * r + (dy / len) * Math.sin(phase) * 5;
        ctx.beginPath();
        ctx.arc(sx, sy, 1.1 + (i % 2) * 0.6, 0, Math.PI * 2);
        ctx.fillStyle = i % 2 ? GOLD : '#fff4c2';
        ctx.globalAlpha = 0.45 + 0.5 * Math.abs(Math.sin(phase));
        ctx.fill();
      }
      ctx.restore();

      // 锯片（沿切割方向旋转）
      ctx.save();
      ctx.translate(head.x, head.y);
      ctx.rotate(Math.atan2(dy, dx));
      ctx.fillStyle = '#9a6540';
      ctx.fillRect(-18, -3.2, 9, 6.4);
      ctx.fillStyle = '#eef2f8';
      ctx.fillRect(-9, -2.8, 22, 5);
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const x = -9 + i * 3.7;
        ctx.moveTo(x, 2.2); ctx.lineTo(x + 1.8, 6.4); ctx.lineTo(x + 3.7, 2.2);
      }
      ctx.fillStyle = '#cfd8e6';
      ctx.fill();
      ctx.restore();

      drawEndpoint(A, '起', GOLD);
      if (p > 0.72) {
        ctx.save();
        ctx.globalAlpha = G.clamp((p - 0.72) / 0.28, 0, 1);
        drawEndpoint(B, '终', SOLO_COLOR);
        drawPieceLabel(cut.parts[0], fmtPct(cut.percents[0]), -nx * sep, -ny * sep);
        drawPieceLabel(cut.parts[1], fmtPct(cut.percents[1]), nx * sep, ny * sep);
        ctx.restore();
      }
    }

    function draw() {
      ctx.clearRect(0, 0, SIZE, SIZE);
      if (!state.shape) return;

      if (state.phase === 'cutting') { drawCutting(); return; }

      drawShapeBase();

      if (state.phase === 'revealed') {
        // 双人：展示当前查看玩家的切法，另一位以虚线叠层对照
        if (state.mode === 'battle') {
          const other = state.viewPlayer === 1 ? 2 : 1;
          const otherCut = state.cuts[other - 1];
          const viewCut = state.cuts[state.viewPlayer - 1];
          if (viewCut) drawPieces(viewCut);
          if (otherCut) drawCutLine(otherCut.a, otherCut.b, cutColor(other), false);
          if (viewCut) {
            drawCutLine(viewCut.a, viewCut.b, cutColor(state.viewPlayer), true);
            drawEndpoint(viewCut.a, '起', GOLD);
            drawEndpoint(viewCut.b, '终', GOLD);
            viewCut.parts.forEach((part, i) => drawPieceLabel(part, fmtPct(viewCut.percents[i])));
          }
        } else {
          const cut = state.cuts[0];
          if (cut) {
            drawPieces(cut);
            drawCutLine(cut.a, cut.b, SOLO_COLOR, true);
            drawEndpoint(cut.a, '起', GOLD);
            drawEndpoint(cut.b, '终', GOLD);
            cut.parts.forEach((part, i) => drawPieceLabel(part, fmtPct(cut.percents[i])));
          }
        }
        return;
      }

      // placing / handing：只画当前玩家的草稿，交接时隐藏前一位的线保证公平
      const draft = state.draft;
      if (draft.a) {
        if (draft.b) drawCutLine(draft.a, draft.b, cutColor(state.activePlayer), false);
        drawEndpoint(draft.a, '起', GOLD);
        if (draft.b) drawEndpoint(draft.b, '终', cutColor(state.activePlayer));
      }
    }

    /* 指针：点选起点 / 终点，自动吸附到图形边缘；点住可拖动微调 */
    G.drag(canvas, {
      start: e => {
        if (state.phase !== 'placing' && state.phase !== 'handing') return false;
        canvas.focus();
        const pos = localPoint(canvas, e, SIZE);
        const d = state.draft;
        if (!d.a) { d.a = snapToBoundary(state.shape.outer, pos).point; d.active = 'a'; }
        else if (!d.b) { d.b = snapToBoundary(state.shape.outer, pos).point; d.active = 'b'; }
        else {
          const da = Math.hypot(pos.x - d.a.x, pos.y - d.a.y);
          const db = Math.hypot(pos.x - d.b.x, pos.y - d.b.y);
          if (da <= 22 && da <= db) { d.active = 'a'; d.a = snapToBoundary(state.shape.outer, pos).point; }
          else if (db <= 22) { d.active = 'b'; d.b = snapToBoundary(state.shape.outer, pos).point; }
          else { d.a = snapToBoundary(state.shape.outer, pos).point; d.b = null; d.active = 'b'; }
        }
        draw();
        buzz(6);
        sfx.tick();
        return true;
      },
      move: e => {
        if (state.phase !== 'placing' && state.phase !== 'handing') return;
        const pos = localPoint(canvas, e, SIZE);
        const d = state.draft;
        if (!d.a) return;
        const snapped = snapToBoundary(state.shape.outer, pos).point;
        if (d.active === 'a') d.a = snapped;
        else if (d.b) d.b = snapped;
        draw();
      },
    });

    /* 键盘：方向键沿边缘移动当前点（Shift 加速），Tab 切换起点 / 终点，Enter 确认 */
    on(canvas, 'keydown', e => {
      if (state.phase !== 'placing' && state.phase !== 'handing') return;
      if (e.key === 'Enter') { e.preventDefault(); confirmCut(); return; }
      if (e.key === 'Tab') {
        e.preventDefault();
        const d = state.draft;
        d.active = d.active === 'a' ? 'b' : 'a';
        sfx.tick();
        draw();
        return;
      }
      const step = e.shiftKey ? 10 : 2;
      let dx = 0, dy = 0;
      if (e.key === 'ArrowLeft') dx = -step;
      else if (e.key === 'ArrowRight') dx = step;
      else if (e.key === 'ArrowUp') dy = -step;
      else if (e.key === 'ArrowDown') dy = step;
      else return;
      e.preventDefault();
      const d = state.draft;
      const key = d.active;
      const cur = d[key] || { x: CX, y: CY };
      d[key] = snapToBoundary(state.shape.outer, { x: cur.x + dx, y: cur.y + dy }).point;
      draw();
      sfx.tick();
    });

    drawStage = draw;
    draw();
  }

  /* =============================================================
   * 回合流程
   * ============================================================= */
  function startRound(keepRound) {
    stopAnim();
    if (!keepRound) state.round++;
    state.shape = generateShape();
    state.draft = { a: null, b: null, active: 'a' };
    state.cuts = [null, null];
    state.activePlayer = 1;
    state.phase = 'placing';
    state.viewPlayer = 1;

    show('stageWrap', 'btnConfirm');
    hide('btnStart', 'btnNext', 'viewTabs');
    clearResult();
    drawStage();

    if (state.mode === 'solo') {
      setText('btnConfirm', '✓ 确定这一刀');
      setText('progressText', `第 ${state.round} 回合`);
      tip('依次在边上点选起点和终点，一分为二 越接近五五开越好！');
    } else {
      show('roundInfo', 'scoreBoard');
      setText('roundInfo', roundText(state.round, state.bo));
      setText('progressText', '');
      setText('btnConfirm', '✓ 玩家1 下刀');
      tip('越接近五五开越好！玩家1 先确定起点和终点');
    }
    sfx.press();
  }

  function confirmCut() {
    if (state.phase !== 'placing' && state.phase !== 'handing') return;
    const d = state.draft;
    if (!d.a || !d.b) {
      tip('请先在图形上点选起点和终点（按 Tab 可切换当前点）');
      buzz(30);
      sfx.miss();
      return;
    }

    const result = splitBySegment(state.shape.outer, d.a, d.b);
    if (!result.valid) {
      // 振动图形提示无法操作；不清空两点，方便继续调整
      replayClass('stageWrap', 'split-shake');
      buzz(70);
      sfx.miss();
      tip(result.reason === 'multi'
        ? '🚫 只能一分为二！请调整两点连线'
        : result.reason === 'short'
          ? '🚫 起点和终点不能重合，请拉开两点距离'
          : '🚫 两点之间的连线没有切开图形，请重新选点');
      return;
    }

    buzz();
    sfx.lock();
    const total = result.areas[0] + result.areas[1];
    const percents = [result.areas[0] / total * 100, result.areas[1] / total * 100];
    const err = Math.abs(Math.min(percents[0], percents[1]) - 50);
    state.cuts[state.activePlayer - 1] = {
      a: { x: d.a.x, y: d.a.y },
      b: { x: d.b.x, y: d.b.y },
      parts: result.parts,
      areas: result.areas,
      percents,
      err,
    };

    if (state.mode === 'battle' && state.activePlayer === 1) {
      // 交接给玩家2：隐藏玩家1的切割线，保持公平（同一张图）
      state.activePlayer = 2;
      state.phase = 'handing';
      state.draft = { a: null, b: null, active: 'a' };
      setText('btnConfirm', '✓ 玩家2 下刀');
      drawStage();
      tip('🔄 交给玩家2：同一张图，请确定你的起点和终点');
      sfx.tap();
      return;
    }

    if (state.mode === 'solo') {
      playSoloCut(state.cuts[0]);
      return;
    }

    state.phase = 'revealed';
    show('viewTabs');
    drawStage();
    handleBattleResult(state.cuts[0], state.cuts[1]);
  }

  /** 单人专属：锯片推进 + 两半分离的切割动画，结束后再结算 */
  function playSoloCut(cut) {
    stopAnim();
    state.phase = 'cutting';
    state.cutAnim = { cut, t: 0, lastTick: 0 };
    hide('btnConfirm', 'btnNext');
    tip('🪚 正在沿两点之间切开…');
    drawStage();

    animLoop = G.loop(dt => {
      const anim = state.cutAnim;
      if (!anim) return true;
      anim.t = Math.min(1, anim.t + dt / CUT_DURATION);
      if (anim.t - anim.lastTick > 0.09 && anim.t < 0.96) {
        anim.lastTick = anim.t;
        sfx.tick();
      }
      drawStage();
      if (anim.t >= 1) {
        animLoop = null;
        state.cutAnim = null;
        state.phase = 'revealed';
        drawStage();
        handleSoloResult(cut);
        return true;
      }
      return false;
    }).start();
  }

  function areaBars(cut) {
    const a = G.clamp(cut.percents[0], 0, 100);
    const b = 100 - a;
    return `<div class="split-bars">
      <div class="split-bar split-bar-a" style="width:${a}%">${a.toFixed(1)}%</div>
      <div class="split-bar split-bar-b" style="width:${b}%">${b.toFixed(1)}%</div>
      <div class="split-bar-mid" title="五五开 50%"></div>
    </div>`;
  }

  function handleSoloResult(cut) {
    const g = grade(GRADE, cut.err);
    tracker.push(cut.err, cut.err <= 2);
    const extra = `两块面积：${fmtPct(cut.percents[0])} / ${fmtPct(cut.percents[1])}`
      + areaBars(cut) + tracker.summary();
    soloFeedback(fmtPct(Math.min(cut.percents[0], cut.percents[1])) + ' 小块', fmtPct(cut.err), g, extra);
    hide('btnConfirm');
    show('btnNext');
    tip('✂️ 越接近五五开越好 · 点击「下一回合」继续');
    sfx.grade(g.label);
  }

  function handleBattleResult(c1, c2) {
    let winner = 0;
    if (c1.err < c2.err) { winner = 1; state.p1Score++; }
    else if (c2.err < c1.err) { winner = 2; state.p2Score++; }
    state.log.push(winner);
    setScores(state.p1Score, state.p2Score);

    battleRound({
      title: '🪚 本回合切割结果',
      p1: { text: `偏差 ${fmtPct(c1.err)}（${fmtPct(Math.min(c1.percents[0], c1.percents[1]))} 小块）`, color: diffClass(c1.err) },
      p2: { text: `偏差 ${fmtPct(c2.err)}（${fmtPct(Math.min(c2.percents[0], c2.percents[1]))} 小块）`, color: diffClass(c2.err) },
      winner,
      s1: state.p1Score,
      s2: state.p2Score,
      note: '用下方按钮切换查看两人的切法；虚线为另一位的切割线',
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

  function diffClass(d) { return d <= 2 ? 'text-green' : d <= 8 ? 'text-yellow' : 'text-red'; }

  function showBattleFinal() {
    finalModal(state.p1Score, state.p2Score, 'backToModeSelect()', state.log);
    hide('btnNext');
    show('btnStart');
    state.round = 0;
    state.p1Score = 0;
    state.p2Score = 0;
    state.log = [];
    setScores(0, 0);
  }

  function setViewPlayer(p) {
    if (state.phase !== 'revealed' || state.mode !== 'battle') return;
    state.viewPlayer = p === 2 ? 2 : 1;
    G.all('.view-tab').forEach(btn => {
      btn.classList.toggle('active', Number(btn.dataset.player) === state.viewPlayer);
    });
    drawStage();
    sfx.tap();
  }

  /* ---------------- 启动与暴露 ---------------- */
  mountStage();

  window.startSolo = startSolo;
  window.backToModeSelect = backToModeSelect;
  window.startRound = () => startRound(false);
  window.confirmCut = confirmCut;
  window.nextRound = () => {
    if (state.mode === 'battle' && state.round >= state.maxRounds) { showBattleFinal(); return; }
    startRound();
  };
  window.setViewPlayer = setViewPlayer;
  window.closeModal = closeModal;
  window.showBoSelect = () => { hide('modeSelect'); show('boSelect'); };

  // 供自动化校验使用
  window.SplitGeo = {
    signedArea, polygonCentroid, closestOnSegment, snapToBoundary, pointInPolygon,
    segmentCrossings, splitByChord, splitBySegment, starPolygon, generateShape,
  };
})();
