/* EX-DATA データの分布：並べ替え済みの生データ（または度数・5つの値）→ 問題文・図・正答・ヒント・解説を同じデータから作る。
 * 四分位数は中学校の教科書の方法（小さい順に並べ、中央値で前半・後半に分ける。奇数個のときは中央値をどちらにも入れない）。
 * 正答はデータモデルから求め、SVG の座標は使わない。乱数は seed 付きの mulberry32（Math.random・eval・Function は使わない）。
 * 「必ず正しいといえる」は、表示と矛盾しないデータ（同じ値の重なりを含む）で確かめ、正解だけが必ず成り立つようにする。 */
(function () {
  'use strict';
  const COURSE_ID = 'data-distribution';
  const RNG_VERSION = 'mulberry32-v1';
  const SCHEMA_VERSION = 2;
  const MAX_RETRY = 50;
  const COVERAGE_REQUIRED_GROUPS = ['dist.frequency', 'dist.quartiles', 'dist.box_read', 'dist.hist_read', 'dist.transform'];
  const COVERAGE_GROUP_MAP = {
    'dist.frequency': ['dist.frequency', 'dist.cumulative'],
    'dist.quartiles': ['dist.quartiles'],
    'dist.box_read': ['dist.box_read', 'dist.compare'],
    'dist.hist_read': ['dist.hist_read', 'dist.compare'],
    'dist.transform': ['dist.transform', 'dist.transfer']
  };
  const groupsOfTag = tag => Object.keys(COVERAGE_GROUP_MAP).filter(g => COVERAGE_GROUP_MAP[g].includes(tag));
  const KEYS = ['ア', 'イ', 'ウ', 'エ'];

  /* ---------- 乱数・seed ---------- */
  function utf8(s) {
    const out = [];
    for (const ch of String(s)) {
      let c = ch.codePointAt(0);
      if (c < 0x80) out.push(c);
      else if (c < 0x800) out.push(0xC0 | c >> 6, 0x80 | c & 63);
      else if (c < 0x10000) out.push(0xE0 | c >> 12, 0x80 | c >> 6 & 63, 0x80 | c & 63);
      else out.push(0xF0 | c >> 18, 0x80 | c >> 12 & 63, 0x80 | c >> 6 & 63, 0x80 | c & 63);
    }
    return out;
  }
  // FNV-1a 32bit。各要素を UTF-8 にし、長さ接頭辞（{byteLength}:{value}）を付けて連結する
  function fnvParts(parts) {
    let h = 2166136261;
    for (const p of parts) {
      const v = typeof p === 'number' ? String(p >>> 0) : String(p);
      const bytes = utf8(`${utf8(v).length}:${v}`);
      for (const b of bytes) h = Math.imul(h ^ b, 16777619);
    }
    return h >>> 0;
  }
  function mulberry32(seed) { let a = seed >>> 0; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  const int = (r, lo, hi) => lo + Math.floor(r() * (hi - lo + 1));
  const pick = (r, a) => a[Math.floor(r() * a.length)];
  function shuffle(r, a) { const b = a.slice(); for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; }
  function canonical(v) {
    if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']';
    if (v && typeof v === 'object') return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + canonical(v[k])).join(',') + '}';
    return JSON.stringify(v);
  }

  /* ---------- 統計（教科書の方法） ---------- */
  const sum = a => a.reduce((s, x) => s + x, 0);
  const asc = a => a.slice().sort((x, y) => x - y);
  function medianSorted(s) { const n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; }
  function fiveOf(values) {
    const s = asc(values), n = s.length, h = Math.floor(n / 2);
    return { min: s[0], q1: medianSorted(s.slice(0, h)), med: medianSorted(s), q3: medianSorted(s.slice(n - h)), max: s[n - 1] };
  }
  function statOfFive(f, stat) {
    if (stat === 'range') return f.max - f.min;
    if (stat === 'iqr') return f.q3 - f.q1;
    return f[stat];
  }
  function statOfData(data, stat) { if (stat === 'mean') return sum(data) / data.length; return statOfFive(fiveOf(data), stat); }
  function cumulative(freqs) { let c = 0; return freqs.map(f => (c += f)); }
  function classOfRank(freqs, k) { let c = 0; for (let i = 0; i < freqs.length; i++) { c += freqs[i]; if (k <= c) return i; } return -1; }
  // 5つの値の順位（1始まり）。2つあるときはその平均
  function statRanks(n, stat) {
    const h = Math.floor(n / 2);
    const mid = (len, off) => (len % 2 ? [off + (len + 1) / 2] : [off + len / 2, off + len / 2 + 1]);
    if (stat === 'min') return [1];
    if (stat === 'max') return [n];
    if (stat === 'med') return mid(n, 0);
    if (stat === 'q1') return mid(h, 0);
    if (stat === 'q3') return mid(h, n - h);
    return null;
  }
  const fmt = v => (Number.isInteger(v) ? String(v) : String(+v.toFixed(2)));
  function dec2(t100) { const i = Math.floor(t100 / 100), f = String(t100 % 100).padStart(2, '0').replace(/0+$/, ''); return f ? `${i}.${f}` : String(i); }
  const M = s => `\\(${s}\\)`;
  const STAT_NAME = { min: '最小値', q1: '第1四分位数', med: '中央値', q3: '第3四分位数', max: '最大値', range: '範囲', iqr: '四分位範囲', mean: '平均値' };
  const FIVE = ['min', 'q1', 'med', 'q3', 'max'];

  /* ---------- 場面（すべて架空） ---------- */
  const HIST_CTX = [
    { who: 'ある中学校の1年生', what: '通学時間', axis: '通学時間', unit: '分', widths: [5], starts: [0, 5], maxEnd: 45 },
    { who: 'ある中学校の2年生', what: '1日の読書時間', axis: '読書時間', unit: '分', widths: [10], starts: [0, 10], maxEnd: 80 },
    { who: 'ある中学校の3年生', what: '握力の記録', axis: '握力', unit: 'kg', widths: [5], starts: [10, 15], maxEnd: 50 },
    { who: 'ある中学校の2年生', what: 'ハンドボール投げの記録', axis: '記録', unit: 'm', widths: [5], starts: [5, 10], maxEnd: 45 },
    { who: 'ある中学校の1年生', what: '小テストの得点', axis: '得点', unit: '点', widths: [5], starts: [15, 20], maxEnd: 50 } // 満点は書かない（最後の階級「45点以上50点未満」に満点が入らない食い違いを作らない）
  ];
  // 生データ（Q4・Q6）。12個のときは月ごとの値
  const RAW_CTX = [
    { cap: n => `${n}人の生徒が1分間に行った上体起こしの回数`, subj: '上体起こしの回数', unit: '回', lo: 12, hi: 40 },
    { cap: n => `あるチームの${n}試合の得点`, subj: '得点', unit: '点', lo: 0, hi: 24 },
    { cap: n => `${n}人の生徒が10点満点の漢字テストを2回受けたときの、2回の合計点`, subj: '合計点', unit: '点', lo: 4, hi: 20 },
    { cap: n => `ある図書室で${n}日間に借りられた本の冊数`, subj: '本の冊数', unit: '冊', lo: 6, hi: 34 }
  ];
  const RAW_CTX12 = { cap: () => 'ある町の1年間の、月ごとの雨の日の日数', subj: '雨の日の日数', unit: '日', lo: 2, hi: 20 };
  // 箱ひげ図（データの個数は 4m+3。5つの値がすべてデータの値になる）
  const BOX_CTX = [
    { names: ['A店', 'B店', 'C店', 'D店'], intro: (g, n) => `${g}について、ある月の${n}日間の1日の来店者数を調べ、`, subj: '1日の来店者数', axis: '来店者数', unit: '人', item: '日', counter: '日', ns: [31], a0s: [20, 30, 40], spans: [40, 50, 60] },
    { names: ['1組', '2組', '3組', '4組'], intro: (g, n, many) => `${g}の生徒${many ? 'それぞれ' : ''}${n}人について、ハンドボール投げの記録を調べ、`, subj: 'ハンドボール投げの記録', axis: '記録', unit: 'm', item: '生徒', counter: '人', ns: [31, 35], a0s: [5, 10], spans: [30] },
    { names: ['A班', 'B班', 'C班', 'D班'], intro: (g, n, many) => `${g}の生徒${many ? 'それぞれ' : ''}${n}人について、1分間の上体起こしの回数を調べ、`, subj: '上体起こしの回数', axis: '回数', unit: '回', item: '生徒', counter: '人', ns: [15, 19, 23], a0s: [10, 15], spans: [30] },
    { names: ['A地点', 'B地点', 'C地点', 'D地点'], intro: (g, n) => `${g}について、${n}日間に1日に通った自転車の台数を調べ、`, subj: '1日に通った自転車の台数', axis: '台数', unit: '台', item: '日', counter: '日', ns: [31], a0s: [20, 40], spans: [40, 60] }
  ];
  const HIST2_CTX = [
    { names: ['A組', 'B組'], what: '通学時間', axis: '通学時間', unit: '分', item: '生徒', counter: '人', widths: [5], starts: [0, 5], maxEnd: 40 },
    { names: ['A組', 'B組'], what: '1日の読書時間', axis: '読書時間', unit: '分', item: '生徒', counter: '人', widths: [10], starts: [0, 10], maxEnd: 70 },
    { names: ['A組', 'B組'], what: 'ハンドボール投げの記録', axis: '記録', unit: 'm', item: '生徒', counter: '人', widths: [5], starts: [5, 10], maxEnd: 45 }
  ];

  /* ---------- データの作り方 ---------- */
  // 山の形の度数（peak のまわりが多い）。どの階級も minEach 以上、maxF 以下
  function bellFreqs(r, N, k, opts) {
    opts = opts || {};
    const peak = opts.peak != null ? opts.peak : int(r, 1, k - 2);
    const weights = Array.from({ length: k }, (_, i) => Math.max(1, 4 - Math.abs(i - peak)) + (r() < 0.3 ? 1 : 0));
    const freqs = Array(k).fill(opts.minEach == null ? 1 : opts.minEach), W = sum(weights), maxF = opts.maxF || 99;
    let guard = 0;
    while (sum(freqs) < N && guard++ < 5000) {
      let x = r() * W, i = 0; while (x >= weights[i]) { x -= weights[i]; i++; }
      if (freqs[i] < maxF) freqs[i]++;
    }
    return sum(freqs) === N ? freqs : null;
  }
  // 度数から、各階級の中の整数の値を作る（並べ替え済み）
  function histValues(r, start, width, freqs) {
    const out = [];
    freqs.forEach((f, i) => { for (let j = 0; j < f; j++) out.push(start + i * width + Math.floor(r() * width)); });
    return asc(out);
  }
  // 5つの値（目盛りの上、gap 目盛り以上はなれる）
  function gridFive(r, a0, a1, step, minGap, minBox) {
    const cells = Math.round((a1 - a0) / step);
    for (let t = 0; t < 200; t++) {
      const pos = asc(Array.from({ length: 5 }, () => int(r, 1, cells - 1)));
      let ok = true;
      for (let i = 1; i < 5; i++) if (pos[i] - pos[i - 1] < minGap) ok = false;
      if (!ok || pos[3] - pos[1] < (minBox || minGap)) continue;
      const v = pos.map(p => a0 + p * step);
      return { min: v[0], q1: v[1], med: v[2], q3: v[3], max: v[4] };
    }
    return null;
  }
  // n=4m+3 のデータを5つの値から作る。mode: low（あいだを下の値にそろえる）/ high（上の値）/ rand
  function boxFill(d, mode, r, put) {
    const n = d.n, m = (n - 3) / 4, f = d.five;
    const anchors = [[0, f.min], [m, f.q1], [2 * m + 1, f.med], [3 * m + 2, f.q3], [n - 1, f.max]];
    const out = new Array(n);
    for (let a = 0; a < 4; a++) {
      const [i0, v0] = anchors[a], [i1, v1] = anchors[a + 1];
      out[i0] = v0; out[i1] = v1;
      // squeeze: 中央値に寄せる（散らばりが小さい例）／spread: 両はしに寄せる（散らばりが大きい例）
      const lowSide = mode === 'low' || (mode === 'squeeze' && a >= 2) || (mode === 'spread' && a < 2);
      const highSide = mode === 'high' || (mode === 'squeeze' && a < 2) || (mode === 'spread' && a >= 2);
      for (let i = i0 + 1; i < i1; i++) out[i] = lowSide ? v0 : highSide ? v1 : v0 + Math.floor(r() * (v1 - v0 + 1));
    }
    // put: ちょうど X の値を1つ入れる（「X の値がある」を確かめる例）
    if (put != null) {
      for (let a = 0; a < 4; a++) {
        const [i0, v0] = anchors[a], [i1, v1] = anchors[a + 1];
        if (v0 < put && put < v1 && i1 - i0 > 1) { out[i0 + 1] = put; break; }
      }
    }
    return asc(out);
  }
  function histFill(d, mode, r) {
    const out = [];
    const mc = classOfRank(d.freqs, Math.ceil(sum(d.freqs) / 2));
    d.freqs.forEach((f, i) => {
      const lo = d.start + i * d.width, hi = lo + d.width - 1;
      const side = mode === 'squeeze' ? (i < mc ? hi : lo) : mode === 'spread' ? (i < mc ? lo : hi) : null;
      for (let j = 0; j < f; j++) out.push(side != null ? side : mode === 'low' ? lo : mode === 'high' ? hi : lo + Math.floor(r() * d.width));
    });
    return asc(out);
  }
  const fillOf = (d, mode, r, put) => (d.kind === 'box' ? boxFill(d, mode, r, put) : histFill(d, mode, r));
  function boxAxis(lo, hi) {
    let a0 = Math.floor(lo / 5) * 5, a1 = Math.ceil(hi / 5) * 5;
    if (a1 === hi) a1 += 5; if (a0 === lo && a0 > 0) a0 -= 5;
    const span = a1 - a0;
    if (span <= 30) return { a0, a1, step: 1, major: 5 };
    a0 = Math.floor(a0 / 10) * 10; a1 = Math.ceil(a1 / 10) * 10;
    return { a0, a1, step: 2, major: 10 };
  }

  /* ---------- 「必ず正しいといえるか」を決める部品 ---------- */
  const nOf = d => (d.kind === 'box' ? d.n : d.N);
  const histLo = (d, i) => d.start + i * d.width;
  // 統計量のとりうる範囲 {L,H}（箱ひげ図はその値。ヒストグラムは階級から。H は「未満」の上限）
  function ivOf(d, stat) {
    if (d.kind === 'box') {
      if (stat === 'mean') { const lo = boxFill(d, 'low'), hi = boxFill(d, 'high'); return { L: sum(lo) / d.n, H: sum(hi) / d.n }; }
      const v = statOfFive(d.five, stat); return { L: v, H: v };
    }
    const rk = k => { const c = classOfRank(d.freqs, k); return { L: histLo(d, c), H: histLo(d, c + 1) }; };
    if (FIVE.includes(stat)) { const a = statRanks(d.N, stat).map(rk); return { L: sum(a.map(x => x.L)) / a.length, H: sum(a.map(x => x.H)) / a.length }; }
    if (stat === 'range' || stat === 'iqr') { const hi = ivOf(d, stat === 'range' ? 'max' : 'q3'), lo = ivOf(d, stat === 'range' ? 'min' : 'q1'); return { L: Math.max(0, hi.L - lo.H), H: hi.H - lo.L }; }
    if (stat === 'mean') return { L: sum(d.freqs.map((f, i) => f * histLo(d, i))) / d.N, H: sum(d.freqs.map((f, i) => f * histLo(d, i + 1))) / d.N };
    return null;
  }
  const cntGE = (data, X) => data.filter(v => v >= X).length;
  const cntLE = (data, X) => data.filter(v => v <= X).length;
  // 個数のとりうる範囲 [L,H]
  function cntBounds(d, op, X) {
    if (d.kind === 'box') {
      const lo = boxFill(d, 'low'), hi = boxFill(d, 'high');
      return op === 'ge' ? [cntGE(lo, X), cntGE(hi, X)] : [cntLE(hi, X), cntLE(lo, X)];
    }
    let L = 0, H = 0;
    d.freqs.forEach((f, i) => {
      const lo = histLo(d, i), hi = histLo(d, i + 1);
      if (op === 'ge') { if (lo >= X) { L += f; H += f; } else if (hi > X) H += f; }
      else { if (hi <= X) { L += f; H += f; } else if (lo <= X) H += f; }
    });
    return [L, H];
  }
  function cmpIv(a, b) {
    if (a.L > b.H) return 'T';
    if (a.H < b.L) return 'F';
    if (a.L === b.H || a.H === b.L) return 'X'; // 境目で等しくなりうる（使わない）
    return 'U';
  }
  function medClassOf(d, stat) { const ks = statRanks(d.N, stat).map(k => classOfRank(d.freqs, k)); return ks[0] === ks[ks.length - 1] ? ks[0] : -1; }
  function medClass(d) { return medClassOf(d, 'med'); }
  // 文の判定（表示だけから）。T=必ず言える F=誤り U=わからない X=使わない
  function verdictOf(s, D) {
    const A = D[s.a], B = s.b != null ? D[s.b] : null;
    switch (s.t) {
      case 'cmp': return cmpIv(ivOf(A, s.stat), ivOf(B, s.stat));
      case 'sum': { if (nOf(A) !== nOf(B)) return 'X'; return cmpIv(ivOf(A, 'mean'), ivOf(B, 'mean')); }
      case 'half': { const [L, H] = cntBounds(A, 'ge', s.X), n = nOf(A); return 2 * L >= n ? 'T' : 2 * H < n ? 'F' : 'U'; }
      case 'le': case 'ge': { const [L, H] = cntBounds(A, s.t, s.X); return L >= s.k ? 'T' : H < s.k ? 'F' : 'U'; }
      case 'has': {
        if (A.kind === 'box') { const f = A.five; if (s.X < f.min || s.X > f.max) return 'F'; if (FIVE.some(k => f[k] === s.X)) return 'T'; return 'U'; }
        const c = Math.floor((s.X - A.start) / A.width); if (c < 0 || c >= A.freqs.length || !A.freqs[c]) return 'F'; return 'U';
      }
      case 'medclass': { const a = medClass(A), b = medClass(B); if (a < 0 || b < 0) return 'X'; return a === b ? 'T' : 'F'; }
      case 'cntcmp': { const [aL, aH] = cntBounds(A, 'ge', s.X), [bL, bH] = cntBounds(B, 'ge', s.X); return cmpIv({ L: aL, H: aH }, { L: bL, H: bH }); }
      case 'ratio': { const [aL, aH] = cntBounds(A, 'ge', s.X), [bL, bH] = cntBounds(B, 'ge', s.X), na = nOf(A), nb = nOf(B); return cmpIv({ L: aL / na, H: aH / na }, { L: bL / nb, H: bH / nb }); }
      default: return 'X';
    }
  }
  // 具体的なデータで文が成り立つか
  function evalOn(s, D, datas) {
    const a = datas[s.a], b = s.b != null ? datas[s.b] : null;
    switch (s.t) {
      case 'cmp': return statOfData(a, s.stat) > statOfData(b, s.stat);
      case 'sum': return sum(a) > sum(b);
      case 'half': return 2 * cntGE(a, s.X) >= a.length;
      case 'le': return cntLE(a, s.X) >= s.k;
      case 'ge': return cntGE(a, s.X) >= s.k;
      case 'has': return a.includes(s.X);
      case 'medclass': { const A = D[s.a], B = D[s.b], cls = (d, v) => Math.floor((v - d.start) / d.width); return cls(A, statOfData(a, 'med')) === cls(B, statOfData(b, 'med')); }
      case 'cntcmp': return cntGE(a, s.X) > cntGE(b, s.X);
      case 'ratio': return cntGE(a, s.X) / a.length > cntGE(b, s.X) / b.length;
      default: return false;
    }
  }
  // 表示と矛盾しないデータ（そろえた例・ばらした例）で、判定どおりかを確かめる。合わなければ null（その文は使わない）
  function witnessData(d, r, put) {
    const list = [fillOf(d, 'low', r), fillOf(d, 'high', r), fillOf(d, 'squeeze', r), fillOf(d, 'spread', r), fillOf(d, 'rand', r), fillOf(d, 'rand', r)];
    if (put != null && d.kind === 'box') list.push(boxFill(d, 'low', r, put));
    return list;
  }
  function checkedVerdict(s, D, r) {
    const v = verdictOf(s, D);
    if (v === 'X') return null;
    const wa = witnessData(D[s.a], r, s.t === 'has' ? s.X : null), wb = s.b != null ? witnessData(D[s.b], r) : [null];
    let anyT = false, anyF = false;
    for (const x of wa) for (const y of wb) {
      const datas = []; datas[s.a] = x; if (s.b != null) datas[s.b] = y;
      if (evalOn(s, D, datas)) anyT = true; else anyF = true;
    }
    if (v === 'T' && anyF) return null;
    if (v === 'F' && anyT) return null;
    if (v === 'U' && !(anyT && anyF)) return null;
    return v;
  }

  /* ---------- 文の言い方と理由 ---------- */
  // 人には「いる」、日・回などには「ある」
  const verbOf = c => (c.item === '生徒' ? 'いる' : 'ある'), negOf = c => (c.item === '生徒' ? 'いない' : 'ない');
  // 割合の小数（割り切れなければ小数第2位で切って「…」）
  function rateText(x) { const t = Math.round(x * 100); return Math.abs(x * 100 - t) < 1e-9 ? dec2(t) : dec2(Math.floor(x * 100 + 1e-9)) + '…'; }
  function clsText(d, i, u) { return `${histLo(d, i)}${u}以上${histLo(d, i + 1)}${u}未満`; }
  function describe(d, stat, c) {
    const u = c.unit;
    if (d.kind === 'box') return `${d.name}の${STAT_NAME[stat]}は${fmt(statOfFive(d.five, stat))}${u}`;
    if (FIVE.includes(stat)) {
      const ks = statRanks(d.N, stat).map(k => classOfRank(d.freqs, k));
      if (ks[0] === ks[ks.length - 1]) return `${d.name}の${STAT_NAME[stat]}は${clsText(d, ks[0], u)}の階級に入る`;
      // 2つの値が別の階級にあるときは、あらい範囲（下の階級の下端以上、上の階級の上端未満）で言う
      const rk = statRanks(d.N, stat);
      return `${d.name}の${STAT_NAME[stat]}は${rk[0]}番目と${rk[1]}番目の値の平均で、${clsText(d, ks[0], u)}と${clsText(d, ks[1], u)}の階級にまたがる（${histLo(d, ks[0])}${u}以上${histLo(d, ks[1] + 1)}${u}未満）`;
    }
    const iv = ivOf(d, stat);
    return `${d.name}の${STAT_NAME[stat]}は${fmt(iv.L)}${u}より大きく${fmt(iv.H)}${u}より小さい`;
  }
  function stmtText(s, D, c) {
    const A = D[s.a] && D[s.a].name, B = s.b != null ? D[s.b].name : '', u = c.unit;
    switch (s.t) {
      case 'cmp': return s.stat === 'mean' ? `${A}の${c.subj}の平均値は、${B}の平均値より大きい。` : `${A}の${STAT_NAME[s.stat]}は、${B}の${STAT_NAME[s.stat]}より大きい。`;
      case 'sum': return `${A}の${c.subj}の合計は、${B}の${c.subj}の合計より大きい。`;
      case 'half': return `${A}では、${c.subj}が${fmt(s.X)}${u}以上の${c.item}が、全体の半数以上${verbOf(c)}。`;
      case 'le': return `${A}では、${c.subj}が${fmt(s.X)}${u}以下の${c.item}が、${s.k}${c.counter}以上${verbOf(c)}。`;
      case 'ge': return `${A}では、${c.subj}が${fmt(s.X)}${u}以上の${c.item}が、${s.k}${c.counter}以上${verbOf(c)}。`;
      case 'has': return `${A}には、${c.subj}がちょうど${fmt(s.X)}${u}の${c.item}が${verbOf(c)}。`;
      case 'medclass': return `中央値が入る階級は、${A}と${B}で同じである。`;
      case 'cntcmp': return `${c.subj}が${fmt(s.X)}${u}以上の${c.item}の数は、${A}のほうが${B}より多い。`;
      case 'ratio': return `${c.subj}が${fmt(s.X)}${u}以上の${c.item}の割合は、${A}のほうが${B}より大きい。`;
      default: return '';
    }
  }
  const VERDICT_LABEL = { T: '必ず言える', F: '誤り', U: 'この図からはわからない' };
  function anchorsText(d, X, c) {
    if (d.kind !== 'box') return '';
    const m = (d.n - 3) / 4, ranks = { min: 1, q1: m + 1, med: 2 * m + 2, q3: 3 * m + 3, max: d.n };
    const below = FIVE.filter(k => d.five[k] <= X).pop(), above = FIVE.find(k => d.five[k] > X);
    const parts = [];
    if (below) parts.push(`${STAT_NAME[below]}${fmt(d.five[below])}${c.unit}は小さいほうから${ranks[below]}番目`);
    if (above) parts.push(`${STAT_NAME[above]}${fmt(d.five[above])}${c.unit}は${ranks[above]}番目`);
    return `${d.name}は${d.n}${c.counter}で、${parts.join('、')}の値。`;
  }
  function reasonText(s, v, D, c) {
    const A = D[s.a], B = s.b != null ? D[s.b] : null, u = c.unit, cnt = c.counter;
    const boxOrHist = d => (d.kind === 'box' ? '箱ひげ図' : 'ヒストグラム');
    switch (s.t) {
      case 'cmp':
        if (s.stat === 'mean') return `${boxOrHist(A)}${A.kind !== B.kind ? `や${boxOrHist(B)}` : ''}からは、1つ1つの値の散らばり方がわからないので、平均値は決まらない（${A.name}が大きい場合も小さい場合もある）。`;
        return `${describe(A, s.stat, c)}。${describe(B, s.stat, c)}。${v === 'U' ? 'どちらが大きいかは、データによって変わる。' : ''}`;
      case 'sum': return `合計＝平均値×個数。${boxOrHist(A)}からは平均値がわからないので、合計も決まらない（${A.name}が大きい場合も小さい場合もある）。`;
      case 'has': return v === 'F' ? `${fmt(s.X)}${u}は最小値より小さいか最大値より大きいので、その${c.item}は${negOf(c)}。` : `${boxOrHist(A)}からわかるのは5つの値だけで、ほかの1つ1つの値はわからない（${fmt(s.X)}${u}の${c.item}が${verbOf(c)}場合も${negOf(c)}場合もある）。`;
      case 'medclass': return `中央値が入る階級は、${A.name}が${clsText(A, medClass(A), u)}、${B.name}が${clsText(B, medClass(B), u)}。`;
      case 'half': case 'le': case 'ge': {
        const [L, H] = cntBounds(A, s.t === 'le' ? 'le' : 'ge', s.X), rel = s.t === 'le' ? '以下' : '以上';
        const need = s.t === 'half' ? `全体の半数（${nOf(A)}÷2＝${fmt(nOf(A) / 2)}${cnt}）` : `${s.k}${cnt}`;
        const head = A.kind === 'box' ? anchorsText(A, s.t === 'le' ? s.X : s.X - 1e-9, c) : `${A.name}の柱の度数から考える。`;
        // ヒストグラムの境目では人数がちょうど決まる（L＝H）ので「ちょうど」と書く
        if (v === 'T') return `${head}${fmt(s.X)}${u}${rel}の${c.item}は${L === H ? 'ちょうど' : '少なくとも'}${L}${cnt}${verbOf(c)}ので、${need}以上。`;
        if (v === 'F') return H === 0 ? `${head}${fmt(s.X)}${u}${rel}の${c.item}は1${cnt}も${negOf(c)}ので、${need}に届かない。` : `${head}${fmt(s.X)}${u}${rel}の${c.item}は${L === H ? 'ちょうど' : '多くても'}${H}${cnt}なので、${need}に届かない。`;
        return `${head}${fmt(s.X)}${u}${rel}の${c.item}は${L === 0 ? `1${cnt}も${negOf(c)}` : `${L}${cnt}の`}場合も${H}${cnt}の場合もあり、${need}以上かどうかは決まらない。`;
      }
      case 'cntcmp': case 'ratio': {
        const ga = cntBounds(A, 'ge', s.X), gb = cntBounds(B, 'ge', s.X);
        const show = (d, g) => (g[0] === g[1] ? (g[0] === 0 ? `1${cnt}も${negOf(c)}` : `ちょうど${g[0]}${cnt}`) : `${g[0]}${cnt}から${g[1]}${cnt}`) + (s.t === 'ratio' ? `（全体${nOf(d)}${cnt}）` : '');
        let tail = '';
        if (s.t === 'ratio' && v !== 'U') {
          // 差が十分ある（collect で 0.05 以上に限る）ときだけ、割り算の結論まで書く
          const exA = ga[0] === ga[1], exB = gb[0] === gb[1];
          const big = v === 'T' ? A : B, small = v === 'T' ? B : A;
          const bc = v === 'T' ? ga[0] : gb[0], sc = v === 'T' ? gb[1] : ga[1], bn = nOf(big), sn = nOf(small);
          const bEx = big === A ? exA : exB, sEx = small === A ? exA : exB;
          const bt = rateText(bc / bn), st = rateText(sc / sn);
          tail = `割合は、${big.name}が${bEx ? '' : '少なくとも'}${bc}÷${bn}＝${bt}、${small.name}が${sEx ? '' : '多くても'}${sc}÷${sn}＝${st}。${bt}＞${st}なので、${big.name}のほうが大きい。`;
        }
        return `${fmt(s.X)}${u}以上の${c.item}は、${A.name}が${show(A, ga)}、${B.name}が${show(B, gb)}。${tail}`;
      }
      default: return '';
    }
  }

  /* ---------- 問題の組み立て ---------- */
  const EVIDENCE = ['R05', 'R06', 'R07', 'R08'];
  function makeQ(tpl, params, o, qSeed) {
    const answerSpec = o.mode === 'number'
      ? { kind: 'rational', canonicalValue: o.answerLatex, formPolicy: { decimalOnly: !!o.decimalOnly, requireReducedFraction: true, numericEquivalence: true }, acceptedForms: o.decimalOnly ? ['decimal'] : ['integer', 'decimal', 'fraction'], unit: o.unit ? { symbol: o.unit, required: false } : null }
      : { kind: 'set', canonicalValue: o.correctKeys.slice(), formPolicy: { exactSet: true, multi: o.mode === 'multi' }, acceptedForms: [], unit: null };
    const fpBase = { courseId: COURSE_ID, templateId: tpl.id, questionSeed: qSeed >>> 0, generatedParams: params, answerSpec };
    const q = {
      templateId: tpl.id, courseId: COURSE_ID, trackId: null, subskillTag: tpl.tag, coverageGroup: groupsOfTag(tpl.tag),
      responseMode: 'short', answerMode: o.mode, difficulty: o.difficulty || tpl.diff,
      questionSeed: qSeed >>> 0, generatedParams: params, variant: params.variant == null ? null : params.variant,
      contentKey: tpl.id + ':' + canonical(params), fingerprint: 'fp' + fnvParts([canonical(fpBase)]).toString(36),
      promptParts: o.promptParts, prompt: o.promptParts.map(p => p.value).join(''),
      diagramModel: o.model, figure: o.figure,
      answerSpec, answerLatex: o.answerLatex || '', unit: o.unit || '', decimalOnly: !!o.decimalOnly,
      choices: o.choices || null, correctKeys: o.correctKeys || null, choiceNotes: o.notes || null, choiceLayout: o.layout || null,
      answerText: o.answerText, answer: o.mode === 'number' ? M(o.answerLatex) + (o.unit ? ' ' + o.unit : '') : o.answerText,
      rubric: null, misconceptionCodes: Array.from(new Set((o.matchers || []).map(m => m.code).concat((o.notes || []).map(n => n.code).filter(Boolean)))),
      diagnosticMatchers: o.matchers || [], generalPoint: o.point,
      hints: [o.hints[0], o.hints[1], o.solution], hintHighlights: [o.hl ? o.hl[0] : [], o.hl ? o.hl[1] : [], o.hl ? o.hl[2] : []],
      hintLeakText: o.leak || [o.hints[0], o.hints[1]], hintForbidden: o.forbidden || [],
      hintScope: { level3: 'GIVE_UP', scope: 'question' },
      solution: o.solution, workedSolution: o.solution,
      generatorConstraints: o.constraints || [], eligibleBlueprintYears: EVIDENCE,
      provenance: { rngVersion: RNG_VERSION, origin: 'original', note: '沖縄県入試の出題構造だけを参考にした独自生成（数値・場面は架空）' }
    };
    return q;
  }
  const P = html => [{ type: 'html', value: html }];
  const matcher = (code, latex, message) => ({ code, latex: String(latex), message });
  function cleanMatchers(list, answerLatex) {
    const seen = new Set([answerLatex]);
    return list.filter(m => { if (seen.has(m.latex) || /^-/.test(m.latex)) return false; seen.add(m.latex); return true; });
  }
  function histModel(c, s0, w, freqs, extra) {
    return Object.assign({ type: 'histogram', start: s0, width: w, freqs: freqs.slice(), total: sum(freqs), unit: c.unit }, extra || {});
  }
  const histFig = (c, s0, w, freqs, name) => ({ start: s0, width: w, freqs: freqs.slice(), unit: c.unit, axisLabel: c.axis, total: sum(freqs), counter: c.counter || '人', name: name || '' });
  const bounded = (c, w, s0) => `階級の幅は${w}${c.unit}で、たとえば「${s0}${c.unit}以上${s0 + w}${c.unit}未満」のように区切っています。`;

  /* ===== Q1 相対度数（ヒストグラム） ===== */
  const T_REL = {
    id: 'rel-freq', tag: 'dist.frequency', diff: 1,
    gen(r) {
      for (let t = 0; t < 400; t++) {
        // 答え（相対度数）を先に 0.05〜0.40 から均等に選び、その度数の階級を作る（答えが小さい値にかたよらないように）
        const t100 = pick(r, [5, 10, 15, 20, 25, 30, 35, 40]);
        const Ns = [30, 35, 40].filter(n => (n * t100) % 100 === 0), N = pick(r, Ns), f = N * t100 / 100;
        const c = pick(r, HIST_CTX), k = int(r, 5, 7), w = pick(r, c.widths), s0 = pick(r, c.starts);
        if (s0 + k * w > c.maxEnd) continue;
        // 聞く階級 ci（最初・最後でない）と、それより度数の多い最頻の階級 p（となり）
        const ci = int(r, 1, k - 2), p = r() < 0.5 ? ci - 1 : ci + 1;
        const lowPv = Math.max(f + 1, Math.ceil((N - f + k - 2) / (k - 1)));
        const pv = lowPv + int(r, 0, 2), R = N - f - pv;
        if (R < k - 2) continue;
        const rest = bellFreqs(r, R, k - 2, { minEach: 1, maxF: pv - 1, peak: Math.min(k - 3, Math.max(0, p < ci ? p : p - 1)) });
        if (!rest) continue;
        const freqs = []; let ri = 0;
        for (let i = 0; i < k; i++) freqs.push(i === ci ? f : i === p ? pv : rest[ri++]);
        if (pv > 20 || Math.max(...rest) >= pv) continue; // p だけが最頻の階級
        const cum = cumulative(freqs);
        const params = { ctx: HIST_CTX.indexOf(c), N, start: s0, width: w, freqs, ask: ci };
        const cls = clsText({ start: s0, width: w }, ci, c.unit), ans = dec2(t100);
        const ms = [matcher('DIST-DENOMINATOR', f, '相対度数は、その階級の度数を度数の合計でわった値だよ。'), matcher('DIST-DENOMINATOR', t100, '百分率ではなく、全体を1とした割合（小数）で答えよう。')];
        if ((cum[ci] * 100) % N === 0) ms.push(matcher('DIST-CUMULATIVE', dec2(cum[ci] * 100 / N), 'その階級だけの度数を使おう。左の柱からたさないよ。'));
        for (const j of [ci - 1, ci + 1]) if ((freqs[j] * 100) % N === 0) ms.push(matcher('DIST-GRAPH', dec2(freqs[j] * 100 / N), 'となりの柱を読んでいないかな。横じくの階級の境目を確かめよう。'));
        const h1 = `相対度数＝（その階級の度数）÷（度数の合計）です。ヒストグラムでは、柱の高さがその階級の度数です。柱の上の辺から横に目盛りを読もう。`;
        const h2 = `「${cls}」の柱（強調した柱）の高さを読んで、その度数を、度数の合計 ${N} 人でわろう。`;
        return {
          params, o: {
            mode: 'number', answerLatex: ans, unit: '', decimalOnly: true,
            promptParts: P(`下のヒストグラムは、${c.who}${N}人の${c.what}をまとめたものです。${bounded(c, w, s0)}<br>${c.what.replace(/^50点満点の/, '')}が<b>${cls}</b>の階級の相対度数を求めなさい。<b>小数で</b>答えなさい。`),
            model: histModel(c, s0, w, freqs, { ask: ci, relT100: t100 }),
            figure: { kind: 'hist', hist: histFig(c, s0, w, freqs) },
            hints: [h1, h2], hl: [[], ['bar:' + ci], ['bar:' + ci]], leak: [h1, h2], forbidden: [ans],
            solution: `ヒストグラムで「${cls}」の柱の高さを読むと、度数は ${f} 人です。度数の合計は ${N} 人なので、相対度数は ${f}÷${N}＝${ans} です。答えは ${ans} です。`,
            matchers: cleanMatchers(ms, ans), point: '相対度数は（その階級の度数）÷（度数の合計）。答えは小数で書く。',
            constraints: ['N∈{30,35,40}', '相対度数は小数第2位までで割り切れる', '0.05≤相対度数≤0.40', '最初・最後・最頻の階級を聞かない']
          }
        };
      }
      return null;
    }
  };

  /* ===== Q2 累積度数・累積相対度数（度数分布表） ===== */
  const T_CUM = {
    id: 'cumulative', tag: 'dist.cumulative', diff: 1,
    gen(r, variant) {
      const rel = variant === 'rel';
      for (let t = 0; t < 400; t++) {
        const c = pick(r, HIST_CTX), N = rel ? pick(r, [30, 35, 40]) : int(r, 20, 40), k = int(r, 5, 7), w = pick(r, c.widths), s0 = pick(r, c.starts);
        if (s0 + k * w > c.maxEnd) continue;
        const freqs = bellFreqs(r, N, k, { minEach: 1, maxF: 14 });
        if (!freqs) continue;
        const cum = cumulative(freqs), j = int(r, 2, k - 1), C = cum[j - 1], B = s0 + j * w;
        if (rel && ((C * 100) % N !== 0 || C * 10 < N || C * 10 > N * 9)) continue;
        const lastCls = clsText({ start: s0, width: w }, j - 1, c.unit);
        const params = { ctx: HIST_CTX.indexOf(c), N, start: s0, width: w, freqs, j, variant: rel ? 'rel' : 'count' };
        const table = { start: s0, width: w, freqs, total: N, unit: c.unit, axisLabel: c.axis, caption: `${c.who}${N}人の${c.what}`, counter: '人' };
        const added = freqs.slice(0, j).map((f, i) => clsText({ start: s0, width: w }, i, c.unit));
        let ans, ms, prompt, h1, h2, sol, point;
        if (!rel) {
          ans = String(C);
          ms = [matcher('DIST-CUMULATIVE', freqs[j - 1], `「${B}${c.unit}未満」は、いちばん上の階級から「${lastCls}」までの度数をすべてたした数だよ。`),
            matcher('DIST-CUMULATIVE', C + freqs[j], `「未満」なので、${B}${c.unit}以上の階級は入らないよ。`),
            matcher('DIST-CUMULATIVE', N - C, `「以上」と「未満」を取り違えていないかな。${B}${c.unit}未満の人数を数えよう。`)];
          prompt = `下の度数分布表は、${c.who}${N}人の${c.what}をまとめたものです。<br>${c.what.replace(/^50点満点の/, '')}が<b>${B}${c.unit}未満</b>の人は何人ですか。`;
          h1 = `「${B}${c.unit}未満」の人数は、いちばん上（小さいほう）の階級から順に度数をたした数（累積度数）です。`;
          h2 = `たす階級は、${added.map(x => `「${x}」`).join('、')}の${j}つです。`;
          sol = `${B}${c.unit}未満の人数は、${added.map(x => `「${x}」`).join('・')}の度数の合計です。${freqs.slice(0, j).join('＋')}＝${C}（人）。答えは ${C} 人です。`;
          point = '「○未満」の人数は、最初の階級から境目の手前の階級までの度数をたす。';
        } else {
          ans = dec2(C * 100 / N);
          ms = [matcher('DIST-DENOMINATOR', C, '累積相対度数は、累積度数を度数の合計でわった値だよ。'), matcher('DIST-DENOMINATOR', C * 100 / N, '百分率ではなく、全体を1とした割合（小数）で答えよう。')];
          if ((freqs[j - 1] * 100) % N === 0) ms.push(matcher('DIST-CUMULATIVE', dec2(freqs[j - 1] * 100 / N), 'その階級だけでなく、最初の階級からその階級までの度数をたしてからわろう。'));
          if (((C + freqs[j]) * 100) % N === 0) ms.push(matcher('DIST-CUMULATIVE', dec2((C + freqs[j]) * 100 / N), `その階級（${lastCls}）までをたそう。次の階級は入らないよ。`));
          prompt = `下の度数分布表は、${c.who}${N}人の${c.what}をまとめたものです。<br><b>${lastCls}</b>の階級の累積相対度数を求めなさい。<b>小数で</b>答えなさい。`;
          h1 = `累積相対度数＝（最初の階級からその階級までの度数の合計）÷（度数の合計）です。`;
          h2 = `最初の階級から「${lastCls}」の階級までの度数（${freqs.slice(0, j).join('、')}）をたして、度数の合計 ${N} 人でわろう。`;
          sol = `最初の階級から「${lastCls}」までの度数をたすと ${freqs.slice(0, j).join('＋')}＝${C}（人）。累積相対度数は ${C}÷${N}＝${ans} です（最初の階級からの相対度数をたしても同じ）。答えは ${ans} です。`;
          point = '累積相対度数は（その階級までの累積度数）÷（度数の合計）。';
        }
        return {
          params, o: {
            mode: 'number', answerLatex: ans, unit: rel ? '' : '人', decimalOnly: rel, difficulty: rel ? 2 : 1,
            promptParts: P(prompt), model: Object.assign(histModel(c, s0, w, freqs, { boundary: B, j, cumulative: C }), { type: 'frequency-table' }),
            figure: { kind: 'table', table }, hints: [h1, h2], leak: [h1, h2.replace(/（[^）]*）/, '')], forbidden: [ans],
            solution: sol, matchers: cleanMatchers(ms, ans), point,
            constraints: rel ? ['N∈{30,35,40}', '累積相対度数は小数第2位までで割り切れる'] : ['20≤N≤40']
          }
        };
      }
      return null;
    }
  };

  /* ===== Q3 k 番目・中央値が入る階級（ヒストグラム、階級のボタン） ===== */
  const T_HCLASS = {
    id: 'hist-class', tag: 'dist.hist_read', diff: 2,
    gen(r) {
      for (let t = 0; t < 400; t++) {
        const c = pick(r, HIST_CTX), N = int(r, 20, 40), k = int(r, 5, 7), w = pick(r, c.widths), s0 = pick(r, c.starts);
        if (s0 + k * w > c.maxEnd) continue;
        const freqs = bellFreqs(r, N, k, { minEach: 1, maxF: 13 });
        if (!freqs) continue;
        const kind = pick(r, ['med', 'med', 'small', 'large']);
        let ranks, target;
        if (kind === 'med') { ranks = statRanks(N, 'med'); target = '中央値'; }
        else { const kk = int(r, 3, Math.floor(N / 2) - 2); ranks = [kind === 'small' ? kk : N - kk + 1]; target = `${kind === 'small' ? '小さい' : '大きい'}ほうから${kk}番目の値`; }
        const cls = ranks.map(x => classOfRank(freqs, x));
        if (cls[0] !== cls[cls.length - 1]) continue;
        const ci = cls[0];
        if (ci < 1 || ci > k - 2) continue;
        const maxF = Math.max(...freqs), modal = freqs.indexOf(maxF);
        if (kind === 'med' && ci === modal && r() < 0.7) continue;
        const cum = cumulative(freqs), d = { start: s0, width: w };
        const label = i => `${histLo(d, i)}${c.unit}以上${histLo(d, i + 1)}${c.unit}未満`;
        const choices = freqs.map((f, i) => ({ key: 'c' + i, text: label(i) }));
        const notes = freqs.map((f, i) => {
          const a = (i ? cum[i - 1] : 0) + 1, b = cum[i];
          return { key: 'c' + i, verdict: i === ci ? 'T' : 'F', line: `${label(i)}：${i === ci ? '正しい' : '誤り'}。小さいほうから${a}番目〜${b}番目の値が入る階級。`, code: i === modal && i !== ci ? 'DIST-GRAPH' : 'DIST-GRAPH', diag: i === modal && kind === 'med' ? 'いちばん高い柱は最頻値の階級だよ。中央値は、小さいほうから数えた順番で決まるよ。' : '左の柱から順に度数をたして、何番目の値がどの柱に入るか数えよう。' };
        });
        const rankText = ranks.length === 2 ? `${ranks[0]}番目と${ranks[1]}番目の値の平均` : `${ranks[0]}番目の値`;
        const h1 = `${N}人の記録を小さい順に並べたとき、${target}は小さいほうから何番目の値かを考えよう。そのあと、左の柱から順に度数をたしていこう。`;
        const h2 = `${kind === 'med' ? `${N}人なので、中央値は小さいほうから${rankText}です。` : `${target}は、小さいほうから${ranks[0]}番目の値です。`}いちばん左の柱は ${freqs[0]} 人です。左から順に度数をたして、${ranks[ranks.length - 1]}番目がどの柱に入るかを調べよう。`;
        const params = { ctx: HIST_CTX.indexOf(c), N, start: s0, width: w, freqs, kind, ranks };
        const sol = `左の柱から度数をたすと ${cum.map((x, i) => `${histLo(d, i + 1)}${c.unit}未満までで${x}人`).join('、')}。${target}は小さいほうから${rankText}なので、「${label(ci)}」の階級に入ります。`;
        return {
          params, o: {
            mode: 'choice', choices, correctKeys: ['c' + ci], notes, answerText: label(ci), layout: 'classes',
            promptParts: P(`下のヒストグラムは、${c.who}${N}人の${c.what}をまとめたものです。${bounded(c, w, s0)}<br><b>${target}</b>が入る階級を、下のボタンから1つ選びなさい。`),
            model: histModel(c, s0, w, freqs, { kind, ranks, answerClass: ci }), figure: { kind: 'hist', hist: histFig(c, s0, w, freqs) },
            hints: [h1, h2], hl: [[], ['bar:0'], ['bar:' + ci]], forbidden: [label(ci)],
            solution: sol, point: '中央値などが入る階級は、小さいほうから数えた順番を、左の柱から度数をたして探す。', constraints: ['20≤N≤40', '中央値の2つの値は同じ階級']
          }
        };
      }
      return null;
    }
  };

  /* ===== Q4 生データの四分位数・四分位範囲 ===== */
  const Q4_N = { 0: [12, 12, 16], 1: [9, 13], 2: [10, 14], 3: [11, 15] };
  const T_QUART = {
    id: 'quartile-raw', tag: 'dist.quartiles', diff: 2,
    gen(r, variant) {
      const mod = [0, 1, 2, 3].includes(variant) ? variant : 0;
      for (let t = 0; t < 400; t++) {
        const n = pick(r, Q4_N[mod]), c = n === 12 && r() < 0.5 ? RAW_CTX12 : pick(r, RAW_CTX);
        const disp = Array.from({ length: n }, () => int(r, c.lo, c.hi));
        const s = asc(disp), f = fiveOf(disp);
        if (canonical(disp) === canonical(s)) continue;
        if (!(f.q1 < f.med && f.med < f.q3)) continue;
        const ask = pick(r, ['q1', 'q3', 'iqr']), val = statOfFive(f, ask), ans = fmt(val);
        const h = Math.floor(n / 2), lower = s.slice(0, h), upper = s.slice(n - h), odd = n % 2 === 1;
        // よくある誤り
        const unsortedQ = (() => { const lo = disp.slice(0, h), hi = disp.slice(n - h); const q1 = medianSorted(lo), q3 = medianSorted(hi); return ask === 'q1' ? q1 : ask === 'q3' ? q3 : q3 - q1; })();
        const incl = odd ? (() => { const lo = s.slice(0, (n + 1) / 2), hi = s.slice((n - 1) / 2); const q1 = medianSorted(lo), q3 = medianSorted(hi); return ask === 'q1' ? q1 : ask === 'q3' ? q3 : q3 - q1; })() : null;
        if (odd && incl === val) continue;
        const ms = [matcher('DIST-ORDER', fmt(unsortedQ), 'まず小さい順に並べてから、前半・後半に分けよう。')];
        if (odd) ms.push(matcher('DIST-QUARTILE', fmt(incl), `データが${n}個（奇数）なので、中央値はどちらの半分にも入れないよ。`));
        if (ask === 'iqr') ms.push(matcher('DIST-IQR', fmt(f.max - f.min), '範囲（最大値−最小値）ではなく、四分位範囲（第3四分位数−第1四分位数）だよ。'));
        if (ask === 'q1') ms.push(matcher('DIST-QUARTILE', fmt(f.q3), '第1四分位数は前半（小さいほうの半分）の中央値だよ。'));
        if (ask === 'q3') ms.push(matcher('DIST-QUARTILE', fmt(f.q1), '第3四分位数は後半（大きいほうの半分）の中央値だよ。'));
        const askName = STAT_NAME[ask];
        const h1 = `まず小さい順に並べます。データは${n}個（${odd ? '奇数' : '偶数'}）です。中央値で前半と後半に分け${odd ? '（奇数個なので、中央値はどちらにも入れない）' : ''}、前半の中央値が第1四分位数、後半の中央値が第3四分位数です。${ask === 'iqr' ? '四分位範囲＝第3四分位数−第1四分位数。' : ''}`;
        const h2text = `小さい順に並べ、前半${h}個と後半${h}個に分けると、次のようになります。`;
        const h2 = `${h2text}<br>前半：${lower.join('、')}${odd ? `<br>（中央値：${s[h]}）` : ''}<br>後半：${upper.join('、')}`;
        const params = { ctx: c.subj, n, values: disp, ask, variant: mod };
        const solSteps = `小さい順：${s.join('、')}。前半（${lower.join('、')}）の中央値が第1四分位数で ${fmt(f.q1)}、後半（${upper.join('、')}）の中央値が第3四分位数で ${fmt(f.q3)}。`;
        const sol = solSteps + (ask === 'iqr' ? `四分位範囲は ${fmt(f.q3)}−${fmt(f.q1)}＝${ans}。` : '') + `答えは ${ans}${c.unit} です。`;
        return {
          params, o: {
            mode: 'number', answerLatex: ans, unit: c.unit, difficulty: 2,
            promptParts: P(`下のデータは、${c.cap(n)}です。<br>このデータの<b>${askName}</b>を求めなさい。`),
            model: { type: 'raw', values: disp, sorted: s, five: f, n },
            figure: { kind: 'raw', raw: { values: disp, unit: c.unit, caption: c.cap(n) } },
            hints: [h1, h2], leak: [h1, h2text], forbidden: [ans],
            solution: sol, matchers: cleanMatchers(ms, ans), point: '四分位数は、小さい順に並べ、中央値で前半・後半に分けて、それぞれの中央値を求める（奇数個のときは中央値を入れない）。',
            constraints: ['9≤n≤16', 'n を4でわった余りは回ごとに交代', '四分位数は整数か .5']
          }
        };
      }
      return null;
    }
  };

  /* ===== Q5 箱ひげ図の読み取り ===== */
  function genBoxAxis(r, c) {
    const a0 = pick(r, c.a0s), span = pick(r, c.spans), step = span <= 30 ? 1 : 2, major = step === 1 ? 5 : 10;
    return { a0, a1: a0 + span, step, major };
  }
  const T_BOXREAD = {
    id: 'box-read', tag: 'dist.box_read', diff: 1,
    gen(r) {
      for (let t = 0; t < 200; t++) {
        const c = pick(r, BOX_CTX), n = pick(r, c.ns), axis = genBoxAxis(r, c);
        const five = gridFive(r, axis.a0, axis.a1, axis.step, 2, 4);
        if (!five) continue;
        const ask = pick(r, ['q3', 'q3', 'q1', 'med', 'range', 'iqr']), val = statOfFive(five, ask), ans = fmt(val);
        const ms = [];
        if (ask === 'range') ms.push(matcher('DIST-IQR', five.q3 - five.q1, '範囲は最大値−最小値（ひげの左はしから右はしまで）だよ。'), matcher('DIST-IQR', five.max, '範囲は、最大値から最小値をひいた値だよ。'));
        if (ask === 'iqr') ms.push(matcher('DIST-IQR', five.max - five.min, '四分位範囲は第3四分位数−第1四分位数（箱の長さ）だよ。'), matcher('DIST-IQR', five.q3, '四分位範囲は、第3四分位数から第1四分位数をひいた値だよ。'));
        if (ask === 'q3') ms.push(matcher('DIST-GRAPH', five.q1, '第3四分位数は箱の右はしだよ。'), matcher('DIST-GRAPH', five.max, 'ひげの右はしは最大値。第3四分位数は箱の右はしだよ。'), matcher('DIST-GRAPH', five.med, '箱の中の線は中央値。第3四分位数は箱の右はしだよ。'));
        if (ask === 'q1') ms.push(matcher('DIST-GRAPH', five.q3, '第1四分位数は箱の左はしだよ。'), matcher('DIST-GRAPH', five.min, 'ひげの左はしは最小値。第1四分位数は箱の左はしだよ。'));
        if (ask === 'med') ms.push(matcher('DIST-GRAPH', five.q1, '中央値は箱の中の線だよ。'), matcher('DIST-GRAPH', five.q3, '中央値は箱の中の線だよ。'));
        const parts = { q3: ['q3'], q1: ['q1'], med: ['med'], range: ['min', 'max'], iqr: ['q1', 'q3'] }[ask];
        const where = { q3: '箱の右はし', q1: '箱の左はし', med: '箱の中の線', range: 'ひげの左はし（最小値）と右はし（最大値）', iqr: '箱の左はし（第1四分位数）と右はし（第3四分位数）' }[ask];
        const h1 = `箱ひげ図では、ひげの左はし＝最小値、箱の左はし＝第1四分位数、箱の中の線＝中央値、箱の右はし＝第3四分位数、ひげの右はし＝最大値です。${ask === 'range' ? '範囲＝最大値−最小値。' : ask === 'iqr' ? '四分位範囲＝第3四分位数−第1四分位数（箱の長さ）。' : ''}`;
        const h2 = `${where}の位置を、目盛りで読もう（1目盛りは${axis.step}${c.unit}、数字は${axis.major}${c.unit}ごと）。強調した線を下の目盛りまでたどろう。`;
        const box = { plots: [{ name: '', five }], axis, unit: c.unit, axisLabel: c.axis };
        const read = parts.map(p => `${STAT_NAME[p]}は${five[p]}${c.unit}`).join('、');
        const sol = `${where}を目盛りで読むと、${read}。` + (ask === 'range' ? `範囲は ${five.max}−${five.min}＝${ans}。` : ask === 'iqr' ? `四分位範囲は ${five.q3}−${five.q1}＝${ans}。` : '') + `答えは ${ans}${c.unit} です。`;
        const name = c.names[0];
        return {
          params: { ctx: c.subj, n, axis, five, ask }, o: {
            mode: 'number', answerLatex: ans, unit: c.unit, difficulty: ask === 'range' || ask === 'iqr' ? 2 : 1,
            promptParts: P(`下の箱ひげ図は、${c.intro(name, n)}表したものです。<br>このデータの<b>${STAT_NAME[ask]}</b>を求めなさい。`),
            model: { type: 'boxplot', n, five, axis, data: boxFill({ n, five }, 'rand', r) },
            figure: { kind: 'box', box }, hints: [h1, h2], hl: [[], parts.map(p => `val:0:${p}`), parts.map(p => `val:0:${p}`)], forbidden: [ans],
            solution: sol, matchers: cleanMatchers(ms, ans), point: '箱ひげ図の5つの位置（ひげの両はし・箱の両はし・箱の中の線）と、範囲・四分位範囲の求め方を確かめよう。',
            constraints: ['5つの値はすべて目盛り線の上', 'データの個数は4m+3']
          }
        };
      }
      return null;
    }
  };

  /* ===== Q6 同じデータの別の図を選ぶ（3つの向きを回ごとに交代） ===== */
  function fiveDiffers(a, b) { return FIVE.filter(k => a[k] !== b[k]); }
  function validFive(f) { return f.min < f.q1 && f.q1 < f.med && f.med < f.q3 && f.q3 < f.max; }
  function histConsistentWithBox(hd, five) {
    // hd: {start,width,freqs,N}。five の各値がヒストグラムのとりうる範囲に入るか。入らない統計量の一覧を返す
    const d = { kind: 'hist', start: hd.start, width: hd.width, freqs: hd.freqs, N: sum(hd.freqs) };
    return FIVE.filter(s => { const iv = ivOf(d, s); return !(five[s] >= iv.L && five[s] < iv.H); });
  }
  // ヒストグラムで統計量 st が入る「あらい範囲」と、その説明（中学生が判断できる形）
  //   1つの値（最小値・最大値、2つの順位が同じ階級の中央値・四分位数）… その値が入る階級
  //   2つの値の平均で階級がまたがる … 下の階級の下端以上、上の階級の上端未満
  function coarseOf(hd, st, u) {
    const d = { start: hd.start, width: hd.width }, ranks = statRanks(sum(hd.freqs), st), cs = ranks.map(k => classOfRank(hd.freqs, k));
    const L = histLo(d, cs[0]), H = histLo(d, cs[cs.length - 1] + 1), name = STAT_NAME[st];
    let text;
    if (st === 'min' || st === 'max') text = `${name}は、柱がある階級のうちいちばん${st === 'min' ? '左' : '右'}の、${clsText(d, cs[0], u)}の階級に入る`;
    else if (ranks.length === 1) text = `${name}は小さいほうから${ranks[0]}番目の値で、${clsText(d, cs[0], u)}の階級に入る`;
    else if (cs[0] === cs[1]) text = `${name}は${ranks[0]}番目と${ranks[1]}番目の値の平均で、どちらも${clsText(d, cs[0], u)}の階級に入るので、${name}もこの階級に入る`;
    else text = `${name}は${ranks[0]}番目と${ranks[1]}番目の値の平均。${ranks[0]}番目は${clsText(d, cs[0], u)}、${ranks[1]}番目は${clsText(d, cs[1], u)}の階級なので、${name}は${L}${u}以上${H}${u}未満`;
    return { L, H, text, single: cs[0] === cs[cs.length - 1] };
  }
  // 箱ひげ図の目盛り線の上の値か（.5 や、目盛りのあいだの値は矛盾の根拠に使わない）
  const onGrid = (v, axis) => Number.isInteger(v) && v >= axis.a0 && v <= axis.a1 && (v - axis.a0) % axis.step === 0;
  // あらい範囲の外か（境目ちょうどは紛らわしいので使わない）
  const outsideCoarse = (v, cr) => v < cr.L || v > cr.H;
  const T_TRANS = {
    id: 'transform', tag: 'dist.transform', diff: 3,
    gen(r, variant) {
      const dir = ['raw-box', 'hist-box', 'box-hist'].includes(variant) ? variant : 'raw-box';
      for (let t = 0; t < 400; t++) {
        const order = shuffle(r, [0, 1, 2, 3]), correctPos = order.indexOf(0); // 0 番が正解の図
        if (dir === 'raw-box') {
          const n = pick(r, [9, 10, 11, 12, 12, 12, 13, 14, 15, 16]), c = n === 12 && r() < 0.5 ? RAW_CTX12 : pick(r, RAW_CTX);
          const disp = Array.from({ length: n }, () => int(r, c.lo, c.hi)), s = asc(disp), five = fiveOf(disp);
          if (!validFive(five) || five.max - five.min < 10) continue;
          const axis = boxAxis(five.min, five.max);
          const stats = shuffle(r, FIVE).slice(0, 3), wrong = [];
          for (const st of stats) {
            let got = null;
            for (const d of shuffle(r, [2, -2, 3, -3, 4, -4])) {
              const f2 = Object.assign({}, five); f2[st] = five[st] + d;
              if (validFive(f2) && f2[st] >= axis.a0 && f2[st] <= axis.a1 && !wrong.some(w => canonical(w.five) === canonical(f2))) { got = { five: f2, stat: st }; break; }
            }
            if (!got) break;
            wrong.push(got);
          }
          if (wrong.length < 3) continue;
          const figs = [{ five, stat: null }].concat(wrong);
          const choices = order.map((idx, i) => ({ key: KEYS[i], text: `${KEYS[i]}の箱ひげ図`, figure: { kind: 'box', box: { plots: [{ name: '', five: figs[idx].five }], axis, unit: c.unit, axisLabel: c.subj } } }));
          const notes = order.map((idx, i) => idx === 0
            ? { key: KEYS[i], verdict: 'T', line: `${KEYS[i]}：正しい。5つの値（${FIVE.map(k => fmt(five[k])).join('、')}）がすべて合う。` }
            : { key: KEYS[i], verdict: 'F', code: 'DIST-TRANSFORM', line: `${KEYS[i]}：誤り。${STAT_NAME[figs[idx].stat]}が ${fmt(figs[idx].five[figs[idx].stat])} になっている（データでは ${fmt(five[figs[idx].stat])}）。`, diag: `${STAT_NAME[figs[idx].stat]}を、データから求め直して比べよう。` });
          const h = Math.floor(n / 2);
          const h1 = 'データから5つの値（最小値・第1四分位数・中央値・第3四分位数・最大値）を求めて、ア〜エの箱ひげ図と1つずつ比べよう。1つでも合わない値があれば、その図ではない。';
          const h2 = `小さい順に並べると：${s.join('、')}。${n}個なので、前半${h}個・後半${h}個に分けて${n % 2 ? '（中央値はどちらにも入れない）' : ''}四分位数を求めよう。`;
          const sol = `小さい順：${s.join('、')}。最小値 ${fmt(five.min)}、第1四分位数 ${fmt(five.q1)}、中央値 ${fmt(five.med)}、第3四分位数 ${fmt(five.q3)}、最大値 ${fmt(five.max)}。これがすべて合うのは ${KEYS[correctPos]} です。<br>${notes.map(x => x.line).join('<br>')}`;
          return {
            params: { variant: dir, ctx: c.subj, n, values: disp, wrong: wrong.map(w => w.five), order }, o: {
              mode: 'choice', choices, correctKeys: [KEYS[correctPos]], notes, answerText: KEYS[correctPos], layout: 'figures',
              promptParts: P(`下のデータは、${c.cap(n)}です。<br>このデータを表した箱ひげ図を、ア〜エから1つ選びなさい。`),
              model: { type: 'raw-to-box', values: disp, sorted: s, five, n, options: figs.map(f => f.five), order },
              figure: { kind: 'raw', raw: { values: disp, unit: c.unit, caption: c.cap(n) } },
              hints: [h1, h2], leak: [h1, h2], forbidden: ['正解'], solution: sol, point: '同じデータの図かどうかは、5つの値を1つずつ比べて確かめる。', constraints: ['はずれの図は5つの値のうち1つがデータと2以上ちがう']
            }
          };
        }
        // ヒストグラムのデータ
        const c = pick(r, HIST_CTX), N = int(r, 20, 40), k = int(r, 5, 7), w = pick(r, c.widths), s0 = pick(r, c.starts);
        if (s0 + k * w > c.maxEnd) continue;
        const freqs = bellFreqs(r, N, k, { minEach: 0, maxF: 12 });
        if (!freqs || !freqs[0] && !freqs[k - 1]) continue;
        const data = histValues(r, s0, w, freqs), five = fiveOf(data);
        if (!validFive(five)) continue;
        const hd = { start: s0, width: w, freqs, N };
        if (histConsistentWithBox(hd, five).length) continue; // 念のため
        const axis = { a0: s0, a1: s0 + k * w, step: k * w <= 30 ? 1 : 2, major: w === 10 || k * w > 30 ? 10 : 5 };
        const hf = (fr, name) => histFig(c, s0, w, fr, name);
        if (dir === 'hist-box') {
          const stats = shuffle(r, FIVE), wrong = [];
          for (const st of stats) {
            if (wrong.length === 3) break;
            // はずれの値は、目盛り線の上で、あらい範囲の外（もとの値から2階級分以内）
            const cr = coarseOf(hd, st, c.unit), cand = [];
            for (let v = axis.a0; v <= axis.a1; v += axis.step) {
              const f2 = Object.assign({}, five); f2[st] = v;
              if (onGrid(v, axis) && outsideCoarse(v, cr) && Math.abs(v - five[st]) <= 2 * w && validFive(f2)) cand.push(f2);
            }
            if (cand.length) wrong.push({ five: pick(r, cand), stat: st });
          }
          if (wrong.length < 3) continue;
          const figs = [{ five, stat: null }].concat(wrong);
          const choices = order.map((idx, i) => ({ key: KEYS[i], text: `${KEYS[i]}の箱ひげ図`, figure: { kind: 'box', box: { plots: [{ name: '', five: figs[idx].five }], axis, unit: c.unit, axisLabel: c.axis } } }));
          const crOf = st => coarseOf(hd, st, c.unit);
          const notes = order.map((idx, i) => idx === 0
            ? { key: KEYS[i], verdict: 'T', line: `${KEYS[i]}：正しい。5つの値がどれもヒストグラムと矛盾しない。` }
            : { key: KEYS[i], verdict: 'F', code: 'DIST-TRANSFORM', line: `${KEYS[i]}：誤り。${STAT_NAME[figs[idx].stat]}が ${fmt(figs[idx].five[figs[idx].stat])}${c.unit} になっているが、ヒストグラムでは、${crOf(figs[idx].stat).text}。${fmt(figs[idx].five[figs[idx].stat])}${c.unit}はこれに合わない。`, diag: `${STAT_NAME[figs[idx].stat]}が、ヒストグラムのどの階級に入るかを確かめよう。` });
          const mr = statRanks(N, 'med'), q1r = statRanks(N, 'q1');
          const h1 = 'ヒストグラムからは、最小値・第1四分位数・中央値・第3四分位数・最大値が「どの階級に入るか」がわかります。ア〜エの5つの値が、その階級に入っているかを確かめよう。';
          const h2 = `${N}人なので、中央値は小さいほうから${mr.join('番目と')}番目${mr.length > 1 ? 'の平均' : 'の値'}、第1四分位数は${q1r.join('番目と')}番目${q1r.length > 1 ? 'の平均' : 'の値'}です。左の柱から度数をたして、それぞれの階級を調べよう。最小値は柱がある階級のうちいちばん左、最大値はいちばん右の階級に入ります。`;
          const sol = `左の柱から度数をたすと ${cumulative(freqs).join('、')}（人）。${FIVE.map(st => crOf(st).text).join('。')}。すべて合うのは ${KEYS[correctPos]} です。<br>${notes.map(x => x.line).join('<br>')}`;
          return {
            params: { variant: dir, ctx: HIST_CTX.indexOf(c), N, start: s0, width: w, freqs, data, wrong: wrong.map(x => x.five), order }, o: {
              mode: 'choice', choices, correctKeys: [KEYS[correctPos]], notes, answerText: KEYS[correctPos], layout: 'figures',
              promptParts: P(`下のヒストグラムは、${c.who}${N}人の${c.what}をまとめたものです。${bounded(c, w, s0)}<br>同じデータを表した箱ひげ図として正しいものを、ア〜エから1つ選びなさい。`),
              model: { type: 'hist-to-box', start: s0, width: w, freqs, data, five, options: figs.map(f => f.five), order },
              figure: { kind: 'hist', hist: hf(freqs) }, hints: [h1, h2], forbidden: ['正解'], solution: sol,
              point: 'ヒストグラムから5つの値が入る階級を調べ、合わない値がある箱ひげ図を外す。', constraints: ['はずれの箱ひげ図は、目盛り線の上の値が、ヒストグラムのあらい範囲（入る階級、またがるときは下の階級の下端以上・上の階級の上端未満）の外']
            }
          };
        }
        // box-hist：箱ひげ図 → ヒストグラム
        const wrong = [], used = new Set([canonical(freqs)]);
        for (let tt = 0; tt < 300 && wrong.length < 3; tt++) {
          const f2 = freqs.slice(), moves = int(r, 1, 3);
          for (let mv = 0; mv < moves; mv++) { const i = int(r, 0, k - 1), j = int(r, 0, k - 1); if (i !== j && f2[i] > 0) { f2[i]--; f2[j]++; } }
          if (used.has(canonical(f2))) continue;
          const hd2 = { start: s0, width: w, freqs: f2, N };
          // 矛盾の根拠は、箱ひげ図の目盛り線の上にある値が、このヒストグラムのあらい範囲の外にあること
          const bad = FIVE.filter(st => onGrid(five[st], axis) && outsideCoarse(five[st], coarseOf(hd2, st, c.unit)));
          if (!bad.length) continue;
          if (wrong.some(x => x.stat === bad[0]) && tt < 200) continue; // できるだけ別の値で矛盾させる
          used.add(canonical(f2)); wrong.push({ freqs: f2, stat: bad[0] });
        }
        if (wrong.length < 3) continue;
        const figs = [{ freqs, stat: null }].concat(wrong), yMax = Math.max(...figs.map(f => Math.max(...f.freqs))) + 1;
        const choices = order.map((idx, i) => ({ key: KEYS[i], text: `${KEYS[i]}のヒストグラム`, figure: { kind: 'hist', hist: hf(figs[idx].freqs), yMax } }));
        const notes = order.map((idx, i) => idx === 0
          ? { key: KEYS[i], verdict: 'T', line: `${KEYS[i]}：正しい。箱ひげ図の5つの値が、どれもこのヒストグラムと矛盾しない。` }
          : { key: KEYS[i], verdict: 'F', code: 'DIST-TRANSFORM', line: `${KEYS[i]}：誤り。このヒストグラムでは、${coarseOf({ start: s0, width: w, freqs: figs[idx].freqs }, figs[idx].stat, c.unit).text}。箱ひげ図の${STAT_NAME[figs[idx].stat]}は ${fmt(five[figs[idx].stat])}${c.unit} なので合わない。`, diag: `箱ひげ図の${STAT_NAME[figs[idx].stat]}が、そのヒストグラムのどの階級に入るはずかを確かめよう。` });
        const mr = statRanks(N, 'med');
        const h1 = '箱ひげ図の5つの値を読み取り、それぞれがヒストグラムのどの階級に入るはずかを考えよう。最小値は柱がある階級のうちいちばん左、最大値はいちばん右の階級、中央値・四分位数は小さいほうから数えた順番の値が入る階級です。';
        const h2 = `箱ひげ図の5つの値は、最小値 ${fmt(five.min)}、第1四分位数 ${fmt(five.q1)}、中央値 ${fmt(five.med)}、第3四分位数 ${fmt(five.q3)}、最大値 ${fmt(five.max)}（${c.unit}）。${N}人なので、中央値は小さいほうから${mr.join('番目と')}番目${mr.length > 1 ? 'の平均' : 'の値'}です。`;
        const sol = `箱ひげ図の5つの値：${FIVE.map(st => `${STAT_NAME[st]} ${fmt(five[st])}`).join('、')}（${c.unit}）。これらが入る階級が、ヒストグラムから読める階級とすべて合うのは ${KEYS[correctPos]} です。<br>${notes.map(x => x.line).join('<br>')}`;
        const box = { plots: [{ name: '', five }], axis, unit: c.unit, axisLabel: c.axis };
        return {
          params: { variant: dir, ctx: HIST_CTX.indexOf(c), N, start: s0, width: w, freqs, data, wrong: wrong.map(x => x.freqs), order }, o: {
            mode: 'choice', choices, correctKeys: [KEYS[correctPos]], notes, answerText: KEYS[correctPos], layout: 'figures',
            promptParts: P(`下の箱ひげ図は、${c.who}${N}人の${c.what}を表したものです。<br>同じデータを表したヒストグラムとして正しいものを、ア〜エから1つ選びなさい。ヒストグラムの${bounded(c, w, s0)}`),
            model: { type: 'box-to-hist', start: s0, width: w, freqs, data, five, options: figs.map(f => f.freqs), order },
            figure: { kind: 'box', box }, hints: [h1, h2], forbidden: ['正解'], solution: sol,
            point: '箱ひげ図の5つの値が入る階級と、ヒストグラムの柱を1つずつ比べる。', constraints: ['はずれのヒストグラムは、箱ひげ図の目盛り線の上の値が、そのヒストグラムのあらい範囲の外', '総度数はどれも同じ']
          }
        };
      }
      return null;
    }
  };

  /* ===== Q7 複数の箱ひげ図：四分位範囲・範囲が最大・最小 ===== */
  const T_BOXCMP = {
    id: 'box-compare', tag: 'dist.compare', diff: 2,
    gen(r) {
      for (let t = 0; t < 400; t++) {
        const c = pick(r, BOX_CTX), n = pick(r, c.ns), axis = genBoxAxis(r, c), names = c.names;
        const fives = names.map(() => gridFive(r, axis.a0, axis.a1, axis.step, 1, 3));
        if (fives.some(f => !f)) continue;
        const stat = pick(r, ['iqr', 'range']), other = stat === 'iqr' ? 'range' : 'iqr', ext = pick(r, ['max', 'min']);
        const vals = fives.map(f => statOfFive(f, stat)), ov = fives.map(f => statOfFive(f, other));
        const sorted = asc(vals), best = ext === 'max' ? sorted[3] : sorted[0], second = ext === 'max' ? sorted[2] : sorted[1];
        if (Math.abs(best - second) < 2 * axis.step) continue;
        const ai = vals.indexOf(best);
        const oBest = ext === 'max' ? Math.max(...ov) : Math.min(...ov);
        const oi = ov.indexOf(oBest);
        if (oi === ai || ov.filter(v => v === oBest).length > 1) continue; // 範囲と四分位範囲を取り違えると、別の答えになる
        const choices = names.map(nm => ({ key: nm, text: nm }));
        const calc = (i, st) => st === 'iqr' ? `${fives[i].q3}−${fives[i].q1}＝${vals[i]}` : `${fives[i].max}−${fives[i].min}＝${vals[i]}`;
        const notes = names.map((nm, i) => ({ key: nm, verdict: i === ai ? 'T' : 'F', code: i === oi ? 'DIST-IQR' : 'DIST-GRAPH', line: `${nm}：${i === ai ? '正しい' : '誤り'}。${STAT_NAME[stat]}は ${calc(i, stat)}（${c.unit}）。`, diag: i === oi ? `${nm}は${STAT_NAME[other]}が${ext === 'max' ? '最も大きい' : '最も小さい'}ものだよ。${stat === 'iqr' ? '四分位範囲は箱の長さ' : '範囲はひげの左はしから右はしまで'}で比べよう。` : `${STAT_NAME[stat]}を、目盛りで読んで計算し直そう。` }));
        const ex = [0, 1, 2, 3].find(i => i !== ai && i !== oi);
        const h1 = stat === 'iqr' ? '四分位範囲＝第3四分位数−第1四分位数で、箱の長さにあたります（ひげは入れない）。' : '範囲＝最大値−最小値で、ひげの左はしから右はしまでの長さにあたります。';
        const h2 = `たとえば${names[ex]}は、${stat === 'iqr' ? `箱の左はしが${fives[ex].q1}${c.unit}、右はしが${fives[ex].q3}${c.unit}` : `ひげの左はしが${fives[ex].min}${c.unit}、右はしが${fives[ex].max}${c.unit}`}なので、${STAT_NAME[stat]}は ${vals[ex]}${c.unit}。ほかも同じように求めて比べよう。`;
        const sol = `${names.map((nm, i) => `${nm}：${calc(i, stat)}`).join('、')}（${c.unit}）。${STAT_NAME[stat]}が${ext === 'max' ? '最も大きい' : '最も小さい'}のは ${names[ai]} です。<br>${notes.map(x => x.line).join('<br>')}`;
        const box = { plots: names.map((nm, i) => ({ name: nm, five: fives[i] })), axis, unit: c.unit, axisLabel: c.axis };
        return {
          params: { ctx: c.subj, n, axis, fives, stat, ext }, o: {
            mode: 'choice', choices, correctKeys: [names[ai]], notes, answerText: names[ai], layout: 'names',
            promptParts: P(`下の図は、${c.intro(names.join('・'), n, true)}箱ひげ図に表したものです。<br><b>${STAT_NAME[stat]}が${ext === 'max' ? '最も大きい' : '最も小さい'}</b>ものを、${names.join('・')}から1つ選びなさい。`),
            model: { type: 'boxplots', n, axis, fives, data: fives.map(f => boxFill({ n, five: f }, 'rand', r)) },
            figure: { kind: 'box', box }, hints: [h1, h2], hl: [[], [`box:${ex}`], [`box:${ai}`]], forbidden: [`${names[ai]}は`, `${names[ai]}の`],
            solution: sol, point: '四分位範囲は箱の長さ、範囲はひげをふくめた全体の長さ。',
            constraints: ['最大・最小は1つに決まり、次との差は2目盛り以上', '範囲と四分位範囲で答えが変わる']
          }
        };
      }
      return null;
    }
  };

  /* ===== Q8〜Q10 の文の選択肢の組み立て ===== */
  function boxDists(r, c, count) {
    const n = pick(r, c.ns), axis = genBoxAxis(r, c), D = [];
    for (let i = 0; i < count; i++) {
      const five = gridFive(r, axis.a0, axis.a1, axis.step, 2, 4);
      if (!five) return null;
      D.push({ kind: 'box', name: c.names[i], n, five });
    }
    return { n, axis, D };
  }
  // 候補の文から、判定（T/F/U）をつけて重複なく集める
  function collect(r, D, c, cands) {
    const out = [], seen = new Set();
    for (const s of cands) {
      const text = stmtText(s, D, c);
      if (seen.has(text)) continue;
      const v = checkedVerdict(s, D, r);
      if (!v) continue;
      // 平均値・合計は「わからない」のときだけ使う（図から決まる場合でも、中学生には判断させない）
      if (((s.t === 'cmp' && s.stat === 'mean') || s.t === 'sum') && v !== 'U') continue;
      // ヒストグラムで2つの階級にまたがる中央値などは、平均の範囲を使わないと決まらないので「わからない」のときだけ使う
      if (s.t === 'cmp' && FIVE.includes(s.stat) && v !== 'U' && [s.a, s.b].some(i => D[i].kind === 'hist' && medClassOf(D[i], s.stat) < 0)) continue;
      // 割合の比較で「必ず言える／誤り」にするのは、差が 0.05 以上あるときだけ
      if (s.t === 'ratio' && v !== 'U') {
        const ga = cntBounds(D[s.a], 'ge', s.X), gb = cntBounds(D[s.b], 'ge', s.X), na = nOf(D[s.a]), nb = nOf(D[s.b]);
        const gap = v === 'T' ? ga[0] / na - gb[1] / nb : gb[0] / nb - ga[1] / na;
        if (gap < 0.05) continue;
      }
      seen.add(text); out.push({ s, v, text });
    }
    return out;
  }
  // nT 個の「必ず言える」と、残りの「誤り・わからない」を選ぶ。need: 残りに必ず入れたい種類（関数）
  function chooseStatements(r, pool, nT, opts) {
    opts = opts || {};
    const T = shuffle(r, pool.filter(p => p.v === 'T' && (!opts.tFilter || opts.tFilter(p))));
    const F = shuffle(r, pool.filter(p => p.v === 'F')), U = shuffle(r, pool.filter(p => p.v === 'U'));
    if (T.length < nT) return null;
    const chosen = T.slice(0, nT), rest = [];
    const take = (list, f) => { const i = list.findIndex(p => !chosen.includes(p) && !rest.includes(p) && (!f || f(p))); if (i >= 0) { rest.push(list[i]); return true; } return false; };
    if (opts.needU && !take(U, opts.needU)) return null;
    if (4 - nT - rest.length > 0 && F.length) take(F);
    if (4 - nT - rest.length > 0 && U.length) take(U);
    const others = shuffle(r, F.concat(U));
    while (4 - nT - rest.length > 0) { if (!take(others)) return null; }
    // 同じ種類・同じ組の文ばかりにならないように（同じ t は3つまで）。A と B を入れかえただけの文は並べない
    const all = chosen.concat(rest), byT = {}, pairs = new Set();
    for (const p of all) { if (p.s.b == null) continue; const k = [p.s.t, p.s.stat, p.s.X, Math.min(p.s.a, p.s.b), Math.max(p.s.a, p.s.b)].join('|'); if (pairs.has(k)) return null; pairs.add(k); }
    for (const p of all) { byT[p.s.t] = (byT[p.s.t] || 0) + 1; if (byT[p.s.t] > 3) return null; }
    // 1問の中で同じ X の文は1つまで（Q8・Q10）
    if (opts.uniqueX) { const xs = all.filter(p => p.s.X != null).map(p => p.s.X); if (new Set(xs).size !== xs.length) return null; }
    return shuffle(r, all);
  }
  function statementQuestion(list, D, c) {
    const choices = list.map((p, i) => ({ key: KEYS[i], text: p.text }));
    const correctKeys = list.map((p, i) => (p.v === 'T' ? KEYS[i] : null)).filter(Boolean);
    const notes = list.map((p, i) => {
      const over = (p.s.t === 'cmp' && p.s.stat === 'mean') || p.s.t === 'sum' || p.s.t === 'has';
      const code = over ? 'DIST-OVERCLAIM' : (p.s.t === 'cmp' && (p.s.stat === 'range' || p.s.stat === 'iqr')) ? 'DIST-IQR' : (p.s.t === 'cntcmp' || p.s.t === 'ratio') ? 'DIST-CUMULATIVE' : 'DIST-GRAPH';
      const diag = over ? '平均値・合計・1つ1つの値は、箱ひげ図やヒストグラムからは決まらないよ。' : p.v === 'U' ? 'その文は、データによって成り立つときと成り立たないときがあるよ。「必ず」言えるかを確かめよう。' : 'その文は図と合わないよ。5つの値や度数をもう一度読もう。';
      return { key: KEYS[i], verdict: p.v, code, diag, line: `${KEYS[i]}：${VERDICT_LABEL[p.v]}。${reasonText(p.s, p.v, D, c)}` };
    });
    return { choices, correctKeys, notes, statements: list.map(p => Object.assign({ verdict: p.v }, p.s)) };
  }
  // 箱ひげ図の文の候補
  function boxCandidates(r, D, axis, opts) {
    opts = opts || {};
    const cands = [], step = axis.step;
    D.forEach((d, a) => {
      const n = d.n, m = (n - 3) / 4, f = d.five;
      const xs = new Set();
      // X は最小値より大きく最大値より小さい目盛りだけ
      for (const k of FIVE) for (const dx of [-2, -1, 0, 1, 2]) { const x = f[k] + dx * step; if (x > f.min && x < f.max) xs.add(x); }
      const xl = shuffle(r, Array.from(xs)).slice(0, 8);
      // 人数 k：四分位数の順位のほか、順位と順位のあいだの値（「わからない」が出る）
      const ks = [m + 1, 2 * m + 2, 3 * m + 3].concat(opts.midK ? [Math.round((m + 1 + 2 * m + 2) / 2), Math.round((2 * m + 2 + 3 * m + 3) / 2)] : []);
      for (const X of xl) {
        if (X !== f.med) cands.push({ t: 'half', a, X });
        for (const k of ks) { cands.push({ t: 'le', a, X, k }); cands.push({ t: 'ge', a, X, k }); }
      }
      if (opts.overclaim) {
        const between = []; for (let x = f.q1 + 1; x < f.med; x++) if (x % step === 0 || step === 1) between.push(x);
        if (between.length) cands.push({ t: 'has', a, X: pick(r, between) });
      }
    });
    for (let a = 0; a < D.length; a++) for (let b = 0; b < D.length; b++) if (a !== b) {
      for (const stat of opts.cmpStats || ['med', 'range', 'iqr']) cands.push({ t: 'cmp', stat, a, b });
      if (opts.overclaim) { cands.push({ t: 'cmp', stat: 'mean', a, b }); cands.push({ t: 'sum', a, b }); }
    }
    return shuffle(r, cands);
  }

  /* ===== Q8 個数・順位の判断（2回に1回「すべて選ぶ」） ===== */
  const T_COUNT = {
    id: 'count-judge', tag: 'dist.compare', diff: 2,
    gen(r, variant) {
      const multi = variant === 'multi';
      for (let t = 0; t < 300; t++) {
        const c = pick(r, BOX_CTX), bd = boxDists(r, c, pick(r, [2, 2, 3]));
        if (!bd) continue;
        const { n, axis, D } = bd;
        const all = boxCandidates(r, D, axis, { cmpStats: ['med'], midK: true });
        const pool = collect(r, D, c, all.filter(s => s.t !== 'cmp' || r() < 0.3));
        const nT = multi ? pick(r, [2, 2, 3]) : 1;
        const list = chooseStatements(r, pool, nT, { tFilter: p => p.s.t !== 'cmp', needU: p => p.s.t !== 'cmp', uniqueX: true });
        if (!list || list.filter(p => p.s.t !== 'cmp').length < 3 || !list.some(p => p.v === 'U')) continue;
        const sq = statementQuestion(list, D, c), m = (n - 3) / 4;
        const names = D.map(d => d.name).join('と');
        const h1 = `データを小さい順に並べたとき、箱ひげ図の第1四分位数・中央値・第3四分位数は、データを4つに分ける位置の値です。${n}${c.counter}のデータで、それぞれが小さいほうから何番目の値かを考えよう。`;
        const h2 = `${n}個のデータなので（前半・後半はそれぞれ${(n - 1) / 2}個）、第1四分位数は小さいほうから${m + 1}番目、中央値は${2 * m + 2}番目、第3四分位数は${3 * m + 3}番目の値です。同じ値が重なる場合も考えて、「必ず」言えるかを確かめよう。人数が順位とぴったり合わないときは、図からは決まらないこともあります。`;
        const ansText = sq.correctKeys.join('、');
        const sol = `${D.map(d => `${d.name}：最小値${d.five.min}、第1四分位数${d.five.q1}、中央値${d.five.med}、第3四分位数${d.five.q3}、最大値${d.five.max}`).join('。')}（${c.unit}）。${n}個のデータでは、第1四分位数は${m + 1}番目、中央値は${2 * m + 2}番目、第3四分位数は${3 * m + 3}番目の値。<br>${sq.notes.map(x => x.line).join('<br>')}<br>答えは ${ansText} です。`;
        const box = { plots: D.map(d => ({ name: d.name, five: d.five })), axis, unit: c.unit, axisLabel: c.axis };
        return {
          params: { variant: multi ? 'multi' : 'single', ctx: c.subj, n, axis, fives: D.map(d => d.five), statements: sq.statements }, o: {
            mode: multi ? 'multi' : 'choice', choices: sq.choices, correctKeys: sq.correctKeys, notes: sq.notes, answerText: ansText, layout: 'statements', difficulty: multi ? 3 : 2,
            promptParts: P(`下の図は、${c.intro(names, n, true)}箱ひげ図に表したものです。<br>${multi ? '図から<b>必ず正しいといえるものを、ア〜エからすべて選びなさい。</b>' : '図から必ず正しいといえるものを、ア〜エから1つ選びなさい。'}`),
            model: { type: 'boxplots', n, axis, dists: D, data: D.map(d => boxFill(d, 'rand', r)) },
            figure: { kind: 'box', box }, hints: [h1, h2], forbidden: ['正解'], solution: sol,
            point: '四分位数が小さいほうから何番目の値かを考えると、「○以上が何個以上」が必ず言えるかがわかる。',
            constraints: ['データの個数は4m+3', '「必ず言える」は表示と矛盾しないデータで確かめる', multi ? '正解は2〜3個' : '正解は1つ']
          }
        };
      }
      return null;
    }
  };

  /* ===== Q9 2つの分布の比較（ヒストグラムどうし／箱ひげ図とヒストグラム） ===== */
  const T_TWO = {
    id: 'two-dist', tag: 'dist.compare', diff: 3,
    gen(r) {
      for (let t = 0; t < 400; t++) {
        const form = r() < 0.5 ? 'hist2' : 'boxhist';
        const c = pick(r, HIST2_CTX), k = int(r, 5, 6), w = pick(r, c.widths), s0 = pick(r, c.starts);
        if (s0 + k * w > c.maxEnd) continue;
        const cc = { unit: c.unit, subj: c.what, item: c.item, counter: c.counter };
        let D;
        if (form === 'hist2') {
          const NA = int(r, 25, 35), NB = r() < 0.5 ? NA : int(r, 25, 35);
          const fa = bellFreqs(r, NA, k, { minEach: 0, maxF: 12 }), fb = bellFreqs(r, NB, k, { minEach: 0, maxF: 12 });
          if (!fa || !fb) continue;
          D = [{ kind: 'hist', name: c.names[0], N: NA, start: s0, width: w, freqs: fa }, { kind: 'hist', name: c.names[1], N: NB, start: s0, width: w, freqs: fb }];
        } else {
          const n = pick(r, [31, 35]), NB = int(r, 25, 35), span = k * w, step = span <= 30 ? 1 : 2;
          const five = gridFive(r, s0, s0 + span, step, 2, 4), fb = bellFreqs(r, NB, k, { minEach: 0, maxF: 12 });
          if (!five || !fb) continue;
          D = [{ kind: 'box', name: c.names[0], n, five }, { kind: 'hist', name: c.names[1], N: NB, start: s0, width: w, freqs: fb }];
        }
        const cands = [];
        for (const [a, b] of [[0, 1], [1, 0]]) for (const stat of ['med', 'range', 'max', 'min', 'mean']) cands.push({ t: 'cmp', stat, a, b });
        for (let j = 1; j < k; j++) {
          const X = s0 + j * w;
          for (const [a, b] of [[0, 1], [1, 0]]) { cands.push({ t: 'cntcmp', a, b, X }); if (nOf(D[0]) !== nOf(D[1])) cands.push({ t: 'ratio', a, b, X }); }
          if (D[0].kind !== 'box' || (X >= D[0].five.min && X <= D[0].five.max)) cands.push({ t: 'half', a: 0, X });
          cands.push({ t: 'half', a: 1, X });
        }
        if (form === 'hist2') cands.push({ t: 'medclass', a: 0, b: 1 });
        const pool = collect(r, D, cc, shuffle(r, cands));
        const list = chooseStatements(r, pool, 1, { tFilter: p => !(p.s.t === 'cmp' && p.s.stat === 'mean') });
        if (!list || !list.some(p => p.v === 'U') || !list.some(p => p.v === 'F')) continue;
        const sq = statementQuestion(list, D, cc);
        const nameA = D[0].name, nameB = D[1].name;
        const figs = form === 'hist2'
          ? { kind: 'hist2', hists: D.map(d => histFig(c, s0, w, d.freqs, d.name)) }
          : { kind: 'boxhist', box: { plots: [{ name: nameA, five: D[0].five }], axis: { a0: s0, a1: s0 + k * w, step: k * w <= 30 ? 1 : 2, major: k * w <= 30 ? 5 : 10 }, unit: c.unit, axisLabel: c.axis }, hist: histFig(c, s0, w, D[1].freqs, nameB) };
        const intro = form === 'hist2'
          ? `下の2つのヒストグラムは、ある中学校の${nameA}（${D[0].N}人）と${nameB}（${D[1].N}人）の${c.what}をまとめたものです。${bounded(c, w, s0)}`
          : `下の図は、ある中学校の${nameA}（${D[0].n}人）の${c.what}を箱ひげ図に、${nameB}（${D[1].N}人）の${c.what}をヒストグラムに表したものです。ヒストグラムの${bounded(c, w, s0)}`;
        const medR = d => statRanks(nOf(d), 'med').join('番目と') + '番目';
        const h1 = (form === 'hist2' ? `${nameA}も${nameB}もヒストグラムなので、わかるのは各階級の度数です。` : `${nameA}は箱ひげ図、${nameB}はヒストグラムです。`) + 'ア〜エの文が、それぞれ何の値を比べているかを1つずつ確かめよう。';
        const h2 = '図から決まる値と、決まらない値に分けて考えよう。<br>・決まる値：箱ひげ図の5つの値（最小値・四分位数・中央値・最大値）、ヒストグラムの各階級の人数と（階級の境目での）○以上の人数、中央値などが入る階級<br>・決まらない値：平均値、合計、1つ1つの値（ヒストグラムの中央値・最大値などの、ちょうどの値も）<br>決まらない値を使う文は、「必ず正しい」とはいえません。';
        void medR;
        const ansText = sq.correctKeys.join('、');
        const sol = `${sq.notes.map(x => x.line).join('<br>')}<br>答えは ${ansText} です。`;
        return {
          params: { form, ctx: c.what, start: s0, width: w, dists: D, statements: sq.statements }, o: {
            mode: 'choice', choices: sq.choices, correctKeys: sq.correctKeys, notes: sq.notes, answerText: ansText, layout: 'statements',
            promptParts: P(`${intro}<br>図から必ず正しいといえるものを、ア〜エから1つ選びなさい。`),
            model: { type: form, dists: D }, figure: figs, hints: [h1, h2], forbidden: ['正解'], solution: sol,
            point: 'ヒストグラムからは階級までしかわからない。2つの分布をくらべるときは、決まる値と決まらない値を分けて考える。',
            constraints: ['正解は1つ', '誤りと「わからない」をそれぞれ1つ以上ふくむ']
          }
        };
      }
      return null;
    }
  };

  /* ===== Q10 必ず正しいといえるもの（平均値・合計・個々の値を必ず混ぜる） ===== */
  const T_CLAIM = {
    id: 'claim-judge', tag: 'dist.transfer', diff: 3,
    gen(r, variant, opts) {
      const avoid = (opts && opts.avoidCtx) || new Set(), ctxs = BOX_CTX.filter(x => !avoid.has(x.subj));
      for (let t = 0; t < 300; t++) {
        const c = pick(r, ctxs.length ? ctxs : BOX_CTX), bd = boxDists(r, c, 2);
        if (!bd) continue;
        const { n, axis, D } = bd;
        const pool = collect(r, D, c, boxCandidates(r, D, axis, { overclaim: true, cmpStats: ['med', 'range', 'iqr', 'max', 'min'] }));
        const isOver = p => (p.s.t === 'cmp' && p.s.stat === 'mean') || p.s.t === 'sum' || p.s.t === 'has';
        const list = chooseStatements(r, pool, 1, { tFilter: p => !isOver(p), needU: isOver, uniqueX: true });
        if (!list || list.filter(isOver).length < 1 || list.filter(isOver).some(p => p.v !== 'U')) continue;
        const sq = statementQuestion(list, D, c), m = (n - 3) / 4;
        const h1 = '箱ひげ図からわかるのは、5つの値（最小値・第1四分位数・中央値・第3四分位数・最大値）と、そこから求められる範囲・四分位範囲、それに「○番目の値」の情報だけです。平均値・合計・1つ1つの値はわかりません。';
        const h2 = `${D.map(d => `${d.name}の5つの値は、最小値${d.five.min}、第1四分位数${d.five.q1}、中央値${d.five.med}、第3四分位数${d.five.q3}、最大値${d.five.max}`).join('。')}（${c.unit}）。${n}個のデータなので、中央値は小さいほうから${2 * m + 2}番目の値です。`;
        const ansText = sq.correctKeys.join('、');
        const sol = `${sq.notes.map(x => x.line).join('<br>')}<br>答えは ${ansText} です。`;
        const box = { plots: D.map(d => ({ name: d.name, five: d.five })), axis, unit: c.unit, axisLabel: c.axis };
        return {
          params: { ctx: c.subj, n, axis, fives: D.map(d => d.five), statements: sq.statements }, o: {
            mode: 'choice', choices: sq.choices, correctKeys: sq.correctKeys, notes: sq.notes, answerText: ansText, layout: 'statements',
            promptParts: P(`下の図は、${c.intro(D.map(d => d.name).join('と'), n, true)}箱ひげ図に表したものです。<br>この図から<b>必ず正しいといえる</b>ものを、ア〜エから1つ選びなさい。`),
            model: { type: 'boxplots', n, axis, dists: D, data: D.map(d => boxFill(d, 'rand', r)) },
            figure: { kind: 'box', box }, hints: [h1, h2], forbidden: ['正解'], solution: sol,
            point: '図から言えないこと（平均値・合計・1つ1つの値）は断定しない。',
            constraints: ['平均値・合計・個々の値の文を1つ以上ふくむ（すべて「わからない」）', '正解は1つ']
          }
        };
      }
      return null;
    }
  };

  const TEMPLATES = [T_REL, T_CUM, T_HCLASS, T_QUART, T_BOXREAD, T_TRANS, T_BOXCMP, T_COUNT, T_TWO, T_CLAIM];
  const BY_ID = Object.fromEntries(TEMPLATES.map(t => [t.id, t]));
  const ORDER = TEMPLATES.map(t => t.id);
  const VARIANT_SLOT = { 'cumulative': 'q2', 'quartile-raw': 'q4', 'transform': 'q6', 'count-judge': 'q8' };

  /* ---------- 回ごとの交代 ---------- */
  function initialRot(seed) { seed >>>= 0; return { q2: seed % 3, q4: (seed >>> 3) % 4, q6: (seed >>> 5) % 3, q8: (seed >>> 7) % 2 }; }
  function nextRot(rot) { return { q2: (rot.q2 + 1) % 3, q4: (rot.q4 + 1) % 4, q6: (rot.q6 + 1) % 3, q8: (rot.q8 + 1) % 2 }; }
  function variantsFromRot(rot) {
    return { q2: rot.q2 === 0 ? 'rel' : 'count', q4: rot.q4, q6: ['raw-box', 'hist-box', 'box-hist'][rot.q6], q8: rot.q8 === 0 ? 'multi' : 'single' };
  }

  /* ---------- 生成 ---------- */
  function templateSeed(seed, mode, slot) { return fnvParts([seed >>> 0, mode, slot, COURSE_ID]); }
  function hintLeaks(q) {
    const plain = h => String(h).replace(/<[^>]+>/g, ' ');
    if (q.answerMode === 'number') {
      const re = new RegExp(`(?<![\\d.])${q.answerLatex.replace('.', '\\.')}(?![\\d.])`);
      return q.hintLeakText.some(h => re.test(plain(h)));
    }
    return q.hints.slice(0, 2).some(h => q.hintForbidden.some(f => plain(h).includes(f)));
  }
  function makeQuestion(templateId, tSeed, variant, excluded, opts) {
    const tpl = BY_ID[templateId];
    if (!tpl) throw new Error('知らないテンプレート: ' + templateId);
    for (let retry = 0; retry < MAX_RETRY; retry++) {
      const qSeed = fnvParts([tSeed >>> 0, templateId, retry]);
      const g = tpl.gen(mulberry32(qSeed), variant, opts);
      if (!g) continue;
      const q = makeQ(tpl, g.params, g.o, qSeed);
      if (excluded && excluded.has(q.contentKey)) continue;
      if (hintLeaks(q)) continue; // ヒント1・2の文に、たまたま正答と同じ数が出るときは作り直す
      q.retry = retry; q.seed = qSeed;
      return q;
    }
    throw new Error(`問題を作れませんでした: ${templateId} / ${tSeed}`);
  }
  // slots を省くと通常の10問（variants で交代の状態を渡す）。復習では [{templateId, variant}] と出題済みの contentKey を渡す
  function makeSession(seed, slots, excludedKeys, mode, variants) {
    const m = mode || (slots ? 'review' : 'normal');
    const v = variants || variantsFromRot(initialRot(seed));
    const plan = slots || ORDER.map(id => ({ templateId: id, variant: VARIANT_SLOT[id] ? v[VARIANT_SLOT[id]] : null }));
    const excluded = new Set(excludedKeys || []), avoidCtx = new Set();
    return plan.map((p, i) => {
      const q = makeQuestion(p.templateId, templateSeed(seed, m, i), p.variant, excluded, { avoidCtx });
      excluded.add(q.contentKey);
      if (p.templateId === 'count-judge') avoidCtx.add(q.generatedParams.ctx); // Q10 は Q8 と別の場面にする
      q.slot = i; q.replayId = q.fingerprint;
      return q;
    });
  }

  window.DistQuestions = {
    COURSE_ID, RNG_VERSION, SCHEMA_VERSION, COVERAGE_REQUIRED_GROUPS, COVERAGE_GROUP_MAP, TEMPLATES, ORDER, KEYS,
    initialRot, nextRot, variantsFromRot, makeQuestion, makeSession, templateSeed, fnvParts, mulberry32,
    fiveOf, statRanks, verdictOf, checkedVerdict, evalOn, boxFill, histFill, ivOf, cntBounds
  };
})();

