/* =============================================================
 * 来一把 1game · 几何算法（geometry）
 * 多边形面积 / 一阶矩 / 重心 / 点在多边形内 / 点到线段 / 弦切分
 * 以及「重一把」「分一把」共用的极坐标星形多边形生成器
 * 纯函数，无 DOM 依赖；依赖 core：clamp / randInt / randFloat
 * ============================================================= */
(function (global) {
  'use strict';
  const G = global.G = global.G || {};
  const { clamp, randInt, randFloat } = G;

  /** 带符号面积：正 = 数学逆时针（在画布 y 向下时为视觉顺时针） */
  function signedArea(poly) {
    let s = 0;
    for (let i = 0, n = poly.length; i < n; i++) {
      const a = poly[i], b = poly[(i + 1) % n];
      s += a.x * b.y - b.x * a.y;
    }
    return s / 2;
  }

  /** 带符号一阶矩 (Mx, My)，除以带符号面积即为该多边形重心 */
  function signedMoment(poly) {
    let mx = 0, my = 0;
    for (let i = 0, n = poly.length; i < n; i++) {
      const a = poly[i], b = poly[(i + 1) % n];
      const cross = a.x * b.y - b.x * a.y;
      mx += (a.x + b.x) * cross;
      my += (a.y + b.y) * cross;
    }
    return { x: mx / 6, y: my / 6 };
  }

  /** 多边形形心（用于摆放面积标签；退化时回退到首个顶点） */
  function polygonCentroid(poly) {
    const area = signedArea(poly);
    if (Math.abs(area) < 1e-9) return poly[0];
    const m = signedMoment(poly);
    return { x: m.x / area, y: m.y / area };
  }

  /** 复合多边形（外轮廓 + 反向内孔）的均匀密度重心 */
  function compositeCentroid(outer, hole) {
    const area = signedArea(outer) + (hole ? signedArea(hole) : 0);
    const m = signedMoment(outer);
    if (hole) {
      const mh = signedMoment(hole);
      m.x += mh.x;
      m.y += mh.y;
    }
    return { x: m.x / area, y: m.y / area, area: Math.abs(area) };
  }

  /** 点是否在简单多边形内部（射线法） */
  function pointInPolygon(p, poly) {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const a = poly[i], b = poly[j];
      if ((a.y > p.y) !== (b.y > p.y) &&
          p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) inside = !inside;
    }
    return inside;
  }

  /** 点到线段距离 */
  function distToSegment(p, a, b) {
    const dx = b.x - a.x, dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    let t = len2 > 0 ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2 : 0;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
  }

  /** 中心 O 到多边形边界的最短距离（星形多边形中关于 O 的内切圆半径） */
  function minDistToBoundary(poly, o) {
    let d = Infinity;
    for (let i = 0, n = poly.length; i < n; i++) {
      d = Math.min(d, distToSegment(o, poly[i], poly[(i + 1) % n]));
    }
    return d;
  }

  /** 点到线段的最近点 */
  function closestOnSegment(p, a, b) {
    const dx = b.x - a.x, dy = b.y - a.y;
    const l2 = dx * dx + dy * dy;
    const t = l2 > 1e-12 ? clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / l2, 0, 1) : 0;
    return { x: a.x + t * dx, y: a.y + t * dy, t };
  }

  /** 把点吸附到多边形边界上最近的位置 */
  function snapToBoundary(poly, p) {
    let best = null, bestD = Infinity;
    for (let i = 0, n = poly.length; i < n; i++) {
      const q = closestOnSegment(p, poly[i], poly[(i + 1) % n]);
      const d = Math.hypot(p.x - q.x, p.y - q.y);
      if (d < bestD) { bestD = d; best = { x: q.x, y: q.y, edge: i, t: q.t }; }
    }
    return { point: { x: best.x, y: best.y }, edge: best.edge, t: best.t, dist: bestD };
  }

  /** 开线段 (A, B) 与多边形边界的内部交点数（去重，不含端点） */
  function segmentCrossings(poly, A, B) {
    const dx = B.x - A.x, dy = B.y - A.y;
    const ts = [];
    for (let i = 0, n = poly.length; i < n; i++) {
      const P = poly[i], Q = poly[(i + 1) % n];
      const ex = Q.x - P.x, ey = Q.y - P.y;
      const den = dx * ey - dy * ex;
      if (Math.abs(den) < 1e-12) continue;
      const px = P.x - A.x, py = P.y - A.y;
      const t = (px * ey - py * ex) / den;
      const u = (px * dy - py * dx) / den;
      if (t > 1e-6 && t < 1 - 1e-6 && u >= -1e-6 && u <= 1 + 1e-6) ts.push(t);
    }
    ts.sort((a, b) => a - b);
    const unique = [];
    for (const t of ts) if (!unique.some(v => Math.abs(v - t) < 1e-5)) unique.push(t);
    return unique.length;
  }

  /** 沿弦 A→B 把多边形环拆成两块轮廓 */
  function splitByChord(poly, A, B, sA, sB) {
    const n = poly.length;
    const tagAt = s => (s.t <= 1e-6 ? { vertex: s.edge }
      : s.t >= 1 - 1e-6 ? { vertex: (s.edge + 1) % n }
        : { edge: s.edge, t: s.t, p: s.point });
    const infoA = tagAt(sA), infoB = tagAt(sB);
    const inserts = poly.map(() => []);
    if (infoA.edge != null) inserts[infoA.edge].push({ t: infoA.t, p: infoA.p, tag: 'A' });
    if (infoB.edge != null) inserts[infoB.edge].push({ t: infoB.t, p: infoB.p, tag: 'B' });

    const ring = [];
    let idxA = -1, idxB = -1;
    for (let i = 0; i < n; i++) {
      if (infoA.vertex === i) { idxA = ring.length; ring.push(poly[i]); }
      else if (infoB.vertex === i) { idxB = ring.length; ring.push(poly[i]); }
      else ring.push(poly[i]);
      const list = inserts[i].sort((x, y) => x.t - y.t);
      for (const it of list) {
        if (it.tag === 'A') idxA = ring.length;
        else idxB = ring.length;
        ring.push(it.p);
      }
    }
    if (idxA < 0 || idxB < 0 || idxA === idxB) return null;

    const p1 = [], p2 = [];
    for (let k = idxA; ; k = (k + 1) % ring.length) { p1.push(ring[k]); if (k === idxB) break; }
    for (let k = idxB; ; k = (k + 1) % ring.length) { p2.push(ring[k]); if (k === idxA) break; }
    return {
      parts: [p1, p2],
      areas: [Math.abs(signedArea(p1)), Math.abs(signedArea(p2))],
    };
  }

  /**
   * 判定并计算两点之间线段的一刀切割。
   * 返回 { valid, reason, crossings, parts, areas }；
   * crossings > 0 表示线段中途穿出边界（会切出 3 块以上），midpoint 在外表示未切到图形。
   */
  function splitBySegment(poly, A, B) {
    const dx = B.x - A.x, dy = B.y - A.y;
    if (Math.hypot(dx, dy) < 1e-4) return { valid: false, reason: 'short', crossings: 0 };
    const crossings = segmentCrossings(poly, A, B);
    if (crossings > 0) return { valid: false, reason: 'multi', crossings };
    const mid = { x: (A.x + B.x) / 2, y: (A.y + B.y) / 2 };
    if (!pointInPolygon(mid, poly)) return { valid: false, reason: 'outside', crossings };
    const split = splitByChord(poly, A, B, snapToBoundary(poly, A), snapToBoundary(poly, B));
    if (!split || split.parts.some(p => p.length < 3) || split.areas.some(a => a < 1e-3)) {
      return { valid: false, reason: 'degenerate', crossings };
    }
    return { valid: true, crossings, parts: split.parts, areas: split.areas };
  }

  /**
   * 生成星形简单多边形：角度排序保证不自交。
   * contrast=true（外轮廓）：显式分配尖锐阳角（高半径）与深凹阴角（低半径），
   *   并让相邻顶点反向配合，使凸凹对比强烈，远离「近圆」形态。
   * opts（均为可选，默认值即「重一把」外轮廓参数；「分一把」传入自己的微调值）：
   *   contrast / jitter / peakRange / valleyRange / nearValleyScale / nearPeakScale
   */
  function starPolygon(cx, cy, count, minR, maxR, opts) {
    const o = opts || {};
    const contrast = o.contrast !== false;
    const jitter = o.jitter == null ? 0.28 : o.jitter;
    const peakRange = o.peakRange || [1.20, 1.34];
    const valleyRange = o.valleyRange || [0.17, 0.26];
    const nearValleyScale = o.nearValleyScale == null ? 1.20 : o.nearValleyScale;
    const nearPeakScale = o.nearPeakScale == null ? 0.76 : o.nearPeakScale;

    const step = (Math.PI * 2) / count;
    const angles = [];
    for (let i = 0; i < count; i++) {
      angles.push(i * step + randFloat(-jitter, jitter) * step);
    }
    angles.sort((a, b) => a - b);

    const peaks = new Set(), valleys = new Set();
    if (contrast) {
      const peakN = count <= 6 ? randInt(2, 3) : randInt(Math.floor(count * 0.28), Math.floor(count * 0.42));
      const valleyN = count <= 6 ? randInt(1, 2) : randInt(Math.floor(count * 0.22), Math.floor(count * 0.34));
      const idx = Array.from({ length: count }, (_, i) => i);
      for (let i = idx.length - 1; i > 0; i--) {
        const j = randInt(0, i);
        const tmp = idx[i]; idx[i] = idx[j]; idx[j] = tmp;
      }
      const near = (a, set) => [...set].some(v => Math.abs(v - a) <= 1 || Math.abs(v - a) >= count - 1);
      for (const i of idx) {
        if (peaks.size < peakN && !near(i, valleys)) peaks.add(i);
      }
      for (const i of idx) {
        if (valleys.size < valleyN && !peaks.has(i) && !near(i, peaks) && !near(i, valleys)) valleys.add(i);
      }
      for (const i of idx) {
        if (valleys.size < valleyN && !peaks.has(i) && !near(i, peaks)) valleys.add(i);
      }
      // 极端情况下放宽相邻约束，保证至少各有一个阳角与阴角
      for (const i of idx) { if (peaks.size < 1 && !valleys.has(i)) peaks.add(i); }
      for (const i of idx) { if (valleys.size < 1 && !peaks.has(i)) valleys.add(i); }

      // 角度整形：收紧阳角 / 阴角两侧的角距，让尖角更锐、凹口更窄更深；
      // 省下的角度均匀补回其余角距，保持严格递增（星形、不自交）
      const gaps = [];
      for (let i = 0; i < count; i++) {
        const next = i === count - 1 ? angles[0] + Math.PI * 2 : angles[i + 1];
        gaps.push(next - angles[i]);
      }
      const tight = new Set();
      [peaks, valleys].forEach(set => set.forEach(i => {
        tight.add((i - 1 + count) % count);
        tight.add(i);
      }));
      for (let i = 0; i < count; i++) {
        if (tight.has(i)) {
          const isValleySide = valleys.has(i) || valleys.has((i + 1) % count);
          gaps[i] *= isValleySide ? 0.42 : 0.66;
        }
      }
      // 按比例归一到整周，避免收紧全部角距时剩余角度堆到首尾接缝
      const total = gaps.reduce((a, b) => a + b, 0) || Math.PI * 2;
      const scale = (Math.PI * 2) / total;
      for (let i = 0; i < count; i++) gaps[i] *= scale;
      let acc = angles[0];
      for (let i = 0; i < count - 1; i++) { acc += gaps[i]; angles[i + 1] = acc; }
    }

    const poly = angles.map((a, i) => {
      let r;
      if (peaks.has(i)) {
        r = maxR * randFloat(peakRange[0], peakRange[1]);          // 尖锐阳角
      } else if (valleys.has(i)) {
        r = maxR * randFloat(valleyRange[0], valleyRange[1]);      // 深凹阴角
      } else {
        r = randFloat(minR, maxR);
        const nearPeak = [...peaks].some(p => Math.abs(p - i) <= 1 || Math.abs(p - i) >= count - 1);
        const nearValley = [...valleys].some(v => Math.abs(v - i) <= 1 || Math.abs(v - i) >= count - 1);
        if (nearValley) r *= nearValleyScale;                      // 抬高阴角两侧，让凹口更深（优先）
        else if (nearPeak) r *= nearPeakScale;                     // 压低阳角两侧，让尖角更突出
      }
      return { x: cx + r * Math.cos(a), y: cy - r * Math.sin(a) };
    });

    // 统一成带符号面积为正（外轮廓）
    if (signedArea(poly) < 0) poly.reverse();
    return poly;
  }

  G.Geo = {
    signedArea, signedMoment, polygonCentroid, compositeCentroid, pointInPolygon,
    distToSegment, minDistToBoundary, closestOnSegment, snapToBoundary,
    segmentCrossings, splitByChord, splitBySegment, starPolygon,
  };
})(window);
