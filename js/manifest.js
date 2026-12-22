/* =============================================================
 * 来一把 1game · 游戏注册表（manifest）
 * 全站唯一的游戏清单：首页卡片渲染、最佳成绩文案、清空本机记录都读这里。
 * 新增游戏时只改这份清单（再写对应页面与脚本），首页无需改动。
 * 依赖 core：store / el / on
 * ============================================================= */
(function (global) {
  'use strict';
  const G = global.G = global.G || {};

  /**
   * id：与各班 data-game、存储键 best.<id> 对应
   * dir：游戏页面目录（大写目录名）
   * best：该游戏在首页展示的最佳成绩记录（label + fmt；可多项，如普通 / 困难）
   */
  const GAMES = [
    {
      id: 'water', dir: 'WATER', icon: '💧', title: '水一把',
      desc: '用无刻度杯子接住目标水位',
      best: [{ key: 'water', label: '最佳 ', fmt: v => Number(v).toFixed(1) + '%' }],
    },
    {
      id: 'angle', dir: 'ANGLE', icon: '📐', title: '角一把',
      desc: '用无刻度量角器得到目标角度',
      best: [{ key: 'angle', label: '最佳 ', fmt: v => Number(v).toFixed(1) + '°' }],
    },
    {
      id: 'color', dir: 'COLOR', icon: '🌈', title: '色一把',
      desc: '用色环调出目标颜色',
      best: [{ key: 'color', label: '最佳 ', fmt: v => 'ΔE ' + Number(v).toFixed(1) }],
    },
    {
      id: 'second', dir: 'SECOND', icon: '⏱️', title: '秒一把',
      desc: '用默数得到目标时间',
      best: [{ key: 'second', label: '最佳 ', fmt: v => Number(v).toFixed(3) + 's' }],
    },
    {
      id: 'ladder', dir: 'LADDER', icon: '🪜', title: '梯一把',
      desc: '用肉眼得到目标长度',
      best: [{ key: 'ladder', label: '最佳 ', fmt: v => Math.round(Number(v)) + 'px' }],
    },
    {
      id: 'sound', dir: 'SOUND', icon: '🎧', title: '声一把',
      desc: '用耳朵把变调的音频调回原音',
      best: [{ key: 'sound', label: '最佳 ', fmt: v => '误差 ' + Number(v).toFixed(1) + ' 半音' }],
    },
    {
      id: 'centroid', dir: 'CENTROID', icon: '📍', title: '重一把',
      desc: '用眼睛找出均匀密度多边形的重心',
      best: [
        { key: 'centroid', label: '最佳 ', fmt: v => '误差' + Math.round(Number(v)) + 'px' },
        { key: 'centroidHard', label: '困难', fmt: v => '误差' + Math.round(Number(v)) + 'px' },
      ],
    },
    {
      id: 'split', dir: 'SPLIT', icon: '🪚', title: '分一把',
      desc: '一刀把随机多边形切成最接近的五五开',
      best: [{ key: 'split', label: '最佳 ', fmt: v => '偏差' + Number(v).toFixed(1) + '%' }],
    },
  ];

  /** 读取单个最佳成绩，缺失或损坏返回 null */
  function readBest(key) {
    const raw = G.store.get('best.' + key, null);
    const v = raw == null || raw === '' ? NaN : Number(raw);
    return Number.isFinite(v) ? v : null;
  }

  /** 一款游戏的最佳成绩文案（无记录返回空串） */
  function bestText(game) {
    const parts = [];
    game.best.forEach(entry => {
      const v = readBest(entry.key);
      if (v != null) parts.push(entry.label + entry.fmt(v));
    });
    return parts.join(' ');
  }

  /** 渲染首页卡片与「已收录最佳成绩 n / 总项数」；仅在存在 #navContainer 的页面执行 */
  function renderHome() {
    const box = G.el('navContainer');
    if (!box) return;
    box.innerHTML = GAMES.map(game => {
      const text = bestText(game);
      return `<a class="nav-card" href="${game.dir}/index.html">`
        + `<div class="nav-icon">${game.icon}</div>`
        + `<div class="nav-title">${game.title}</div>`
        + `<div class="nav-desc">${game.desc}</div>`
        + `<div class="nav-best${text ? '' : ' is-empty'}" data-game="${game.id}">${text || '尚未挑战'}</div>`
        + '</a>';
    }).join('');

    const count = G.el('bestCount');
    if (count) count.textContent = GAMES.filter(game => bestText(game)).length;

    const clearBtn = G.el('clearBtn');
    if (clearBtn && !clearBtn._bound) {
      clearBtn._bound = true;
      G.on(clearBtn, 'click', () => {
        if (!global.confirm('确定要清空保存在本机的所有最佳成绩吗？')) return;
        GAMES.forEach(game => game.best.forEach(entry => G.store.remove('best.' + entry.key)));
        renderHome();
        clearBtn.textContent = '已清空 ✓';
        clearTimeout(clearBtn._t);
        clearBtn._t = setTimeout(() => { clearBtn.textContent = '清空本机记录'; }, 1600);
      });
    }
  }

  G.GAMES = GAMES;
  G.readBest = readBest;
  G.bestText = bestText;
  G.renderHome = renderHome;

  if (document.readyState === 'loading') G.on(document, 'DOMContentLoaded', renderHome);
  else renderHome();
})(window);
