/* 造父变星三维银河系结构探索 —— Three.js 星河同源 3D 渲染模块
 * 视觉语言与 galaxy.html（星河漫游）对齐：
 *   - 自定义 GLSL 白热星核 + 柔光外晕 + 精致十字衍射星芒 + 加法混色
 *   - 可切换示意星尘、真实周期微脉动、全息拟合中位面
 *   - 去盒化深空天文参考系（银心/太阳星芒信标、太阳轨道圈、外盘参考圈、方位标注）
 *   - 全息空间切片扫描光幕（动态光幕 + 霓虹边框 + ±厚度双边界框 + 片外幽灵星尘）
 *   - 平滑相机预设运镜（斜视 / 俯视 / 看翘曲 / 侧视）、Z 夸张平滑过渡与手动视角保留
 */
(function () {
  'use strict';

  var TAU = Math.PI * 2;
  var EYE_SCALE = 1.55;
  var GC_KPC = 8.15;

  function hashSid(sid) {
    var h = 2166136261 >>> 0;
    var s = String(sid || '');
    for (var k = 0; k < s.length; k++) {
      h ^= s.charCodeAt(k);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return (h / 4294967296) * TAU;
  }

  function hexToRgb(hex) {
    var h = String(hex || '#ffffff').replace('#', '');
    return [
      parseInt(h.substring(0, 2), 16) / 255,
      parseInt(h.substring(2, 4), 16) / 255,
      parseInt(h.substring(4, 6), 16) / 255
    ];
  }

  function easeOutCubic(t) {
    var u = 1 - Math.max(0, Math.min(1, t));
    return 1 - u * u * u;
  }

  // 数据空间 (x, y, z) -> Three.js 右手系 (x, z * zScale, -y)
  // 其中 x 朝太阳(gc模式)/朝银心(sun模式), y 朝 l=90°, z 朝北银极
  var PRESETS = {
    oblique: { az: Math.atan2(0.961, 0.961), el: Math.atan2(0.745, Math.hypot(0.961, 0.961)), distK: 1.52 },
    top:     { az: 0.0,                      el: Math.PI / 2 - 0.002,                        distK: 1.68 },
    warp:    { az: 0.0,                      el: 0.064,                                      distK: 1.50 },
    side:    { az: Math.PI / 2,              el: 0.064,                                      distK: 1.50 }
  };

  function createView3D(container, callbacks) {
    var cb = callbacks || {};
    container.innerHTML = '';
    container.classList.add('gl3d-host');

    var canvas = document.createElement('canvas');
    canvas.className = 'gl3d-canvas';
    container.appendChild(canvas);

    // 悬浮叠加层：图例、模式小开关、太阳/银心/方位标牌、悬停卡片与选中光环
    var overlay = document.createElement('div');
    overlay.className = 'gl3d-overlay';
    overlay.innerHTML =
      '<div class="gl3d-legend" role="group" aria-label="星群图例"></div>' +
      '<div class="gl3d-pills">' +
        '<button type="button" class="gl3d-pill active" data-opt="planes" aria-pressed="true" title="显示或隐藏分组拟合中位面">◇ 中位面</button>' +
        '<button type="button" class="gl3d-pill active" data-opt="pulse" aria-pressed="true" title="真实周期轻微脉动">◉ 脉动微光</button>' +
        '<button type="button" class="gl3d-pill active" data-opt="dust" aria-pressed="true" title="柔和深空背景星尘与核球微光">✦ 示意星尘</button>' +
      '</div>' +
      '<div class="gl3d-zbadge" hidden>Z 视觉放大 ×5 · 读数仍为真实 kpc</div>' +
      '<div class="gl3d-pin gl3d-pin-sun" hidden>太阳</div>' +
      '<div class="gl3d-pin gl3d-pin-gc" hidden>银心</div>' +
      '<div class="gl3d-compass gl3d-c-yplus" hidden>l=90° (+Y)</div>' +
      '<div class="gl3d-compass gl3d-c-yminus" hidden>l=270° (−Y)</div>' +
      '<div class="gl3d-compass gl3d-c-orbit" hidden>R = 8.15 kpc</div>' +
      '<div class="gl3d-reticle" hidden></div>' +
      '<div class="gl3d-focus-ring" hidden></div>' +
      '<div class="gl3d-hover" hidden></div>';
    container.appendChild(overlay);

    var legendEl = overlay.querySelector('.gl3d-legend');
    var zBadgeEl = overlay.querySelector('.gl3d-zbadge');
    var pinSunEl = overlay.querySelector('.gl3d-pin-sun');
    var pinGcEl = overlay.querySelector('.gl3d-pin-gc');
    var cYPlusEl = overlay.querySelector('.gl3d-c-yplus');
    var cYMinusEl = overlay.querySelector('.gl3d-c-yminus');
    var cOrbitEl = overlay.querySelector('.gl3d-c-orbit');
    var reticleEl = overlay.querySelector('.gl3d-reticle');
    var focusRingEl = overlay.querySelector('.gl3d-focus-ring');
    var hoverEl = overlay.querySelector('.gl3d-hover');

    var renderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    } catch (e) {
      container.innerHTML = '<p style="padding:28px;color:#e8eefb">无法启动 WebGL 三维渲染，请确认浏览器硬件加速已开启。</p>';
      return null;
    }
    renderer.setClearColor(0x030711, 0);

    var scene = new THREE.Scene();
    var camera = new THREE.PerspectiveCamera(42, 1, 0.05, 4000);

    // 全局视觉偏好
    var opts = { planes: true, pulse: true, dust: true };
    var hiddenGroups = new Set();

    // 相机轨道参数（绕原点或目标点）
    var cam = {
      az: PRESETS.oblique.az,
      el: PRESETS.oblique.el,
      radius: 46,
      target: new THREE.Vector3(0, 0, 0),
      anim: null,
      userRotated: false,
      preset: 'oblique'
    };

    var state = {
      span: 30,
      zspan: 4.8,
      zexag: 1,
      zScaleCur: 1,
      zScaleTarget: 1,
      origin: 'gc',
      sel: null,
      items: [],          // 可交互星点元数据（用于拾取与悬停）
      groupsMeta: [],     // 图例项
      rawGroups: null,    // 最近一次传入的数据快照
      slice: null,
      trails: null,
      width: 1,
      height: 1,
      dpr: 1,
      hoveredIndex: -1,
      simDays: 0,
      lastNow: performance.now()
    };

    // ---------- 1. 柔和深空星尘与银心核球微光（独立开关，默认克制通透） ----------
    var dustGroup = new THREE.Group();
    scene.add(dustGroup);
    var dustUniforms = [];

    function buildDust() {
      var seed = 71;
      function rand() {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed / 4294967296;
      }
      function norm() {
        return Math.sqrt(-2 * Math.log(Math.max(1e-7, 1 - rand()))) * Math.cos(TAU * rand());
      }
      function makeLayer(pos, col, sz, gain, haze) {
        var g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        g.setAttribute('tint', new THREE.Float32BufferAttribute(col, 3));
        g.setAttribute('diameter', new THREE.Float32BufferAttribute(sz, 1));
        var mat = new THREE.ShaderMaterial({
          transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
          uniforms: { gain: { value: gain }, ratio: { value: 1 }, zScale: { value: 1 } },
          vertexShader:
            'attribute vec3 tint; attribute float diameter;' +
            'uniform float ratio, zScale; varying vec3 vCol;' +
            'void main(){' +
            '  vec3 q = vec3(position.x, position.y * zScale, position.z);' +
            '  vec4 p = modelViewMatrix * vec4(q, 1.0);' +
            '  gl_Position = projectionMatrix * p;' +
            '  gl_PointSize = ratio * clamp(diameter * 36.0 / max(0.2, -p.z), 1.0, ' + (haze ? '220.0' : '42.0') + ');' +
            '  vCol = tint;' +
            '}',
          fragmentShader:
            'uniform float gain; varying vec3 vCol;' +
            'void main(){' +
            '  vec2 uv = abs(gl_PointCoord * 2.0 - 1.0);' +
            '  float r = length(uv); if(r > 1.0) discard;' +
            '  float k = ' + (haze ? 'exp(-4.6 * r * r)' : 'exp(-65.0 * r * r) + 0.25 * exp(-10.0 * r * r)') + ';' +
            '  gl_FragColor = vec4(vCol, k * gain);' +
            '}'
        });
        var pts = new THREE.Points(g, mat);
        pts.frustumCulled = false;
        dustGroup.add(pts);
        dustUniforms.push(mat.uniforms);
      }

      // 远景深空背景微星
      var bgPos = [], bgCol = [], bgSz = [];
      for (var i = 0; i < 4200; i++) {
        var z = rand() * 2 - 1, a = rand() * TAU, r = Math.sqrt(1 - z * z);
        bgPos.push(280 * r * Math.cos(a), 280 * z, 280 * r * Math.sin(a));
        bgCol.push(0.55, 0.72, 1.0);
        bgSz.push(4.5 + Math.pow(rand(), 8) * 28);
      }
      makeLayer(bgPos, bgCol, bgSz, 0.32, false);

      // 极柔示意旋臂薄雾（克制亮度，仅作盘面底衬，绝不抢造父变星数据点）
      var dPos = [], dCol = [], dSz = [];
      for (var j = 0; j < 18000; j++) {
        var bulge = rand() < 0.14;
        var rad = bulge ? Math.abs(norm()) * 2.1 : 1.0 + Math.pow(rand(), 1.2) * 16.5;
        var arm = j % 4;
        var ang = bulge ? rand() * TAU : arm * Math.PI * 0.5 + Math.log(rad) * 2.9 + norm() * 0.18;
        var sp = bulge ? 0.55 : 0.25 + rad * 0.036;
        var x = rad * Math.cos(ang) + norm() * sp;
        var zc = rad * Math.sin(ang) + norm() * sp;
        var y = norm() * (bulge ? 0.52 : 0.12 + rad * 0.012);
        dPos.push(x, y, zc);
        var warm = Math.max(0, 1 - rad / 5.8);
        var light = (1 - rad / 22) * (0.35 + 0.65 * rand()) * (bulge ? 0.10 : Math.min(1, rad / 4));
        dCol.push((0.36 + warm * 0.78) * light, (0.54 + warm * 0.18) * light, (0.95 - warm * 0.52) * light);
        dSz.push(1.1 + Math.pow(rand(), 4) * 4.2);
      }
      makeLayer(dPos, dCol, dSz, 0.18, false);

      // 银心柔光体积核球（三层径向光晕）
      makeLayer([0, 0, 0, 0, 0, 0, 0, 0, 0],
        [1.0, 0.86, 0.68, 0.96, 0.58, 0.54, 0.36, 0.62, 1.0],
        [70, 140, 230], 0.15, true);
    }
    buildDust();

    // ---------- 2. 造父变星核心点云着色器（同源星河漫游，克制清晰） ----------
    var starGeom = new THREE.BufferGeometry();
    var starMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: {
        ratio: { value: 1 },
        simDays: { value: 0 },
        pulseStrength: { value: 0.38 },
        zScale: { value: 1 },
        hasSel: { value: 0 }
      },
      vertexShader:
        'attribute vec3 tint;' +
        'attribute float diameter, period, amplitude, seedPhase, alphaAttr, selAttr;' +
        'uniform float ratio, simDays, pulseStrength, zScale, hasSel;' +
        'varying vec3 vCol;' +
        'varying float vAlpha, vSel;' +
        'void main(){' +
        '  vec3 q = vec3(position.x, position.y * zScale, position.z);' +
        '  vec4 p = modelViewMatrix * vec4(q, 1.0);' +
        '  gl_Position = projectionMatrix * p;' +
        '  float psi = 6.2831853 * simDays / max(0.3, period) + seedPhase;' +
        '  float wave = cos(psi + 0.25 * sin(psi));' +
        '  float ampC = clamp(amplitude, 0.08, 1.1);' +
        '  float pulse = mix(1.0, clamp(1.0 + 0.26 * ampC * wave, 0.72, 1.32), pulseStrength * step(0.1, alphaAttr));' +
        '  float boost = selAttr > 1.5 ? 2.15 : (selAttr > 0.5 ? 1.35 : 1.0);' +
        '  float dimScale = (hasSel > 0.5 && selAttr < 0.5) ? 0.78 : 1.0;' +
        '  float sz = diameter * boost * dimScale * (1.0 + 0.08 * pulseStrength * ampC * wave);' +
        '  gl_PointSize = ratio * clamp(sz * 44.0 / max(0.35, -p.z), 3.0, 76.0);' +
        '  vec3 baseCol = tint;' +
        '  if (selAttr > 0.5) baseCol = mix(tint, vec3(1.0, 0.90, 0.52), 0.78);' +
        '  else if (hasSel > 0.5) baseCol = mix(tint, vec3(0.24, 0.40, 0.62), 0.72);' +
        '  vCol = baseCol * pulse * (selAttr > 1.5 ? 1.65 : (selAttr > 0.5 ? 1.32 : 0.76));' +
        '  vAlpha = (hasSel > 0.5 && selAttr < 0.5) ? min(alphaAttr, 0.11) : alphaAttr;' +
        '  vSel = selAttr;' +
        '}',
      fragmentShader:
        'varying vec3 vCol;' +
        'varying float vAlpha, vSel;' +
        'void main(){' +
        '  if (vAlpha <= 0.002) discard;' +
        '  vec2 uv = abs(gl_PointCoord * 2.0 - 1.0);' +
        '  float r = length(uv);' +
        '  if (r > 1.0) discard;' +
        '  float core = exp(-92.0 * r * r);' +
        '  float halo = 0.25 * exp(-14.5 * r * r) + 0.075 * exp(-4.2 * r);' +
        '  float spikeK = vSel > 0.5 ? 0.26 : 0.11;' +
        '  float spike = spikeK * exp(-62.0 * min(uv.x, uv.y) - 4.2 * r);' +
        '  vec3 hot = mix(vCol, vec3(1.0, 0.98, 0.94), clamp(core * 0.62, 0.0, 1.0));' +
        '  float intensity = (core + halo + spike) * vAlpha;' +
        '  gl_FragColor = vec4(hot * intensity, clamp(intensity, 0.0, 1.0));' +
        '}'
    });
    var starPoints = new THREE.Points(starGeom, starMat);
    starPoints.frustumCulled = false;
    scene.add(starPoints);

    // ---------- 3. 片外幽灵星尘（开启空间切片且勾选片外背景时） ----------
    var ctxGeom = new THREE.BufferGeometry();
    var ctxMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { ratio: { value: 1 }, zScale: { value: 1 } },
      vertexShader:
        'uniform float ratio, zScale;' +
        'void main(){' +
        '  vec3 q = vec3(position.x, position.y * zScale, position.z);' +
        '  vec4 p = modelViewMatrix * vec4(q, 1.0);' +
        '  gl_Position = projectionMatrix * p;' +
        '  gl_PointSize = ratio * clamp(2.8 * 42.0 / max(0.4, -p.z), 1.4, 8.0);' +
        '}',
      fragmentShader:
        'void main(){' +
        '  vec2 uv = gl_PointCoord * 2.0 - 1.0;' +
        '  float r2 = dot(uv, uv); if(r2 > 1.0) discard;' +
        '  float k = exp(-6.5 * r2) * 0.28;' +
        '  gl_FragColor = vec4(vec3(0.42, 0.62, 0.88) * k, k);' +
        '}'
    });
    var ctxPoints = new THREE.Points(ctxGeom, ctxMat);
    ctxPoints.visible = false;
    ctxPoints.frustumCulled = false;
    scene.add(ctxPoints);

    // ---------- 4. 太阳 & 银心星芒信标 + 去盒化天文参考系 ----------
    var refGroup = new THREE.Group();
    scene.add(refGroup);

    var beaconMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { ratio: { value: 1 }, clock: { value: 0 } },
      vertexShader:
        'attribute vec3 tint; attribute float diameter;' +
        'uniform float ratio, clock; varying vec3 vCol;' +
        'void main(){' +
        '  vec4 p = modelViewMatrix * vec4(position, 1.0);' +
        '  gl_Position = projectionMatrix * p;' +
        '  float pulse = 0.94 + 0.06 * sin(clock * 2.2 + diameter);' +
        '  gl_PointSize = ratio * clamp(diameter * pulse * 44.0 / max(0.4, -p.z), 8.0, 96.0);' +
        '  vCol = tint;' +
        '}',
      fragmentShader:
        'varying vec3 vCol;' +
        'void main(){' +
        '  vec2 uv = abs(gl_PointCoord * 2.0 - 1.0);' +
        '  float r = length(uv); if(r > 1.0) discard;' +
        '  float core = exp(-72.0 * r * r);' +
        '  float halo = 0.42 * exp(-10.0 * r * r) + 0.18 * exp(-3.2 * r);' +
        '  float spike = 0.28 * exp(-46.0 * min(uv.x, uv.y) - 3.2 * r);' +
        '  vec3 hot = mix(vCol, vec3(1.0, 0.99, 0.94), clamp(core * 0.9, 0.0, 1.0));' +
        '  gl_FragColor = vec4(hot, min(1.0, (core + halo + spike) * 1.45));' +
        '}'
    });
    var beaconGeom = new THREE.BufferGeometry();
    var beaconPts = new THREE.Points(beaconGeom, beaconMat);
    beaconPts.frustumCulled = false;
    scene.add(beaconPts);

    function makeCircleLine(cx, radius, colorHex, opacity, dashed) {
      var pts = [];
      for (var t = 0; t <= 360; t += 3) {
        var rad = t * Math.PI / 180;
        pts.push(new THREE.Vector3(cx + radius * Math.cos(rad), 0, -radius * Math.sin(rad)));
      }
      var geom = new THREE.BufferGeometry().setFromPoints(pts);
      var mat = dashed
        ? new THREE.LineDashedMaterial({ color: colorHex, transparent: true, opacity: opacity, dashSize: 0.9, gapSize: 0.65, depthWrite: false, blending: THREE.AdditiveBlending })
        : new THREE.LineBasicMaterial({ color: colorHex, transparent: true, opacity: opacity, depthWrite: false, blending: THREE.AdditiveBlending });
      var line = new THREE.Line(geom, mat);
      if (dashed) line.computeLineDistances();
      return line;
    }

    function rebuildRefGeometry(origin, span) {
      while (refGroup.children.length) {
        var ch = refGroup.children.pop();
        if (ch.geometry) ch.geometry.dispose();
        if (ch.material) ch.material.dispose();
      }
      var xSun = origin === 'gc' ? GC_KPC : 0;
      var xGc = origin === 'gc' ? 0 : GC_KPC;

      // 同步核球微光位置到银心
      dustGroup.position.set(xGc, 0, 0);

      // 太阳与银心信标位置
      beaconGeom.setAttribute('position', new THREE.Float32BufferAttribute([xSun, 0, 0, xGc, 0, 0], 3));
      beaconGeom.setAttribute('tint', new THREE.Float32BufferAttribute([1.0, 0.84, 0.42, 1.0, 0.68, 0.80], 3));
      beaconGeom.setAttribute('diameter', new THREE.Float32BufferAttribute([18, 22], 1));

      // 太阳轨道圈 R = 8.15 kpc（双层微光）
      refGroup.add(makeCircleLine(xGc, GC_KPC, 0x79d2ff, 0.48, false));
      refGroup.add(makeCircleLine(xGc, GC_KPC, 0x4ca8ff, 0.16, false));

      // 外盘尺度圈 R = 16 kpc / R = 24 kpc
      if (span >= 15) refGroup.add(makeCircleLine(xGc, 16, 0x5c94d4, 0.22, true));
      if (span >= 24) refGroup.add(makeCircleLine(xGc, 24, 0x476fa8, 0.14, true));

      // 银道面十字基准轴（低对比极细线，清晰定位 X/Y 轴）
      var axR = Math.min(span * 0.95, 36);
      var axisPts = [
        new THREE.Vector3(-axR, 0, 0), new THREE.Vector3(axR, 0, 0),
        new THREE.Vector3(xGc, 0, -axR), new THREE.Vector3(xGc, 0, axR)
      ];
      var axisGeom = new THREE.BufferGeometry().setFromPoints(axisPts);
      var axisMat = new THREE.LineBasicMaterial({ color: 0x3b6396, transparent: true, opacity: 0.24, depthWrite: false, blending: THREE.AdditiveBlending });
      refGroup.add(new THREE.LineSegments(axisGeom, axisMat));

      // 太阳—银心亮虚线
      var sgGeom = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(xGc, 0, 0), new THREE.Vector3(xSun, 0, 0)]);
      var sgMat = new THREE.LineDashedMaterial({ color: 0xbde6ff, transparent: true, opacity: 0.65, dashSize: 0.7, gapSize: 0.45, depthWrite: false, blending: THREE.AdditiveBlending });
      var sgLine = new THREE.Line(sgGeom, sgMat);
      sgLine.computeLineDistances();
      refGroup.add(sgLine);
    }

    // ---------- 5. 分组拟合全息中位面（低透明曲面 + 细微全息网格） ----------
    var planesGroup = new THREE.Group();
    scene.add(planesGroup);

    function fitPlane(pts) {
      var n = pts.length, sx = 0, sy = 0, sz = 0;
      for (var i = 0; i < n; i++) { sx += pts[i][0]; sy += pts[i][1]; sz += pts[i][2]; }
      var xm = sx / n, ym = sy / n, zm = sz / n;
      var Sxx = 0, Syy = 0, Sxy = 0, Sxz = 0, Syz = 0;
      for (var j = 0; j < n; j++) {
        var dx = pts[j][0] - xm, dy = pts[j][1] - ym, dz = pts[j][2] - zm;
        Sxx += dx * dx; Syy += dy * dy; Sxy += dx * dy; Sxz += dx * dz; Syz += dy * dz;
      }
      var det = Sxx * Syy - Sxy * Sxy, b = 0, c = 0;
      if (Math.abs(det) > 1e-9) {
        b = (Sxz * Syy - Sxy * Syz) / det;
        c = (Sxx * Syz - Sxy * Sxz) / det;
      }
      return { a: zm - b * xm - c * ym, b: b, c: c };
    }

    function rebuildPlanes(groupsData, span) {
      while (planesGroup.children.length) {
        var ch = planesGroup.children.pop();
        if (ch.geometry) ch.geometry.dispose();
        if (ch.material) ch.material.dispose();
      }
      if (!opts.planes || !groupsData) return;

      groupsData.forEach(function (g) {
        if (!g.fitPlane || hiddenGroups.has(g.key) || g.xs.length < 20) return;
        var pts = [];
        var rr = [];
        for (var i = 0; i < g.xs.length; i++) {
          pts.push([g.xs[i], g.ys[i], g.zs[i]]);
          rr.push(Math.hypot(g.xs[i], g.ys[i]));
        }
        rr.sort(function (u, v) { return u - v; });
        var rMax = Math.min(span, rr[Math.floor((rr.length - 1) * 0.97)] * 1.02);
        if (rMax < 1) return;
        var pl = fitPlane(pts);
        var col = new THREE.Color(g.color);

        // 圆盘拓扑：柔光半透明底面
        var radSegs = 48, rings = 6;
        var verts = [0, pl.a, 0];
        var indices = [];
        for (var ri = 1; ri <= rings; ri++) {
          var rad = (rMax * ri) / rings;
          for (var si = 0; si < radSegs; si++) {
            var ang = (si / radSegs) * TAU;
            var dx = rad * Math.cos(ang);
            var dy = rad * Math.sin(ang);
            var dz = pl.a + pl.b * dx + pl.c * dy;
            verts.push(dx, dz, -dy);
          }
        }
        for (var s0 = 0; s0 < radSegs; s0++) {
          var s1 = (s0 + 1) % radSegs;
          indices.push(0, 1 + s0, 1 + s1);
        }
        for (var r0 = 1; r0 < rings; r0++) {
          var base0 = 1 + (r0 - 1) * radSegs;
          var base1 = 1 + r0 * radSegs;
          for (var s2 = 0; s2 < radSegs; s2++) {
            var s3 = (s2 + 1) % radSegs;
            indices.push(base0 + s2, base1 + s2, base1 + s3);
            indices.push(base0 + s2, base1 + s3, base0 + s3);
          }
        }
        var surfGeom = new THREE.BufferGeometry();
        surfGeom.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
        surfGeom.setIndex(indices);
        var surfMat = new THREE.MeshBasicMaterial({
          color: col, transparent: true, opacity: 0.032,
          side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending
        });
        var mesh = new THREE.Mesh(surfGeom, surfMat);
        mesh.userData.legendgroup = g.key;
        planesGroup.add(mesh);

        // 极细全息外缘环
        var rimPts = [];
        for (var k = 0; k <= radSegs; k++) {
          var a2 = (k / radSegs) * TAU;
          var rx = rMax * Math.cos(a2), ry = rMax * Math.sin(a2);
          rimPts.push(new THREE.Vector3(rx, pl.a + pl.b * rx + pl.c * ry, -ry));
        }
        var rimGeom = new THREE.BufferGeometry().setFromPoints(rimPts);
        var rimMat = new THREE.LineBasicMaterial({
          color: col, transparent: true, opacity: 0.14, depthWrite: false, blending: THREE.AdditiveBlending
        });
        planesGroup.add(new THREE.Line(rimGeom, rimMat));
      });
    }

    // ---------- 6. 全息空间切片扫描光幕 + ±厚度边界框 ----------
    var sliceGroup = new THREE.Group();
    scene.add(sliceGroup);
    var slicePlaneMat = new THREE.ShaderMaterial({
      transparent: true, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { clock: { value: 0 } },
      vertexShader:
        'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader:
        'varying vec2 vUv; uniform float clock;' +
        'void main(){' +
        '  vec2 e = min(vUv, 1.0 - vUv);' +
        '  float border = smoothstep(0.024, 0.0, min(e.x, e.y));' +
        '  float mid = exp(-pow((vUv.y - 0.5) * 42.0, 2.0)) * 0.42;' +
        '  float scan = 0.035 * sin(vUv.x * 20.0 - clock * 2.4) + 0.09;' +
        '  vec3 col = mix(vec3(0.20, 0.90, 0.86), vec3(0.78, 1.0, 0.97), clamp(border + mid, 0.0, 1.0));' +
        '  float alpha = clamp(scan + border * 0.72 + mid * 0.42, 0.0, 0.82);' +
        '  gl_FragColor = vec4(col * alpha, alpha);' +
        '}'
    });

    function rebuildSlice(slice, span, zspan) {
      while (sliceGroup.children.length) {
        var ch = sliceGroup.children.pop();
        if (ch.geometry) ch.geometry.dispose();
        if (ch.material && ch.material !== slicePlaneMat) ch.material.dispose();
      }
      if (!slice || !slice.enabled) return;

      var r = Math.min(span, 38);
      var zLim = Math.max(2.6, zspan);
      var w, h;
      var mesh;

      if (slice.axis === 'X') {
        w = r * 2; h = zLim * 2;
        mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), slicePlaneMat);
        mesh.rotation.y = Math.PI / 2;
        mesh.position.set(slice.center, 0, 0);
      } else if (slice.axis === 'Y') {
        w = r * 2; h = zLim * 2;
        mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), slicePlaneMat);
        mesh.position.set(0, 0, -slice.center);
      } else {
        w = r * 2; h = r * 2;
        mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), slicePlaneMat);
        mesh.rotation.x = -Math.PI / 2;
        mesh.position.set(0, slice.center, 0);
      }
      sliceGroup.add(mesh);

      // 两侧 ±thickness/2 固定厚度虚线框（把 4 kpc 厚度立体夹出来）
      var half = slice.width / 2;
      var offsets = [-half, half];
      offsets.forEach(function (off) {
        var c = slice.center + off;
        var pts;
        if (slice.axis === 'X') {
          pts = [
            new THREE.Vector3(c, -zLim, -r), new THREE.Vector3(c, -zLim, r),
            new THREE.Vector3(c, zLim, r), new THREE.Vector3(c, zLim, -r),
            new THREE.Vector3(c, -zLim, -r)
          ];
        } else if (slice.axis === 'Y') {
          pts = [
            new THREE.Vector3(-r, -zLim, -c), new THREE.Vector3(r, -zLim, -c),
            new THREE.Vector3(r, zLim, -c), new THREE.Vector3(-r, zLim, -c),
            new THREE.Vector3(-r, -zLim, -c)
          ];
        } else {
          pts = [
            new THREE.Vector3(-r, c, -r), new THREE.Vector3(r, c, -r),
            new THREE.Vector3(r, c, r), new THREE.Vector3(-r, c, r),
            new THREE.Vector3(-r, c, -r)
          ];
        }
        var g = new THREE.BufferGeometry().setFromPoints(pts);
        var m = new THREE.LineDashedMaterial({
          color: 0x6ff5e3, transparent: true, opacity: 0.42,
          dashSize: 0.9, gapSize: 0.65, depthWrite: false, blending: THREE.AdditiveBlending
        });
        var ln = new THREE.Line(g, m);
        ln.computeLineDistances();
        sliceGroup.add(ln);
      });
    }

    // ---------- 7. 消光改正视线彗尾 ----------
    var trailGeom = new THREE.BufferGeometry();
    var trailMat = new THREE.LineBasicMaterial({
      vertexColors: true, transparent: true, opacity: 0.52,
      depthWrite: false, blending: THREE.AdditiveBlending
    });
    var trailLines = new THREE.LineSegments(trailGeom, trailMat);
    trailLines.visible = false;
    trailLines.frustumCulled = false;
    scene.add(trailLines);

    function rebuildTrails(trails) {
      if (!trails || !trails.length) {
        trailLines.visible = false;
        return;
      }
      var pos = new Float32Array(trails.length * 6);
      var col = new Float32Array(trails.length * 6);
      for (var i = 0; i < trails.length; i++) {
        var t = trails[i];
        var k = i * 6;
        pos[k] = t.x0; pos[k + 1] = t.z0; pos[k + 2] = -t.y0;
        pos[k + 3] = t.x1; pos[k + 4] = t.z1; pos[k + 5] = -t.y1;
        // 尾端淡蓝 -> 前端亮青金
        col[k] = 0.25; col[k + 1] = 0.56; col[k + 2] = 0.95;
        col[k + 3] = 0.65; col[k + 4] = 0.96; col[k + 5] = 1.0;
      }
      trailGeom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      trailGeom.setAttribute('color', new THREE.BufferAttribute(col, 3));
      trailLines.visible = true;
    }

    // ---------- 8. 重建星点缓冲区 ----------
    function rebuildStars(groupsData, contextPts) {
      var items = [];
      var total = 0;
      groupsData.forEach(function (g) {
        if (!hiddenGroups.has(g.key)) total += g.ids.length;
      });

      var pos = new Float32Array(total * 3);
      var tint = new Float32Array(total * 3);
      var diam = new Float32Array(total);
      var per = new Float32Array(total);
      var amp = new Float32Array(total);
      var phase = new Float32Array(total);
      var alpha = new Float32Array(total);
      var selArr = new Float32Array(total);

      var idx = 0;
      groupsData.forEach(function (g) {
        if (hiddenGroups.has(g.key)) return;
        var rgb = hexToRgb(g.color);
        for (var i = 0; i < g.ids.length; i++) {
          var x = g.xs[i], y = g.ys[i], z = g.zs[i];
          pos[idx * 3] = x;
          pos[idx * 3 + 1] = z;
          pos[idx * 3 + 2] = -y;
          tint[idx * 3] = rgb[0];
          tint[idx * 3 + 1] = rgb[1];
          tint[idx * 3 + 2] = rgb[2];
          diam[idx] = g.sizes[i];
          per[idx] = g.periods[i] || 5;
          amp[idx] = g.amps[i] || 0.4;
          phase[idx] = hashSid(g.sids[i]);
          alpha[idx] = g.alpha;
          selArr[idx] = 0;
          items.push({
            id: g.ids[i],
            sid: g.sids[i],
            x: x, y: y, z: z,
            l: g.ls[i], b: g.bs[i], d: g.ds[i],
            P: g.periods[i], G: g.Gs[i], amp: g.amps[i],
            note: g.notes[i],
            groupLabel: g.label,
            color: g.color
          });
          idx++;
        }
      });

      starGeom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      starGeom.setAttribute('tint', new THREE.BufferAttribute(tint, 3));
      starGeom.setAttribute('diameter', new THREE.BufferAttribute(diam, 1));
      starGeom.setAttribute('period', new THREE.BufferAttribute(per, 1));
      starGeom.setAttribute('amplitude', new THREE.BufferAttribute(amp, 1));
      starGeom.setAttribute('seedPhase', new THREE.BufferAttribute(phase, 1));
      starGeom.setAttribute('alphaAttr', new THREE.BufferAttribute(alpha, 1));
      starGeom.setAttribute('selAttr', new THREE.BufferAttribute(selArr, 1));
      state.items = items;
      state.hoveredIndex = -1;
      applySelection(state.sel);

      // 片外背景幽灵星尘
      if (contextPts && contextPts.x && contextPts.x.length) {
        var cArr = new Float32Array(contextPts.x.length * 3);
        for (var ci = 0; ci < contextPts.x.length; ci++) {
          cArr[ci * 3] = contextPts.x[ci];
          cArr[ci * 3 + 1] = contextPts.z[ci];
          cArr[ci * 3 + 2] = -contextPts.y[ci];
        }
        ctxGeom.setAttribute('position', new THREE.BufferAttribute(cArr, 3));
        ctxPoints.visible = true;
      } else {
        ctxPoints.visible = false;
      }
    }

    function applySelection(selSet) {
      state.sel = selSet || null;
      var attr = starGeom.getAttribute('selAttr');
      if (!attr) return;
      var arr = attr.array;
      var has = !!(selSet && selSet.size > 0);
      var isSingle = has && selSet.size === 1;
      starMat.uniforms.hasSel.value = has ? 1 : 0;
      for (var i = 0; i < state.items.length; i++) {
        if (!has) arr[i] = 0;
        else if (selSet.has(state.items[i].id)) arr[i] = isSingle ? 2 : 1;
        else arr[i] = 0;
      }
      attr.needsUpdate = true;
      if (!isSingle) focusRingEl.hidden = true;
    }

    function renderLegend(groupsData) {
      legendEl.replaceChildren();
      groupsData.forEach(function (g) {
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'gl3d-leg-item' + (hiddenGroups.has(g.key) ? ' off' : '');
        btn.innerHTML = '<i style="background:' + g.color + ';box-shadow:0 0 8px ' + g.color + '"></i><span>' + g.label + '</span>';
        btn.onclick = function () {
          if (hiddenGroups.has(g.key)) hiddenGroups.delete(g.key);
          else hiddenGroups.add(g.key);
          renderLegend(state.rawGroups.groups);
          rebuildStars(state.rawGroups.groups, state.rawGroups.context);
          rebuildPlanes(state.rawGroups.groups, state.span);
          syncTelemetry();
        };
        legendEl.appendChild(btn);
      });
    }

    // ---------- 9. 相机控制与平滑预设运镜 ----------
    function updateCameraPose() {
      var cosEl = Math.cos(cam.el);
      var sinEl = Math.sin(cam.el);
      var cx = cam.radius * cosEl * Math.cos(cam.az);
      var cy = cam.radius * sinEl;
      var cz = cam.radius * cosEl * Math.sin(cam.az);
      camera.position.set(cam.target.x + cx, cam.target.y + cy, cam.target.z + cz);
      if (Math.abs(cam.el) > Math.PI / 2 - 0.01) {
        camera.up.set(0, 0, -1);
      } else {
        camera.up.set(0, 1, 0);
      }
      camera.lookAt(cam.target);
      camera.updateMatrixWorld();
    }

    function getNormalizedEye() {
      var cosEl = Math.cos(cam.el);
      var sinEl = Math.sin(cam.el);
      // 还原为原数据坐标系的 eye (x, y, z)，模长 = EYE_SCALE (1.55)
      // Three.js: cx = R cosEl cosAz, cy = R sinEl, cz = R cosEl sinAz
      // 数据系: x = cx, y = -cz, z = cy
      var ex = EYE_SCALE * cosEl * Math.cos(cam.az);
      var ey = -EYE_SCALE * cosEl * Math.sin(cam.az);
      var ez = EYE_SCALE * sinEl;
      if (Math.abs(ex) < 1e-3 && Math.abs(ey) < 1e-3) { ex = 0; ey = 0; }
      return { x: Number(ex.toFixed(4)), y: Number(ey.toFixed(4)), z: Number(ez.toFixed(4)) };
    }

    function setPreset(kind, animate) {
      var p = PRESETS[kind] || PRESETS.oblique;
      cam.preset = kind;
      cam.userRotated = false;
      var targetRadius = Math.max(22, state.span * p.distK);
      if (!animate) {
        cam.az = p.az;
        cam.el = p.el;
        cam.radius = targetRadius;
        cam.target.set(0, 0, 0);
        cam.anim = null;
        updateCameraPose();
        syncTelemetry();
        return;
      }
      // 选择最短方位角路径
      var dAz = ((p.az - cam.az + Math.PI) % TAU + TAU) % TAU - Math.PI;
      cam.anim = {
        start: performance.now(),
        dur: 400,
        az0: cam.az, az1: cam.az + dAz,
        el0: cam.el, el1: p.el,
        r0: cam.radius, r1: targetRadius,
        t0: cam.target.clone()
      };
    }

    // ---------- 10. 鼠标交互：左键旋转、滚轮缩放、右键平移、双击复位、悬停与点选 ----------
    var drag = null;
    var panMode = false;
    canvas.addEventListener('pointerdown', function (e) {
      cam.anim = null;
      canvas.setPointerCapture(e.pointerId);
      drag = {
        x: e.clientX, y: e.clientY, moved: 0,
        button: e.button,
        pan: panMode || e.button === 2 || e.shiftKey,
        az: cam.az, el: cam.el,
        target: cam.target.clone()
      };
    });

    canvas.addEventListener('pointermove', function (e) {
      if (drag) {
        var dx = e.clientX - drag.x;
        var dy = e.clientY - drag.y;
        drag.moved = Math.max(drag.moved, Math.hypot(dx, dy));
        if (drag.moved > 3) {
          cam.userRotated = true;
          hoverEl.hidden = true;
          reticleEl.hidden = true;
        }
        if (drag.pan) {
          // 按目标平面的可视高度换算位移，让星图在不同窗口尺寸下跟随指针。
          var panScale = 2 * cam.radius * Math.tan(camera.fov * Math.PI / 360) / state.height;
          var right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
          var up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
          cam.target.copy(drag.target).addScaledVector(right, -dx * panScale).addScaledVector(up, dy * panScale);
        } else {
          cam.az = drag.az + dx * 0.0062;
          cam.el = Math.max(-Math.PI / 2 + 0.003, Math.min(Math.PI / 2 - 0.003, drag.el + dy * 0.0056));
        }
        updateCameraPose();
        syncTelemetry();
        return;
      }
      // 悬停拾取最近星点
      pickAt(e.clientX, e.clientY, false);
    });

    canvas.addEventListener('pointerup', function (e) {
      if (!drag) return;
      var click = drag.button === 0 && drag.moved <= 3;
      drag = null;
      if (click) {
        var hit = pickAt(e.clientX, e.clientY, true);
        if (hit >= 0 && cb.onStarClick) {
          cb.onStarClick(state.items[hit].id);
        }
      }
    });
    canvas.addEventListener('pointercancel', function () { drag = null; });
    canvas.addEventListener('pointerleave', function () {
      state.hoveredIndex = -1;
      hoverEl.hidden = true;
      reticleEl.hidden = true;
    });
    canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    canvas.addEventListener('wheel', function (e) {
      e.preventDefault();
      cam.anim = null;
      cam.userRotated = true;
      cam.radius = Math.max(4, Math.min(260, cam.radius * Math.exp(e.deltaY * 0.0011)));
      updateCameraPose();
      syncTelemetry();
    }, { passive: false });
    canvas.addEventListener('dblclick', function () {
      setPreset(cam.preset, true);
    });

    // 投影辅助
    var tmpV = new THREE.Vector3();
    function projectPoint(x, y, z) {
      tmpV.set(x, z * state.zScaleCur, -y).project(camera);
      return {
        sx: (tmpV.x + 1) * 0.5 * state.width,
        sy: (1 - tmpV.y) * 0.5 * state.height,
        ndcZ: tmpV.z
      };
    }

    function pickAt(clientX, clientY, isClick) {
      var rect = canvas.getBoundingClientRect();
      var mx = clientX - rect.left;
      var my = clientY - rect.top;
      var bestDist = isClick ? 14 : 11;
      var bestIdx = -1;
      var bestSX = 0, bestSY = 0;

      for (var i = 0; i < state.items.length; i++) {
        var it = state.items[i];
        var p = projectPoint(it.x, it.y, it.z);
        if (p.ndcZ < -1 || p.ndcZ > 1) continue;
        var d = Math.hypot(p.sx - mx, p.sy - my);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = i;
          bestSX = p.sx;
          bestSY = p.sy;
        }
      }
      state.hoveredIndex = bestIdx;
      if (bestIdx < 0) {
        hoverEl.hidden = true;
        reticleEl.hidden = true;
        return -1;
      }
      var star = state.items[bestIdx];
      reticleEl.hidden = false;
      reticleEl.style.transform = 'translate(' + (bestSX - 11) + 'px,' + (bestSY - 11) + 'px)';
      hoverEl.hidden = false;
      hoverEl.innerHTML =
        '<div class="gl3d-hv-title"><i style="background:' + star.color + '"></i>' + star.groupLabel + '</div>' +
        '<div>银经 l = <b>' + star.l + '°</b>　银纬 b = <b>' + star.b + '°</b></div>' +
        '<div>距离 d = <b>' + Number(star.d).toFixed(2) + ' kpc</b>　周期 P = <b>' + star.P + ' d</b></div>' +
        '<div>G = <b>' + star.G + ' mag</b>　振幅 = <b>' + star.amp + ' mag</b></div>' +
        (star.note ? '<div class="gl3d-hv-note">' + star.note + '</div>' : '');
      var hx = bestSX + 16;
      var hy = bestSY - 18;
      if (hx + 225 > state.width) hx = Math.max(8, bestSX - 235);
      if (hy + 108 > state.height) hy = Math.max(8, state.height - 114);
      if (hy < 8) hy = 8;
      hoverEl.style.transform = 'translate(' + hx + 'px,' + hy + 'px)';
      return bestIdx;
    }

    // 浮层按钮（中位面 / 脉动微光 / 示意星尘）
    overlay.querySelectorAll('.gl3d-pill').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var key = btn.dataset.opt;
        opts[key] = !opts[key];
        btn.classList.toggle('active', opts[key]);
        btn.setAttribute('aria-pressed', String(opts[key]));
        if (key === 'dust') dustGroup.visible = opts.dust;
        if (key === 'pulse') starMat.uniforms.pulseStrength.value = opts.pulse ? 0.38 : 0.0;
        if (key === 'planes' && state.rawGroups) {
          rebuildPlanes(state.rawGroups.groups, state.span);
          syncTelemetry();
        }
      });
    });

    // ---------- 11. 悬浮标签同步（太阳、银心、方位提示、单星聚焦圈） ----------
    function pinEl(node, wx, wy, wz, dx, dy) {
      var p = projectPoint(wx, wy, wz);
      var out = p.ndcZ < -1 || p.ndcZ > 1 || p.sx < 24 || p.sx > state.width - 70 || p.sy < 24 || p.sy > state.height - 24;
      node.hidden = out;
      if (!out) node.style.transform = 'translate(' + (p.sx + (dx || 0)) + 'px,' + (p.sy + (dy || 0)) + 'px)';
    }

    function updatePins() {
      var xSun = state.origin === 'gc' ? GC_KPC : 0;
      var xGc = state.origin === 'gc' ? 0 : GC_KPC;
      var pSun = projectPoint(xSun, 0, 0);
      var pGc = projectPoint(xGc, 0, 0);
      var closePins = Math.hypot(pSun.sx - pGc.sx, pSun.sy - pGc.sy) < 42;
      pinEl(pinGcEl, xGc, 0, 0, 6, -24);
      pinEl(pinSunEl, xSun, 0, 0, closePins ? 12 : 6, closePins ? 8 : -24);

      var rCompass = Math.min(state.span * 0.72, 18);
      pinEl(cYPlusEl, xGc, rCompass, 0, -28, -8);
      pinEl(cYMinusEl, xGc, -rCompass, 0, -28, -8);
      pinEl(cOrbitEl, xGc - 1.5, -GC_KPC * 0.98, 0, 6, -4);

      if (state.sel && state.sel.size === 1) {
        var targetId = state.sel.values().next().value;
        var found = null;
        for (var i = 0; i < state.items.length; i++) {
          if (state.items[i].id === targetId) { found = state.items[i]; break; }
        }
        if (found) {
          var p = projectPoint(found.x, found.y, found.z);
          if (p.ndcZ >= -1 && p.ndcZ <= 1) {
            focusRingEl.hidden = false;
            focusRingEl.style.transform = 'translate(' + (p.sx - 15) + 'px,' + (p.sy - 15) + 'px)';
          } else {
            focusRingEl.hidden = true;
          }
        } else {
          focusRingEl.hidden = true;
        }
      } else {
        focusRingEl.hidden = true;
      }
    }

    // ---------- 12. 同步实时状态属性（供页面回归与控件断言读取真实 WebGL 状态） ----------
    container.getSelectionStats = function () {
      const flags = starGeom.getAttribute('selAttr').array;
      const lit = flags.reduce((sum, flag) => sum + (flag > 0 ? 1 : 0), 0);
      return { total: flags.length, lit, dim: starMat.uniforms.hasSel.value ? flags.length - lit : 0 };
    };

    function syncTelemetry() {
      var traces = [];
      if (state.rawGroups) {
        state.rawGroups.groups.forEach(function (g) {
          if (hiddenGroups.has(g.key)) return;
          if (opts.planes && g.fitPlane && g.xs.length >= 20) {
            traces.push({ type: 'surface', name: '中位面 · ' + g.color, legendgroup: g.key });
          }
          traces.push({
            type: 'scatter3d',
            name: g.label,
            legendgroup: g.key,
            x: g.xs
          });
        });
      }
      var zBase = Math.max(0.28, Math.min(1.0, state.zspan / Math.max(1, state.span)));
      var zRatio = Math.min(1.9, zBase * state.zexag);
      var eye = getNormalizedEye();
      container.data = traces;
      container._fullData = traces;
      container.layout = {
        scene: {
          xaxis: { range: [-state.span, state.span] },
          yaxis: { range: [-state.span, state.span] },
          zaxis: { range: [-state.zspan, state.zspan] },
          aspectratio: { x: 1, y: 1, z: zRatio },
          camera: { eye: eye }
        }
      };
      container._fullLayout = {
        scene: {
          _scene: {
            getCamera: function () { return { eye: getNormalizedEye() }; }
          }
        }
      };
    }

    // ---------- 13. 尺寸自适应与主渲染循环 ----------
    function resize() {
      var w = Math.max(1, container.clientWidth);
      var h = Math.max(1, container.clientHeight);
      if (w === state.width && h === state.height) return;
      state.width = w;
      state.height = h;
      state.dpr = Math.min(window.devicePixelRatio || 1, 2);
      renderer.setPixelRatio(state.dpr);
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      starMat.uniforms.ratio.value = state.dpr;
      ctxMat.uniforms.ratio.value = state.dpr;
      beaconMat.uniforms.ratio.value = state.dpr;
      dustUniforms.forEach(function (u) { u.ratio.value = state.dpr; });
    }

    var ro = new ResizeObserver(resize);
    ro.observe(container);
    resize();

    function frame(now) {
      var dt = Math.min(0.1, Math.max(0, (now - state.lastNow) / 1000));
      state.lastNow = now;
      if (opts.pulse) state.simDays += dt * 3.2;

      // 平滑相机预设运镜
      if (cam.anim) {
        var t = (now - cam.anim.start) / cam.anim.dur;
        var k = easeOutCubic(t);
        cam.az = cam.anim.az0 + (cam.anim.az1 - cam.anim.az0) * k;
        cam.el = cam.anim.el0 + (cam.anim.el1 - cam.anim.el0) * k;
        cam.radius = cam.anim.r0 + (cam.anim.r1 - cam.anim.r0) * k;
        cam.target.lerpVectors(cam.anim.t0, new THREE.Vector3(0, 0, 0), k);
        if (t >= 1) cam.anim = null;
        updateCameraPose();
        syncTelemetry();
      }

      // 平滑 Z 方向夸张过渡
      if (Math.abs(state.zScaleCur - state.zScaleTarget) > 0.002) {
        state.zScaleCur += (state.zScaleTarget - state.zScaleCur) * Math.min(1, dt * 11);
      } else {
        state.zScaleCur = state.zScaleTarget;
      }

      starMat.uniforms.simDays.value = state.simDays;
      starMat.uniforms.zScale.value = state.zScaleCur;
      ctxMat.uniforms.zScale.value = state.zScaleCur;
      dustUniforms.forEach(function (u) { u.zScale.value = 1 + (state.zScaleCur - 1) * 0.45; });
      planesGroup.scale.y = state.zScaleCur;
      sliceGroup.scale.y = state.zScaleCur;
      trailLines.scale.y = state.zScaleCur;
      beaconMat.uniforms.clock.value = now * 0.001;
      slicePlaneMat.uniforms.clock.value = now * 0.001;

      renderer.render(scene, camera);
      updatePins();
      requestAnimationFrame(frame);
    }

    updateCameraPose();
    requestAnimationFrame(frame);

    // 对外接口
    return {
      update: function (payload, resetCamera) {
        state.rawGroups = payload;
        state.span = payload.span;
        state.zspan = payload.zspan;
        state.origin = payload.origin;
        state.zexag = payload.zexag;
        state.zScaleTarget = payload.zexag;
        zBadgeEl.hidden = payload.zexag <= 1;

        hoverEl.hidden = true;
        reticleEl.hidden = true;

        rebuildRefGeometry(payload.origin, payload.span);
        renderLegend(payload.groups);
        rebuildStars(payload.groups, payload.context);
        rebuildPlanes(payload.groups, payload.span);
        rebuildSlice(payload.slice, payload.span, payload.zspan);
        rebuildTrails(payload.trails);

        if (resetCamera) {
          setPreset(payload.cam || cam.preset, false);
        } else if (!cam.userRotated && !cam.anim) {
          var p = PRESETS[cam.preset] || PRESETS.oblique;
          cam.radius = Math.max(22, state.span * p.distK);
          updateCameraPose();
        }
        syncTelemetry();
      },
      setCamera: function (kind) {
        setPreset(kind, true);
      },
      setPanMode: function (enabled) {
        panMode = enabled;
      },
      setZExag: function (zexag) {
        state.zexag = zexag;
        state.zScaleTarget = zexag;
        zBadgeEl.hidden = zexag <= 1;
        syncTelemetry();
      },
      setSelection: function (selSet) {
        applySelection(selSet);
      },
      resize: resize
    };
  }

  window.CepheidView3D = { create: createView3D };
})();
