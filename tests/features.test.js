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
test('語音暫定立即捲動，確定轉白維持文字與位置，句間保留間隔', () => {
  const stream = new SpeechStream();
  stream.reset(800, () => 20);
  stream.update([], '第一句');
  assert.equal(stream.offset, 1600);
  stream.tick(.1, 20, 1.5, 4); assert.ok(stream.offset < 1600 && stream.offset > 800);
  const offset = stream.offset, visible = stream.text;
  stream.update(['第一句'], '');
  assert.equal(stream.text, visible); assert.equal(stream.offset, offset);
  stream.update([], '第二句'); assert.equal(stream.text, '第一句\u3000第二句');
  stream.update(['第二句'], ''); assert.equal(stream.text, '第一句\u3000第二句');
});
test('已進場文字鎖定，僅畫面外暫定尾端可修正', () => {
  const stream = new SpeechStream(); stream.reset(100, () => 10);
  stream.update([], '甲乙丙丁'); stream.offset = 75; stream.lockEntered();
  assert.equal(stream.locked, 3);
  stream.update([], '甲改丙辛'); assert.equal(stream.text, '甲乙丙辛');
  stream.update(['戊己庚壬'], '');
  assert.equal(stream.confirmed, '甲乙丙壬'); assert.equal(stream.offset, 75);
  stream.resize(200, () => 20, 2); assert.equal(stream.offset, 150);
});
test('整條語音文字流依積壓平滑加速並停在尾端', () => {
  const stream = new SpeechStream();
  stream.reset(800, () => 20);
  stream.update([], '很長的積壓內容'.repeat(5));
  for (let i = 0; i < 5; i++) stream.tick(.1, 20, 1.5, 4);
  assert.ok(stream.speed > 1.5 && stream.speed < 4);
  assert.ok(stream.offset < 1600);
});
test('語音速度遵守獨立設定上下限', () => {
  const stream = new SpeechStream(); stream.reset(800, () => 20);
  stream.update([], '很長的文字流'.repeat(8));
  for (let i = 0; i < 30; i++) stream.tick(.1, 20, 2, 3);
  assert.ok(stream.speed >= 2 && stream.speed <= 3);
  for (let i = 0; i < 30; i++) stream.tick(.1, 20, .5, 1);
  assert.ok(stream.speed >= .5 && stream.speed <= 1);
});
test('三十秒連續語音模擬維持一個句子內的積壓', () => {
  const stream = new SpeechStream(), source = '甲乙丙丁戊己'.repeat(15);
  stream.reset(800, () => 20);
  let completed = 0, supplied = 0, maxBacklog = 0;
  for (let frame = 1; frame <= 300; frame++) {
    const count = Math.floor(frame * .3);
    if (count !== supplied) {
      supplied = count;
      while (supplied - completed >= 6) {
        stream.update([source.slice(completed, completed + 6)], ''); completed += 6;
      }
      stream.update([], source.slice(completed, supplied));
    }
    const width = Array.from(stream.text).length * 20;
    stream.tick(.1, 20, 1.5, 4);
    maxBacklog = Math.max(maxBacklog, (width - Math.max(0, stream.origin * 2 - stream.offset)) / 20);
  }
  assert.ok(maxBacklog <= 6, `積壓 ${maxBacklog} 字`);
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
