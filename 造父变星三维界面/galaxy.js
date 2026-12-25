(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const sky = $('sky');
  const data = window.CEPHEID_DATA?.main;
  function unavailable(message) {
    $('description').textContent=message;
    $('fly').hidden=$('sun').hidden=$('center').hidden=true;
    document.querySelector('footer').hidden=true;
    sky.hidden=true;
  }
  if(!data?.sid?.length) return unavailable('星表未载入，请检查 data/cepheid_points.js。');
  if(!window.THREE) return unavailable('三维渲染库未载入，请检查 three.min.js。');
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({canvas:sky, antialias:true});
  } catch {
    return unavailable('无法启动 WebGL。请开启浏览器硬件加速后刷新，或从顶部导航查看消光改正。');
  }
  renderer.setClearColor(0x030711);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(45, 1, .01, 2000);
  const art = new THREE.Group();
  scene.add(art);
  const tau = Math.PI * 2;
  const vec = (x,y,z) => new THREE.Vector3(x,y,z);
  let seed = 71;
  function random() {
    seed = (Math.imul(seed,1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  const normal = () => Math.sqrt(-2 * Math.log(1-random())) * Math.cos(tau*random());
  const layers = [];
  // 点精灵的光核、外晕和衍射光芒按投影距离缩放。
  function field(parent, positions, colors, sizes, glow, haze=false) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
    geometry.setAttribute('tint',new THREE.Float32BufferAttribute(colors,3));
    geometry.setAttribute('diameter',new THREE.Float32BufferAttribute(sizes,1));
    const material = new THREE.ShaderMaterial({
      transparent:true, depthWrite:false, blending:THREE.AdditiveBlending,
      uniforms:{gain:{value:glow},ratio:{value:1},elapsed:{value:0}},
      vertexShader:`
        attribute vec3 tint;
        attribute float diameter;
        uniform float ratio,elapsed;
        varying vec3 color;
        void main(){
          vec4 p=modelViewMatrix*vec4(position,1.);
          gl_Position=projectionMatrix*p;
          gl_PointSize=ratio*clamp(diameter*40./max(.1,-p.z),1.,${haze?'240.':'80.'});
          color=step(.001,diameter)*tint*(.92+.08*sin(elapsed+diameter*17.));
        }`,
      fragmentShader:`
        uniform float gain;
        varying vec3 color;
        void main(){
          vec2 uv=abs(gl_PointCoord*2.-1.);
          float r=length(uv);
          if(r>1.) discard;
          float intensity=${haze?'exp(-5.*r*r)':'exp(-100.*r*r)+.32*exp(-14.*r*r)+.12*exp(-4.*r)+.16*exp(-60.*min(uv.x,uv.y)-4.*r)'};
          gl_FragColor=vec4(color*intensity*gain,1.);
        }`
    });
    const points = new THREE.Points(geometry,material);
    points.frustumCulled = false;
    parent.add(points);
    layers.push(material);
    return points;
  }
  // 示意星尘独立于目录，关闭时只保留真实样本和两个坐标参照。
  function decorate() {
    const stars=[], colors=[], sizes=[];
    for(let i=0;i<13500;i++){
      const z=random()*2-1, angle=random()*tau, r=Math.sqrt(1-z*z);
      stars.push(340*r*Math.cos(angle),340*z,340*r*Math.sin(angle));
      colors.push(.67,.8,1);
      sizes.push(7+Math.pow(random(),9)*54);
    }
    field(art,stars,colors,sizes,.62);
    for(const haze of [false,true]){
      const xyz=[], rgb=[], diameters=[];
      const n=haze?5500:66000;
      for(let i=0;i<n;i++){
        const bulge=random()<.12;
        const radius=bulge ? Math.abs(normal())*2.3 : 1+random()**1.2*17;
        const arm=i%4;
        const angle=bulge?random()*tau:arm*Math.PI/2+Math.log(radius)*2.9+normal()*.14;
        const spread=bulge?.6:.23+radius*.033;
        const x=radius*Math.cos(angle)+normal()*spread;
        const z=radius*Math.sin(angle)+normal()*spread;
        const y=normal()*(bulge?.8:.18+radius*.016);
        xyz.push(x,y,z);
        const warm=Math.max(0,1-radius/6);
        const pink=Math.sin(angle*3+radius)*.12;
        const light=(1-radius/23)*(.4+.6*random())*(bulge?.11:Math.min(1,radius/4));
        rgb.push((.38+warm*.85+pink)*light,(.57+warm*.18)*light,(1-warm*.59)*light);
        diameters.push(haze?35+random()*125:1.2+random()**4*6);
      }
      field(art,xyz,rgb,diameters,haze?.022:.49,haze);
    }
  }
  decorate();

  const R_SKY = 10.0, S_2D = 4.6, X_2D = 8.15 - R_SKY;
  const rows=[], xyz=[], rgb=[], sizes=[];
  const pos2DList=[], posSphereList=[], posUnredList=[], posTrueList=[];
  const starLamList=[], periodList=[], ampList=[], phaseList=[];
  const modes={FUNDAMENTAL:['基频',[.48,.84,1]],FIRST_OVERTONE:['一阶泛音',[1,.67,.32]],MULTI:['多模式',[.88,.57,1]]};
  const wrapLon = lDeg => (((lDeg + 180) % 360 + 360) % 360 - 180);
  function hammer2D(lDeg, bDeg){
    const lam = wrapLon(lDeg) * Math.PI / 180;
    const phi = bDeg * Math.PI / 180;
    const denom = Math.sqrt(Math.max(1e-6, 1 + Math.cos(phi) * Math.cos(lam * 0.5)));
    const u2 = (2 * Math.SQRT2 * Math.cos(phi) * Math.sin(lam * 0.5)) / denom;
    const v2 = (Math.SQRT2 * Math.sin(phi)) / denom;
    return [X_2D, S_2D * v2, -S_2D * u2];
  }
  function sphere3D(lDeg, bDeg, r){
    const l = lDeg * Math.PI / 180, b = bDeg * Math.PI / 180, cb = Math.cos(b);
    return [8.15 - r * cb * Math.cos(l), r * Math.sin(b), -r * cb * Math.sin(l)];
  }
  function hashSid(sid){
    let h = 2166136261 >>> 0;
    const s = String(sid);
    for (let k = 0; k < s.length; k++) {
      h ^= s.charCodeAt(k);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return (h / 4294967296) * tau;
  }
  data.sid.forEach((sid,i)=>{
    if(data.flag[i]!=='ok'||data.d[i]>40) return;
    rows.push(i);
    const tx = 8.15 - data.x[i], ty = data.z[i], tz = -data.y[i];
    const k0 = data.dg[i] / data.d[i];
    const p2 = hammer2D(data.l[i], data.b[i]);
    const ps = sphere3D(data.l[i], data.b[i], R_SKY);
    xyz.push(tx, ty, tz);
    pos2DList.push(p2[0], p2[1], p2[2]);
    posSphereList.push(ps[0], ps[1], ps[2]);
    posUnredList.push(8.15 - data.x[i]*k0, data.z[i]*k0, -data.y[i]*k0);
    posTrueList.push(tx, ty, tz);
    starLamList.push(wrapLon(data.l[i]));
    periodList.push(Math.max(0.25, data.P[i]));
    ampList.push(Math.max(0.05, data.amp[i]));
    phaseList.push(hashSid(sid));
    rgb.push(...modes[data.mode[i]][1]);
    sizes.push(5+Math.min(1,data.amp[i])*10);
  });
  const N = rows.length;
  const pos2D = new Float32Array(pos2DList);
  const posSphere = new Float32Array(posSphereList);
  const posUnred = new Float32Array(posUnredList);
  const posTrue = new Float32Array(posTrueList);
  const starLam = new Float32Array(starLamList);
  const periods = new Float32Array(periodList);
  const amps = new Float32Array(ampList);
  const phases = new Float32Array(phaseList);
  const highlights = new Float32Array(N);

  // 造父变星目录专用着色器：支持真实周期偏态傅里叶光变脉动与声化扫描高亮
  const catalogGeom = new THREE.BufferGeometry();
  catalogGeom.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
  catalogGeom.setAttribute('tint', new THREE.Float32BufferAttribute(rgb, 3));
  catalogGeom.setAttribute('diameter', new THREE.Float32BufferAttribute(sizes, 1));
  catalogGeom.setAttribute('period', new THREE.BufferAttribute(periods, 1));
  catalogGeom.setAttribute('amplitude', new THREE.BufferAttribute(amps, 1));
  catalogGeom.setAttribute('seedPhase', new THREE.BufferAttribute(phases, 1));
  catalogGeom.setAttribute('highlight', new THREE.BufferAttribute(highlights, 1));
  const catalogMat = new THREE.ShaderMaterial({
    transparent:true, depthWrite:false, blending:THREE.AdditiveBlending,
    uniforms:{
      gain:{value:1.45}, ratio:{value:1}, elapsed:{value:0},
      simDays:{value:0}, pulseStrength:{value:1}
    },
    vertexShader:`
      attribute vec3 tint;
      attribute float diameter, period, amplitude, seedPhase, highlight;
      uniform float ratio, elapsed, simDays, pulseStrength;
      varying vec3 color;
      void main(){
        vec4 p=modelViewMatrix*vec4(position,1.);
        gl_Position=projectionMatrix*p;
        float psi=6.2831853*simDays/max(0.25,period)+seedPhase;
        float wave=cos(psi+0.28*sin(psi));
        float ampClamped=clamp(amplitude,0.08,1.35);
        float flux=exp(2.302585*0.20*ampClamped*wave);
        float pulseBright=mix(0.92+0.08*sin(elapsed+diameter*17.),clamp(flux,0.42,1.85),pulseStrength);
        float sizeScale=(1.+0.22*pulseStrength*ampClamped*wave)+0.65*highlight;
        gl_PointSize=ratio*clamp(diameter*sizeScale*40./max(.1,-p.z),1.,92.);
        vec3 tempShift=mix(vec3(1.),wave>0.?vec3(0.93,0.98,1.10):vec3(1.08,0.96,0.86),0.45*pulseStrength*abs(wave));
        vec3 flashTint=mix(tint*tempShift,vec3(1.,0.95,0.78),0.72*highlight);
        color=step(.001,diameter)*flashTint*(pulseBright+1.15*highlight);
      }`,
    fragmentShader:`
      uniform float gain;
      varying vec3 color;
      void main(){
        vec2 uv=abs(gl_PointCoord*2.-1.);
        float r=length(uv);
        if(r>1.) discard;
        float intensity=exp(-100.*r*r)+.32*exp(-14.*r*r)+.12*exp(-4.*r)+.16*exp(-60.*min(uv.x,uv.y)-4.*r);
        gl_FragColor=vec4(color*intensity*gain,1.);
      }`
  });
  const catalog = new THREE.Points(catalogGeom, catalogMat);
  catalog.frustumCulled = false;
  scene.add(catalog);
  layers.push(catalogMat);
  const points = catalogGeom.attributes.position;
  const sunBeacon = field(scene, [8.15,0,0], [1,.77,.35], [30], 2);
  const gcBeacon = field(scene, [0,0,0], [1,.89,.72], [36], 2);
  const pointAt = j => vec(0,0,0).fromBufferAttribute(points,j);
  // targetIndex 是渲染点下标，读取未筛选目录字段时必须使用 example。
  if(!rows.length) return unavailable('星表中没有符合 40 kpc 距离条件的主层样本。');
  const targetIndex = Math.max(0, rows.findIndex(i=>data.sid[i]==='4316782057716383232'));
  const example = rows[targetIndex];

  // 计算 dg 与 d 的真实中位数用于形态变换读数
  function medianOf(arr){
    const s = arr.slice().sort((a,b)=>a-b);
    const m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m-1] + s[m]) / 2;
  }
  const medDg = medianOf(rows.map(i=>data.dg[i]));
  const medDw = medianOf(rows.map(i=>data.d[i]));

  // 天球经纬网格：在 2D Hammer-Aitoff 与 3D 天球壳之间无缝卷曲变形
  const grat2DList=[], gratSphList=[], gratColList=[];
  function pushSeg(l1,b1,l2,b2,bright){
    const a2 = hammer2D(l1,b1), c2 = hammer2D(l2,b2);
    const as = sphere3D(l1,b1,R_SKY), cs = sphere3D(l2,b2,R_SKY);
    grat2DList.push(a2[0],a2[1],a2[2], c2[0],c2[1],c2[2]);
    gratSphList.push(as[0],as[1],as[2], cs[0],cs[1],cs[2]);
    const col = bright ? [0.45,0.88,1.0] : [0.24,0.52,0.74];
    gratColList.push(col[0],col[1],col[2], col[0],col[1],col[2]);
  }
  [-60,-30,0,30,60].forEach(b=>{
    for(let l=-180; l<180; l+=4) pushSeg(l,b,l+4,b,b===0);
  });
  [-179.9,-120,-60,0,60,120,179.9].forEach(l=>{
    const edge = Math.abs(l) > 179;
    for(let b=-90; b<90; b+=3) pushSeg(l,b,l,b+3,edge);
  });
  const grat2D = new Float32Array(grat2DList);
  const gratSph = new Float32Array(gratSphList);
  const gratGeom = new THREE.BufferGeometry();
  gratGeom.setAttribute('position', new THREE.Float32BufferAttribute(gratSphList.slice(), 3));
  gratGeom.setAttribute('color', new THREE.Float32BufferAttribute(gratColList, 3));
  const gratMat = new THREE.LineBasicMaterial({
    vertexColors:true, transparent:true, opacity:0, depthWrite:false, blending:THREE.AdditiveBlending
  });
  const graticuleLines = new THREE.LineSegments(gratGeom, gratMat);
  graticuleLines.visible = false;
  graticuleLines.frustumCulled = false;
  scene.add(graticuleLines);

  // 消光位移视线彗尾：抽样 ~160 颗消光改正幅度大的样本
  const trailCandidates = [];
  rows.forEach((i,j)=>{ if(data.dg[i]/data.d[i]>1.5) trailCandidates.push(j); });
  const trailIndices = [];
  const trailStep = Math.max(1, Math.floor(trailCandidates.length / 160));
  for(let k=0; k<trailCandidates.length && trailIndices.length<160; k+=trailStep) trailIndices.push(trailCandidates[k]);
  const trailArr = new Float32Array(trailIndices.length * 6);
  const trailGeom = new THREE.BufferGeometry();
  trailGeom.setAttribute('position', new THREE.BufferAttribute(trailArr, 3));
  const trailMat = new THREE.LineBasicMaterial({
    color:0x7fd8ff, transparent:true, opacity:0, depthWrite:false, blending:THREE.AdditiveBlending
  });
  const trailLines = new THREE.LineSegments(trailGeom, trailMat);
  trailLines.visible = false;
  trailLines.frustumCulled = false;
  scene.add(trailLines);

  // 声化扫描雷达线（银经经线 / 三维光扇 / 径向距离波前）
  const SCAN_VERTS = 97;
  const scanArr = new Float32Array(SCAN_VERTS * 3);
  const scanGeom = new THREE.BufferGeometry();
  scanGeom.setAttribute('position', new THREE.BufferAttribute(scanArr, 3));
  const scanMat = new THREE.LineBasicMaterial({
    color:0x7ef4ff, transparent:true, opacity:0.65, depthWrite:false, blending:THREE.AdditiveBlending
  });
  const scannerLine = new THREE.Line(scanGeom, scanMat);
  scannerLine.visible = false;
  scannerLine.frustumCulled = false;
  scene.add(scannerLine);

  const skyTagDefs = [
    { key:'gc', l:0, b:0 },
    { key:'l90', l:90, b:0 },
    { key:'l270', l:-90, b:0 },
    { key:'ngp', l:0, b:88 },
    { key:'sgp', l:0, b:-88 },
    { key:'antiL', l:-179.5, b:0 },
    { key:'antiR', l:179.5, b:0 }
  ];
  const skyTagEls = {};
  document.querySelectorAll('#skyTags .sky-tag').forEach(el => { skyTagEls[el.dataset.tag] = el; });

  const sun=vec(8.15,0,0), center=vec(0,0,0);
  const chapters=[
    ['单星','一颗变星','这颗星每 '+data.P[example]+' 天亮暗一次。同一脉动模式下，周期越长，恒星通常越亮。利用这条周光关系，可以估计它本身的亮度。'],
    ['改正','消光改正','星际尘埃让星光变暗、变红，容易让我们高估距离。利用颜色信息修正消光，亮星沿视线移向新的估计位置。'],
    ['测距','量出星距','比较恒星本身的亮度和消光改正后的观测亮度，就能推算距离。刚才那颗星的估计距离为 '+data.d[example]+' 千秒差距。'],
    ['启程','从太阳出发','每颗星都有观测方向和距离。从太阳沿各自的方向走相应的距离，便能把这些星标在同一张三维图上。'],
    ['俯瞰','俯瞰银盘','从上方看，蓝、金、紫三色分别表示基频、一阶泛音和多模式。关闭示意星尘，可以单独观察样本分布。'],
    ['穿越','穿过银盘','沿 X 轴逐层查看厚度为 4 千秒差距的薄片。亮星大多贴近银道面，比较各片的高度分布，可以进一步研究盘面起伏。']
  ];
  const plane=new THREE.Mesh(new THREE.PlaneGeometry(38,6),new THREE.MeshBasicMaterial({
    color:0x45e9ed,transparent:true,opacity:.12,side:THREE.DoubleSide,depthWrite:false
  }));
  plane.rotation.y=Math.PI/2;
  scene.add(plane);
  // 近景球体为脉动示意，表面由连续三维噪声绘制。
  const surface = new THREE.Mesh(new THREE.SphereGeometry(1,80,56),new THREE.ShaderMaterial({
    uniforms:{clock:{value:0},brightness:{value:1}},
    vertexShader:`
      varying vec3 pos;
      varying vec3 n;
      void main(){
        pos=position;
        n=normalMatrix*normal;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      varying vec3 pos;
      varying vec3 n;
      uniform float clock;
      uniform float brightness;
      float hash(vec3 p){
        p=fract(p*.1031);
        p+=dot(p,p.yzx+33.33);
        return fract((p.x+p.y)*p.z);
      }
      float noise(vec3 p){
        vec3 i=floor(p), f=fract(p);
        f=f*f*(3.-2.*f);
        vec3 a=vec3(1.,0.,0.), b=a.yxz, c=a.yzx;
        return mix(mix(mix(hash(i),hash(i+a),f.x),mix(hash(i+b),hash(i+b+a),f.x),f.y),
          mix(mix(hash(i+c),hash(i+c+a),f.x),mix(hash(i+c+b),hash(i+c+b+a),f.x),f.y),f.z);
      }
      void main(){
        vec3 q=pos*7.+clock*.07;
        float s=.4*noise(q)+.3*noise(q*3.)+.2*noise(q*7.)+.1*noise(q*18.);
        float edge=pow(1.-max(0.,normalize(n).z),2.);
        vec3 color=mix(vec3(1.,.35,.07),vec3(1.,.99,.81),smoothstep(.14,.8,s));
        gl_FragColor=vec4((color*(1.-.25*edge)+vec3(.32,.12,.02)*edge)*brightness,1.);
      }`
  }));

  scene.add(surface);
  const sightline=new THREE.Line(
    new THREE.BufferGeometry().setFromPoints([sun,pointAt(targetIndex)]),
    new THREE.LineBasicMaterial({color:0xffd797,transparent:true,opacity:.95})
  );
  scene.add(sightline);
  const drawer=document.querySelector('aside');
  let t=0, playing=false, chapter=-1, selected=-1, yaw=0, pitch=0, zoom=1;
  let width,height,drag=null,previousU=-1,previousSlice=null;

  // 空间形态变换状态
  let morphActive=false, morphU=3, morphTarget=3, morphAuto=false, morphDwell=0, morphStageText=-1;
  const morphChapters=[
    ['2D天球','二维天球投影','这是我们在地球上看到的夜空（Hammer-Aitoff 等面积银道全景）。所有造父变星只有方向 (l, b)，没有远近之分。'],
    ['天球壳','三维天球壳','把二维全景图卷绕到以太阳为中心、半径 10 kpc 的等距天球面上。这仍是只含方向的“伪三维”。'],
    ['消光前3D','消光前的畸变银河','按未扣除尘埃消光的 G 波段周光关系赋予距离，尘埃令星光变暗，把内盘亮星沿视线拉成夸张的放射状尾迹。'],
    ['真实银盘','消光改正三维银河','改用 Wesenheit 组合星等扣除非色散消光后，亮星沿视线大幅收拢，呈现出扁平的银河盘面与外盘翘曲。']
  ];
  const camKeys=[
    { aim:vec(X_2D,0,0), angle:0, elev:0, radius:()=>34*Math.max(1,1.45/Math.max(0.5,camera.aspect)) },
    { aim:vec(8.15,0,0), angle:0.42, elev:0.30, radius:()=>28 },
    { aim:vec(4.0,0,0), angle:0.58, elev:0.46, radius:()=>50 },
    { aim:vec(0,0,0), angle:0.65, elev:0.52, radius:()=>35 }
  ];

  // 脉动星海状态
  let pulseOn=true, rateIdx=1, simDays=0;
  const rates=[2,5,15];

  // Web Audio 数据声化与雷达扫描状态
  let audioCtx=null, masterGain=null, delayNode=null;
  let sonarOn=false, sonarKind='lon', scanPos=-180, prevScan=-180, sonarAccum=0, lastSonarEff='lon';
  let crossedBucket=[];
  let highlightDirty=false;
  const SCALE_HZ=[110.00,130.81,146.83,164.81,196.00,220.00,261.63,293.66,329.63,392.00,440.00,523.25,587.33,659.25,783.99,880.00,1046.50,1174.66];
  const SCALE_NAMES=['A2','C3','D3','E3','G3','A3','C4','D4','E4','G4','A4','C5','D5','E5','G5','A5','C6','D6'];
  function ensureAudio(){
    const AC=window.AudioContext||window.webkitAudioContext;
    if(!AC) return null;
    if(!audioCtx){
      audioCtx=new AC();
      const comp=audioCtx.createDynamicsCompressor();
      comp.threshold.value=-18;
      comp.ratio.value=6;
      comp.connect(audioCtx.destination);
      masterGain=audioCtx.createGain();
      masterGain.gain.value=0.34;
      masterGain.connect(comp);
      delayNode=audioCtx.createDelay(1.0);
      delayNode.delayTime.value=0.26;
      const filter=audioCtx.createBiquadFilter();
      filter.type='lowpass';
      filter.frequency.value=1700;
      const fb=audioCtx.createGain();
      fb.gain.value=0.26;
      const wet=audioCtx.createGain();
      wet.gain.value=0.24;
      masterGain.connect(delayNode);
      delayNode.connect(filter);
      filter.connect(fb);
      fb.connect(delayNode);
      filter.connect(wet);
      wet.connect(comp);
    }
    if(audioCtx.state==='suspended') audioCtx.resume().catch(()=>{});
    return audioCtx;
  }
  function pitchForPeriod(P){
    const lo=Math.log10(0.8), hi=Math.log10(35);
    const norm=1-Math.max(0,Math.min(1,(Math.log10(Math.max(0.8,P))-lo)/(hi-lo)));
    const idx=Math.round(norm*(SCALE_HZ.length-1));
    return { hz:SCALE_HZ[idx], note:SCALE_NAMES[idx], idx };
  }
  function playStarTone(j, durationScale=1, gainScale=1){
    if(j<0||j>=N) return null;
    highlights[j]=1.0;
    highlightDirty=true;
    const i=rows[j];
    const info=pitchForPeriod(data.P[i]);
    const ctx=ensureAudio();
    if(!ctx||!masterGain) return info;
    const nowT=ctx.currentTime;
    const mode=data.mode[i];
    const amp=Math.min(1.2,data.amp[i]);
    const peak=(0.055+0.075*amp)*gainScale;
    const dur=0.42*durationScale;

    const env=ctx.createGain();
    env.gain.setValueAtTime(0.0001,nowT);
    env.gain.linearRampToValueAtTime(peak,nowT+0.018);
    env.gain.exponentialRampToValueAtTime(0.0008,nowT+dur);

    let dest=env;
    if(typeof ctx.createStereoPanner==='function'){
      const panner=ctx.createStereoPanner();
      const px=Math.max(-0.85,Math.min(0.85,starLam[j]/180));
      panner.pan.value=px;
      env.connect(panner);
      panner.connect(masterGain);
    } else {
      env.connect(masterGain);
    }

    const osc1=ctx.createOscillator();
    osc1.type='sine';
    osc1.frequency.setValueAtTime(info.hz,nowT);
    osc1.connect(dest);

    const osc2=ctx.createOscillator();
    const g2=ctx.createGain();
    if(mode==='FUNDAMENTAL'){
      osc2.type='triangle';
      osc2.frequency.setValueAtTime(info.hz*0.5,nowT);
      g2.gain.value=0.18;
    } else if(mode==='FIRST_OVERTONE'){
      osc2.type='sine';
      osc2.frequency.setValueAtTime(info.hz*2.0,nowT);
      g2.gain.value=0.25;
    } else {
      osc2.type='triangle';
      osc2.frequency.setValueAtTime(info.hz*1.498,nowT);
      g2.gain.value=0.22;
    }
    osc2.connect(g2);
    g2.connect(dest);

    osc1.start(nowT);
    osc2.start(nowT);
    osc1.stop(nowT+dur+0.05);
    osc2.stop(nowT+dur+0.05);
    osc1.onended=()=>{
      try{ osc1.disconnect(); osc2.disconnect(); g2.disconnect(); env.disconnect(); }catch(_){}
    };
    return info;
  }

  const smooth=x=>{x=Math.max(0,Math.min(1,x));return x*x*(3-2*x)};
  const ease=(a,b)=>smooth((t-a)/(b-a));
  const morphButtons=[...document.querySelectorAll('[data-morph]')];
  const morphSlider=$('morphSlider');
  function syncMorphUI(u){
    if(morphSlider && document.activeElement!==morphSlider) morphSlider.value=u.toFixed(2);
    const activeIdx=Math.max(0,Math.min(3,Math.round(u)));
    morphButtons.forEach((b,k)=>b.classList.toggle('active',k===activeIdx));
    $('morphAuto').setAttribute('aria-pressed',String(morphAuto));
  }
  function exitMorphMode(){
    if(!morphActive && !morphAuto) return;
    morphActive=false;
    morphAuto=false;
    morphStageText=-1;
    chapter=-1;
    document.body.classList.remove('morphing');
    $('skyTags').hidden=true;
    graticuleLines.visible=false;
    trailLines.visible=false;
    $('morphAuto').setAttribute('aria-pressed','false');
  }
  function resize(){
    width=innerWidth;height=innerHeight;
    const ratio=Math.min(devicePixelRatio,1.75);
    renderer.setPixelRatio(ratio);
    renderer.setSize(width,height,false);
    camera.aspect=width/height;
    layers.forEach(m=>m.uniforms.ratio.value=ratio);
  }
  resize();
  addEventListener('resize',resize);
  function setPlay(on){
    playing=on;
    document.body.classList.toggle('flying',on);
    $('play').textContent=on?'Ⅱ':'▶';
    $('fly').textContent=on?'Ⅱ　暂停漫游':t>0&&t<60?'▶　继续漫游':'▶　开始漫游';
  }
  function resetOrbit(){yaw=pitch=0;zoom=1}
  function toggle(){
    exitMorphMode();
    if(t>=60) t=0;
    if(!playing){resetOrbit();if(t>=10) closeStar()}
    setPlay(!playing);
  }
  function closeStar(){selected=-1;drawer.hidden=true;$('cursor').hidden=true}
  function drawCurve(i, phaseFrac){
    const c=$('curve').getContext('2d');
    c.clearRect(0,0,520,128);
    const amp=data.amp[i];
    const min=10**(-0.2*amp), max=1/min;
    const yAt=frac=>{
      const psi=tau*frac;
      const flux=10**(0.2*amp*Math.cos(psi+0.28*Math.sin(psi)));
      return 114-98*(flux-min)/(max-min);
    };
    c.beginPath();
    for(let x=0;x<=520;x++){
      const y=yAt(x/520);
      if(x===0) c.moveTo(x,y); else c.lineTo(x,y);
    }
    c.strokeStyle='#a5eaff';c.lineWidth=3;c.stroke();
    if(typeof phaseFrac==='number'){
      const px=Math.max(5,Math.min(515,phaseFrac*520));
      const py=yAt(phaseFrac);
      c.beginPath();
      c.moveTo(px,10);c.lineTo(px,120);
      c.strokeStyle='rgba(255,218,152,0.28)';c.lineWidth=1.5;c.stroke();
      c.beginPath();
      c.arc(px,py,5.5,0,tau);
      c.fillStyle='#ffda98';c.fill();
      c.lineWidth=2;c.strokeStyle='#ffffff';c.stroke();
    }
  }
  function inspect(j){
    selected=j;
    const i=rows[j];
    drawer.hidden=false;
    drawer.querySelector('h2').textContent=data.sid[i];
    const pitchInfo=pitchForPeriod(data.P[i]);
    $('kind').textContent=modes[data.mode[i]][0]+' · 经典造父变星 · 音高 '+pitchInfo.note;
    const facts=[['周期',data.P[i]+' 天'],['峰峰振幅',data.amp[i]+' mag']];
    if(!morphActive && chapter===0) facts.push(['观测星等',data.G[i]+' mag'],['脉动模式',modes[data.mode[i]][0]]);
    else facts.push(['改正前',data.dg[i]+' kpc'],['改正后',data.d[i]+' kpc']);
    drawer.querySelector('dl').innerHTML=facts.map(([k,v])=>'<div><dt>'+k+'</dt><dd>'+v+'</dd></div>').join('');
    $('lab').href='relation.html?layer=main&sid='+data.sid[i];
    const phaseFrac=((simDays/periods[j]+phases[j]/tau)%1+1)%1;
    drawCurve(i,phaseFrac);
  }
  chapters.forEach(([label],i)=>{
    const button=document.createElement('button');
    button.textContent=label;
    button.onclick=()=>{exitMorphMode();resetOrbit();closeStar();chapter=-1;t=[0,17,25,34,45,55][i];setPlay(false)};
    $('stops').append(button);
  });
  $('play').onclick=$('fly').onclick=toggle;
  $('seek').oninput=()=>{exitMorphMode();closeStar();chapter=-1;resetOrbit();t=+$('seek').value;setPlay(false)};
  $('close').onclick=closeStar;
  $('art').onclick=()=>{art.visible=!art.visible;$('art').setAttribute('aria-pressed',art.visible)};
  $('home').onclick=()=>{exitMorphMode();resetOrbit();closeStar();chapter=-1;t=0;setPlay(false)};
  $('full').hidden=!document.fullscreenEnabled;
  $('full').onclick=async()=>{
    try {
      if(document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      $('full').textContent='全屏不可用';
    }
  };
  document.onfullscreenchange=()=>{$('full').textContent=document.fullscreenElement?'退出全屏':'⛶　全屏'};

  // 空间形态变换控件
  morphButtons.forEach(btn=>{
    btn.onclick=()=>{
      setPlay(false);
      closeStar();
      morphActive=true;
      morphAuto=false;
      morphTarget=+btn.dataset.morph;
      morphStageText=-1;
      resetOrbit();
      syncMorphUI(morphU);
    };
  });
  morphSlider.oninput=()=>{
    setPlay(false);
    closeStar();
    morphActive=true;
    morphAuto=false;
    morphU=morphTarget=+morphSlider.value;
    syncMorphUI(morphU);
  };
  $('morphAuto').onclick=()=>{
    setPlay(false);
    closeStar();
    if(morphAuto){
      morphAuto=false;
    } else {
      morphActive=true;
      morphAuto=true;
      morphDwell=0.6;
      if(morphU>=2.95){ morphU=0; }
      morphTarget=Math.min(3,Math.floor(morphU)+1);
      if(Math.abs(morphU-Math.round(morphU))<0.02 && morphU<3){
        morphTarget=Math.round(morphU)+1;
      }
      resetOrbit();
    }
    syncMorphUI(morphU);
  };

  // 脉动星海控件
  $('pulseBtn').onclick=()=>{
    pulseOn=!pulseOn;
    $('pulseBtn').setAttribute('aria-pressed',String(pulseOn));
  };
  $('rateBtn').onclick=()=>{
    if(!pulseOn){
      pulseOn=true;
      $('pulseBtn').setAttribute('aria-pressed','true');
    } else {
      rateIdx=(rateIdx+1)%rates.length;
    }
    $('rateBtn').textContent=rates[rateIdx]+' 天/秒';
  };

  // 银河数据声化控件
  $('hearStar').onclick=()=>{
    if(selected<0) return;
    const info=playStarTone(selected,1.35,1.15);
    if(info){
      const old=$('hearStar').textContent;
      $('hearStar').textContent='♪ '+info.note+' · '+Math.round(info.hz)+' Hz';
      clearTimeout($('hearStar')._t);
      $('hearStar')._t=setTimeout(()=>{$('hearStar').textContent=old;},1200);
    }
  };
  $('sonarBtn').onclick=()=>{
    sonarOn=!sonarOn;
    $('sonarBtn').setAttribute('aria-pressed',String(sonarOn));
    $('sonarMode').hidden=!sonarOn;
    $('sonarReadout').hidden=!sonarOn;
    scannerLine.visible=sonarOn;
    crossedBucket=[];
    sonarAccum=0;
    if(sonarOn){
      ensureAudio();
      const uNow=morphActive?morphU:(2+ease(14,20));
      const eff=uNow<1.5?'lon':sonarKind;
      lastSonarEff=eff;
      scanPos=prevScan=eff==='lon'?-180:0;
      $('sonarReadout').textContent=eff==='lon'?'扫描银经 -180°…':'径向声纳 0.0 kpc…';
    }
  };
  $('sonarMode').onclick=()=>{
    sonarKind=sonarKind==='lon'?'rad':'lon';
    $('sonarMode').textContent=sonarKind==='lon'?'雷达: 银经':'雷达: 径向';
    scanPos=prevScan=sonarKind==='lon'?-180:0;
    crossedBucket=[];
    sonarAccum=0;
  };

  sky.onpointerdown=e=>{setPlay(false);sky.setPointerCapture(e.pointerId);drag={x:e.clientX,y:e.clientY,yaw,pitch}};
  sky.onpointermove=e=>{
    if(!drag)return;
    yaw=drag.yaw-(e.clientX-drag.x)*.006;
    pitch=drag.pitch+(e.clientY-drag.y)*.005;
  };
  sky.onpointercancel=()=>{drag=null};
  sky.onpointerup=e=>{
    if(!drag)return;
    const moved=Math.hypot(e.clientX-drag.x,e.clientY-drag.y);
    drag=null;
    if(moved>5)return;
    // 按实际投影拾取近景球体，兼容缩放和手机视口的镜头偏移。
    if(surface.visible){
      const ray=new THREE.Raycaster();
      ray.setFromCamera({x:2*e.clientX/width-1,y:1-2*e.clientY/height},camera);
      if(ray.intersectObject(surface).length) return inspect(targetIndex);
    }
    let best=16, hit=-1;
    rows.forEach((i,j)=>{
      if(catalog.geometry.attributes.diameter.array[j]===0)return;
      const v=project(pointAt(j));
      if(Math.abs(v.z)>1)return;
      const dist=Math.hypot(v.x-e.clientX,v.y-e.clientY);
      if(dist<best){best=dist;hit=j}
    });
    if(hit>=0)inspect(hit);else closeStar();
  };
  sky.onwheel=e=>{e.preventDefault();setPlay(false);zoom=Math.max(.07,Math.min(4,zoom*Math.exp(e.deltaY*.001)))};
  addEventListener('keydown',e=>{
    if(e.key==='Escape')closeStar();
    if(e.code==='Space'&&e.target===document.body){e.preventDefault();toggle()}
  });
  function project(v){
    v.project(camera);v.x=(v.x+1)*width/2;v.y=(1-v.y)*height/2;return v;
  }
  function pin(id,world,offset){
    const v=project(world.clone()),node=$(id);
    node.hidden=Math.abs(v.z)>1||v.y<85||v.y>height-165||v.x<0||v.x>width-75;
    node.style.transform='translate('+(v.x+offset)+'px,'+(v.y+offset-22)+'px)';
  }
  function updateSkyTags(u){
    const show = morphActive && u < 1.55;
    const container=$('skyTags');
    container.hidden=!show;
    if(!show) return;
    const s = smooth(Math.min(1, u));
    const fade = u <= 1.0 ? 1.0 : 1.0 - smooth((u - 1.0) / 0.55);
    container.style.opacity = fade.toFixed(3);
    skyTagDefs.forEach(def=>{
      const el=skyTagEls[def.key];
      if(!el) return;
      if(def.key==='antiR' && u>0.75){ el.hidden=true; return; }
      const p2=hammer2D(def.l,def.b);
      const ps=sphere3D(def.l,def.b,R_SKY*1.04);
      const wx=p2[0]+(ps[0]-p2[0])*s;
      const wy=p2[1]+(ps[1]-p2[1])*s;
      const wz=p2[2]+(ps[2]-p2[2])*s;
      const v=project(vec(wx,wy,wz));
      const hide=Math.abs(v.z)>1||v.y<70||v.y>height-155||v.x<20||v.x>width-20;
      el.hidden=hide;
      if(!hide) el.style.transform='translate('+v.x.toFixed(1)+'px,'+v.y.toFixed(1)+'px) translate(-50%,-50%)';
    });
  }
  function updateStars(u,slice){
    if(previousU===u && previousSlice===slice)return;
    previousU=u;previousSlice=slice;
    const size=catalog.geometry.attributes.diameter;
    const pArr=points.array;
    let A=posTrue, B=posTrue, s=0;
    if(u<=1){ A=pos2D; B=posSphere; s=smooth(u); }
    else if(u<=2){ A=posSphere; B=posUnred; s=smooth(u-1); }
    else { A=posUnred; B=posTrue; s=smooth(u-2); }
    const inv=1-s;
    let count=0;
    for(let j=0;j<N;j++){
      const o=j*3;
      const x=A[o]*inv+B[o]*s;
      const y=A[o+1]*inv+B[o+1]*s;
      const z=A[o+2]*inv+B[o+2]*s;
      pArr[o]=x; pArr[o+1]=y; pArr[o+2]=z;
      const visible=slice===null||Math.abs(x-slice)<2;
      size.array[j]=visible?sizes[j]:0;
      if(visible)count++;
    }
    points.needsUpdate=size.needsUpdate=true;
    plane.visible=slice!==null;
    if(plane.visible)plane.position.x=slice;
    $('count').textContent=(plane.visible?'切片内 ':'主层样本 ')+count.toLocaleString()+' 颗';

    // 更新天球经纬网格
    if(morphActive && u<2.05){
      const sg=smooth(Math.min(1,u));
      const gPos=gratGeom.attributes.position.array;
      for(let k=0;k<gPos.length;k++) gPos[k]=grat2D[k]+(gratSph[k]-grat2D[k])*sg;
      gratGeom.attributes.position.needsUpdate=true;
      gratMat.opacity=u<=1?0.42:0.42*(1-smooth(u-1));
      graticuleLines.visible=gratMat.opacity>0.01;
    } else {
      graticuleLines.visible=false;
    }

    // 更新视线位移彗尾
    if(morphActive && u>1.03 && u<2.97){
      let tOp=0;
      for(let m=0;m<trailIndices.length;m++){
        const j=trailIndices[m];
        const o=j*3, to=m*6;
        const baseArr=u<=2?posSphere:posUnred;
        trailArr[to]=baseArr[o]; trailArr[to+1]=baseArr[o+1]; trailArr[to+2]=baseArr[o+2];
        trailArr[to+3]=pArr[o]; trailArr[to+4]=pArr[o+1]; trailArr[to+5]=pArr[o+2];
      }
      trailGeom.attributes.position.needsUpdate=true;
      if(u<=2) tOp=0.24*Math.sin(Math.PI*(u-1))+0.12*smooth(u-1);
      else tOp=0.28*(1-smooth(u-2));
      trailMat.opacity=tOp;
      trailLines.visible=tOp>0.01;
    } else {
      trailLines.visible=false;
    }
    syncMorphUI(u);
  }
  function updateSonar(dt, u){
    if(!sonarOn){ scannerLine.visible=false; return; }
    const effKind = u < 1.5 ? 'lon' : sonarKind;
    if(effKind !== lastSonarEff){
      lastSonarEff=effKind;
      scanPos=prevScan=effKind==='lon'?-180:0;
      crossedBucket=[];
    }
    scannerLine.visible=true;
    const pArr=points.array;
    const diam=catalog.geometry.attributes.diameter.array;
    if(effKind==='lon'){
      prevScan=scanPos;
      scanPos+=dt*45;
      let wrapped=false;
      if(scanPos>=180){ scanPos-=360; wrapped=true; }
      // 更新银经扫描线 / 三维光扇几何
      if(u<=1){
        const sg=smooth(u);
        for(let k=0;k<SCAN_VERTS;k++){
          const b=-90+(180*k)/(SCAN_VERTS-1);
          const p2=hammer2D(scanPos,b), ps=sphere3D(scanPos,b,R_SKY*1.01);
          scanArr[k*3]=p2[0]+(ps[0]-p2[0])*sg;
          scanArr[k*3+1]=p2[1]+(ps[1]-p2[1])*sg;
          scanArr[k*3+2]=p2[2]+(ps[2]-p2[2])*sg;
        }
      } else {
        const lDeg=((scanPos%360)+360)%360;
        const radMax=36;
        scanArr[0]=8.15; scanArr[1]=0; scanArr[2]=0;
        for(let k=1;k<SCAN_VERTS-1;k++){
          const b=-22+(44*(k-1))/(SCAN_VERTS-3);
          const pt=sphere3D(lDeg,b,radMax);
          scanArr[k*3]=pt[0]; scanArr[k*3+1]=pt[1]; scanArr[k*3+2]=pt[2];
        }
        const end=(SCAN_VERTS-1)*3;
        scanArr[end]=8.15; scanArr[end+1]=0; scanArr[end+2]=0;
      }
      scanGeom.attributes.position.needsUpdate=true;
      for(let j=0;j<N;j++){
        if(diam[j]===0) continue;
        const lam=starLam[j];
        const hit=wrapped ? (lam>=prevScan || lam<scanPos) : (lam>=prevScan && lam<scanPos);
        if(hit){
          highlights[j]=1.0;
          highlightDirty=true;
          crossedBucket.push(j);
        }
      }
    } else {
      prevScan=scanPos;
      scanPos+=dt*7.5;
      let wrapped=false;
      if(scanPos>45){ scanPos=0; wrapped=true; }
      for(let k=0;k<SCAN_VERTS;k++){
        const a=(tau*k)/(SCAN_VERTS-1);
        scanArr[k*3]=8.15+scanPos*Math.cos(a);
        scanArr[k*3+1]=0;
        scanArr[k*3+2]=scanPos*Math.sin(a);
      }
      scanGeom.attributes.position.needsUpdate=true;
      if(!wrapped){
        for(let j=0;j<N;j++){
          if(diam[j]===0) continue;
          const o=j*3;
          const rNow=Math.hypot(pArr[o]-8.15,pArr[o+1],pArr[o+2]);
          if(rNow>=prevScan && rNow<scanPos){
            highlights[j]=1.0;
            highlightDirty=true;
            crossedBucket.push(j);
          }
        }
      }
    }
    sonarAccum+=dt;
    if(sonarAccum>=0.072){
      sonarAccum=0;
      if(crossedBucket.length>0){
        const hitCount=crossedBucket.length;
        crossedBucket.sort((a,b)=>amps[b]-amps[a]);
        const jTop=crossedBucket[0];
        const info=playStarTone(jTop,1.0,1.0);
        if(hitCount>=18){
          const j2=crossedBucket[Math.min(crossedBucket.length-1,Math.floor(hitCount/3))];
          playStarTone(j2,0.85,0.65);
        }
        const Pval=data.P[rows[jTop]].toFixed(1);
        const note=info?info.note:'-';
        if(effKind==='lon'){
          const lStr=(scanPos>=0?'+':'')+String(Math.round(scanPos)).padStart(3,'0')+'°';
          $('sonarReadout').textContent='l='+lStr+' · P='+Pval+'d · '+note;
        } else {
          $('sonarReadout').textContent='r='+scanPos.toFixed(1)+'kpc · 命中 '+hitCount+'颗 · '+note;
        }
        crossedBucket=[];
      }
    }
  }
  function interpCamKey(u){
    const clamped=Math.max(0,Math.min(3,u));
    const idx=Math.min(2,Math.floor(clamped));
    const f=smooth(clamped-idx);
    const a=camKeys[idx], b=camKeys[idx+1];
    return {
      aim: a.aim.clone().lerp(b.aim,f),
      angle: a.angle+(b.angle-a.angle)*f,
      elev: a.elev+(b.elev-a.elev)*f,
      radius: a.radius()+(b.radius()-a.radius())*f
    };
  }
  // 镜头在银心坐标系里移动，距离单位为 kpc。
  function frame(now){
    const dt=Math.min(0.1,Math.max(0,(now-last)/1000));
    last=now;
    if(playing){
      t=Math.min(60,t+dt);
      if(t===60)setPlay(false);
    }
    if(pulseOn){
      simDays+=dt*rates[rateIdx];
    }
    catalogMat.uniforms.simDays.value=simDays;
    const psTarget=pulseOn?1:0;
    catalogMat.uniforms.pulseStrength.value+=(psTarget-catalogMat.uniforms.pulseStrength.value)*Math.min(1,dt*6);

    // 形态变换插值与自动演化
    if(morphActive){
      if(morphAuto){
        if(morphDwell>0){
          morphDwell-=dt;
        } else {
          const step=dt*0.42;
          if(morphU<morphTarget){
            morphU=Math.min(morphTarget,morphU+step);
            if(Math.abs(morphU-morphTarget)<1e-4){
              if(morphTarget<3){ morphTarget++; morphDwell=1.0; }
              else { morphAuto=false; syncMorphUI(morphU); }
            }
          }
        }
      } else if(Math.abs(morphU-morphTarget)>0.001){
        const diff=morphTarget-morphU;
        const move=Math.sign(diff)*Math.min(Math.abs(diff),dt*1.35);
        morphU+=move;
      } else {
        morphU=morphTarget;
      }
    }

    const mobile=width<780;
    let uNow=morphActive?morphU:(2+ease(14,20));
    let landing=0;
    if(morphActive){
      document.body.classList.add('morphing');
      const stage=Math.max(0,Math.min(3,Math.round(uNow)));
      if(stage!==morphStageText){
        morphStageText=stage;
        document.querySelector('h1').textContent=morphChapters[stage][1];
        $('description').textContent=morphChapters[stage][2];
      }
      updateStars(uNow,null);
      sightline.visible=false;
      $('examplePin').hidden=true;
      $('estimate').hidden=uNow<0.9;
      if(uNow>=0.9){
        if(uNow<1.05){
          $('estimate').textContent='天球等距 R = '+R_SKY.toFixed(2)+' kpc';
        } else if(uNow<=2){
          const f=smooth(uNow-1);
          const cur=R_SKY+(medDg-R_SKY)*f;
          $('estimate').textContent='当前中位距离 '+cur.toFixed(2)+' kpc（天球 10.00 → 未改正 '+medDg.toFixed(2)+'）';
        } else {
          const f=smooth(uNow-2);
          const cur=medDg+(medDw-medDg)*f;
          $('estimate').textContent='当前中位距离 '+cur.toFixed(2)+' kpc（未改正 '+medDg.toFixed(2)+' → 改正后 '+medDw.toFixed(2)+'）';
        }
      }
      const ck=interpCamKey(uNow);
      const angle=ck.angle+yaw;
      const elevation=Math.min(1.55,Math.max(-1.5,ck.elev+pitch));
      const radius=ck.radius*zoom;
      camera.position.copy(ck.aim).add(vec(Math.cos(angle)*Math.cos(elevation),Math.sin(elevation),Math.sin(angle)*Math.cos(elevation)).multiplyScalar(radius));
      camera.lookAt(ck.aim);
      const xShift=mobile?0:-width*(0.13-0.02*smooth(uNow));
      const yShift=mobile?height*0.05:height*0.03;
      camera.setViewOffset(width,height,xShift,yShift,width,height);
      camera.updateMatrixWorld();
      const dustFade=smooth((uNow-2.15)/0.75);
      art.children[1].material.uniforms.gain.value=.49*dustFade;
      art.children[2].material.uniforms.gain.value=.022*dustFade;
      sunBeacon.material.uniforms.gain.value=uNow<0.6?0:2*smooth((uNow-0.6)/0.35);
      gcBeacon.material.uniforms.gain.value=uNow<2.1?0:2*smooth((uNow-2.1)/0.35);
      surface.visible=false;
      catalogMat.uniforms.gain.value=1.45;
      updateSkyTags(uNow);
    } else {
      const index=Math.min(5,Math.floor(t/10));
      if(index!==chapter){
        chapter=index;
        document.querySelector('h1').textContent=chapters[index][1];
        $('description').textContent=chapters[index][2];
        [...$('stops').children].forEach((node,j)=>node.classList.toggle('active',j===index));
        if(index===0 && width>=1000)inspect(targetIndex);else closeStar();
      }
      $('seek').value=t;
      $('time').textContent=t<60?'00:'+String(Math.floor(t)).padStart(2,'0'):'01:00';
      const blend=ease(14,20);
      uNow=2+blend;
      const slice=index===5?-8+16*ease(50,60):null;
      updateStars(uNow,slice);
      const distance=data.dg[example]*(1-blend)+data.d[example]*blend;
      sightline.visible=t>=13 && t<30;
      $('estimate').hidden=!sightline.visible;
      if(sightline.visible){
        const end=pointAt(targetIndex);
        const attr=sightline.geometry.attributes.position;
        attr.setXYZ(1,end.x,end.y,end.z);
        attr.needsUpdate=true;
        $('estimate').textContent=(index===1?'距离估计变化　':'改正后距离　')+distance.toFixed(2)+' kpc';
      }
      const approach=ease(27,32)-ease(32,40);
      landing=1-ease(9,14);
      const measuring=ease(10,14)-ease(26,30);
      const midpoint=sun.clone().lerp(pointAt(targetIndex),.5);
      const aim=center.clone().lerp(midpoint,measuring).lerp(sun,approach).lerp(pointAt(targetIndex),1-(1-landing)**3);
      const angle=.55+(t-10)*.048+2.8*landing+yaw;
      const elevation=Math.min(1.55,Math.max(-1.5,.49+.78*ease(39,46)-1.18*ease(46,53)+.17*landing+pitch));
      const wideRadius=33-30*approach-12*measuring-9*ease(47,54)+10*Math.min(approach,measuring);
      const radius=wideRadius*(.4/wideRadius)**landing*Math.max(landing*.38,zoom);
      camera.position.copy(aim).add(vec(Math.cos(angle)*Math.cos(elevation),Math.sin(elevation),Math.sin(angle)*Math.cos(elevation)).multiplyScalar(radius));
      camera.lookAt(aim);
      camera.setViewOffset(width,height,mobile?0:-width*.11*(1-landing),mobile?-height*.065:0,width,height);
      camera.updateMatrixWorld();
      art.children[1].material.uniforms.gain.value=.49-.37*ease(49,51);
      art.children[2].material.uniforms.gain.value=.022-.018*ease(49,51);
      sunBeacon.material.uniforms.gain.value=2;
      gcBeacon.material.uniforms.gain.value=2;
      surface.visible=landing>.55;
      if(surface.visible){
        const phase=now*.001*tau/data.P[example];
        const flux=10**(-.2*data.amp[example]*Math.cos(phase));
        surface.material.uniforms.brightness.value=.65+.35*flux;
        surface.material.uniforms.clock.value=now*.001;
        surface.rotation.y=now*.00009;
        surface.position.copy(pointAt(targetIndex));
        surface.scale.setScalar(.072*(1-ease(9,11))*(1+.045*Math.sin(phase)));
      }
      // 单星特写期间压暗其余点，拉远后再展示整组测距。
      catalogMat.uniforms.gain.value=1.45*(1-.94*landing);
      $('skyTags').hidden=true;
    }

    updateSonar(dt,uNow);
    // 衰减高亮闪烁
    if(highlightDirty){
      const decay=Math.exp(-dt*4.2);
      let anyActive=false;
      for(let j=0;j<N;j++){
        if(highlights[j]>0.005){
          highlights[j]*=decay;
          if(highlights[j]>0.005) anyActive=true; else highlights[j]=0;
        }
      }
      catalogGeom.attributes.highlight.needsUpdate=true;
      highlightDirty=anyActive;
    }
    layers.forEach(m=>m.uniforms.elapsed.value=now*.00065);
    renderer.render(scene,camera);

    if(morphActive){
      if(uNow<0.6){ $('sun').hidden=$('center').hidden=true; }
      else if(uNow<2.1){ pin('sun',sun,2); $('center').hidden=true; }
      else { pin('sun',sun,2); pin('center',center,2); }
    } else {
      pin('sun',sun,2);pin('center',center,2);
      if(landing>.5) $('sun').hidden=$('center').hidden=true;
      if(sightline.visible)pin('examplePin',pointAt(targetIndex),2);
      else $('examplePin').hidden=true;
    }
    if(selected>=0 && !drawer.hidden){
      const v=project(pointAt(selected));
      const outOfBand=v.y<75||v.y>height-165||v.x<12||v.x>width-12;
      $('cursor').hidden=Math.abs(v.z)>1 || outOfBand || (selected===targetIndex && landing>.95);
      $('cursor').style.transform='translate('+(v.x-12)+'px,'+(v.y-12)+'px)';
      const phaseFrac=((simDays/periods[selected]+phases[selected]/tau)%1+1)%1;
      drawCurve(rows[selected],phaseFrac);
    }
    requestAnimationFrame(frame);
  }
  let last=performance.now();
  document.addEventListener('visibilitychange',()=>{last=performance.now()});
  requestAnimationFrame(frame);

  // 供自动化验证脚本与复核脚本读取的只读调试接口
  window.__GALAXY_DEBUG__ = {
    getState: () => ({
      count: N, morphActive, morphU, morphTarget, morphAuto,
      pulseOn, rate: rates[rateIdx], simDays,
      sonarOn, sonarKind, scanPos,
      drawerOpen: !drawer.hidden, selected,
      maxHighlight: highlights.reduce((m,v)=>v>m?v:m,0),
      medDg, medDw
    }),
    setMorph: (u) => {
      setPlay(false);
      closeStar();
      morphActive = true;
      morphAuto = false;
      morphU = morphTarget = Math.max(0, Math.min(3, Number(u)));
      morphStageText = -1;
      document.body.classList.add('morphing');
      resetOrbit();
      updateStars(morphU, null);
      syncMorphUI(morphU);
    },
    inspectStar: (j) => inspect(j|0),
    getPositionsSummary: () => {
      const pArr = points.array;
      let minX=Infinity, maxX=-Infinity, minY=Infinity, maxY=-Infinity, minZ=Infinity, maxZ=-Infinity;
      const dists = [];
      for(let j=0;j<N;j++){
        const x=pArr[j*3], y=pArr[j*3+1], z=pArr[j*3+2];
        if(x<minX) minX=x; if(x>maxX) maxX=x;
        if(y<minY) minY=y; if(y>maxY) maxY=y;
        if(z<minZ) minZ=z; if(z>maxZ) maxZ=z;
        dists.push(Math.hypot(x-8.15, y, z));
      }
      dists.sort((a,b)=>a-b);
      const mid = dists.length>>1;
      return {
        n: N, minX, maxX, minY, maxY, minZ, maxZ,
        distMin: dists[0],
        distMed: dists.length%2 ? dists[mid] : (dists[mid-1]+dists[mid])/2,
        distMax: dists[dists.length-1]
      };
    },
    triggerSonarTest: (j=0) => {
      playStarTone(j, 0.3, 0.01);
      return { highlight: highlights[j], note: pitchForPeriod(data.P[rows[j]]).note };
    }
  };
})();
