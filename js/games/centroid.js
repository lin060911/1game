/* =============================================================
 * 📍 重一把（V1）—— 目测均匀密度多边形（可中空）的重心
 * 算法：极坐标星形多边形生成 + 内切圆安全约束的内孔 +
 *       带符号鞋带公式（复合多边形）精确求解均匀密度重心
 * 双人共享同一张图，单人可选困难模式（更多边数 + 可能中空）
 * ============================================================= */
(function () {
  'use strict';

  const G = window.G;
  const {
    el, hide, show, setText, setHTML, tip, closeModal, on,
    battleRound, soloFeedback, finalModal, bindBo, clearResult, roundText, setScores,
    prepCanvas, localPoint, grade, buzz, randInt, randFloat, createTracker, sfx,
  } = G;
  // 多边形几何与星形生成器来自公共层 geometry.js（与「分一把」共用）
  const {
    signedArea, signedMoment, compositeCentroid, pointInPolygon,
    distToSegment, minDistToBoundary, starPolygon,
  } = G.Geo;


  /* ---------------- 配置 ---------------- */
  const SIZE = 440;
  const CX = SIZE / 2;
  const CY = SIZE / 2;
  const OUTER_R = 168;

  const P1_COLOR = '#5b9cff';
  const P2_COLOR = '#35e39b';
  const SOLO_COLOR = '#8fd5ff';
  const GOLD = '#ffd45e';

  // 误差（像素）评级
  const GRADE = [
    [4, 'S+', 'text-skyblue'],
    [10, 'S', 'text-orange'],
    [18, 'A', 'text-purple'],
    [30, 'B', 'text-blue'],
    [50, 'C', 'text-red'],
  ];

  const fmtPx = v => Math.round(v) + 'px';
  const tracker = createTracker('centroid', { format: fmtPx });
  const hardTracker = createTracker('centroidHard', { format: fmtPx });

  const state = {
    mode: 'solo',
    hard: G.store.get('centroid.hard', false) === true,
    bo: -1,
    round: 0,
    maxRounds: 999,
    shape: null,
    pins: [null, null],      // 画布逻辑坐标 {x, y}
    activePlayer: 1,
    phase: 'menu',           // menu | placing | handing | revealed
    p1Score: 0,
    p2Score: 0,
    log: [],
  };

  // 普通 / 困难模式各自独立记录历史最佳
  const activeTracker = () => (state.hard ? hardTracker : tracker);

  /* =============================================================
   * 几何算法（重一把特有部分）
   * 基础几何与星形生成器见 js/geometry.js；这里只保留内孔生成、
   * 悬挂辅助边挑选与出题逻辑
   * ============================================================= */

  /** 在轮廓内找「最宽」的内切圆中心：深凹口会让画布中心不再是最宽敞的位置 */
  function bestHoleCenter(outer, o) {
    let best = { p: { x: o.x, y: o.y }, d: minDistToBoundary(outer, o) };
    for (let dy = -96; dy <= 96; dy += 12) {
      for (let dx = -96; dx <= 96; dx += 12) {
        const p = { x: o.x + dx, y: o.y + dy };
        if (!pointInPolygon(p, outer)) continue;
        const d = minDistToBoundary(outer, p);
        if (d > best.d) best = { p, d };
      }
    }
    return best;
  }

  /** 生成完全位于 outer 内部的星形内孔（至少 3 条边） */
  function generateHole(outer, center, inR) {
    if (inR < 44) return null;               // 外轮廓太瘦，不强行开孔
    const holeN = randInt(3, 6);             // 需求：至少 3 条边
    const holeR = inR * randFloat(0.42, 0.60);
    const maxOffset = inR * 0.10;
    const offAng = randFloat(0, Math.PI * 2);
    const offDist = randFloat(0, maxOffset);
    const hc = {
      x: center.x + offDist * Math.cos(offAng),
      y: center.y - offDist * Math.sin(offAng),
    };

    let best = null;
    for (let attempt = 0; attempt < 24; attempt++) {
      const hole = starPolygon(hc.x, hc.y, holeN, holeR * 0.58, holeR, { contrast: false });
      // 内孔取负号面积，供复合重心做减法
      if (signedArea(hole) > 0) hole.reverse();
      if (Math.abs(signedArea(hole)) < 420) continue;

      // 严格校验：全部顶点与全部边中点都在以内切圆为界的圆盘内，且在外轮廓内部
      let ok = true;
      for (let i = 0; i < hole.length; i++) {
        const a = hole[i], b = hole[(i + 1) % hole.length];
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        for (const p of [a, mid]) {
          if (Math.hypot(p.x - center.x, p.y - center.y) >= inR * 0.95 ||
              !pointInPolygon(p, outer)) { ok = false; break; }
        }
        if (!ok) break;
      }
      if (ok) { best = hole; break; }
    }
    return best;
  }

  /** 边显著性：边长 + 两端点半径落差（连接阳角与阴角的边最醒目）+ 离中心距离 */
  function edgeScore(poly, i, o) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const ra = Math.hypot(a.x - o.x, a.y - o.y);
    const rb = Math.hypot(b.x - o.x, b.y - o.y);
    return len * 0.55 + Math.abs(ra - rb) * 1.2 + Math.hypot(mid.x - o.x, mid.y - o.y) * 0.25;
  }

  /** 挑选两条最明显、且不相邻/方向差异大的边，用于结算辅助线 */
  function pickAuxEdges(poly, o) {
    const n = poly.length;
    const ranked = Array.from({ length: n }, (_, i) => ({ i, s: edgeScore(poly, i, o) }))
      .sort((a, b) => b.s - a.s);
    const adjacent = (i, j) => { const d = Math.abs(i - j); return d <= 1 || d >= n - 1; };
    const dir = i => {
      const a = poly[i], b = poly[(i + 1) % n];
      return Math.atan2(b.y - a.y, b.x - a.x);
    };
    const gap = (i, j) => {
      const d = Math.abs(dir(i) - dir(j)) % Math.PI;
      return Math.min(d, Math.PI - d);
    };
    const first = ranked[0].i;
    let second = ranked.find(r => r.i !== first && !adjacent(first, r.i) && gap(first, r.i) >= 0.55);
    if (!second) second = ranked.find(r => r.i !== first && !adjacent(first, r.i));
    if (!second) second = ranked.find(r => r.i !== first);
    return [first, second.i].map(i => {
      const a = poly[i], b = poly[(i + 1) % n];
      return { a, b, mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
    });
  }

  /** 生成一回合图形，返回外轮廓、可选内孔、真实重心与结算辅助线 */
  function generateShape(hard) {
    const o = { x: CX, y: CY };
    const count = hard ? randInt(10, 16) : randInt(5, 8);
    const outer = starPolygon(CX, CY, count, OUTER_R * 0.58, OUTER_R * 0.82);

    let hole = null;
    if (hard && Math.random() < 0.68) {
      const spot = bestHoleCenter(outer, o);
      hole = generateHole(outer, spot.p, spot.d);
    }
    const centroid = compositeCentroid(outer, hole);
    const auxEdges = pickAuxEdges(outer, o);

    return { outer, hole, centroid, auxEdges, edges: count, hard: !!hard, hollow: !!hole };
  }

  /* =============================================================
   * 界面切换
   * ============================================================= */
  function showGame() {
    hide('modeSelect', 'boSelect', 'ruleTip');
    show('gameContainer');
  }

  function backToModeSelect() {
    closeModal();
    show('modeSelect', 'ruleTip');
    hide('boSelect', 'gameContainer', 'hardBar', 'stageWrap');
    resetGame();
  }

  function startSolo() {
    state.mode = 'solo';
    state.bo = 1;
    state.maxRounds = 999;
    showGame();
    initUI(1);
    show('hardBar');
    syncHardUI();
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
    hide('hardBar');
    tip('双人 Battle 已就绪！两人共用同一张图，轮流目测重心');
    show('btnStart');
    hide('btnConfirm', 'btnNext');
    sfx.tap();
  }

  bindBo(startBattle);

  function initUI(count) {
    hide('stageWrap', 'roundInfo', 'scoreBoard');
    clearResult();
    setText('progressText', '');
    state.p1Score = 0;
    state.p2Score = 0;
    state.round = 0;
    state.pins = [null, null];
    state.phase = 'menu';
    state.log = [];
    tracker.reset();
    hardTracker.reset();
    setScores(0, 0);
    buildLegend(count);
  }

  function resetGame() {
    state.round = 0;
    state.p1Score = 0;
    state.p2Score = 0;
    state.pins = [null, null];
    state.phase = 'menu';
    state.log = [];
    setScores(0, 0);
  }

  function syncHardUI() {
    const cb = el('hardCheck');
    if (cb) cb.checked = state.hard;
    const meta = el('shapeMeta');
    if (meta) {
      if (state.shape) {
        meta.textContent = `${state.shape.edges} 边 · ${state.shape.hollow ? '中空 🕳️' : '实心'}`;
        meta.classList.toggle('is-hard', state.hard);
      } else {
        meta.textContent = state.hard ? '困难模式 · 待生成' : '普通模式 · 待生成';
        meta.classList.toggle('is-hard', state.hard);
      }
    }
  }

  function buildLegend(count) {
    const node = el('canvasLegend');
    if (!node) return;
    if (count === 1) {
      node.innerHTML =
        `<span class="lg"><i style="background:${SOLO_COLOR}"></i>你的落点</span>` +
        `<span class="lg"><i style="background:${GOLD}"></i>真实重心</span>`;
    } else {
      node.innerHTML =
        `<span class="lg"><i style="background:${P1_COLOR}"></i>玩家1</span>` +
        `<span class="lg"><i style="background:${P2_COLOR}"></i>玩家2</span>` +
        `<span class="lg"><i style="background:${GOLD}"></i>真实重心</span>`;
    }
  }

  /* =============================================================
   * 画布绘制
   * ============================================================= */
  let drawStage = () => {};

  function mountStage() {
    const canvas = el('centroidCanvas');
    const ctx = prepCanvas(canvas, SIZE, SIZE);
    if (!canvas || !ctx) return;

    function tracePoly(poly) {
      ctx.moveTo(poly[0].x, poly[0].y);
      for (let i = 1; i < poly.length; i++) ctx.lineTo(poly[i].x, poly[i].y);
      ctx.closePath();
    }

    function traceShape() {
      const s = state.shape;
      if (!s) return;
      ctx.beginPath();
      tracePoly(s.outer);
      if (s.hole) tracePoly(s.hole);
    }

    function drawDot(p, color) {
      if (!p) return;
      ctx.save();
      // 小圆点：不加光晕、准星或圆环
      ctx.beginPath();
      ctx.arc(p.x, p.y, 3.6, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.strokeStyle = 'rgba(10, 14, 22, 0.85)';
      ctx.lineWidth = 1.1;
      ctx.stroke();
      ctx.restore();
    }

    /**
     * 统一标签避让排布：按优先级为所有文字寻找画布内不与任何已放置标签、
     * 任何圆点/挂钉相压叠的位置（含误差线法向候选）。
     */
    function drawLabels(labels, obstacles) {
      const FAMILY = getComputedStyle(document.body).fontFamily;
      const FONT = '600 10px ' + FAMILY;
      const PAD_X = 5, H = 16, GAP = 4, EDGE = 4;
      const placed = [];
      ctx.save();
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';

      const hitCircle = (r, o) => {
        const cx = Math.max(r.x, Math.min(o.x, r.x + r.w));
        const cy = Math.max(r.y, Math.min(o.y, r.y + r.h));
        return Math.hypot(cx - o.x, cy - o.y) < o.r + GAP;
      };
      const hitRect = (r, o) =>
        r.x < o.x + o.w + GAP && r.x + r.w + GAP > o.x &&
        r.y < o.y + o.h + GAP && r.y + r.h + GAP > o.y;

      for (const lb of labels) {
        ctx.font = lb.font || FONT;
        const w = ctx.measureText(lb.text).width + PAD_X * 2;
        const h = H;
        const a = lb.anchor;
        const radial = [];
        for (const d of [12, 24, 38, 54, 72]) {
          radial.push(
            { x: a.x - w / 2, y: a.y - d - h },
            { x: a.x - w / 2, y: a.y + d },
            { x: a.x - d - w, y: a.y - h / 2 },
            { x: a.x + d, y: a.y - h / 2 },
            { x: a.x - d * 0.75 - w / 2, y: a.y - d * 0.75 - h },
            { x: a.x + d * 0.75 - w / 2, y: a.y - d * 0.75 - h },
            { x: a.x - d * 0.75 - w / 2, y: a.y + d * 0.75 },
            { x: a.x + d * 0.75 - w / 2, y: a.y + d * 0.75 },
          );
        }
        const extra = lb.extra ? lb.extra(w, h) : [];
        const cands = lb.preferExtra ? extra.concat(radial) : radial.concat(extra);
        let best = null, bestCost = Infinity;
        for (const c0 of cands) {
          const r = {
            x: Math.max(EDGE, Math.min(SIZE - EDGE - w, c0.x)),
            y: Math.max(EDGE, Math.min(SIZE - EDGE - h, c0.y)),
            w, h,
          };
          let cost = 0;
          for (const o of obstacles) if (hitCircle(r, o)) cost += 4;
          for (const p of placed) if (hitRect(r, p)) cost += 4;
          if (cost < bestCost) { bestCost = cost; best = r; if (cost === 0) break; }
        }
        placed.push(best);
        ctx.fillStyle = 'rgba(10, 14, 22, 0.84)';
        ctx.fillRect(best.x, best.y, w, h);
        ctx.fillStyle = lb.color;
        ctx.fillText(lb.text, best.x + PAD_X, best.y + h / 2);
      }
      ctx.restore();
    }

    /**
     * 结算辅助线（悬挂法 / 铅垂线）：
     * 把薄片挂在最明显两条边的中点，自由下垂至平衡时，重心必在悬挂点正下方。
     * 在图形自身坐标系中，从挂钉指向真实重心的线段即该次悬挂的铅垂线；
     * 两次悬挂的铅垂线相交于重心。线段只画到重心为止，不延长、不暗示对称轴或中线。
     */
    function drawAuxLines() {
      const s = state.shape;
      const c = s.centroid;
      const obstacles = [];
      ctx.save();
      (s.auxEdges || []).forEach(edge => {
        const { a, b, mid } = edge;
        // 悬挂点 → 真实重心（点划线，止于重心，不穿过；不高亮悬挂边）
        const dx = c.x - mid.x, dy = c.y - mid.y;
        const len = Math.hypot(dx, dy) || 1;
        const ux = dx / len, uy = dy / len;
        const stop = Math.max(0, len - 6);
        ctx.beginPath();
        ctx.setLineDash([9, 4, 2, 4]);
        ctx.moveTo(mid.x + ux * 6, mid.y + uy * 6);
        ctx.lineTo(mid.x + ux * stop, mid.y + uy * stop);
        ctx.strokeStyle = 'rgba(255, 212, 94, 0.62)';
        ctx.lineWidth = 1.3;
        ctx.stroke();
        ctx.setLineDash([]);

        // 挂钉：深色底 + 金色圆环 + 中心铆点 + 朝外的小钉杆
        const blen = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        const nx = (b.y - a.y) / blen, ny = -(b.x - a.x) / blen; // 外法线
        ctx.beginPath();
        ctx.moveTo(mid.x + nx * 5, mid.y + ny * 5);
        ctx.lineTo(mid.x + nx * 10, mid.y + ny * 10);
        ctx.strokeStyle = 'rgba(255, 212, 94, 0.72)';
        ctx.lineWidth = 1.4;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(mid.x + nx * 10, mid.y + ny * 10, 2, 0, Math.PI * 2);
        ctx.fillStyle = GOLD;
        ctx.fill();

        ctx.beginPath();
        ctx.arc(mid.x, mid.y, 4.8, 0, Math.PI * 2);
        ctx.fillStyle = '#141821';
        ctx.fill();
        ctx.strokeStyle = GOLD;
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(mid.x, mid.y, 1.8, 0, Math.PI * 2);
        ctx.fillStyle = GOLD;
        ctx.fill();
        obstacles.push({ x: mid.x, y: mid.y, r: 9 });
        obstacles.push({ x: mid.x + nx * 10, y: mid.y + ny * 10, r: 5 });
      });
      ctx.restore();
      return obstacles;
    }

    function drawErrorLine(p, color) {
      const c = state.shape.centroid;
      ctx.save();
      ctx.beginPath();
      ctx.setLineDash([5, 4]);
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(c.x, c.y);
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.8;
      ctx.stroke();
      ctx.restore();
    }

    function draw() {
      ctx.clearRect(0, 0, SIZE, SIZE);
      const s = state.shape;
      if (!s) return;

      // 舞台底框
      ctx.fillStyle = 'rgba(255, 255, 255, 0.018)';
      ctx.fillRect(0, 0, SIZE, SIZE);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
      ctx.lineWidth = 1;
      ctx.strokeRect(0.5, 0.5, SIZE - 1, SIZE - 1);

      // 图形填充（evenodd 自动挖空内孔）
      ctx.save();
      traceShape();
      ctx.clip('evenodd');
      const grad = ctx.createLinearGradient(0, 0, SIZE, SIZE);
      grad.addColorStop(0, s.hard ? 'rgba(207, 107, 255, 0.22)' : 'rgba(91, 156, 255, 0.22)');
      grad.addColorStop(1, s.hard ? 'rgba(91, 156, 255, 0.10)' : 'rgba(53, 227, 155, 0.10)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, SIZE, SIZE);

      // 均匀密度点阵：暗示材质密度处处相同
      ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
      for (let y = 12; y < SIZE; y += 15) {
        for (let x = 12; x < SIZE; x += 15) {
          ctx.beginPath();
          ctx.arc(x, y, 0.95, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();

      // 外轮廓
      ctx.save();
      ctx.beginPath();
      tracePoly(s.outer);
      ctx.strokeStyle = s.hard ? 'rgba(207, 155, 255, 0.92)' : 'rgba(180, 214, 255, 0.92)';
      ctx.lineWidth = 2.4;
      ctx.lineJoin = 'round';
      ctx.shadowColor = s.hard ? 'rgba(207, 107, 255, 0.45)' : 'rgba(91, 156, 255, 0.4)';
      ctx.shadowBlur = 14;
      ctx.stroke();
      ctx.restore();

      // 内孔轮廓
      if (s.hole) {
        ctx.save();
        ctx.beginPath();
        tracePoly(s.hole);
        ctx.strokeStyle = 'rgba(255, 212, 94, 0.55)';
        ctx.lineWidth = 2;
        ctx.lineJoin = 'round';
        ctx.setLineDash([5, 4]);
        ctx.stroke();
        ctx.restore();
      }

      // 落点、误差线与统一避让标签
      const labels = [];
      const obstacles = [];
      if (state.phase === 'revealed') {
        obstacles.push(...drawAuxLines());
        const c = s.centroid;
        drawDot(c, GOLD);
        obstacles.push({ x: c.x, y: c.y, r: 8 });
        labels.push({ text: '真实重心', color: GOLD, anchor: c });

        const count = state.mode === 'solo' ? 1 : 2;
        for (let p = 1; p <= count; p++) {
          const guess = state.pins[p - 1];
          if (!guess) continue;
          const color = state.mode === 'solo' ? SOLO_COLOR : (p === 1 ? P1_COLOR : P2_COLOR);
          drawErrorLine(guess, color);
          drawDot(guess, color);
          obstacles.push({ x: guess.x, y: guess.y, r: 8 });
          labels.push({
            text: state.mode === 'solo' ? '你的落点' : `P${p}`,
            color, anchor: guess,
          });

          const dx = c.x - guess.x, dy = c.y - guess.y, len = Math.hypot(dx, dy) || 1;
          const nx = -dy / len, ny = dx / len;
          const mid = { x: (guess.x + c.x) / 2, y: (guess.y + c.y) / 2 };
          labels.push({
            text: Math.round(len) + 'px',
            color, anchor: mid, preferExtra: true,
            font: '700 11px ' + getComputedStyle(document.body).fontFamily,
            extra: (w, h) => [1, -1].reduce((arr, sgn) => arr.concat(
              [13, 26].map(d => ({
                x: mid.x + nx * sgn * d - w / 2,
                y: mid.y + ny * sgn * d - h / 2,
              }))
            ), []),
          });
        }
      } else if (state.phase === 'placing' || state.phase === 'handing') {
        const p = state.pins[state.activePlayer - 1];
        if (p) {
          const color = state.mode === 'solo' ? SOLO_COLOR
            : (state.activePlayer === 1 ? P1_COLOR : P2_COLOR);
          drawDot(p, color);
          obstacles.push({ x: p.x, y: p.y, r: 8 });
          labels.push({
            text: state.mode === 'solo' ? '你的落点' : `P${state.activePlayer}`,
            color, anchor: p,
          });
        }
      }
      drawLabels(labels, obstacles);
    }

    /* 指针：点击直接落点，按住可拖动微调 */
    G.drag(canvas, {
      start: e => {
        if (state.phase !== 'placing' && state.phase !== 'handing') return false;
        const pos = localPoint(canvas, e, SIZE);
        state.pins[state.activePlayer - 1] = clampPoint(pos);
        draw();
        buzz(6);
        sfx.tick();
        return true;
      },
      move: e => {
        if (state.phase !== 'placing' && state.phase !== 'handing') return;
        const pos = localPoint(canvas, e, SIZE);
        state.pins[state.activePlayer - 1] = clampPoint(pos);
        draw();
      },
    });

    /* 键盘微调：方向键 ±2px，Shift ±10px；Enter 锁定 */
    on(canvas, 'keydown', e => {
      if (state.phase !== 'placing' && state.phase !== 'handing') return;
      if (e.key === 'Enter') {
        e.preventDefault();
        confirmGuess();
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
      const idx = state.activePlayer - 1;
      const cur = state.pins[idx] || { x: CX, y: CY };
      state.pins[idx] = clampPoint({ x: cur.x + dx, y: cur.y + dy });
      draw();
      sfx.tick();
    });

    drawStage = draw;
    draw();
  }

  function clampPoint(p) {
    return {
      x: G.clamp(p.x, 8, SIZE - 8),
      y: G.clamp(p.y, 8, SIZE - 8),
    };
  }

  /* =============================================================
   * 回合流程
   * ============================================================= */
  function startRound(keepRound) {
    if (!keepRound) state.round++;
    state.shape = generateShape(state.mode === 'solo' && state.hard);
    state.pins = [null, null];
    state.activePlayer = 1;
    state.phase = 'placing';

    show('stageWrap', 'btnConfirm');
    hide('btnStart', 'btnNext');
    clearResult();
    syncHardUI();
    drawStage();

    if (state.mode === 'solo') {
      setText('btnConfirm', '✓ 确定');
      setText('progressText', `第 ${state.round} 回合${state.hard ? ' · 🔥 困难' : ''}`);
      tip('目测图形的均匀密度重心，在图上点选（可拖动微调），然后点「确定」');
    } else {
      show('roundInfo', 'scoreBoard');
      setText('roundInfo', roundText(state.round, state.bo));
      setText('progressText', '');
      setText('btnConfirm', '✓ 玩家1 锁定');
      tip('🎯 图形已生成！玩家1 先在图上点选重心，可拖动微调后锁定');
    }
    sfx.press();
  }

  function confirmGuess() {
    if (state.phase !== 'placing' && state.phase !== 'handing') return;
    const idx = state.activePlayer - 1;
    if (!state.pins[idx]) {
      tip('请先在图形上点选你猜测的重心位置');
      buzz(30);
      sfx.miss();
      return;
    }
    buzz();
    sfx.lock();

    if (state.mode === 'battle' && state.activePlayer === 1) {
      // 交接给玩家2：隐藏玩家1的落点，保持公平（同一张图）
      state.activePlayer = 2;
      state.phase = 'handing';
      setText('btnConfirm', '✓ 玩家2 锁定');
      drawStage();
      tip('🔄 交给玩家2：同一张图，请点选你猜测的重心');
      sfx.tap();
      return;
    }

    // 结算
    state.phase = 'revealed';
    drawStage();
    const c = state.shape.centroid;
    const d1 = Math.hypot(state.pins[0].x - c.x, state.pins[0].y - c.y);
    const d2 = state.mode === 'solo' ? 0 : Math.hypot(state.pins[1].x - c.x, state.pins[1].y - c.y);
    if (state.mode === 'solo') handleSoloResult(d1);
    else handleBattleResult(d1, d2);
  }

  function nextRound() {
    if (state.mode === 'battle' && state.round >= state.maxRounds) { showBattleFinal(); return; }
    startRound();
  }

  function handleSoloResult(diff) {
    const g = grade(GRADE, diff);
    const t = activeTracker();
    t.push(diff, diff <= 10);
    const pin = state.pins[0];
    const c = state.shape.centroid;
    const extra = `真实重心 (${Math.round(c.x)}, ${Math.round(c.y)}) · ${state.hard ? '🔥 困难模式' : '普通模式'}` +
      t.summary();
    soloFeedback(`(${Math.round(pin.x)}, ${Math.round(pin.y)})`, Math.round(diff) + 'px', g, extra);
    hide('btnConfirm');
    show('btnNext');
    tip(`📌 金色挂钉为悬挂点，两条铅垂线交于真实重心 · ${state.hard ? '🔥 困难模式 ' : ''}点击「下一回合」继续`);
    sfx.grade(g.label);
  }

  function handleBattleResult(d1, d2) {
    let winner = 0;
    if (d1 < d2) { winner = 1; state.p1Score++; }
    else if (d2 < d1) { winner = 2; state.p2Score++; }
    state.log.push(winner);
    setScores(state.p1Score, state.p2Score);

    battleRound({
      p1: { text: `误差 ${Math.round(d1)}px`, color: diffClass(d1) },
      p2: { text: `误差 ${Math.round(d2)}px`, color: diffClass(d2) },
      winner,
      s1: state.p1Score,
      s2: state.p2Score,
      note: '📌 金色挂钉为悬挂点，两条铅垂线交于真实重心；彩色虚线为双方到重心的误差',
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

  function diffClass(d) { return d <= 10 ? 'text-green' : d <= 30 ? 'text-yellow' : 'text-red'; }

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

  function onHardToggle() {
    const cb = el('hardCheck');
    state.hard = !!(cb && cb.checked);
    G.store.set('centroid.hard', state.hard);
    if (state.mode !== 'solo') return;
    sfx.tap();
    if (state.phase === 'menu' || state.phase === 'placing') {
      // 切换难度后立即换一张对应难度的图，所见即所得
      startRound(true);
      tip(state.hard
        ? '🔥 困难模式：更多边数，且可能中空；请重新目测重心'
        : '已切回普通模式，重新生成图形');
    } else {
      syncHardUI();
      tip('难度已切换，将在下一回合生效');
    }
  }

  /* ---------------- 启动与暴露 ---------------- */
  mountStage();

  window.startSolo = startSolo;
  window.backToModeSelect = backToModeSelect;
  window.startRound = () => startRound(false);
  window.confirmGuess = confirmGuess;
  window.nextRound = nextRound;
  window.onHardToggle = onHardToggle;
  window.closeModal = closeModal;
  window.showBoSelect = () => { hide('modeSelect'); show('boSelect'); };

  // 供自动化校验使用
  window.CentroidGeo = {
    signedArea, signedMoment, compositeCentroid, pointInPolygon,
    distToSegment, minDistToBoundary, generateHole, generateShape,
    pickAuxEdges, edgeScore,
  };
})();
