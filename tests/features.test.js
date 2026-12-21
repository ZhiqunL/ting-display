import test from 'node:test';
import assert from 'node:assert/strict';
import '../display-tools.js';
import '../speech.js';
import '../core.js';
const { idleStage, bubblePosition, stagePoint, isDrag } = globalThis.DisplayTools;
const { SpeechStream, createSpeechController } = globalThis.SpeechTools;
const { loadData, saveData, STORAGE_KEY } = globalThis.DisplayCore;

test('閒置降亮與釋放依模式、開關及時間判定', () => {
  assert.equal(idleStage(179999, 'large', true), 'bright');
  assert.equal(idleStage(180000, 'large', true), 'dim');
  assert.equal(idleStage(300000, 'large', true), 'release');
  assert.equal(idleStage(900000, 'marquee', true), 'dim');
  assert.equal(idleStage(900000, 'large', false), 'bright');
});
test('氣泡吸附邊緣並避開導航，旋轉座標與拖曳門檻正確', () => {
  const p = bubblePosition(800, 400, 'right', .95, 304);
  assert.equal(p.x, 764); assert.equal(p.y, 268);
  assert.deepEqual(stagePoint({ clientX: 100, clientY: 250 }, { right: 400, top: 0 }, true), { x: 250, y: 300 });
  assert.equal(isDrag({ x: 0, y: 0 }, { x: 7, y: 0 }), false);
  assert.equal(isDrag({ x: 0, y: 0 }, { x: 8, y: 0 }), true);
});
test('搬移舊設定保留選項並補上新預設，後續設定可保存', () => {
  const values = new Map([[STORAGE_KEY, JSON.stringify({ version: 3, settingsRevision: 1,
    phrases: ['保留'], settings: { mode: 'large', size: 4, speed: 3, theme: 'light' } })]]);
  const storage = { getItem: k => values.get(k), setItem: (k, v) => values.set(k, v) };
  const data = loadData(storage);
  assert.equal(data.settings.mode, 'large'); assert.equal(data.settings.size, 4);
  assert.equal(data.settings.speed, 3); assert.equal(data.settings.theme, 'light');
  assert.equal(data.settings.idleDim, true); assert.equal(data.settings.speechMin, 1.5);
  data.settings.idleDim = false; data.settings.speechMax = 6; saveData(storage, data);
  assert.deepEqual(loadData(storage), data);
});
test('語音暫定保留灰字，停頓協助分句並依積壓平滑加速', () => {
  const stream = new SpeechStream();
  stream.setInterim('第一句', 100); stream.markPause(899); assert.equal(stream.boundaries.length, 0);
  stream.markPause(900); stream.setInterim('第一句第二句', 1000);
  stream.addFinal('第一句第二句', 1200); stream.setInterim('', 1200);
  assert.deepEqual(stream.queue.map(q => q.text), ['第一句', '第二句']);
  stream.addFinal('很長的積壓內容'.repeat(5), 1300);
  for (let i = 0; i < 5; i++) stream.tick(.1, 20, () => 10000, 1.5, 4);
  assert.ok(stream.speed > 1.5 && stream.speed < 4);
  stream.tick(.1, 20, () => 1, 1.5, 4); assert.ok(stream.gap > 0);
  assert.equal(stream.current, '');
});
test('辨識連續重啟、避免重複確定結果，停止與錯誤取消重啟', () => {
  const instances = [], tasks = [], results = [], statuses = [], errors = [];
  class Recognition {
    constructor() { instances.push(this); }
    start() { this.onstart(); }
    abort() { this.aborted = true; }
  }
  const speech = createSpeechController({ Recognition, onResult: (...r) => results.push(r),
    onStatus: s => statuses.push(s), onError: e => errors.push(e),
    schedule: fn => { tasks.push(fn); return tasks.length; }, cancel() {} });
  speech.start(); const first = instances[0];
  const final = [{ transcript: '你好' }]; final.isFinal = true;
  first.onresult({ results: [final] }); first.onresult({ results: [final] });
  assert.deepEqual(results.map(r => r[0]), [['你好'], []]);
  first.onend(); tasks.shift()(); assert.equal(instances.length, 2);
  instances[1].onerror({ error: 'network' });
  assert.equal(speech.wanted, false); assert.equal(errors.length, 1); assert.equal(instances[1].aborted, true);
  speech.start(); instances[2].onend(); speech.stop(); tasks.shift()();
  assert.equal(instances.length, 3); assert.equal(statuses.at(-1), false);
});
