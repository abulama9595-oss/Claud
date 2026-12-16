// finance.html: its Babel script compiles, and it loads the engines it was released with (version tags).
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm'), crypto = require('crypto');
const { ROOT } = require('./helpers.js');
const html = fs.readFileSync(path.join(ROOT, 'finance.html'), 'utf8');
const sha = (files) => { const h = crypto.createHash('sha1'); for (const f of files) h.update(fs.readFileSync(path.join(ROOT, f))); return h.digest('hex').slice(0, 10); };

test('finance.html: the Babel script compiles', () => {
  const ctx = { console }; ctx.window = ctx; ctx.self = ctx; ctx.globalThis = ctx; vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'vendor', 'babel.js'), 'utf8'), ctx);
  const scripts = [...html.matchAll(/<script type="text\/babel"([^>]*)>([\s\S]*?)<\/script>/g)];
  assert.ok(scripts.length >= 1);
  for (const s of scripts) assert.doesNotThrow(() => ctx.Babel.transform(s[2], { presets: ['react'] }));
});

// After changing fin-engine.js set its tag to the first 10 hex of sha1(fin-engine.js); after changing engine.js, re2-engine.js or
// re2-ui.js set the tag on those three here too (the same tag realestate-v2.html carries). This prints both.
test('finance.html loads the engines it was released with (version tags)', () => {
  const fin = sha(['fin-engine.js']), re = sha(['engine.js', 're2-engine.js', 're2-ui.js']);
  console.log(`fin-engine tag: ${fin} · shared engines tag: ${re}`);
  assert.match(html, new RegExp(`fin-engine\\.js\\?v=${fin}"`));
  for (const f of ['engine', 're2-engine', 're2-ui']) assert.match(html, new RegExp(`"${f}\\.js\\?v=${re}"`));
  assert.ok(!/cdn|unpkg|jsdelivr/i.test(html), 'self-hosted libraries only');
});

test('the landing page links the tool', () => {
  assert.match(fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8'), /href="finance\.html"/);
});