// ===== 採点（DOM に触らない。回帰テストからも呼ぶ） =====
// gradeAnswer(question, raws) → { status, kind, reason, message, studentLatex, code?, diagnosis? }
//   status: correct / notReduced / wrong / unreadable / empty（empty・unreadable は採点しない・消費しない）
//   数の問題は GraderCore.gradeNumber、選択の問題は記号の集合がぴったり同じかで採点する。
var DIST_MESSAGES = {
  empty: '答えを入力してから決定しよう。',
  choose: '答えを選んでから「決定」を押そう。',
  one: '1つだけ選ぼう。',
  percent: '％は付けずに、全体を1とした割合（小数）で答えよう。',
  range: '階級ではなく、1つの数で答えよう。',
  letters: '単位や文字は入れずに、数だけを入力しよう。',
  decimal: '小数で答えよう。',
  unfinishedDecimal: '計算を最後までして、小数で答えよう。',
  unfinished: '計算を最後までして、1つの数で答えよう。',
  unreduced: '約分しよう（整数になるときは整数で書こう）。',
  emptySlot: '分数の空いているところをうめよう。',
  mixed: '帯分数は使わず、仮分数や小数で書こう。',
  missing: '選び不足：必ず正しいといえるものが、ほかにもあるよ。',
  extra: '選びすぎ：必ず正しいとはいえないものが入っているよ。',
  both: '必ず正しいといえないものを選び、必ず正しいといえるものを選び落としているよ。'
};
var DIST_UNIT_WORDS = { '人': ['人'], '点': ['点'], '回': ['回'], '冊': ['冊'], '日': ['日'], '台': ['台'], '分': ['分'], 'm': ['m'], 'kg': ['kg'], 'cm': ['cm'] };
function distStripUnit(s, unit) {
  var t = String(s).replace(/\\[,;:! ]|~(?=\s*$)/g, ' ').replace(/\s+$/, '');
  var words = DIST_UNIT_WORDS[unit] || [];
  for (var i = 0; i < words.length; i++) {
    var u = words[i].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    var re = new RegExp('(?:\\\\(?:text|mathrm|textrm|operatorname|mathit)\\{\\s*' + u + '\\s*\\}|' + u + ')\\s*$');
    if (re.test(t)) return t.replace(re, '');
  }
  return t;
}
// 生徒の入力を、決まった形の数式だけで組み直す（帯分数 12\frac12、0.2\times1、29^{1}、6\div30 など）。
// 組み直せない入力は null（画面では生の LaTeX を見せず、読める文字に直して出す）
function distStudentLatex(raw) {
  var s = String(raw || '').normalize('NFKC').replace(/[−－ー]/g, '-').replace(/\\[,:;! ]|~/g, '').replace(/\s+/g, '')
    .replace(/\\[dt]frac/g, '\\frac').replace(/\\left|\\right/g, '').replace(/÷/g, '\\div').replace(/×|\*/g, '\\times');
  var NUM = '-?\\d*\\.?\\d+', out = '', i = 0, m;
  var fracRe = new RegExp('^\\\\frac(?:\\{(' + NUM + ')\\}|(\\d))(?:\\{(' + NUM + ')\\}|(\\d))');
  while (i < s.length) {
    var rest = s.slice(i);
    if ((m = rest.match(fracRe))) { out += '\\frac{' + (m[1] != null ? m[1] : m[2]) + '}{' + (m[3] != null ? m[3] : m[4]) + '}'; i += m[0].length; continue; }
    if ((m = rest.match(/^\d*\.?\d+/))) { out += m[0]; i += m[0].length; continue; }
    if ((m = rest.match(/^\^(?:\{(-?\d+)\}|(\d))/))) { out += '^{' + (m[1] != null ? m[1] : m[2]) + '}'; i += m[0].length; continue; }
    if ((m = rest.match(/^\\(times|div|cdot)(?![A-Za-z])/))) { out += '\\' + m[1] + ' '; i += m[0].length; continue; }
    if ((m = rest.match(/^\\?%/))) { out += '\\%'; i += m[0].length; continue; }
    if ('+-()'.indexOf(rest[0]) >= 0) { out += rest[0]; i += 1; continue; }
    return null;
  }
  return out ? out.replace(/\s+$/, '') : null;
}
function distGradeNumber(q, raw) {
  var out = function (o) { o.studentLatex = o.studentLatex || ''; o.code = o.code || ''; return o; };
  if (NyushiCore.isBlank(raw)) return out({ status: 'empty', kind: 'incomplete', reason: 'empty', message: DIST_MESSAGES.empty });
  var probe = String(raw).normalize('NFKC');
  if (/~|\\sim(?![A-Za-z])|〜/.test(probe)) return out({ status: 'unreadable', kind: 'incomplete', reason: 'RANGE', message: DIST_MESSAGES.range });
  if (q.decimalOnly && /%|％/.test(probe)) return out({ status: 'unreadable', kind: 'incomplete', reason: 'PERCENT', message: DIST_MESSAGES.percent });
  var body = distStripUnit(probe, q.unit);
  if (NyushiCore.isBlank(body)) return out({ status: 'empty', kind: 'incomplete', reason: 'unitOnly', message: DIST_MESSAGES.empty });
  var rest = body.replace(/\\(?:frac|dfrac|tfrac|placeholder|left|right|cdot|times|div)(?![A-Za-z])/g, '');
  if (/[A-Za-z]|=|[぀-ヿ㐀-鿿]/.test(rest)) return out({ status: 'unreadable', kind: 'incomplete', reason: 'LETTERS', message: DIST_MESSAGES.letters });
  var r = GraderCore.gradeNumber(body, q.answerLatex, q.decimalOnly ? { form: 'decimal' } : undefined);
  var o = { status: r.status, kind: r.status === 'correct' ? 'correct' : r.status === 'wrong' ? 'wrong' : r.status === 'notReduced' ? 'unfinished' : 'incomplete', reason: r.reason || '', message: GraderCore.message(r) || '' };
  var hasDiv = /\\div(?![A-Za-z])|÷/.test(body);
  if (o.status === 'unreadable' || o.status === 'empty') {
    if (o.reason === 'emptySlot' || o.reason === 'emptyGroup') o.message = DIST_MESSAGES.emptySlot;
    else if (/spaced/i.test(o.reason)) o.message = '数字と数字のあいだに空白が入っているよ。空白を消して書き直そう。';
    else if (!o.message || /式（数）/.test(o.message)) o.message = '答えを読み取れませんでした。数だけを入力しよう。';
    return out(o);
  }
  if ((o.status === 'correct' || o.status === 'notReduced') && hasDiv) { o.status = 'notReduced'; o.kind = 'unfinished'; o.message = DIST_MESSAGES.unfinished; }
  if (o.status === 'wrong' && o.reason === 'decimalOnly') {
    if (hasDiv) { o.status = 'notReduced'; o.kind = 'unfinished'; o.code = 'UNFINISHED'; o.message = DIST_MESSAGES.unfinishedDecimal; }
    else { o.status = 'notReduced'; o.kind = 'notation'; o.code = 'DECIMAL_ONLY'; o.message = DIST_MESSAGES.decimal; }
  } else if (o.status === 'notReduced') {
    o.code = o.code || 'NOT_REDUCED';
    if (!o.message && o.reason === 'unreduced') o.message = DIST_MESSAGES.unreduced;
  }
  else if (o.status === 'wrong' && o.reason === 'mixedNumber') {
    // 帯分数は書き方の誤り（全社の決まり）。値が合っていれば「×（書き方）」、値が違えば「×」
    var mm = body.replace(/\\[dt]frac/g, '\\frac').replace(/\s+/g, '').match(/^(\d+)\\frac\{?(\d+)\}?\{?(\d+)\}?$/);
    o.code = 'MIXED_NUMBER'; o.message = DIST_MESSAGES.mixed;
    if (mm) {
      var den = Number(mm[3]), num = Number(mm[1]) * den + Number(mm[2]);
      var same = false;
      try { var g2 = GraderCore.gradeNumber('\\frac{' + num + '}{' + den + '}', q.answerLatex); same = g2.status === 'correct' || g2.status === 'notReduced'; } catch (e) { same = false; }
      if (same) {
        var gcd = function (a, b) { return b ? gcd(b, a % b) : a; }, gg = gcd(num, den), rn = num / gg, rd = den / gg;
        var tmp = rd; while (tmp % 2 === 0) tmp /= 2; while (tmp % 5 === 0) tmp /= 5;
        var decimal = tmp === 1 ? String(+(rn / rd).toFixed(6)) : '';
        o.status = 'notReduced'; o.kind = 'notation';
        o.message = q.decimalOnly ? DIST_MESSAGES.decimal : '帯分数は使わず、' + (rd === 1 ? String(rn) : rn + '/' + rd) + (decimal && rd !== 1 ? ' や ' + decimal : '') + ' のように書こう。';
      }
    }
  }
  else if (o.status === 'wrong' && o.reason === 'expression') { o.status = 'notReduced'; o.kind = 'unfinished'; o.code = 'UNFINISHED'; o.message = DIST_MESSAGES.unfinished; }
  else if (o.status === 'wrong') {
    o.code = 'WRONG_VALUE';
    var ms = q.diagnosticMatchers || [];
    for (var i = 0; i < ms.length; i++) {
      var hit = false;
      try { hit = GraderCore.gradeNumber(body, ms[i].latex).status === 'correct'; } catch (e) { hit = false; }
      if (hit) { o.code = ms[i].code; o.diagnosis = ms[i].message; break; }
    }
  }
  o.studentLatex = distStudentLatex(body) || '';
  return out(o);
}
function distGradeChoice(q, raw) {
  var keys = String(raw || '').split(/[,、，\s]+/).filter(function (k) { return k; });
  var valid = (q.choices || []).map(function (c) { return c.key; });
  var base = { studentLatex: '', code: '', picked: keys };
  var res = function (o) { for (var k in base) if (!(k in o)) o[k] = base[k]; return o; };
  if (!keys.length) return res({ status: 'empty', kind: 'incomplete', reason: 'empty', message: DIST_MESSAGES.choose });
  var uniq = [];
  for (var i = 0; i < keys.length; i++) { if (valid.indexOf(keys[i]) < 0) return res({ status: 'unreadable', kind: 'incomplete', reason: 'unknownKey', message: DIST_MESSAGES.choose }); if (uniq.indexOf(keys[i]) < 0) uniq.push(keys[i]); }
  if (q.answerMode !== 'multi' && uniq.length > 1) return res({ status: 'unreadable', kind: 'incomplete', reason: 'tooMany', message: DIST_MESSAGES.one });
  var correct = q.correctKeys || [];
  var missing = correct.filter(function (k) { return uniq.indexOf(k) < 0; }), extra = uniq.filter(function (k) { return correct.indexOf(k) < 0; });
  base.picked = uniq;
  if (!missing.length && !extra.length) return res({ status: 'correct', kind: 'correct', reason: '', message: '' });
  if (q.answerMode === 'multi') {
    var reason = missing.length && extra.length ? 'both' : missing.length ? 'missing' : 'extra';
    return res({ status: 'wrong', kind: 'wrong', reason: reason, message: DIST_MESSAGES[reason], code: 'WRONG_SET' });
  }
  var note = (q.choiceNotes || []).filter(function (n) { return n.key === uniq[0]; })[0];
  return res({ status: 'wrong', kind: 'wrong', reason: 'value', message: '', code: note && note.code || 'WRONG_CHOICE', diagnosis: note && note.diag || '' });
}
function gradeAnswer(question, raws) {
  var raw = Array.isArray(raws) ? (raws[0] == null ? '' : String(raws[0])) : (raws == null ? '' : String(raws));
  if (!question) throw new Error('gradeAnswer: 問題がありません');
  if (question.answerMode === 'choice' || question.answerMode === 'multi') return distGradeChoice(question, raw);
  if (!question.answerLatex) throw new Error('gradeAnswer: 問題に answerLatex がありません');
  return distGradeNumber(question, raw);
}
