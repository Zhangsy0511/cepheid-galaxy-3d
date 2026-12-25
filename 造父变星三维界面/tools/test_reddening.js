// 周光—消光对照页真实浏览器回归：拟合复算、筛选、个例、敏感性、跨页和移动布局。
const http = require('http');
const fs = require('fs');
const path = require('path');
function getJSON(url, method = 'GET') {
  return new Promise((resolve, reject) => {
    const req = http.request(url, { method }, res => {
      let data = ''; res.on('data', c => data += c);
      res.on('end', () => { try { resolve(JSON.parse(data)); } catch (e) { reject(e); } });
    });
    req.on('error', reject); req.end();
  });
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const pages = await getJSON('http://127.0.0.1:9333/json/list');
  const page = pages.find(p => p.type === 'page');
  if (!page) throw new Error('NO_PAGE');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise(r => ws.addEventListener('open', r));
  let id = 0; const pending = {}; const errors = []; const badResponses = [];
  ws.addEventListener('message', e => {
    const m = JSON.parse(e.data);
    if (m.id && pending[m.id]) { pending[m.id](m); delete pending[m.id]; }
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
    if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') errors.push(m.params.entry.text);
    if (m.method === 'Network.responseReceived' && m.params.response.status >= 400) badResponses.push(m.params.response.status + ' ' + m.params.response.url);
  });
  const send = (method, params = {}) => new Promise(resolve => {
    const next = ++id; pending[next] = resolve;
    ws.send(JSON.stringify({ id: next, method, params }));
  });
  const ev = async expression => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text);
    return r.result?.result?.value;
  };
  const out = [];
  const check = (name, condition, detail = '') => {
    out.push((condition ? 'PASS ' : 'FAIL ') + name + (detail ? ' :: ' + detail : ''));
  };
  async function shot(name, full = false) {
    let params = { format: 'png', captureBeyondViewport: full };
    if (full) {
      const metrics = await send('Page.getLayoutMetrics');
      const size = metrics.result.cssContentSize;
      params.clip = { x: 0, y: 0, width: size.width, height: size.height, scale: 1 };
    }
    const result = await send('Page.captureScreenshot', params);
    fs.writeFileSync(path.join(__dirname, name), Buffer.from(result.result.data, 'base64'));
  }
  await send('Runtime.enable'); await send('Log.enable'); await send('Page.enable'); await send('Network.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: 'http://127.0.0.1:7100/reddening.html' });
  await sleep(5000);
  const initial = await ev(`({fitN:document.getElementById('fitN').textContent,fitR2:document.getElementById('fitR2').textContent,cases:document.querySelectorAll('.case-choice').length,caseSid:document.getElementById('caseSid').textContent,plots:['fitPlot','residPlot','distCmp','ratioScatter','latitudePlot','casePlot','sensitivityPlot'].map(id=>document.getElementById(id).data?.length||0)})`);
  check('初始拟合与七幅图', initial.fitN === '2,337' && initial.fitR2 === '0.9605' && initial.plots.every(n => n >= 1), JSON.stringify(initial));
  check('六类典型个例', initial.cases === 6 && /^\d+$/.test(initial.caseSid.replace(/\D/g, '')), initial.caseSid);

  await ev(`document.getElementById('fitMode').value='overtone';document.getElementById('fitBand').value='g';document.getElementById('fitApply').click()`);
  await sleep(500);
  const modeFit = await ev(`({n:document.getElementById('fitN').textContent,r2:document.getElementById('fitR2').textContent})`);
  check('泛音 G 分模式复算', modeFit.n === '1,931' && modeFit.r2 === '0.8778', JSON.stringify(modeFit));
  await ev(`document.getElementById('fitPMax').value=2;document.getElementById('fitApply').click()`);
  await sleep(400);
  const limited = await ev(`Number(document.getElementById('fitN').textContent.replace(/,/g,''))`);
  check('周期范围限制后重新拟合', limited > 3 && limited < 1931, 'N=' + limited);
  await ev(`document.getElementById('fitReset').click()`);
  await sleep(400);

  await ev(`document.getElementById('distMode').value='FUNDAMENTAL';document.getElementById('distMode').dispatchEvent(new Event('change'))`);
  await sleep(600);
  const fundCount = await ev(`window.REDDENING_DEBUG.filteredIndices().length`);
  check('基频可靠距离筛选', fundCount === 2393, 'N=' + fundCount);
  await ev(`document.getElementById('latFilter').value='low';document.getElementById('latFilter').dispatchEvent(new Event('change'));document.getElementById('distMetric').value='ag';document.getElementById('distMetric').dispatchEvent(new Event('change'))`);
  await sleep(500);
  const lowLatCount = await ev(`window.REDDENING_DEBUG.filteredIndices().length`);
  check('银纬与指标筛选', lowLatCount > 0 && lowLatCount < fundCount, '低银纬基频 N=' + lowLatCount);

  await ev(`document.querySelector('[data-case-id="outlier"]').click()`);
  await sleep(500);
  const outlier = await ev(`({sid:document.getElementById('caseSid').textContent,quality:document.getElementById('caseQuality').textContent,href:document.getElementById('caseRelation').href})`);
  check('异常远距档案与跨页参数', outlier.quality.includes('低可靠') && outlier.href.includes('band=w') && outlier.href.includes('sid='), outlier.sid);
  await ev(`document.getElementById('muOffset').value='0.13';document.getElementById('muOffset').dispatchEvent(new Event('input'))`);
  await sleep(400);
  const sens = await ev(`({factor:document.getElementById('sensFactor').textContent,value:document.getElementById('muOffsetVal').textContent})`);
  check('金属丰度零点敏感性', sens.factor.includes('6.2') && sens.value.includes('0.13'), JSON.stringify(sens));
  await shot('qa_reddening_full.png', true);

  const caseHref = outlier.href;
  await send('Page.navigate', { url: caseHref });
  await sleep(5000);
  const relation = await ev(`({band:document.getElementById('plBand').value,modeBand:document.getElementById('modeBand').value,source:document.getElementById('caseSource').textContent,hidden:document.getElementById('caseSource').hidden,gl:!!document.querySelector('#starMount canvas'),pl:document.getElementById('plPlot').data?.length||0,mode:document.getElementById('plMode').data?.length||0})`);
  check('个例跨页与近距 W 对照', relation.band === 'w' && relation.modeBand === 'w' && !relation.hidden && relation.source.includes('Gaia DR3') && relation.gl && relation.pl === 3 && relation.mode === 4, JSON.stringify(relation));
  await shot('qa_relation_case.png', false);

  await send('Page.navigate', { url: 'http://127.0.0.1:7100/reddening.html' });
  await sleep(4000);
  await send('Emulation.setDeviceMetricsOverride', { width: 375, height: 812, deviceScaleFactor: 1, mobile: true });
  await sleep(1000);
  const mobile = await ev(`({width:innerWidth,scroll:document.documentElement.scrollWidth,controls:[...document.querySelectorAll('button,select')].every(e=>e.getBoundingClientRect().width>0)})`);
  check('375px 无横向溢出且控件存在', mobile.scroll <= mobile.width && mobile.controls, JSON.stringify(mobile));
  await shot('qa_reddening_mobile.png', false);

  check('浏览器无脚本错误', errors.length === 0, [...new Set(errors)].join(' | '));
  check('浏览器无 404/5xx', badResponses.length === 0, [...new Set(badResponses)].join(' | '));
  console.log(out.join('\n'));
  ws.close();
  process.exit(out.some(x => x.startsWith('FAIL')) ? 1 : 0);
})().catch(e => { console.error('ERR', e.stack || e.message); process.exit(2); });
