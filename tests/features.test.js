import test from 'node:test';
import assert from 'node:assert/strict';
import '../display-tools.js';
import '../speech.js';
import '../core.js';
const { idleStage, stagePoint, isDrag } = globalThis.DisplayTools;
const { SpeechStream, createSpeechController } = globalThis.SpeechTools;
const { loadData, saveData, STORAGE_KEY } = globalThis.DisplayCore;

test('閒置依設定分鐘降亮並釋放大字亮屏鎖', () => {
  for (const minutes of [1, 3, 5]) {
    assert.equal(idleStage(minutes * 60000 - 1, 'large', minutes), 'bright');
    assert.equal(idleStage(minutes * 60000, 'large', minutes), 'dim');
    assert.equal(idleStage(minutes * 60000 + 120000, 'large', minutes), 'release');
    assert.equal(idleStage(900000, 'marquee', minutes), 'dim');
  }
  assert.equal(idleStage(900000, 'large', 0), 'bright');
});
test('旋轉座標與拖曳門檻', () => {
  assert.deepEqual(stagePoint({ clientX: 100, clientY: 250 }, { right: 400, top: 0 }, true), { x: 250, y: 300 });
  assert.equal(isDrag({ x: 0, y: 0 }, { x: 7, y: 0 }), false);
  assert.equal(isDrag({ x: 0, y: 0 }, { x: 8, y: 0 }), true);
});
test('舊設定遷移並保存降亮與直排選項', () => {
  const values = new Map([[STORAGE_KEY, JSON.stringify({ version: 3, settingsRevision: 1,
    phrases: ['保留'], settings: { mode: 'large', size: 4, speed: 3.5, theme: 'light', idleDim: false } })]]);
  const storage = { getItem: k => values.get(k), setItem: (k, v) => values.set(k, v) };
  const data = loadData(storage);
  assert.deepEqual(data.settings, { mode: 'roll', size: 4, speed: 4, theme: 'light', idleMinutes: 0, railSide: 'right', visibleLines: 3, testFastMode: false, orientation: 'landscape' });
  data.settings.idleMinutes = 5; data.settings.railSide = 'left'; saveData(storage, data);
  assert.deepEqual(loadData(storage), data);
});
test('語音使用固定速度，確定文字維持位置且間隔從右側進場', () => {
  const stream = new SpeechStream(); stream.reset(800, () => 20);
  stream.update([], '第一句');
  assert.equal(stream.offset, 1600);
  stream.tick(.1, 20, 2); assert.equal(stream.offset, 1596);
  stream.update(['第一句'], ''); assert.equal(stream.confirmed, '第一句');
  stream.update([], '第二句');
  assert.equal(stream.text, '第一句\u3000第二句');
  assert.ok(stream.offset + stream.widths[4] >= 1600);
  stream.update(['第二句'], ''); assert.equal(stream.confirmed, '第一句\u3000第二句');
});
test('已進場文字鎖定，僅修正畫面外尾端', () => {
  const stream = new SpeechStream(); stream.reset(100, () => 10);
  stream.update([], '甲乙丙丁'); stream.offset = 75; stream.lockEntered();
  assert.equal(stream.locked, 3);
  stream.update([], '甲改丙辛'); assert.equal(stream.text, '甲乙丙辛');
  stream.update(['戊己庚壬'], ''); assert.equal(stream.confirmed, '甲乙丙壬');
  stream.resize(200, () => 20, 2); assert.equal(stream.offset, 150);
});
test('暫停對齊尾端，僅暫停時可回看並返回最新', () => {
  const stream = new SpeechStream(); stream.reset(100, () => 10);
  stream.update([], '甲乙丙丁戊己庚辛壬癸子丑');
  stream.pan(40); assert.equal(stream.offset, 200);
  stream.pause(); assert.equal(stream.offset, -20);
  stream.tick(.1, 10, 5); assert.equal(stream.offset, -20);
  stream.pan(50); assert.equal(stream.offset, 0); assert.equal(stream.atLatest, false);
  stream.goLatest(); assert.equal(stream.atLatest, true);
  stream.reset(100, () => 10); stream.update([], '短句'); stream.pause();
  assert.equal(stream.offset, 40);
});
test('中斷後新語句維持右側一屏進場距離', () => {
  for (const seconds of [3, 10, 30]) {
    const stream = new SpeechStream(); stream.reset(100, () => 10);
    stream.update(['甲乙丙'], '');
    for (let i = 0; i < seconds * 10; i++) stream.tick(.1, 10, 5);
    stream.update([], '丁戊');
    assert.ok(stream.offset + stream.widths[4] >= 200);
    stream.pause(); assert.equal(stream.text, '甲乙丙\u3000丁戊');
    assert.equal(stream.offset, (100 - 60) / 2);
    stream.reset(100, () => 10); stream.update([], '甲乙丙');
    for (let i = 0; i < seconds * 10; i++) stream.tick(.1, 10, 5);
    stream.update([], '甲乙丙丁戊');
    assert.ok(stream.offset + stream.widths[3] >= 200);
    stream.update(['甲乙丙丁戊'], '');
    assert.equal(stream.confirmed, '甲乙丙丁戊');
    stream.pause(); assert.equal(stream.offset, 25);
  }
});
test('辨識連續重啟、錯誤退避、權限錯誤停止及手動停止', () => {
  const instances = [], tasks = [], delays = [], results = [], statuses = [], errors = [];
  class Recognition {
    constructor() { instances.push(this); }
    start() { this.onstart(); }
    abort() { this.aborted = true; }
  }
  const speech = createSpeechController({ Recognition, onResult: (...r) => results.push(r),
    onStatus: s => statuses.push(s), onError: (...e) => errors.push(e),
    schedule: (fn, delay) => { tasks.push(fn); delays.push(delay); return tasks.length; }, cancel() {} });
  speech.start(); const first = instances[0];
  const final = [{ transcript: '你好' }]; final.isFinal = true;
  first.onresult({ results: [final] }); first.onresult({ results: [final] });
  assert.deepEqual(results.map(r => r[0]), [['你好'], []]);
  first.onend(); tasks.shift()(); assert.equal(instances.length, 2);
  instances[1].onerror({ error: 'service-unavailable' });
  assert.equal(speech.wanted, true); assert.equal(errors[0][1], 'service-unavailable'); assert.equal(instances[1].aborted, true);
  assert.equal(delays.at(-1), 1000); tasks.shift()(); assert.equal(instances.length, 3);
  instances[2].onerror({ error: 'service-unavailable' }); assert.equal(delays.at(-1), 2000);
  tasks.shift()(); assert.equal(instances.length, 4);
  instances[3].onerror({ error: 'not-allowed' });
  assert.equal(speech.wanted, false); assert.equal(errors.at(-1)[1], 'not-allowed');
  speech.start(); instances[4].onend(); speech.stop(); tasks.shift()();
  assert.equal(instances.length, 5); assert.equal(statuses.at(-1), false);
});
test('網路錯誤停止辨識器重試並交由連線恢復流程啟動', () => {
  const instances = [], tasks = [], errors = [];
  class Recognition { constructor() { instances.push(this); } start() { this.onstart?.(); } abort() {} }
  const speech = createSpeechController({ Recognition, onResult() {}, onStatus() {}, onError: (...args) => errors.push(args), schedule: (fn, delay) => { tasks.push([fn, delay]); return tasks.length; }, cancel() {} });
  speech.start(); instances[0].onerror({ error: 'network' });
  assert.equal(speech.wanted, false); assert.equal(errors.at(-1)[1], 'network'); assert.equal(tasks.length, 0); assert.equal(instances.length, 1);
});
test('看門狗重啟凍結當前場次並丟棄舊辨識器遲到結果', () => {
  const instances = [], tasks = [], ends = [], starts = [], results = [];
  class Recognition { constructor() { instances.push(this); } start() { this.onstart?.(); } abort() {} }
  const speech = createSpeechController({ Recognition,
    schedule: (fn, delay) => { tasks.push(fn); return tasks.length; }, cancel() {},
    onSessionStart: (id, info) => starts.push({ id, info }),
    onSessionEnd: event => ends.push(event),
    onResult: (...args) => results.push(args), onStatus() {}, onError() {}
  });
  speech.start(); const first = instances[0];
  first.onresult({ results: [{ 0: { transcript: '尚未確認文字' }, isFinal: false }] });
  speech.restart('watchdog'); assert.equal(ends[0].reason, 'watchdog');
  first.onresult({ results: [{ 0: { transcript: '遲到覆寫' }, isFinal: true }] });
  assert.equal(results.length, 1);
  tasks.shift()(); assert.equal(instances.length, 2);
  assert.equal(starts[1].info.previousEndReason, 'watchdog');
  speech.stop('manual');
});
test('場次重啟凍結舊暫定字並完整保留新句與丟棄舊場次遲到結果', () => {
  for (const next of [
    { text: '新句', final: true },
    { text: '新場次比舊暫定字更長', final: true },
    { text: '只有新場次暫定字', final: false }
  ]) {
    const instances = [], tasks = [], stream = new SpeechStream();
    stream.reset(100, () => 10);
    class Recognition {
      constructor() { instances.push(this); }
      start() {}
      abort() {}
    }
    const speech = createSpeechController({
      Recognition,
      onResult: (finals, interim) => stream.update(finals, interim),
      onStatus() {},
      onError() {},
      onSessionEnd: () => stream.freezeInterim(),
      schedule: fn => { tasks.push(fn); return tasks.length; },
      cancel() {}
    });
    speech.start();
    const old = instances[0], oldText = '舊暫定文字';
    const firstResult = { 0: { transcript: oldText }, isFinal: false };
    old.onresult({ results: [firstResult] });
    stream.offset = 75; stream.lockEntered();
    old.onend();
    assert.equal(stream.confirmed, oldText);
    const frozen = stream.text;
    old.onresult({ results: [{ 0: { transcript: '舊場次遲到結果' }, isFinal: true }] });
    assert.equal(stream.text, frozen);
    tasks.shift()();
    const result = { 0: { transcript: next.text }, isFinal: next.final };
    instances[1].onresult({ results: [result] });
    assert.ok(stream.text.startsWith(oldText + '\u3000'));
    assert.ok(stream.text.endsWith(next.text));
    assert.equal(stream.confirmed, next.final ? oldText + '\u3000' + next.text : oldText);
  }
});
