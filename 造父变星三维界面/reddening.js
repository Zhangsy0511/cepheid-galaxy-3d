(function () {
  'use strict';

  var D = window.CEPHEID_DATA;
  var meta = D.meta || {};
  var RED = meta.reddening || null;
  var M = D.main || { d: [], dg: [], b: [] };

  function $(id) { return document.getElementById(id); }
  function fmt(v, n) { return (v === undefined || v === null || isNaN(v)) ? '—' : Number(v).toFixed(n); }

  function fillText() {
    var mainN = meta.n_main || (D.main && D.main.sid.length) || 0;
    var nearN = meta.n_near || (D.near && D.near.sid.length) || 0;
    var fillN = RED ? RED.n_color_fill : 0;
    function set(id, v) { var el = $(id); if (el) el.textContent = v; }
    set('rNMain', mainN); set('rNMain2', mainN); set('rNMain3', mainN);
    set('rNNear', nearN);
    set('rFillN', fillN); set('rFillN2', fillN);
    set('rFillPct', mainN ? (fillN / mainN * 100).toFixed(1) : '—');
    if (!RED) return;
    $('stMed').textContent = fmt(RED.dist_after_median, 2);
    $('stMedFrom').textContent = '改正前 ' + fmt(RED.dist_before_median, 2) + ' kpc · 收缩 ' + fmt(RED.ratio_median, 2) + ' 倍';
    $('stAg').textContent = fmt(RED.ag_median, 2);
    $('stAgRange').textContent = '16–84 分位 ' + fmt(RED.ag_p16, 2) + ' ~ ' + fmt(RED.ag_p84, 2) + ' mag';
    $('stLow').textContent = RED.low_after;
    $('stLowFrom').textContent = '改正前 ' + RED.low_before + ' 颗';
    set('rLowAfter', RED.low_after);
    set('rLowBefore', RED.low_before);
    set('rBeforeMed', fmt(RED.dist_before_median, 1));
    set('rPct', mainN ? Math.round(RED.low_before / mainN * 100) + '%' : '—');
    var gf = RED.fit_g.fundamental, go = RED.fit_g.overtone;
    var wf = RED.fit_w.w_fundamental, wo = RED.fit_w.w_overtone;
    set('rGFundN', gf.n); set('rGFundR2', fmt(gf.r2, 4)); set('rGOverR2', fmt(go.r2, 4));
    set('rWFundN', wf.n); set('rWFundR2', fmt(wf.r2, 4));
    set('rWOverN', wo.n); set('rWOverR2', fmt(wo.r2, 4));
  }

  function fillTable() {
    if (!RED) return;
    var rows = [
      ['改正前 · G 波段', '基频', RED.fit_g.fundamental, false],
      ['改正前 · G 波段', '一阶泛音', RED.fit_g.overtone, false],
      ['改正后 · Wesenheit W', '基频', RED.fit_w.w_fundamental, true],
      ['改正后 · Wesenheit W', '一阶泛音', RED.fit_w.w_overtone, true]
    ];
    var html = rows.map(function (r) {
      var f = r[2] || {};
      return '<tr' + (r[3] ? ' class="hl"' : '') + '>' +
        '<td>' + r[0] + '</td>' +
        '<td>' + r[1] + '</td>' +
        '<td>' + (f.n || 0).toLocaleString('en-US') + '</td>' +
        '<td>' + fmt(f.slope, 3) + '</td>' +
        '<td>' + fmt(f.intercept, 3) + '</td>' +
        '<td>' + fmt(f.r2, 4) + '</td>' +
        '</tr>';
    }).join('');
    $('fitRows').innerHTML = html;
  }

  function baseLayout() {
    return {
      margin: { l: 52, r: 12, t: 10, b: 36 },
      paper_bgcolor: 'rgba(0,0,0,0)', plot_bgcolor: 'rgba(0,0,0,0)',
      font: { size: 10, color: '#93a3bd' },
      showlegend: true,
      legend: { orientation: 'h', x: 0, y: 1.02, xanchor: 'left', yanchor: 'bottom',
                font: { size: 9.5, color: '#93a3bd' }, bgcolor: 'rgba(0,0,0,0)' }
    };
  }

  // ---- 图1：改正前后距离分布 ----
  function distHistogram(d) {
    var BIN = 2, MAX = 60;
    var nb = Math.round(MAX / BIN);
    var cnt = { before: new Array(nb).fill(0), after: new Array(nb).fill(0) };
    var over = { before: 0, after: 0 };
    for (var i = 0; i < d.length; i++) {
      var v = d[i];
      if (!(v > 0)) continue;
      if (v >= MAX) { over.before++; continue; }
      cnt.before[Math.floor(v / BIN)]++;
    }
    var a = M.d;
    for (var j = 0; j < a.length; j++) {
      var w = a[j];
      if (!(w > 0)) continue;
      if (w >= MAX) { over.after++; continue; }
      cnt.after[Math.floor(w / BIN)]++;
    }
    var x = [], k;
    for (k = 0; k < nb; k++) x.push(BIN * k + BIN / 2);

    var traces = [
      { x: x, y: cnt.before, type: 'bar', name: '改正前（G 波段）',
        marker: { color: 'rgba(147,163,189,0.45)', line: { width: 0 } }, width: 1.75,
        hovertemplate: '距离 %{x} kpc<br>改正前 %{y} 颗<extra></extra>' },
      { x: x, y: cnt.after, type: 'bar', name: '改正后（Wesenheit）',
        marker: { color: 'rgba(74,134,232,0.82)', line: { width: 0 } }, width: 1.75,
        hovertemplate: '距离 %{x} kpc<br>改正后 %{y} 颗<extra></extra>' }
    ];

    var lay = baseLayout();
    lay.barmode = 'overlay';
    lay.bargap = 0;
    lay.xaxis = { title: { text: '距离 / kpc', font: { size: 10 } }, range: [0, MAX],
                  gridcolor: '#1a2438', zerolinecolor: '#2b3a58' };
    lay.yaxis = { title: { text: '恒星数', font: { size: 10 } }, gridcolor: '#1a2438',
                  zerolinecolor: '#2b3a58' };
    lay.annotations = [{
      x: 0.98, y: 0.97, xref: 'paper', yref: 'paper', showarrow: false,
      align: 'right', xanchor: 'right', yanchor: 'top',
      text: '≥60 kpc：改正前 ' + over.before + ' 颗 / 改正后 ' + over.after + ' 颗',
      font: { size: 9, color: '#7f8ea8' }
    }];
    Plotly.newPlot('distCmp', traces, lay, { displayModeBar: false, responsive: true });
  }

  // ---- 图2：逐颗距离比值（颜色为 |b|）----
  function ratioScatterPlot() {
    var xs = [], ys = [], cb = [], txt = [], skipped = 0;
    for (var i = 0; i < M.d.length; i++) {
      var dw = M.d[i], dg = M.dg[i];
      if (!(dw > 0) || !(dg > 0) || dw >= 100 || dg >= 100) { skipped++; continue; }
      xs.push(dw); ys.push(dg); cb.push(Math.abs(M.b[i]));
      txt.push('d<sub>W</sub> ' + dw.toFixed(1) + ' kpc<br>d<sub>G</sub> ' + dg.toFixed(1) +
               ' kpc<br>|b| ' + Math.abs(M.b[i]).toFixed(1) + '°');
    }

    var traces = [
      { x: xs, y: ys, mode: 'markers', type: 'scattergl', name: '主层恒星',
        text: txt,
        marker: { size: 3.2, opacity: 0.55, color: cb,
                  colorscale: [[0, '#e08c3c'], [0.35, '#d9b06c'], [1, '#4a86e8']],
                  cmin: 0, cmax: 40,
                  colorbar: { title: { text: '|b| / °', side: 'right', font: { size: 9 } },
                              thickness: 8, len: 0.62, y: 0.42, tickfont: { size: 8 } },
                  line: { width: 0 } },
        hovertemplate: '%{text}<extra></extra>' },
      { x: [0.1, 100], y: [0.1, 100], mode: 'lines', name: '1:1 参考线',
        line: { color: '#7f8ea8', width: 1.2, dash: 'dash' }, hoverinfo: 'skip' }
    ];

    var lay = baseLayout();
    lay.xaxis = { title: { text: '改正后距离 d_W / kpc', font: { size: 10 } },
                  type: 'log', range: [-1, 2], gridcolor: '#1a2438', zerolinecolor: '#2b3a58',
                  tickvals: [0.1, 1, 10, 100], ticktext: ['0.1', '1', '10', '100'] };
    lay.yaxis = { title: { text: '改正前距离 d_G / kpc', font: { size: 10 } },
                  type: 'log', range: [-1, 2], gridcolor: '#1a2438', zerolinecolor: '#2b3a58',
                  tickvals: [0.1, 1, 10, 100], ticktext: ['0.1', '1', '10', '100'] };
    lay.annotations = [{
      x: 0.02, y: 0.97, xref: 'paper', yref: 'paper', showarrow: false,
      align: 'left', xanchor: 'left', yanchor: 'top',
      text: (RED ? '中位比 ' + fmt(RED.ratio_median, 2) + ' 倍 · ' : '') +
            '绘制 ' + xs.length.toLocaleString('en-US') + ' 颗' +
            // skipped 原来只累加从不输出：图上既没画、也没说明为什么少，
            // 读者会以为这就是全样本。补上被截掉的颗数与原因。
            (skipped ? '（另有 ' + skipped.toLocaleString('en-US') + ' 颗超出 100 kpc 或距离非正，未绘制）' : ''),
      font: { size: 9, color: '#7f8ea8' }
    }];
    Plotly.newPlot('ratioScatter', traces, lay, { displayModeBar: false, responsive: true });
  }

  function init() {
    fillText();
    fillTable();
    if (typeof Plotly === 'undefined' || !M.d || !M.d.length) {
      ['distCmp', 'ratioScatter'].forEach(function (id) {
        var el = $(id);
        if (el) el.innerHTML = '<div style="display:flex;align-items:center;justify-content:center;height:250px;color:#93a3bd;font-size:12px">数据未载入</div>';
      });
      return;
    }
    distHistogram(M.dg);
    ratioScatterPlot();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
