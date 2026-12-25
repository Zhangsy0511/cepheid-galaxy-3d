/* 造父变星三维银河系结构探索 —— 视图与联动逻辑
 * 数据：window.CEPHEID_DATA（由 tools/prepare_data.py 生成）
 * 坐标：分析层为银道坐标 (l, b, d)，渲染层为日心直角坐标 X/Y/Z
 */
(function () {
  'use strict';

  var D = window.CEPHEID_DATA;
  if (!D) {
    document.body.innerHTML = '<p style="padding:28px;color:#e8eefb;font-family:sans-serif">' +
      '数据未载入：请确认 data/cepheid_points.js 与本文件同目录存在。</p>';
    return;
  }

  var MODE_META = [
    { key: 'FUNDAMENTAL', label: '主层 · 基频', color: '#58a8ff' },
    { key: 'FIRST_OVERTONE', label: '主层 · 一阶泛音', color: '#ff9f4d' },
    { key: 'MULTI', label: '主层 · 多模式', color: '#c084ff' }
  ];
  var NEAR_COLOR = '#3ee6aa';
  var LOW_COLOR = '#7b8798';
  var DMETA = D.meta || {};
  var AMP_LO = (DMETA.amp_range && DMETA.amp_range[0]) || 0.16;
  var AMP_HI = (DMETA.amp_range && DMETA.amp_range[1]) || 0.96;
  var GC_KPC = 8.15;                                   // 太阳—银心距
  var BIN = 1.0;                                       // 距离直方图组距 (kpc)

  // 近距层样式（可手动调整）：实心绿色圆点，透明度与主层三模式一致，不加描边
  var POINT_ALPHA = 0.82;
  var NEAR_STYLE = { symbol: 'circle', alpha: POINT_ALPHA, sizeBoost: 0.15, lineWidth: 0 };
  // 分组拟合中位面（3D 主视图底衬）：每组一张曲面、颜色跟随该组点，25% 透明度，不进图例与悬停
  var DISK_OPACITY = 0.10;
  var DISK_GRID = 30;
  // 3D 场景基准（可手动调整）
  var MIN_ZRATIO = 0.28;   // z 轴最小相对高度：避免大距离范围把盘面压成纸片
  var EYE_SCALE = 1.55;    // 相机距场景中心的相对距离：比 Plotly 默认更贴近，减少画面留白
  var SIZE_BASE_SPAN = 42; // 点径基准：dmax=40 时的场景跨度；超过它时点径按比例收紧，避免点云糊住标注

  var S = { dmax: 40, showNear: true, showLow: false, zexag: 1, cam: 'oblique', origin: 'gc', sel: null };

  // 场景原点：'gc' = 银心（默认），'sun' = 太阳。
  // 数据 X 轴指向银心（太阳在 0、银心在 +8.15）；银心模式下翻转平移，使银心落在原点、太阳落在 +8.15，
  // 让盘面居中、warp 两侧对称，与「垂直剖面 R-Z」的银心距口径一致。
  function ox(x) { return S.origin === 'gc' ? (GC_KPC - x) : x; }
  function oxSun() { return S.origin === 'gc' ? GC_KPC : 0; }     // 太阳在场景中的 X
  function oxGC() { return S.origin === 'gc' ? 0 : GC_KPC; }      // 银心在场景中的 X

  // 场景半宽：银心模式下按可见点的银心距 p99 收紧（否则画面被少量远点撑开、点云缩成一小团）
  function sceneSpan() {
    if (S.origin === 'sun') return S.dmax * 1.05;

    var arr = [];
    for (var i = 0; i < M.sid.length; i++) {
      if (M.flag[i] !== 'ok' || M.d[i] > S.dmax) continue;
      arr.push(mainRgc[i]);
    }
    if (!arr.length) return (S.dmax + GC_KPC) * 1.05;
    arr.sort(function (a, b) { return a - b; });
    var p99 = arr[Math.floor((arr.length - 1) * 0.99)];
    const correctedSpan = Math.max(12, p99 * 1.08);
    return fraction < 1 ? Math.max(correctedSpan, S.dmax * 1.05 * (1 - fraction ** 8)) : correctedSpan;
  }

  // eye 为场景归一化坐标（模长 = EYE_SCALE），与数据范围无关
  // 对称排列：斜视看整体、俯视看盘面、看翘曲沿 X 轴（屏幕横轴=Y、纵轴=Z）、侧视沿 Y 轴（屏幕横轴=X）
  // 看翘曲必须给一个「几乎贴平盘面」的仰角：仰角过高会被俯视分量淹没，
  // 翘曲在屏幕纵向只剩 sin(仰角) 的分量。原来 z=0.247 对应约 9°，横轴
  // 又被 X 轴方向吃掉大半，实测几乎看不出 l≈90°/270° 两侧的 ±z 翻转。
  // 改为 z=0.10（约 4°），屏幕横轴基本落在 Y 上，翘曲才立得起来。
  var CAM = {
    oblique: { eye: { x: 0.961, y: -0.961, z: 0.745 }, up: { x: 0, y: 0, z: 1 } },
    top:     { eye: { x: 0, y: 0, z: EYE_SCALE },      up: { x: 0, y: 1, z: 0 } },
    warp:    { eye: { x: 1.560, y: 0, z: 0.100 },      up: { x: 0, y: 0, z: 1 } },
    side:    { eye: { x: 0, y: -EYE_SCALE, z: 0.10 },  up: { x: 0, y: 0, z: 1 } }
  };

  // 字段兜底：某一层整体缺失、或某字段缺失/长度不符时，按 sid 长度补齐，避免后续 map 与长度运算抛错
  function layers(raw, defMode) {
    var L = raw || {};
    var n = (L.sid && L.sid.length) || 0;
    var out = { sid: (L.sid && L.sid.length) ? L.sid : [] };
    ['P', 'G', 'd', 'x', 'y', 'z', 'l', 'b', 'amp', 'colfill'].forEach(function (f) {
      var v = L[f];
      out[f] = (v && v.length === n) ? v : new Array(n).fill(0);
    });
    if (!(L.P && L.P.length === n)) out.P = new Array(n).fill(1);   // 周期缺失时给 1 d，log10 = 0，不至于出现 -Infinity
    out.mode = (L.mode && L.mode.length === n) ? L.mode : new Array(n).fill(defMode);
    out.flag = (L.flag && L.flag.length === n) ? L.flag : new Array(n).fill('ok');
    // 色指数补值标记：缺失 BP/RP、用同模式中位补值的星，前端加白色描边并在悬停中注明
    out.colfill = (L.colfill && L.colfill.length === n) ? L.colfill.map(Boolean) : new Array(n).fill(false);
    return out;
  }

  var M = layers(D.main, 'FUNDAMENTAL'), N = layers(D.near, null);
  var mainIds = M.sid.map(function (_, i) { return 'm' + i; });
  var nearIds = N.sid.map(function (_, i) { return 'n' + i; });
  // 银心距（不是日心距）：副图「垂直剖面 R-Z」的横轴口径
  var mainRgc = M.x.map(function (x, i) { return Math.sqrt((x - GC_KPC) * (x - GC_KPC) + M.y[i] * M.y[i]); });
  var nearRgc = N.x.map(function (x, i) { return Math.sqrt((x - GC_KPC) * (x - GC_KPC) + N.y[i] * N.y[i]); });
  var mainSize = M.amp.map(sizeOf);
  var nearSize = N.amp.map(sizeOf);

  var groups = {};
  MODE_META.forEach(function (mm) { groups[mm.key] = []; });
  M.mode.forEach(function (v, i) { if (groups[v]) groups[v].push(i); });
  var lowIdx = [];
  M.flag.forEach(function (f, i) { if (f === 'low') lowIdx.push(i); });

  function clamp01(t) { return Math.max(0, Math.min(1, t)); }

  // 主视图点径：WebGL 星点精灵（对应 6.5–15 精灵尺度，亮核锐利、外晕克制）
  function sizeOf(a) { return 6.5 + 8.5 * clamp01((a - AMP_LO) / (AMP_HI - AMP_LO)); }

  // 副图点径：同一个「光变幅度 → 点径」口径，只是整体更小（1.2–3.6），不另设一套含义
  function sizeSub(a) { return 1.2 + 2.4 * clamp01((a - AMP_LO) / (AMP_HI - AMP_LO)); }

  function hexA(hex, a) {
    var h = hex.replace('#', '');
    var r = parseInt(h.substring(0, 2), 16);
    var g = parseInt(h.substring(2, 4), 16);
    var b = parseInt(h.substring(4, 6), 16);
    return 'rgba(' + r + ',' + g + ',' + b + ',' + a + ')';
  }

  function pad(a, p) { return a * (1 + (p === undefined ? 0.08 : p)); }

  // ---------- DOM ----------
  var gd3d = document.getElementById('view3d');
  var gdHist = document.getElementById('subHist');
  var gdTop = document.getElementById('subTop');
  var gdSide = document.getElementById('subSide');
  var selInfo = document.getElementById('selInfo');
  const panButton = document.getElementById('panMode');
  let panMode = false;

  var meta3d = [], metaHist = [], metaTop = [], metaSide = [];
  var view3d = window.CepheidView3D
    ? window.CepheidView3D.create(gd3d, {
        onStarClick: function (id) { stopPlayback(); focusStar(id); }
      })
    : null;

  function addTrace(list, meta, trace, ids, color, sizes, alpha) {
    meta.push({ ti: list.length, ids: ids, color: color, sizes: sizes, alpha: alpha });
    list.push(trace);
  }

  function build3dPayload(span) {
    var zspan = Math.max(2.2, S.dmax * 0.12);
    var sizeK = Math.min(1, Math.max(0.55, SIZE_BASE_SPAN / Math.max(20, span)));
    var outGroups = [];

    MODE_META.forEach(function (mm) {
      var idx = groups[mm.key].filter(function (i) { return visibleMain(i); });
      if (!idx.length) return;
      outGroups.push({
        key: mm.key, label: mm.label, color: mm.color, alpha: 1.0, fitPlane: true,
        ids: idx.map(function (i) { return mainIds[i]; }),
        sids: idx.map(function (i) { return M.sid[i]; }),
        xs: idx.map(function (i) { return ox(M.x[i]); }),
        ys: idx.map(function (i) { return M.y[i]; }),
        zs: idx.map(function (i) { return M.z[i]; }),
        ls: idx.map(function (i) { return M.l[i]; }),
        bs: idx.map(function (i) { return M.b[i]; }),
        ds: idx.map(function (i) { return Number(M.d[i].toFixed(3)); }),
        periods: idx.map(function (i) { return M.P[i]; }),
        Gs: idx.map(function (i) { return M.G[i]; }),
        amps: idx.map(function (i) { return M.amp[i]; }),
        notes: idx.map(function (i) { return M.colfill[i] ? '色指数：同模式中位补值（缺 BP/RP）' : ''; }),
        sizes: idx.map(function (i) { return mainSize[i] * sizeK; })
      });
    });

    if (S.showNear) {
      var nidx = [];
      for (var i = 0; i < N.d.length; i++) { if (visibleNear(i)) nidx.push(i); }
      if (nidx.length) {
        outGroups.push({
          key: 'near', label: '近距层 · 视差测距', color: NEAR_COLOR, alpha: 1.0, fitPlane: true,
          ids: nidx.map(function (k) { return nearIds[k]; }),
          sids: nidx.map(function (k) { return N.sid[k]; }),
          xs: nidx.map(function (k) { return ox(N.x[k]); }),
          ys: nidx.map(function (k) { return N.y[k]; }),
          zs: nidx.map(function (k) { return N.z[k]; }),
          ls: nidx.map(function (k) { return N.l[k]; }),
          bs: nidx.map(function (k) { return N.b[k]; }),
          ds: nidx.map(function (k) { return N.d[k]; }),
          periods: nidx.map(function (k) { return N.P[k]; }),
          Gs: nidx.map(function (k) { return N.G[k]; }),
          amps: nidx.map(function (k) { return N.amp[k]; }),
          notes: nidx.map(function () { return '视差测距'; }),
          sizes: nidx.map(function (k) { return (nearSize[k] + 0.6) * sizeK; })
        });
      }
    }

    if (S.showLow && lowIdx.length) {
      outGroups.push({
        key: 'low', label: '低可靠性 · >100 kpc（不受上限约束）', color: LOW_COLOR, alpha: 0.45, fitPlane: false,
        ids: lowIdx.map(function (i) { return mainIds[i]; }),
        sids: lowIdx.map(function (i) { return M.sid[i]; }),
        xs: lowIdx.map(function (i) { return ox(M.x[i]); }),
        ys: lowIdx.map(function (i) { return M.y[i]; }),
        zs: lowIdx.map(function (i) { return M.z[i]; }),
        ls: lowIdx.map(function (i) { return M.l[i]; }),
        bs: lowIdx.map(function (i) { return M.b[i]; }),
        ds: lowIdx.map(function (i) { return Number(M.d[i].toFixed(3)); }),
        periods: lowIdx.map(function (i) { return M.P[i]; }),
        Gs: lowIdx.map(function (i) { return M.G[i]; }),
        amps: lowIdx.map(function (i) { return M.amp[i]; }),
        notes: lowIdx.map(function () { return '超过 100 kpc'; }),
        sizes: lowIdx.map(function () { return 5.2 * sizeK; })
      });
    }

    var context = null;
    if (cut.enabled && el('contextStars').checked) {
      context = { x: [], y: [], z: [] };
      var layersList = S.showNear ? [M, N] : [M];
      layersList.forEach(function (layer) {
        layer.d.forEach(function (d, idx2) {
          var shown = layer.flag[idx2] === 'low' ? S.showLow : d <= S.dmax;
          if (shown && !inSlice(layer, idx2)) {
            context.x.push(ox(layer.x[idx2]));
            context.y.push(layer.y[idx2]);
            context.z.push(layer.z[idx2]);
          }
        });
      });
    }

    var trails = [];
    if (fraction > 0 && fraction < 1 && !cut.enabled) {
      for (var ti = 0; ti < M.d.length; ti += 18) {
        if (!visibleMain(ti)) continue;
        var sc = D.main.dg[ti] / D.main.d[ti];
        trails.push({
          x0: ox(D.main.x[ti] * sc), y0: D.main.y[ti] * sc, z0: D.main.z[ti] * sc,
          x1: ox(M.x[ti]), y1: M.y[ti], z1: M.z[ti]
        });
      }
    }

    return {
      span: span,
      zspan: zspan,
      origin: S.origin,
      zexag: S.zexag,
      cam: S.cam,
      groups: outGroups,
      slice: { enabled: cut.enabled, axis: cut.axis, center: cut.center, width: cut.width },
      context: context,
      trails: trails
    };
  }

  // ---------- 主视图 ----------
  function axis(title, range) {
    return {
      title: { text: title, font: { size: 10.5, color: '#93a3bd' } },
      range: range,
      gridcolor: '#1a2438',
      zerolinecolor: '#2b3a58',
      tickfont: { size: 9.5, color: '#7e8eab' },
      showbackground: false
    };
  }

  // 太阳 / 银心标注：场景注释只写名称，符号由 trace 的标记点本身提供
  // 位置随原点模式切换：银心原点时太阳在 +8.15、银心在 0
  function refAnnotations() {
    return [
      { x: oxSun(), y: 0, z: 0, text: '太阳', showarrow: false,
        xanchor: 'center', yanchor: 'bottom', font: { size: 13, color: '#ffd166', weight: 700 } },
      { x: oxGC(), y: 0, z: 0, text: '银心', showarrow: false,
        xanchor: 'center', yanchor: 'bottom', font: { size: 13, color: '#ff8fa3', weight: 700 } }
    ];
  }

  // z 轴纵横比。aspectratio 是「视觉」比例，与坐标轴取值区间无关，
  // 因此直接取 zexag 就是「Z 方向夸张 N 倍」的字面含义。
  // 旧实现乘的是 (zspan/span) ——默认 40 kpc 时约 0.11，于是
  // 勾选「Z 夸张 ×5」实际只有 0.56 倍，比关闭时（0.28）更接近 1，
  // 夸张效果被完全淹没；这是「点开看翘曲却看不到翘曲」的直接原因。
  // 上限 1.9 为经验值：再高会把 40 kpc 处正常的点云散布也一并拉长，
  // 盘面反而糊成竖条、翘曲与噪声分不开。
  function zRatio(span, zspan) {
    var base = Math.max(MIN_ZRATIO, Math.min(1.0, zspan / span));
    return Math.min(1.9, base * S.zexag);
  }

  function layout3d(span, resetCamera) {
    var zspan = Math.max(2.2, S.dmax * 0.12);
    var compact = gd3d.clientWidth < 540;
    var xTitle = S.origin === 'gc' ? 'X · 朝向太阳 / kpc' : 'X · 指向银心 / kpc';
    return {
      margin: { l: 0, r: 0, t: 4, b: 0 },
      paper_bgcolor: 'rgba(0,0,0,0)',
      showlegend: true,
      legend: { x: 0.01, y: 0.99, bgcolor: 'rgba(10,15,28,0.75)', bordercolor: '#1f2b44',
                borderwidth: 1, font: { size: 10.5, color: '#c8d4e6' }, itemsizing: 'constant' },
      font: { color: '#c8d4e6', size: 11 },
      hoverlabel: { bgcolor: '#0e1729', bordercolor: '#3a4d72', font: { color: '#e8eefb', size: 11.5 } },
      scene: {
        bgcolor: 'rgba(0,0,0,0)',
        xaxis: axis(compact ? 'X / kpc' : xTitle, [-span, span]),
        yaxis: axis(compact ? 'Y / kpc' : 'Y · l=90° 方向 / kpc', [-span, span]),
        zaxis: axis(compact ? 'Z / kpc' : 'Z · 北银极 / kpc', [-zspan, zspan]),
        aspectmode: 'manual',
        aspectratio: { x: 1, y: 1, z: zRatio(span, zspan) },
        // 筛选、切片重绘时保留手动旋转与缩放，切换原点或预设时重置。
        camera: resetCamera ? presetCamera(S.cam) : currentCamera(),
        annotations: refAnnotations(),
        dragmode: panMode ? 'pan' : 'orbit'
      }
    };
  }

  // 最小二乘拟合倾斜平面 z = a + b·x + c·y（作为盘面对中位面示意，不做厚度/边界实测）
  function fitPlane(pts) {
    var n = pts.length, sx = 0, sy = 0, sz = 0;
    pts.forEach(function (p) { sx += p[0]; sy += p[1]; sz += p[2]; });
    var xm = sx / n, ym = sy / n, zm = sz / n;
    var Sxx = 0, Syy = 0, Sxy = 0, Sxz = 0, Syz = 0;
    pts.forEach(function (p) {
      var dx = p[0] - xm, dy = p[1] - ym, dz = p[2] - zm;
      Sxx += dx * dx; Syy += dy * dy; Sxy += dx * dy; Sxz += dx * dz; Syz += dy * dz;
    });
    var det = Sxx * Syy - Sxy * Sxy, b = 0, c = 0;
    if (Math.abs(det) > 1e-9) {
      b = (Sxz * Syy - Sxy * Syz) / det;
      c = (Sxx * Syz - Sxy * Sxz) / det;
    }
    return { a: zm - b * xm - c * ym, b: b, c: c };
  }

  // 按单个点组生成拟合中位面 surface：规则网格评估平面，径向 p99 之外置空，颜色跟随该组点
  function groupSurface(pts, color, span, group) {
    if (pts.length < 20) return null;
    var pl = fitPlane(pts);
    var rr = pts.map(function (p) { return Math.hypot(p[0], p[1]); });
    rr.sort(function (u, v) { return u - v; });
    var rMax = rr[Math.floor((rr.length - 1) * 0.99)];
    var N = DISK_GRID, gx = [], gy = [], z = [];
    for (var i = 0; i <= N; i++) gx.push(-span + 2 * span * i / N);
    for (var j = 0; j <= N; j++) {
      gy.push(-span + 2 * span * j / N);
      var row = [];
      for (var i2 = 0; i2 <= N; i2++) {
        var x = gx[i2], y = gy[j];
        if (Math.hypot(x, y) > rMax * 1.08) row.push(null);
        else row.push(pl.a + pl.b * x + pl.c * y);
      }
      z.push(row);
    }
    return {
      type: 'surface', name: '中位面 · ' + color, legendgroup: group,
      x: gx, y: gy, z: z,
      colorscale: [[0, color], [1, color]],
      showscale: false, opacity: DISK_OPACITY,
      hoverinfo: 'skip', showlegend: false,
      contours: { x: { show: false }, y: { show: false }, z: { show: false } }
    };
  }

  function build3d(span) {
    var traces = [], meta = [];
    // 距离范围越大，点径按比例收紧，避免成片点云糊住太阳/银心标注（dmax=40 为基准，最大范围缩到 0.4 倍）
    var sizeK = Math.min(1, SIZE_BASE_SPAN / span);
    // 名称并入主卡，不用 <extra>：3D 的名称卡固定浅色半透明，暗色主题下会显得泛白
    var hover = '银经 l = %{customdata[0]}°<br>银纬 b = %{customdata[1]}°<br>' +
                '距离 d = %{customdata[2]} kpc<br>周期 P = %{customdata[3]} d<br>' +
                'G = %{customdata[4]} mag<br>光变幅度 = %{customdata[5]} mag<br>' +
                '<span style="color:#ffd166">%{customdata[6]}</span><br>' +
                '<span style="color:#93a3bd">%{fullData.name}</span>';

    MODE_META.forEach(function (mm) {
      var idx = groups[mm.key].filter(function (i) {
        return visibleMain(i);
      });
      if (!idx.length) return;
      var gpts = idx.map(function (i) { return [ox(M.x[i]), M.y[i], M.z[i]]; });
      var gsf = groupSurface(gpts, mm.color, span, mm.key);
      if (gsf) traces.push(gsf);
      var ids = idx.map(function (i) { return mainIds[i]; });
      var trace = {
        type: 'scatter3d', mode: 'markers', name: mm.label, legendgroup: mm.key,
        x: idx.map(function (i) { return ox(M.x[i]); }),
        y: idx.map(function (i) { return M.y[i]; }),
        z: idx.map(function (i) { return M.z[i]; }),
        customdata: idx.map(function (i) {
          return [M.l[i], M.b[i], Number(M.d[i].toFixed(3)), M.P[i], M.G[i], M.amp[i],
                  M.colfill[i] ? '色指数：同模式中位补值（缺 BP/RP）' : ''];
        }),
        marker: {
          size: idx.map(function (i) { return mainSize[i] * sizeK; }),
          color: ids.map(function (id) { return hexA(mm.color, POINT_ALPHA); }),
          opacity: 1,
          line: {
            width: idx.map(function (i) { return M.colfill[i] ? 1.2 : 0; }),
            color: idx.map(function (i) { return M.colfill[i] ? 'rgba(255,255,255,0.9)' : 'rgba(0,0,0,0)'; })
          }
        },
        hovertemplate: hover
      };
      addTrace(traces, meta, trace, ids, mm.color, idx.map(function (i) { return mainSize[i] * sizeK; }), POINT_ALPHA);
    });

    if (S.showNear) {
      var nidx = [];
      for (var i = 0; i < N.d.length; i++) { if (visibleNear(i)) nidx.push(i); }
      if (nidx.length) {
        var npts = nidx.map(function (k) { return [ox(N.x[k]), N.y[k], N.z[k]]; });
        var nsf = groupSurface(npts, NEAR_COLOR, span, 'near');
        if (nsf) traces.push(nsf);
        var nids = nidx.map(function (k) { return nearIds[k]; });
        var ntrace = {
          type: 'scatter3d', mode: 'markers', name: '近距层 · 视差测距', legendgroup: 'near',
          x: nidx.map(function (k) { return ox(N.x[k]); }),
          y: nidx.map(function (k) { return N.y[k]; }),
          z: nidx.map(function (k) { return N.z[k]; }),
          customdata: nidx.map(function (k) { return [N.l[k], N.b[k], N.d[k], N.P[k], N.G[k], N.amp[k], "视差测距"]; }),
          marker: {
            size: nidx.map(function (k) { return (nearSize[k] + NEAR_STYLE.sizeBoost) * sizeK; }),
            color: nids.map(function (id) { return hexA(NEAR_COLOR, NEAR_STYLE.alpha); }),
            symbol: NEAR_STYLE.symbol, opacity: 1,
            line: { color: hexA(NEAR_COLOR, 0.95), width: NEAR_STYLE.lineWidth }
          },
          hovertemplate: hover
        };
        addTrace(traces, meta, ntrace, nids, NEAR_COLOR,
                 nidx.map(function (k) { return (nearSize[k] + NEAR_STYLE.sizeBoost) * sizeK; }), NEAR_STYLE.alpha);
      }
    }

    if (S.showLow && lowIdx.length) {
      var lids = lowIdx.map(function (i) { return mainIds[i]; });
      var ltrace = {
        type: 'scatter3d', mode: 'markers', name: '低可靠性 · >100 kpc（不受上限约束）',
        x: lowIdx.map(function (i) { return ox(M.x[i]); }),
        y: lowIdx.map(function (i) { return M.y[i]; }),
        z: lowIdx.map(function (i) { return M.z[i]; }),
        customdata: lowIdx.map(function (i) { return [M.l[i], M.b[i], Number(M.d[i].toFixed(3)), M.P[i], M.G[i], M.amp[i], "超过 100 kpc"]; }),
        marker: { size: 2.2 * sizeK, color: lids.map(function (id) { return hexA(LOW_COLOR, 0.55); }), line: { width: 0 } },
        hovertemplate: hover
      };
      addTrace(traces, meta, ltrace, lids, LOW_COLOR, lowIdx.map(function () { return 2.2 * sizeK; }), 0.55);
    }

    // 参照点：太阳与银心（点只作定位，文字由 scene.annotations 置顶显示）
    var refSize = Math.max(3, 6 * sizeK);
    traces.push({
      type: 'scatter3d', mode: 'markers', name: '太阳',
      x: [oxSun()], y: [0], z: [0],
      marker: { size: refSize, color: '#ffd166', symbol: 'circle', line: { color: '#8a6d1f', width: 1 } },
      hovertemplate: (S.origin === 'gc' ? '太阳 · 银心距 = 8.15 kpc' : '太阳 · 坐标原点') + '<extra></extra>', showlegend: false
    });
    traces.push({
      type: 'scatter3d', mode: 'markers', name: '银心',
      x: [oxGC()], y: [0], z: [0],
      marker: { size: refSize, color: '#ff8fa3', symbol: 'x', line: { color: '#a8435a', width: 1 } },
      hovertemplate: (S.origin === 'gc' ? '银心 · 坐标原点' : '银心 · d = 8.15 kpc') + '<extra></extra>', showlegend: false
    });

    // 太阳—银心连线（沿 X 轴，帮助在银心原点下定位太阳）
    traces.push({
      type: 'scatter3d', mode: 'lines', name: '太阳—银心',
      x: [oxGC(), oxSun()], y: [0, 0], z: [0, 0],
      line: { color: 'rgba(150,170,210,0.45)', width: 2, dash: 'longdash' },
      hoverinfo: 'skip', showlegend: false
    });

    // 太阳轨道参考圈：圆心为银心、半径 = 太阳—银心距
    var circle = { x: [], y: [], z: [] };
    for (var t = 0; t <= 360; t += 4) {
      var rad = t * Math.PI / 180;
      circle.x.push(oxGC() + GC_KPC * Math.cos(rad));
      circle.y.push(GC_KPC * Math.sin(rad));
      circle.z.push(0);
    }
    traces.push({
      type: 'scatter3d', mode: 'lines', name: 'R = 8.15 kpc 参考圈',
      x: circle.x, y: circle.y, z: circle.z,
      line: { color: 'rgba(120,150,200,0.35)', width: 1.5, dash: 'dot' },
      hoverinfo: 'skip', showlegend: false
    });

    return { traces: traces, meta: meta };
  }

  // ---------- 副图：距离分布 ----------
  function buildHist() {
    var traces = [], meta = [];
    var nb = Math.max(6, Math.round(S.dmax / BIN));
    var edges = [];
    for (var k = 0; k <= nb; k++) edges.push(k * BIN);

    var mainBins = [], nearBins = [];
    for (k = 0; k < nb; k++) { mainBins.push([]); nearBins.push([]); }
    for (var i = 0; i < M.d.length; i++) {
      if (!visibleMain(i)) continue;
      var b = Math.min(nb - 1, Math.floor(M.d[i] / BIN));
      if (b >= 0 && b < nb) mainBins[b].push(mainIds[i]);
    }
    for (var j = 0; j < N.d.length; j++) {
      if (!visibleNear(j)) continue;
      b = Math.min(nb - 1, Math.floor(N.d[j] / BIN));
      if (b >= 0 && b < nb) nearBins[b].push(nearIds[j]);
    }

    var centers = [];
    for (k = 0; k < nb; k++) centers.push((k + 0.5) * BIN);

    traces.push({
      type: 'bar', name: '主层 · 三模式合计', x: centers,
      y: mainBins.map(function (v) { return v.length; }),
      width: BIN * 0.42,
      marker: { color: hexA('#4a86e8', 0.7), line: { width: 0 } },
      hovertemplate: '%{x:.1f} kpc 区间<br>%{y} 颗<extra>主层 · 三模式合计</extra>'
    });
    meta.push({ ti: 0, ids: mainBins, color: '#4a86e8', alpha: 0.7, sizes: null });

    if (S.showNear) {
      traces.push({
        type: 'bar', name: '近距层 · 视差测距', x: centers,
        y: nearBins.map(function (v) { return v.length; }),
        width: BIN * 0.42,
        marker: { color: hexA(NEAR_COLOR, 0.85), line: { width: 0 } },
        hovertemplate: '%{x:.1f} kpc 区间<br>%{y} 颗<extra>近距层 · 视差测距</extra>'
      });
      meta.push({ ti: 1, ids: nearBins, color: NEAR_COLOR, alpha: 0.85, sizes: null });
    }

    return {
      traces: traces, meta: meta,
      layout: {
        margin: { l: 44, r: 10, t: 8, b: 34 },
        paper_bgcolor: 'rgba(0,0,0,0)', plot_bgcolor: 'rgba(0,0,0,0)',
        font: { size: 10, color: '#93a3bd' },
        barmode: 'group', bargap: 0.15,
        xaxis: { title: { text: '距离 / kpc', font: { size: 10 } }, range: [0, S.dmax],
                 gridcolor: '#1a2438', zerolinecolor: '#2b3a58' },
        yaxis: { title: { text: '恒星数', font: { size: 10 } }, gridcolor: '#1a2438', zerolinecolor: '#2b3a58' },
        dragmode: 'select', selectdirection: 'any',
        hoverlabel: { bgcolor: '#0e1729', bordercolor: '#3a4d72', font: { color: '#e8eefb', size: 11 } },
        // 副图补图例：柱色对应哪一层，不再靠猜
        showlegend: true,
        legend: { x: 0.99, y: 0.99, xanchor: 'right', yanchor: 'top',
                  bgcolor: 'rgba(10,15,28,0.78)', bordercolor: '#1f2b44', borderwidth: 1,
                  font: { size: 9, color: '#c8d4e6' }, itemsizing: 'constant' }
      }
    };
  }

  // ---------- 副图：俯视 / 侧视 ----------
  function buildTop(span) {
    var traces = [], meta = [];
    MODE_META.forEach(function (mm) {
      var idx = groups[mm.key].filter(function (i) { return visibleMain(i); });
      if (!idx.length) return;
      var ids = idx.map(function (i) { return mainIds[i]; });
      var sizes = idx.map(function (i) { return sizeSub(M.amp[i]); });
      addTrace(traces, meta, {
        type: 'scattergl', mode: 'markers', name: mm.label,
        x: idx.map(function (i) { return ox(M.x[i]); }),
        y: idx.map(function (i) { return M.y[i]; }),
        marker: { size: sizes, color: ids.map(function (id) { return hexA(mm.color, 0.6); }),
                  line: {
                    width: idx.map(function (i) { return M.colfill[i] ? 1 : 0; }),
                    color: idx.map(function (i) { return M.colfill[i] ? 'rgba(255,255,255,0.85)' : 'rgba(0,0,0,0)'; })
                  } },
        hovertemplate: 'X = %{x:.2f} kpc<br>Y = %{y:.2f} kpc<extra>' + mm.label + '</extra>'
      }, ids, mm.color, sizes, 0.6);
    });
    if (S.showNear) {
      var nidx = [];
      for (var k = 0; k < N.d.length; k++) { if (visibleNear(k)) nidx.push(k); }
      var nids = nidx.map(function (k) { return nearIds[k]; });
      var nsizes = nidx.map(function (k) { return sizeSub(N.amp[k]); });
      addTrace(traces, meta, {
        type: 'scattergl', mode: 'markers', name: '近距层',
        x: nidx.map(function (k) { return ox(N.x[k]); }),
        y: nidx.map(function (k) { return N.y[k]; }),
        marker: { size: nsizes, color: nids.map(function (id) { return hexA(NEAR_COLOR, NEAR_STYLE.alpha); }),
                  symbol: NEAR_STYLE.symbol, line: { color: hexA(NEAR_COLOR, 0.95), width: NEAR_STYLE.lineWidth } },
        hovertemplate: 'X = %{x:.2f} kpc<br>Y = %{y:.2f} kpc<extra>近距层</extra>'
      }, nids, NEAR_COLOR, nsizes, NEAR_STYLE.alpha);
    }
    return {
      traces: traces, meta: meta,
      layout: baseCartesian(S.origin === 'gc' ? 'X · 朝向太阳 / kpc' : 'X / kpc', 'Y / kpc', [-span, span], [-span, span])
    };
  }

  function buildSide() {
    var traces = [], meta = [];
    var zspan = Math.max(2.2, S.dmax * 0.12);
    // R 轴单独取跨度：银心距的分布与 3D 场景 span 不同口径（太阳模式下 R 最大可到 dmax + 8.15）
    var rarr = [];
    for (var ri = 0; ri < M.sid.length; ri++) {
      if (visibleMain(ri)) rarr.push(mainRgc[ri]);
    }
    if (S.showNear) {
      for (var rk = 0; rk < N.sid.length; rk++) { if (visibleNear(rk)) rarr.push(nearRgc[rk]); }
    }
    rarr.sort(function (a, b) { return a - b; });
    var span = rarr.length ? Math.max(12, rarr[Math.floor((rarr.length - 1) * 0.99)] * 1.08) : 12;
    MODE_META.forEach(function (mm) {
      var idx = groups[mm.key].filter(function (i) { return visibleMain(i); });
      if (!idx.length) return;
      var ids = idx.map(function (i) { return mainIds[i]; });
      var sizes = idx.map(function (i) { return sizeSub(M.amp[i]); });
      addTrace(traces, meta, {
        type: 'scattergl', mode: 'markers', name: mm.label,
        x: idx.map(function (i) { return mainRgc[i]; }),
        y: idx.map(function (i) { return M.z[i]; }),
        marker: { size: sizes, color: ids.map(function (id) { return hexA(mm.color, 0.6); }),
                  line: {
                    width: idx.map(function (i) { return M.colfill[i] ? 1 : 0; }),
                    color: idx.map(function (i) { return M.colfill[i] ? 'rgba(255,255,255,0.85)' : 'rgba(0,0,0,0)'; })
                  } },
        hovertemplate: 'R = %{x:.2f} kpc<br>Z = %{y:.2f} kpc<extra>' + mm.label + '</extra>'
      }, ids, mm.color, sizes, 0.6);
    });
    if (S.showNear) {
      var nidx = [];
      for (var k = 0; k < N.d.length; k++) { if (visibleNear(k)) nidx.push(k); }
      var nids = nidx.map(function (k) { return nearIds[k]; });
      var nsizes = nidx.map(function (k) { return sizeSub(N.amp[k]); });
      addTrace(traces, meta, {
        type: 'scattergl', mode: 'markers', name: '近距层',
        x: nidx.map(function (k) { return nearRgc[k]; }),
        y: nidx.map(function (k) { return N.z[k]; }),
        marker: { size: nsizes, color: nids.map(function (id) { return hexA(NEAR_COLOR, NEAR_STYLE.alpha); }),
                  symbol: NEAR_STYLE.symbol, line: { color: hexA(NEAR_COLOR, 0.95), width: NEAR_STYLE.lineWidth } },
        hovertemplate: 'R = %{x:.2f} kpc<br>Z = %{y:.2f} kpc<extra>近距层</extra>'
      }, nids, NEAR_COLOR, nsizes, NEAR_STYLE.alpha);
    }
    return {
      traces: traces, meta: meta,
      layout: baseCartesian('银心距 R / kpc', 'Z / kpc', [0, span], [-zspan, zspan])
    };
  }

  function baseCartesian(xt, yt, xr, yr) {
    return {
      margin: { l: 44, r: 10, t: 8, b: 34 },
      paper_bgcolor: 'rgba(0,0,0,0)', plot_bgcolor: 'rgba(0,0,0,0)',
      font: { size: 10, color: '#93a3bd' },
      xaxis: { title: { text: xt, font: { size: 10 } }, range: xr, gridcolor: '#1a2438', zerolinecolor: '#3a4d72' },
      yaxis: { title: { text: yt, font: { size: 10 } }, range: yr, gridcolor: '#1a2438', zerolinecolor: '#3a4d72' },
      dragmode: 'select', selectdirection: 'any',
      hoverlabel: { bgcolor: '#0e1729', bordercolor: '#3a4d72', font: { color: '#e8eefb', size: 11 } },
      showlegend: false
    };
  }

  var CONF = { responsive: true, displayModeBar: false, doubleClick: 'reset' };

  // 重绘前清掉 3D 上的 hover 卡片：否则切换距离上限/图层后，卡片会停在画面上显示旧数值
  // Plotly 没有公开的 3D unhover 接口，这里直接移除场景里的卡片节点；下次 hover 时 Plotly 会自行重建
  function clearHover3d() {
    try {
      var card = gd3d.querySelector('g.hovertext');
      if (card && card.parentNode) card.parentNode.removeChild(card);
    } catch (e) { /* 忽略 */ }
  }

  // 数据降级提示：某一层缺失时页面仍可用，但要让用户知道图为什么是空的
  function warnIfDegraded() {
    var msgs = [];
    if (!(M.sid && M.sid.length)) msgs.push('主层数据缺失');
    if (!(N.sid && N.sid.length)) msgs.push('近距层数据缺失');
    if (!msgs.length) return;
    var hint = document.querySelector('.main3d .hint');
    if (hint) hint.textContent = '⚠ ' + msgs.join('；') + ' · 其余视图与联动仍可用';
    console.warn('[cepheid] 数据降级：' + msgs.join('；'));
  }

  function renderAll(resetCamera = false) {
    clearHover3d();
    const span = sceneSpan();
    updateSlice(span);
    if (view3d) {
      view3d.update(build3dPayload(span), resetCamera);
    } else {
      var b3 = build3d(span);
      addOverlays(b3.traces, span);
      meta3d = b3.meta;
      Plotly.react(gd3d, b3.traces, layout3d(span, resetCamera), CONF);
    }

    var bH = buildHist();
    metaHist = bH.meta;
    Plotly.react(gdHist, bH.traces, bH.layout, CONF);

    var bT = buildTop(span);
    metaTop = bT.meta;
    Plotly.react(gdTop, bT.traces, bT.layout, CONF);

    var bS = buildSide();
    metaSide = bS.meta;
    Plotly.react(gdSide, bS.traces, bS.layout, CONF);

    if (S.sel) highlight();
    else {
      if (view3d) view3d.setSelection(null);
      selInfo.textContent = "未选择";
      selInfo.classList.remove("on");
    }
    clearHover3d();
  }

  function applyMeta(gd, meta) {
    if (!meta || !meta.length) return;
    var idxs = meta.map(function (m) { return m.ti; });
    var colors = meta.map(function (m) {
      return m.ids.map(function (unit) {
        // 普通副图 unit 是单个恒星 id；直方图 unit 是一个分箱内的 id 列表，任一被选中即保留高亮
        var on;
        if (!S.sel) on = true;
        else if (Array.isArray(unit)) on = unit.some(function (id) { return S.sel.has(id); });
        else on = S.sel.has(unit);
        if (gd === gd3d && S.sel) return on ? '#ffdb83' : '#29425d';
        return hexA(m.color, on ? m.alpha : 0.06);
      });
    });
    const changes = { 'marker.color': colors };
    if (gd === gd3d) {
      changes['marker.size'] = meta.map(m => m.ids.map((id, i) =>
        S.sel?.size === 1 && S.sel.has(id) ? 12 : m.sizes[i]));
    }
    Plotly.restyle(gd, changes, idxs);
  }

  function highlight() {
    if (view3d) view3d.setSelection(S.sel);
    else applyMeta(gd3d, meta3d);
    applyMeta(gdTop, metaTop);
    applyMeta(gdSide, metaSide);
    applyMeta(gdHist, metaHist);

    selInfo.textContent = S.sel
      ? '已选中 ' + S.sel.size + ' 颗（其余淡出）'
      : '未选择';
    selInfo.className = S.sel ? 'on' : '';
  }

  // ---------- 联动：副图刷选（按住 Shift 时与已有选择取并集） ----------
  function bindSelect(gd, getMeta) {
    var shiftDown = false;
    gd.addEventListener('mousedown', function (e) { shiftDown = e.shiftKey; });

    gd.on('plotly_selected', function (ev) {
      if (!ev?.points) return;
      stopPlayback();
      closeArchive();
      var meta = getMeta();
      var baseN = (shiftDown && S.sel) ? S.sel.size : 0;
      var set = baseN ? new Set(S.sel) : new Set();
      (ev.points || []).forEach(function (p) {
        var m = meta[p.curveNumber];
        if (!m) return;
        var v = m.ids[p.pointNumber];
        if (Array.isArray(v)) { v.forEach(function (id) { set.add(id); }); }
        else if (v) { set.add(v); }
      });
      S.sel = set.size ? set : null;
      shiftDown = false;
      highlight();
    });
    gd.on('plotly_deselect', function () {
      // Shift 框选落空时保留原有选择，便于连续叠加
      if (shiftDown && S.sel) { shiftDown = false; return; }
      shiftDown = false;
      closeArchive();
      S.sel = null;
      highlight();
    });
  }

  // 柱状图只从当前显示的系列中选星，Shift 追加到已有选择。
  // 只依赖公开信息：绘制区矩形（.bglayer rect.bg）与轴范围（gd.layout.xaxis.range），不再读 _fullLayout / p2l 这类私有接口
  function bindHistClick() {
    var down = null;
    gdHist.addEventListener('mousedown', function (e) { down = { x: e.clientX, y: e.clientY }; });
    gdHist.addEventListener('click', function (e) {
      var d = down; down = null;   // 每次点击都复位，避免非 mousedown 触发的 click 用上旧的按下点
      if (d && (Math.abs(e.clientX - d.x) + Math.abs(e.clientY - d.y)) > 6) return; // 拖动框选不按点击处理
      // 点图例切换图层时不要误触发柱体筛选（图例叠在绘图区右上角）
      if (e.target && e.target.closest && e.target.closest('.legend')) return;
      if (!metaHist || !metaHist[0]) return;
      var bg = gdHist.querySelector('.bglayer rect.bg');   // 子图绘制区矩形（图例自带 bg，需限定在 bglayer 内）
      if (!bg) return;
      var br = bg.getBoundingClientRect();
      if (e.clientX < br.left || e.clientX > br.right || e.clientY < br.top - 8 || e.clientY > br.bottom) return;
      var xr = (gdHist.layout && gdHist.layout.xaxis && gdHist.layout.xaxis.range) || [0, S.dmax];
      var dval = xr[0] + (e.clientX - br.left) / br.width * (xr[1] - xr[0]);
      var b = Math.floor(dval / BIN);
      if (b < 0 || b >= metaHist[0].ids.length) return;
      stopPlayback();
      closeArchive();
      var set = e.shiftKey && S.sel ? new Set(S.sel) : new Set();
      metaHist.forEach(function (m) {
        const visible = gdHist.data[m.ti].visible;
        if (visible === false || visible === 'legendonly') return;
        var v = m.ids[b];
        if (Array.isArray(v)) v.forEach(function (id) { set.add(id); });
      });
      S.sel = set.size ? set : null;
      highlight();
    });
  }

  // 事件绑定须在 Plotly 首次绘制之后（gd.on 由 Plotly 挂载），见文件末尾。
  // ---------- 控件 ----------
  var dmaxEl = document.getElementById('dmax');
  var dmaxVal = document.getElementById('dmaxVal');
  var timer = null;

  dmaxEl.addEventListener('input', function () {
    S.dmax = Number(dmaxEl.value);
    dmaxVal.textContent = S.dmax + ' kpc';
    clearTimeout(timer);
    timer = setTimeout(function () { S.sel = null; renderAll(); }, 180);
  });

  document.getElementById('showNear').addEventListener('change', function (e) {
    S.showNear = e.target.checked;
    S.sel = null; renderAll();
  });
  document.getElementById('showLow').addEventListener('change', function (e) {
    S.showLow = e.target.checked;
    S.sel = null; renderAll();
  });
  document.getElementById('zexag').addEventListener('change', function (e) {
    S.zexag = e.target.checked ? 5 : 1;
    if (view3d) {
      view3d.setZExag(S.zexag);
      return;
    }
    var span = sceneSpan();
    var zspan = Math.max(2.2, S.dmax * 0.12);
    Plotly.relayout(gd3d, { 'scene.aspectratio.z': zRatio(span, zspan) });
  });

  // 原点切换：银心（默认）/ 太阳。改动涉及坐标、span、相机、标注与俯视副图，整体重绘
  document.getElementById('originGC').addEventListener('change', function (e) {
    S.origin = e.target.checked ? 'gc' : 'sun';
    S.sel = null;
    var capB = document.querySelector('.main3d .cap b');
    var capS = document.querySelector('.main3d .cap span');
    if (capB) {
      capB.textContent = S.origin === 'gc'
        ? '主视图 · 银道直角坐标（银心为原点）'
        : '主视图 · 银道直角坐标（太阳为原点）';
    }
    if (capS) {
      // 只写 X 和 Z 会让读者以为 X 指向银心、Z 朝太阳，必须把三个方向写全
      capS.textContent = S.origin === 'gc'
        ? 'X 朝向太阳 · Y 朝 l=90° · Z 指向北银极'
        : 'X 指向银心 · Y 朝 l=90° · Z 指向北银极';
    }
    var topCap = document.getElementById('topOrigin');
    if (topCap) {
      topCap.textContent = S.origin === 'gc' ? '银心为原点 · 框选筛选' : '太阳为原点 · 框选筛选';
    }
    renderAll(true);
  });

  function cameraEye(kind) {
    var eye = CAM[kind].eye;
    // 窄屏为斜视图两侧的坐标标签预留空间。
    if (kind !== 'oblique' || gd3d.clientWidth >= 540) return eye;
    return { x: eye.x * 1.48, y: eye.y * 1.48, z: eye.z * 1.48 };
  }

  function presetCamera(kind) {
    return { eye: { ...cameraEye(kind) }, up: { ...CAM[kind].up }, center: { x: 0, y: 0, z: 0 } };
  }

  function currentCamera() {
    // 鼠标松开后，WebGL 的相机可能先于 layout 完成更新。
    const scene = gd3d._fullLayout?.scene?._scene;
    return scene?.getCamera?.() ?? gd3d.layout?.scene?.camera ?? presetCamera(S.cam);
  }

  function setCam(kind) {
    S.cam = kind;
    ['camOblique', 'camTop', 'camWarp', 'camSide'].forEach(function (id) {
      document.getElementById(id).classList.remove('active');
    });
    document.getElementById('cam' + kind.charAt(0).toUpperCase() + kind.slice(1)).classList.add('active');
    if (view3d) view3d.setCamera(kind);
    else Plotly.relayout(gd3d, { 'scene.camera': presetCamera(kind) });
  }
  document.getElementById('camOblique').addEventListener('click', function () { setCam('oblique'); });
  document.getElementById('camTop').addEventListener('click', function () { setCam('top'); });
  document.getElementById('camWarp').addEventListener('click', function () { setCam('warp'); });
  document.getElementById('camSide').addEventListener('click', function () { setCam('side'); });
  panButton.addEventListener('click', function () {
    panMode = !panMode;
    if (view3d) view3d.setPanMode(panMode);
    else Plotly.relayout(gd3d, { 'scene.dragmode': panMode ? 'pan' : 'orbit', 'scene.camera': currentCamera() });
    panButton.setAttribute('aria-pressed', String(panMode));
    panButton.classList.toggle('active', panMode);
    document.getElementById('dragHint').textContent = panMode ? '拖动平移' : '拖动旋转';
  });

  document.getElementById('clearSel').addEventListener('click', function () {
    S.sel = null;
    renderAll();
  });

  // footer 里的距离口径数字来自 meta：低可靠层颗数、等效 A_G 与样本计数会随管线变化
  (function syncFooterStats() {
    var red = DMETA.reddening;
    var fill = function (id, v) { var el = document.getElementById(id); if (el && v !== undefined) el.textContent = v; };
    if (red) {
      fill('lowN', red.low_after);
      fill('lowBefore', red.low_before);
      fill('agN', red.ag_median !== undefined ? red.ag_median.toFixed(2) : undefined);
    }
    fill('nMain', DMETA.n_main);
    fill('nNear', DMETA.n_near);
    fill('nMainF', DMETA.n_main);
    fill('nNearF', DMETA.n_near);
  })();

  // 只更新显示层副本，目录数组始终保留原始精度。
  const el = id => document.getElementById(id);
  const cut = { enabled: false, axis: 'X', center: 0, width: 4 };
  let fraction = 1;
  let selectedStar = null;
  let available = [];
  let playing = false;
  let touring = false;
  let paused = false;
  let elapsed = 0;
  let chapter = -1;
  let lastTime = 0;
  let pendingFrame = 0;

  function median(values) {
    const a = [...values].sort((a, b) => a - b);
    const middle = Math.floor(a.length / 2);
    return a.length % 2 ? a[middle] : (a[middle - 1] + a[middle]) / 2;
  }

  function inSlice(layer, i) {
    if (!cut.enabled) return true;
    const value = cut.axis === 'X' ? ox(layer.x[i]) : layer[cut.axis.toLowerCase()][i];
    return Math.abs(value - cut.center) <= cut.width / 2;
  }

  function visibleMain(i) {
    return M.d[i] <= S.dmax && M.flag[i] === 'ok' && inSlice(M, i);
  }

  function visibleNear(i) {
    return S.showNear && N.d[i] <= S.dmax && inSlice(N, i);
  }

  function updateDistances(percent) {
    fraction = percent / 100;
    el('blend').value = percent;
    el('percent').textContent = percent + '%';
    el('blendNote').textContent = fraction === 1 ? '主层已改正 · 近距层采用视差距离'
      : fraction === 0 ? '主层采用未改正的 G 波段距离' : '两套测距结果间的插值，表示估计变化，非恒星运动';
    const raw = D.main;
    if (!raw?.dg || !raw?.d) return;
    M.d = raw.d.map((d, i) => fraction === 1 ? d : raw.dg[i] + (d - raw.dg[i]) * fraction);
    for (const key of ['x', 'y', 'z']) {
      M[key] = raw[key].map((v, i) => v * (M.d[i] / raw.d[i]));
    }
    M.flag = M.d.map(d => d > 100 ? 'low' : 'ok');
    mainRgc = M.x.map((x, i) => Math.hypot(x - GC_KPC, M.y[i]));
    el('median').textContent = median(M.d).toFixed(2);
    el('far').textContent = M.d.filter(d => d > 100).length;
  }

  function updateSlice(span) {
    el('sectionTools').hidden = !cut.enabled;
    el('cut').setAttribute('aria-expanded', String(cut.enabled));
    el('cut').classList.toggle('active', cut.enabled);
    const limit = cut.axis === 'Z' ? Math.max(2.2, S.dmax * 0.12) : span;
    const position = el('position');
    position.max = Math.floor(limit * 10) / 10;
    position.min = -Number(position.max);
    position.value = cut.center;
    cut.center = Number(position.value);
    el('axis').value = cut.axis;
    el('widthKpc').value = cut.width;
    el('posValue').textContent = cut.center.toFixed(1) + ' kpc';
    el('widthValue').textContent = cut.width.toFixed(1) + ' kpc';
    lowIdx = [];
    M.flag.forEach((flag, i) => {
      if (flag === 'low' && inSlice(M, i)) lowIdx.push(i);
    });
    available = mainIds.filter((id, i) => visibleMain(i)).concat(nearIds.filter((id, i) => visibleNear(i)));
    if (S.showLow) available.push(...lowIdx.map(i => mainIds[i]));
    el('inspect').disabled = !available.length;
    if (cut.enabled) {
      const heights = available.map(id => (id[0] === 'm' ? M : N).z[Number(id.slice(1))]);
      const mid = median(heights);
      const mad = median(heights.map(z => Math.abs(z - mid)));
      el('sliceStats').textContent = heights.length
        ? heights.length + ' 颗 · Z 中位 ' + (Math.abs(mid) < .005 ? 0 : mid).toFixed(2) + ' kpc · 中位绝对偏差 ' + mad.toFixed(2) + ' kpc'
        : '切片内暂无样本，试试增加厚度';
    }
    if (selectedStar) closeArchive();
  }

  function addOverlays(traces, r) {
    if (cut.enabled) {
      const z = Math.max(2.2, S.dmax * 0.12);
      const limits = { X: r, Y: r, Z: z };
      const axes = Object.keys(limits).filter(key => key !== cut.axis);
      const plane = { type: 'mesh3d', color: '#5eead4', opacity: 0.17,
        i: [0, 0], j: [1, 2], k: [2, 3], hoverinfo: 'skip', showlegend: false };
      plane[cut.axis.toLowerCase()] = Array(4).fill(cut.center);
      plane[axes[0].toLowerCase()] = [-1, 1, 1, -1].map(v => v * limits[axes[0]]);
      plane[axes[1].toLowerCase()] = [-1, -1, 1, 1].map(v => v * limits[axes[1]]);
      traces.push(plane);
      if (el('contextStars').checked) {
        const context = {type: 'scatter3d', mode: 'markers', x: [], y: [], z: [],
          marker: {size: 1.5, color: '#3c536f'}, showlegend: false, hoverinfo: 'skip'};
        for (const layer of S.showNear ? [M, N] : [M]) {
          layer.d.forEach((d, i) => {
            const shown = layer.flag[i] === 'low' ? S.showLow : d <= S.dmax;
            if (shown && !inSlice(layer, i)) {
              context.x.push(ox(layer.x[i]));
              context.y.push(layer.y[i]);
              context.z.push(layer.z[i]);
            }
          });
        }
        traces.push(context);
      }
    }
    if (fraction > 0 && fraction < 1 && !cut.enabled) {
      const trail = { type: 'scatter3d', mode: 'lines', x: [], y: [], z: [],
        line: {color: 'rgba(117,218,255,.32)', width: 1.5}, hoverinfo: 'skip', showlegend: false };
      for (let i = 0; i < M.d.length; i += 24) {
        if (!visibleMain(i)) continue;
        const scale = D.main.dg[i] / D.main.d[i];
        trail.x.push(ox(D.main.x[i] * scale), ox(M.x[i]), null);
        trail.y.push(D.main.y[i] * scale, M.y[i], null);
        trail.z.push(D.main.z[i] * scale, M.z[i], null);
      }
      traces.push(trail);
    }
  }

  function closeArchive() {
    selectedStar = null;
    el('archive').hidden = true;
  }

  function showArchive(id) {
    if (!id) return;
    selectedStar = id;
    const i = Number(id.slice(1));
    const main = id[0] === 'm';
    const layer = main ? M : N;
    const mode = MODE_META.find(item => item.key === layer.mode[i]);
    el('archive').hidden = false;
    el('source').textContent = layer.sid[i];
    const orb = el('orb');
    orb.style.animationDuration = Math.max(.6, Math.min(6, layer.P[i] / 2)) + 's';
    orb.style.setProperty('--peak', String(1 + Math.min(.18, layer.amp[i] / 5)));
    el('starKind').textContent = main ? mode.label + (layer.colfill[i] ? ' · 色指数补值' : '') : '近距层 · 视差测距';
    const facts = [
      ['周期', layer.P[i] + ' 天'], ['光变幅度', layer.amp[i] + ' mag'],
      ['银经', layer.l[i] + '°'], ['银纬', layer.b[i] + '°'],
      ['G 星等', layer.G[i] + ' mag'], ['当前距离', layer.d[i].toFixed(2) + ' kpc']
    ];
    if (main) facts.push(['改正前', D.main.dg[i] + ' kpc'], ['改正后', D.main.d[i] + ' kpc']);
    el('facts').replaceChildren();
    for (const [name, value] of facts) {
      const item = document.createElement('div');
      const term = document.createElement('dt');
      const number = document.createElement('dd');
      term.textContent = name;
      number.textContent = value;
      item.append(term, number);
      el('facts').append(item);
    }
    el('laboratory').href = 'relation.html?layer=' + (main ? 'main' : 'near') + '&sid=' + layer.sid[i];
    const ctx = el('pulse').getContext('2d');
    ctx.clearRect(0, 0, 600, 206);
    ctx.font = '20px system-ui';
    ctx.fillStyle = '#adc4e2';
    ctx.strokeStyle = '#29415b';
    for (const y of [35, 95, 155]) {

      ctx.beginPath(); ctx.moveTo(64, y); ctx.lineTo(580, y); ctx.stroke();
    }
    const flux = t => 10 ** (-0.2 * layer.amp[i] * Math.cos(2 * Math.PI * t));
    const range = flux(.5) - flux(0) || 1;
    ctx.fillText(flux(.5).toFixed(2), 4, 41);
    ctx.fillText(flux(0).toFixed(2), 4, 161);
    ctx.fillText('0', 60, 193); ctx.fillText('0.5', 305, 193); ctx.fillText('1', 570, 193);
    ctx.beginPath();
    for (let j = 0; j <= 160; j++) {
      ctx.lineTo(64 + 516 * j / 160, 155 - 120 * (flux(j / 160) - flux(0)) / range);
    }
    ctx.lineWidth = 4; ctx.strokeStyle = '#61e4cf'; ctx.stroke();
    ctx.lineWidth = 1;
  }

  function focusStar(id) {
    if (!id) return;
    showArchive(id);
    S.sel = new Set([id]);
    highlight();
  }

  function refresh() {
    clearTimeout(timer);
    S.sel = null;
    renderAll();
  }

  // 六幕共享同一套筛选、视角和档案控件。
  const scenes = [
    '周光关系 · 同一脉动模式下，造父变星的周期越长，通常本身越亮。',
    '改正 · 尘埃使星光变暗、变红。利用颜色修正消光，观察距离估计的变化。',
    '测距 · 比较本征亮度与改正后的观测亮度，推算每颗星的距离。',
    '启程 · 将每颗星的方向和距离合在一起，从太阳出发建立三维星图。',
    '俯瞰 · 从上方观察星群分布，再沿盘面观察高度起伏。',
    '穿越 · 沿 X 轴移动切片，对比片内恒星的高度分布。'
  ];
  // 第一幕和第三幕必须追踪同一颗星，即使用户把距离上限降到了 10 kpc。
  function storyExample() {
    const fits = i => D.main.d[i] <= S.dmax && D.main.dg?.[i] <= S.dmax;
    const preferred = M.sid.indexOf('4316782057716383232');
    if (preferred >= 0 && fits(preferred)) return mainIds[preferred];
    return mainIds.find((id, i) => fits(i));
  }

  function storyAt(time) {
    const next = Math.min(5, Math.floor(time / 10));
    const phase = (time - next * 10) / 10;
    const changed = next !== chapter;
    chapter = next;
    el('progress').value = time;
    el('narration').textContent = (next + 1) + ' / 6　' + scenes[next];
    const pct = [0, Math.round(100 * phase), 100, 100, 100, 100][next];
    const camera = next === 4 ? (phase < .5 ? 'top' : 'warp') : 'oblique';
    if (changed || pct !== Number(el('blend').value) || next === 5) {
      closeArchive();
      cut.enabled = next === 5;
      if (cut.enabled) Object.assign(cut, {axis: 'X', center: -8 + 16 * phase, width: 4});
      updateDistances(pct);
      refresh();
      if (next === 0 || next === 2) {
        focusStar(storyExample() || available[0]);
      }
    }
    if (changed || camera !== S.cam) setCam(camera);
  }

  function stopPlayback() {
    touring = playing = paused = false;
    cancelAnimationFrame(pendingFrame);
    el('story').hidden = true;
    el('tour').textContent = '▶ 故事导览';
    el('playBlend').textContent = '播放改正';
  }

  function tick(now) {
    if (!touring && !playing) return;
    if (!paused && now - lastTime >= 110) {
      elapsed += (now - lastTime) / 1000;
      lastTime = now;
      if (touring) storyAt(Math.min(60, elapsed));
      else {
        updateDistances(Math.min(100, Math.round(100 * elapsed / 8)));
        refresh();
      }
      if (elapsed >= (touring ? 60 : 8)) return stopPlayback();
    }
    pendingFrame = requestAnimationFrame(tick);
  }

  function bindExplorer() {
    for (const [plot, metadata] of [[gd3d, () => meta3d], [gdTop, () => metaTop], [gdSide, () => metaSide]]) {
      // Plotly 在二维框选模式下会将单击解释为空选区，按屏幕距离拾取最近星点。
      if (plot !== gd3d) {
        let start;
        plot.addEventListener('pointerdown', event => { start = [event.clientX, event.clientY]; });
        plot.addEventListener('click', event => {
          if (!start || Math.hypot(event.clientX - start[0], event.clientY - start[1]) > 4) return;
          const rect = plot.getBoundingClientRect();
          const {xaxis, yaxis} = plot._fullLayout;
          const x = event.clientX - rect.left - xaxis._offset;
          const y = event.clientY - rect.top - yaxis._offset;
          if (x < 0 || y < 0 || x > xaxis._length || y > yaxis._length) return;
          let best = 7;
          let id;
          for (const item of metadata()) {
            const data = plot.data[item.ti];
            item.ids.forEach((key, i) => {
              const distance = Math.hypot(xaxis.l2p(data.x[i]) - x, yaxis.l2p(data.y[i]) - y);
              if (distance < best) { best = distance; id = key; }
            });
          }
          if (id) { stopPlayback(); focusStar(id); }
        }, true);
        continue;
      }
      if (plot === gd3d && view3d) continue;
      // WebGL 会在拖动旋转时清空悬停点，按下时保留命中位置。
      let hovered = null;
      let press = null;
      function identify(event) {
        const point = event?.points?.[0];
        const trace = point && metadata().find(item => item.ti === point.curveNumber);
        return trace?.ids[point.pointNumber];
      }
      plot.on('plotly_hover', event => { hovered = identify(event); });
      plot.on('plotly_unhover', () => { hovered = null; });
      plot.addEventListener('pointerdown', event => {
        press = {x: event.clientX, y: event.clientY, id: hovered};
      }, true);
      plot.addEventListener('pointerup', event => {
        if (!press || Math.hypot(press.x - event.clientX, press.y - event.clientY) > 5) return;
        const id = press.id || hovered;
        if (id && available.includes(id)) { stopPlayback(); focusStar(id); }
        press = null;
      }, true);
      plot.on('plotly_click', event => {
        const id = identify(event);
        if (id && selectedStar !== id) { stopPlayback(); focusStar(id); }
      });
      plot.on('plotly_afterplot', () => { hovered = null; });
    }
    el('inspect').onclick = () => { stopPlayback(); focusStar(available[0]); };
    el('another').onclick = () => {
      stopPlayback();
      focusStar(available[(available.indexOf(selectedStar) + 1) % available.length]);
    };
    el('closeStar').onclick = () => { stopPlayback(); closeArchive(); S.sel = null; highlight(); };
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape') { stopPlayback(); el('closeStar').click(); }
    });
    el('clearSel').addEventListener('click', closeArchive);
    el('contextStars').onchange = () => { stopPlayback(); refresh(); };
    el('cut').onclick = () => { stopPlayback(); cut.enabled = !cut.enabled; refresh(); };
    for (const id of ['axis', 'position', 'widthKpc']) {
      el(id).oninput = () => {
        stopPlayback();
        cut.axis = el('axis').value;
        cut.center = id === 'axis' ? 0 : Number(el('position').value);
        cut.width = Number(el('widthKpc').value);
        refresh();
      };
    }
    el('blend').oninput = () => { stopPlayback(); updateDistances(Number(el('blend').value)); refresh(); };
    el('playBlend').onclick = () => {
      const wasPlaying = playing;
      stopPlayback();
      if (wasPlaying) return;
      playing = true;
      el('playBlend').textContent = '停止播放';
      updateDistances(0); refresh();
      elapsed = 0; lastTime = performance.now();
      pendingFrame = requestAnimationFrame(tick);
    };
    el('tour').onclick = () => {
      const wasTouring = touring;
      stopPlayback();
      if (wasTouring) return;
      touring = true; chapter = -1; elapsed = 0;
      el('story').hidden = false;
      el('tour').textContent = '结束导览';
      el('pauseTour').textContent = '暂停';
      storyAt(0); lastTime = performance.now();
      pendingFrame = requestAnimationFrame(tick);
    };
    el('pauseTour').onclick = () => {
      paused = !paused; lastTime = performance.now();
      el('pauseTour').textContent = paused ? '继续' : '暂停';
      cancelAnimationFrame(pendingFrame);
      if (!paused) pendingFrame = requestAnimationFrame(tick);
    };
    for (const [id, delta] of [['prev', -1], ['next', 1]]) {
      el(id).onclick = () => {
        elapsed = Math.max(0, Math.min(5, chapter + delta)) * 10;
        storyAt(elapsed); lastTime = performance.now();
      };
    }
    document.querySelector('.controls').addEventListener('input', stopPlayback);
    document.querySelector('.controls').addEventListener('click', e => {
      if (e.target.tagName === 'BUTTON') stopPlayback();
    });
  }

  updateDistances(100);

  warnIfDegraded();
  renderAll();

  bindSelect(gdHist, function () { return metaHist; });
  bindSelect(gdTop, function () { return metaTop; });
  bindSelect(gdSide, function () { return metaSide; });
  bindHistClick();
  bindExplorer();

  // 直方图图例：单独显隐主层/近距层柱体；显隐状态由代码显式切换，隐藏后可再点一次恢复
  gdHist.on('plotly_legendclick', function (ev) {
    var tr = gdHist.data[ev.curveNumber];
    var shown = !(tr && (tr.visible === false || tr.visible === 'legendonly'));
    Plotly.restyle(gdHist, { visible: shown ? 'legendonly' : true }, [ev.curveNumber]);
    return false;
  });

  // 导览和切片会改变容器高度，即使浏览器窗口保持原尺寸。
  const observer = new ResizeObserver(entries => {
    for (const {target} of entries) {
      if (target.isConnected && target.clientWidth) {
        if (target === gd3d && view3d) view3d.resize();
        else Plotly.relayout(target, { width: target.clientWidth, height: target.clientHeight });
      }
    }
  });
  [gd3d, gdHist, gdTop, gdSide].forEach(plot => observer.observe(plot));

  // 窗口尺寸变化后显式重排四张图（Plotly 自带的 responsive 只覆盖 window resize，评审时发现媒体查询切换后 3D 场景尺寸会滞后）
  var resizeTimer = null;
  window.addEventListener('resize', function () {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(function () {
      if (view3d) view3d.resize();
      [gdHist, gdTop, gdSide].forEach(function (gd) {
        try { Plotly.Plots.resize(gd); } catch (e) { /* 忽略 */ }
      });
    }, 150);
  });
})();
