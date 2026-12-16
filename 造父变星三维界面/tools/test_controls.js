// 控件与筛选功能断言：距离滑杆 / 低可靠层 / Z 夸张 / 视角预设 / 柱体点击
const http = require('http');
const fs = require('fs');
const path = require('path');
function getJSON(url) {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => { let d = ''; res.on('data', c => d += c); res.on('end', () => resolve(JSON.parse(d))); }).on('error', reject);
  });
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const list = await getJSON('http://127.0.0.1:9333/json/list');
  const page = list.find(t => t.url && t.url.indexOf('index.html') >= 0);
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let id = 0; const pending = {};
  ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pending[m.id]) { pending[m.id](m); delete pending[m.id]; } });
  const send = (m, p) => new Promise(res => { const i = ++id; pending[i] = res; ws.send(JSON.stringify({ id: i, method: m, params: p })); });
  await new Promise(r => ws.addEventListener('open', r));
  const ev = async expr => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.result && r.result.exceptionDetails) {
      const e = r.result.exceptionDetails;
      return 'EXC:' + ((e.exception && e.exception.description) || e.text);
    }
    return r.result && r.result.result ? r.result.result.value : null;
  };
  const out = [];
  const check = (name, cond, detail) => out.push((cond ? 'PASS ' : 'FAIL ') + name + (detail ? ' :: ' + detail : ''));

  // A 初始状态
  const init = await ev(`(function(){
    var g3=document.getElementById('view3d'), gh=document.getElementById('subHist');
    return {traces:g3.data.map(function(t){return t.name+':'+(t.x?t.x.length:0);}).join(' | '),
            xrange:JSON.stringify(gh.layout.xaxis.range), dmax:document.getElementById('dmaxVal').textContent};
  })()`);
  check('初始渲染', /主层 · 基频/.test(init.traces) && /\[0,40\]/.test(init.xrange || ''), JSON.stringify(init));

  // B 距离上限滑块 -> 60
  await ev(`(function(){var s=document.getElementById('dmax');s.value=60;s.dispatchEvent(new Event('input',{bubbles:true}));return 'ok';})()`);
  await sleep(700);
  const b = await ev(`(function(){
    var g3=document.getElementById('view3d'), gh=document.getElementById('subHist');
    var n=g3.data.filter(function(t){return /主层/.test(t.name);}).reduce(function(a,t){return a+t.x.length;},0);
    return {main:n, xrange:JSON.stringify(gh.layout.xaxis.range), cam:JSON.stringify(g3.layout.scene.xaxis.range)};
  })()`);
  const expectMain = await ev(`(function(){var d=window.CEPHEID_DATA.main;var c=0;for(var i=0;i<d.d.length;i++){if(d.flag[i]==='ok'&&d.d[i]<=60)c++;}return c;})()`);
  check('距离滑杆 60 kpc', b.main === expectMain && /\[0,60\]/.test(b.xrange), '主层点数 ' + b.main + ' / 期望 ' + expectMain + ' ; hist ' + b.xrange);

  // C 低可靠性层开关
  await ev(`(function(){var c=document.getElementById('showLow');c.checked=true;c.dispatchEvent(new Event('change',{bubbles:true}));return 'ok';})()`);
  await sleep(700);
  const c = await ev(`(function(){var t=document.getElementById('view3d').data.filter(function(x){return /低可靠性/.test(x.name||'');})[0];return t?t.x.length:-1;})()`);
  const lowExpect = await ev(`window.CEPHEID_DATA.meta.reddening.low_after`);
  check('低可靠性层显示', c === lowExpect, '>100kpc 点数 ' + c + ' / 期望 ' + lowExpect);

  // D Z 夸张：必须是「相对关闭状态」真的放大 5 倍，且不越过封顶。
  // 原来只断言 z > 0.3，而关闭状态本身就可能是 0.28，勾选后 0.347 也能过 ——
  // 于是「点开却看不出变化」这个 bug 一直没被测试发现。改为测比值。
  const zOff = await ev(`(function(){var c=document.getElementById('zexag');c.checked=false;c.dispatchEvent(new Event('change',{bubbles:true}));return 'ok';})()`);
  await sleep(500);
  const zA = parseFloat(await ev(`JSON.stringify(document.getElementById('view3d').layout.scene.aspectratio.z)`));
  await ev(`(function(){var c=document.getElementById('zexag');c.checked=true;c.dispatchEvent(new Event('change',{bubbles:true}));return 'ok';})()`);
  await sleep(500);
  const zB = parseFloat(await ev(`JSON.stringify(document.getElementById('view3d').layout.scene.aspectratio.z)`));
  // 封顶 1.9：未触顶时应严格是 5 倍，触顶后必须显著大于关闭值
  const ratio = zB / zA;
  const capped = Math.abs(zB - 1.9) < 1e-6;
  check('Z 夸张 ×5', zB > zA && (capped ? ratio > 2 : Math.abs(ratio - 5) < 0.05),
        'off=' + zA + ' on=' + zB + ' ratio=' + ratio.toFixed(2) + (capped ? ' (已封顶 1.9)' : ''));

  // E 视角预设：俯视（相机眼位为 EYE_SCALE=1.55 的归一化坐标，断言轴向后只检查量级）
  await ev(`document.getElementById('camTop').click();'ok'`);
  await sleep(600);
  const e = await ev(`JSON.stringify(document.getElementById('view3d').layout.scene.camera.eye)`);
  check('俯视预设', Math.abs(JSON.parse(e).x) < 1e-6 && Math.abs(JSON.parse(e).y) < 1e-6 && Math.abs(JSON.parse(e).z) > 1.4, 'eye ' + e);

  await ev(`document.getElementById('camSide').click();'ok'`);
  await sleep(600);
  const e2 = await ev(`JSON.stringify(document.getElementById('view3d').layout.scene.camera.eye)`);
  check('侧视预设', Math.abs(JSON.parse(e2).x) < 1e-6 && JSON.parse(e2).y < -1.4, 'eye ' + e2);

  await ev(`document.getElementById('camOblique').click();'ok'`);
  await sleep(600);

  // F 柱体点击筛选（按坐标轴映射算出「3 kpc 柱」内部的像素位置，避免版面变动后固定坐标失效）
  const bar = await ev(`(function(){
    var gd=document.getElementById('subHist');
    var fl=gd._fullLayout, ax=fl.xaxis, ay=fl.yaxis;
    var bg=gd.querySelector('.bglayer rect.bg');
    var bb=bg?bg.getBoundingClientRect():null;
    if(!bb||!ax||!ay) return null;
    var axr=ax.range.slice();
    var fx=(2.5-axr[0])/(axr[1]-axr[0]);
    return {x: bb.left+fx*bb.width, y: bb.bottom-bb.height*0.25, xv:2.5, yv:'25%'};
  })()`);
  if (bar) {
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: bar.x, y: bar.y, button: 'left', clickCount: 1 });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: bar.x, y: bar.y, button: 'left', clickCount: 1 });
  }
  await sleep(1200);
  const f = await ev(`document.getElementById('selInfo').textContent`);
  check('柱体点击筛选', /已选中/.test(f), (bar ? '点击 (' + Math.round(bar.x) + ',' + Math.round(bar.y) + ')' : '未找到柱体') + ' ; ' + f);

  const shot = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(__dirname, 'shot_controls.png'), Buffer.from(shot.result.data, 'base64'));

  console.log(out.join('\n'));
  ws.close();
})().catch(e => console.log('ERR', e.message));
