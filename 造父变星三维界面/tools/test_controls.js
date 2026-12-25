// 控件与筛选功能断言：距离滑杆 / 低可靠层 / Z 夸张 / 视角预设 / 柱体点击
const http = require('http');
const fs = require('fs');
const path = require('path');
const timeout = setTimeout(() => { console.error('FAIL 控件回归超时'); process.exit(1); }, 90000);
function getJSON(url) {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => { let d = ''; res.on('data', c => d += c); res.on('end', () => resolve(JSON.parse(d))); }).on('error', reject);
  });
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const list = await getJSON('http://127.0.0.1:9333/json/list');
  const page = list.find(t => t.type === 'page' && new URL(t.url).pathname.endsWith('/index.html'));
  if (!page) throw new Error('未找到 index.html，请先在调试端口 9333 打开三维结构探索页');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let id = 0; const pending = {};
  ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pending[m.id]) { pending[m.id](m); delete pending[m.id]; } });
  const send = (m, p) => new Promise(res => { const i = ++id; pending[i] = res; ws.send(JSON.stringify({ id: i, method: m, params: p })); });
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve);
    ws.addEventListener('error', () => reject(new Error('CDP 连接失败')));
  });
  const ev = async expr => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.result && r.result.exceptionDetails) {
      const e = r.result.exceptionDetails;
      throw new Error((e.exception && e.exception.description) || e.text);
    }
    return r.result && r.result.result ? r.result.result.value : null;
  };
  const out = [];
  const check = (name, cond, detail) => out.push((cond ? 'PASS ' : 'FAIL ') + name + (detail ? ' :: ' + detail : ''));

  // 每次从全新页面开始，避免上一轮残留的切片或图层状态影响断言。
  await send('Page.navigate', { url: 'http://127.0.0.1:7100/index.html' });
  await sleep(1800);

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

  // E 视角预设：俯视保留 0.002 弧度倾角以避免万向锁，X 分量约 0.0031。
  await ev(`document.getElementById('camTop').click();'ok'`);
  await sleep(900);
  const e = await ev(`JSON.stringify(document.getElementById('view3d').layout.scene.camera.eye)`);
  check('俯视预设', Math.abs(JSON.parse(e).x) < 0.005 && Math.abs(JSON.parse(e).y) < 1e-6 && Math.abs(JSON.parse(e).z) > 1.4, 'eye ' + e);

  await ev(`document.getElementById('camSide').click();'ok'`);
  await sleep(600);
  const e2 = await ev(`JSON.stringify(document.getElementById('view3d').layout.scene.camera.eye)`);
  check('侧视预设', Math.abs(JSON.parse(e2).x) < 1e-6 && JSON.parse(e2).y < -1.4, 'eye ' + e2);

  // 先切预设再手动旋转，筛选重绘不能把相机退回预设。
  const point = await ev(`(() => {
    const r = view3d.getBoundingClientRect();
    return {x:r.left + r.width * .6, y:r.top + r.height * .35};
  })()`);
  const drag = (type, i) => send('Input.dispatchMouseEvent', {
    type, x:point.x + 10*i, y:point.y + 4*i, button:'left',
    buttons:type === 'mouseReleased' ? 0 : 1, clickCount:1
  });
  await drag('mousePressed', 0);
  for (let i = 1; i <= 8; i++) await drag('mouseMoved', i);
  await drag('mouseReleased', 8);
  await sleep(650);
  const camera = () => ev('view3d._fullLayout.scene._scene.getCamera().eye');
  const rotated = await camera();
  await ev("showLow.click(); 'ok'");
  await sleep(650);
  const filtered = await camera();
  check('切换图层保留旋转视角', Math.abs(rotated.x) > .01 &&
    ['x','y','z'].every(k => Math.abs(rotated[k] - filtered[k]) < 1e-4),
    JSON.stringify(rotated) + ' → ' + JSON.stringify(filtered));

  await ev(`document.getElementById('camOblique').click();'ok'`);
  await sleep(900);

  // 直接测量银心在画布上的位置，避免只检查模拟的 Plotly 相机参数。
  const center = () => ev(`(() => {
    const pin = document.querySelector('.gl3d-pin-gc').getBoundingClientRect();
    const box = view3d.getBoundingClientRect();
    return [pin.x - box.x, pin.y - box.y];
  })()`);
  const before = await center();
  await ev("panMode.click(); 'ok'");
  await drag('mousePressed', 0);
  for (let i = 1; i <= 8; i++) await drag('mouseMoved', i);
  await drag('mouseReleased', 8);
  await sleep(500);
  const moved = await center();
  check('平移跟随指针', Math.abs(moved[0]-before[0]-80)<2 && Math.abs(moved[1]-before[1]-32)<2,
    JSON.stringify(before) + ' → ' + JSON.stringify(moved));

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
  const binN = await ev(`[CEPHEID_DATA.main, CEPHEID_DATA.near].reduce((n,s) => n+s.d.filter(d=>d>=2 && d<3).length,0)`);
  check('柱体点击筛选', f.includes('已选中 ' + binN + ' 颗'), f);
  const after = await center();
  check('筛选后保持平移', Math.hypot(after[0]-moved[0], after[1]-moved[1]) < 1);
  await ev("panMode.click(); 'ok'");

  const clickBin = async (index, shift) => {
    const pos = await ev(`(() => {
      const r = subHist.querySelector('.bglayer rect.bg').getBoundingClientRect();
      return {x:r.left + r.width * (${index} + 0.5) / subHist.data[0].x.length, y:r.bottom - 25};
    })()`);
    for (const type of ['mousePressed','mouseReleased']) {
      await send('Input.dispatchMouseEvent', {...pos, type, button:'left', modifiers:shift ? 8 : 0, clickCount:1});
    }
    await sleep(450);
    return ev('selInfo.textContent');
  };
  const sum = binN + await ev('subHist.data.reduce((n,t)=>n+t.y[4],0)');
  const added = await clickBin(4, true);
  check('Shift 追加并去重', added.includes('已选中 ' + sum + ' 颗') && await clickBin(4, true) === added, added);
  const mainOnly = await ev("subHist.emit('plotly_legendclick',{curveNumber:1}); subHist.data[0].y[2]");
  const visible = await clickBin(2, false);
  check('点击柱体排除隐藏图层', visible.includes('已选中 ' + mainOnly + ' 颗'), visible);
  await ev("subHist.emit('plotly_legendclick',{curveNumber:1}); 'ok'");

  const shot = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(__dirname, 'shot_controls.png'), Buffer.from(shot.result.data, 'base64'));

  // 在距离下限测试导览，默认示例星改正前为 11.559 kpc，改正后为 9.730 kpc。
  await ev(`dmax.value=10; dmax.dispatchEvent(new Event('input',{bubbles:true})); 'ok'`);
  await sleep(700);
  const first = await ev(`tour.click(); pauseTour.click(); [source.textContent, archive.hidden, blend.value]`);
  const third = await ev(`next.click(); next.click(); [source.textContent, archive.hidden, blend.value]`);
  check('导览前后追踪同一颗星', first[0] && first[0] === third[0] && !first[1] && !third[1]
    && first[2] === '0' && third[2] === '100', first[0] + ' → ' + third[0]);
  const slice = await ev(`next.click(); next.click(); next.click();
    [sectionTools.hidden, axis.value, Number(position.value), Number(widthKpc.value), sliceStats.textContent]`);
  const inSlice = await ev(`[CEPHEID_DATA.main, CEPHEID_DATA.near].reduce((sum,s) =>
    sum+s.x.filter((x,i)=>s.d[i]<=10 && Math.abs(8.15-x+8)<=2).length,0)`);
  check('第六幕切片', !slice[0] && slice[1] === 'X' && slice[2] === -8 && slice[3] === 4 &&
    (inSlice ? slice[4].startsWith(inSlice + ' 颗') : slice[4].includes('暂无样本')), JSON.stringify(slice));
  await ev(`tour.click(); 'ok'`);
  await ev(`dmax.value=40; dmax.dispatchEvent(new Event('input',{bubbles:true})); 'ok'`);
  await sleep(700);
  const count = await ev(`[CEPHEID_DATA.main, CEPHEID_DATA.near].reduce((sum,s) =>
    sum+s.x.filter((x,i)=>s.d[i]<=40 && Math.abs(8.15-x+8)<=2).length,0)`);
  const stats = await ev('sliceStats.textContent');
  check('扩大距离上限后恢复片内样本', count > 0 && stats.startsWith(count + ' 颗'), stats);

  console.log(out.join('\n'));
  clearTimeout(timeout);
  ws.close();
  process.exit(out.some(line => line.startsWith('FAIL')) ? 1 : 0);
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
