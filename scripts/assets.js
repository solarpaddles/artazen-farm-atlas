// Native modules work without a bundler. Give every import of a file exactly
// one browser URL, even when a cached parent module hasn't changed.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { sep } from 'node:path';

function versioned(path) {
  const content = readFileSync(path, 'utf8');
  if (/from\s+['"][^'"]+\.js\?v=/.test(content)) {
    throw new Error(`${path}: remove the inline version; the import map owns it.`);
  }
  const digest = createHash('sha256').update(content).digest('hex').slice(0, 12);
  return `${path}?v=${digest}`;
}

const imports = {};
for (const file of readdirSync('src', { recursive: true }).sort()) {
  if (file === 'app.js' || !file.endsWith('.js')) continue;
  const path = `./src/${file.split(sep).join('/')}`;
  imports[path] = versioned(path);
}
const map = JSON.stringify({ imports }, null, 2).replaceAll('\n', '\n  ');
const html = readFileSync('index.html', 'utf8');
const updated = html
  .replace(/css\/atlas\.css\?v=\w+/, versioned('css/atlas.css'))
  .replace(/src\/app\.js\?v=\w+/, versioned('src/app.js'))
  .replace(/<script type="importmap">[\s\S]*?<\/script>/, `<script type="importmap">${map}</script>`);
if (!updated.includes(`<script type="importmap">${map}</script>`)) throw new Error('Missing import map in index.html');
if (updated !== html) {
  if (process.argv.includes('--check')) throw new Error('Stale browser assets. Run npm run assets.');
  writeFileSync('index.html', updated);
}
