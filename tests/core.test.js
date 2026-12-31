import test from 'node:test';
import assert from 'node:assert/strict';
import '../core.js';
const {
  createMessage, MAX_TEXT, splitText, layoutMetrics, fitsText, stepIndex, resolveMode, balancedLines,
  defaultData, changePhrases, addUniquePhrase, validateData, loadData, saveData, STORAGE_KEY,
  createDisplayState, openDisplay, reflowDisplay, goToSegment, localTransport,
  advanceMarquee, screenTapAction, landscapeSize
} = globalThis.DisplayCore;

test('跑馬燈捲出後等待兩秒並從頭循環', () => {
  let state = advanceMarquee({ offset: -90, remaining: 0 }, 100, 400, 100, 50, 2);
  assert.deepEqual(state, { offset: -100, remaining: 2000 });
  state = advanceMarquee(state, 1999, 400, 100, 50, 2);
  assert.deepEqual(state, { offset: -100, remaining: 1 });
  assert.deepEqual(advanceMarquee(state, 1, 400, 100, 50, 2), { offset: 400, remaining: 0 });
});
test('螢幕點擊依模式與左右位置判定，直向採橫向尺寸', () => {
  assert.equal(screenTapAction('segments', 199, 400), 'previous');
  assert.equal(screenTapAction('segments', 200, 400), 'next');
  assert.equal(screenTapAction('marquee', 1, 400), 'none');
  assert.deepEqual(landscapeSize(400, 800), { width: 800, height: 400, rotated: true });
  assert.deepEqual(landscapeSize(800, 400), { width: 800, height: 400, rotated: false });
});
test('裝置設定搬移保留舊選項與常用句，後續修改照常保存', () => {
  const old = { version: 3, phrases: ['保留句'], settings: { mode: 'large', size: 4, speed: 4, theme: 'light' } };
  const map = new Map([[STORAGE_KEY, JSON.stringify(old)]]);
  const storage = { getItem: k => map.get(k), setItem: (k, v) => map.set(k, v) };
  const first = loadData(storage);
  assert.deepEqual(first.settings, { mode: 'roll', size: 4, speed: 4, theme: 'light', idleMinutes: 15, railSide: 'right', visibleLines: 3, testFastMode: false, orientation: 'landscape', engine: 'cloud' });
  assert.deepEqual(first.phrases, ['保留句']);
  first.settings.speed = 3; saveData(storage, first);
  assert.equal(loadData(storage).settings.speed, 3);
});

