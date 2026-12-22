/* =============================================================
 * ⏱️ 秒一把（V2）—— 默数掐表，逼近目标时长
 * V2 升级：目标精确到 0.1 秒、结算区分「快了 / 慢了」、
 *           计时中的旋转虚线环、音效与按键守卫、成绩连击追踪
 * ============================================================= */
(function () {
  'use strict';

  const {
    el, hide, show, setText, setHTML, randInt, tip, closeModal,
    battleRound, soloFeedback, finalModal, bindBo, clearResult, roundText, setScores,
    on, grade, buzz, createTracker, sfx,
  } = window.G;

  /* ---------------- 配置 ---------------- */
  const GRADE = [
    [0.1, 'S+', 'text-skyblue'],
    [0.3, 'S', 'text-orange'],
    [0.5, 'A', 'text-purple'],
    [1.0, 'B', 'text-blue'],
    [2.0, 'C', 'text-red'],
  ];
  const PLAYER_KEY = { 1: 'F', 2: 'J' };
  const MIN_TARGET = 1;        // 秒
  const MAX_TARGET = 30;       // 秒
  const AUTO_STOP = 60000;     // 忘掐表时自动收表（毫秒）

  const tracker = createTracker('second', { format: v => Number(v).toFixed(3) + 's' });

  const state = {
    mode: 'solo',
    bo: -1,
    round: 0,
    maxRounds: 999,
    targetSec: 0,
    p1Running: false, p1Start: 0, p1Elapsed: 0,
    p2Running: false, p2Start: 0, p2Elapsed: 0,
    p1Phase: 'idle', p2Phase: 'idle',
    p1Started: false, p2Started: false,
    p1Score: 0, p2Score: 0,
    log: [],
  };

  const timers = { 1: null, 2: null };
  const fmt = s => (Number.isFinite(s) ? s : 0).toFixed(3) + 's';
  const fmtTarget = s => (Number.isFinite(s) ? s : 0).toFixed(1) + 's';
  const now = () => (window.performance && performance.now ? performance.now() : Date.now());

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
    tip('点击「开始」准备游戏');
    show('btnStart');
    hide('btnNext');
    sfx.tap();
  }

  function startBattle(bo) {
    state.mode = 'battle';
    state.bo = bo;
    state.maxRounds = bo > 0 ? bo : 999;
    showGame();
    initUI(2);
    tip('双人 Battle 已就绪！点击「开始」准备');
    show('btnStart');
    hide('btnNext');
    sfx.tap();
  }

  bindBo(startBattle);

  /* ---------------- 初始化 ---------------- */
  function initUI(count) {
    hide('targetLabel', 'targetDisplay', 'playersArea', 'roundInfo', 'scoreBoard');
    clearResult();
    setText('progressText', '');
    state.p1Score = 0;
    state.p2Score = 0;
    state.round = 0;
    state.log = [];
    state.p1Phase = 'idle';
    state.p2Phase = 'idle';
    state.p1Started = false;
    state.p2Started = false;
    state.p1Running = false;
    state.p2Running = false;
    tracker.reset();
    setScores(0, 0);
    buildPlayers(count);
  }

  function resetGame() {
    clearTimer(1);
    clearTimer(2);
    state.round = 0;
    state.p1Score = 0;
    state.p2Score = 0;
    state.log = [];
    state.p1Running = false;
    state.p2Running = false;
    state.p1Phase = 'idle';
    state.p2Phase = 'idle';
    state.p1Started = false;
    state.p2Started = false;
    setScores(0, 0);
    renderAll();
  }

  function buildPlayers(count) {
    const area = el('playersArea');
    if (!area) return;
    area.innerHTML = '';

    for (let i = 0; i < count; i++) {
      const p = i + 1;
      const cls = p === 1 ? 'p1' : 'p2';
      const key = PLAYER_KEY[p];
      const wrap = document.createElement('div');
      wrap.className = 'player-panel';
      wrap.dataset.player = p;
      wrap.innerHTML = `
        <div class="player-name ${cls}">${count === 1 ? '⏱️ 你的秒表' : `玩家 ${p}`}</div>
        <div class="status-dot idle" id="dot_p${p}" role="button" tabindex="0"
             aria-label="玩家${p} 计时操作区"><span class="dot-label"></span></div>
        <div class="key-hint">${count === 1 ? '按 <kbd>空格</kbd> 或点击圆点' : `按 <kbd>${key}</kbd> 或点击圆点`}</div>`;
      area.appendChild(wrap);
      bindTapArea(wrap, p);
    }
    renderAll();
  }

  function bindTapArea(panel, p) {
    on(panel, 'pointerdown', e => {
      if (e.pointerType !== 'mouse' && e.cancelable) e.preventDefault();
      if (e.button != null && e.button !== 0) return;
      if (state.mode === 'solo' && p !== 1) return;
      onPlayerAction(p, 'tap');
    });
    if (!('PointerEvent' in window)) {
      on(panel, 'touchstart', e => { e.preventDefault(); onPlayerAction(p, 'tap'); }, { passive: false });
      on(panel, 'mousedown', e => { if (e.button === 0) onPlayerAction(p, 'tap'); });
    }
    // 回车可直接触发；空格 / F / J 交给全局键盘监听，避免一次按键触发两次
    const dot = el('dot_p' + p);
    if (dot) on(dot, 'keydown', e => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      onPlayerAction(p, 'key');
    });
  }

  /* ---------------- 状态与渲染 ---------------- */
  const getPhase = p => (p === 1 ? state.p1Phase : state.p2Phase);
  function setPhase(p, val) {
    if (p === 1) state.p1Phase = val; else state.p2Phase = val;
    renderDot(p);
  }
  const renderAll = () => { renderDot(1); renderDot(2); };
  const actionKey = p => (state.mode === 'solo' ? '空格' : PLAYER_KEY[p]);

  function isStartable() {
    const btn = el('btnStart');
    const box = el('gameContainer');
    return !!btn && !!box
      && !btn.classList.contains('hidden')
      && !box.classList.contains('hidden');
  }

  function renderDot(p) {
    const d = el('dot_p' + p);
    if (!d) return;
    const phase = getPhase(p);
    const key = actionKey(p);
    let cls = 'status-dot';
    let main = '待机';
    let sub = '';

    if (phase === 'target') { cls += ' ready pressable'; main = `点击 / ${key}`; sub = '开始计时'; }
    else if (phase === 'running') { cls += ' running pressable'; main = `点击 / ${key}`; sub = '掐表'; }
    else if (phase === 'stopped') { cls += ' stopped'; main = '已停'; }
    else if (isStartable()) { cls += ' idle pressable'; main = '点击开始回合'; }
    else { cls += ' idle'; main = '待机'; }

    d.className = cls;
    const label = d.querySelector('.dot-label');
    if (label) {
      setHTML(label, `<span class="dl-main">${main}</span>` + (sub ? `<span class="dl-sub">${sub}</span>` : ''));
    }
    const panel = d.closest ? d.closest('.player-panel') : null;
    if (panel) panel.classList.toggle('pressable', cls.indexOf('pressable') >= 0);
  }

  function bumpPanel(p) {
    const dot = el('dot_p' + p);
    const panel = dot && dot.closest ? dot.closest('.player-panel') : null;
    if (!panel) return;
    panel.classList.remove('shake');
    void panel.offsetWidth;
    panel.classList.add('shake');
    setTimeout(() => panel.classList.remove('shake'), 320);
  }

  /* ---------------- 操作流程 ---------------- */
  function onPlayerAction(p, via) {
    if (state.mode === 'solo' && p !== 1) return;
    const phase = getPhase(p);
    if (phase === 'target') beginCount(p);
    else if (phase === 'running') stopWatch(p);
    else if (isStartable()) firstPress();
    else {
      bumpPanel(p);
      if (via === 'tap') tip('本回合已结束，点击「下一回合」继续');
      return;
    }
    buzz(8);
  }

  function firstPress() {
    state.round++;
    // 目标精确到 0.1 秒：更「像人话」的目标，也避免出现 17.384s 这类无意义精度
    state.targetSec = randInt(MIN_TARGET * 10, MAX_TARGET * 10) / 10;
    state.p1Elapsed = 0;
    state.p2Elapsed = 0;
    state.p1Phase = 'target';
    state.p2Phase = 'target';
    state.p1Started = false;
    state.p2Started = false;
    state.p1Running = false;
    state.p2Running = false;
    clearTimer(1);
    clearTimer(2);

    show('targetLabel', 'targetDisplay', 'playersArea');
    setText('targetDisplay', fmtTarget(state.targetSec));
    hide('btnStart', 'btnNext');
    clearResult();
    renderAll();

    if (state.mode === 'solo') {
      tip('⏱️ 按 空格 或点击圆点 开始计时');
      setText('progressText', `第 ${state.round} 回合`);
    } else {
      tip('⏱️ P1 按 [F]、P2 按 [J]，或各自点击圆点开始');
      show('roundInfo', 'scoreBoard');
      setText('roundInfo', roundText(state.round, state.bo));
      setText('progressText', '');
    }
    sfx.press();
  }

  function beginCount(p) {
    if (getPhase(p) !== 'target') return;
    setPhase(p, 'running');
    if (p === 1) { state.p1Running = true; state.p1Start = now(); state.p1Started = true; }
    else { state.p2Running = true; state.p2Start = now(); state.p2Started = true; }

    sfx.tick();

    clearTimer(p);
    timers[p] = setTimeout(() => {          // 防呆：忘记掐表
      if (getPhase(p) === 'running') {
        tip(`⏱️ 玩家${p} 超时，已自动掐表`);
        stopWatch(p, true);
      }
    }, AUTO_STOP);

    tip(state.mode === 'solo'
      ? '⏱️ 计时中！默数到目标时长后，按 空格 或点击圆点掐表'
      : '⏱️ 计时中！各自默数，按自己的键或点击自己的圆点掐表');
  }

  function stopWatch(p, auto) {
    if (getPhase(p) !== 'running') return;
    if (p === 1 && !state.p1Running) return;
    if (p === 2 && !state.p2Running) return;
    clearTimer(p);

    if (p === 1) { state.p1Running = false; state.p1Elapsed = (now() - state.p1Start) / 1000; }
    else { state.p2Running = false; state.p2Elapsed = (now() - state.p2Start) / 1000; }

    setPhase(p, 'stopped');
    if (!auto) sfx.lock();

    if (state.mode === 'solo') {
      setTimeout(confirmResult, 70);
    } else {
      const other = p === 1 ? 2 : 1;
      if (!state['p' + other + 'Started']) tip(`⏱️ 玩家${p} 已掐表，等待玩家${other} 开始…`);
      else if (state['p' + other + 'Running']) tip(`⏱️ 玩家${p} 已掐表，等待玩家${other} 掐表…`);

      if (state.p1Started && !state.p1Running && state.p2Started && !state.p2Running) {
        setTimeout(confirmResult, 110);
      }
    }
  }

  function clearTimer(p) {
    if (timers[p]) { clearTimeout(timers[p]); timers[p] = null; }
  }

  function confirmResult() {
    if (state.mode === 'battle') {
      if (!state.p1Started || !state.p2Started) return;
      if (state.p1Running || state.p2Running) return;
    }
    if (state.p1Running) { state.p1Running = false; state.p1Elapsed = (now() - state.p1Start) / 1000; }
    if (state.p2Running) { state.p2Running = false; state.p2Elapsed = (now() - state.p2Start) / 1000; }

    const e1 = Math.abs(state.p1Elapsed - state.targetSec);
    if (state.mode === 'solo') handleSoloResult(e1);
    else handleBattleResult(e1, Math.abs(state.p2Elapsed - state.targetSec));
  }

  function nextRound() {
    if (state.mode === 'battle' && state.round >= state.maxRounds) { showBattleFinal(); return; }
    clearTimer(1);
    clearTimer(2);
    hide('targetLabel', 'targetDisplay');
    clearResult();
    hide('btnNext');
    show('btnStart');
    state.p1Started = false;
    state.p2Started = false;
    state.p1Running = false;
    state.p2Running = false;
    setPhase(1, 'idle');
    setPhase(2, 'idle');
    tip('点击「开始」进入下一回合');
  }

  function handleSoloResult(err) {
    const g = grade(GRADE, err);
    tracker.push(err, err <= 0.3);
    const signed = state.p1Elapsed - state.targetSec;
    const dir = Math.abs(signed) < 0.0005
      ? '<span class="text-yellow">⚡ 分毫不差！</span>'
      : signed > 0
        ? `慢了 <b class="text-red">${signed.toFixed(3)}s</b>`
        : `快了 <b class="text-skyblue">${(-signed).toFixed(3)}s</b>`;
    const extra = `<div class="de-breakdown"><span>${dir}</span></div>` + tracker.summary();
    soloFeedback(fmt(state.p1Elapsed) + ` <span class="text-gray">/ 目标 ${fmtTarget(state.targetSec)}</span>`,
      err.toFixed(3) + 's', g, extra);
    show('btnNext');
    tip('点击「下一回合」继续挑战，或返回菜单结束');
    sfx.grade(g.label);
  }

  function handleBattleResult(e1, e2) {
    let winner = 0;
    if (e1 < e2) { winner = 1; state.p1Score++; }
    else if (e2 < e1) { winner = 2; state.p2Score++; }
    state.log.push(winner);
    setScores(state.p1Score, state.p2Score);

    const describe = (elapsed, err) => {
      const signed = elapsed - state.targetSec;
      const tag = Math.abs(signed) < 0.0005 ? '恰好' : signed > 0 ? '慢' : '快';
      return `${fmt(elapsed)}<span class="text-gray">（误差 ${err.toFixed(3)}s · ${tag}）</span>`;
    };

    battleRound({
      p1: { text: describe(state.p1Elapsed, e1), color: diffClass(e1) },
      p2: { text: describe(state.p2Elapsed, e2), color: diffClass(e2) },
      winner,
      s1: state.p1Score,
      s2: state.p2Score,
      note: `🎯 目标时长 ${fmtTarget(state.targetSec)}`,
    });

    if (state.round >= state.maxRounds) {
      hide('btnNext');
      setTimeout(showBattleFinal, 900);
    } else {
      show('btnNext');
    }
    tip('点击「下一回合」继续比赛！');
    if (winner) sfx.win(); else sfx.tap();
  }

  function diffClass(e) { return e <= 0.3 ? 'text-green' : e <= 1 ? 'text-yellow' : 'text-red'; }

  function showBattleFinal() {
    finalModal(state.p1Score, state.p2Score, 'backToModeSelect()', state.log);
    hide('btnNext');
    show('btnStart');
  }

  /* ---------------- 键盘 ---------------- */
  on(document, 'keydown', e => {
    if (e.repeat) return;
    // 弹窗打开、或不在游戏界面时不响应，避免误触
    const overlay = el('modalOverlay');
    if (overlay && !overlay.classList.contains('hidden')) return;
    const box = el('gameContainer');
    if (!box || box.classList.contains('hidden')) return;

    let player = null;
    if (state.mode === 'solo') {
      if (e.code === 'Space') { e.preventDefault(); player = 1; }
    } else if (e.code === 'KeyF') { e.preventDefault(); player = 1; }
    else if (e.code === 'KeyJ') { e.preventDefault(); player = 2; }
    if (player) onPlayerAction(player, 'key');
  });

  /* ---------------- 对外暴露 ---------------- */
  window.startSolo = startSolo;
  window.backToModeSelect = backToModeSelect;
  window.firstPress = firstPress;
  window.nextRound = nextRound;
  window.closeModal = closeModal;
  window.showBoSelect = () => { hide('modeSelect'); show('boSelect'); };
})();
