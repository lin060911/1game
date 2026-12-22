/* =============================================================
 * 来一把 1game · 页面启动（boot）
 * 全局快捷键 / 弹窗外部点击 / 音效开关挂载 / 音频解锁
 * 需要最后加载：依赖 core 的 on、el 与 audio 的 sfx、ui 的 closeModal
 * ============================================================= */
(function (global) {
  'use strict';
  const G = global.G;
  const { on, el, sfx, closeModal } = G;

  function boot() {
    on(document, 'keydown', e => {
      if (e.key === 'Escape') closeModal();
      // 全局静音键 M
      if (e.code === 'KeyM' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const m = sfx.toggle();
        if (!m) sfx.tap();
      }
    });
    on('modalOverlay', 'click', e => {
      if (e.target === el('modalOverlay')) closeModal();
    });
    // 点击按钮后主动失焦，避免空格/回车误触发上一个按钮
    on(document, 'click', e => {
      const t = e.target;
      const btn = t && t.closest ? t.closest('button, .nav-card') : null;
      if (btn) setTimeout(() => { try { btn.blur(); } catch (_) { /* 忽略 */ } }, 0);
    });
    global.addEventListener('error', e => console.warn('[1game]', e && e.message));

    sfx.mountToggle();
    // 首次手势解锁音频
    const unlock = () => {
      sfx.unlock();
      document.removeEventListener('pointerdown', unlock, true);
      document.removeEventListener('keydown', unlock, true);
    };
    document.addEventListener('pointerdown', unlock, true);
    document.addEventListener('keydown', unlock, true);

    document.documentElement.classList.add('js-ready');
  }

  if (document.readyState === 'loading') on(document, 'DOMContentLoaded', boot);
  else boot();

  // 各游戏页面里的内联 onclick（如赛末弹窗的「再来一局」）都会调用 closeModal，
  // 由公共层统一挂到 window，避免某个页面漏写时按钮点了没反应
  global.closeModal = closeModal;
})(window);
