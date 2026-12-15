/* Saves the 3D product images to public/img/render/ so the shop shows them even without WebGL or JavaScript.
   Run it after adding or changing a product, with the store running:
     npm start            (one terminal)
     npm run renders      (another; set STORE_URL or CHROME_PATH if needed) */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'public', 'img', 'render');
const URL_ = (process.env.STORE_URL || `http://localhost:${process.env.PORT || 3000}`) + '/faq';
const CHROME = process.env.CHROME_PATH || 'google-chrome', SIZE = 960;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), '3dway-renders-'));
const chrome = spawn(CHROME, ['--headless=new', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });
try {
  let tab;
  for (let i = 0; i < 60 && !tab; i++) {
    // Chrome picks a free port and writes it to its profile folder
    try { const port = fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0];
      tab = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page') } catch { /* not up yet */ }
    if (!tab) await sleep(250);
  }
  if (!tab) throw new Error('Chrome did not start. Set CHROME_PATH to your Chrome or Chromium binary.');
  const ws = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((r) => { ws.onopen = r });
  let id = 0; const waiting = new Map();
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id) } };
  const send = (method, params = {}) => new Promise((r) => { waiting.set(++id, r); ws.send(JSON.stringify({ id, method, params })) });
  const run = async (expression) => {
    const { result } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result.result.value;
  };
  await send('Page.navigate', { url: URL_ });
  for (let i = 0; i < 80 && !(await run('!!window.STORE3D && W3D.DB.products.length > 0').catch(() => false)); i++) await sleep(250);

  const { products } = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'products.json'), 'utf8')), manifest = {};
  fs.mkdirSync(OUT, { recursive: true });
  for (const p of products) {
    const views = ['card', 'front', 'top', ...(p.type === 'digital' ? ['bed'] : [])];
    for (const v of views) {
      const data = await run(`STORE3D.thumb(W3D.find(${JSON.stringify(p.id)}), '${v}', ${SIZE})`);
      if (!data?.startsWith('data:image/webp')) throw new Error(`No image for ${p.id} ${v}`);
      fs.writeFileSync(path.join(OUT, `${p.id}-${v}.webp`), Buffer.from(data.split(',')[1], 'base64'));
    }
    manifest[p.id] = { key: [p.id, p.shape, p.color, p.type, p.name].join('|'), views }; // same key as renderKey() in server.js
    console.log(p.id, p.name, views.join(' '));
  }
  const keep = new Set(Object.entries(manifest).flatMap(([k, m]) => m.views.map((v) => `${k}-${v}.webp`)));
  for (const f of fs.readdirSync(OUT)) if (!keep.has(f)) fs.unlinkSync(path.join(OUT, f));
  fs.writeFileSync(path.join(ROOT, 'data', 'renders.json'), JSON.stringify(manifest, null, 2));
  ws.close();
} finally {
  chrome.kill(); await sleep(500);
  fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
}
process.exit(0);
