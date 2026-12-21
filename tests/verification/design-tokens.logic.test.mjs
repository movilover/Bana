import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const css = fs.readFileSync('src/styles/bana-tokens.css', 'utf8');
const theme = css.slice(css.indexOf('@theme'), css.indexOf('.dark'));
const dark = css.slice(css.indexOf('.dark'), css.indexOf('@layer'));
const vars = (block) => Object.fromEntries([...block.matchAll(/--color-([a-z0-9-]+):\s*(#[0-9A-Fa-f]{6})/g)].map((m) => [m[1], m[2]]));
const light = vars(theme);
const dk = { ...light, ...vars(dark) };

const lum = (h) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const AA = 4.5;
const DARK_PAGE = '#101827', DARK_CARD = '#172235';

test('tokens parse and dark overrides exist', () => {
  for (const k of ['brand', 'brand-solid', 'brand-solid-hover', 'success', 'danger', 'danger-fg', 'neutral-500']) assert.ok(light[k], k);
  for (const k of ['brand', 'brand-solid', 'danger-fg', 'neutral-500']) assert.notEqual(dk[k], light[k], 'dark override missing for ' + k);
});

test('WCAG AA (4.5:1) — light mode', () => {
  assert.ok(ratio('#FFFFFF', light['brand-solid']) >= AA, 'white on brand-solid');
  assert.ok(ratio('#FFFFFF', light['brand-solid-hover']) >= AA, 'white on brand-solid-hover');
  assert.ok(ratio('#FFFFFF', light.success) >= AA, 'white on success');
  assert.ok(ratio('#FFFFFF', light.danger) >= AA, 'white on danger');
  assert.ok(ratio(light.brand, '#FFFFFF') >= AA, 'brand text on white');
  assert.ok(ratio(light['danger-fg'], '#FFFFFF') >= AA, 'danger text on white');
  assert.ok(ratio(light['neutral-500'], '#FFFFFF') >= AA, 'muted text on white');
  assert.ok(ratio(light['neutral-500'], light['neutral-100']) >= AA, 'muted text on page');
});

test('WCAG AA (4.5:1) — dark mode', () => {
  assert.ok(ratio('#FFFFFF', dk['brand-solid']) >= AA, 'white on brand-solid');
  assert.ok(ratio('#FFFFFF', dk['brand-solid-hover']) >= AA, 'white on brand-solid-hover');
  for (const bg of [DARK_PAGE, DARK_CARD]) {
    assert.ok(ratio(dk.brand, bg) >= AA, 'brand text on ' + bg);
    assert.ok(ratio(dk['danger-fg'], bg) >= AA, 'danger text on ' + bg);
    assert.ok(ratio(dk['neutral-500'], bg) >= AA, 'muted text on ' + bg);
  }
});

test('user and admin token files are identical; both stylesheets import them', () => {
  assert.ok(fs.readFileSync('src/styles/bana-tokens.css').equals(fs.readFileSync('admin/src/styles/bana-tokens.css')));
  for (const f of ['src/index.css', 'admin/src/index.css']) assert.match(fs.readFileSync(f, 'utf8'), /@import "\.\/styles\/bana-tokens\.css";/);
  const first = fs.readFileSync('src/index.css', 'utf8').split('\n').filter((l) => l.startsWith('@import'));
  assert.deepEqual(first, ['@import "tailwindcss";', '@import "./styles/bana-tokens.css";']);
});

test('no legacy hard-coded brand/status colors remain in components; stored story gradient classes still supported', () => {
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((x) => (x.isDirectory() ? walk(d + '/' + x.name) : [d + '/' + x.name]));
  const bad = [];
  for (const f of [...walk('src'), ...walk('admin/src')].filter((x) => x.endsWith('.tsx'))) {
    const t = fs.readFileSync(f, 'utf8');
    if (/(bg|text|border|ring|accent|fill|stroke)-\[#(1877F2|166FE5|F3F6FA|31A24C|F02849|F33E58|ff3b5c|ff6b84|d91f40)\]/i.test(t) || /(stroke|fill)="#1877F2"/i.test(t)) bad.push(f);
  }
  assert.deepEqual(bad, []);
  assert.match(fs.readFileSync('src/index.css', 'utf8'), /@source inline\([^)]*from-\[#1877F2\]/);
});

test('base layer provides keyboard focus ring and reduced-motion support', () => {
  assert.match(css, /:focus-visible\s*\{[^}]*outline:/);
  assert.match(css, /prefers-reduced-motion:\s*reduce/);
});
