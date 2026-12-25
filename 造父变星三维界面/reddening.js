/* 周光关系与消光对照：LMC 分模式复算、主层距离筛选、典型个例与零点敏感性。 */
(function () {
  'use strict';

  var D = window.CEPHEID_DATA;
  if (!D) {
    document.body.innerHTML = '<p class="empty">数据未载入，请确认 data/cepheid_points.js 存在。</p>';
    return;
  }
  var meta = D.meta || {};
  var RED = meta.reddening || {};
  var M = D.main || {};
  var C = D.pl_calib || {};
  var MODE_LABEL = { FUNDAMENTAL: '基频', FIRST_OVERTONE: '一阶泛音', MULTI: '多模式' };
  var MODE_COLOR = { FUNDAMENTAL: '#4a86e8', FIRST_OVERTONE: '#e08c3c', MULTI: '#8f6ad6' };
  var selectedIdx = -1;
  var caseDefs = [];
  var ratioClickBound = false;
  var latClickBound = false;

  function $(id) { return document.getElementById(id); }
  function finite(v) { return v !== null && v !== undefined && Number.isFinite(Number(v)); }
  function fmt(v, n) { return finite(v) ? Number(v).toFixed(n === undefined ? 2 : n) : '—'; }
  function fmtSigned(v, n) { return finite(v) ? (Number(v) >= 0 ? '+' : '−') + Math.abs(Number(v)).toFixed(n) : '—'; }
  function setText(id, value) { var el = $(id); if (el) el.textContent = value; }
  function median(values) { return quantile(values, 0.5); }
  function quantile(values, q) {
    var a = values.filter(finite).map(Number).sort(function (x, y) { return x - y; });
    if (!a.length) return NaN;
    var pos = (a.length - 1) * q, lo = Math.floor(pos), hi = Math.ceil(pos);
    return a[lo] + (a[hi] - a[lo]) * (pos - lo);
  }
  function modeName(mode) { return MODE_LABEL[mode] || mode || '—'; }
  function baseLayout() {
    return {
      margin: { l: 58, r: 18, t: 16, b: 46 },
      paper_bgcolor: 'rgba(0,0,0,0)', plot_bgcolor: 'rgba(0,0,0,0)',
      font: { size: 10.5, color: '#a2b1c8' },
      showlegend: true,
      legend: { orientation: 'h', x: 0, y: 1.08, xanchor: 'left', yanchor: 'bottom', font: { size: 10 }, bgcolor: 'rgba(0,0,0,0)' },
      hoverlabel: { bgcolor: '#0e1729', bordercolor: '#3f4d6a', font: { color: '#e8eefb', size: 11 } }
    };
  }
  function cartesian(xTitle, yTitle) {
    var lay = baseLayout();
    lay.xaxis = { title: { text: xTitle }, gridcolor: '#1a2438', zerolinecolor: '#2b3a58' };
    lay.yaxis = { title: { text: yTitle }, gridcolor: '#1a2438', zerolinecolor: '#2b3a58' };
    return lay;
  }
  function fitLinear(xs, ys) {
    var n = xs.length;
    if (n < 3) return null;
    var xm = xs.reduce(function (a, v) { return a + v; }, 0) / n;
    var ym = ys.reduce(function (a, v) { return a + v; }, 0) / n;
    var sxx = 0, sxy = 0, ssTot = 0;
    for (var i = 0; i < n; i++) {
      var dx = xs[i] - xm;
      sxx += dx * dx;
      sxy += dx * (ys[i] - ym);
      ssTot += (ys[i] - ym) * (ys[i] - ym);
    }
    if (sxx <= 0 || ssTot <= 0) return null;
    var slope = sxy / sxx, inter = ym - slope * xm;
    var residual = ys.map(function (y, j) { return y - (slope * xs[j] + inter); });
    var ssRes = residual.reduce(function (a, v) { return a + v * v; }, 0);
    var variance = residual.reduce(function (a, v) { return a + v * v; }, 0) / (n - 2);
    return {
      n: n, slope: slope, intercept: inter, residual: residual,
      r2: 1 - ssRes / ssTot,
      rmse: Math.sqrt(ssRes / n),
      sigma: Math.sqrt(variance)
    };
  }

  function fillText() {
    var mainN = meta.n_main || (M.sid || []).length;
    var nearN = meta.n_near || (D.near && D.near.sid.length) || 0;
    var fillN = RED.n_color_fill || 0;
    setText('rNMain', mainN.toLocaleString('en-US'));
    setText('rNNear', nearN.toLocaleString('en-US'));
    setText('rFillN', fillN);
    setText('rFillN2', fillN);
    setText('rFillPct', mainN ? (fillN / mainN * 100).toFixed(1) : '—');
    setText('stMed', fmt(RED.dist_after_median, 2));
    setText('stMedFrom', '改正前 ' + fmt(RED.dist_before_median, 2) + ' kpc · 收缩 ' + fmt(RED.ratio_median, 2) + ' 倍');
    setText('stAg', fmt(RED.ag_median, 2));
    setText('stAgRange', '16–84 分位 ' + fmt(RED.ag_p16, 2) + ' ~ ' + fmt(RED.ag_p84, 2) + ' mag');
    setText('stLow', RED.low_after);
    setText('stLowFrom', '改正前 ' + RED.low_before + ' 颗');
    setText('rLowAfter', RED.low_after);
    if (RED.fit_w && RED.fit_g) {
      setText('rWFundN', RED.fit_w.w_fundamental.n.toLocaleString('en-US'));
      setText('rWOverN', RED.fit_w.w_overtone.n.toLocaleString('en-US'));
      setText('rGFundN', RED.fit_g.fundamental.n.toLocaleString('en-US'));
    }
    if (meta.near_pl) {
      var ng = meta.near_pl.g, nw = meta.near_pl.w;
      setText('nearFitNote', 'G：α=' + fmt(ng.slope, 3) + '，R²=' + fmt(ng.r2, 4) +
        '；W：α=' + fmt(nw.slope, 3) + '，R²=' + fmt(nw.r2, 4) + '。');
    }
  }

  function calibKey(mode, band) { return (band === 'w' ? 'w_' : '') + mode; }
  function fillFitTable() {
    var rows = [
      ['G · 未改正', '基频', 'fundamental', 'g', C.fundamental],
      ['G · 未改正', '一阶泛音', 'overtone', 'g', C.overtone],
      ['W · Wesenheit', '基频', 'fundamental', 'w', C.w_fundamental],
      ['W · Wesenheit', '一阶泛音', 'overtone', 'w', C.w_overtone]
    ];
    $('fitRows').innerHTML = rows.map(function (r) {
      var f = r[4] || {};
      return '<tr' + (r[3] === 'w' ? ' class="hl"' : '') + '><td>' + r[0] + '</td><td>' + r[1] + '</td><td>' +
        (f.n || 0).toLocaleString('en-US') + '</td><td>' + fmt(f.slope, 4) + '</td><td>' + fmt(f.intercept, 4) +
        '</td><td>' + fmt(f.r2, 4) + '</td><td>' + fmt(f.rmse, 4) + '</td><td><button type="button" class="table-link" data-mode="' +
        r[2] + '" data-band="' + r[3] + '">载入</button></td></tr>';
    }).join('');
  }

  function renderFit() {
    var mode = $('fitMode').value, band = $('fitBand').value;
    var f = C[calibKey(mode, band)];
    if (!f) return;
    var pMin = Number($('fitPMin').value), pMax = Number($('fitPMax').value);
    if (!(pMin >= 0) || !(pMax > pMin)) {
      setText('fitStatus', '周期范围无效：上限必须大于下限。');
      return;
    }
    var xs = [], ys = [], sids = [];
    for (var i = 0; i < f.logp.length; i++) {
      var period = Math.pow(10, f.logp[i]);
      if (period >= pMin && period <= pMax && finite(f.mg[i])) {
        xs.push(f.logp[i]); ys.push(f.mg[i]); sids.push(f.sid ? f.sid[i] : '');
      }
    }
    var fit = fitLinear(xs, ys);
    if (!fit) {
      setText('fitStatus', '当前范围有效样本不足，至少需要 3 颗且周期不能完全相同。');
      return;
    }
    var minX = Math.min.apply(null, xs), maxX = Math.max.apply(null, xs);
    var lineX = [minX, maxX];
    var lineY = lineX.map(function (x) { return fit.slope * x + fit.intercept; });
    var publishedY = lineX.map(function (x) { return f.slope * x + f.intercept; });
    var color = band === 'w' ? '#22d3ee' : '#e08c3c';
    var label = (mode === 'fundamental' ? '基频' : '一阶泛音') + ' · ' + band.toUpperCase();
    var traces = [
      { type: 'scattergl', mode: 'markers', name: label + ' 样本', x: xs, y: ys, customdata: sids,
        marker: { size: 4.5, color: color, opacity: 0.48, line: { width: 0 } },
        hovertemplate: 'logP=%{x:.3f}<br>M=%{y:.3f} mag<br>source_id=%{customdata}<extra></extra>' },
      { type: 'scatter', mode: 'lines', name: '当前复算', x: lineX, y: lineY,
        line: { color: '#e8eefb', width: 2.2 }, hoverinfo: 'skip' },
      { type: 'scatter', mode: 'lines', name: '随库标定', x: lineX, y: publishedY,
        line: { color: '#f0a75a', width: 1.5, dash: 'dash' }, hoverinfo: 'skip' }
    ];
    var lay = cartesian('log₁₀ 周期 / d', (band === 'w' ? '绝对 Wesenheit 星等 M_W' : '绝对星等 M_G') + ' / mag');
    lay.annotations = [{ x: 0.01, y: 0.98, xref: 'paper', yref: 'paper', showarrow: false, align: 'left', xanchor: 'left', yanchor: 'top',
      text: 'M = ' + fmt(fit.slope, 4) + '·logP ' + (fit.intercept >= 0 ? '+ ' : '− ') + Math.abs(fit.intercept).toFixed(4),
      font: { size: 11, color: '#dce8f8' }, bgcolor: 'rgba(13,21,36,0.78)', borderpad: 4 }];
    Plotly.react('fitPlot', traces, lay, { displayModeBar: false, responsive: true });

    var rTraces = [
      { type: 'scattergl', mode: 'markers', name: '残差', x: xs, y: fit.residual,
        marker: { size: 4.5, color: color, opacity: 0.52, line: { width: 0 } },
        hovertemplate: 'logP=%{x:.3f}<br>残差=%{y:.3f} mag<extra></extra>' },
      { type: 'scatter', mode: 'lines', name: '零残差', x: lineX, y: [0, 0], line: { color: '#a2b1c8', width: 1.2 }, hoverinfo: 'skip' },
      { type: 'scatter', mode: 'lines', name: '+1σ', x: lineX, y: [fit.sigma, fit.sigma], line: { color: '#f0a75a', width: 1, dash: 'dash' }, hoverinfo: 'skip' },
      { type: 'scatter', mode: 'lines', name: '−1σ', x: lineX, y: [-fit.sigma, -fit.sigma], line: { color: '#f0a75a', width: 1, dash: 'dash' }, hoverinfo: 'skip' }
    ];
    var rLay = cartesian('log₁₀ 周期 / d', '残差 / mag');
    Plotly.react('residPlot', rTraces, rLay, { displayModeBar: false, responsive: true });

    setText('fitN', fit.n.toLocaleString('en-US'));
    setText('fitSlope', fmt(fit.slope, 4));
    setText('fitInter', fmt(fit.intercept, 4));
    setText('fitR2', fmt(fit.r2, 4));
    setText('fitRMSE', fmt(fit.rmse, 4));
    setText('fitSigma', fmt(fit.sigma, 4));
    setText('fitStatus', label + ' · 当前复算 ' + fit.n.toLocaleString('en-US') + ' 颗 · 不改写主层距离');
    return fit;
  }

  function filteredIndices() {
    var mode = $('distMode').value, lat = $('latFilter').value, quality = $('qualityFilter').value;
    var out = [];
    for (var i = 0; i < M.sid.length; i++) {
      var ab = Math.abs(M.b[i]);
      if (mode !== 'all' && M.mode[i] !== mode) continue;
      if (lat === 'low' && !(ab < 5)) continue;
      if (lat === 'mid' && !(ab >= 5 && ab < 15)) continue;
      if (lat === 'high' && !(ab >= 15)) continue;
      if (quality === 'reliable' && !(M.d[i] < 100)) continue;
      if (quality === 'nofill' && (M.colfill[i] || !(M.d[i] < 100))) continue;
      if (quality === 'low' && !(M.d[i] >= 100)) continue;
      if (!(M.d[i] > 0) || !(M.dg[i] > 0)) continue;
      out.push(i);
    }
    return out;
  }

  function distHistogram(indices) {
    var BIN = 2, MAX = 60, nb = MAX / BIN;
    var before = new Array(nb).fill(0), after = new Array(nb).fill(0);
    var overBefore = 0, overAfter = 0;
    indices.forEach(function (i) {
      var dg = M.dg[i], dw = M.d[i];
      if (dg >= MAX) overBefore++; else before[Math.floor(dg / BIN)]++;
      if (dw >= MAX) overAfter++; else after[Math.floor(dw / BIN)]++;
    });
    var x = [];
    for (var k = 0; k < nb; k++) x.push(k * BIN + BIN / 2);
    var traces = [
      { x: x, y: before, type: 'bar', name: '改正前 G', marker: { color: 'rgba(162,177,200,0.48)', line: { width: 0 } }, width: 1.75 },
      { x: x, y: after, type: 'bar', name: '改正后 W', marker: { color: 'rgba(74,134,232,0.86)', line: { width: 0 } }, width: 1.75 }
    ];
    var lay = cartesian('距离 / kpc', '恒星数');
    lay.barmode = 'overlay'; lay.bargap = 0;
    lay.xaxis.range = [0, MAX];
    lay.annotations = [{ x: 0.98, y: 0.96, xref: 'paper', yref: 'paper', showarrow: false, xanchor: 'right', yanchor: 'top',
      text: '≥60 kpc：G ' + overBefore + ' / W ' + overAfter, font: { size: 10, color: '#a2b1c8' } }];
    Plotly.react('distCmp', traces, lay, { displayModeBar: false, responsive: true });
  }

  function ratioScatterPlot(indices) {
    var xs = indices.map(function (i) { return M.d[i]; });
    var ys = indices.map(function (i) { return M.dg[i]; });
    var cb = indices.map(function (i) { return Math.abs(M.b[i]); });
    var selectedPos = indices.indexOf(selectedIdx);
    var maxV = Math.max(100, Math.max.apply(null, xs.concat(ys).filter(finite)) * 1.05);
    var traces = [
      { x: xs, y: ys, mode: 'markers', type: 'scattergl', name: '主层恒星', customdata: indices,
        marker: { size: 4, opacity: 0.58, color: cb, colorscale: [[0, '#e08c3c'], [0.35, '#d9b06c'], [1, '#4a86e8']],
          cmin: 0, cmax: 40, colorbar: { title: { text: '|b| / °', side: 'right', font: { size: 9 } }, thickness: 8, len: 0.65, tickfont: { size: 8 } }, line: { width: 0 } },
        hovertemplate: 'dW=%{x:.3f} kpc<br>dG=%{y:.3f} kpc<br>|b|=%{marker.color:.2f}°<extra>点击查看档案</extra>' },
      { x: [0.1, maxV], y: [0.1, maxV], mode: 'lines', type: 'scatter', name: '1:1 参考线',
        line: { color: '#8d9bb1', width: 1.2, dash: 'dash' }, hoverinfo: 'skip' },
      { x: selectedPos >= 0 ? [M.d[selectedIdx]] : [], y: selectedPos >= 0 ? [M.dg[selectedIdx]] : [],
        mode: 'markers', type: 'scatter', name: '当前个例', marker: { size: 12, color: '#e8eefb', symbol: 'diamond', line: { color: '#22d3ee', width: 2 } }, hoverinfo: 'skip' }
    ];
    var lay = cartesian('改正后距离 dW / kpc · 对数', '改正前距离 dG / kpc · 对数');
    lay.xaxis.type = 'log'; lay.yaxis.type = 'log';
    lay.xaxis.autorange = true; lay.yaxis.autorange = true;
    lay.annotations = [{ x: 0.01, y: 0.97, xref: 'paper', yref: 'paper', showarrow: false, xanchor: 'left', yanchor: 'top',
      text: '当前筛选 ' + indices.length.toLocaleString('en-US') + ' 颗 · 中位距离比 ' + fmt(median(indices.map(function (i) { return M.dratio[i]; })), 2),
      font: { size: 10, color: '#a2b1c8' }, bgcolor: 'rgba(13,21,36,0.72)', borderpad: 3 }];
    Plotly.react('ratioScatter', traces, lay, { displayModeBar: false, responsive: true });
    if (!ratioClickBound) {
      $('ratioScatter').on('plotly_click', function (ev) {
        var p = ev.points && ev.points[0];
        if (!p || p.curveNumber !== 0) return;
        showCase(Number(p.customdata), '从逐颗距离对照图选中。');
      });
      ratioClickBound = true;
    }
  }

  function latitudePlot(indices) {
    var metric = $('distMetric').value;
    var titles = { dratio: '距离比 dG/dW', ag: '等效消光 AG,eq / mag', dd: '距离差 Δd / kpc' };
    var traces = [];
    Object.keys(MODE_LABEL).forEach(function (mode) {
      var subset = indices.filter(function (i) { return M.mode[i] === mode && finite(M[metric][i]); });
      traces.push({ type: 'scattergl', mode: 'markers', name: modeName(mode),
        x: subset.map(function (i) { return Math.abs(M.b[i]); }),
        y: subset.map(function (i) { return M[metric][i]; }), customdata: subset,
        marker: { size: 4, color: MODE_COLOR[mode], opacity: 0.55, line: { width: 0 } },
        hovertemplate: '|b|=%{x:.2f}°<br>' + titles[metric] + '=%{y:.3f}<extra>点击查看档案</extra>' });
    });
    var vals = indices.map(function (i) { return M[metric][i]; }).filter(finite);
    var lo = quantile(vals, 0.01), hi = quantile(vals, 0.99);
    var pad = Math.max(0.1, (hi - lo) * 0.08);
    var lay = cartesian('绝对银纬 |b| / °', titles[metric]);
    if (finite(lo) && finite(hi)) lay.yaxis.range = [metric === 'dratio' ? Math.max(0, lo - pad) : lo - pad, hi + pad];
    lay.annotations = [{ x: 0.99, y: 0.96, xref: 'paper', yref: 'paper', showarrow: false, xanchor: 'right', yanchor: 'top',
      text: '纵轴按 1–99 分位裁剪，统计仍含全部筛选点', font: { size: 9.5, color: '#a2b1c8' } }];
    Plotly.react('latitudePlot', traces, lay, { displayModeBar: false, responsive: true });
    setText('latCap', titles[metric] + ' · 点击散点查看档案');
    if (!latClickBound) {
      $('latitudePlot').on('plotly_click', function (ev) {
        var p = ev.points && ev.points[0];
        if (!p) return;
        showCase(Number(p.customdata), '从银纬与改正幅度图选中。');
      });
      latClickBound = true;
    }
  }

  function fillModeRows() {
    var stats = RED.by_mode || {};
    $('modeRows').innerHTML = Object.keys(MODE_LABEL).map(function (mode) {
      var s = stats[mode] || {};
      return '<tr><td>' + modeName(mode) + '</td><td>' + (s.n || 0).toLocaleString('en-US') + '</td><td>' + fmt(s.before_median, 2) +
        '</td><td>' + fmt(s.after_median, 2) + '</td><td>' + fmt(s.ratio_median, 2) + '</td><td>' + fmt(s.ag_median, 2) +
        '</td><td>' + (s.low_after === undefined ? '—' : s.low_after) + '</td></tr>';
    }).join('');
  }

  function renderDistance() {
    var indices = filteredIndices();
    distHistogram(indices);
    ratioScatterPlot(indices);
    latitudePlot(indices);
    var ratios = indices.map(function (i) { return M.dratio[i]; });
    var before = indices.map(function (i) { return M.dg[i]; });
    var after = indices.map(function (i) { return M.d[i]; });
    setText('distCount', '筛选 ' + indices.length.toLocaleString('en-US') + ' 颗 · dG ' + fmt(median(before), 2) +
      ' → dW ' + fmt(median(after), 2) + ' kpc · 中位比 ' + fmt(median(ratios), 2));
    renderSensitivity();
  }

  function nearestIndex(indices, target, valueFn) {
    var best = -1, score = Infinity;
    indices.forEach(function (i) {
      var scoreI = Math.abs(valueFn(i) - target);
      if (scoreI < score) { score = scoreI; best = i; }
    });
    return best;
  }
  function extremeIndex(indices, valueFn, maximum) {
    var best = -1, score = maximum ? -Infinity : Infinity;
    indices.forEach(function (i) {
      var v = valueFn(i);
      if (!finite(v)) return;
      if ((maximum && v > score) || (!maximum && v < score)) { score = v; best = i; }
    });
    return best;
  }
  function buildTypicalCases() {
    var all = M.sid.map(function (_, i) { return i; });
    var normal = all.filter(function (i) { return M.d[i] < 100 && M.dg[i] > 0 && M.bprp[i] > 0 && !M.colfill[i]; });
    var lowLat = normal.filter(function (i) { return Math.abs(M.b[i]) < 5; });
    var highLat = normal.filter(function (i) { return Math.abs(M.b[i]) >= 15; });
    var fund = normal.filter(function (i) { return M.mode[i] === 'FUNDAMENTAL'; });
    var over = normal.filter(function (i) { return M.mode[i] === 'FIRST_OVERTONE'; });
    var filled = all.filter(function (i) { return M.colfill[i]; });
    caseDefs = [
      { id: 'high-ext', title: '低银纬 · 强改正', sub: '|b|<5°，等效消光最大', index: extremeIndex(lowLat, function (i) { return M.ag[i]; }, true),
        reason: '低银纬且非补值样本中，等效消光最大，用于观察内盘尘埃造成的距离膨胀。' },
      { id: 'low-ext', title: '高银纬 · 弱改正', sub: '|b|≥15°，距离比最接近 1', index: nearestIndex(highLat, 1, function (i) { return M.dratio[i]; }),
        reason: '高银纬样本中改正前后距离最接近，作为弱消光对照。' },
      { id: 'fund', title: '基频代表', sub: '接近基频距离比中位数', index: nearestIndex(fund, RED.by_mode.FUNDAMENTAL.ratio_median, function (i) { return M.dratio[i]; }),
        reason: '距离比最接近基频全样本中位数，代表典型基频改正幅度。' },
      { id: 'over', title: '一阶泛音代表', sub: '接近泛音距离比中位数', index: nearestIndex(over, RED.by_mode.FIRST_OVERTONE.ratio_median, function (i) { return M.dratio[i]; }),
        reason: '距离比最接近一阶泛音全样本中位数，用于和基频代表对照。' },
      { id: 'fill', title: '色指数补值个例', sub: '缺 BP/RP，同模式中位补值', index: extremeIndex(filled, function (i) { return Math.abs(M.ag[i]); }, true),
        reason: '该星缺少原始 BP/RP，W 与距离依赖同模式色指数中位补值，需单独检查不确定性。' },
      { id: 'outlier', title: '异常远距个例', sub: '改正后 dW 最大', index: extremeIndex(all, function (i) { return M.d[i]; }, true),
        reason: '改正后仍位于最远尾部的低可靠源，用于说明拟合外推和异常测光不能被当成真实银河系尺度。' }
    ].filter(function (c) { return c.index >= 0; });
    var host = $('caseButtons');
    host.innerHTML = '';
    caseDefs.forEach(function (c) {
      var btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'case-choice'; btn.dataset.caseId = c.id;
      var title = document.createElement('b'); title.textContent = c.title;
      var sub = document.createElement('span'); sub.textContent = c.sub;
      btn.appendChild(title); btn.appendChild(sub);
      btn.addEventListener('click', function () { showCase(c.index, c.reason, c.id); });
      host.appendChild(btn);
    });
  }

  function showCase(i, reason, caseId) {
    if (!(i >= 0 && i < M.sid.length)) return;
    selectedIdx = i;
    Array.prototype.forEach.call(document.querySelectorAll('.case-choice'), function (btn) {
      btn.classList.toggle('active', btn.dataset.caseId === caseId);
    });
    setText('caseSid', 'Gaia DR3 ' + M.sid[i]);
    setText('caseReason', reason || '手动选择的单星档案。');
    setText('caseBadge', modeName(M.mode[i]));
    setText('caseMode', modeName(M.mode[i]) + ' / ' + (M.usefund[i] ? '基频关系' : '一阶泛音关系'));
    setText('caseP', fmt(M.Puse[i], 3) + (M.mode[i] === 'MULTI' ? '（多模式选用周期）' : ''));
    setText('caseLb', fmt(M.l[i], 3) + '° / ' + fmt(M.b[i], 3) + '°');
    setText('caseG', fmt(M.G[i], 3));
    setText('caseColor', M.colfill[i] ? fmt(M.bprp[i], 3) + '（补值）' : fmt(M.bprp[i], 3));
    setText('caseW', fmt(M.w[i], 3));
    setText('caseDG', fmt(M.dg[i], 3));
    setText('caseDW', fmt(M.d[i], 3));
    setText('caseDelta', fmt(M.dd[i], 3));
    setText('caseRatio', fmt(M.dratio[i], 3));
    setText('caseAg', fmt(M.ag[i], 3));
    if (M.feh[i] === null || M.feh[i] === undefined) setText('caseFeh', '无可用值');
    else setText('caseFeh', fmt(M.feh[i], 3) + (M.feh[i] < -0.3 ? '（低可靠，仅展示）' : '（仅展示）'));
    var quality = [];
    quality.push(M.colfill[i] ? '缺原始 BP/RP，使用同模式中位补值；距离误差需额外注意。' : 'BP/RP 为原始观测值。');
    quality.push(M.d[i] >= 100 ? 'dW ≥ 100 kpc，属于低可靠远距源。' : 'dW < 100 kpc，不属于低可靠远距层。');
    setText('caseQuality', quality.join(' '));

    var traces = [{ type: 'bar', orientation: 'h', x: [M.dg[i], M.d[i]], y: ['改正前 dG', '改正后 dW'],
      marker: { color: ['#7b8798', '#4a86e8'] }, text: [fmt(M.dg[i], 2) + ' kpc', fmt(M.d[i], 2) + ' kpc'], textposition: 'auto',
      hovertemplate: '%{y}: %{x:.3f} kpc<extra></extra>' }];
    var lay = baseLayout();
    lay.margin = { l: 82, r: 16, t: 12, b: 38 }; lay.showlegend = false;
    lay.xaxis = { type: 'log', title: { text: '距离 / kpc · 对数' }, gridcolor: '#1a2438', autorange: true };
    lay.yaxis = { autorange: 'reversed', gridcolor: 'rgba(0,0,0,0)' };
    Plotly.react('casePlot', traces, lay, { displayModeBar: false, responsive: true });

    var absM = M.w[i] - 5 * Math.log10(Math.max(M.d[i], 0.001) * 100);
    var params = new URLSearchParams({ sid: M.sid[i], band: 'w', P: String(M.Puse[i]),
      M: String(Math.max(-4, Math.min(1, absM))), bv: String(M.bprp[i]),
      d: String(Math.max(0.3, Math.min(17, M.d[i]))), from: 'case' });
    $('caseRelation').href = 'relation.html?' + params.toString();

    var indices = filteredIndices(), pos = indices.indexOf(i);
    Plotly.restyle('ratioScatter', { x: [pos >= 0 ? [M.d[i]] : []], y: [pos >= 0 ? [M.dg[i]] : []] }, [2]);
  }

  function renderSensitivity() {
    var indices = filteredIndices();
    var offset = Number($('muOffset').value);
    var factor = Math.pow(10, offset / 5);
    var adjusted = indices.map(function (i) { return M.d[i] * factor; });
    setText('muOffsetVal', fmtSigned(offset, 2) + ' mag');
    setText('sensMed', fmt(median(adjusted), 2) + ' kpc');
    setText('sensRange', fmt(quantile(adjusted, 0.16), 2) + ' – ' + fmt(quantile(adjusted, 0.84), 2));
    setText('sensLow', adjusted.filter(function (v) { return v >= 100; }).length.toLocaleString('en-US') + ' 颗');
    setText('sensFactor', fmtSigned((factor - 1) * 100, 1) + '%');
    var offsets = [-0.13, -0.10, -0.06, -0.03, 0, 0.03, 0.06, 0.10, 0.13];
    var meds = offsets.map(function (v) { return median(indices.map(function (i) { return M.d[i] * Math.pow(10, v / 5); })); });
    var lows = offsets.map(function (v) {
      var f = Math.pow(10, v / 5);
      return indices.filter(function (i) { return M.d[i] * f >= 100; }).length;
    });
    var traces = [
      { type: 'scatter', mode: 'lines+markers', name: 'dW 中位 / kpc', x: offsets, y: meds,
        line: { color: '#4a86e8', width: 2 }, marker: { size: 6 } },
      { type: 'scatter', mode: 'lines+markers', name: '>100 kpc 数量', x: offsets, y: lows, yaxis: 'y2',
        line: { color: '#e08c3c', width: 1.8 }, marker: { size: 5 } },
      { type: 'scatter', mode: 'markers', name: '当前 Δμ', x: [offset], y: [median(adjusted)],
        marker: { color: '#e8eefb', size: 11, symbol: 'diamond', line: { color: '#22d3ee', width: 2 } }, hoverinfo: 'skip' }
    ];
    var lay = cartesian('距离模数零点偏移 Δμ / mag', 'dW 中位 / kpc');
    lay.yaxis2 = { title: { text: '>100 kpc / 颗' }, overlaying: 'y', side: 'right', showgrid: false, rangemode: 'tozero' };
    lay.xaxis.range = [-0.135, 0.135];
    Plotly.react('sensitivityPlot', traces, lay, { displayModeBar: false, responsive: true });
  }

  function bindControls() {
    $('fitApply').addEventListener('click', renderFit);
    $('fitMode').addEventListener('change', renderFit);
    $('fitBand').addEventListener('change', renderFit);
    $('fitReset').addEventListener('click', function () {
      $('fitMode').value = 'fundamental'; $('fitBand').value = 'w';
      $('fitPMin').value = 0; $('fitPMax').value = 200; renderFit();
    });
    $('fitRows').addEventListener('click', function (ev) {
      var btn = ev.target.closest('button[data-mode]');
      if (!btn) return;
      $('fitMode').value = btn.dataset.mode; $('fitBand').value = btn.dataset.band;
      $('fitPMin').value = 0; $('fitPMax').value = 200; renderFit();
      $('fit-analysis').scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    ['distMode', 'latFilter', 'qualityFilter', 'distMetric'].forEach(function (id) {
      $(id).addEventListener('change', renderDistance);
    });
    $('muOffset').addEventListener('input', renderSensitivity);
  }

  function init() {
    fillText(); fillFitTable(); fillModeRows(); buildTypicalCases(); bindControls();
    if (typeof Plotly === 'undefined') {
      ['fitPlot', 'residPlot', 'distCmp', 'ratioScatter', 'latitudePlot', 'casePlot', 'sensitivityPlot'].forEach(function (id) {
        $(id).innerHTML = '<div class="empty">Plotly 未载入</div>';
      });
      return;
    }
    renderFit(); renderDistance();
    if (caseDefs.length) showCase(caseDefs[0].index, caseDefs[0].reason, caseDefs[0].id);
    window.REDDENING_DEBUG = {
      renderFit: renderFit,
      filteredIndices: filteredIndices,
      showCase: showCase,
      caseDefs: caseDefs,
      selectedIndex: function () { return selectedIdx; },
      fitLinear: fitLinear
    };
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
