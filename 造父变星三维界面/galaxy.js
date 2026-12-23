(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const sky = $('sky');
  const data = window.CEPHEID_DATA.main;
  const renderer = new THREE.WebGLRenderer({canvas:sky, antialias:true});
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
  const catalog=field(scene,xyz,rgb,sizes,1.45);
  const points=catalog.geometry.attributes.position;
  field(scene,[8.15,0,0,0,0,0],[1,.77,.35,1,.89,.72],[30,36],2);
  const pointAt=j=>vec(0,0,0).fromBufferAttribute(points,j);
  const targetIndex=rows.findIndex(i=>data.d[i]>6 && data.d[i]<11 && Math.abs(data.z[i])>.4 && data.amp[i]>.6);
  const target=pointAt(targetIndex);
  const sun=vec(8.15,0,0), center=vec(0,0,0);
  const chapters=[
    ['启程','穿行银河','从太阳出发，沿着造父变星的光迹，看清银河系的盘面与翘曲。'],
    ['测距','星尘与距离','尘埃让星光变暗。此刻亮星按未改正距离排列，部分样本移出了视野。'],
    ['改正','光迹回落','按两套测距结果插值，观察亮星沿视线回到改正后的位置。这是距离估计的变化。'],
    ['俯瞰','俯瞰银盘','蓝色为基频，金色为一阶泛音，紫色为多模式。旋臂星尘为示意背景。'],
    ['穿越','穿过银盘','镜头降至盘面附近。青色光带标出沿 X 轴移动的切片，片内亮星依次显现。'],
    ['单星','一颗变星','靠近一颗造父变星，查看它的周期、振幅与改正后的距离。']
  ];
  const plane=new THREE.Mesh(new THREE.PlaneGeometry(38,6),new THREE.MeshBasicMaterial({
    color:0x45e9ed,transparent:true,opacity:.12,side:THREE.DoubleSide,depthWrite:false
  }));
  plane.rotation.y=Math.PI/2;
  scene.add(plane);
  // 近景球体为脉动示意，表面由连续三维噪声绘制。
  const surface = new THREE.Mesh(new THREE.SphereGeometry(1,80,56),new THREE.ShaderMaterial({
    uniforms:{clock:{value:0}},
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
        gl_FragColor=vec4(color*(1.-.25*edge)+vec3(.32,.12,.02)*edge,1.);
      }`
  }));
  surface.position.copy(target);
  scene.add(surface);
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
    if(!playing){resetOrbit();if(t<50) closeStar()}
    setPlay(!playing);
  }
  function closeStar(){selected=-1;drawer.hidden=true;$('cursor').hidden=true}
  function inspect(j){
    selected=j;
    const i=rows[j];
    drawer.hidden=false;
    drawer.querySelector('h2').textContent=data.sid[i];
    $('kind').textContent=modes[data.mode[i]][0]+' · 经典造父变星';
    const facts=[['周期',data.P[i]+' 天'],['峰峰振幅',data.amp[i]+' mag'],['改正前',data.dg[i]+' kpc'],['改正后',data.d[i]+' kpc']];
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
    button.onclick=()=>{resetOrbit();closeStar();chapter=-1;t=[0,16,25,35,45,59][i];setPlay(false)};
    $('stops').append(button);
  });
  $('play').onclick=$('fly').onclick=toggle;
  $('seek').oninput=()=>{closeStar();chapter=-1;resetOrbit();t=+$('seek').value;setPlay(false)};
  $('close').onclick=closeStar;
  $('art').onclick=()=>{art.visible=!art.visible;$('art').setAttribute('aria-pressed',art.visible)};
  $('home').onclick=()=>{resetOrbit();closeStar();t=0;setPlay(false)};
  $('full').onclick=()=>document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen();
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
    let best=16, hit=-1;
    rows.forEach((i,j)=>{
      if(catalog.geometry.attributes.diameter.array[j]===0)return;
      const v=project(pointAt(j));
      if(Math.abs(v.z)>1)return;
      const dist=Math.hypot(v.x-e.clientX,v.y-e.clientY);
      if(dist<best){best=dist;hit=j}
    });
    if(t>=58 && Math.hypot(e.clientX-width/2,e.clientY-height*.5)<height*.23)inspect(targetIndex);
    else if(hit>=0)inspect(hit);else closeStar();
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
      if(index===5 && width>=780)inspect(targetIndex);else closeStar();
    }
    $('seek').value=t;
    $('time').textContent=t<60?'00:'+String(Math.floor(t)).padStart(2,'0'):'01:00';
    const blend=1-ease(10,15)+ease(20,30);
    const slice=index===4?-8+16*ease(40,50):null;
    updateStars(blend,slice);
    const approach=ease(0,4)-ease(4,10);
    const landing=ease(50,59);
    const aim=center.clone().lerp(sun,approach).lerp(target,1-(1-landing)**3);
    const angle=.55+t*.048+yaw;
    const elevation=Math.min(1.55,Math.max(-1.5,.49+.78*ease(29,36)-1.18*ease(36,43)+.17*landing+pitch));
    const wideRadius=33-30*approach+19*(1-blend)-9*ease(37,44);
    const radius=wideRadius*(.4/wideRadius)**landing*Math.max(landing*.38,zoom);
    camera.position.copy(aim).add(vec(Math.cos(angle)*Math.cos(elevation),Math.sin(elevation),Math.sin(angle)*Math.cos(elevation)).multiplyScalar(radius));
    camera.lookAt(aim);
    const mobile=width<780;
    camera.setViewOffset(width,height,mobile?0:-width*.11*(1-landing),mobile?-height*.065:0,width,height);
    camera.updateMatrixWorld();
    layers.forEach(m=>m.uniforms.elapsed.value=now*.00065);
    art.children[1].material.uniforms.gain.value=.49-.37*ease(39,41)+.37*ease(49,51);
    art.children[2].material.uniforms.gain.value=.022-.018*ease(39,41)+.018*ease(49,51);
    surface.visible=landing>.55;
    if(surface.visible){
      const phase=now*.001*tau/data.P[targetIndex];
      surface.material.uniforms.clock.value=now*.001;
      surface.rotation.y=now*.00009;
      surface.scale.setScalar(.072*ease(55,59)*(1+.045*Math.sin(phase)));
    }
    renderer.render(scene,camera);
    pin('sun',sun,2);pin('center',center,2);
    if(selected>=0){
      const v=project(pointAt(selected));
      $('cursor').hidden=Math.abs(v.z)>1 || (selected===targetIndex && landing>.95);
      $('cursor').style.transform='translate('+(v.x-12)+'px,'+(v.y-12)+'px)';
    }
    requestAnimationFrame(frame);
  }
  let last=performance.now();
  requestAnimationFrame(frame);
})();
