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

  const rows=[], xyz=[], rgb=[], sizes=[];
  const modes={FUNDAMENTAL:['基频',[.48,.84,1]],FIRST_OVERTONE:['一阶泛音',[1,.67,.32]],MULTI:['多模式',[.88,.57,1]]};
  data.sid.forEach((sid,i)=>{
    if(data.flag[i]!=='ok'||data.d[i]>40) return;
    rows.push(i);
    xyz.push(8.15-data.x[i],data.z[i],-data.y[i]);
    rgb.push(...modes[data.mode[i]][1]);
    sizes.push(5+Math.min(1,data.amp[i])*10);
  });
  if(!rows.length) return unavailable('星表中没有符合 40 kpc 距离条件的主层样本。');
  const catalog=field(scene,xyz,rgb,sizes,1.45);
  const points=catalog.geometry.attributes.position;
  field(scene,[8.15,0,0,0,0,0],[1,.77,.35,1,.89,.72],[30,36],2);
  const pointAt=j=>vec(0,0,0).fromBufferAttribute(points,j);
  // targetIndex 是渲染点下标，读取未筛选目录字段时必须使用 example。
  const targetIndex=Math.max(0,rows.findIndex(i=>data.sid[i]==='4316782057716383232'));
  const example=rows[targetIndex];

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
  let width,height,drag=null,previousBlend=-1,previousSlice=null;
  const smooth=x=>{x=Math.max(0,Math.min(1,x));return x*x*(3-2*x)};
  const ease=(a,b)=>smooth((t-a)/(b-a));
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
    if(t>=60) t=0;
    if(!playing){resetOrbit();if(t>=10) closeStar()}
    setPlay(!playing);
  }
  function closeStar(){selected=-1;drawer.hidden=true;$('cursor').hidden=true}
  function inspect(j){
    selected=j;
    const i=rows[j];
    drawer.hidden=false;
    drawer.querySelector('h2').textContent=data.sid[i];
    $('kind').textContent=modes[data.mode[i]][0]+' · 经典造父变星';
    const facts=[['周期',data.P[i]+' 天'],['峰峰振幅',data.amp[i]+' mag']];
    if(chapter===0) facts.push(['观测星等',data.G[i]+' mag'],['脉动模式',modes[data.mode[i]][0]]);
    else facts.push(['改正前',data.dg[i]+' kpc'],['改正后',data.d[i]+' kpc']);
    drawer.querySelector('dl').innerHTML=facts.map(([k,v])=>'<div><dt>'+k+'</dt><dd>'+v+'</dd></div>').join('');
    $('lab').href='relation.html?layer=main&sid='+data.sid[i];
    const c=$('curve').getContext('2d');
    c.clearRect(0,0,520,128);c.beginPath();
    for(let x=0;x<=520;x++){
      const flux=10**(-.2*data.amp[i]*Math.cos(tau*x/520));
      const min=10**(-.2*data.amp[i]);
      c.lineTo(x,116-104*(flux-min)/(1/min-min));
    }
    c.strokeStyle='#a5eaff';c.lineWidth=3;c.stroke();
  }
  chapters.forEach(([label],i)=>{
    const button=document.createElement('button');
    button.textContent=label;
    button.onclick=()=>{resetOrbit();closeStar();chapter=-1;t=[0,17,25,34,45,55][i];setPlay(false)};
    $('stops').append(button);
  });
  $('play').onclick=$('fly').onclick=toggle;
  $('seek').oninput=()=>{closeStar();chapter=-1;resetOrbit();t=+$('seek').value;setPlay(false)};
  $('close').onclick=closeStar;
  $('art').onclick=()=>{art.visible=!art.visible;$('art').setAttribute('aria-pressed',art.visible)};
  $('home').onclick=()=>{resetOrbit();closeStar();chapter=-1;t=0;setPlay(false)};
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
    node.hidden=Math.abs(v.z)>1||v.y<85||v.y>height-145||v.x<0||v.x>width-75;
    node.style.transform='translate('+(v.x+offset)+'px,'+(v.y+offset-22)+'px)';
  }
  function updateStars(blend,slice){
    if(previousBlend===blend && previousSlice===slice)return;
    previousBlend=blend;previousSlice=slice;
    const size=catalog.geometry.attributes.diameter;
    let count=0;
    rows.forEach((i,j)=>{
      const k=1+(data.dg[i]/data.d[i]-1)*(1-blend);
      const x=8.15-data.x[i]*k;
      points.setXYZ(j,x,data.z[i]*k,-data.y[i]*k);
      const visible=slice===null||Math.abs(x-slice)<2;
      size.array[j]=visible?sizes[j]:0;
      if(visible)count++;
    });
    points.needsUpdate=size.needsUpdate=true;
    plane.visible=slice!==null;
    if(plane.visible)plane.position.x=slice;
    $('count').textContent=(plane.visible?'切片内 ':'主层样本 ')+count.toLocaleString()+' 颗';
  }
  // 镜头在银心坐标系里移动，距离单位为 kpc。
  function frame(now){
    if(playing){
      t=Math.min(60,t+Math.max(0,(now-last)/1000));
      if(t===60)setPlay(false);
    }
    last=now;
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
    const slice=index===5?-8+16*ease(50,60):null;
    updateStars(blend,slice);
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
    const landing=1-ease(9,14);
    const measuring=ease(10,14)-ease(26,30);
    const midpoint=sun.clone().lerp(pointAt(targetIndex),.5);
    const aim=center.clone().lerp(midpoint,measuring).lerp(sun,approach).lerp(pointAt(targetIndex),1-(1-landing)**3);
    const angle=.55+(t-10)*.048+2.8*landing+yaw;
    const elevation=Math.min(1.55,Math.max(-1.5,.49+.78*ease(39,46)-1.18*ease(46,53)+.17*landing+pitch));
    const wideRadius=33-30*approach-12*measuring-9*ease(47,54)+10*Math.min(approach,measuring);
    const radius=wideRadius*(.4/wideRadius)**landing*Math.max(landing*.38,zoom);
    camera.position.copy(aim).add(vec(Math.cos(angle)*Math.cos(elevation),Math.sin(elevation),Math.sin(angle)*Math.cos(elevation)).multiplyScalar(radius));
    camera.lookAt(aim);
    const mobile=width<780;
    camera.setViewOffset(width,height,mobile?0:-width*.11*(1-landing),mobile?-height*.065:0,width,height);
    camera.updateMatrixWorld();
    layers.forEach(m=>m.uniforms.elapsed.value=now*.00065);
    art.children[1].material.uniforms.gain.value=.49-.37*ease(49,51);
    art.children[2].material.uniforms.gain.value=.022-.018*ease(49,51);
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
    catalog.material.uniforms.gain.value=1.45*(1-.94*landing);
    renderer.render(scene,camera);
    pin('sun',sun,2);pin('center',center,2);
    if(landing>.5) $('sun').hidden=$('center').hidden=true;
    if(sightline.visible)pin('examplePin',pointAt(targetIndex),2);
    else $('examplePin').hidden=true;
    if(selected>=0){
      const v=project(pointAt(selected));
      $('cursor').hidden=Math.abs(v.z)>1 || (selected===targetIndex && landing>.95);
      $('cursor').style.transform='translate('+(v.x-12)+'px,'+(v.y-12)+'px)';
    }
    requestAnimationFrame(frame);
  }
  let last=performance.now();
  document.addEventListener('visibilitychange',()=>{last=performance.now()});
  requestAnimationFrame(frame);
})();
