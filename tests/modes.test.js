import test from 'node:test';
import assert from 'node:assert/strict';
import '../modes.js';
const { projectRollup, projectMarquee, layoutPopOn, pageAtAnchor } = globalThis.DisplayModes;

test('roll-up 與跑馬燈投影共享句段 ID 與最新段標記', () => {
  const segments = [
    { id: 1, type: 'segment', source: 'speech', status: 'final', text: '前句。' },
    { id: 2, type: 'segment', source: 'speech', status: 'interim', text: '後句…' }
  ];
  for (const projection of [projectRollup(segments), projectMarquee(segments)]) {
    assert.deepEqual(projection.map(item => item.id), [1, 2]);
    assert.equal(projection[0].latest, false);
    assert.equal(projection[1].latest, true);
    assert.equal(projection[1].status, 'interim');
  }
});

test('pop-on 依句界分頁，長句後備切分且所有字元只投影一次', () => {
  const segments = [
    { id: 8, type: 'segment', source: 'speech', status: 'final', text: '甲乙丙，丁戊己庚辛壬。' },
    { id: 9, type: 'marker', source: 'interruption', status: 'final', text: '這裡有一段沒聽到' },
    { id: 10, type: 'segment', source: 'speech', status: 'interim', text: '癸子丑寅卯辰巳午' }
  ];
  const layout = layoutPopOn(segments, { width: 80, height: 25, font: 20, lineHeight: 1, padding: 0 });
  assert.ok(layout.pages.length >= 2);
  const text = layout.pages.flatMap(page => page.lines).map(line => line.text).join('');
  assert.equal(text, segments.map(item => item.text).join(''));
  assert.ok(layout.pages.every(page => page.lines.length <= layout.capacity));
  assert.ok(layout.pages[1].context);
});

test('pop-on interim 更新後句段字位錨點落在相鄰頁，回看不強制回最新', () => {
  const segments = [
    { id: 1, type: 'segment', source: 'speech', status: 'final', text: '第一句，內容接續。' },
    { id: 2, type: 'segment', source: 'speech', status: 'interim', text: '第二句暫定內容繼續增長' }
  ];
  const first = layoutPopOn(segments, { width: 60, height: 40, font: 20, lineHeight: 1, padding: 0 });
  const reviewed = Math.max(0, first.pages.length - 2);
  const anchor = first.pages[reviewed].startAnchor;
  const updated = layoutPopOn([
    segments[0], { ...segments[1], text: '第二句暫定內容繼續增長，接著還有文字' }
  ], { width: 60, height: 40, font: 20, lineHeight: 1, padding: 0 });
  assert.ok(pageAtAnchor(updated.pages, anchor) >= 0);
  assert.notEqual(pageAtAnchor(updated.pages, anchor), updated.pages.length - 1);
});
