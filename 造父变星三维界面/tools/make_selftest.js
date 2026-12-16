// 生成自检页面：把 tools/selftest.js 追加进 index.html 的副本
const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const src = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const out = src.replace('</body>', '  <script src="tools/selftest.js"></' + 'script>\n</body>');
fs.writeFileSync(path.join(root, '_selftest.html'), out);
console.log('harness ->', path.join(root, '_selftest.html'));
