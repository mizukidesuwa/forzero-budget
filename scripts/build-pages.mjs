import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const digest = contents => createHash('sha256').update(contents).digest('hex').slice(0, 20);

export function writePagesBuild(output, source, { html, css, script }) {
  const directory = join(output, 'pages');
  const manifest = {
    id: './',
    name: 'FORZERO: BUDGET · 有限竞速：地贫线',
    short_name: 'FORZERO',
    lang: 'zh-CN',
    start_url: './',
    scope: './',
    display: 'standalone',
    theme_color: '#0b0d0f',
    background_color: '#0b0d0f',
    icons: [192, 512].map(size => ({
      src: `icon-${size}.png`, sizes: `${size}x${size}`, type: 'image/png', purpose: 'any maskable',
    })),
  };
  const cssFile = `style-${digest(css)}.css`;
  const scriptFile = `game-${digest(script)}.js`;
  // A changed entry needs a fresh worker even when the browser defers its periodic check.
  const worker = readFileSync(join(source, 'pages', 'sw.js'), 'utf8');
  const revision = digest([html, cssFile, scriptFile, worker].join('\n'));
  const register = `if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js?build=${revision}', { updateViaCache:'none' }).catch(console.warn);`;
  const page = html.replace('href="style.css"', `href="${cssFile}"`)
    .replace('src="game.js"', `src="${scriptFile}"`)
    .replace('</head>', '<link rel="manifest" href="manifest.json">\n<link rel="apple-touch-icon" href="icon-192.png">\n</head>')
    .replace('</body>', `<script>${register}</script>\n</body>`);
  const offlineFile = `index-${digest(page)}.html`;
  const files = new Map([
    ['index.html', page], [offlineFile, page], [cssFile, css], [scriptFile, script],
    ['manifest.json', JSON.stringify(manifest, null, 2)],
    ...manifest.icons.map(({ src }) => [src, readFileSync(join(source, 'pages', src))]),
  ]);
  const version = createHash('sha256').update(worker);
  for (const [name, content] of files) version.update(name).update(content);
  files.set('sw.js', worker
    .replace("'__BUILD_DIGEST__'", JSON.stringify(version.digest('hex').slice(0, 20)))
    .replace("'__OFFLINE_ENTRY__'", JSON.stringify(offlineFile))
    .replace("['__PRECACHE_FILES__']", JSON.stringify([...files.keys()].filter(file=>file!=='index.html'))));
  mkdirSync(directory, { recursive: true });
  for (const [name, content] of files) writeFileSync(join(directory, name), content);
  for (const entry of readdirSync(directory, { withFileTypes:true })) {
    if (entry.isFile() && /^(?:game-[a-f0-9]{20}\.js|style-[a-f0-9]{20}\.css|index-[a-f0-9]{20}\.html)$/.test(entry.name) && !files.has(entry.name)) {
      unlinkSync(join(directory,entry.name));
    }
  }
  return directory;
}
