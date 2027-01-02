import test from 'node:test';
import assert from 'node:assert/strict';
import '../conversation.js';
import '../speech.js';
const { createConversation } = globalThis.ConversationTools;
const { createSpeechController } = globalThis.SpeechTools;

test('每個辨識場次有獨立句段，重啟後短句與長句完整接續', () => {
  for (const finalText of ['新句。', '新場次的長句完整保留前半段與後半段。']) {
    const conversation = createConversation({ clock: () => 100 });
    conversation.beginSession(1);
    conversation.updateSpeech(1, [], '舊場次已進畫面的暫定文字');
    const oldId = conversation.segments[0].id;
    conversation.endSession(1, { reason: 'restart' });
    conversation.beginSession(2);
    assert.equal(conversation.updateSpeech(1, ['舊場次遲到 final'], ''), false);
    conversation.updateSpeech(2, [finalText], '');
    const items = conversation.segments;
    assert.equal(items[0].id, oldId);
    assert.equal(items[0].text, '舊場次已進畫面的暫定文字');
    assert.equal(items[0].status, 'unconfirmed');
    assert.equal(items[1].text, finalText);
    assert.equal(items[1].status, 'final');
  }
});

test('只有新場次 interim 也會新增完整句段，final 只修正本場草稿', () => {
  const conversation = createConversation();
  conversation.beginSession(10);
  conversation.updateSpeech(10, [], '舊場次暫定字');
  conversation.endSession(10);
  conversation.beginSession(11);
  conversation.updateSpeech(11, [], '新場次只有暫定內容');
  conversation.updateSpeech(11, ['新句。'], '');
  const [old, current] = conversation.segments;
  assert.equal(old.text, '舊場次暫定字');
  assert.equal(old.status, 'unconfirmed');
  assert.equal(current.text, '新句。');
  assert.equal(current.status, 'final');
});

test('同場次只接受遞增序號，遲到與重複事件不回改已提交 final', () => {
  const conversation = createConversation(); conversation.beginSession('ordered');
  assert.equal(conversation.updateSpeech('ordered', [], '較舊暫定字', 1, 1), true);
  assert.equal(conversation.updateSpeech('ordered', [], '最新暫定字', 2, 2), true);
  assert.equal(conversation.updateSpeech('ordered', [], '倒序暫定字', 3, 1), false);
  assert.equal(conversation.updateSpeech('ordered', ['已提交句。'], '', 4, 3), true);
  assert.equal(conversation.updateSpeech('ordered', ['重複提交句。'], '', 5, 3), false);
  assert.deepEqual(conversation.segments.map(item => [item.text, item.status]), [['已提交句。', 'final']]);
});

test('final 比本場 interim 短時只替換本場內容，不改舊場次', () => {
  const conversation = createConversation();
  conversation.beginSession('a');
  conversation.updateSpeech('a', [], '舊場次的暫定字');
  conversation.endSession('a');
  conversation.beginSession('b');
  conversation.updateSpeech('b', [], '這是很長的未定稿文字');
  conversation.updateSpeech('b', ['短句。'], '');
  assert.deepEqual(conversation.segments.map(item => item.text), ['舊場次的暫定字', '短句。']);
  assert.deepEqual(conversation.segments.map(item => item.status), ['unconfirmed', 'final']);
});

test('插播會封存暫定句，來源與句段錨點穩定', () => {
  const conversation = createConversation();
  conversation.beginSession(4);
  conversation.updateSpeech(4, [], '正在說的句子');
  const firstId = conversation.segments[0].id;
  conversation.insert('常用句插播', 'phrase');
  const anchor = conversation.anchorAt(firstId, 3);
  conversation.insert('打字句', 'typed');
  assert.deepEqual(conversation.segments.map(item => [item.source, item.status]), [
    ['speech', 'unconfirmed'], ['phrase', 'final'], ['typed', 'final']
  ]);
  assert.deepEqual(conversation.resolveAnchor(anchor), { segmentId: firstId, offset: 3, index: 0 });
  conversation.addInterruption();
  assert.equal(conversation.segments.at(-1).type, 'marker');
  conversation.clear();
  assert.equal(conversation.segments.length, 0);
  assert.equal(conversation.activeSession, null);
});

test('超過歷史上限時整段移除並只留一個提示', () => {
  let now = 0;
  const conversation = createConversation({ maxChars: 8, clock: () => ++now });
  conversation.insert('前三字句', 'typed');
  conversation.insert('中三字句', 'typed');
  conversation.insert('末三字句', 'typed');
  assert.equal(conversation.charCount, 8);
  assert.equal(conversation.segments[0].type, 'marker');
  assert.equal(conversation.segments[0].text, '較早內容已略去');
  assert.equal(conversation.segments.filter(item => item.type === 'marker').length, 1);
  assert.ok(conversation.segments.filter(item => item.type === 'segment').every(item => item.text.length === 4));
});

