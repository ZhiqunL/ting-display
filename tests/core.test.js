import test from 'node:test';
import assert from 'node:assert/strict';
import '../core.js';
const {
  createMessage, MAX_TEXT, splitText, layoutMetrics, fitsText, stepIndex, resolveMode,
  defaultData, changePhrases, validateData, loadData, saveData, STORAGE_KEY,
  createDisplayState, openDisplay, localTransport
} = globalThis.DisplayCore;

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
  assert.equal(layoutMetrics(0, 0).capacity, 6);
});
test('模式、字級與頁碼邊界', () => {
  assert.equal(resolveMode('短句', 'auto'), 'static');
  assert.equal(resolveMode('字'.repeat(60), 'auto'), 'segments');
  assert.equal(resolveMode('字', 'marquee'), 'marquee');
  assert.equal(layoutMetrics(400, 800, 6).font, 66);
  assert.equal(layoutMetrics(800, 400, 6).font, 66);
  assert.equal(stepIndex(0, -1, 3), 0);
  assert.equal(stepIndex(2, 1, 3), 2);
});
test('固定字級不隨 5、20、60 字改變，長句自動分段', () => {
  for (const size of [4, 5, 6, 8, 10]) {
    const settings = { ...defaultData().settings, size };
    const states = [5, 20, 60].map(n => openDisplay(createDisplayState(), createMessage('字'.repeat(n)), settings, 400, 800));
    assert.deepEqual(states.map(s => s.metrics.font), Array(3).fill(Math.floor(400 / size)));
    assert.equal(states[0].mode, 'static');
    if (size === 6) {
      assert.equal(states[2].mode, 'segments');
      for (const part of states[2].parts) {
        assert.ok(Array.from(part).length <= states[2].metrics.capacity);
        assert.ok(fitsText(part, states[2].metrics, true));
      }
    }
    assert.equal(states[2].parts.join(''), '字'.repeat(60));
  }
});
test('依句末、子句、空白切分並避免尾端孤段', () => {
  assert.equal(splitText('甲，乙丙。丁戊己庚辛', 8)[0], '甲，乙丙。');
  assert.equal(splitText('甲。乙，丙丁戊己庚辛', 8)[0], '甲。乙，');
  assert.equal(splitText('甲乙，丙丁戊己庚辛', 7)[0], '甲乙，');
  assert.equal(splitText('abc defghijk', 7)[0], 'abc ');
  for (const limit of [6, 12, 24]) {
    for (let n = 3; n < 100; n++) {
      const text = '字'.repeat(n), parts = splitText(text, limit);
      assert.equal(parts.join(''), text);
      assert.ok(Array.from(parts.at(-1)).length >= 3);
      assert.ok(parts.every(p => Array.from(p).length <= limit));
    }
  }
});
test('舊設定遷移保留常用句並寫回新格式', () => {
  const old = { version: 1, phrases: ['保留句'], settings: { mode: 'auto', size: 100, speed: 155, theme: 'light' } };
  const map = new Map([[STORAGE_KEY, JSON.stringify(old)]]);
  const storage = { getItem: k => map.get(k), setItem: (k, v) => map.set(k, v) };
  const migrated = loadData(storage);
  assert.equal(migrated.version, 2);
  assert.deepEqual(migrated.phrases, old.phrases);
  assert.equal(migrated.settings.size, 6);
  assert.equal(migrated.settings.speed, 2.5);
  assert.deepEqual(JSON.parse(map.get(STORAGE_KEY)), migrated);
  assert.equal(validateData({ ...old, settings: { ...old.settings, size: 50, speed: 20 } }).settings.size, 10);
  assert.equal(validateData({ ...old, settings: { ...old.settings, size: 150, speed: 200 } }).settings.speed, 3);
  assert.deepEqual(defaultData().settings, { mode: 'auto', size: 6, speed: 2.5, theme: 'dark' });
  assert.throws(() => validateData({ ...migrated, settings: { ...migrated.settings, speed: 2.3 } }));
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
  const data = defaultData(); data.phrases = ['測試句']; data.settings.speed = 4;
  saveData(storage, data);
  assert.deepEqual(loadData(storage), data);
  const backup = JSON.stringify(loadData(storage)); map.delete(STORAGE_KEY);
  assert.notDeepEqual(loadData(storage), data);
  saveData(storage, validateData(JSON.parse(backup)));
  assert.deepEqual(loadData(storage), data);
  assert.throws(() => validateData({ version: 2, phrases: [''], settings: data.settings }));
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
