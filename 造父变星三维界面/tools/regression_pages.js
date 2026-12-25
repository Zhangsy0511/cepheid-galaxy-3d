// 用法：node regression_pages.js <index.html|relation.html|galaxy.html|reddening.html> <截图名.png>
// 在独立的调试浏览器中运行，实验室断言会操作预设和滑块。
const fs = require('node:fs');
const path = require('node:path');

// 这些函数在页面的默认执行环境运行。
const checks = {
  'index.html': () => {
    const plots = ['view3d', 'subHist', 'subTop', 'subSide'].map(id => document.getElementById(id)._fullData.length);
    const surfaces = view3d.data.filter(t => t.type === 'surface');
    const paired = surfaces.every(t => t.legendgroup && view3d.data.some(p =>
      p.type === 'scatter3d' && p.legendgroup === t.legendgroup));
    const {main, near, meta} = window.CEPHEID_DATA;
    return {ok: plots.every(n => n > 0) && surfaces.length > 0 && paired,
      n: main.sid.length + near.sid.length, plots, low: meta.reddening.low_after};
  },
  'galaxy.html': () => {
    const d = window.CEPHEID_DATA.main;
    const rows = d.d.filter((v,i) => v <= 40 && d.flag[i] === 'ok').length;
    const stops = document.querySelectorAll('#stops button').length;
    const count = Number(document.getElementById('count').textContent.replace(/\D/g, ''));
    const gl = !document.getElementById('sky').hidden && !!document.querySelector('#sky').width;
    return {ok: gl && stops === 6 && count === rows && rows > 0, gl, stops, count};
  },
  'reddening.html': () => {
    const rows = document.querySelectorAll('#fitRows tr').length;
    const charts = ['distCmp','ratioScatter'].map(id => document.getElementById(id)._fullData.length);
    const r = window.CEPHEID_DATA.meta.reddening;
    const med = Number(document.getElementById('stMed').textContent);
    return {ok: rows === 4 && charts[0] === 2 && charts[1] >= 2 && med === Number(r.dist_after_median.toFixed(2)),
      med, low: r.low_after, rows, charts};
  },
  'relation.html': () => {
    const gl = !!document.querySelector('#starMount canvas');
    const opts = presetSel.options.length;
    const pl = [plPlot._fullData.length, plMode._fullData.length];
    return {ok: gl && opts === 4 && pl[0] === 3 && pl[1] === 4, gl, opts, pl};
  }
};

function checkLock() {
  if (!plLock.checked) plLock.click();
  const matches = () => {
    const logP = Math.log10(Number(pSlider.value));
    const pl = CEPHEID_DATA.meta.near_pl[plBand.value];
    const expected = pl.slope * logP + pl.intercept;
    return Math.abs(Number(mSlider.value) - expected) < 1e-8 &&
      Math.abs(plPlot.data[2].y[0] - expected) < 1e-8 &&
      Math.abs(plPlot.data[2].x[0] - logP) < 1e-8;
  };
  for (const band of ['g', 'w']) {
    plBand.value = band;
    plBand.dispatchEvent(new Event('change'));
    for (const opt of presetSel.options) {
      presetSel.value = opt.value;
      presetSel.dispatchEvent(new Event('change'));
      if (!matches()) return false;
    }
    for (const [slider, value] of [[mSlider,-4],[mSlider,1],[mSlider,-1.2],[pSlider,10]]) {
      slider.value = value;
      slider.dispatchEvent(new Event('input'));
      if (!matches()) return false;
    }
  }
  return true;
}

async function main() {
  const [file, shot] = process.argv.slice(2);
  if (!Object.hasOwn(checks, file) || !shot) throw new Error('请传入页面文件名与截图路径');
  const list = await (await fetch('http://127.0.0.1:9333/json/list')).json();
  const page = list.find(t => t.type === 'page' && new URL(t.url).pathname.endsWith('/' + file));
  if (!page) throw new Error('未找到指定调试页面 ' + file);
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  const errors = [];
  const pending = new Map();
  let id = 0;
  ws.addEventListener('message', e => {
    const msg = JSON.parse(e.data);
    if (pending.has(msg.id)) {
      pending.get(msg.id)(msg);
      pending.delete(msg.id);
    }
    if (msg.method === 'Runtime.exceptionThrown') {
      const detail = msg.params.exceptionDetails;
      errors.push(detail.exception?.description || detail.text);
    } else if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') {
      errors.push(msg.params.entry.text);
    } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
      errors.push(msg.params.args.map(a => a.value ?? a.description).join(' '));
    }
  });
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve);
    ws.addEventListener('error', () => reject(new Error('CDP 连接失败')));
  });
  async function send(method, params = {}) {
    const response = await new Promise(resolve => {
      pending.set(++id, resolve);
      ws.send(JSON.stringify({id, method, params}));
    });
    if (response.error) throw new Error(response.error.message);
    return response.result;
  }
  async function evaluate(expression) {
    const {result, exceptionDetails} = await send('Runtime.evaluate', {expression, returnByValue:true});
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description || exceptionDetails.text);
    return result.value;
  }
  await send('Runtime.enable');
  await send('Log.enable');
  await send('Page.enable');
  while (!await evaluate("document.readyState === 'complete'")) {
    await new Promise(resolve => setTimeout(resolve, 150));
  }
  await send('Runtime.evaluate', {expression:'new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))', awaitPromise:true});
  const result = await evaluate('(' + checks[file].toString() + ')()');
  const screenshot = await send('Page.captureScreenshot', {format:'png'});
  const dest = path.resolve(__dirname, shot);
  fs.mkdirSync(path.dirname(dest), {recursive:true});
  fs.writeFileSync(dest, Buffer.from(screenshot.data, 'base64'));
  if (file === 'relation.html') result.lock = await evaluate('(' + checkLock.toString() + ')()');
  console.log(file, '| CHECK:', JSON.stringify(result), '| ERRORS:', errors.join(' || ') || 'none');
  ws.close();
  return result.ok && result.lock !== false && !errors.length;
}
setTimeout(() => { console.error('FAIL 页面回归超时'); process.exit(1); }, 40000);
main().then(ok => process.exit(ok ? 0 : 1)).catch(e => { console.error('ERR', e.message); process.exit(1); });
