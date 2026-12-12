/* データの分布：図（ヒストグラム・箱ひげ図の SVG、度数分布表・生データの DOM）を、問題のデータ（figure）から文字列で作る。
 * 図は表示だけに使い、正答は questions.js のデータモデルから求める（ここの座標は採点に使わない）。
 * 色だけで区別しない：強調は太さ＋破線、選択肢は記号（ア〜エ）、箱ひげ図は名前（A・B…）で見分ける。 */
(function (root) {
  'use strict';
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fx = n => +(+n).toFixed(2);
  const fmt = v => (Number.isInteger(v) ? String(v) : String(+v.toFixed(2)));

  /* ---------- ヒストグラム ---------- */
  // h: { start, width, freqs, unit, axisLabel, name?, total }。opts: { yMax（そろえるとき）, hl:Set('bar:i'), id, small }
  function histSvg(h, opts) {
    opts = opts || {};
    const k = h.freqs.length, maxF = Math.max(...h.freqs);
    let yMax = opts.yMax || maxF + 1; if (yMax % 2) yMax++;
    const small = !!opts.small;
    const barW = small ? 40 : (k >= 7 ? 54 : 60), left = 44, right = small ? 40 : 56, top = small ? 24 : 34, bottom = 30;
    const plotH = small ? 120 : Math.min(220, Math.max(150, yMax * 14)), unitPx = plotH / yMax, plotW = barW * k;
    const W = left + plotW + right, H = top + plotH + bottom, x0 = left, y0 = top + plotH;
    const yStep = yMax <= 10 ? 1 : yMax <= 20 ? 2 : 5;
    const lo = i => h.start + i * h.width, hl = opts.hl || new Set(), id = opts.id || 'h';
    const p = [];
    for (let v = 1; v <= yMax; v++) { const y = fx(y0 - v * unitPx); p.push(`<line class="grid" x1="${x0}" y1="${y}" x2="${x0 + plotW}" y2="${y}"/>`); }
    for (let v = 0; v <= yMax; v += yStep) { const y = fx(y0 - v * unitPx); p.push(`<line class="tick" x1="${x0 - 5}" y1="${y}" x2="${x0}" y2="${y}"/><text class="num" x="${x0 - 8}" y="${y}" text-anchor="end" dominant-baseline="central">${v}</text>`); }
    h.freqs.forEach((f, i) => { if (f > 0) p.push(`<rect class="bar${hl.has('bar:' + i) ? ' hl' : ''}" x="${x0 + i * barW}" y="${fx(y0 - f * unitPx)}" width="${barW}" height="${fx(f * unitPx)}"/>`); });
    h.freqs.forEach((f, i) => { if (f === 0 && hl.has('bar:' + i)) p.push(`<rect class="bar-empty hl" x="${x0 + i * barW}" y="${fx(y0 - unitPx)}" width="${barW}" height="${fx(unitPx)}"/>`); });
    for (let i = 0; i <= k; i++) { const x = x0 + i * barW; p.push(`<line class="tick" x1="${x}" y1="${y0}" x2="${x}" y2="${y0 + 5}"/><text class="num" x="${x}" y="${y0 + 19}" text-anchor="middle">${esc(lo(i))}</text>`); }
    p.push(`<line class="axis" x1="${x0}" y1="${y0}" x2="${x0 + plotW + 10}" y2="${y0}"/><line class="axis" x1="${x0}" y1="${y0}" x2="${x0}" y2="${top - 6}"/>`);
    p.push(`<text class="unit" x="${x0 + plotW + 14}" y="${y0 + 19}" text-anchor="start">（${esc(h.unit)}）</text><text class="unit" x="${x0}" y="${top - 13}" text-anchor="middle">（${esc(h.counter || '人')}）</text>`);
    if (h.name) p.push(`<text class="gname" x="${x0 + plotW / 2}" y="${top - 13}" text-anchor="middle">${esc(h.name)}</text>`);
    const title = `${h.name ? h.name + 'の' : ''}ヒストグラム`;
    const desc = `横じくは${h.axisLabel}（${h.unit}）、縦じくは度数（${h.counter || '人'}）。` + h.freqs.map((f, i) => `${lo(i)}${h.unit}以上${lo(i + 1)}${h.unit}未満は${f}${h.counter || '人'}`).join('、') + `。合計${h.total}${h.counter || '人'}。`;
    return `<svg class="fig hist${small ? ' small' : ''}" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" role="img" aria-labelledby="${id}-t ${id}-d"><title id="${id}-t">${esc(title)}</title><desc id="${id}-d">${esc(desc)}</desc>${p.join('')}</svg>`;
  }

  /* ---------- 箱ひげ図（横向き・共通の横じく・平均値の印なし） ---------- */
  // b: { plots:[{name, five:{min,q1,med,q3,max}}], axis:{a0,a1,step,major}, unit, axisLabel }
  // opts: { hl:Set('box:p' | 'val:p:stat'), id, small }
  function boxSvg(b, opts) {
    opts = opts || {};
    const small = !!opts.small, hl = opts.hl || new Set(), id = opts.id || 'b';
    const named = b.plots.some(pl => pl.name);
    const left = named ? (small ? 46 : 60) : 22, right = small ? 46 : 62, rowH = small ? 46 : (b.plots.length > 2 ? 50 : 62), top = small ? 8 : 12, axisH = 34;
    const W = small ? 330 : opts.narrow ? 400 : 640, plotW = W - left - right, H = top + rowH * b.plots.length + axisH;
    const { a0, a1, step, major } = b.axis, X = v => fx(left + (v - a0) / (a1 - a0) * plotW), yAxis = top + rowH * b.plots.length;
    const p = [];
    for (let v = a0; v <= a1 + 1e-9; v += step) {
      const isMaj = Math.abs((v - a0) % major) < 1e-9 || Math.abs(((v - a0) % major) - major) < 1e-9;
      p.push(`<line class="${isMaj ? 'vgrid major' : 'vgrid'}" x1="${X(v)}" y1="${top}" x2="${X(v)}" y2="${yAxis}"/>`);
      p.push(`<line class="tick" x1="${X(v)}" y1="${yAxis}" x2="${X(v)}" y2="${yAxis + (isMaj ? 7 : 4)}"/>`);
      if (isMaj) p.push(`<text class="num" x="${X(v)}" y="${yAxis + 22}" text-anchor="middle">${fmt(v)}</text>`);
    }
    p.push(`<line class="axis" x1="${left}" y1="${yAxis}" x2="${left + plotW}" y2="${yAxis}"/>`);
    // 単位は、いちばん右の目盛りの数字と重ならないよう、少しはなして書く
    p.push(`<text class="unit" x="${left + plotW + 16}" y="${yAxis + 22}" text-anchor="start">（${esc(b.unit)}）</text>`);
    b.plots.forEach((pl, i) => {
      const f = pl.five, cy = top + rowH * i + rowH / 2, bh = small ? 20 : 26, c = hl.has('box:' + i) ? ' hl' : '';
      p.push(`<line class="whisker${c}" x1="${X(f.min)}" y1="${cy}" x2="${X(f.q1)}" y2="${cy}"/><line class="whisker${c}" x1="${X(f.q3)}" y1="${cy}" x2="${X(f.max)}" y2="${cy}"/>`);
      p.push(`<line class="cap${c}" x1="${X(f.min)}" y1="${cy - bh / 3}" x2="${X(f.min)}" y2="${cy + bh / 3}"/><line class="cap${c}" x1="${X(f.max)}" y1="${cy - bh / 3}" x2="${X(f.max)}" y2="${cy + bh / 3}"/>`);
      p.push(`<rect class="box${c}" x="${X(f.q1)}" y="${cy - bh / 2}" width="${fx(X(f.q3) - X(f.q1))}" height="${bh}"/>`);
      p.push(`<line class="median${c}" x1="${X(f.med)}" y1="${cy - bh / 2}" x2="${X(f.med)}" y2="${cy + bh / 2}"/>`);
      if (pl.name) p.push(`<text class="gname" x="${left - 10}" y="${cy}" text-anchor="end" dominant-baseline="central">${esc(pl.name)}</text>`);
      for (const s of ['min', 'q1', 'med', 'q3', 'max']) if (hl.has(`val:${i}:${s}`)) p.push(`<line class="guide" x1="${X(f[s])}" y1="${cy}" x2="${X(f[s])}" y2="${yAxis}"/>`);
    });
    const names = { min: '最小値', q1: '第1四分位数', med: '中央値', q3: '第3四分位数', max: '最大値' };
    const title = b.plots.length > 1 ? `${b.plots.map(pl => pl.name).join('・')}の箱ひげ図` : '箱ひげ図';
    const desc = `横じくは${b.axisLabel}（${b.unit}）。目盛りは1目盛り${fmt(step)}${b.unit}。` + b.plots.map(pl => `${pl.name ? pl.name + '：' : ''}` + ['min', 'q1', 'med', 'q3', 'max'].map(s => `${names[s]}${fmt(pl.five[s])}`).join('、')).join('。') + '。';
    return `<svg class="fig boxplot${small ? ' small' : ''}" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" role="img" aria-labelledby="${id}-t ${id}-d"><title id="${id}-t">${esc(title)}</title><desc id="${id}-d">${esc(desc)}</desc>${p.join('')}</svg>`;
  }

  /* ---------- 表・生データ（DOM） ---------- */
  function tableHtml(t) {
    const lo = i => t.start + i * t.width;
    return `<table class="freq-table"><caption>${esc(t.caption)}</caption><thead><tr><th scope="col">${esc(t.axisLabel)}（${esc(t.unit)}）</th><th scope="col">度数（${esc(t.counter || '人')}）</th></tr></thead><tbody>${t.freqs.map((f, i) => `<tr><td>${lo(i)} 以上 ${lo(i + 1)} 未満</td><td>${f}</td></tr>`).join('')}<tr class="total"><th scope="row">合計</th><td>${t.total}</td></tr></tbody></table>`;
  }
  function rawHtml(r) {
    return `<figure class="raw-data"><figcaption>${esc(r.caption)}（単位：${esc(r.unit)}）</figcaption><div class="raw-cards">${r.values.map(v => `<span class="raw-card">${esc(v)}</span>`).join('')}</div></figure>`;
  }

  /* ---------- まとめ ---------- */
  // fig: { kind:'hist'|'hist2'|'box'|'table'|'raw'|'boxhist', ... }。hl: 強調のキー（配列）
  function figureHtml(fig, hl, id, view) {
    const H = new Set(hl || []), base = id || 'fig', narrow = !!(view && view.narrow);
    const sub = (prefix) => new Set([...H].filter(k => k.startsWith(prefix + '|')).map(k => k.slice(prefix.length + 1)));
    switch (fig.kind) {
      case 'hist': return histSvg(fig.hist, { hl: H, id: base });
      case 'hist2': {
        const yMax = Math.max(...fig.hists.map(h => Math.max(...h.freqs))) + 1;
        return `<div class="fig-row">${fig.hists.map((h, i) => histSvg(h, { yMax, hl: sub('g' + i), id: `${base}-${i}` })).join('')}</div>`;
      }
      case 'box': return boxSvg(fig.box, { hl: H, id: base, narrow });
      case 'boxhist': return `<div class="fig-row">${boxSvg(fig.box, { hl: sub('g0'), id: base + '-0', small: true, narrow })}${histSvg(fig.hist, { hl: sub('g1'), id: base + '-1' })}</div>`;
      case 'table': return tableHtml(fig.table);
      case 'raw': return rawHtml(fig.raw);
      default: return '';
    }
  }
  // 選択肢の小さな図（Q6）
  function choiceFigureHtml(fig, id) {
    if (fig.kind === 'hist') return histSvg(fig.hist, { small: true, id, yMax: fig.yMax });
    if (fig.kind === 'box') return boxSvg(fig.box, { small: true, id });
    return '';
  }

  const api = { histSvg, boxSvg, tableHtml, rawHtml, figureHtml, choiceFigureHtml, esc };
  root.DistRender = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
