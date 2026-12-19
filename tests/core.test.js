import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createMessage, MAX_TEXT, splitText, segmentLimit, fitFont, stepIndex, resolveMode,
  defaultData, changePhrases, validateData, loadData, saveData, STORAGE_KEY,
  createDisplayState, openDisplay, localTransport
} from '../core.js';

test('空白與超長輸入拒絕，數字、標點與換行保留', () => {
  for (const value of ['', '  \n', '字'.repeat(MAX_TEXT + 1)]) assert.equal(createMessage(value), null);
  for (const value of ['123456', '！？，。', '第一行\n第二行', '字'.repeat(MAX_TEXT)]) {
    assert.equal(createMessage(value, 'typed', 123).text, value);
    assert.equal(createMessage(value, 'typed', 123).createdAt, 123);
  }
});
test('分段保留所有字元並限制長度', () => {
  for (const value of ['', 'abc', '一二三，四五六。七八九！', 'a\nb\r\nc', '😀'.repeat(51), '字'.repeat(50000)]) {
    for (const limit of [1, 8, 24, 40]) {
      const parts = splitText(value, limit);
      assert.equal(parts.join(''), value);
      assert.ok(parts.every(part => Array.from(part).length <= limit));
    }
  }
  assert.deepEqual(splitText('一二三，四五六七八九', 6), ['一二三，', '四五六七八九']);
  assert.equal(segmentLimit(0, 0), 8);
});
test('模式、字級與頁碼邊界', () => {
  assert.equal(resolveMode('短句', 'auto'), 'static');
  assert.equal(resolveMode('字'.repeat(41), 'auto'), 'segments');
  assert.equal(resolveMode('字', 'marquee'), 'marquee');
  assert.equal(fitFont(n => ({ width: n * 10, height: n }), 100, 100), 10);
  assert.equal(stepIndex(0, -1, 3), 0);
  assert.equal(stepIndex(2, 1, 3), 2);
});
test('常用句新增、編輯、排序、刪除與原資料不變', () => {
  const original = ['甲', '乙'];
  let list = changePhrases(original, 'add', -1, '丙');
  list = changePhrases(list, 'edit', 1, '乙改');
  list = changePhrases(list, 'move', 2, 0);
  list = changePhrases(list, 'delete', 1);
  assert.deepEqual(list, ['丙', '乙改']);
  assert.deepEqual(original, ['甲', '乙']);
  assert.deepEqual(changePhrases(original, 'add', 0, ' '), original);
});
test('本機保存與 JSON 匯出清除後匯入還原', () => {
  const map = new Map();
  const storage = { getItem: k => map.get(k) ?? null, setItem: (k, v) => map.set(k, v) };
  const data = defaultData(); data.phrases = ['測試句']; data.settings.speed = 125;
  saveData(storage, data);
  assert.deepEqual(loadData(storage), data);
  const backup = JSON.stringify(loadData(storage)); map.delete(STORAGE_KEY);
  assert.notDeepEqual(loadData(storage), data);
  saveData(storage, validateData(JSON.parse(backup)));
  assert.deepEqual(loadData(storage), data);
  assert.throws(() => validateData({ version: 1, phrases: [''], settings: data.settings }));
  assert.throws(() => validateData({ ...data, settings: { ...data.settings, speed: 999 } }));
});
test('連續快速展示只接受第一次操作', () => {
  const message = createMessage('測試');
  let state = createDisplayState();
  state = openDisplay(state, message, defaultData().settings, 400, 800);
  const first = state;
  for (let i = 0; i < 1000; i++) state = openDisplay(state, message, defaultData().settings, 400, 800);
  assert.equal(state, first);
});
test('本機傳輸邊界處理空訊息', async () => {
  assert.equal((await localTransport.send(null)).ok, false);
  assert.equal((await localTransport.send(createMessage('測試'))).ok, true);
});
