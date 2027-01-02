import test from 'node:test';
import assert from 'node:assert/strict';
import '../log.js';
const { createActivityLog } = globalThis.ActivityLogTools;

test('操作記錄只保存白名單欄位、不含文字內容並限制長度', () => {
  const values = new Map();
  const storage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
  const log = createActivityLog({ storage, version: '1.6.5', limit: 2, clock: (() => { let time = 0; return () => ++time; })() });
  log.record('speech-final', { length: 12, elapsedMs: 750, engineId: 'tinyasr', sessionAgeMs: 4200, sinceOutputMs: 0, text: '秘密逐字稿', phrase: '不應保存' });
  log.record('speech-error', { errorCode: 'network' });
  log.record('speech-end', { reason: 'watchdog', engineId: 'tinyasr', sessionAgeMs: 4200, sinceOutputMs: 750 });
  log.record('app-start', { online: false });
  const exported = JSON.stringify(log.snapshot());
  assert.equal(log.length, 2);
  assert.match(exported, /watchdog/);
  assert.match(exported, /tinyasr/);
  assert.match(exported, /sessionAgeMs/);
  assert.match(exported, /\"online\":false/);
  assert.match(exported, /1\.6\.5/);
  assert.doesNotMatch(exported, /秘密逐字稿|不應保存/);
  assert.equal(log.record('unlisted-event', { text: 'hidden' }), false);
});
