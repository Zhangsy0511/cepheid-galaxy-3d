/* 恒星脉动与距离演示（Three.js / WebGL 真实球体）
 * 右侧控制类型 / 绝对星等 / 周期 / 时间流速 / 距离；
 * 颜色分段与 M、P 区间取自 884 颗近距视差样本统计（tools/analyze_presets.py）；
 * 质量、半径为典型造父变星示意值（光谱 F6–K2，质量 3–12 M☉），非 DR3 样本反推。
 */
(function () {
  'use strict';

  // ---- 预设：bv/M/P 为样本中位与分位区间；mass/radius 为典型示意值 ----
  var PRESETS = [
    { name: '蓝白巨星', sp: 'F6–F8', mass: 5, radius: 25, rf: 0.72, bv: 1.15, M: -2.81, P: 4.79,
      bvR: [0.70, 1.30], MR: [-3.79, -1.29], PR: [2.00, 9.56] },
    { name: '黄白巨星', sp: 'G0–G5', mass: 7, radius: 45, rf: 1.00, bv: 1.67, M: -1.96, P: 5.41,
      bvR: [1.30, 2.00], MR: [-3.81, -0.63], PR: [2.56, 18.17] },
    { name: '金黄巨星', sp: 'G8–K0', mass: 9, radius: 70, rf: 1.28, bv: 2.51, M: -0.94, P: 6.05,
      bvR: [2.00, 3.20], MR: [-2.71, 0.72], PR: [3.02, 25.20] },
    { name: '橙红巨星', sp: 'K0–K2', mass: 12, radius: 100, rf: 1.55, bv: 3.49, M: 0.17, P: 9.17,
      bvR: [3.20, 5.45], MR: [-1.03, 2.11], PR: [4.32, 31.09] }
  ];

  // 光变幅度：原来硬编码 0.40 mag，与数据实际的 amp（p5–p95 = 0.160–0.960 mag，
  // 中位约 0.45）不符，等于给所有恒星配了一条同样振幅的曲线。改为按数据分位
  // 定标并保留 0.40 作为兜底：数据缺失时退化回原行为，不至于空白。
  var AMP_LO = 0.16, AMP_MID = 0.45, AMP_HI = 0.96;
  var AMP_MAG = 0.40;        // 兜底值（数据缺失时使用）
  var AMP_RAD = 0.04;        // 半径相对变化 δR/R
  var M_REF = -1.5;
  var BR_LO = 0.70, BR_HI = 5.45;
  // 温度色标锚点：与四档预设的 BV 对应（蓝白 → 暖白 → 金黄 → 橙红）；t 为示意有效温度 K
  var ANCHORS = [
    { bv: 1.15, c: [178, 202, 243], t: 6200 },
    { bv: 1.67, c: [255, 242, 222], t: 5800 },
    { bv: 2.51, c: [255, 218, 156], t: 5200 },
    { bv: 3.49, c: [233, 132, 72],  t: 4600 }
  ];
  var HOT = [226, 236, 255], WARM = [214, 128, 78];
  // 近距层同一批 884 颗样本的 G/W 独立拟合；切换口径时同步切换斜率和截距，禁止交叉代入。
  var query = new URLSearchParams(window.location.search);
  var plBand = query.get('band') === 'w' ? 'w' : 'g';
  var NEAR_PL = window.CEPHEID_DATA && window.CEPHEID_DATA.meta ? window.CEPHEID_DATA.meta.near_pl : null;
  function currentPL() {
    if (NEAR_PL && NEAR_PL[plBand]) return NEAR_PL[plBand];
    return plBand === 'w' ? { slope: -3.425895, intercept: -2.774007 } : { slope: -1.927291, intercept: 0.128247 };
  }

  var state = { bv: 1.67, M: -1.96, P: 5.41, d: 4.37, flow: 1, phase: 0, rot: 0, preset: PRESETS[1], plLock: false, derivedR: 45 };

  // ---- DOM ----
  var $ = function (id) { return document.getElementById(id); };
  var presetSel = $('presetSel'), presetNote = $('presetNote');
  var mSlider = $('mSlider'), mVal = $('mVal');
  var pSlider = $('pSlider'), pVal = $('pVal');
  var flowSel = $('flowSel');
  var dSlider = $('dSlider'), dVal = $('dVal');
  var plLock = $('plLock'), lcCanvas = $('lcCanvas'), tempGrad = $('tempGrad');
  var tempMarker = $('tempMarker'), tempInterval = $('tempInterval');
  var outMmag = $('outMmag'), outBV = $('outBV'), outFlux = $('outFlux');
  var outMass = $('outMass'), outRadius = $('outRadius');
  var mount = $('starMount');

  // ---- 周光关系散点图（迁移自主页）：近距样本绿点 + 黄色拟合线，白点跟随当前恒星 ----
  var plGraph = $('plPlot');
  var plReady = false;
  var plLogP = [], plMG = [], plMByBand = { g: [], w: [] };
  (function initPLData() {
    var D = window.CEPHEID_DATA;
    var near = D && D.near;
    if (!near || !near.P) return;
    var relN = $('relNearN'); if (relN) relN.textContent = near.P.length;
    plLogP = near.P.map(function (p) { return Math.log10(p); });
    plMByBand.g = near.G.map(function (g, i) { return g - 5 * Math.log10(Math.max(near.d[i], 1e-3) * 100); });
    plMByBand.w = near.G.map(function (g, i) {
      var w = near.w ? near.w[i] : g - 1.90 * near.bprp[i];
      return w - 5 * Math.log10(Math.max(near.d[i], 1e-3) * 100);
    });
    plMG = plMByBand[plBand];
    // 近距样本的分位数与主层点径所用的 meta.amp_range 不同。
    // 用近距层真实的视星等振幅标定脉动幅度：取中位值作为「典型」振幅，
    // 再让不同预设按各自的周期在区间内取值（见 ampOf）。
    if (near.amp && near.amp.length) {
      var a = near.amp.slice().sort(function (x, y) { return x - y; });
      var q = function (f) { return a[Math.min(a.length - 1, Math.floor((a.length - 1) * f))]; };
      AMP_LO = Math.max(0.01, q(0.05));
      AMP_MID = q(0.50);
      AMP_HI = q(0.95);
    }
  })();

  function initPLPlot() {
    if (typeof Plotly === 'undefined' || !plGraph || !plLogP.length) return;
    plMG = plMByBand[plBand];
    var pl = currentPL();
    var lpMin = Math.min.apply(null, plLogP), lpMax = Math.max.apply(null, plLogP);
    var mgMin = Math.min.apply(null, plMG), mgMax = Math.max.apply(null, plMG);
    var traces = [
      { type: 'scatter', mode: 'markers', name: '近距层', x: plLogP, y: plMG,
        marker: { size: 5, color: 'rgba(57,185,138,0.8)', line: { width: 0 } }, hoverinfo: 'skip' },
      { type: 'scatter', mode: 'lines', name: '拟合线',
        x: [lpMin, lpMax], y: [pl.slope * lpMin + pl.intercept, pl.slope * lpMax + pl.intercept],
        line: { color: '#e6c35c', width: 2 }, hoverinfo: 'skip' },
      { type: 'scatter', mode: 'markers', name: '当前恒星', x: [], y: [],
        marker: { size: 11, color: '#ffffff', line: { color: '#e6c35c', width: 2 } }, hoverinfo: 'skip' }
    ];
    var layout = {
      margin: { l: 46, r: 10, t: 8, b: 34 },
      paper_bgcolor: 'rgba(0,0,0,0)', plot_bgcolor: 'rgba(0,0,0,0)',
      font: { size: 10, color: '#93a3bd' },
      xaxis: { title: { text: 'log₁₀ 周期 / d', font: { size: 10 } },
               range: [Math.min(lpMin, Math.log10(state.P)) - 0.08, Math.max(lpMax, Math.log10(state.P)) + 0.08],
               gridcolor: '#1a2438', zerolinecolor: '#2b3a58' },
      yaxis: { title: { text: (plBand === 'w' ? '绝对 Wesenheit 星等 M_W' : '绝对星等 M_G') + ' / mag', font: { size: 10 } },
               range: [Math.min(mgMin, state.M) - 0.6, Math.max(mgMax, state.M) + 0.6],
               gridcolor: '#1a2438', zerolinecolor: '#2b3a58' },
      annotations: [{ x: lpMax - 0.02, y: mgMax - 0.15,
        text: '黄线 = 近距层独立 ' + plBand.toUpperCase() + ' 拟合<br>M = ' + pl.slope.toFixed(3) + ' log₁₀P ' +
          (pl.intercept >= 0 ? '+ ' : '− ') + Math.abs(pl.intercept).toFixed(3) + '<br>R² = ' + (pl.r2 === undefined ? '—' : pl.r2.toFixed(4)),
        showarrow: false, align: 'right',
        font: { size: 9, color: '#e6c35c' }, xanchor: 'right', yanchor: 'top' }],
      showlegend: false
    };
    Plotly.react(plGraph, traces, layout, { displayModeBar: false, responsive: true });
    plReady = true;
    updatePLMarker();
  }

  function updatePLMarker() {
    if (!plReady) return;
    Plotly.restyle(plGraph, { x: [[Math.log10(state.P)]], y: [[state.M]] }, [2]);
  }

  // ---- 两模式周光标定图（右卡）：LMC 同距离样本，基频 pf / 泛音 p1_o 各一条线 ----
  var plModeGraph = $('plMode');

  function initModePLPlot() {
    if (typeof Plotly === 'undefined' || !plModeGraph) return;
    var D = window.CEPHEID_DATA, C = D && D.pl_calib;
    if (!C || !C.fundamental || !C.overtone) return;
    var band = $('modeBand').value;
    var FUND = '#4a86e8', OV = '#e08c3c';
    var FUND_DOT = 'rgba(74,134,232,0.72)', OV_DOT = 'rgba(224,140,60,0.72)';
    var f = band === 'w' ? C.w_fundamental : C.fundamental;
    var o = band === 'w' ? C.w_overtone : C.overtone;

    function lineTrace(cb, color, name) {
      var lo = Math.min.apply(null, cb.logp), hi = Math.max.apply(null, cb.logp);
      return { type: 'scatter', mode: 'lines', name: name,
        x: [lo, hi], y: [cb.slope * lo + cb.intercept, cb.slope * hi + cb.intercept],
        line: { color: color, width: 2 }, hoverinfo: 'skip' };
    }
    function pts(cb, color, name) {
      return { type: 'scatter', mode: 'markers', name: name,
        x: cb.logp, y: cb.mg,
        marker: { size: 3.6, color: color, line: { width: 0 } }, hoverinfo: 'skip' };
    }

    var allX = f.logp.concat(o.logp), allY = f.mg.concat(o.mg);
    var xMin = Math.min.apply(null, allX), xMax = Math.max.apply(null, allX);
    var yMin = Math.min.apply(null, allY), yMax = Math.max.apply(null, allY);
    var traces = [
      pts(f, FUND_DOT, '基频 pf（' + f.n + ' 颗）'),
      lineTrace(f, FUND, '基频拟合'),
      pts(o, OV_DOT, '一阶泛音 p1_o（' + o.n + ' 颗）'),
      lineTrace(o, OV, '泛音拟合')
    ];
    var layout = {
      margin: { l: 46, r: 10, t: 8, b: 34 },
      paper_bgcolor: 'rgba(0,0,0,0)', plot_bgcolor: 'rgba(0,0,0,0)',
      font: { size: 10, color: '#93a3bd' },
      xaxis: { title: { text: 'log₁₀ 周期 / d', font: { size: 10 } },
               range: [xMin - 0.08, xMax + 0.08], gridcolor: '#1a2438', zerolinecolor: '#2b3a58' },
      yaxis: { title: { text: (band === 'w' ? '绝对 Wesenheit 星等 M_W' : '绝对星等 M_G') + ' / mag', font: { size: 10 } },
               range: [yMin - 0.6, yMax + 0.6], gridcolor: '#1a2438', zerolinecolor: '#2b3a58' },
      legend: { x: 1, xanchor: 'right', y: 1, yanchor: 'top', bgcolor: 'rgba(0,0,0,0)',
                font: { size: 9, color: '#93a3bd' } },
      annotations: [{ x: 0.0, y: 0, xref: 'paper', yref: 'paper', xanchor: 'left', yanchor: 'bottom',
        text: 'LMC 标定 · ' + band.toUpperCase() + ' · μ=18.477<br>基频 M = ' + f.slope.toFixed(2) + ' logP ' +
              (f.intercept >= 0 ? '+ ' : '− ') + Math.abs(f.intercept).toFixed(2) +
              ' · 泛音 M = ' + o.slope.toFixed(2) + ' logP ' +
              (o.intercept >= 0 ? '+ ' : '− ') + Math.abs(o.intercept).toFixed(2),
        showarrow: false, align: 'left', font: { size: 9, color: '#7f8ea8' } }]
    };
    Plotly.react(plModeGraph, traces, layout, { displayModeBar: false, responsive: true });
  }


  // ---- 颜色工具 ----
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function mix(a, b, k) {
    return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
  }
  // 示意有效温度（K）：在 BV 锚点间线性插值，仅用于半径联动的温度因子
  function tempK(bv) {
    if (bv <= ANCHORS[0].bv) return ANCHORS[0].t;
    var last = ANCHORS[ANCHORS.length - 1];
    if (bv >= last.bv) return last.t;
    for (var i = 0; i < ANCHORS.length - 1; i++) {
      var a = ANCHORS[i], b = ANCHORS[i + 1];
      if (bv >= a.bv && bv <= b.bv) {
        var k = (bv - a.bv) / (b.bv - a.bv);
        return a.t + (b.t - a.t) * k;
      }
    }
    return ANCHORS[0].t;
  }
  // 半径示意联动：L = 4πR²σT⁴ → R ∝ √L / T²，相对当前预设基线缩放；夹取防极端值
  function deriveRadius() {
    var p = state.preset;
    var Lr = Math.pow(10, -0.4 * (state.M - p.M));
    var Tr = tempK(state.bv) / tempK(p.bv);
    var R = p.radius * Math.sqrt(Lr) / (Tr * Tr);
    state.derivedR = clamp(R, 5, 300);
    return state.derivedR;
  }
  function tempRGB(bv) {
    if (bv <= ANCHORS[0].bv) return ANCHORS[0].c.slice();
    var last = ANCHORS[ANCHORS.length - 1];
    if (bv >= last.bv) return last.c.slice();
    for (var i = 0; i < ANCHORS.length - 1; i++) {
      var a = ANCHORS[i], b = ANCHORS[i + 1];
      if (bv >= a.bv && bv <= b.bv) {
        var k = (bv - a.bv) / (b.bv - a.bv);
        return mix(a.c, b.c, k);
      }
    }
    return ANCHORS[0].c.slice();
  }

  // ---- 读数 ----
  function fmt(v, n) { return v.toFixed(n === undefined ? 2 : n); }
  function updateReadouts() {
    mVal.textContent = 'M = ' + fmt(state.M).replace('-', '−') + ' mag';
    pVal.textContent = 'P = ' + fmt(state.P) + ' d';
    dVal.textContent = 'd = ' + fmt(state.d) + ' kpc';
    var m = state.M + 5 * Math.log10(state.d) + 10;
    outMmag.textContent = fmt(m).replace('-', '−') + ' mag';
    outBV.textContent = fmt(state.bv) + ' mag';
    // 光变幅度原来是 HTML 里写死的 0.40 mag，与曲线、动画脱钩；改为实时写入，
    // 三个地方（读数、曲线、脉动）从此共用同一来源
    var ampEl = document.getElementById('outAmp');
    if (ampEl) ampEl.textContent = fmt(ampOf(state.M, state.P), 2).replace('-', '−') + ' mag';
    outMass.textContent = state.preset.mass + ' M☉';
    deriveRadius();
    outRadius.textContent = fmt(state.derivedR, 1) + ' R☉';
    var flux = 1 / (state.d * state.d);
    outFlux.textContent = flux >= 0.1 ? fmt(flux, 2) : flux.toExponential(1);
    updatePLMarker();
    if (pauseButton.hidden) drawLightCurve(state.phase % 1);
  }

  // ---- 预设 ----
  var BV_LO = ANCHORS[0].bv, BV_HI = ANCHORS[ANCHORS.length - 1].bv;
  function updateTempMarker() {
    if (tempMarker) {
      var k = clamp((state.bv - BV_LO) / (BV_HI - BV_LO), 0, 1);
      tempMarker.style.left = (k * 100) + '%';
    }
    if (tempInterval) {
      tempInterval.textContent = '当前区间：' + state.preset.name + ' · ' + state.preset.sp +
        '（BP−RP ' + state.bv.toFixed(2) + '，样本 ' + state.preset.bvR[0].toFixed(2) + '–' + state.preset.bvR[1].toFixed(2) + '）';
    }
  }
  PRESETS.forEach(function (p, i) {
    var opt = document.createElement('option');
    opt.value = String(i); opt.textContent = p.name + ' · ' + p.sp;
    presetSel.appendChild(opt);
  });
  function applyPreset(i) {
    state.catalogAmp = null;
    const note = $('catalogNote');
    if (note) note.remove();
    var p = PRESETS[i];
    presetSel.value = String(i);
    state.preset = p;
    state.bv = p.bv; state.P = p.P;
    state.M = plBand === 'w' ? plFromP(p.P) : p.M;
    syncPLControls();
    presetNote.textContent = '质量 ' + p.mass + ' M☉ · 半径 ' + p.radius + ' R☉（典型示意值）｜样本：BP−RP ' +
      p.bvR[0].toFixed(2) + '–' + p.bvR[1].toFixed(2) + ' · M ' + p.MR[0].toFixed(2) + '~' + p.MR[1].toFixed(2) +
      ' · P ' + p.PR[0].toFixed(2) + '~' + p.PR[1].toFixed(2) + ' d';
    updateReadouts();
    updateTempMarker();
  }
  presetSel.addEventListener('change', function () { applyPreset(Number(presetSel.value)); });

  function plFromP(period) {
    var pl = currentPL();
    return pl.slope * Math.log10(period) + pl.intercept;
  }
  function plFromM(magnitude) {
    var pl = currentPL();
    return Math.pow(10, (magnitude - pl.intercept) / pl.slope);
  }
  function syncPLControls() {
    // 目录周期可能超出预设范围。锁定时让两个滑块的端点严格互为反算值。
    pSlider.min = Math.min(1.2, state.P);
    pSlider.max = Math.max(30, state.P);
    if (state.plLock) state.M = plFromP(state.P);
    mSlider.min = state.plLock ? plFromP(Number(pSlider.max)) : Math.min(-4, state.M);
    mSlider.max = state.plLock ? plFromP(Number(pSlider.min)) : Math.max(1, state.M);
    mSlider.value = state.M;
    pSlider.value = state.P;
  }
  function updateBandLabels() {
    $('mLabel').textContent = plBand === 'w' ? '绝对 Wesenheit 星等 M_W' : '绝对星等 M_G';
    var pl = currentPL();
    $('plLockLabel').textContent = '锁定周光关系（近距 ' + plBand.toUpperCase() + ' 独立拟合 M = ' +
      pl.slope.toFixed(3) + '·log₁₀P ' + (pl.intercept >= 0 ? '+ ' : '− ') + Math.abs(pl.intercept).toFixed(3) + '）';
  }
  $('plBand').addEventListener('change', function () {
    plBand = this.value;
    state.M = plFromP(state.P);
    syncPLControls();
    updateBandLabels(); initPLPlot(); updateReadouts();
  });
  $('modeBand').addEventListener('change', initModePLPlot);
  plLock.addEventListener('change', function () {
    state.plLock = plLock.checked;
    syncPLControls();
    updateReadouts();
  });
  mSlider.addEventListener('input', function () {
    state.M = Number(mSlider.value);
    if (state.plLock) {
      state.P = clamp(plFromM(state.M), Number(pSlider.min), Number(pSlider.max));
      pSlider.value = state.P;
    }
    updateReadouts();
  });
  pSlider.addEventListener('input', function () {
    state.P = Number(pSlider.value);
    if (state.plLock) { state.M = plFromP(state.P); mSlider.value = state.M; }
    updateReadouts();
  });
  dSlider.addEventListener('input', function () { state.d = Number(dSlider.value); updateReadouts(); });
  flowSel.addEventListener('change', function () { state.flow = Number(flowSel.value); });

  // ---- Three.js 场景 ----
  var renderer = null, scene = null, camera = null, mesh = null, material = null;
  var sprite = null, spriteMat = null;

  function mulberry32(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      var t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  // 确定性哈希：返回 [0,1)；供逐像素抽样与周期噪声使用
  function hash2(x, y) {
    var h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
    return h - Math.floor(h);
  }
  // 经度周期 value noise：x 按 px 取模环绕，保证球面左右无缝
  function vnoiseP(x, y, px) {
    var xi = Math.floor(x), yi = Math.floor(y);
    var xf = x - xi, yf = y - yi;
    var u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    var x0 = ((xi % px) + px) % px, x1 = (x0 + 1) % px;
    var a = hash2(x0, yi), b = hash2(x1, yi), c = hash2(x0, yi + 1), d = hash2(x1, yi + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }
  // 表面明暗场。造父变星的表面本质是「对流米粒组织」：大片细胞状亮斑
  // 联成网状，暗的经纬间隙把它们分开，再叠一层很淡的高频颗粒。
  // 原实现恰好相反——低频 x 方向只有 6 个周期、权重 0.65，其余全是逐像素
  // 白噪声，于是主次颠倒，整体看上去就是「均匀铺了一层麻点」。
  // 这里改成四层 octave：中低频（细胞亮斑，主导）> 中频（细胞轮廓）
  // > 高频（细纹理，微量）。x 方向按贴图宽度取模，保证球面经度接缝无缝。
  function biasField(u, v) {
    var PX = 22;                                     // 横向约 22 个亮斑
    var a = vnoiseP(u * PX, v * PX * 0.5, PX);       // 中低频：细胞亮斑
    var b = vnoiseP(u * PX * 2, v * PX, PX * 2);     // 中频：细胞轮廓
    var c = vnoiseP(u * PX * 4, v * PX * 2, PX * 4); // 高频：细纹理
    var d = vnoiseP(u * PX * 8, v * PX * 4, PX * 8); // 特高频：极细一层
    return a * 0.50 + b * 0.28 + c * 0.15 + d * 0.07;
  }

  // 灰度档位：把低频明暗场映射到连续灰度，而不是逐像素抽档。
  // 逐像素抽档相当于把白噪声灌进纹理，无论档距多小，视觉上都是均匀麻点；
  // 改为让 biasField 主导灰度（亮斑 255 → 暗隙 214），每像素只再叠
  // ±SPECKLE_JITTER 的细微扰动，颗粒感只作为表面质感的一层薄纱。
  var SURFACE_DARK = 196, SURFACE_LIGHT = 255;
  var SPECKLE_JITTER = 4;

  // 表面灰度纹理：低频明暗场主导灰度，高频只作细微扰动；
  // 纹理保持灰度，表面色温由材质色乘入；同一张图同时作 map 与 emissiveMap
  function makeSurfaceTexture() {
    var W = 512, H = 256;
    var c = document.createElement('canvas');
    c.width = W; c.height = H;
    var g = c.getContext('2d');
    var img = g.createImageData(W, H);

    for (var y = 0; y < H; y++) {
      for (var x = 0; x < W; x++) {
        // x 按贴图宽度取模环绕，接缝两侧列由同一组哈希生成，不产生竖缝
        var xw = ((x % W) + W) % W;
        var u = x / W, v = y / H;
        var bias = biasField(u, v);            // 主控：大亮斑 → 暗隙
        // 对明暗场做一次软化的 S 形压缩：把接近中值的地方推向两端，
        // 亮斑之间才分得出清晰的暗隙，而不是糊成一片灰雾。
        // 纯 S 曲线会重新制造高对比噪点，所以只在 0.5 附近做温和拉伸。
        bias = clamp(0.5 + (bias - 0.5) * 1.45, 0, 1);
        bias = bias * bias * (3 - 2 * bias);   // smoothstep，暗隙更收敛
        var grain = hash2(xw, y) - 0.5;        // 点缀：逐像素微扰，不承担明暗
        var shade = SURFACE_DARK + (SURFACE_LIGHT - SURFACE_DARK) * bias
                  + grain * 2 * SPECKLE_JITTER;
        shade = clamp(shade, 0, 255);
        var i = (y * W + x) * 4;
        img.data[i] = img.data[i + 1] = img.data[i + 2] = shade;
        img.data[i + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);

    // 少量软边冷斑（黑子示意）：径向渐变，边缘消融进云斑，不留硬边；
    // 水平方向按贴图宽度环绕绘制，避免落在经度接缝处被裁成半斑
    var rng = mulberry32(20261125);
    for (var j = 0; j < 3; j++) {
      var sx = rng() * W, sy = rng() * H, sr = 6 + rng() * 9;
      [-W, 0, W].forEach(function (dx) {
        var rg = g.createRadialGradient(sx + dx, sy, 0, sx + dx, sy, sr);
        rg.addColorStop(0, 'rgba(70,70,80,0.12)');
        rg.addColorStop(1, 'rgba(70,70,80,0)');
        g.fillStyle = rg;
        g.beginPath(); g.arc(sx + dx, sy, sr, 0, 2 * Math.PI);
        g.fill();
      });
    }

    var tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    return tex;
  }

  // 光晕径向渐变（叠加混合，颜色由精灵材质乘入）：内亮外柔，外缘保留可见的辐射层
  function makeGlowTexture() {
    var c = document.createElement('canvas');
    c.width = c.height = 256;
    var g = c.getContext('2d');
    var gr = g.createRadialGradient(128, 128, 10, 128, 128, 128);
    gr.addColorStop(0, 'rgba(255,255,255,0.95)');
    gr.addColorStop(0.25, 'rgba(255,255,255,0.45)');
    gr.addColorStop(0.5, 'rgba(255,255,255,0.32)');
    gr.addColorStop(0.75, 'rgba(255,255,255,0.16)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
    return new THREE.CanvasTexture(c);
  }

  function initGL() {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    mount.appendChild(renderer.domElement);

    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100);
    camera.position.z = 4.4;

    scene.add(new THREE.HemisphereLight(0xfff2e0, 0x3a3430, 0.25));
    var key = new THREE.DirectionalLight(0xfff1dd, 0.08);
    key.position.set(2, 1.6, 2); scene.add(key);
    var rim = new THREE.PointLight(0x88aaff, 0.4, 20);
    rim.position.set(-2.5, -1, -2); scene.add(rim);

    var geo = new THREE.SphereGeometry(1, 96, 64);
    var surfaceTex = makeSurfaceTexture();
    material = new THREE.MeshStandardMaterial({
      map: surfaceTex, emissiveMap: surfaceTex, roughness: 0.9, metalness: 0.0
    });
    mesh = new THREE.Mesh(geo, material);
    scene.add(mesh);

    spriteMat = new THREE.SpriteMaterial({
      map: makeGlowTexture(), transparent: true, opacity: 0.55,
      blending: THREE.AdditiveBlending, depthWrite: false, depthTest: true
    });
    sprite = new THREE.Sprite(spriteMat);
    sprite.renderOrder = 10;
    sprite.scale.set(1, 1, 1);
    scene.add(sprite);
    resizeGL();
  }

  function resizeGL() {
    if (!renderer) return;
    var w = mount.clientWidth, h = mount.clientHeight;
    camera.aspect = w / h; camera.updateProjectionMatrix();
    renderer.setSize(w, h);
  }
  new ResizeObserver(resizeGL).observe(mount);

  // 温度色阶条：由四锚点颜色生成连续渐变
  function initTempBar() {
    if (!tempGrad) return;
    var stops = ANCHORS.map(function (a, i) {
      return 'rgb(' + a.c[0] + ',' + a.c[1] + ',' + a.c[2] + ') ' + (i / (ANCHORS.length - 1) * 100) + '%';
    });
    tempGrad.style.background = 'linear-gradient(90deg,' + stops.join(',') + ')';
  }

  // 单颗恒星的光变幅度：在 [AMP_LO, AMP_HI] 内定位。
  // 造父变星的光变幅度主要随周期变长而增大（长周期 = 更亮、包层更疏松 = 脉动
  // 位移更大），所以用 logP 做主映射，比单用 M 更接近物理观测。M 与 logP 本由
  // 周光关系强相关，单独用 M 会让暗端几档挤在同一个值上（实测金黄与橙红会
  // 一起触底成 0.23），这在演示页上表现为「换了类型但曲线没变」，正是原来
  // 硬编码 0.40 的同一个毛病换了个形式。
  // 用近距样本当前口径拟合对应的 P 区间定标，超出区间两端夹取。
  var AMP_LOG_P_LO = Math.log10(1.5), AMP_LOG_P_HI = Math.log10(40);
  function ampOf(m, P) {
    if (state.catalogAmp != null) return state.catalogAmp;
    if (!(AMP_HI > AMP_LO)) return AMP_MAG;
    var lp = (P && P > 0) ? Math.log10(P) : Math.log10(1.5) + (M_REF - m) / currentPL().slope;
    var t = clamp((lp - AMP_LOG_P_LO) / (AMP_LOG_P_HI - AMP_LOG_P_LO), 0, 1);
    return AMP_LO + t * (AMP_HI - AMP_LO);
  }

  // 单周期光变曲线：横轴相位 0→1，纵轴相对亮度；白点标记当前相位
  var lcCtx = null;
  function drawLightCurve(phi) {
    if (!lcCanvas) return;
    if (!lcCtx) lcCtx = lcCanvas.getContext('2d');
    var amp = ampOf(state.M, state.P) / 2;
    var g = lcCtx, W = lcCanvas.width, H = lcCanvas.height;
    g.clearRect(0, 0, W, H);
    var fMin = Math.pow(10, -0.4 * amp), fMax = Math.pow(10, 0.4 * amp);
    g.strokeStyle = 'rgba(58,77,114,0.45)'; g.lineWidth = 1;
    g.beginPath(); g.moveTo(0, H - 12); g.lineTo(W, H - 12); g.stroke();
    function yOf(f) { return H - 12 - (f - fMin) / (fMax - fMin) * (H - 26); }
    g.strokeStyle = '#4a86e8'; g.lineWidth = 1.6; g.beginPath();
    for (var i = 0; i <= 64; i++) {
      var ph = i / 64;
      var f = Math.pow(10, -0.4 * amp * Math.cos(2 * Math.PI * ph));
      var x = ph * W, y = yOf(f);
      i ? g.lineTo(x, y) : g.moveTo(x, y);
    }
    g.stroke();
    var f0 = Math.pow(10, -0.4 * amp * Math.cos(2 * Math.PI * phi));
    g.fillStyle = '#ffd27a';
    g.beginPath(); g.arc(phi * W, yOf(f0), 3.2, 0, 2 * Math.PI); g.fill();
  }

  var pauseButton = document.getElementById('pauseStar');
  var paused = false;
  pauseButton.addEventListener('click', function () {
    paused = !paused;
    pauseButton.textContent = paused ? '继续脉动' : '暂停脉动';
  });

  function animate(now) {
    var dt = Math.min(0.05, (now - (animate.last || now)) / 1000);
    animate.last = now;
    if (paused) dt = 0;
    state.phase += (state.flow * dt) / state.P;
    state.rot += dt * 0.25;

    var phi = state.phase % 1;
    var cos = Math.cos(2 * Math.PI * phi);
    var amp = ampOf(state.M, state.P) / 2;
    var pulFlux = Math.pow(10, -0.4 * amp * cos);
    var relL = clamp(Math.pow(10, -0.4 * (state.M - M_REF)), 0.5, 1.4);
    var geoFlux = 1 / (state.d * state.d);
    var geoVis = clamp(Math.pow(geoFlux, 0.3), 0.55, 1);
    var bright = clamp(relL * pulFlux, 0.55, 1.3);

    mesh.rotation.y = state.rot;                 // 表面由左向右掠过
    deriveRadius();
    var rRatio = state.derivedR / state.preset.radius;
    mesh.scale.setScalar(state.preset.rf * 0.62 * rRatio * (1 + AMP_RAD * cos));
    sprite.scale.setScalar(mesh.scale.x * 3.3);  // 光晕随盘面半径等比放大，边缘落在同一径向比例

    var base = tempRGB(state.bv);
    // 星等越小越亮。cos 为负时光变曲线达到亮端，色温应偏热。
    var tint = cos < 0 ? mix(base, HOT, -0.10 * cos) : mix(base, WARM, 0.10 * cos);
    // 观测消光示意：距离越远叠加轻微泛红（夹取上限），属观测呈现，不改恒星本身温度
    var redK = clamp((state.d - 0.3) / (17 - 0.3), 0, 1);
    tint = mix(tint, WARM, 0.16 * redK);
    material.color.setRGB(tint[0] / 255, tint[1] / 255, tint[2] / 255);
    material.emissive.setRGB(tint[0] / 255, tint[1] / 255, tint[2] / 255);
    // 盘面发光强度 = 脉动项 × 内禀光度项(随 M) × 观测距离项(随 d)；
    // 纹理档位不随 M、d 改变，距离只改变观测呈现亮度与轻微红化
    var pulseGlow = 0.9 + 0.12 * pulFlux;
    var intrinGlow = 0.72 + 0.28 * relL;
    var obsGlow = 0.55 + 0.45 * geoVis;
    // 自发光下限从 0.45 降到 0.22：原来几乎全程 ≥0.45，表面被自发光压成一张
    // 均匀亮片，key/rim 两盏灯基本不起作用，球体失去明暗过渡也就看不出是立体。
    // 现在自发光只负责「恒星自身亮」，明暗仍由光照给出。
    material.emissiveIntensity = clamp(pulseGlow * intrinGlow * obsGlow * 0.72, 0.34, 0.86);
    // 光晕色向白色提一档，避免暖橙叠加在深底上被压暗；透明度保留可见下限
    var haloTint = mix(tint, [255, 255, 255], 0.40);
    spriteMat.color.setRGB(haloTint[0] / 255, haloTint[1] / 255, haloTint[2] / 255);
    spriteMat.opacity = 0.68 + 0.26 * bright * geoVis;

    drawLightCurve(phi);
    renderer.render(scene, camera);
    requestAnimationFrame(animate);
  }

  // ---- 启动 ----
  initTempBar();
  $('plBand').value = plBand;
  $('modeBand').value = plBand;
  var initialPreset = 1;
  if (query.has('bv') && Number.isFinite(Number(query.get('bv')))) {
    var targetBV = Number(query.get('bv'));
    var bestDistance = Infinity;
    PRESETS.forEach(function (p, i) {
      var distance = Math.abs(p.bv - targetBV);
      if (distance < bestDistance) { bestDistance = distance; initialPreset = i; }
    });
  }
  applyPreset(initialPreset);

  // 从三维档案读取目录值，始终以字符串匹配 Gaia ID；同时兼容消光页显式参数。
  var layerName = query.get('layer');
  var sample = ['main', 'near'].includes(layerName) && window.CEPHEID_DATA ? window.CEPHEID_DATA[layerName] : null;
  var row = sample && query.has('sid') ? sample.sid.indexOf(String(query.get('sid'))) : -1;
  if (row >= 0) {
    var color = sample.bprp && sample.bprp[row];
    if (Number.isFinite(color)) {
      applyPreset(color < 1.3 ? 0 : color < 2 ? 1 : color < 3.2 ? 2 : 3);
      state.bv = color;
    }
    state.d = sample.d[row];
    state.P = sample.P[row];
    var distanceMod = 5 * Math.log10(Math.max(state.d, 1e-3) * 100);
    var apparent = plBand === 'w'
      ? (sample.w ? sample.w[row] : sample.G[row] - 1.90 * sample.bprp[row])
      : sample.G[row];
    state.M = apparent - distanceMod;
    state.catalogAmp = sample.amp ? sample.amp[row] : null;
    syncPLControls();
    dSlider.min = Math.min(Number(dSlider.min), state.d);
    dSlider.max = Math.max(Number(dSlider.max), state.d);
    dSlider.value = state.d;
    var note = document.createElement('div');
    note.id = 'catalogNote';
    note.textContent = 'Gaia DR3 ' + sample.sid[row] +
      (layerName === 'main' ? ' · 使用改正后距离，颜色为示意值。' : ' · 使用视差距离和目录色指数。') +
      '初始周期和峰峰振幅来自目录，质量与半径为示意值。当前 M 按 ' + plBand.toUpperCase() +
      ' 与距离反推；G 未单独扣除消光，W 使用目录组合星等。';
    document.querySelector('.side').prepend(note);
  } else if (query.has('sid')) {
    ['P', 'M', 'd', 'bv'].forEach(function (key) {
      if (!query.has(key)) return;
      var value = Number(query.get(key));
      if (Number.isFinite(value)) state[key] = value;
    });
    syncPLControls();
    dSlider.min = Math.min(Number(dSlider.min), state.d);
    dSlider.max = Math.max(Number(dSlider.max), state.d);
    dSlider.value = state.d;
    var source = $('caseSource');
    source.hidden = false;
    source.textContent = '来自消光个例：Gaia DR3 ' + query.get('sid') + ' · 当前为 ' + plBand.toUpperCase() + ' 口径教学演示';
  }
  updateBandLabels();
  updateReadouts();
  updateTempMarker();
  initPLPlot();
  initModePLPlot();
  try {
    if (!window.THREE) throw new Error('请检查 three.min.js。');
    initGL();
  } catch (e) {
    mount.textContent = '三维渲染不可用。' + e.message;
    pauseButton.hidden = true;
    drawLightCurve(0);
    return;
  }
  requestAnimationFrame(animate);
})();