test('快速新增保留輸入並處理空白、重複與上限', () => {
  const phrases = ['甲'];
  assert.equal(addUniquePhrase(phrases, '  \n').status, 'empty');
  assert.equal(addUniquePhrase(phrases, '甲').status, 'duplicate');
  assert.deepEqual(addUniquePhrase(phrases, ' 乙 ').phrases, ['甲', ' 乙 ']);
  assert.deepEqual(phrases, ['甲']);
  const full = Array.from({ length: 200 }, (_, i) => String(i));
  assert.equal(addUniquePhrase(full, '新句').status, 'full');
  assert.equal(addUniquePhrase(full, '0').status, 'duplicate');
});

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
  assert.ok(layoutMetrics(0, 0).capacity >= 6);
});
test('模式、字級與頁碼邊界', () => {
  assert.equal(resolveMode('短句', 'auto'), 'static');
  assert.equal(resolveMode('字'.repeat(60), 'auto'), 'segments');
  assert.equal(resolveMode('字', 'marquee'), 'marquee');
  assert.equal(layoutMetrics(400, 800, 6).font, 61);
  assert.equal(layoutMetrics(800, 400, 6).font, 122);
  assert.equal(stepIndex(0, -1, 3), 0);
  assert.equal(stepIndex(2, 1, 3), 2);
});
test('固定字級不隨 5、20、60 字改變，長句自動分段', () => {
  for (const size of [4, 5, 6, 8, 10]) {
    const settings = { ...defaultData().settings, mode: 'large', size };
    const states = [5, 20, 60].map(n => openDisplay(createDisplayState(), createMessage('字'.repeat(n)), settings, 400, 800));
    assert.deepEqual(states.map(s => s.metrics.font), Array(3).fill(Math.floor(400 * .92 / size)));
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
  assert.equal(migrated.version, 4);
  assert.deepEqual(migrated.phrases, old.phrases);
  assert.equal(migrated.settings.size, 6);
  assert.equal(migrated.settings.speed, 3);
  assert.equal(validateData(old).settings.speed, 3);
  assert.deepEqual(JSON.parse(map.get(STORAGE_KEY)), migrated);
  assert.equal(validateData({ ...old, settings: { ...old.settings, size: 50, speed: 20 } }).settings.size, 10);
  assert.equal(validateData({ ...old, settings: { ...old.settings, size: 150, speed: 200 } }).settings.speed, 3);
  assert.deepEqual(defaultData().settings, { mode: 'roll', size: 6, speed: 2, theme: 'light', idleMinutes: 15, railSide: 'right', visibleLines: 3, testFastMode: false, orientation: 'landscape', engine: 'tinyasr' });
  assert.throws(() => validateData({ ...migrated, settings: { ...migrated.settings, speed: 2.3 } }));
});
test('沒有設定但保留舊 LOG 的既有安裝先寫回舊有效預設', () => {
  const map = new Map([['ting-display-log-v1', '[]']]);
  const storage = { getItem: key => map.get(key) ?? null, setItem: (key, value) => map.set(key, value) };
  const loaded = loadData(storage);
  assert.equal(loaded.settings.size, 10);
  assert.equal(loaded.settings.engine, 'cloud');
  assert.equal(JSON.parse(map.get(STORAGE_KEY)).settings.size, 10);
});
test('閒置逾時設定 revision 7 遷移舊值與限制合法值', () => {
  const base = defaultData();
  const withIdle = minutes => validateData({ ...base, settings: { ...base.settings, idleMinutes: minutes } }).settings.idleMinutes;
  assert.deepEqual([0, 1, 3, 5, 15, 30, 8, null].map(withIdle), [0, 5, 5, 5, 15, 30, 15, 15]);
});
test('可用寬含安全邊距，直向特大每行四字並平衡換行', () => {
  const m = layoutMetrics(400, 800, 4);
  assert.equal(m.contentWidth, 368);
  assert.equal(m.font, 92);
  assert.deepEqual(balancedLines('一二三四五六七八', 6), ['一二三四', '五六七八']);
  assert.deepEqual(balancedLines('一二三四\n五六七', 4), ['一二三四', '五六七']);
});
test('橫向依實際寬高計算容量並保留完整文字', () => {
  const text = '一二三四五六七八九十'.repeat(6);
  const state = openDisplay(createDisplayState(), createMessage(text), { ...defaultData().settings, mode: 'large', size: 6 }, 800, 400);
  assert.equal(state.metrics.font, 122);
  assert.equal(state.metrics.lines, 2);
  assert.equal(state.metrics.capacity, 12);
  assert.ok(state.parts.length <= 6);
  assert.equal(state.parts.join(''), text);
});
test('四個旋轉方向重算排版並保留閱讀位置', () => {
  const settings = { ...defaultData().settings, mode: 'large' };
  let state = openDisplay(createDisplayState(), createMessage('字'.repeat(300)), settings, 400, 800);
  state = goToSegment(state, 2);
  const position = state.position;
  for (const rotation of [90, 180, 270, 0]) {
    state = reflowDisplay(state, settings, 400, 800, rotation);
    assert.equal(state.rotation, rotation);
    assert.equal(state.position, position);
    assert.equal(state.metrics.areaWidth, rotation % 180 ? 800 : 400);
    const start = state.parts.slice(0, state.index).join('').length;
    assert.ok(start <= position && start + state.parts[state.index].length > position);
  }
});
test('舊模式與備份遷移保留常用句', () => {
  for (const mode of ['auto', 'static', 'segments', 'marquee']) {
    const old = { version: 2, phrases: ['測試句'], settings: { mode, size: 6, speed: 2.5, theme: 'dark' } };
    const next = validateData(old);
    assert.equal(next.settings.mode, mode === 'marquee' ? 'marquee' : 'roll');
    assert.deepEqual(next.phrases, old.phrases);
  }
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
