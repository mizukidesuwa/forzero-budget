// @ts-check
import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { readBuildManifest } from './build-manifest.mjs';
import { installStoragePrefix } from '../src/core/browser-storage.js';
import { rideJournalKey, previousRideKey } from '../src/runtime/ride-journal.js';

// One static mobile build. No file browsing, save bridge, uploads or room server.
const root = process.env.FORZERO_BUILD_DIR ?? 'dist-v2';
const manifest = readBuildManifest(root, JSON.parse(await readFile('package.json','utf8')));
const game = await readFile(join(root, manifest.mobile.file));
const prefix = installStoragePrefix('mobile-6');
const landing = `<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>FORZERO · 真机测试</title>
<style>
body{max-width:38rem;margin:6vh auto;padding:0 6vw;background:#101e23;color:#f4f7f6;font:17px/1.65 system-ui}
h1{font-size:1.55rem}small{color:#9cd6cc}button{display:block;font:inherit;font-weight:650;border:0;border-radius:.7rem;
padding:.8rem 1rem;width:100%;margin:.8rem 0;background:#ffd086;color:#12242c}button+button{background:#c1e9df}
pre{white-space:pre-wrap;overflow-wrap:anywhere;background:#192f35;border-radius:.7rem;padding:.9rem;font:14px/1.65 monospace}
</style><small>FORZERO / ${manifest.version} · 切图复测 2</small>
<h1>跨地图骑行测试</h1>
<p>本轮先用自动分辨率，从香港前往伦敦 UCL，到站后直接骑行。也可换其他地图。两档均使用标准画质、自动抗锯齿和自动帧率。</p>
<button data-mode="native">原生分辨率 · 开始骑行</button>
<button data-mode="auto">自动分辨率 · 对照测试</button>
<h2>最近一次骑行</h2>
<p>白屏或自动重启后，用同一浏览器重新打开本页。这里不启动 3D。记录只存在本机，可直接截图。</p>
<pre id="report"></pre>
<small>→ 后面是目的地和切图进度。看到 submitted 表示新地图的第一帧已提交。↓ 表示已降低绘制负载。</small>
<script>
const report=document.getElementById('report');
addEventListener('pageshow',()=>{
  try {
    const items=[localStorage.getItem('${prefix}${rideJournalKey}'),localStorage.getItem('${prefix}${previousRideKey}')];
    report.textContent=items.filter(Boolean).join('\\n\\n上次运行\\n')||'尚无骑行记录。';
  }
  catch {report.textContent='浏览器未允许保存本地记录。';}
});
for(const button of document.querySelectorAll('button'))button.onclick=()=>{
  try {
    const key='${prefix}szu-litchi-display-1';
    const prefs=JSON.parse(localStorage.getItem(key)||'{}');
    localStorage.setItem(key,JSON.stringify({...prefs,graphicsQuality:'standard',resolution:button.dataset.mode,
      aa:'auto',frameLimit:'auto',fps:true}));
  } catch {alert('无法写入设置，请在游戏内选择分辨率。');}
  location.assign('/ride');
};
</script></html>`;

const addresses = Object.values(networkInterfaces()).flat().filter(n => n && !n.internal &&
  /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(n.address)).map(n=>n?.address);
const host = process.argv.find(s=>s.startsWith('--host='))?.slice(7) ?? addresses[0];
if (!host || (host !== '127.0.0.1' && !addresses.includes(host))) throw Error('请连接局域网后重试。');
const port = 8766;
const server = createServer((req,res)=>{
  if (!['GET','HEAD'].includes(req.method ?? '') || req.headers.host !== host+':'+port ||
      !['/','/ride'].includes(req.url ?? '')) {
    res.writeHead(404).end();
    return;
  }
  res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store',
    'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY'});
  res.end(req.url==='/' ? landing : game);
});
server.listen(port, host, ()=>{
  console.log('同一 Wi-Fi 下，在 Safari 或 Chrome 打开 http://'+host+':'+port+'/');
  console.log('测试期间保留窗口。结束请按 Ctrl+C。仅在可信局域网使用。');
  if (addresses.length>1) console.log('如需指定网卡，使用 node scripts/serve-ios.mjs --host=地址', addresses);
});
