import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('app.js 靜態引用的畫面 ID 都有對應 HTML 元素', async () => {
  const [app, html] = await Promise.all([
    readFile(new URL('../app.js', import.meta.url), 'utf8'),
    readFile(new URL('../index.html', import.meta.url), 'utf8')
  ]);
  const ids = new Set([...html.matchAll(/\bid=["']([^"']+)["']/g)].map(match => match[1]));
  const used = new Set([...app.matchAll(/\bel\(["']([^"']+)["']\)/g)].map(match => match[1]));
  const missing = [...used].filter(id => !ids.has(id)).sort();
  assert.deepEqual(missing, []);
});
