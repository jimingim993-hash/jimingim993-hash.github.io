/* =========================================================
   한국사 퀘스트 — app.js
   스테이지 퀘스트 · 오답 보스전 · 짝짓기 · 핵심 도감
   ========================================================= */
(function () {
  'use strict';

  const KEY = 'khq_state_v1';
  const STAGES = window.STAGES || [];
  const TITLES = window.TITLES || [];
  const ENC = window.ENCYCLOPEDIA || [];
  const MATCH = window.MATCHING || {};
  const EXAM_DATE = window.EXAM_DATE || '2027-02-13T10:30:00+09:00';
  const FACTS = window.THEORY || [];

  const ALL = {};
  const BY_STAGE = {};
  STAGES.forEach(s => { BY_STAGE[s.id] = []; });
  Object.keys(window.QUESTION_BANKS || {}).forEach(k => {
    (window.QUESTION_BANKS[k] || []).forEach(q => {
      ALL[q.id] = q;
      if (BY_STAGE[q.stage]) BY_STAGE[q.stage].push(q);
    });
  });
  const TOTAL_Q = Object.keys(ALL).length;

  // 선택지 순서 섞기 — 정답이 ①에 몰리지 않도록 페이지를 열 때마다 무작위로 재배열
  Object.keys(ALL).forEach(id => {
    const q = ALL[id];
    if (q.type === 'choice' && Array.isArray(q.choices)) {
      const order = shuffle([0, 1, 2, 3]);
      const orig = q.choices.slice();
      q.choices = order.map(i => orig[i]);
      q.answer = order.indexOf(q.answer);
    }
  });

  const TIME_LIMIT = 45;      // 문제당 제한 시간(초)
  const QUEST_LEN = 10;       // 한 판 문제 수
  const BOSS_HEARTS = 5;
  const MATCH_TIME = 90;

  /* ---------------- state ---------------- */
  function defaultState() {
    return {
      v: 1, xp: 0, totalSolved: 0, totalCorrect: 0,
      stages: {}, wrong: {}, daily: {}, mini: {}, codex: {}, codexReward: {},
      qstats: {}, sound: true, createdAt: Date.now(),
      random: { len: 10, full: false, best: {}, runs: {} },
      genSpecs: {}, lastRun: {}, lastFacts: {}
    };
  }
  function loadState() {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return defaultState();
      const s = JSON.parse(raw);
      return Object.assign(defaultState(), s);
    } catch (e) { return defaultState(); }
  }
  let state = loadState();
  function ensureState() {
    if (!state.random || typeof state.random !== 'object') state.random = { len: 10, full: false, best: {}, runs: {} };
    const r = state.random;
    if ([10, 25, 50].indexOf(Number(r.len)) < 0) r.len = 10;else r.len = Number(r.len);
    r.full = !!r.full;
    if (!r.best || typeof r.best !== 'object') r.best = {};
    if (!r.runs || typeof r.runs !== 'object') r.runs = {};
    if (!state.genSpecs || typeof state.genSpecs !== 'object') state.genSpecs = {};
    if (!state.lastRun || typeof state.lastRun !== 'object') state.lastRun = {};
    if (!state.lastFacts || typeof state.lastFacts !== 'object') state.lastFacts = {};
    if (!state.wrong || typeof state.wrong !== 'object') state.wrong = {};
    if (!state.qstats || typeof state.qstats !== 'object') state.qstats = {};
    return state;
  }
  function randomPrefs() { ensureState(); return state.random; }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {}
    updateBadge();
  }
  function updateBadge() {
    const badge = document.getElementById('nav-wrong-badge');
    if (!badge) return;
    const n = Object.keys(state.wrong).length;
    badge.textContent = String(n);
    badge.classList.toggle('zero', n === 0);
  }

  /* ---------------- helpers ---------------- */
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function norm(s) {
    return String(s == null ? '' : s).toLowerCase()
      .replace(/[\s·,.\-()\[\]'"“”‘’~!?]/g, '')
      .replace(/이다$|이다\.?$|다$/, '');
  }
  function shuffle(a) {
    const r = a.slice();
    for (let i = r.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [r[i], r[j]] = [r[j], r[i]];
    }
    return r;
  }
  function todayKey(d) {
    const t = d || new Date();
    const y = t.getFullYear(), m = String(t.getMonth() + 1).padStart(2, '0'), dd = String(t.getDate()).padStart(2, '0');
    return `${y}-${m}-${dd}`;
  }
  function comma(n) { return Number(n || 0).toLocaleString('ko-KR'); }
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  function titleInfo(xp) {
    let idx = 0;
    for (let i = 0; i < TITLES.length; i++) if (xp >= TITLES[i].min) idx = i;
    const cur = TITLES[idx] || { min: 0, name: '수습 사관', icon: '📜', desc: '' };
    const next = TITLES[idx + 1] || null;
    const prog = next ? Math.max(0, Math.min(1, (xp - cur.min) / (next.min - cur.min))) : 1;
    return { idx, cur, next, prog };
  }
  function addXP(n) {
    if (!n) return;
    const before = titleInfo(state.xp).idx;
    state.xp += n;
    const after = titleInfo(state.xp).idx;
    if (after > before) {
      const t = TITLES[after];
      setTimeout(() => { toast(`🎊 칭호 승급! ${t.icon} ${t.name}`); playSound('level'); }, 420);
    }
  }
  function todayStat() {
    return state.daily[todayKey()] || { solved: 0, correct: 0 };
  }
  function streakDays() {
    let n = 0;
    const d = new Date();
    if (!state.daily[todayKey(d)] || !state.daily[todayKey(d)].solved) d.setDate(d.getDate() - 1);
    for (let i = 0; i < 400; i++) {
      const k = todayKey(d);
      if (state.daily[k] && state.daily[k].solved > 0) { n++; d.setDate(d.getDate() - 1); } else break;
    }
    return n;
  }
  function ddayInfo() {
    const exam = new Date(EXAM_DATE);
    const examDay = new Date(exam.getFullYear(), exam.getMonth(), exam.getDate());
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const days = Math.round((examDay - today) / 86400000);
    return { days };
  }
  function wrongCount(stageId) {
    return Object.keys(state.wrong).filter(id => ALL[id] && ALL[id].stage === stageId).length;
  }
  function stageStat(id) {
    return state.stages[id] || { stars: 0, best: 0, runs: 0 };
  }
  function stageProgress(stageId) {
    const qs = BY_STAGE[stageId] || [];
    let tried = 0, mastered = 0;
    qs.forEach(q => {
      const st = state.qstats[q.id];
      if (st && st.s > 0) tried++;
      if (st && st.c > 0) mastered++;
    });
    return { total: qs.length, tried, mastered, pct: qs.length ? Math.round(tried / qs.length * 100) : 0 };
  }
  function isDesktopView() { return window.matchMedia('(min-width: 1000px)').matches; }
  function addWrong(qid) {
    const prev = state.wrong[qid] || { n: 0, at: 0 };
    state.wrong[qid] = { n: prev.n + 1, at: Date.now() };
  }
  function removeWrong(qid) { delete state.wrong[qid]; }

  function recordAnswer(q, ok) {
    state.totalSolved++;
    if (ok) state.totalCorrect++;
    const dk = todayKey();
    const d = state.daily[dk] || { solved: 0, correct: 0 };
    d.solved++; if (ok) d.correct++;
    state.daily[dk] = d;
    const qs = state.qstats[q.id] || { s: 0, c: 0 };
    qs.s++; if (ok) qs.c++;
    state.qstats[q.id] = qs;
  }

  /* =========================================================
     이론 변형 문제 — 도감(theory.js) 이론 안에서만 만든다
     ========================================================= */
  const FACT = {};
  FACTS.forEach(f => { FACT[f.id] = f; });
  const GENQ = {};
  const CAT_NOUN = { '시대': '시대', '인물': '인물', '사건': '사건', '제도': '제도', '문화유산': '문화유산', '나라·단체': '나라·단체' };
  /* 받침에 맞춰 조사를 고른다 (시대과 → 시대와) */
  function josa(word, withJong, withoutJong) {
    const w = String(word || '').trim();
    const ch = w.charCodeAt(w.length - 1);
    if (ch >= 0xAC00 && ch <= 0xD7A3) return w + ((ch - 0xAC00) % 28 ? withJong : withoutJong);
    return w + withJong;
  }

  function srcLabelOf(srcId) {
    const c = ENC.find(x => x.id === srcId);
    if (!c) return '핵심 도감';
    const t = c.title || '';
    const m = t.match(/[가-힣ⅠⅡⅢⅣⅤⅥⅦⅧⅨ]/);
    return (m ? t.slice(t.indexOf(m[0])) : t).trim();
  }
  function hash36(str) {
    let h = 5381;
    for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) >>> 0;
    return h.toString(36);
  }
  /* 오답 선지는 같은 분류에서만 고른다 — 같은 단원 우선, 모자라면 같은 분류의 다른 단원 */
  function variantPool(f, need) {
    const same = shuffle(FACTS.filter(x => x.id !== f.id && x.cat === f.cat && x.stage === f.stage));
    const cat = shuffle(FACTS.filter(x => x.id !== f.id && x.cat === f.cat && x.stage !== f.stage));
    return same.concat(cat).slice(0, need);
  }

  /* spec → 문제 객체. 저장된 spec 만으로 언제든 똑같이 되살릴 수 있게 만든다(오답 보스전·재방문 대비) */
  function buildFromSpec(id, spec) {
    if (!spec || !FACT[spec.f]) return null;
    const f = FACT[spec.f];
    const label = srcLabelOf(f.src);
    const base = { id, stage: f.stage, gen: true, catLabel: f.cat, srcLabel: label, keys: `${f.term} · 도감 ${label}` };
    const opts = (spec.o || []).map(x => FACT[x]).filter(Boolean);

    if (spec.d === 'pair') {
      // 4개의 (용어 — 설명) 짝 중 하나만 어긋나게 만든 "옳지 않은 것" 유형
      if (spec.o.length !== 4) return null;
      const choices = spec.o.map(pair => {
        const t = FACT[pair[0]], d = FACT[pair[1]];
        return `${t.term} — ${d.desc}`;
      });
      let wrongIdx = -1;
      spec.o.forEach((pair, i) => { if (pair[0] !== pair[1]) wrongIdx = i; });
      if (wrongIdx < 0) return null;
      const wt = FACT[spec.o[wrongIdx][0]], wd = FACT[spec.o[wrongIdx][1]];
      return Object.assign(base, {
        type: 'choice',
        prompt: `다음 ${josa(CAT_NOUN[f.cat] || '항목', '과', '와')} 설명의 연결이 옳지 않은 것은?`,
        passage: '', choices,
        answer: wrongIdx,
        explain: `‘${wt.term}’에 ‘${wd.desc}’가 어울리지 않는다. 그 설명은 ‘${wd.term}’에 해당한다.`
      });
    }
    if (opts.length < 4) return null;
    const a = Number(spec.a) >= 0 ? Number(spec.a) : 0;
    if (spec.d === 'desc2term') {
      return Object.assign(base, {
        type: 'choice', prompt: '다음 설명에 해당하는 것은?', passage: f.desc,
        choices: opts.map(o => o.term), answer: a,
        explain: `정답은 ‘${f.term}’. ${f.desc}.`
      });
    }
    if (spec.d === 'term2desc') {
      return Object.assign(base, {
        type: 'choice', prompt: `다음 중 ‘${f.term}’에 대한 설명으로 옳은 것은?`, passage: '',
        choices: opts.map(o => o.desc), answer: a,
        explain: `‘${f.term}’ — ${f.desc}.`
      });
    }
    if (spec.d === 'blank' || spec.d === 'blankT') {
      if (!f.fact || f.fact.indexOf(f.term) < 0) return null;
      const sentence = f.fact.replace(f.term, '(  )');
      if (spec.d === 'blankT') {
        return Object.assign(base, {
          type: 'blank', prompt: sentence, answers: [f.term],
          hint: `${f.term.length}글자 · ${CAT_NOUN[f.cat] || '핵심 키워드'}`,
          explain: `빈칸은 ‘${f.term}’. ${f.desc}.`
        });
      }
      return Object.assign(base, {
        type: 'choice', prompt: '빈칸에 들어갈 말로 옳은 것은?', passage: sentence,
        choices: opts.map(o => o.term), answer: a,
        explain: `빈칸은 ‘${f.term}’. ${f.desc}.`
      });
    }
    return null;
  }

  /* 변형 문제 1개 생성 + ALL 등록 + spec 저장 */
  function makeVariant(dir, f) {
    const need = dir === 'pair' ? 5 : 3;
    const pool = variantPool(f, need);
    if (pool.length < need) return null;
    let spec;
    if (dir === 'pair') {
      const three = pool.slice(0, 3).map(x => [x.id, x.id]);
      // 어긋난 짝: 4번째 항목의 용어 + 보기에 나오지 않는 5번째 항목의 설명
      const termFact = pool[3];
      const descFact = pool[4];
      const pairs = shuffle(three.concat([[termFact.id, descFact.id]]));
      spec = { d: 'pair', f: f.id, o: pairs };
    } else {
      const order = shuffle([f].concat(pool.slice(0, 3)));
      spec = { d: dir, f: f.id, o: order.map(x => x.id), a: order.indexOf(f) };
    }
    const key = 'g' + hash36(spec.d + '|' + spec.f + '|' + JSON.stringify(spec.o) + '|' + (spec.a | 0));
    let q = GENQ[key] || ALL[key];
    if (!q) { q = buildFromSpec(key, spec); if (!q) return null; }
    GENQ[key] = q; ALL[key] = q;
    state.genSpecs[key] = spec;
    return key;
  }

  /* 한 판에 넣을 변형 문제 묶음 (같은 사실이 한 판에 두 번 나오지 않게) */
  function makeVariants(count, stageId, avoidFacts) {
    if (count <= 0) return [];
    const avoid = new Set(avoidFacts || []);
    const all = shuffle(FACTS.filter(f => !stageId || f.stage === Number(stageId)));
    const fresh = all.filter(f => !avoid.has(f.id));
    const ordered = fresh.concat(all.filter(f => avoid.has(f.id)));
    const out = [], used = new Set();
    for (let i = 0; i < ordered.length && out.length < count; i++) {
      const f = ordered[i];
      if (used.has(f.id)) continue;
      const dirs = shuffle(['desc2term', 'term2desc', 'pair'].concat(
        (f.fact && f.fact.indexOf(f.term) >= 0) ? ['blank', 'blankT'] : []));
      let id = null;
      for (let d = 0; d < dirs.length && !id; d++) id = makeVariant(dirs[d], f);
      if (!id) continue;
      used.add(f.id);
      out.push({ id, fact: f.id });
    }
    return out;
  }

  function pruneGenSpecs() {
    const ids = Object.keys(state.genSpecs);
    if (ids.length <= 260) return;
    const keepWrong = ids.filter(id => state.wrong[id]);
    const rest = ids.filter(id => !state.wrong[id]).slice(-120);
    const keep = new Set(keepWrong.concat(rest));
    ids.forEach(id => { if (!keep.has(id)) delete state.genSpecs[id]; });
  }
  function rebuildGenSpecs() {
    Object.keys(state.genSpecs).forEach(id => {
      const q = buildFromSpec(id, state.genSpecs[id]);
      if (q) { ALL[id] = q; GENQ[id] = q; }
    });
  }

  /* ---------------- sound ---------------- */
  let audioCtx = null;
  function playSound(type) {
    if (!state.sound) return;
    try {
      if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state === 'suspended') audioCtx.resume();
      const now = audioCtx.currentTime;
      const beep = (freq, t0, dur, vol, wave) => {
        const o = audioCtx.createOscillator(), g = audioCtx.createGain();
        o.type = wave || 'sine'; o.frequency.value = freq;
        g.gain.setValueAtTime(0.0001, now + t0);
        g.gain.exponentialRampToValueAtTime(vol, now + t0 + 0.015);
        g.gain.exponentialRampToValueAtTime(0.0001, now + t0 + dur);
        o.connect(g); g.connect(audioCtx.destination);
        o.start(now + t0); o.stop(now + t0 + dur + 0.02);
      };
      if (type === 'correct') { beep(659, 0, .14, .07); beep(880, .09, .18, .07); }
      else if (type === 'wrong') { beep(196, 0, .2, .08, 'triangle'); beep(147, .12, .22, .06, 'triangle'); }
      else if (type === 'level') { beep(523, 0, .13, .07); beep(659, .1, .13, .07); beep(784, .2, .2, .08); beep(1046, .32, .28, .07); }
      else if (type === 'tap') { beep(440, 0, .06, .035); }
    } catch (e) {}
  }

  /* ---------------- toast & modal ---------------- */
  let toastTimer = null;
  function toast(msg) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2100);
  }
  function openResetModal() {
    const root = document.getElementById('modal-root');
    root.innerHTML = `<div class="modal-back" data-action="reset-cancel-backdrop">
      <div class="modal" role="dialog" aria-modal="true" aria-label="기록 초기화 확인">
        <h3>🔄 기록을 초기화할까요?</h3>
        <p>레벨·XP·스테이지 별점·오답 보스 목록·짝짓기 기록·도감 읽음 표시가 <b>모두 삭제</b>되고 되돌릴 수 없어요. 문제와 도감 내용은 그대로 남습니다.</p>
        <div class="btn-row">
          <button type="button" class="btn btn-ghost" data-action="reset-cancel">취소</button>
          <button type="button" class="btn btn-accent" data-action="reset-confirm">초기화</button>
        </div>
      </div>
    </div>`;
  }
  function closeModal() { document.getElementById('modal-root').innerHTML = ''; }

  /* ---------------- navigation ---------------- */
  function parseHash() {
    let h = (location.hash || '').replace(/^#\/?/, '');
    const parts = h.split('/');
    return { view: parts[0] || 'home', param: parts[1] ? decodeURIComponent(parts[1]) : null };
  }
  function go(path) { location.hash = '#/' + path; }
  const VALID = ['home', 'stages', 'stage', 'quest', 'boss', 'match', 'codex', 'random'];
  function updateNav(view) {
    let active = view;
    if (view === 'stage' || view === 'quest') active = 'stages';
    if (!VALID.includes(active)) active = 'home';
    $$('#gnav button').forEach(b => b.classList.toggle('active', b.getAttribute('data-nav') === active));
  }

  /* ---------------- timers ---------------- */
  let tickTimer = null;
  function clearTimer() { if (tickTimer) { clearInterval(tickTimer); tickTimer = null; } }
  let onTimeoutCb = null;

  function startTimer(seconds, onTimeout, paint) {
    clearTimer();
    let left = seconds;
    onTimeoutCb = onTimeout;
    if (paint) paint(left, seconds);
    tickTimer = setInterval(() => {
      left -= 1;
      if (paint) paint(Math.max(0, left), seconds);
      if (left <= 0) {
        clearTimer();
        if (onTimeoutCb) { const cb = onTimeoutCb; onTimeoutCb = null; cb(); }
      }
    }, 1000);
    return () => left;
  }

  /* =========================================================
     ROUTER
     ========================================================= */
  function route() {
    clearTimer();
    const { view, param } = parseHash();
    updateNav(view);
    const app = document.getElementById('app');

    if (view === 'quest') {
      if (param === 'random') {
        if (!quest || quest.mode !== 'random' || quest.done) quest = newRandomQuest();
        renderQuestView();
        window.scrollTo(0, 0);
        return;
      }
      const sid = Number(param);
      if (!BY_STAGE[sid] || !BY_STAGE[sid].length) { go('stages'); return; }
      if (!quest || quest.stageId !== sid || quest.mode === 'random' || quest.done) quest = newQuest(sid);
      renderQuestView();
      window.scrollTo(0, 0);
      return;
    }
    quest = null;

    if (view === 'boss') {
      if (!boss || boss.done) boss = newBoss();
      renderBossView();
      window.scrollTo(0, 0);
      return;
    }
    boss = null;

    if (view === 'match') {
      renderMatchView();
      window.scrollTo(0, 0);
      return;
    }
    match = null;

    if (view === 'codex') {
      if (param && ENC.some(c => c.id === param)) { codexActive = param; codexOpen.add(param); }
      renderCodexView();
      window.scrollTo(0, 0);
      if (param && !isDesktopView()) {
        setTimeout(() => {
          const el = document.getElementById('enc-' + param);
          if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 120);
      }
      return;
    }

    if (view === 'stage') {
      const sid = Number(param);
      if (!BY_STAGE[sid]) { go('stages'); return; }
      renderBrief(sid);
      window.scrollTo(0, 0);
      return;
    }

    if (view === 'stages') { renderStagesView(); window.scrollTo(0, 0); return; }

    if (view === 'random') { renderRandomBrief(); window.scrollTo(0, 0); return; }

    renderHome();
    window.scrollTo(0, 0);
  }

  /* =========================================================
     HOME
     ========================================================= */
  function starsHtml(n) {
    let h = '';
    for (let i = 0; i < 3; i++) h += `<span class="${i < n ? 'on' : ''}">★</span>`;
    return `<span class="stars" aria-label="별점 ${n}개">${h}</span>`;
  }
  function stageCardHtml(s) {
    const st = stageStat(s.id);
    const wc = wrongCount(s.id);
    const pr = stageProgress(s.id);
    const cleared = pr.total > 0 && pr.tried >= pr.total;
    return `<button type="button" class="stage-card" style="--tone:${s.tone}" data-action="stage" data-id="${s.id}">
      <span class="stage-no">
        <span class="ico">${s.icon}</span>
        <span class="num">${s.no}</span>
        <span class="era">${esc(s.era)}</span>
      </span>
      <span class="stage-info">
        <span class="s-top"><h3>${esc(s.title)}</h3></span>
        <p>${esc(s.desc)}</p>
        <span class="stage-prog" aria-label="진행률 ${pr.pct}%">
          <span class="sp-track"><span class="sp-fill" style="width:${pr.pct}%"></span></span>
          <span class="sp-txt"><b>${pr.pct}%</b> <small>${pr.tried}/${pr.total}문항</small></span>
        </span>
        <span class="stage-meta">
          <span class="chip">📚 ${BY_STAGE[s.id].length}문항</span>
          ${cleared ? `<span class="chip rand">🎲 무한 랜덤 복습</span>` : ''}
          ${st.runs ? `<span class="chip gold">최고 ${st.best}/${QUEST_LEN}</span>` : ''}
          ${wc ? `<span class="chip red">👹 오답 ${wc}</span>` : ''}
        </span>
      </span>
      <span class="stage-side">
        ${starsHtml(st.stars)}
        <span class="best">${st.runs ? `${st.runs}회 도전` : '첫 도전을 기다리는 중'}</span>
        <span class="go-arrow">${cleared ? '🎲 랜덤 복습 →' : '도전하기 →'}</span>
      </span>
    </button>`;
  }

  function renderHome() {
    const ti = titleInfo(state.xp);
    const ts = todayStat();
    const streak = streakDays();
    const acc = state.totalSolved ? Math.round(state.totalCorrect / state.totalSolved * 100) : 0;
    const wrongTotal = Object.keys(state.wrong).length;
    const dd = ddayInfo();
    const ddayTxt = dd.days > 0 ? `D-${dd.days}` : (dd.days === 0 ? 'D-DAY' : `D+${-dd.days}`);
    const readCount = ENC.filter(c => state.codex[c.id]).length;
    const readPct = Math.round(readCount / ENC.length * 100);
    const recStage = STAGES.find(s => stageStat(s.id).stars < 3) || STAGES[0];
    const recCodex = ENC.find(c => !state.codex[c.id]) || ENC[0];
    const info = window.EXAM_INFO || {};

    document.getElementById('app').innerHTML = `
      <section class="hero">
        <div class="hero-grid">
          <div>
            <span class="eyebrow">한능검 심화 · 게임형 학습</span>
            <h1>역사는 <em>콤보</em>로,<br>합격은 <em>오답 격파</em>로.</h1>
            <p class="lead">회독·인출·오답 반복을 그대로 게임으로 옮겼어요. 7개 시대 ${TOTAL_Q}문항 퀘스트를 깨고, 틀린 문제는 오답 보스전에서 직접 격파하고, 노션 단권화 전체 내용을 <b>핵심 도감</b>에서 빠짐없이 회독하세요.</p>
            <div class="hero-pills">
              <span class="hero-pill">📚 <b>${TOTAL_Q}</b>문항 수록</span>
              <button type="button" class="hero-pill hero-pill-btn" data-nav="stages" title="시대별 스테이지 보기">⚔️ 7개 시대 스테이지</button>
              <button type="button" class="hero-pill hero-pill-btn" data-nav="random" title="전 범위 랜덤 챌린지 열기">🎲 전 범위 랜덤 챌린지</button>
              <button type="button" class="hero-pill hero-pill-btn" data-nav="boss" title="오답 보스전 열기">👹 오답 보스전</button>
              <button type="button" class="hero-pill hero-pill-btn" data-nav="codex" title="핵심 도감 펼치기">📖 도감 ${ENC.length}장</button>
            </div>
            <div class="btn-row">
              <button type="button" class="btn btn-accent btn-lg" data-action="stage" data-id="${recStage.id}">⚔️ ${recStage.no} 스테이지 도전</button>
              <button type="button" class="btn btn-rand btn-lg" data-nav="random">🎲 전 범위 랜덤 챌린지</button>
              ${wrongTotal ? `<button type="button" class="btn btn-primary btn-lg" data-action="nav-boss">👹 오답 보스 ${wrongTotal}마리 격파</button>` : `<button type="button" class="btn btn-ghost btn-lg" data-nav="codex">📖 도감 펼치기</button>`}
            </div>
          </div>
          <aside class="hero-card" aria-label="시험 정보">
            <div class="hero-card-top">
              <span class="seal-sm">史</span>
              <div><strong>${esc(info.round || '제82회')} ${esc(info.name || '한국사능력검정시험 심화')}</strong><small>${esc(info.date || '2027. 2. 13. (토)')}</small></div>
            </div>
            <div class="exam-line"><span>시험일</span><b>${esc(info.date || '2027. 2. 13. (토) 10:30~11:50')}</b></div>
            <div class="exam-line"><span>원서접수</span><b>${esc(info.apply || '2027. 1. 12. ~ 1. 19.')}</b></div>
            <div class="exam-line"><span>합격 기준</span><b>1급 80 · 2급 70 · 3급 60점</b></div>
            <div class="exam-dday"><span>시험까지</span><b>${ddayTxt}</b></div>
            <div class="mini-note">모든 기록은 이 브라우저에만 저장돼요. 서버·로그인 없이 바로 시작!</div>
          </aside>
        </div>
      </section>

      <section class="player-card" aria-label="내 성장 기록">
        <div class="player-id">
          <div class="title-emblem" aria-hidden="true">${ti.cur.icon}</div>
          <div>
            <div class="pt">Lv.${ti.idx + 1} · 나의 칭호</div>
            <div class="pname">${esc(ti.cur.name)}</div>
            <div class="pdesc">${esc(ti.cur.desc)}</div>
          </div>
        </div>
        <div class="xp-area">
          <div class="xp-row">
            <span>경험치 <b>${comma(state.xp)} XP</b></span>
            <span>${ti.next ? `다음 칭호 <b>${esc(ti.next.name)}</b>까지 ${comma(ti.next.min - state.xp)} XP` : `최고 칭호 달성! 🏆`}</span>
          </div>
          <div class="xp-bar"><div class="xp-fill" style="width:${Math.round(ti.prog * 100)}%"></div></div>
          <div class="stat-grid">
            <div class="stat-box"><div class="s-label">📝 오늘 푼 문제</div><div class="s-value">${ts.solved}<small>문제</small></div></div>
            <div class="stat-box gold"><div class="s-label">🔥 연속 학습</div><div class="s-value">${streak}<small>일</small></div></div>
            <div class="stat-box green"><div class="s-label">🎯 누적 정답률</div><div class="s-value">${acc}<small>%</small></div></div>
            <div class="stat-box red"><div class="s-label">👹 오답 보스 HP</div><div class="s-value">${wrongTotal}<small>마리</small></div></div>
          </div>
        </div>
      </section>

      <div class="home-dash">
        <div class="dash-main">
          <div class="sec-head">
            <h2>시대별 스테이지 <span class="n">7 STAGES</span></h2>
            <button type="button" class="more" data-nav="stages">전체 보기 →</button>
          </div>
          <div class="stage-list stage-grid stage-grid--home">
            ${STAGES.map(stageCardHtml).join('')}
          </div>
        </div>
        <aside class="dash-side" aria-label="학습 대시보드">
          <div class="dash-quick">
            <div class="sec-head">
              <h2>오늘 바로 할 것 <span class="n">추천</span></h2>
            </div>
            <div class="quick-grid">
              <button type="button" class="quick-card rand" data-nav="random">
                <span class="q-ico">🎲</span>
                <strong>전 범위 랜덤 챌린지</strong>
                <span>선사~현대 ${TOTAL_Q}문항을 섞어 10·25·50문제로. 도감 이론에서 만든 변형 문제가 섞여 매번 다르게 나와요.</span>
                <span class="go">랜덤 챌린지 열기 →</span>
              </button>
              <button type="button" class="quick-card red" data-action="stage" data-id="${recStage.id}">
                <span class="q-ico">${recStage.icon}</span>
                <strong>${recStage.no} ${esc(recStage.title)}</strong>
                <span>${esc(recStage.desc)}</span>
                <span class="go">10문제 타임어택 도전 →</span>
              </button>
              <button type="button" class="quick-card blue" data-action="nav-boss">
                <span class="q-ico">👹</span>
                <strong>오답 보스전 ${wrongTotal ? `· ${wrongTotal}마리` : '· 격파 완료'}</strong>
                <span>${wrongTotal ? '틀린 문제만 모아 다시 맞혀야 격파! 보스 HP를 0으로 만들면 오답이 사라져요.' : '지금은 쌓인 오답이 없어요. 퀘스트에서 틀린 문제가 여기에 자동으로 쌓여요.'}</span>
                <span class="go">보스전 열기 →</span>
              </button>
              <button type="button" class="quick-card green" data-action="codex-open" data-id="${recCodex.id}">
                <span class="q-ico">📖</span>
                <strong>핵심 도감 회독 ${readCount}/${ENC.length}</strong>
                <span>${esc(recCodex.title)} — ${esc(recCodex.desc)}. 노션 단권화 원문을 빠짐없이 담았어요.</span>
                <span class="go">${readCount ? '다음 도감 카드 펼치기 →' : '첫 카드 펼치기 →'}</span>
              </button>
            </div>
          </div>
          <div class="dash-card dash-boss ${wrongTotal ? '' : 'is-clear'}">
            <div class="dash-head">
              <span class="dash-ico">👹</span>
              <div><strong>오답 보스 HP</strong><small>틀린 문제 하나가 보스 HP 1</small></div>
            </div>
            <div class="dash-hp-row">
              <div class="dash-hp-track"><div class="dash-hp-fill" style="width:${wrongTotal ? 100 : 0}%"></div></div>
              <b class="dash-hp-num">${wrongTotal}<small>마리</small></b>
            </div>
            <p class="dash-desc">${wrongTotal ? '보스전에서 다시 맞히면 HP가 1씩 줄고 오답이 사라져요.' : '격파할 오답이 없어요. 퀘스트에서 틀린 문제가 여기에 쌓여요.'}</p>
            <button type="button" class="btn btn-primary btn-sm dash-btn" data-action="nav-boss">👹 ${wrongTotal ? '오답 보스전 열기' : '오답 보스전 보기'} →</button>
          </div>
          <div class="dash-card dash-codex">
            <div class="dash-head">
              <span class="dash-ico green">📖</span>
              <div><strong>핵심 도감 회독</strong><small>${readCount} / ${ENC.length}장 읽음</small></div>
            </div>
            <div class="dash-hp-row">
              <div class="dash-hp-track"><div class="dash-hp-fill green" style="width:${readPct}%"></div></div>
              <b class="dash-hp-num">${readPct}<small>%</small></b>
            </div>
            <p class="dash-desc">${readCount >= ENC.length ? '18장 모두 회독 완료! 🏆' : `다음 카드 · ${esc(recCodex.title)}`}</p>
            <button type="button" class="btn btn-ghost btn-sm dash-btn" data-action="codex-open" data-id="${recCodex.id}">📖 ${readCount ? '이어서 회독하기' : '첫 카드 펼치기'} →</button>
          </div>
        </aside>
      </div>

      <div class="foot-actions">
        <div>🔒 모든 학습 기록은 이 브라우저(localStorage)에만 저장됩니다 · 서버비 0원</div>
        <div class="btn-row">
          <button type="button" class="btn btn-ghost btn-sm" data-nav="codex">📖 도감에서 4회독 로드맵 보기</button>
          <button type="button" class="danger-link" data-action="reset-open">기록 초기화</button>
        </div>
      </div>
    `;
  }

  /* =========================================================
     STAGES + BRIEF
     ========================================================= */
  function renderStagesView() {
    const dd = ddayInfo();
    const ddayTxt = dd.days > 0 ? `D-${dd.days}` : (dd.days === 0 ? 'D-DAY' : `D+${-dd.days}`);
    const wrongTotal = Object.keys(state.wrong).length;
    const totalTried = STAGES.reduce((a, s) => a + stageProgress(s.id).tried, 0);
    const totalPct = TOTAL_Q ? Math.round(totalTried / TOTAL_Q * 100) : 0;
    document.getElementById('app').innerHTML = `
      <div class="page-head">
        <div>
          <span class="eyebrow">STAGE MAP</span>
          <h1>7개 시대, 한능검 심화 전 범위</h1>
          <p>각 스테이지에는 ${Math.min(...STAGES.map(s => BY_STAGE[s.id].length))}~${Math.max(...STAGES.map(s => BY_STAGE[s.id].length))}문항이 수록돼 있고, 한 판에 10문제가 출제돼요. 틀린 문제는 자동으로 오답 보스전에 쌓입니다.</p>
        </div>
        <div class="stage-summary">
          <span class="chip gold">📚 총 ${TOTAL_Q}문항</span>
          <span class="chip green">📈 전체 진행률 ${totalPct}%</span>
          <span class="chip ${wrongTotal ? 'red' : ''}">👹 오답 ${wrongTotal}마리</span>
          <span class="chip">⏳ ${ddayTxt}</span>
        </div>
      </div>
      <div class="stage-list stage-grid stage-grid--wide">${STAGES.map(stageCardHtml).join('')}</div>
      <div class="rand-banner">
        <div class="rb-ico">🎲</div>
        <div class="rb-body">
          <strong>전 범위 랜덤 챌린지</strong>
          <p>${TOTAL_Q}문항을 시대 구분 없이 섞어 풀고, 도감 이론에서 새로 만든 변형 문제로 같은 개념을 다른 각도에서 다시 확인해요.</p>
        </div>
        <button type="button" class="btn btn-rand" data-nav="random">🎲 랜덤 챌린지 →</button>
      </div>
      <div class="tip-box" style="margin-top:18px">
        <span class="ti">💡</span>
        <div><b>별점 기준</b> — 10문제 중 10개 정답 ★★★ · 8~9개 ★★ · 6~7개 ★ · 5개 이하 ☆. 한 판을 마칠 때마다 최고 기록만 갱신되고, 도감으로 개념을 잡은 뒤 도전하면 훨씬 수월해요.</div>
      </div>
    `;
  }

  function renderBrief(sid) {
    const s = STAGES.find(x => x.id === sid);
    const st = stageStat(sid);
    const wc = wrongCount(sid);
    const mini = state.mini[sid];
    const encCard = ENC.find(c => c.stage === sid);
    const pr = stageProgress(sid);
    const cleared = pr.total > 0 && pr.tried >= pr.total;
    document.getElementById('app').innerHTML = `
      <button type="button" class="crumb" data-nav="stages">← 스테이지 목록</button>
      <section class="brief-hero" style="--tone:${s.tone}" data-num="${s.no}">
        <div class="brief-top">
          <div class="brief-icon">${s.icon}</div>
          <div>
            <div class="era">STAGE ${s.no} · ${esc(s.era)}</div>
            <h1>${esc(s.full)}</h1>
            ${cleared ? `<div class="clear-badge">🎲 무한 랜덤 복습 열림 <small>문항 ${pr.total}개를 모두 풀었어요</small></div>` : ''}
          </div>
        </div>
        <p class="desc">${esc(s.desc)}</p>
        <div class="topic-chips">${s.topics.map(t => `<span class="topic-chip"># ${esc(t)}</span>`).join('')}</div>
      </section>

      <div class="brief-grid">
        <div class="brief-stat"><small>수록 문항</small><b>${BY_STAGE[sid].length}문항</b></div>
        <div class="brief-stat"><small>내 최고 별점</small><b>${starsHtml(st.stars)}</b></div>
        <div class="brief-stat"><small>최고 점수</small><b>${st.runs ? st.best + ' / ' + QUEST_LEN : '—'}</b></div>
        <div class="brief-stat"><small>이 단원 오답</small><b style="color:${wc ? 'var(--red-deep)' : 'var(--green)'}">${wc}마리</b></div>
      </div>

      <div class="brief-actions">
        <button type="button" class="btn btn-accent btn-lg" data-action="start-quest" data-id="${sid}">${cleared ? '🎲 무한 랜덤 복습 시작' : '⚔️ 10문제 타임어택 도전'}</button>
        <button type="button" class="btn btn-rand btn-lg" data-nav="random">🎲 전 범위 랜덤 챌린지</button>
        <button type="button" class="btn btn-ghost btn-lg" data-action="match-stage-go" data-id="${sid}">🎴 짝짓기 챌린지${mini ? ` (최고 ${mini.bestTime}초)` : ''}</button>
        ${encCard ? `<button type="button" class="btn btn-ghost btn-lg" data-action="codex-open" data-id="${encCard.id}">📖 이 단원 도감 보기</button>` : `<button type="button" class="btn btn-ghost btn-lg" data-nav="codex">📖 핵심 도감 보기</button>`}
      </div>

      <div class="tip-box">
        <span class="ti">🎮</span>
        <div>
          <b>진행 방식</b> — 한 판에 ${QUEST_LEN}문제가 무작위 출제(사료·키워드 4지선다 + 빈칸 채우기)되고, 문제당 <b>${TIME_LIMIT}초</b> 제한이 있어요. 연속 정답은 <b>콤보 2x → 3x → 4x</b> 경험치! 빠르게 맞히면 속도 보너스도 붙어요.<br>
          <b>틀린 문제</b>는 자동으로 <b>오답 보스전</b>에 쌓이고, 보스전에서 다시 맞혀야 격파(오답 삭제)됩니다.<br>
          ${cleared
            ? `<b>🎲 무한 랜덤 복습</b> — 이 단원 ${pr.total}문항을 모두 풀었어요. 이제 매 판 절반은 도감 이론에서 새로 만든 변형 문제(방향을 바꿔 묻기·빈칸·옳지 않은 짝 찾기)로 나와서, 같은 문제를 그대로 반복하지 않아요.`
            : `<b>🎲 무한 랜덤 복습</b> — 이 단원 ${pr.total}문항을 한 번씩 다 풀면 열려요. 다 푼 뒤에는 이론에서 만든 새 문제가 섞여 나옵니다.`}
        </div>
      </div>
    `;
  }

  /* =========================================================
     RANDOM CHALLENGE — 전 범위 랜덤
     ========================================================= */
  function renderRandomBrief() {
    const rp = randomPrefs();
    const len = Number(rp.len);
    const pool = basePoolAll();
    const tried = pool.filter(q => solvedCount(q) > 0).length;
    const pct = pool.length ? Math.round(tried / pool.length * 100) : 0;
    const lens = [
      { n: 10, name: '빠른 복습', desc: '이동 중·쉬는 시간에 한 판' },
      { n: 25, name: '실전 하프', desc: '실제 50문항의 절반' },
      { n: 50, name: '실전 풀 모의', desc: '실제 시험과 같은 문항 수' }
    ];
    document.getElementById('app').innerHTML = `
      <button type="button" class="crumb" data-nav="stages">← 스테이지 목록</button>
      <div class="page-head rand-head">
        <div>
          <span class="eyebrow">RANDOM CHALLENGE</span>
          <h1>전 범위 랜덤 챌린지 🎲</h1>
          <p>선사시대부터 현대사까지 <b>${TOTAL_Q}문항</b>을 시대 구분 없이 섞어 냅니다.
          문항을 다 외워 버린 뒤에도 지루해지지 않도록, <b>도감 이론 안에서 새로 만든 변형 문제</b>가 매 판 섞여 나와요
          — 방향을 바꿔 묻기, 빈칸 채우기, 옳지 않은 짝 찾기. 도감에 없는 내용은 절대 나오지 않습니다.</p>
        </div>
        <div class="stage-summary">
          <span class="chip gold">📚 총 ${TOTAL_Q}문항</span>
          <span class="chip green">📈 시도 ${tried}/${TOTAL_Q} · ${pct}%</span>
          <span class="chip rand">🎲 이론 카드 ${FACTS.length}개</span>
        </div>
      </div>

      <div class="rand-card">
        <div class="rc-sec">
          <div class="rc-label">문제 수</div>
          <div class="len-grid">
            ${lens.map(x => `<button type="button" class="len-btn ${x.n === len ? 'active' : ''}" data-action="random-len" data-id="${x.n}">
              <b>${x.n}</b><span>${x.name}</span><em>${x.desc}</em>
            </button>`).join('')}
          </div>
        </div>

        <div class="rc-sec">
          <div class="rc-label">출제 방식</div>
          <div class="rand-toggle-row">
            <button type="button" class="rand-toggle ${rp.full ? 'on' : ''}" data-action="random-full" aria-pressed="${rp.full}">
              <span class="rt-switch" aria-hidden="true"></span>
              <span class="rt-body">
                <b>완전 랜덤</b>
                <span>${rp.full ? `${TOTAL_Q}문항을 푼 횟수와 상관없이 완전히 무작위로 뽑아요.` : '아직 안 푼 문제를 먼저, 덜 푼 문제를 다음으로 뽑아요.'}</span>
              </span>
            </button>
          </div>
          <p class="rc-note">한 판 ${len}문제 중 약 ${Math.round(len * RANDOM_VARIANT_RATIO)}문제는 도감 이론 변형 문제로 나와요. 틀린 문제는 지금처럼 <b>오답 보스전</b>에 자동으로 쌓입니다.</p>
        </div>

        <div class="rc-sec">
          <div class="rc-label">내 최고 기록</div>
          <div class="best-row">
            ${lens.map(x => `<span class="best-chip ${x.n === len ? 'active' : ''}"><b>${x.n}문제</b> ${rp.best[x.n] != null ? `${rp.best[x.n]}정답` : '—'}${rp.runs[x.n] ? ` <small>${rp.runs[x.n]}회</small>` : ''}</span>`).join('')}
          </div>
        </div>

        <button type="button" class="btn btn-rand btn-lg rc-start" data-action="start-random">🎲 ${len}문제 랜덤 챌린지 시작</button>
        <p class="boss-note">문제당 ${TIME_LIMIT}초 · 콤보 2x → 3x → 4x 경험치 · 키보드 1~4 / Enter 단축키 그대로 · 기록은 이 브라우저에만 저장됩니다.</p>
      </div>
    `;
  }

  /* =========================================================
     QUEST
     ========================================================= */
  let quest = null;

  const RANDOM_VARIANT_RATIO = 0.4;   // 전 범위 랜덤 챌린지에서 이론 변형 문제 비중

  function isStageCleared(stageId) {
    const p = stageProgress(stageId);
    return p.total > 0 && p.tried >= p.total;
  }
  function solvedCount(q) { const st = state.qstats[q.id]; return st ? st.s : 0; }

  /* 안 푼 문제 우선 → 덜 푼 문제 순. 직전 판에 나온 문제는 뒤로 민다. */
  function orderBase(pool, avoidIds) {
    const avoid = new Set(avoidIds || []);
    const fresh = pool.filter(q => !avoid.has(q.id));
    const seen = pool.filter(q => avoid.has(q.id));
    const unattempted = shuffle(fresh.filter(q => solvedCount(q) === 0));
    const rest = shuffle(fresh.filter(q => solvedCount(q) > 0)).sort((a, b) => solvedCount(a) - solvedCount(b));
    return unattempted.concat(rest, shuffle(seen));
  }
  function orderBaseFull(pool, avoidIds) {
    const avoid = new Set(avoidIds || []);
    return shuffle(pool.filter(q => !avoid.has(q.id))).concat(shuffle(pool.filter(q => avoid.has(q.id))));
  }

  function pickQuestions(stageId, n, avoidIds) {
    const pool = BY_STAGE[stageId] || [];
    return orderBase(pool, avoidIds).slice(0, Math.min(n, pool.length));
  }

  function basePoolAll() {
    const out = [];
    STAGES.forEach(s => { (BY_STAGE[s.id] || []).forEach(q => out.push(q)); });
    return out;
  }

  function questShell(mode, stageId, qids, extra) {
    return Object.assign({
      mode, stageId, qids, idx: 0, correct: 0, combo: 0, maxCombo: 0,
      xp: 0, locked: false, timeLeft: TIME_LIMIT, done: false,
      wrongThisRun: [], results: [], startedAt: Date.now()
    }, extra || {});
  }

  function newQuest(stageId) {
    const key = 's' + stageId;
    const cleared = isStageCleared(stageId);
    const avoid = state.lastRun[key] || [];
    let qids = [], factIds = [], baseIds = [];

    if (cleared) {
      // 🎲 무한 랜덤 복습 — 절반은 이 단원 문항, 절반은 도감 이론 변형 문제
      const baseN = Math.ceil(QUEST_LEN / 2);
      const base = pickQuestions(stageId, baseN, avoid);
      const vars = makeVariants(QUEST_LEN - base.length, stageId, state.lastFacts[key] || []);
      baseIds = base.map(q => q.id);
      qids = shuffle(baseIds.concat(vars.map(v => v.id)));
      factIds = vars.map(v => v.fact);
    } else {
      const base = pickQuestions(stageId, QUEST_LEN, avoid);
      baseIds = base.map(q => q.id);
      qids = baseIds.slice();
    }
    state.lastRun[key] = baseIds;
    state.lastFacts[key] = factIds;
    pruneGenSpecs();
    save();
    return questShell(cleared ? 'review' : 'stage', stageId, qids);
  }

  function newRandomQuest() {
    const rp = randomPrefs();
    const total = [10, 25, 50].indexOf(Number(rp.len)) >= 0 ? Number(rp.len) : 10;
    const variantN = Math.max(3, Math.round(total * RANDOM_VARIANT_RATIO));
    const baseN = total - variantN;
    const key = 'all';
    const avoid = state.lastRun[key] || [];
    const pool = basePoolAll();
    // 완전 랜덤 토글이 켜져 있거나 230문항을 모두 한 번씩 풀었으면 전체를 무작위로 섞는다
    const allTried = pool.length > 0 && pool.every(q => solvedCount(q) > 0);
    const ordered = (rp.full || allTried) ? orderBaseFull(pool, avoid) : orderBase(pool, avoid);
    const base = ordered.slice(0, Math.min(baseN, pool.length));
    const vars = makeVariants(variantN, null, state.lastFacts[key] || []);
    const qids = shuffle(base.map(q => q.id).concat(vars.map(v => v.id)));
    state.lastRun[key] = base.map(q => q.id);
    state.lastFacts[key] = vars.map(v => v.fact);
    pruneGenSpecs();
    save();
    return questShell('random', 0, qids, { len: total });
  }
  function comboMult(c) { return c >= 6 ? 4 : c >= 4 ? 3 : c >= 2 ? 2 : 1; }

  function polishPrompt(s) {
    return String(s)
      .replace(/\(  \)\s*이\/가/g, '(  )이(가)').replace(/\(  \)\s*가\/이/g, '(  )이(가)')
      .replace(/\(  \)\s*을\/를/g, '(  )을(를)').replace(/\(  \)\s*를\/을/g, '(  )을(를)')
      .replace(/\(  \)\s*과\/와/g, '(  )과(와)').replace(/\(  \)\s*와\/과/g, '(  )과(와)')
      .replace(/\(  \)\s*은\/는/g, '(  )은(는)').replace(/\(  \)\s*는\/은/g, '(  )은(는)');
  }
  function promptHtml(q) {
    return esc(polishPrompt(q.prompt)).replace(/\(  \)/g, '<span class="q-blank" aria-hidden="true"></span>');
  }

  function qcardHtml(q) {
    const isBlank = q.type === 'blank';
    let body;
    if (isBlank) {
      body = `<div class="blank-row">
          <input id="blank-input" class="blank-input" type="text" placeholder="정답을 입력하세요" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="정답 입력">
          <button type="button" class="btn btn-primary" data-action="submit-blank" id="blank-submit">제출 <kbd class="key-badge">Enter</kbd></button>
        </div>
        ${q.hint ? `<div class="blank-hint">💡 힌트: ${esc(q.hint)}</div>` : ''}`;
    } else {
      body = `<div class="q-choices">${q.choices.map((c, i) =>
        `<button type="button" class="choice-btn" data-action="choice" data-i="${i}"><span class="o-num">${'①②③④'[i]}</span><span class="c-text">${esc(c)}</span><span class="mark"></span><kbd class="key-badge" aria-hidden="true">${i + 1}</kbd></button>`
      ).join('')}</div>`;
    }
    const typeLine = q.gen
      ? `<div class="q-type gen${isBlank ? ' blank' : ''}">🎲 이론 변형 · ${esc(q.catLabel || '핵심 개념')}</div>`
      : `<div class="q-type ${isBlank ? 'blank' : ''}">${isBlank ? '✏️ 빈칸 채우기' : '🎯 사료·키워드 4지선다'}</div>`;
    return `<div class="qcard" id="qcard">
      ${typeLine}
      ${q.passage ? `<div class="q-passage">${esc(q.passage)}</div>` : ''}
      <div class="q-prompt">${promptHtml(q)}</div>
      ${body}
      <div id="explain-slot"></div>
    </div>`;
  }

  function timerRowHtml() {
    return `<div class="timer-row">
      <div class="timer-track"><div class="timer-fill" id="timer-fill" style="width:100%"></div></div>
      <div class="timer-num" id="timer-num">${TIME_LIMIT}초</div>
    </div>`;
  }
  function paintTimer(left, total) {
    const fill = document.getElementById('timer-fill');
    const num = document.getElementById('timer-num');
    if (!fill || !num) return;
    const pct = Math.max(0, Math.min(100, left / total * 100));
    fill.style.width = pct + '%';
    fill.classList.toggle('warn', pct <= 55 && pct > 25);
    fill.classList.toggle('danger', pct <= 25);
    num.textContent = left + '초';
    num.classList.toggle('danger', pct <= 25);
  }
  function comboPillHtml() {
    return `<span class="combo-pill" id="combo-pill">🔥 콤보 <b id="combo-mult">1x</b></span>`;
  }
  function updateComboPill(combo) {
    const pill = document.getElementById('combo-pill');
    const mult = document.getElementById('combo-mult');
    if (!pill || !mult) return;
    mult.textContent = comboMult(combo) + 'x';
    pill.classList.toggle('on', combo >= 2);
    if (combo >= 2) { pill.classList.remove('pulse'); void pill.offsetWidth; pill.classList.add('pulse'); }
  }
  function showFloat(text, kind) {
    const d = document.createElement('div');
    d.className = kind === 'combo' ? 'combo-pop' : 'xp-float';
    d.textContent = text;
    document.body.appendChild(d);
    setTimeout(() => d.remove(), 1100);
  }

  function renderQuestView() {
    clearTimer();
    const isRandom = quest.mode === 'random';
    const s = STAGES.find(x => x.id === quest.stageId) || STAGES[0];
    const q = ALL[quest.qids[quest.idx]];
    const tag = isRandom
      ? `🎲 전 범위 랜덤 챌린지 · ${quest.qids.length}문제`
      : (quest.mode === 'review'
        ? `🎲 무한 랜덤 복습 · ${s.icon} STAGE ${s.no}`
        : `${s.icon} STAGE ${s.no} · ${esc(s.title)}`);
    quest.locked = false;
    quest.timeLeft = TIME_LIMIT;
    document.getElementById('app').innerHTML = `
      <div class="quest-wrap quest-layout">
        <div class="quest-main">
          <div class="quest-top">
            <button type="button" class="q-back" data-action="quit-quest" data-id="${isRandom ? '' : s.id}">← 나가기</button>
            <span class="q-stage-tag">${tag}</span>
            ${comboPillHtml()}
            <span class="q-progress" id="q-progress">${quest.idx + 1} / ${quest.qids.length}</span>
          </div>
          ${timerRowHtml()}
          <div id="q-slot">${qcardHtml(q)}</div>
        </div>
        <aside class="quest-rail" aria-label="진행 상황과 키보드 안내">
          <div class="rail-card">
            <div class="rail-title">⚡ 이번 판 진행 <small>${quest.idx + 1} / ${quest.qids.length}</small></div>
            <div class="step-dots" id="step-dots">${stepDotsHtml()}</div>
            <div class="rail-stats">
              <span>정답 <b id="rail-correct">${quest.correct}</b></span>
              <span>콤보 <b id="rail-combo">×${comboMult(quest.combo)}</b></span>
              <span>XP <b id="rail-xp">+${comma(quest.xp)}</b></span>
            </div>
          </div>
          ${keyGuideHtml()}
        </aside>
      </div>`;
    updateComboPill(quest.combo);

    startTimer(TIME_LIMIT, () => handleAnswer(null, true), paintTimer);

    if (q.type === 'blank') {
      setTimeout(() => { const inp = document.getElementById('blank-input'); if (inp) inp.focus(); }, 60);
    }
  }

  function stepDotsHtml() {
    return quest.qids.map((_, i) => {
      const res = quest.results[i];
      const cls = res === true ? 'hit' : res === false ? 'miss' : (i === quest.idx ? 'now' : '');
      return `<span class="step-dot ${cls}" data-step="${i}" title="${i + 1}번 문제">${res === true ? '✓' : res === false ? '✕' : i + 1}</span>`;
    }).join('');
  }
  function paintQuestRail(ok) {
    const dot = document.querySelector(`.step-dot[data-step="${quest.idx}"]`);
    if (dot) {
      dot.classList.remove('now');
      dot.classList.add(ok ? 'hit' : 'miss');
      dot.textContent = ok ? '✓' : '✕';
    }
    const rc = document.getElementById('rail-correct'); if (rc) rc.textContent = quest.correct;
    const rm = document.getElementById('rail-combo'); if (rm) rm.textContent = '×' + comboMult(quest.combo);
    const rx = document.getElementById('rail-xp'); if (rx) rx.textContent = '+' + comma(quest.xp);
  }
  function keyGuideHtml() {
    return `<div class="rail-card keys-card">
      <div class="rail-title">⌨️ 키보드 단축키</div>
      <div class="key-row"><span class="keycaps"><kbd>1</kbd><kbd>2</kbd><kbd>3</kbd><kbd>4</kbd></span><span>선택지 번호로 바로 답하기</span></div>
      <div class="key-row"><span class="keycaps"><kbd>Enter</kbd></span><span>빈칸 제출 · 다음 문제로</span></div>
      <div class="key-row"><span class="keycaps"><kbd>Space</kbd></span><span>해설 확인 후 다음 문제로</span></div>
      <p class="key-note">빈칸 문제는 입력창에 커서가 자동으로 놓여요. 마우스 없이 키보드만으로 한 판을 끝낼 수 있어요.</p>
    </div>`;
  }

  function lockUI(q, selected, ok) {
    if (q.type === 'choice') {
      $$('.choice-btn').forEach((btn, i) => {
        btn.disabled = true;
        if (i === q.answer) { btn.classList.add('correct'); const m = btn.querySelector('.mark'); if (m) m.textContent = '정답'; }
        else if (i === selected) { btn.classList.add('wrong'); const m = btn.querySelector('.mark'); if (m) m.textContent = '내 선택'; }
        else btn.classList.add('dim');
      });
    } else {
      const inp = document.getElementById('blank-input');
      const sub = document.getElementById('blank-submit');
      if (inp) { inp.disabled = true; inp.classList.add(ok ? 'correct' : 'wrong'); }
      if (sub) sub.disabled = true;
    }
  }

  function explainHtml(q, ok, given, nextLabel) {
    const ans = q.type === 'blank' ? q.answers[0] : q.choices[q.answer];
    return `<div class="explain ${ok ? '' : 'wrong'}" id="explain">
      <div class="explain-head"><span class="eh-ico">${ok ? '🎉' : '📌'}</span>${ok ? '정답입니다!' : '아쉽네요 — 이 키워드로 다시 잡아요'}</div>
      <div class="ans-line">정답 <b>${esc(ans)}</b>${(!ok && given) ? ` <span style="color:var(--red-deep)">· 내 답: ${esc(given)}</span>` : ''}</div>
      <div class="key-line"><span class="kl-ico">🔑</span><span>${esc(q.keys || '')}</span></div>
      ${q.srcLabel ? `<div class="src-line">📖 도감 <b>${esc(q.srcLabel)}</b> 이론에서 출제</div>` : ''}
      <p>${esc(q.explain)}</p>
      <div class="next-row"><button type="button" class="btn btn-primary" data-action="next" id="next-btn">${nextLabel} → <kbd class="key-badge">Enter</kbd></button></div>
    </div>`;
  }

  function handleAnswer(selected, isTimeout) {
    if (!quest || quest.locked) return;
    const q = ALL[quest.qids[quest.idx]];
    let ok, given = '';
    if (isTimeout) {
      ok = false; given = '시간 초과';
      quest.timeLeft = 0;
    } else if (q.type === 'choice') {
      ok = selected === q.answer;
      given = q.choices[selected];
    } else {
      const inp = document.getElementById('blank-input');
      const val = inp ? inp.value.trim() : '';
      if (!val) { toast('정답을 입력해 주세요 ✏️'); return; }
      ok = q.answers.some(a => norm(a) === norm(val));
      given = val;
    }
    quest.locked = true;
    clearTimer();
    lockUI(q, selected, ok);

    recordAnswer(q, ok);
    quest.results[quest.idx] = ok;
    let gained = 0;
    if (ok) {
      quest.correct++;
      quest.combo++;
      quest.maxCombo = Math.max(quest.maxCombo, quest.combo);
      const mult = comboMult(quest.combo);
      const base = q.type === 'blank' ? 13 : 10;
      const timeBonus = quest.timeLeft > 25 ? 5 : (quest.timeLeft > 10 ? 2 : 0);
      gained = base * mult + timeBonus;
      quest.xp += gained;
      addXP(gained);
      playSound('correct');
      if (quest.combo >= 2) showFloat(`🔥 ${quest.combo} COMBO  ×${mult}`, 'combo');
      showFloat(`+${gained} XP`);
    } else {
      quest.combo = 0;
      quest.wrongThisRun.push(q.id);
      addWrong(q.id);
      playSound('wrong');
    }
    save();
    updateComboPill(quest.combo);
    paintQuestRail(ok);

    const nextLabel = quest.idx + 1 >= quest.qids.length ? '결과 보기' : '다음 문제';
    const slot = document.getElementById('explain-slot');
    if (slot) slot.innerHTML = explainHtml(q, ok, given, nextLabel);
    const exp = document.getElementById('explain');
    if (exp && exp.scrollIntoView) setTimeout(() => exp.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 60);
  }

  function nextQuestStep() {
    if (!quest) return;
    quest.idx++;
    if (quest.idx >= quest.qids.length) {
      finishQuest();
    } else {
      renderQuestView();
    }
  }

  function randomBreakdown() {
    const map = {};
    quest.qids.forEach((qid, i) => {
      const q = ALL[qid];
      if (!q) return;
      const key = q.stage || 0;
      const o = map[key] || (map[key] = { stage: key, ok: 0, n: 0, gen: 0 });
      o.n++;
      if (q.gen) o.gen++;
      if (quest.results[i] === true) o.ok++;
    });
    return Object.keys(map).map(k => map[k]).sort((a, b) => a.stage - b.stage);
  }

  function renderRandomResult() {
    const total = quest.qids.length;
    const correct = quest.correct;
    const acc = Math.round(correct / total * 100);
    const rp = randomPrefs();
    const best = Number(rp.best[rp.len] || 0);
    const runs = Number(rp.runs[rp.len] || 0);
    const bd = randomBreakdown();
    const genN = quest.qids.filter(id => ALL[id] && ALL[id].gen).length;
    const head = acc >= 80 ? '합격 감각이에요! 🏆' : acc >= 60 ? '합격선 근처, 한 끗 남았어요 💪' : '오답이 가장 빠른 길이에요 📌';
    const msg = acc >= 80
      ? '전 범위에서 이 정도면 실제 시험도 흔들리지 않아요. 오답만 보스전에서 정리하고 다른 문제 수로 한 번 더 돌려 봐요.'
      : acc >= 60
        ? '합격선은 넘었어요. 아래 시대별 결과에서 약한 시대만 골라 그 스테이지를 다시 돌면 점수가 빨리 올라요.'
        : '괜찮아요 — 틀린 문제는 전부 오답 보스전에 쌓였어요. 도감에서 약한 시대 표를 훑고 다시 도전해요.';
    document.getElementById('app').innerHTML = `
      <div class="quest-wrap">
        <div class="result-card">
          <div class="res-eyebrow">🎲 전 범위 랜덤 챌린지 · ${total}문제</div>
          <h1>${head}</h1>
          <div class="result-score">${correct} / ${total} 정답 <small>정답률 ${acc}%</small></div>
          <div class="res-best">${quest.isBest ? (quest.prevBest ? `🎉 최고 기록 갱신! ${correct} / ${total}` : '첫 기록을 세웠어요!') : `최고 기록 ${best} / ${total} · ${runs}회 도전`}</div>
          <div class="result-grid">
            <div class="result-box"><small>획득 XP</small><b>+${comma(quest.xp)}</b></div>
            <div class="result-box"><small>최고 콤보</small><b>${quest.maxCombo}</b></div>
            <div class="result-box"><small>이번 오답</small><b style="color:${quest.wrongThisRun.length ? 'var(--red-deep)' : 'var(--green)'}">${quest.wrongThisRun.length}개</b></div>
            <div class="result-box"><small>이론 변형 문제</small><b>${genN} / ${total}</b></div>
          </div>
          <div class="era-result">
            <div class="er-title">시대별 결과 <small>틀린 시대를 골라 그 스테이지만 다시 도전해 보세요</small></div>
            <div class="er-grid">
              ${bd.map(b => {
                const st = STAGES.find(x => x.id === b.stage);
                if (!st) return '';
                const pct = Math.round(b.ok / b.n * 100);
                return `<div class="er-row">
                  <span class="er-name">${st.icon} ${st.no} ${esc(st.title)}</span>
                  <span class="er-bar"><span class="er-fill" style="width:${pct}%; background:${pct >= 80 ? 'var(--green)' : pct >= 50 ? 'var(--gold)' : 'var(--red-deep)'}"></span></span>
                  <b>${b.ok}/${b.n}</b>
                </div>`;
              }).join('')}
            </div>
          </div>
          <p class="result-msg">${msg}</p>
          <div class="result-actions">
            <button type="button" class="btn btn-accent" data-action="start-random">↻ 같은 설정으로 다시</button>
            <button type="button" class="btn btn-rand" data-action="start-random-len" data-id="10">10문제</button>
            <button type="button" class="btn btn-rand" data-action="start-random-len" data-id="25">25문제</button>
            <button type="button" class="btn btn-rand" data-action="start-random-len" data-id="50">50문제</button>
            <button type="button" class="btn btn-primary" data-action="nav-boss">👹 오답 보스전 가기</button>
            <button type="button" class="btn btn-ghost" data-nav="random">설정 바꾸기</button>
          </div>
        </div>
      </div>`;
  }

  function finishQuest() {
    clearTimer();
    quest.done = true;
    const total = quest.qids.length;
    const correct = quest.correct;
    const acc = Math.round(correct / total * 100);

    if (quest.mode === 'random') {
      const rp = randomPrefs();
      const key = String(rp.len);
      quest.prevBest = Number(rp.best[key] || 0);
      quest.isBest = correct > quest.prevBest;
      rp.best[key] = Math.max(Number(rp.best[key] || 0), correct);
      rp.runs[key] = Number(rp.runs[key] || 0) + 1;
      const clearBonus = Math.round(correct * 3);
      if (clearBonus) { addXP(clearBonus); quest.xp += clearBonus; }
      save();
      renderRandomResult();
      return;
    }

    const sid = quest.stageId;
    const s = STAGES.find(x => x.id === sid);
    const stars = correct >= 10 ? 3 : correct >= 8 ? 2 : correct >= 6 ? 1 : 0;
    const review = quest.mode === 'review';
    let clearedNow = false;
    if (!review) {
      const prev = stageStat(sid);
      const st = {
        stars: Math.max(prev.stars || 0, stars),
        best: Math.max(prev.best || 0, correct),
        runs: (prev.runs || 0) + 1
      };
      state.stages[sid] = st;
      const clearBonus = stars * 30;
      if (clearBonus) { addXP(clearBonus); quest.xp += clearBonus; }
      clearedNow = isStageCleared(sid);
    } else {
      const clearBonus = Math.round(correct * 2);
      if (clearBonus) { addXP(clearBonus); quest.xp += clearBonus; }
    }
    save();
    const msg = correct === total
      ? '완벽해요! 이 단원은 이미 1급 감각이에요. 다른 스테이지로 넘어가도 좋아요.'
      : correct >= 8
        ? '아주 좋아요! 틀린 문제는 오답 보스전에서 다시 맞혀 격파하면 그대로 외워져요.'
        : correct >= 6
          ? '합격선은 넘었어요! 도감에서 이 단원 표를 한 번 훑고 오답 보스전으로 마무리해요.'
          : '괜찮아요 — 틀린 문제가 전부 오답 보스전에 쌓였어요. 도감으로 개념을 잡고 다시 도전하면 점수가 쑥 올라요.';
    const genN = quest.qids.filter(id => ALL[id] && ALL[id].gen).length;
    document.getElementById('app').innerHTML = `
      <div class="quest-wrap">
        <div class="result-card">
          <div class="res-eyebrow">${review ? '🎲 무한 랜덤 복습 · ' : ''}STAGE ${s.no} · ${esc(s.title)}</div>
          <h1>${review
            ? (correct === total ? '복습 완주! 🎲🏆' : '복습 한 판 완료 🎲')
            : (stars === 3 ? '완벽 클리어! 🏆' : stars >= 1 ? '스테이지 클리어! 🎉' : '한 번 더 다듬어 볼까요? 💪')}</h1>
          ${review ? '' : `<div class="result-stars">${[0, 1, 2].map(i => `<span class="${i < stars ? 'on' : 'off'}">★</span>`).join('')}</div>`}
          <div class="result-score">${correct} / ${total} 정답 <small>정답률 ${acc}%</small></div>
          ${review ? `<div class="res-best">도감 이론 변형 문제 ${genN}개 · 새 각도로 다시 확인했어요</div>` : ''}
          ${clearedNow ? `<div class="clear-badge">🎲 무한 랜덤 복습 열림 <small>이 단원 문항을 모두 풀었어요 — 다음 판부터 이론 변형 문제가 섞여 나와요</small></div>` : ''}
          <div class="result-grid">
            <div class="result-box"><small>획득 XP</small><b>+${comma(quest.xp)}</b></div>
            <div class="result-box"><small>최고 콤보</small><b>${quest.maxCombo}</b></div>
            <div class="result-box"><small>이번 오답</small><b style="color:${quest.wrongThisRun.length ? 'var(--red-deep)' : 'var(--green)'}">${quest.wrongThisRun.length}개</b></div>
            <div class="result-box"><small>오답 보스 남음</small><b>${Object.keys(state.wrong).length}마리</b></div>
          </div>
          <p class="result-msg">${msg}</p>
          <div class="result-actions">
            <button type="button" class="btn btn-accent" data-action="start-quest" data-id="${sid}">${isStageCleared(sid) ? '🎲 무한 랜덤 복습 다시' : '↻ 다시 도전'}</button>
            <button type="button" class="btn btn-primary" data-action="nav-boss">👹 오답 보스전 가기</button>
            <button type="button" class="btn btn-ghost" data-action="codex-open" data-id="${(ENC.find(c => c.stage === sid) || {}).id || 'trend'}">📖 도감 보기</button>
            <button type="button" class="btn btn-ghost" data-nav="stages">스테이지 목록</button>
          </div>
        </div>
      </div>`;
  }

  /* =========================================================
     BOSS BATTLE
     ========================================================= */
  let boss = null;
  function newBoss() {
    const ids = shuffle(Object.keys(state.wrong).filter(id => ALL[id]));
    return {
      queue: ids, maxHp: ids.length, hp: ids.length, hearts: BOSS_HEARTS, maxHearts: BOSS_HEARTS,
      combo: 0, maxCombo: 0, xp: 0, locked: false, timeLeft: TIME_LIMIT, done: false, result: null, cleared: 0, turns: 0
    };
  }

  function renderBossView() {
    clearTimer();
    const app = document.getElementById('app');
    if (!boss) boss = newBoss();

    if (boss.result) { renderBossResult(); return; }

    if (boss.hp <= 0 || boss.queue.length === 0) {
      app.innerHTML = `<div class="boss-empty">
        <div class="be-ico">🏆</div>
        <h2>오답 보스를 모두 격파했어요!</h2>
        <p>지금 쌓인 오답이 없어요. 스테이지에서 틀린 문제가 생기면 여기에 자동으로 나타납니다.</p>
        <div class="btn-row" style="justify-content:center">
          <button type="button" class="btn btn-accent" data-nav="stages">⚔️ 스테이지 도전하러 가기</button>
          <button type="button" class="btn btn-ghost" data-nav="home">홈으로</button>
        </div>
      </div>`;
      return;
    }

    const q = ALL[boss.queue[0]];
    boss.locked = false;
    boss.timeLeft = TIME_LIMIT;
    const hpPct = Math.round(boss.hp / boss.maxHp * 100);
    const heartsHtml = Array.from({ length: boss.maxHearts }, (_, i) => `<span class="${i < boss.hearts ? '' : 'lost'}">❤️</span>`).join('');
    app.innerHTML = `
      <div class="quest-wrap quest-layout boss-layout">
        <div class="quest-main">
          <div class="quest-top">
            <button type="button" class="q-back" data-action="nav-stages">← 스테이지</button>
            <span class="q-stage-tag">👹 오답 보스전 · 약점 복습</span>
            ${comboPillHtml()}
            <span class="q-progress" id="q-progress">남은 오답 ${boss.hp}마리</span>
          </div>

          <section class="boss-stage" id="boss-stage" aria-label="오답 보스">
            <div class="boss-top">
              <div class="boss-avatar" id="boss-avatar">👹</div>
              <div class="boss-name">오답 도깨비 <small>틀린 문제를 먹고 자란다 · 맞혀야 격파!</small></div>
              <div class="boss-hearts" id="boss-hearts" aria-label="남은 하트">${heartsHtml}</div>
            </div>
            <div class="boss-hp-row">
              <span class="boss-hp-label">BOSS HP</span>
              <div class="boss-hp-track"><div class="boss-hp-fill" id="boss-hp-fill" style="width:${hpPct}%"></div></div>
              <span class="boss-hp-num" id="boss-hp-num">${boss.hp} / ${boss.maxHp}</span>
            </div>
          </section>

          ${timerRowHtml()}
          <div id="q-slot">${qcardHtml(q)}</div>
          <p class="boss-note">💡 정답을 맞히면 보스 HP가 1 줄고 그 오답이 사라져요. 틀리면 하트가 1개 줄고 문제가 뒤로 다시 돌아와요.</p>
        </div>
        <aside class="quest-rail" aria-label="보스 현황과 키보드 안내">
          <div class="rail-card">
            <div class="rail-title">👹 보스 현황 <small>오답 도깨비</small></div>
            <div class="rail-hearts" id="rail-hearts">${heartsHtml}</div>
            <div class="rail-stats">
              <span>남은 HP <b id="rail-hp">${boss.hp} / ${boss.maxHp}</b></span>
              <span>격파 <b id="rail-cleared">${boss.cleared}</b></span>
            </div>
            <div class="rail-xp-row">획득 XP <b id="rail-bxp">+${comma(boss.xp)}</b> · 최고 콤보 <b>${boss.maxCombo}</b></div>
          </div>
          ${keyGuideHtml()}
        </aside>
      </div>`;

    updateComboPill(boss.combo);
    startTimer(TIME_LIMIT, () => handleBossAnswer(null, true), paintTimer);
    if (q.type === 'blank') {
      setTimeout(() => { const inp = document.getElementById('blank-input'); if (inp) inp.focus(); }, 60);
    }
  }

  function handleBossAnswer(selected, isTimeout) {
    if (!boss || boss.locked) return;
    const q = ALL[boss.queue[0]];
    let ok, given = '';
    if (isTimeout) { ok = false; given = '시간 초과'; boss.timeLeft = 0; }
    else if (q.type === 'choice') { ok = selected === q.answer; given = q.choices[selected]; }
    else {
      const inp = document.getElementById('blank-input');
      const val = inp ? inp.value.trim() : '';
      if (!val) { toast('정답을 입력해 주세요 ✏️'); return; }
      ok = q.answers.some(a => norm(a) === norm(val));
      given = val;
    }
    boss.locked = true;
    boss.turns++;
    clearTimer();
    lockUI(q, selected, ok);
    recordAnswer(q, ok);

    const bstage = document.getElementById('boss-stage');
    if (ok) {
      boss.combo++;
      boss.maxCombo = Math.max(boss.maxCombo, boss.combo);
      boss.hp = Math.max(0, boss.hp - 1);
      boss.cleared++;
      const mult = comboMult(boss.combo);
      const gained = 15 * mult;
      boss.xp += gained;
      addXP(gained);
      removeWrong(q.id);
      boss.queue.shift();
      playSound('correct');
      showFloat(`-1 HP  +${gained} XP`);
      if (boss.combo >= 2) showFloat(`🔥 ${boss.combo} COMBO  ×${mult}`, 'combo');
      const fill = document.getElementById('boss-hp-fill');
      const num = document.getElementById('boss-hp-num');
      if (fill) fill.style.width = Math.round(boss.hp / boss.maxHp * 100) + '%';
      if (num) num.textContent = `${boss.hp} / ${boss.maxHp}`;
      const av = document.getElementById('boss-avatar');
      if (av) av.textContent = boss.hp <= 0 ? '💥' : '😖';
      if (boss.hp <= 0 && bstage) bstage.classList.add('defeated');
    } else {
      boss.combo = 0;
      boss.hearts = Math.max(0, boss.hearts - 1);
      const prev = state.wrong[q.id] || { n: 0, at: 0 };
      state.wrong[q.id] = { n: prev.n + 1, at: Date.now() };
      boss.queue.push(boss.queue.shift()); // 다시 뒤로
      playSound('wrong');
      if (bstage) { bstage.classList.remove('shake'); void bstage.offsetWidth; bstage.classList.add('shake'); }
      const hearts = document.getElementById('boss-hearts');
      if (hearts) hearts.innerHTML = Array.from({ length: boss.maxHearts }, (_, i) => `<span class="${i < boss.hearts ? '' : 'lost'}">❤️</span>`).join('');
      const av = document.getElementById('boss-avatar');
      if (av) av.textContent = '😈';
    }
    save();
    updateComboPill(boss.combo);
    const railHearts = document.getElementById('rail-hearts');
    if (railHearts) railHearts.innerHTML = Array.from({ length: boss.maxHearts }, (_, i) => `<span class="${i < boss.hearts ? '' : 'lost'}">❤️</span>`).join('');
    const railHp = document.getElementById('rail-hp'); if (railHp) railHp.textContent = `${boss.hp} / ${boss.maxHp}`;
    const railCl = document.getElementById('rail-cleared'); if (railCl) railCl.textContent = boss.cleared;
    const railXp = document.getElementById('rail-bxp'); if (railXp) railXp.textContent = '+' + comma(boss.xp);

    let nextLabel = '다음 문제';
    if (boss.hp <= 0) nextLabel = '보스 격파!';
    else if (boss.hearts <= 0) nextLabel = '결과 보기';
    const slot = document.getElementById('explain-slot');
    if (slot) slot.innerHTML = explainHtml(q, ok, given, nextLabel);
  }

  function nextBossStep() {
    if (!boss) return;
    if (boss.hp <= 0) {
      boss.done = true; boss.result = 'win';
      const bonus = 60;
      addXP(bonus); boss.xp += bonus;
      save();
      renderBossResult();
      return;
    }
    if (boss.hearts <= 0) {
      boss.done = true; boss.result = 'lose';
      renderBossResult();
      return;
    }
    renderBossView();
  }

  function renderBossResult() {
    clearTimer();
    const app = document.getElementById('app');
    const win = boss.result === 'win';
    app.innerHTML = `
      <div class="quest-wrap">
        <div class="result-card">
          <div class="res-eyebrow">오답 보스전</div>
          <div style="font-size:58px; line-height:1.1; margin:6px 0 0">${win ? '🎉' : '💪'}</div>
          <h1>${win ? '오답 도깨비 격파!' : '보스에게 밀렸어요'}</h1>
          <p class="result-msg">${win
            ? '틀린 문제를 전부 다시 맞혀서 오답 목록에서 지웠어요. 이제 진짜 내 것으로 남았습니다!'
            : '하트를 다 썼어요. 오답은 그대로 남아 있으니 도감에서 개념을 잡고 다시 도전해요.'}</p>
          <div class="result-grid">
            <div class="result-box"><small>격파한 오답</small><b>${boss.cleared}개</b></div>
            <div class="result-box"><small>남은 보스 HP</small><b>${boss.hp}</b></div>
            <div class="result-box"><small>최고 콤보</small><b>${boss.maxCombo}</b></div>
            <div class="result-box"><small>획득 XP</small><b>+${comma(boss.xp)}</b></div>
          </div>
          <div class="result-actions">
            <button type="button" class="btn btn-accent" data-action="boss-retry">↻ 다시 도전</button>
            <button type="button" class="btn btn-primary" data-nav="stages">⚔️ 스테이지로</button>
            <button type="button" class="btn btn-ghost" data-nav="codex">📖 도감 보기</button>
            <button type="button" class="btn btn-ghost" data-nav="home">홈으로</button>
          </div>
        </div>
      </div>`;
  }

  /* =========================================================
     MATCHING MINI CHALLENGE
     ========================================================= */
  let matchStage = 1;
  let match = null;

  function startMatch(stageId) {
    matchStage = stageId;
    const pairs = (MATCH[stageId] || []).map((p, i) => ({ pair: i, term: p[0], def: p[1], matched: false }));
    match = {
      stageId, items: pairs,
      leftOrder: shuffle(pairs.map(p => p.pair)),
      rightOrder: shuffle(pairs.map(p => p.pair)),
      selected: null, matchedCount: 0, mistakes: 0,
      timeLeft: MATCH_TIME, running: true, result: null
    };
    renderMatchView();
  }

  function renderMatchView() {
    clearTimer();
    const app = document.getElementById('app');
    const s = STAGES.find(x => x.id === matchStage) || STAGES[0];
    const best = state.mini[matchStage];

    if (!match || match.stageId !== matchStage || !match.running && !match.result) {
      // 시작 전 화면
      app.innerHTML = `
      <div class="match-wrap">
        <div class="page-head">
          <div>
            <span class="eyebrow">MINI CHALLENGE</span>
            <h1>짝짓기 챌린지 🎴</h1>
            <p>헷갈리는 왕·업적·사건·단체를 빠르게 짝지어요. 한 라운드 ${MATCH_TIME}초, 6쌍을 모두 맞히면 기록 갱신!</p>
          </div>
        </div>
        <div class="match-chips">
          ${STAGES.map(st => `<button type="button" class="match-chip ${st.id === matchStage ? 'active' : ''}" data-action="match-stage" data-id="${st.id}">${st.icon} ${st.no} ${esc(st.title)}</button>`).join('')}
        </div>
        <div class="qcard">
          <div class="q-type">🎴 ${s.icon} STAGE ${s.no} · ${esc(s.title)}</div>
          <div class="q-prompt">이 단원의 핵심 6쌍을 짝지어 보세요</div>
          <div class="topic-chips" style="margin-bottom:16px">
            ${(MATCH[matchStage] || []).map(p => `<span class="topic-chip">${esc(p[0])}</span>`).join('')}
          </div>
          <div class="brief-actions" style="margin-bottom:0">
            <button type="button" class="btn btn-accent btn-lg" data-action="match-start">🎴 짝짓기 시작</button>
            <button type="button" class="btn btn-ghost" data-nav="codex">📖 도감 보고 오기</button>
          </div>
          <p class="boss-note" style="text-align:left; margin-top:14px">🏅 이 단원 최고 기록: ${best ? `<b>${best.bestTime}초</b> (${best.mistakes}회 실수)` : '아직 기록 없음'}</p>
        </div>
      </div>`;
      return;
    }

    app.innerHTML = `
      <div class="quest-wrap match-wrap">
        <div class="quest-top">
          <button type="button" class="q-back" data-action="match-exit">← 나가기</button>
          <span class="q-stage-tag">🎴 짝짓기 · ${s.icon} STAGE ${s.no}</span>
          <span class="q-progress">${match.matchedCount} / ${match.items.length}쌍</span>
        </div>
        <div class="match-head">
          <span class="match-info">⏱ 남은 시간</span>
          <span class="match-timer ${match.timeLeft <= 15 ? 'danger' : ''}" id="match-timer">${match.timeLeft}초</span>
          <span class="match-info">· 실수 ${match.mistakes}회 (-3초)</span>
        </div>
        <div class="timer-track" style="margin-bottom:12px"><div class="timer-fill ${match.timeLeft <= 15 ? 'danger' : (match.timeLeft <= 35 ? 'warn' : '')}" id="match-fill" style="width:${Math.round(match.timeLeft / MATCH_TIME * 100)}%; transition:width .2s"></div></div>
        <div class="match-board" id="match-board">
          <div class="match-col">
            ${match.leftOrder.map(pid => { const it = match.items[pid]; return `<button type="button" class="match-item left ${it.matched ? 'matched' : ''}" data-action="match-left" data-pair="${pid}" ${it.matched ? 'disabled' : ''}><span>${esc(it.term)}</span></button>`; }).join('')}
          </div>
          <div class="match-col">
            ${match.rightOrder.map(pid => { const it = match.items[pid]; return `<button type="button" class="match-item right ${it.matched ? 'matched' : ''}" data-action="match-right" data-pair="${pid}" ${it.matched ? 'disabled' : ''}>${esc(it.def)}</button>`; }).join('')}
          </div>
        </div>
        <p class="boss-note">💡 왼쪽 항목을 누른 뒤 오른쪽 설명을 누르세요. 맞히면 초록색으로 잠기고, 틀리면 3초가 줄어요.</p>
      </div>`;

    startMatchTimer();
  }

  function startMatchTimer() {
    clearTimer();
    tickTimer = setInterval(() => {
      if (!match || !match.running) return;
      match.timeLeft -= 1;
      paintMatchTimer();
      if (match.timeLeft <= 0) {
        clearTimer();
        finishMatch(false);
      }
    }, 1000);
  }
  function paintMatchTimer() {
    if (!match) return;
    const t = document.getElementById('match-timer');
    const f = document.getElementById('match-fill');
    if (t) { t.textContent = Math.max(0, match.timeLeft) + '초'; t.classList.toggle('danger', match.timeLeft <= 15); }
    if (f) { f.style.width = Math.round(Math.max(0, match.timeLeft) / MATCH_TIME * 100) + '%'; f.classList.toggle('danger', match.timeLeft <= 15); f.classList.toggle('warn', match.timeLeft <= 35 && match.timeLeft > 15); }
  }

  function matchClick(side, pid) {
    if (!match || !match.running) return;
    const it = match.items[pid];
    if (it.matched) return;
    if (side === 'left') {
      match.selected = pid;
      $$('.match-item.left').forEach(b => b.classList.toggle('sel', Number(b.getAttribute('data-pair')) === pid));
      playSound('tap');
      return;
    }
    // right click
    if (match.selected === null) { toast('왼쪽 항목을 먼저 골라 주세요'); return; }
    const sel = match.selected;
    if (sel === pid) {
      // correct
      match.items[pid].matched = true;
      match.matchedCount++;
      match.selected = null;
      $$(`.match-item[data-pair="${pid}"]`).forEach(b => { b.classList.remove('sel'); b.classList.add('matched'); b.disabled = true; });
      playSound('correct');
      const prog = document.querySelector('.q-progress');
      if (prog) prog.textContent = `${match.matchedCount} / ${match.items.length}쌍`;
      if (match.matchedCount === match.items.length) {
        clearTimer();
        finishMatch(true);
      }
    } else {
      // wrong
      match.mistakes++;
      match.timeLeft = Math.max(1, match.timeLeft - 3);
      const leftBtn = document.querySelector(`.match-item.left[data-pair="${sel}"]`);
      const rightBtn = document.querySelector(`.match-item.right[data-pair="${pid}"]`);
      [leftBtn, rightBtn].forEach(b => { if (b) { b.classList.add('wrong'); setTimeout(() => b.classList.remove('wrong'), 380); } });
      if (rightBtn) { rightBtn.classList.add('wrong'); }
      leftBtn && leftBtn.classList.remove('sel');
      $$('.match-item.left').forEach(b => b.classList.remove('sel'));
      match.selected = null;
      playSound('wrong');
      paintMatchTimer();
      const info = document.querySelector('.match-head .match-info:last-child');
      if (info) info.textContent = `· 실수 ${match.mistakes}회 (-3초)`;
    }
  }

  function finishMatch(cleared) {
    if (!match) return;
    match.running = false;
    clearTimer();
    const elapsed = Math.max(1, MATCH_TIME - match.timeLeft);
    match.result = cleared ? 'clear' : 'timeout';
    let gained = 0;
    if (cleared) {
      gained = 25 + (match.mistakes === 0 ? 10 : 0);
      addXP(gained);
      const prev = state.mini[match.stageId];
      if (!prev || elapsed < prev.bestTime) state.mini[match.stageId] = { bestTime: elapsed, mistakes: match.mistakes, at: Date.now() };
      save();
    }
    const s = STAGES.find(x => x.id === match.stageId);
    const best = state.mini[match.stageId];
    document.getElementById('app').innerHTML = `
      <div class="quest-wrap">
        <div class="result-card">
          <div class="res-eyebrow">짝짓기 챌린지 · STAGE ${s.no}</div>
          <div style="font-size:52px; line-height:1.1; margin-top:4px">${cleared ? (match.mistakes === 0 ? '🏆' : '🎉') : '⏰'}</div>
          <h1>${cleared ? (match.mistakes === 0 ? '무실수 완주!' : '짝짓기 클리어!') : '시간 초과!'}</h1>
          <div class="result-score">${elapsed}초 <small>${match.items.length}쌍 중 ${match.matchedCount}쌍 · 실수 ${match.mistakes}회</small></div>
          <div class="result-msg">${cleared ? `이 단원 최고 기록: <b>${best.bestTime}초</b>${gained ? ` · 획득 XP +${gained}` : ''}` : '아직 시간이 모자랐어요. 도감에서 짝을 다시 보고 오면 금방 풀려요.'}</div>
          <div class="result-actions">
            <button type="button" class="btn btn-accent" data-action="match-start">↻ 다시 도전</button>
            <button type="button" class="btn btn-ghost" data-action="match-exit">다른 단원 고르기</button>
            <button type="button" class="btn btn-ghost" data-nav="stages">스테이지로</button>
          </div>
        </div>
      </div>`;
  }

  /* =========================================================
     CODEX (핵심 도감)
     ========================================================= */
  let codexOpen = new Set();
  let codexQuery = '';
  let codexPart = '전체';
  let codexSearchCache = {};
  let codexActive = null;

  function encPlain(c) {
    if (!codexSearchCache[c.id]) codexSearchCache[c.id] = (c.title + ' ' + c.desc + ' ' + c.html.replace(/<[^>]+>/g, ' ')).toLowerCase();
    return codexSearchCache[c.id];
  }
  function codexFiltered() {
    const q = codexQuery.trim().toLowerCase();
    return ENC.filter(c => (codexPart === '전체' || c.part === codexPart) && (!q || encPlain(c).includes(q)));
  }
  function partBadgeCls(part) { return part === '기초' ? '' : (part === '부록' ? 'appx' : 'unit'); }

  function renderCodexView() {
    const parts = ['전체', ...Array.from(new Set(ENC.map(c => c.part)))];
    const readCount = ENC.filter(c => state.codex[c.id]).length;
    if (!codexActive || !ENC.some(c => c.id === codexActive)) codexActive = ENC[0].id;
    const desktop = isDesktopView();
    if (!desktop) codexOpen.add(codexActive);
    const headHtml = `<div class="page-head">
        <div>
          <span class="eyebrow">ENCYCLOPEDIA · 회독 모드</span>
          <h1>한국사 핵심 도감 📖</h1>
          <p>노션 <b>[2027 한능검 심화] 전체 범위 단권화</b> 원문을 빠짐없이 담았어요. ${desktop ? '왼쪽 목차에서 단원을 고르면 오른쪽 본문이 한 번에 바뀌어요.' : '문제 풀기 전 개념 잡기, 문제 푼 뒤 빈틈 메우기 모두 여기서 끝내요.'}</p>
        </div>
        <div class="chip gold">📖 ${ENC.length}장 · 원문 전수 반영</div>
      </div>`;
    const tipHtml = `<div class="tip-box" style="margin-top:16px">
        <span class="ti">🧭</span>
        <div><b>지민 님 4단계 회독법</b> — ① 연표(기초 카드)를 소리 내어 3번 읽기 → ② 단원 카드를 정독하며 표는 통째로 눈으로 외우기 → ③ <b>⚠️ 기출 함정</b>과 <b>💡 쉬운 설명</b>만 따로 모아 보기 → ④ 도감을 다 읽고 해당 스테이지 퀘스트 + 오답 보스전으로 인출 점검. 카드의 <b>읽음</b> 표시로 회독 진행률을 쌓아 보세요.</div>
      </div>`;
    const progressPct = Math.round(readCount / ENC.length * 100);

    if (desktop) {
      document.getElementById('app').innerHTML = `
        ${headHtml}
        <div class="codex-layout" id="codex-layout">
          <aside class="codex-side">
            <div class="codex-search">
              <span class="si">🔎</span>
              <input type="search" id="codex-q" placeholder="키워드 검색 (예: 대동법, 무신정변…)" value="${esc(codexQuery)}" aria-label="도감 검색">
            </div>
            <div class="codex-progress" aria-label="도감 회독 진행률">
              <span id="codex-progress-txt">회독 ${readCount} / ${ENC.length}</span>
              <div class="cp-bar"><div class="cp-fill" id="codex-progress-fill" style="width:${progressPct}%"></div></div>
            </div>
            <div class="codex-parts" id="codex-parts">
              ${parts.map(p => `<button type="button" class="part-chip ${p === codexPart ? 'active' : ''}" data-action="codex-part" data-part="${esc(p)}">${esc(p)}</button>`).join('')}
            </div>
            <div class="codex-search-info" id="codex-search-info"></div>
            <nav class="codex-toc" id="codex-toc" aria-label="도감 목차"></nav>
            <div class="codex-side-foot">
              <a href="https://app.notion.com/p/2027-82-433da987170a81b98f2ee8ff6210f71c" target="_blank" rel="noopener">🗂️ 노션 원문 페이지</a>
              <span>📌 노션 단권화 원문을 구조 그대로 옮겼습니다 · 총 ${ENC.length}장</span>
            </div>
          </aside>
          <section class="codex-main" id="codex-main" aria-live="polite"></section>
        </div>
        ${tipHtml}`;
      renderCodexTOC();
      return;
    }

    document.getElementById('app').innerHTML = `
      ${headHtml}
      <div class="codex-tools">
        <div class="codex-search">
          <span class="si">🔎</span>
          <input type="search" id="codex-q" placeholder="키워드로 도감 찾기 (예: 대동법, 무신정변, 광복군, 지역사…)" value="${esc(codexQuery)}" aria-label="도감 검색">
        </div>
        <div class="codex-progress" aria-label="도감 회독 진행률">
          <span id="codex-progress-txt">회독 ${readCount} / ${ENC.length}</span>
          <div class="cp-bar"><div class="cp-fill" id="codex-progress-fill" style="width:${progressPct}%"></div></div>
        </div>
      </div>
      <div class="codex-parts" id="codex-parts">
        ${parts.map(p => `<button type="button" class="part-chip ${p === codexPart ? 'active' : ''}" data-action="codex-part" data-part="${esc(p)}">${esc(p === '전체' ? '전체' : p)}</button>`).join('')}
      </div>
      <div class="codex-list" id="codex-list"></div>
      ${tipHtml}
      <div class="foot-actions" style="margin-top:16px">
        <div>📌 도감 내용은 노션 단권화 페이지 원문을 구조 그대로 옮겼습니다 · 총 ${ENC.length}장</div>
        <div class="btn-row">
          <a class="btn btn-ghost btn-sm" href="https://app.notion.com/p/2027-82-433da987170a81b98f2ee8ff6210f71c" target="_blank" rel="noopener">🗂️ 노션 원문 페이지</a>
          <button type="button" class="btn btn-ghost btn-sm" data-action="codex-openall">전체 펼치기 / 접기</button>
        </div>
      </div>`;
    renderCodexList();
  }

  function renderCodexTOC() {
    const toc = document.getElementById('codex-toc');
    const main = document.getElementById('codex-main');
    if (!toc || !main) return;
    const list = codexFiltered();
    const infoEl = document.getElementById('codex-search-info');
    if (infoEl) infoEl.textContent = codexQuery.trim() ? `🔎 '${codexQuery.trim()}' 검색 결과 ${list.length}장` : '';
    if (!list.length) {
      toc.innerHTML = `<div class="codex-empty small">조건에 맞는 단원이 없어요.</div>`;
      main.innerHTML = `<div class="codex-empty">🔎 "${esc(codexQuery)}"에 해당하는 도감 내용을 찾지 못했어요. 다른 키워드(예: 1987, 신문왕, 대동법)로 검색해 보세요.</div>`;
      return;
    }
    if (!list.some(c => c.id === codexActive)) codexActive = list[0].id;
    toc.innerHTML = list.map(c => {
      const read = !!state.codex[c.id];
      return `<button type="button" class="toc-item ${c.id === codexActive ? 'active' : ''}" data-action="codex-select" data-id="${c.id}" aria-current="${c.id === codexActive ? 'true' : 'false'}">
        <span class="toc-badge ${partBadgeCls(c.part)}">${esc(c.part)}</span>
        <span class="toc-body">
          <span class="toc-title">${esc(c.title)}</span>
          <span class="toc-desc">${esc(c.desc)}</span>
        </span>
        <span class="toc-read ${read ? 'on' : ''}" aria-hidden="true">${read ? '✓' : ''}</span>
      </button>`;
    }).join('');
    renderCodexMain(list);
  }

  function renderCodexMain(list) {
    const main = document.getElementById('codex-main');
    if (!main) return;
    const c = ENC.find(x => x.id === codexActive);
    if (!c) return;
    const read = !!state.codex[c.id];
    const listNow = list || codexFiltered();
    const idx = listNow.findIndex(x => x.id === c.id);
    const prev = idx > 0 ? listNow[idx - 1] : null;
    const next = (idx >= 0 && idx < listNow.length - 1) ? listNow[idx + 1] : null;
    const stageInfo = c.stage ? STAGES.find(s => s.id === c.stage) : null;
    main.innerHTML = `
      <article class="enc-reader" data-card="${c.id}">
        <header class="reader-head">
          <div class="reader-meta">
            <span class="enc-badge ${partBadgeCls(c.part)}">${esc(c.part)}</span>
            ${c.stage ? `<span class="chip gold">STAGE ${String(c.stage).padStart(2, '0')}${stageInfo ? ' · ' + esc(stageInfo.title) : ''}</span>` : ''}
            ${c.stage ? `<button type="button" class="btn btn-accent btn-sm reader-quest-btn" data-action="start-quest" data-id="${c.stage}">⚔️ 이 단원 퀘스트 도전</button>` : ''}
          </div>
          <div class="reader-title-row">
            <h1 class="reader-title">${esc(c.title)}</h1>
            <button type="button" class="enc-check ${read ? 'on' : ''}" data-action="codex-read" data-id="${c.id}" aria-pressed="${read}">${read ? '✓ 읽음' : '읽음 표시'}</button>
          </div>
          <p class="reader-desc">${esc(c.desc)}</p>
        </header>
        <div class="reader-body">${c.html}</div>
        <footer class="reader-foot">
          <button type="button" class="btn btn-ghost btn-sm" data-action="codex-select" data-id="${prev ? prev.id : ''}" ${prev ? '' : 'disabled'}>← ${prev ? esc(prev.title) : '이전 단원 없음'}</button>
          <span class="reader-pos">${idx + 1} / ${listNow.length}</span>
          <button type="button" class="btn btn-ghost btn-sm" data-action="codex-select" data-id="${next ? next.id : ''}" ${next ? '' : 'disabled'}>${next ? esc(next.title) : '다음 단원 없음'} →</button>
        </footer>
      </article>`;
  }

  function renderCodexList() {
    const list = document.getElementById('codex-list');
    if (!list) return;
    const q = codexQuery.trim().toLowerCase();
    const filtered = ENC.filter(c => (codexPart === '전체' || c.part === codexPart) && (!q || encPlain(c).includes(q)));
    if (!filtered.length) {
      list.innerHTML = `<div class="codex-empty">🔎 "${esc(codexQuery)}"에 해당하는 도감 내용을 찾지 못했어요. 다른 키워드(예: 1987, 신문왕, 대동법)로 검색해 보세요.</div>`;
      return;
    }
    list.innerHTML = filtered.map(c => {
      const isOpen = codexOpen.has(c.id) || q.length > 0;
      const read = !!state.codex[c.id];
      const badgeCls = c.part === '기초' ? '' : (c.part === '부록' ? 'appx' : 'unit');
      return `<article class="enc-card ${isOpen ? 'open' : ''}" id="enc-${c.id}" data-card="${c.id}">
        <div class="enc-head">
          <button type="button" class="enc-head-main" data-action="codex-toggle" data-id="${c.id}" aria-expanded="${isOpen}">
            <span class="enc-badge ${badgeCls}">${esc(c.part)}</span>
            <span class="enc-titlebox">
              <strong>${esc(c.title)}</strong>
              <small>${esc(c.desc)}</small>
            </span>
            ${c.stage ? `<span class="chip gold">STAGE ${String(c.stage).padStart(2, '0')}</span>` : ''}
          </button>
          <button type="button" class="enc-check ${read ? 'on' : ''}" data-action="codex-read" data-id="${c.id}" aria-pressed="${read}">${read ? '✓ 읽음' : '읽음 표시'}</button>
          <button type="button" class="enc-caret" data-action="codex-toggle" data-id="${c.id}" aria-label="펼치기">▼</button>
        </div>
        <div class="enc-body">${isOpen ? c.html + (c.stage ? `<div class="enc-foot"><button type="button" class="btn btn-accent btn-sm" data-action="start-quest" data-id="${c.stage}">⚔️ STAGE ${String(c.stage).padStart(2, '0')} ${esc((STAGES.find(s => s.id === c.stage) || {}).title || '')} 퀘스트 도전</button></div>` : '') : ''}</div>
      </article>`;
    }).join('');
  }

  function toggleCodex(id) {
    const card = document.getElementById('enc-' + id);
    if (!card) return;
    const willOpen = !card.classList.contains('open');
    if (willOpen) {
      codexOpen.add(id); card.classList.add('open');
      const c = ENC.find(x => x.id === id) || {};
      card.querySelector('.enc-body').innerHTML = (c.html || '') + (c.stage ? `<div class="enc-foot"><button type="button" class="btn btn-accent btn-sm" data-action="start-quest" data-id="${c.stage}">⚔️ STAGE ${String(c.stage).padStart(2, '0')} ${esc((STAGES.find(s => s.id === c.stage) || {}).title || '')} 퀘스트 도전</button></div>` : '');
    }
    else { codexOpen.delete(id); card.classList.remove('open'); card.querySelector('.enc-body').innerHTML = ''; }
    const btn = card.querySelector('.enc-head-main');
    if (btn) btn.setAttribute('aria-expanded', String(willOpen));
  }
  function toggleCodexRead(id) {
    const now = !state.codex[id];
    if (now) {
      state.codex[id] = true;
      if (!state.codexReward[id]) { state.codexReward[id] = true; addXP(8); toast('📖 도감 회독 완료! +8 XP'); }
    } else { delete state.codex[id]; }
    save();
    const btn = document.querySelector(`.enc-check[data-id="${id}"]`);
    if (btn) { btn.classList.toggle('on', now); btn.setAttribute('aria-pressed', String(now)); btn.textContent = now ? '✓ 읽음' : '읽음 표시'; }
    const readCount = ENC.filter(c => state.codex[c.id]).length;
    const txt = document.getElementById('codex-progress-txt');
    const fill = document.getElementById('codex-progress-fill');
    if (txt) txt.textContent = `회독 ${readCount} / ${ENC.length}`;
    if (fill) fill.style.width = Math.round(readCount / ENC.length * 100) + '%';
    const tocItem = document.querySelector(`.toc-item[data-id="${id}"] .toc-read`);
    if (tocItem) { tocItem.classList.toggle('on', now); tocItem.textContent = now ? '✓' : ''; }
  }

  /* =========================================================
     EVENTS
     ========================================================= */
  document.addEventListener('click', function (e) {
    const nav = e.target.closest('[data-nav]');
    if (nav) {
      const v = nav.getAttribute('data-nav');
      playSound('tap');
      go(v === 'home' ? 'home' : v);
      return;
    }
    const el = e.target.closest('[data-action]');
    if (!el) return;
    const act = el.getAttribute('data-action');
    const id = el.getAttribute('data-id');
    const num = el.getAttribute('data-i');
    const pair = el.getAttribute('data-pair');

    switch (act) {
      case 'stage': playSound('tap'); go('stage/' + id); break;
      case 'start-quest': {
        const sid = Number(id);
        quest = newQuest(sid);
        if (parseHash().view === 'quest' && parseHash().param === String(sid)) { renderQuestView(); window.scrollTo(0, 0); }
        else go('quest/' + sid);
        break;
      }
      case 'start-random': {
        quest = newRandomQuest();
        if (parseHash().view === 'quest' && parseHash().param === 'random') { renderQuestView(); window.scrollTo(0, 0); }
        else go('quest/random');
        break;
      }
      case 'start-random-len': {
        const n = Number(id);
        if ([10, 25, 50].indexOf(n) >= 0) { randomPrefs().len = n; save(); }
        quest = newRandomQuest();
        if (parseHash().view === 'quest' && parseHash().param === 'random') { renderQuestView(); window.scrollTo(0, 0); }
        else go('quest/random');
        break;
      }
      case 'random-len': {
        const n = Number(id);
        if ([10, 25, 50].indexOf(n) >= 0) { randomPrefs().len = n; save(); renderRandomBrief(); }
        break;
      }
      case 'random-full': {
        const rp = randomPrefs();
        rp.full = !rp.full;
        save();
        renderRandomBrief();
        break;
      }
      case 'quit-quest': {
        const mode = quest && quest.mode;
        clearTimer(); quest = null;
        if (mode === 'random') go('random'); else go(id ? 'stage/' + id : 'stages');
        break;
      }
      case 'choice': if (quest) handleAnswer(Number(num), false); else if (boss) handleBossAnswer(Number(num), false); break;
      case 'submit-blank': if (quest) handleAnswer(null, false); else if (boss) handleBossAnswer(null, false); break;
      case 'next': if (quest) nextQuestStep(); else if (boss) nextBossStep(); break;
      case 'nav-boss': go('boss'); break;
      case 'nav-stages': go('stages'); break;
      case 'boss-retry': boss = newBoss(); renderBossView(); window.scrollTo(0, 0); break;
      case 'match-stage': matchStage = Number(id); match = null; renderMatchView(); break;
      case 'match-stage-go': matchStage = Number(id); match = null; go('match'); break;
      case 'match-start': startMatch(matchStage); window.scrollTo(0, 0); break;
      case 'match-exit': match = null; clearTimer(); renderMatchView(); window.scrollTo(0, 0); break;
      case 'match-left': matchClick('left', Number(pair)); break;
      case 'match-right': matchClick('right', Number(pair)); break;
      case 'codex-open': go('codex/' + id); break;
      case 'codex-select': {
        const nid = el.getAttribute('data-id');
        if (!nid || !ENC.some(c => c.id === nid)) break;
        codexActive = nid;
        codexOpen.add(nid);
        if (isDesktopView()) {
          renderCodexTOC();
          const lay = document.getElementById('codex-layout');
          if (lay && lay.scrollIntoView) lay.scrollIntoView({ block: 'start' });
          try { history.replaceState(null, '', '#/codex/' + nid); } catch (err) {}
        } else {
          go('codex/' + nid);
        }
        break;
      }
      case 'codex-toggle': toggleCodex(id); break;
      case 'codex-read': toggleCodexRead(id); break;
      case 'codex-part': {
        codexPart = el.getAttribute('data-part');
        $$('.part-chip').forEach(b => b.classList.toggle('active', b.getAttribute('data-part') === codexPart));
        if (isDesktopView()) renderCodexTOC(); else renderCodexList();
        break;
      }
      case 'codex-openall': {
        const allOpen = ENC.every(c => codexOpen.has(c.id));
        if (allOpen) codexOpen.clear(); else ENC.forEach(c => codexOpen.add(c.id));
        renderCodexList();
        break;
      }
      case 'reset-open': openResetModal(); break;
      case 'reset-cancel': closeModal(); break;
      case 'reset-cancel-backdrop': if (e.target === el) closeModal(); break;
      case 'reset-confirm': {
        state = defaultState(); save(); closeModal(); codexOpen = new Set(); codexActive = null; quest = null; boss = null; match = null;
        toast('기록을 초기화했습니다'); go('home'); if (parseHash().view === 'home') renderHome();
        break;
      }
      default: break;
    }
  });

  document.addEventListener('input', function (e) {
    if (e.target && e.target.id === 'codex-q') {
      codexQuery = e.target.value;
      if (isDesktopView()) renderCodexTOC(); else renderCodexList();
    }
  });

  document.addEventListener('keydown', function (e) {
    if (e.repeat) return;
    const tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA') {
      if (e.key === 'Enter' && e.target.id === 'blank-input') {
        e.preventDefault();
        if (quest) handleAnswer(null, false); else if (boss) handleBossAnswer(null, false);
      }
      return;
    }
    if (e.key === 'Escape') { closeModal(); return; }
    const inQuest = quest && !quest.locked && !quest.done;
    const inBoss = boss && !boss.locked && !boss.done && !boss.result;
    if (inQuest || inBoss) {
      const q = inQuest ? ALL[quest.qids[quest.idx]] : ALL[boss.queue[0]];
      if (q && q.type === 'choice' && ['1', '2', '3', '4'].includes(e.key)) {
        e.preventDefault();
        const i = Number(e.key) - 1;
        if (inQuest) handleAnswer(i, false); else handleBossAnswer(i, false);
        return;
      }
    }
    if (e.key === 'Enter' || e.key === ' ') {
      const nb = document.getElementById('next-btn');
      if (nb) {
        if (document.activeElement === nb) return; // 버튼에 포커스가 있으면 기본 클릭이 처리
        e.preventDefault();
        nb.click();
      }
    }
  });

  /* sound toggle */
  function initSoundBtn() {
    const btn = document.getElementById('sound-btn');
    if (!btn) return;
    btn.textContent = state.sound ? '🔊' : '🔇';
    btn.classList.toggle('off', !state.sound);
    btn.addEventListener('click', () => {
      state.sound = !state.sound;
      save();
      btn.textContent = state.sound ? '🔊' : '🔇';
      btn.classList.toggle('off', !state.sound);
      if (state.sound) playSound('tap');
    });
  }

  /* init */
  let booted = false;
  function boot() {
    if (booted) return; booted = true;
    ensureState();
    rebuildGenSpecs();
    initSoundBtn();
    updateBadge();
    if (!location.hash) { history.replaceState(null, '', '#/home'); }
    route();
  }
  window.addEventListener('hashchange', route);
  window.addEventListener('DOMContentLoaded', boot);
  if (document.readyState !== 'loading') boot();

  // PC ↔ 모바일 폭 전환 시 도감 레이아웃(2단 ↔ 아코디언)을 다시 그린다
  const mqDesktop = window.matchMedia('(min-width: 1000px)');
  function onViewportModeChange() {
    if (booted && parseHash().view === 'codex') renderCodexView();
  }
  if (mqDesktop.addEventListener) mqDesktop.addEventListener('change', onViewportModeChange);
  else if (mqDesktop.addListener) mqDesktop.addListener(onViewportModeChange);

  // QA·디버그용 최소 핸들 (읽기 전용 정보)
  window.KHQ = {
    get state() { return state; },
    get quest() { return quest; },
    getQuestion(id) { return ALL[id] || null; },
    facts: FACTS.length,
    get boss() { return boss; },
    get match() { return match; },
    totalQuestions: TOTAL_Q,
    stages: STAGES,
    byStage: BY_STAGE
  };
})();