test('正式辨識控制器注入重啟事件：凍結舊 interim、完整接續並丟棄遲到 final', () => {
  for (const next of [
    { text: '新句。', final: true },
    { text: '新場次較長，所有前段都要完整保留。', final: true },
    { text: '只有新場次 interim', final: false }
  ]) {
    const conversation = createConversation(), recognizers = [], restartTasks = [];
    class InjectedRecognition {
      constructor() { recognizers.push(this); }
      start() { this.onstart(); }
      abort() {}
    }
    const speech = createSpeechController({
      Recognition: InjectedRecognition,
      onSessionStart: id => conversation.beginSession(id),
      onResult: (finals, interim, id) => conversation.updateSpeech(id, finals, interim),
      onSessionEnd: ({ sessionId, reason }) => conversation.endSession(sessionId, { reason }),
      onStatus() {}, onError() {},
      schedule: fn => { restartTasks.push(fn); return restartTasks.length; }, cancel() {}
    });
    speech.start();
    const old = recognizers[0];
    old.onresult({ results: [{ 0: { transcript: '舊場次暫定字' }, isFinal: false }] });
    const frozen = conversation.segments[0].text;
    old.onend();
    assert.equal(conversation.segments[0].status, 'unconfirmed');
    old.onresult({ results: [{ 0: { transcript: '遲到舊場次 final' }, isFinal: true }] });
    assert.equal(conversation.segments[0].text, frozen);
    restartTasks.shift()();
    const fresh = recognizers[1];
    fresh.onresult({ results: [{ 0: { transcript: next.text }, isFinal: next.final }] });
    assert.equal(conversation.segments.length, 2);
    assert.equal(conversation.segments[0].text, frozen);
    assert.equal(conversation.segments[1].text, next.text);
    assert.equal(conversation.segments[1].status, next.final ? 'final' : 'interim');
    speech.stop();
  }
});

test('正式辨識控制器手動關麥會凍結句段但不插入中斷標記', () => {
  const conversation = createConversation();
  let recognizer;
  class InjectedRecognition {
    constructor() { recognizer = this; }
    start() { this.onstart(); }
    abort() {}
  }
  const speech = createSpeechController({
    Recognition: InjectedRecognition,
    onSessionStart: id => conversation.beginSession(id),
    onResult: (finals, interim, id) => conversation.updateSpeech(id, finals, interim),
    onSessionEnd: ({ sessionId, reason }) => conversation.endSession(sessionId, { reason }),
    onStatus() {}, onError() {}
  });
  speech.start();
  recognizer.onresult({ results: [{ 0: { transcript: '關麥前的字' }, isFinal: false }] });
  speech.stop('manual');
  assert.equal(conversation.segments[0].status, 'unconfirmed');
  assert.equal(conversation.segments.some(item => item.source === 'interruption'), false);
});

test('正式控制器承接每秒五字與 3/5/10/20/30 秒重啟，並接收單次 200 字湧入', () => {
  for (const pauseSeconds of [3, 5, 10, 20, 30]) {
    let clock = 1000, pending;
    const conversation = createConversation({ clock: () => clock }), recognizers = [];
    class InjectedRecognition {
      constructor() { recognizers.push(this); }
      start() { this.onstart(); }
      abort() {}
    }
    const speech = createSpeechController({
      Recognition: InjectedRecognition, now: () => clock,
      schedule: fn => { pending = fn; return 1; }, cancel() {},
      onSessionStart(id, info) {
        conversation.beginSession(id);
        if (info.previousEndReason === 'restart' && info.gapMs >= 2000) conversation.addInterruption();
      },
      onResult: (finals, interim, id) => conversation.updateSpeech(id, finals, interim),
      onSessionEnd: ({ sessionId, reason }) => conversation.endSession(sessionId, { reason }),
      onStatus() {}, onError() {}
    });
    speech.start();
    const first = recognizers[0];
    for (let index = 1; index <= 5; index++) {
      clock += 200;
      first.onresult({ results: [{ 0: { transcript: '字'.repeat(index) }, isFinal: false }] });
    }
    assert.equal(conversation.segments[0].text, '字'.repeat(5));
    first.onend(); clock += pauseSeconds * 1000; pending();
    assert.ok(conversation.segments.some(item => item.source === 'interruption'));
    const surge = '湧'.repeat(200);
    recognizers[1].onresult({ results: [{ 0: { transcript: surge }, isFinal: true }] });
    assert.ok(conversation.segments.some(item => item.text === surge && item.status === 'final'));
    speech.stop('manual');
  }
});
