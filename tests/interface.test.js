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
  globalThis.window = { addEventListener() {} };
  globalThis.SpeechRecognition = class { constructor() { globalThis.lastRecognition = this; } start() { this.onstart?.(); } abort() { this.aborted = true; } };
  globalThis.localStorage = { getItem() { return null; }, setItem() {} };
  Object.defineProperty(globalThis, 'navigator', { value: {}, configurable: true });
  globalThis.location = { protocol: 'file:', hostname: '' };
  globalThis.history = { state: null, pushState(s) { this.state = s; }, back() {} };
  globalThis.requestAnimationFrame = () => 1; globalThis.cancelAnimationFrame = () => {};
  globalThis.setTimeout = () => 1; globalThis.clearTimeout = () => {};
  await import('../core.js'); await import('../conversation.js'); await import('../modes.js'); await import('../log.js'); await import('../speech.js'); await import('../version.js');
  await import('../app.js?interface-test');
  const get = id => elements.get(id);
  get('open-typing').click(); get('message').value = '測試插播文字'; get('message').oninput(); get('show').click();
  assert.equal(get('insert-text').textContent, '測試插播文字');
  assert.equal(get('insert-cover').hidden, false);
  get('insert-return').click();
  assert.equal(get('insert-cover').hidden, true);
  get('mode-toggle').click(); assert.equal(get('mode-label').textContent, '整頁');
  get('mode-toggle').click(); assert.equal(get('mode-label').textContent, '跑馬');
  get('mode-toggle').click(); assert.equal(get('mode-label').textContent, '連續');
  get('mic-toggle').click(); assert.equal(get('listening-label').textContent, '聆聽中');
  get('open-typing').click(); get('message').value = '插播檢查'; get('show').click();
  assert.equal(get('listening-label').textContent, '插播暫停');
  get('mic-toggle').click(); assert.equal(get('listening-label').textContent, '關閉');
  get('insert-return').click(); assert.equal(get('listening-label').textContent, '關閉');
  get('open-typing').click(); get('message').value = '重新開始檢查'; get('show').click();
  get('mic-toggle').click(); assert.equal(get('insert-cover').hidden, true);
  assert.equal(get('listening-label').textContent, '聆聽中');
});
