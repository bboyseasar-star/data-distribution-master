(() => {
  'use strict';
  const Q = window.DistQuestions;
  const R = window.DistRender;
  const KEYS = { course: `nyushi-series:v2:course:${Q.COURSE_ID}`, history: `nyushi-series:v2:history:${Q.COURSE_ID}` };
  const TOTAL = 10;
  const CLEAR_SCORE = 9;          // 10問中9問以上でクリア
  const NEXT_GUARD_MS = 500;
  const HISTORY_MAX = 20;
  const app = document.querySelector('#app');
  const handwriting = window.SquareRootsHandwriting; // angle-sector-master と同じ手書き部品
  const memory = new Map();
  let state = { screen: 'HOME' };

  const FRACTION_BUTTON = { latex: '\\frac{#0}{#?}', label: '分数', aria: '分数を入れる', mode: 'placeholder' };
  const CLEAR_MESSAGES = ['クリア！ 図から確かに言えることを見分ける力がついてきたね。', 'クリア！ 四分位数も箱ひげ図もばっちり。', 'クリア！ この調子で入試本番も落ち着いていこう。'];

  /* ---------- 保存（すべて try-catch。使えない端末ではメモリに置く） ---------- */
  const store = {
    get(k) { try { const v = localStorage.getItem(k); return v === null && memory.has(k) ? memory.get(k) : v; } catch { return memory.has(k) ? memory.get(k) : null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch { memory.set(k, v); } },
    del(k) { try { localStorage.removeItem(k); } catch { /* 使えない環境 */ } memory.delete(k); }
  };
  function readJSON(key, fallback) {
    try {
      const v = JSON.parse(store.get(key));
      return v && v.schemaVersion === Q.SCHEMA_VERSION ? v : fallback;
    } catch { return fallback; }
  }
  const courseData = () => readJSON(KEYS.course, { schemaVersion: Q.SCHEMA_VERSION, rngVersion: Q.RNG_VERSION, highest: 0, failed: [], rot: null });
  const historyItems = () => { const h = readJSON(KEYS.history, null); return h && Array.isArray(h.items) ? h.items : []; };
  function saveCourse(patch) { store.set(KEYS.course, JSON.stringify({ ...courseData(), ...patch, schemaVersion: Q.SCHEMA_VERSION, rngVersion: Q.RNG_VERSION })); }
  function addHistory(score, status) {
    const items = [{ when: new Date().toLocaleString('ja-JP'), score, total: TOTAL, status }, ...historyItems()].slice(0, HISTORY_MAX);
    store.set(KEYS.history, JSON.stringify({ schemaVersion: Q.SCHEMA_VERSION, rngVersion: Q.RNG_VERSION, items }));
  }
  // 回ごとの交代の状態（Q2・Q4・Q6・Q8）。壊れていたら seed から決め直す
  function validRot(r) { return r && [r.q2, r.q4, r.q6, r.q8].every(v => Number.isInteger(v) && v >= 0) && r.q2 < 3 && r.q4 < 4 && r.q6 < 3 && r.q8 < 2; }

  /* ---------- 表示の小物 ---------- */
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let mathJaxWarned = false;
  function typeset(root) {
    const mj = window.MathJax;
    if (mj && mj.typesetPromise) return mj.typesetPromise([root || app]).catch(() => {});
    return Promise.resolve();
  }
  function watchMathJax() {
    setTimeout(() => {
      if (window.MathJax && window.MathJax.typesetPromise) { typeset(); return; }
      if (mathJaxWarned) return;
      mathJaxWarned = true;
      const bar = document.createElement('div');
      bar.className = 'mj-warning'; bar.setAttribute('role', 'alert');
      bar.innerHTML = '数式を表示する部品を読みこめませんでした。インターネットにつながっているか確かめて、<button type="button" class="ghost" id="mj-reload">ページを読みこみ直す</button>';
      document.body.append(bar);
      bar.querySelector('#mj-reload').onclick = () => location.reload();
    }, 10000);
  }
  const isChoice = q => q.answerMode === 'choice' || q.answerMode === 'multi';
  const keyLabel = (q, k) => { const c = (q.choices || []).find(x => x.key === k); return q.choiceLayout === 'classes' && c ? c.text : k; };
  // 生徒の答えの表示。生の入力は MathJax に渡さず、部品が描き直した studentLatex だけを数式にする
  function plainInput(s) {
    let t = String(s || '');
    for (let k = 0; k < 3; k++) t = t.replace(/\\[dt]?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, '($1)/($2)');
    t = t.replace(/\\(?:text|mathrm|operatorname)\{([^{}]*)\}/g, '$1').replace(/\\times/g, '×').replace(/\\div/g, '÷').replace(/\\cdot/g, '・').replace(/\\%/g, '%').replace(/\\sqrt/g, '√')
      .replace(/\\[A-Za-z]+/g, ' ').replace(/\\./g, ' ').replace(/[{}]/g, '').replace(/\s+/g, ' ').trim();
    return t || '（入力した式）';
  }
  function answerView(a) {
    if (a.input === 'GIVE_UP') return '（ヒント3を使用）';
    if (isChoice(a.q)) return esc(a.picked.map(k => keyLabel(a.q, k)).join('、'));
    if (a.studentLatex) return `\\(${esc(a.studentLatex.replace(/\\frac(?![A-Za-z])/g, '\\dfrac'))}\\)`;
    // 数式に組み直せなかった入力は、生の LaTeX（\frac など）を見せず、読める文字に直して出す
    return `<span class="tex2jax_ignore mathjax_ignore">${esc(plainInput(a.input))}</span>`;
  }
  function confetti(big) {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const layer = document.createElement('div');
    layer.className = 'confetti'; layer.setAttribute('aria-hidden', 'true');
    const palettes = [['#1d4ed8', '#f59e0b', '#0f766e', '#db2777'], ['#16a34a', '#facc15', '#0ea5e9', '#f97316'], ['#7c3aed', '#14b8a6', '#f43f5e', '#eab308']];
    const colors = palettes[Date.now() % palettes.length];
    const n = big ? 90 : 26;
    for (let i = 0; i < n; i++) {
      const p = document.createElement('i');
      p.style.left = `${(i * 37) % 100}%`;
      p.style.background = colors[i % colors.length];
      p.style.animationDelay = `${(i % 10) * 60}ms`;
      p.style.setProperty('--drift', `${((i * 53) % 120) - 60}px`);
      layer.append(p);
    }
    document.body.append(layer);
    setTimeout(() => layer.remove(), 2600);
  }
  const modalOpen = () => !!window.AppModal?.isOpen?.();

  /* ---------- HOME ---------- */
  function home() {
    state = { screen: 'HOME' };
    handwriting?.reset(false);
    const h = historyItems();
    const statusText = x => (x.status === 'clear' ? 'クリア' : x.status === 'interrupted' ? '中断' : '挑戦中');
    app.innerHTML = `<section class="home"><div class="start"><div class="start-in"><h1 class="title"><span class="emoji-icon">👹</span>高校入試対策シリーズ<br>～データの分布～</h1><button class="primary" id="start">▶ スタート！</button><a class="about" href="legal.html">このアプリについて</a></div></div><aside class="history-card"><h2>学習の履歴</h2><div class="history-list">${h.length ? h.map(x => `<div class="history-item"><strong>${Number(x.score) || 0} / ${Number(x.total) || TOTAL}</strong>　${statusText(x)}<br><small>${esc(x.when)}</small></div>`).join('') : '<p class="notice">まだ記録はありません。</p>'}</div><hr><button class="ghost danger" id="reset">この端末の記録を消す</button></aside></section>`;
    document.querySelector('#start').onclick = () => begin('normal');
    document.querySelector('#reset').onclick = async () => {
      if (modalOpen()) return;
      const ok = await AppModal.confirm('このアプリの記録だけを消します。\nよろしいですか？', { title: '記録を消す？', okLabel: '消す', cancelLabel: 'やめる', tone: 'danger' });
      if (!ok || state.screen !== 'HOME') return;
      store.del(KEYS.course); store.del(KEYS.history); home();
    };
  }

  /* ---------- QUESTION ---------- */
  function begin(mode, slots, excluded) {
    const seed = Date.now() >>> 0;
    let qs;
    if (mode === 'normal') {
      const cd = courseData(), rot = validRot(cd.rot) ? cd.rot : Q.initialRot(seed);
      saveCourse({ rot: Q.nextRot(rot) }); // 中断しても次の回は交代する
      qs = Q.makeSession(seed, null, null, 'normal', Q.variantsFromRot(rot));
    } else qs = Q.makeSession(seed, slots, excluded, 'review');
    state = { screen: 'QUESTION', mode, seed, qs, i: 0, answers: [], hints: 0, locked: false, sel: [] };
    renderQuestion();
  }

  function insert(btn) {
    const mf = document.querySelector('#answer');
    if (!mf || state.locked) return;
    const opts = { selectionMode: btn.mode, focus: true };
    try {
      if (typeof mf.insert === 'function') mf.insert(btn.latex, opts);
      else mf.executeCommand(['insert', btn.latex, opts]);
    } catch {
      try { mf.executeCommand(['insert', btn.latex, opts]); } catch { /* 入れられなかった */ }
    }
    mf.focus?.();
  }

  // 入力欄の「決定」を、実キーの Enter と、仮想キーボードの ↵（MathLive の change）の両方で受ける（兄弟アプリと同じ）
  function bindMathFieldSubmit(mf, onSubmit) {
    if (!mf || mf.dataset.submitBound) return;
    mf.dataset.submitBound = '1';
    let last = 0;
    const fire = () => { const now = Date.now(); if (now - last < 400) return; last = now; onSubmit(); };
    GraderCore.setupMathField(mf, { onEnter: event => { if (!event.repeat) fire(); } });
    mf.addEventListener('change', () => {
      const focused = typeof mf.hasFocus === 'function' ? mf.hasFocus() : document.activeElement === mf;
      if (focused) fire();
    });
    mf.addEventListener('input', e => { if (e && e.inputType === 'insertLineBreak') fire(); });
  }
  // 仮想キーボードが出ている間は <html> に vk-open を付けて高さ固定をゆるめ、入力欄・判定・決定をキーボードの上へ（兄弟アプリと同じ）
  function followVirtualKeyboard(getTargets) {
    const vk = window.mathVirtualKeyboard;
    followVirtualKeyboard.getTargets = getTargets;
    if (!vk || followVirtualKeyboard.bound) return;
    followVirtualKeyboard.bound = true;
    const update = () => {
      const h = Math.round(vk.boundingRect?.height || 0), open = vk.visible !== false && h > 0, root = document.documentElement;
      const was = root.classList.contains('vk-open');
      root.classList.toggle('vk-open', open);
      root.style.setProperty('--vk-height', `${open ? h : 0}px`);
      if (!open) { if (was) window.scrollTo(0, 0); return; }
      measure(h);
      if (!was) setTimeout(() => { if (document.documentElement.classList.contains('vk-open')) measure(Math.round(vk.boundingRect?.height || 0)); }, 300);
    };
    const measure = h => {
      requestAnimationFrame(() => {
        const rects = (followVirtualKeyboard.getTargets() || []).filter(Boolean).map(e => e.getBoundingClientRect())
          .filter(r => r.width > 0 || r.height > 0 || r.top !== 0 || r.left !== 0);
        if (!rects.length) return;
        const top = Math.min(...rects.map(r => r.top)), bottom = Math.max(...rects.map(r => r.bottom));
        const visibleBottom = window.innerHeight - h - 8;
        let dy = 0;
        if (bottom > visibleBottom) dy = bottom - visibleBottom;
        if (top - dy < 8) dy = top - 8;
        if (dy) window.scrollBy(0, dy);
      });
    };
    vk.addEventListener('geometrychange', update);
    vk.addEventListener('virtual-keyboard-toggle', update);
    window.addEventListener('resize', update);
    followVirtualKeyboard.update = update;
  }

  const NARROW_PX = 700; // これより狭い画面では、図を縦に並べ、箱ひげ図を細長くしない（文字が小さくなりすぎないように）
  const isNarrow = () => window.innerWidth < NARROW_PX;
  function figureHtml(q, hl) { state.hlKeys = hl || []; state.narrowView = isNarrow(); return R.figureHtml(q.figure, hl, `fig${state.i}`, { narrow: state.narrowView }); }
  window.addEventListener('resize', () => {
    if (state.screen !== 'QUESTION' || isNarrow() === state.narrowView) return;
    const wrap = document.querySelector('.figure-wrap'), q = state.qs && state.qs[state.i];
    if (wrap && q) wrap.innerHTML = figureHtml(q, state.hlKeys);
  });
  function setHighlight(keys) {
    const wrap = document.querySelector('.figure-wrap');
    const q = state.qs && state.qs[state.i];
    if (wrap && q) wrap.innerHTML = figureHtml(q, keys);
  }

  function choicesHtml(q) {
    const items = q.choices.map((c, i) => {
      let body;
      if (q.choiceLayout === 'figures') body = `<span class="ck">${esc(c.key)}</span>${R.choiceFigureHtml(c.figure, `opt${state.i}-${i}`)}`;
      else if (q.choiceLayout === 'statements') body = `<span class="ck">${esc(c.key)}</span><span class="ct">${esc(c.text)}</span>`;
      else body = `<span class="ct">${esc(c.text).replace('以上', '以上<wbr>')}</span>`; // 階級は「以上」のあとで折り返す（2行まで）
      const aria = q.choiceLayout === 'figures' ? ` aria-label="${esc(c.key)}の図"` : '';
      return `<button type="button" class="choice" data-key="${esc(c.key)}" aria-pressed="false"${aria}><span class="mark" aria-hidden="true"></span>${body}<span class="badge"></span></button>`;
    }).join('');
    return `<div class="choices layout-${q.choiceLayout}" role="group" aria-label="${q.answerMode === 'multi' ? '選択肢（すべて選ぶ）' : '選択肢（1つ選ぶ）'}">${items}</div>`;
  }

  function renderQuestion() {
    const q = state.qs[state.i], total = state.qs.length;
    const score = state.answers.filter(a => a.ok).length;
    const choice = isChoice(q);
    state.sel = [];
    let body, inputRow;
    if (choice) {
      body = q.choiceLayout === 'figures'
        ? `<div class="qbody split main-${q.figure.kind}"><div class="figure-wrap">${figureHtml(q)}</div>${choicesHtml(q)}</div>`
        : `<div class="qbody"><div class="figure-wrap">${figureHtml(q)}</div>${choicesHtml(q)}</div>`;
      const help = q.answerMode === 'multi' ? '※ あてはまるものを<b>すべて</b>選んでから「決定」。押すたびに選ぶ・外すが切りかわります。' : '※ 1つ選んでから「決定」。';
      inputRow = `<div class="answer-row"><span class="picked" id="picked" aria-live="polite">選んだもの：なし</span><button class="primary" id="submit">決定</button></div><div class="msg-row"><div class="input-msg" id="inputmsg" role="status" aria-live="polite"></div><span class="help">${help}</span></div>`;
    } else {
      const frac = !q.decimalOnly;
      const help = q.decimalOnly ? '※ 数だけを小数で入力してね（分数や％は使わない）。' : '※ 半角の数字で入力。小数でも分数でもよい。単位は書かなくてよい。';
      body = `<div class="qbody"><div class="figure-wrap${q.figure.kind === 'table' ? ' is-table' : ''}">${figureHtml(q)}</div></div>`;
      inputRow = `<div class="answer-row"><div class="input-wrap"><math-field id="answer" inputmode="decimal" aria-label="解答を入力"></math-field></div><span class="unit" aria-label="単位">${esc(q.unit)}</span>${frac ? `<button class="ghost" type="button" data-insert="1" aria-label="${FRACTION_BUTTON.aria}">${FRACTION_BUTTON.label}</button>` : ''}<button class="primary" id="submit">決定</button></div>`
        + `<div class="msg-row"><div class="input-msg" id="inputmsg" role="status" aria-live="polite"></div><span class="help">${help}</span></div>`;
    }
    app.innerHTML = `<section class="screen"><header class="top"><button class="ghost" id="quit">ホームへ</button><b>${state.mode === 'review' ? '復習 ' : ''}Q ${state.i + 1} / ${total}</b><b class="now-score">得点 ${score}</b></header><div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${state.i}"><i style="width:${state.i / total * 100}%"></i></div>`
      + `<div class="problem work-layout"><article class="question-card layout-${choice ? q.choiceLayout : 'number'}"><div class="prompt">${q.prompt}</div>${body}${inputRow}</article>`
      + `<aside class="support-card"><h3>ヒント・解説</h3><button class="secondary hint-button" id="hint">ヒント</button><div class="support-scroll" id="supportscroll"><div id="hintbox"></div></div></aside></div></section>`;
    document.querySelector('#quit').onclick = quit;
    document.querySelector('#hint').onclick = showHint;
    document.querySelector('#submit').onclick = submit;
    if (choice) {
      document.querySelectorAll('.choice').forEach(b => { b.onclick = () => toggleChoice(b.dataset.key); });
    } else {
      document.querySelectorAll('[data-insert]').forEach(b => {
        b.addEventListener('mousedown', e => e.preventDefault());
        b.onclick = () => insert(FRACTION_BUTTON);
      });
      const mf = document.querySelector('#answer');
      bindMathFieldSubmit(mf, () => { if (state.locked) document.querySelector('#next')?.click(); else submit(); });
      followVirtualKeyboard(() => [document.querySelector('.answer-row'), document.querySelector('#inputmsg'), document.querySelector('#submit'), document.querySelector('.feedback'), document.querySelector('#next')]);
      try { mf.mathModeSpace = '\\:'; } catch { /* 古い版では設定できない */ }
      mf.addEventListener('input', e => { if (e && e.inputType === 'insertLineBreak') return; if (mf.value === state.msgValue) return; showInputMessage(''); });
    }
    let mount = document.querySelector('#handwriting-fixed-mount');
    if (!mount) { mount = document.createElement('div'); mount.id = 'handwriting-fixed-mount'; document.body.append(mount); handwriting?.mount(mount); }
    handwriting?.reset(true);
    typeset();
    window.scrollTo(0, 0);
    followVirtualKeyboard.update?.();
  }

  // 選択：1つ選ぶ問題は選びかえ（同じものをもう一度押すと外す）、すべて選ぶ問題は押すたびに選ぶ・外す
  function toggleChoice(key) {
    if (state.locked || modalOpen()) return;
    const q = state.qs[state.i];
    const has = state.sel.includes(key);
    if (q.answerMode === 'multi') state.sel = has ? state.sel.filter(k => k !== key) : state.sel.concat(key);
    else state.sel = has ? [] : [key];
    const order = q.choices.map(c => c.key);
    state.sel.sort((a, b) => order.indexOf(a) - order.indexOf(b));
    document.querySelectorAll('.choice').forEach(b => b.setAttribute('aria-pressed', String(state.sel.includes(b.dataset.key))));
    const picked = document.querySelector('#picked');
    if (picked) picked.textContent = `選んだもの：${state.sel.length ? state.sel.map(k => keyLabel(q, k)).join('、') : 'なし'}`;
    showInputMessage('');
  }

  function updateMore() {
    const el = document.querySelector('#supportscroll');
    if (!el) return;
    if (!el.dataset.moreBound) { el.dataset.moreBound = '1'; el.addEventListener('scroll', updateMore, { passive: true }); }
    el.classList.toggle('has-more', el.scrollHeight - el.scrollTop - el.clientHeight > 6);
    el.classList.toggle('has-above', el.scrollTop > 6);
  }
  window.addEventListener('resize', () => updateMore());
  function showInputMessage(text) {
    const box = document.querySelector('#inputmsg');
    if (!box) return;
    box.textContent = text;
    const mfNow = document.querySelector('#answer');
    state.msgValue = text && mfNow ? String(mfNow.value || '') : null;
    box.classList.remove('flash');
    if (text) { void box.offsetWidth; box.classList.add('flash'); }
  }

  function addHint(html, n) {
    document.querySelector('#hintbox').insertAdjacentHTML('beforeend', `<div class="hint hint-step"><span class="hint-step-badge">${n}</span>${html}</div>`);
    const box = document.querySelector('#hintbox');
    typeset(box).then(() => { box.lastElementChild?.scrollIntoView?.({ block: 'nearest' }); updateMore(); });
    updateMore();
  }
  async function showHint() {
    if (modalOpen()) return;
    const q = state.qs[state.i];
    if (state.locked) return;
    if (state.hints < 2) {
      state.hints++;
      addHint(q.hints[state.hints - 1], state.hints);
      setHighlight(q.hintHighlights[state.hints - 1]);
      if (state.hints === 2) document.querySelector('#hint').textContent = 'ヒント（答え）';
      return;
    }
    const at = state.i;
    const ok = await AppModal.confirm('答えを見ると、この問題は不正解で確定します。', { title: '⚠️ 次のヒントは答えだよ！', okLabel: '答えを見る', cancelLabel: 'やめる', tone: 'warn' });
    if (ok && state.screen === 'QUESTION' && state.i === at && state.qs[at] === q && !state.locked && state.hints === 2) {
      state.hints = 3;
      addHint(q.hints[2], 3);
      setHighlight(q.hintHighlights[2]);
      lock({ status: 'wrong', kind: 'wrong', reason: 'giveUp', message: '', picked: [] }, 'GIVE_UP');
    }
  }

  function submit() {
    if (modalOpen() || state.locked) return;
    const q = state.qs[state.i];
    let raw;
    if (isChoice(q)) raw = state.sel.join(',');
    else { const mf = document.querySelector('#answer'); raw = mf ? String(mf.value || '') : ''; }
    let r;
    try { r = gradeAnswer(q, [raw]); }
    catch { r = { status: 'unreadable', kind: 'incomplete', reason: 'error', message: '読み取れませんでした。答えを確かめて、もう一度決定しよう。' }; }
    // 空欄・書きかけ・未選択は採点しない・消費しない・記録しない
    if (!NyushiCore.consumes(r)) {
      showInputMessage(r.message || '答えを入力してから決定しよう。');
      followVirtualKeyboard.update?.();
      if (!isChoice(q)) document.querySelector('#answer')?.focus?.();
      return;
    }
    lock(r, raw);
  }

  function verdictOf(r) {
    if (r.status === 'correct') return { cls: 'good', title: '○ 正解' };
    if (r.status === 'negDenominator') return { cls: 'neg', title: '△ 書き直そう', note: '値は合っているけど、分母にマイナスがあるので正解には数えないよ。' };
    if (r.status === 'notReduced' && r.kind === 'notation') return { cls: 'notation', title: '× 不正解（書き方）' };
    if (r.status === 'notReduced') return { cls: 'unfinished', title: '× 不正解（あと一歩）' };
    return { cls: 'bad', title: '× 不正解' };
  }

  function lock(r, input) {
    if (state.locked) return;
    state.locked = true;
    state.lockedAt = Date.now();
    const q = state.qs[state.i], choice = isChoice(q);
    const ok = NyushiCore.isCorrect(r);
    const entry = { q, ok, status: r.status, kind: r.kind, input, studentLatex: r.studentLatex || '', picked: r.picked || [], hints: state.hints };
    state.answers.push(entry);
    showInputMessage('');
    document.querySelector('#hint').disabled = true;
    document.querySelector('#submit').disabled = true;
    if (choice) {
      document.querySelectorAll('.choice').forEach(b => {
        const k = b.dataset.key, right = q.correctKeys.includes(k), mine = entry.picked.includes(k);
        b.setAttribute('aria-disabled', 'true'); b.classList.add('locked');
        if (right) b.classList.add('is-correct');
        if (mine && !right) b.classList.add('is-wrong');
        b.querySelector('.badge').textContent = right ? (mine ? '◎ 正解（選んだ）' : '◎ 正解') : mine ? '× 選んだ' : '';
      });
      if (input === 'GIVE_UP') {
        // 答えを見たときは、決定していない選択を残さない（選んだように見えないように）
        state.sel = [];
        document.querySelectorAll('.choice').forEach(b => b.setAttribute('aria-pressed', 'false'));
        const picked = document.querySelector('#picked');
        if (picked) picked.textContent = '選んだもの：なし（決定せずに答えを見た）';
      }
    } else {
      const mf = document.querySelector('#answer');
      mf.setAttribute('readonly', ''); mf.readOnly = true;
      document.querySelectorAll('[data-insert]').forEach(b => { b.disabled = true; });
    }
    const v = verdictOf(r);
    let detail = '';
    const msg = String(r.message || v.note || '');
    if (!ok) {
      const cause = input === 'GIVE_UP' ? '' : (r.diagnosis || q.generalPoint);
      detail = (msg ? `<p class="feedback-msg">${esc(msg)}</p>` : '')
        + (input === 'GIVE_UP' ? '' : `<p>あなたの答え：${answerView(entry)}</p>`)
        + `<p>正しい答え：${choice ? esc(q.correctKeys.map(k => keyLabel(q, k)).join('、')) : q.answer}</p>`
        + (cause ? `<p class="cause"><b>確かめよう：</b>${esc(cause)}</p>` : '')
        + (input === 'GIVE_UP' ? '' : `<div class="solution">${q.solution}</div>`)
        + (cause === q.generalPoint ? '' : `<p class="next-point"><b>次に気をつけること：</b>${esc(q.generalPoint)}</p>`);
      setHighlight(q.hintHighlights[2]);
    } else if (choice) {
      detail = `<details class="solution-more"><summary>ほかの選択肢の理由を見る</summary><div class="solution">${q.solution}</div></details>`;
    }
    const support = document.querySelector('.support-card');
    const scroller = document.querySelector('#supportscroll');
    scroller.insertAdjacentHTML('beforeend', `<div class="feedback ${v.cls === 'good' || v.cls === 'bad' ? v.cls : 'bad ' + v.cls}"><b>${v.title}</b>${detail}</div>`);
    support.insertAdjacentHTML('beforeend', `<button class="primary" id="next">${state.i + 1 === state.qs.length ? '結果を見る' : '次へ'}</button>`);
    if (ok) confetti(false);
    const top = document.querySelector('.now-score');
    if (top) top.textContent = `得点 ${state.answers.filter(a => a.ok).length}`;
    document.querySelector('#next').onclick = () => {
      if (modalOpen()) return;
      if (Date.now() - (state.lockedAt || 0) < NEXT_GUARD_MS) return; // 採点直後の Enter・↵ で読み飛ばさない
      state.i++;
      state.locked = false;
      state.hints = 0;
      state.i === state.qs.length ? result() : renderQuestion();
    };
    const showFeedback = () => { const fb = scroller.querySelector('.feedback'); if (fb && !document.documentElement.classList.contains('vk-open')) scroller.scrollTop = Math.max(0, fb.offsetTop - 4); updateMore(); };
    showFeedback();
    typeset(support).then(showFeedback);
    followVirtualKeyboard.update?.();
    // 狭い画面（縦に並ぶとき）は、判定と「次へ」が見えるところまで画面を送る
    if (window.innerWidth <= 900 && !document.documentElement.classList.contains('vk-open')) requestAnimationFrame(() => {
      const nx = document.querySelector('#next'); if (!nx) return;
      nx.scrollIntoView({ block: 'end' });
      // 下に固定された手書きの道具があれば、その高さ分さらに送って重ならないようにする
      const tools = document.querySelector('#handwriting-fixed-mount');
      if (tools && getComputedStyle(tools).position === 'fixed') { const tr = tools.getBoundingClientRect(), nr = nx.getBoundingClientRect(); if (tr.height && nr.bottom > tr.top - 8) window.scrollBy(0, nr.bottom - tr.top + 12); }
    });
    setTimeout(() => { if (!document.documentElement.classList.contains('vk-open')) document.querySelector('#next')?.focus({ preventScroll: false }); }, NEXT_GUARD_MS);
  }

  async function quit() {
    if (modalOpen()) return;
    const s = state;
    if (s.mode === 'normal') {
      const ok = await AppModal.confirm('ここまでの記録は「中断」として残ります。', { title: 'ホームへ戻る？', okLabel: 'ホームへ戻る', cancelLabel: '続ける' });
      if (!ok || state !== s || s.screen !== 'QUESTION') return;
      addHistory(s.answers.filter(a => a.ok).length, 'interrupted');
    } else {
      const ok = await AppModal.confirm('復習をやめて、ホームへ戻ります。', { title: 'ホームへ戻る？', okLabel: 'ホームへ戻る', cancelLabel: '続ける' });
      if (!ok || state !== s || s.screen !== 'QUESTION') return;
    }
    home();
  }

  /* ---------- RESULT ---------- */
  function markOf(a) {
    if (a.status === 'correct') return '○';
    if (a.status === 'notReduced') return a.kind === 'notation' ? '×（書き方）' : '×（あと一歩）';
    return '×';
  }
  function result() {
    state.screen = 'RESULT';
    handwriting?.reset(false);
    const score = state.answers.filter(a => a.ok).length, normal = state.mode === 'normal';
    const failures = state.answers.filter(a => !a.ok);
    let message;
    if (normal) {
      const failed = failures.map(a => ({ templateId: a.q.templateId, subskillTag: a.q.subskillTag, seed: a.q.questionSeed, variant: a.q.variant }));
      saveCourse({ highest: Math.max(courseData().highest || 0, score), failed });
      const clear = score >= CLEAR_SCORE;
      addHistory(score, clear ? 'clear' : 'challenging');
      message = clear ? CLEAR_MESSAGES[state.seed % CLEAR_MESSAGES.length] : `あと少し！ ${CLEAR_SCORE}問以上でクリアです。まちがえた問題を復習しよう。`;
      if (clear) confetti(true);
    } else message = failures.length ? 'もう一度、まちがえた問題を直そう。' : '復習できました！ 全問正解です。';
    const correctView = a => (isChoice(a.q) ? esc(a.q.correctKeys.map(k => keyLabel(a.q, k)).join('、')) : a.q.answer);
    app.innerHTML = `<section class="screen result-screen"><div class="top"><button class="ghost" id="home">ホームへ</button><b>${normal ? '結果' : '復習の結果'}</b><span></span></div><p class="result-msg">${esc(message)}</p><div class="score">${score} / ${state.qs.length}</div><div class="result-list">${state.answers.map((a, i) => `<div class="review" title="問題の再現ID：${esc(a.q.replayId)}"><b>Q${i + 1} ${markOf(a)}</b>　あなたの答え：${answerView(a)}　／　正答：${correctView(a)}</div>`).join('')}</div><div class="actions result-actions">${failures.length ? '<button class="primary" id="review">まちがいだけ復習</button>' : ''}<button class="secondary" id="again">もう一度</button><button class="secondary" id="home2">ホームへ</button></div></section>`;
    document.querySelector('#home').onclick = home;
    document.querySelector('#home2').onclick = home;
    document.querySelector('#again').onclick = () => begin('normal');
    const rv = document.querySelector('#review');
    if (rv) rv.onclick = () => begin('review', failures.map(a => ({ templateId: a.q.templateId, variant: a.q.variant })), state.answers.map(a => a.q.contentKey));
    typeset();
  }

  home();
  watchMathJax();
})();
