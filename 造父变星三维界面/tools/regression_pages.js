// 单页无头回归：收集异常/报错，做就绪性检查并截图
// 用法: node regression_pages.js <index.html|relation.html> <截图名.png>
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
  const file = process.argv[2];
  const shot = process.argv[3];
  const list = await getJSON('http://127.0.0.1:9333/json/list');
  const page = list.find(t => t.type === 'page' && t.url.includes(file)) || list.find(t => t.type === 'page');
  if (!page) { console.log('NO_PAGE'); return; }
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let id = 0; const pending = {};
  const errors = [];
  let ctxId = null;
  ws.addEventListener('message', e => {
    const m = JSON.parse(e.data);
    if (m.id && pending[m.id]) { pending[m.id](m); delete pending[m.id]; }
    if (m.method === 'Runtime.executionContextCreated') { ctxId = m.params.context.id; }
    if (m.method === 'Runtime.exceptionThrown') {
      const ed = m.params.exceptionDetails;
      errors.push('EXC: ' + ((ed.exception || {}).description || ed.text));
    } else if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') {
      errors.push('LOG: ' + m.params.entry.text);
    } else if (m.method === 'Console.messageAdded' && m.params.message.level === 'error') {
      errors.push('CONSOLE: ' + m.params.message.text);
    }
  });
  const send = (m, p) => new Promise(res => { const i = ++id; pending[i] = res; ws.send(JSON.stringify({ id: i, method: m, params: p })); });
  await new Promise(r => ws.addEventListener('open', r));
  await send('Runtime.enable'); await send('Log.enable'); await send('Page.enable');

  const ev = async expr => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, contextId: ctxId || undefined });
    if (r.result && r.result.exceptionDetails) return 'EXC:' + ((r.result.exceptionDetails.exception || {}).description || r.result.exceptionDetails.text);
    return r.result && r.result.result ? r.result.result.value : null;
  };

  await sleep(3500);
  const check = file === 'index.html'
    ? `(function(){var D=window.CEPHEID_DATA;var ids=['view3d','subHist','subTop','subSide'];var plots=ids.map(function(id){var g=document.getElementById(id);return g&&g._fullData?g._fullData.length:0;});return {n:D.main.sid.length+D.near.sid.length, plots:plots, low:D.meta.reddening.low_after};})()`
    : file === 'reddening.html'
    ? `(function(){function tr(id){var g=document.getElementById(id);return g&&g._fullData?g._fullData.length:-1;}var R=window.CEPHEID_DATA.meta.reddening;return {med:R.dist_after_median, low:R.low_after, rows:document.querySelectorAll('#fitRows tr').length, charts:[tr('distCmp'),tr('ratioScatter')]};})()`
    : `(function(){var m=document.getElementById('starMount');function tr(id){var g=document.getElementById(id);return g&&g._fullData?g._fullData.length:-1;}return {gl:!!(m&&m.querySelector('canvas')), opts:document.getElementById('presetSel').options.length, pl:[tr('plPlot'),tr('plMode')]};})()`;

  const result = await ev(check);
  const shotMsg = await send('Page.captureScreenshot', { format: 'png' });
  const shotPath = path.isAbsolute(shot) ? shot : path.join(__dirname, shot);
  fs.mkdirSync(path.dirname(shotPath), { recursive: true });
  fs.writeFileSync(shotPath, Buffer.from(shotMsg.result.data, 'base64'));
  console.log(file, '| CHECK:', JSON.stringify(result), '| ERRORS:', errors.length ? errors.join(' || ') : 'none');
  ws.close();
  // ws.close() 只是发起关闭握手，Chrome 侧连接不会立刻释放，事件循环仍被占用，
  // 脚本会挂住不退出（表现为「跑完了但一直不返回」）。显式退出。
  process.exit(0);
})().catch(e => console.log('ERR', e.message));
