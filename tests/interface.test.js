import test from 'node:test';
import assert from 'node:assert/strict';

test('新版介面以對話句段驅動模式切換與文字插播', async () => {
  class Element {
    constructor() { this.value = ''; this.textContent = ''; this.hidden = false; this.children = []; this.style = {}; this.dataset = {}; this.listeners = {}; this.scrollHeight = 0; this.scrollTop = 0; this.clientHeight = 400; this.clientWidth = 800; this.classList = { toggle() {}, add() {}, remove() {} }; }
    addEventListener(name, fn) { this.listeners[name] = fn; }
    append(...items) { this.children.push(...items); }
    replaceChildren(...items) { this.children = items; }
    setAttribute() {}
    showModal() { this.open = true; }
    close() { this.open = false; }
    focus() {}
    getBoundingClientRect() { return { width: 800, height: 400 }; }
    click() { this.onclick?.({}); this.listeners.click?.({}); }
  }
  const elements = new Map();
  globalThis.document = { body: new Element(), documentElement: { style: { setProperty() {}, requestFullscreen() { return Promise.resolve(); } } }, hidden: false,
    getElementById(id) { if (!elements.has(id)) elements.set(id, new Element()); return elements.get(id); },
    createElement() { return new Element(); }, addEventListener() {} };
  const windowEvents = {};
  globalThis.window = { addEventListener(name, fn) { windowEvents[name] = fn; } };
  globalThis.SpeechRecognition = class { constructor() { globalThis.lastRecognition = this; } start() { this.onstart?.(); } abort() { this.aborted = true; } };
  const values = new Map([['ting-display-v1', JSON.stringify({ version: 4, settingsRevision: 3, phrases: ['示例句'], settings: { mode: 'pop', size: 10, speed: 2, theme: 'light', idleMinutes: 3, railSide: 'right', visibleLines: 3 } })]]);
  globalThis.localStorage = { getItem(key) { return values.get(key) ?? null; }, setItem(key, value) { values.set(key, value); } };
  Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true });
  globalThis.location = { protocol: 'file:', hostname: '' };
  globalThis.fetch = async () => ({ type: 'opaque', ok: false });
  globalThis.history = { state: null, pushState(s) { this.state = s; }, back() {} };
  globalThis.requestAnimationFrame = () => 1; globalThis.cancelAnimationFrame = () => {};
  globalThis.setTimeout = () => 1; globalThis.clearTimeout = () => {};
  await import('../core.js'); await import('../conversation.js'); await import('../modes.js'); await import('../log.js'); await import('../speech.js'); await import('../version.js');
  assert.equal(typeof globalThis.SpeechRecognition, 'function');
  await import('../app.js?interface-test');
  const get = id => { if (!elements.has(id)) elements.set(id, new Element()); return elements.get(id); };
  get('insert-cover').hidden = true; get('more-panel').hidden = true;
  get('start-voice').click(); assert.equal(get('mode-label').textContent, '整頁'); assert.equal(get('start-voice-label').textContent, '開始講話');
  assert.ok(globalThis.lastRecognition, 'fake Recognition did not start');
  globalThis.lastRecognition.onresult({ results: [{ 0: { transcript: 'pop 第一頁。' }, isFinal: true }] });
  assert.equal(get('pop-body').children.map(node => node.textContent).join(''), 'pop 第一頁。'); assert.equal(get('pop-page-number').textContent, '1 / 1');
  globalThis.lastRecognition.onresult({ results: [
    { 0: { transcript: 'pop 第一頁。' }, isFinal: true },
    { 0: { transcript: 'pop 第二頁。' }, isFinal: true }
  ] });
  assert.equal(get('pop-page-number').textContent, '1 / 2');
  get('pop-next').click(); assert.equal(get('pop-page-number').textContent, '2 / 2');
  get('pop-prev').click(); assert.equal(get('pop-page-number').textContent, '1 / 2'); assert.equal(get('back-latest').hidden, false);
  get('back-latest').click(); assert.equal(get('pop-page-number').textContent, '2 / 2');
  get('back-latest').hidden = true;
  get('mode-toggle').click(); get('mode-toggle').click();
  const roll = get('roll-view'); roll.scrollHeight = 1000; roll.clientHeight = 400;
  roll.listeners.touchstart({ touches: [{ clientY: 100 }] });
  roll.listeners.touchend({ changedTouches: [{ clientY: 150 }] });
  assert.equal(get('back-latest').hidden, false);
  roll.onscroll({ target: roll }); assert.equal(get('back-latest').hidden, false, 'programmatic scroll must not immediately close review');
  roll.listeners.touchstart({ touches: [{ clientY: 100 }] });
  roll.listeners.touchend({ changedTouches: [{ clientY: 50 }] });
  assert.equal(get('back-latest').hidden, true, 'upward gesture at latest returns to follow');
  get('mode-toggle').click();
  get('open-typing').click(); get('message').value = '測試插播文字'; get('message').oninput(); get('show').click();
  assert.equal(get('insert-text').textContent, '測試插播文字');
  assert.equal(get('insert-cover').hidden, false);
  get('insert-return').click();
  assert.equal(get('insert-cover').hidden, true);
  get('mode-toggle').click(); assert.equal(get('mode-label').textContent, '跑馬');
  get('mode-toggle').click(); assert.equal(get('mode-label').textContent, '連續');
  get('mode-toggle').click(); assert.equal(get('mode-label').textContent, '整頁');
  assert.equal(get('listening-label').textContent, '聆聽中');
  get('open-typing').click(); get('message').value = '插播檢查'; get('show').click();
  assert.equal(get('listening-label').textContent, '插播暫停');
  get('mic-toggle').click(); assert.equal(get('listening-label').textContent, '關閉');
  get('insert-return').click(); assert.equal(get('listening-label').textContent, '關閉');
  get('open-typing').click(); get('message').value = '重新開始檢查'; get('show').click();
  get('mic-toggle').click(); assert.equal(get('insert-cover').hidden, true);
  assert.equal(get('listening-label').textContent, '聆聽中');
  const beforeOffline = globalThis.lastRecognition;
  globalThis.navigator.onLine = false; windowEvents.offline();
  assert.equal(get('listening-label').textContent, '離線等待中');
  get('mic-toggle').click(); get('mic-toggle').click();
  assert.equal(globalThis.lastRecognition, beforeOffline);
  assert.equal(get('listening-label').textContent, '離線等待中');
  globalThis.navigator.onLine = true; windowEvents.online(); await Promise.resolve(); await Promise.resolve();
  assert.notEqual(globalThis.lastRecognition, beforeOffline);
  assert.equal(get('listening-label').textContent, '聆聽中');
});
