import test from 'node:test';
import assert from 'node:assert/strict';

test('新版介面以對話句段驅動模式切換與文字插播', async () => {
  class Element {
    constructor() { this.value = ''; this.textContent = ''; this.hidden = false; this.children = []; this.style = {}; this.dataset = {}; this.listeners = {}; this.scrollHeight = 0; this.scrollTop = 0; this.clientHeight = 400; this.clientWidth = 800; const classes = new Set(); this.classList = { toggle(name, force) { if (force === undefined ? !classes.has(name) : force) classes.add(name); else classes.delete(name); }, add(name) { classes.add(name); }, remove(name) { classes.delete(name); }, contains(name) { return classes.has(name); } }; }
    addEventListener(name, fn) { this.listeners[name] = fn; }
    append(...items) { this.children.push(...items); }
    replaceChildren(...items) { this.children = items; }
    setAttribute() {}
    showModal() { this.open = true; }
    close() { this.open = false; }
    focus() {}
    getBoundingClientRect() { return { width: 800, height: 400 }; }
    click() { const event = { target: this, preventDefault() {}, stopPropagation() {} }; this.onclick?.(event); this.listeners.click?.(event); }
  }
  const elements = new Map(), documentEvents = {}; let fullscreenRequests = 0, fullscreenSucceeds = false;
  globalThis.document = { body: new Element(), fullscreenElement: null, documentElement: { style: { setProperty() {} }, async requestFullscreen() { fullscreenRequests++; if (!fullscreenSucceeds) throw Error('denied'); globalThis.document.fullscreenElement = {}; documentEvents.fullscreenchange?.(); } }, hidden: false,
    getElementById(id) { if (!elements.has(id)) elements.set(id, new Element()); elements.get(id).id = id; return elements.get(id); },
    createElement() { return new Element(); }, addEventListener(name, fn) { documentEvents[name] = fn; } };
  Object.defineProperty(globalThis, 'screen', { value: { orientation: { async lock() {}, unlock() {} } }, configurable: true });
  const windowEvents = {};
  globalThis.window = { addEventListener(name, fn) { windowEvents[name] = fn; } };
  globalThis.SpeechRecognition = class { constructor() { globalThis.lastRecognition = this; } start() { this.onstart?.(); } abort() { this.aborted = true; } };
  const values = new Map([['ting-display-v1', JSON.stringify({ version: 4, settingsRevision: 3, phrases: ['示例句'], settings: { mode: 'pop', size: 10, speed: 2, theme: 'light', idleMinutes: 3, railSide: 'right', visibleLines: 3 } })]]);
  globalThis.localStorage = { getItem(key) { return values.get(key) ?? null; }, setItem(key, value) { values.set(key, value); } };
  Object.defineProperty(globalThis, 'navigator', { value: { onLine: false }, configurable: true });
  globalThis.location = { protocol: 'file:', hostname: '' };
  globalThis.fetch = async () => ({ type: 'opaque', ok: false });
  globalThis.history = { state: null, pushState(s) { this.state = s; }, back() {} };
  globalThis.requestAnimationFrame = () => 1; globalThis.cancelAnimationFrame = () => {};
  const timers = []; globalThis.setTimeout = (fn, delay) => { timers.push({ fn, delay }); return timers.length; }; globalThis.clearTimeout = () => {};
  await import('../core.js'); await import('../conversation.js'); await import('../modes.js'); await import('../log.js'); await import('../speech.js'); await import('../version.js');
  assert.equal(typeof globalThis.SpeechRecognition, 'function');
  await import('../app.js?interface-test');
  const get = id => { if (!elements.has(id)) elements.set(id, new Element()); return elements.get(id); };
  assert.match(get('home-notice').textContent, /離線/);
  const startupLog = JSON.parse(values.get('ting-display-log-v1'));
  assert.ok(startupLog.some(row => row.event === 'app-start' && row.online === false), 'cold startup logs navigator.onLine');
  globalThis.navigator.onLine = true; windowEvents.online();
  get('insert-cover').hidden = true; get('more-panel').hidden = true;
  get('start-voice').click(); await Promise.resolve(); await Promise.resolve(); assert.equal(get('mode-label').textContent, '整頁'); assert.equal(get('start-voice-label').textContent, '開始講話');
  assert.ok(globalThis.lastRecognition, 'fake Recognition did not start');
  assert.equal(get('restore-presentation').hidden, false, 'fullscreen denial leaves the dedicated restore button visible');
  get('conversation').listeners.pointerdown({ target: { id: 'mode-toggle' }, preventDefault() {} });
  assert.equal(fullscreenRequests, 1, 'ordinary taps do not retry fullscreen');
  fullscreenSucceeds = true; get('restore-presentation').click(); await Promise.resolve(); await Promise.resolve();
  assert.equal(fullscreenRequests, 2, 'the dedicated button retries fullscreen');
  assert.equal(get('restore-presentation').hidden, true, 'successful fullscreen and orientation lock hide the button');
  globalThis.document.fullscreenElement = null; documentEvents.fullscreenchange();
  assert.equal(get('restore-presentation').hidden, false, 'fullscreenchange exposes restore after an external exit');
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
  assert.equal(get('back-latest').hidden, false, 'must not leave review until the user has moved at least 30px from bottom');
  roll.scrollTop = 559; roll.onscroll({ target: roll });
  assert.equal(get('back-latest').hidden, false, 'moving 41px away should keep review active');
  roll.scrollTop = 580; roll.onscroll({ target: roll });
  assert.equal(get('back-latest').hidden, true, 'returning within 30px after leaving bottom restores follow');
  roll.scrollHeight = 425; roll.scrollTop = 0;
  roll.listeners.touchstart({ touches: [{ clientY: 100 }] });
  roll.listeners.touchend({ changedTouches: [{ clientY: 150 }] });
  roll.onscroll({ target: roll });
  roll.listeners.touchstart({ touches: [{ clientY: 100 }] });
  roll.listeners.touchend({ changedTouches: [{ clientY: 50 }] });
  assert.equal(get('back-latest').hidden, false, 'ranges under 30px require the back-latest button');
  get('back-latest').click();
  assert.equal(get('back-latest').hidden, true);
  get('mode-toggle').click();
  get('open-typing').click(); get('message').value = '測試插播文字'; get('message').oninput(); get('show').click();
  assert.equal(get('insert-text').textContent, '測試插播文字');
  assert.equal(get('insert-cover').hidden, false);
  const dimTimer = [...timers].reverse().find(timer => timer.delay === 180000);
  assert.ok(dimTimer, 'insert pause should schedule idle dim'); dimTimer.fn();
  assert.equal(get('idle-dimmer').hidden, false);
  get('conversation').listeners.pointerdown({ target: get('idle-dimmer'), preventDefault() {} });
  assert.equal(get('idle-dimmer').hidden, false, 'pointerdown must leave the overlay in place until click');
  const insertReturnBeforeDimClick = get('insert-return').onclick;
  get('idle-dimmer').click();
  assert.equal(get('insert-return').onclick, insertReturnBeforeDimClick);
  assert.equal(get('idle-dimmer').hidden, true, 'first tap clears only the dim overlay');
  assert.equal(get('insert-cover').hidden, false, 'first tap must not activate controls under the overlay');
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
  const dimCountBeforeOffline = timers.filter(timer => timer.delay === 180000).length;
  globalThis.navigator.onLine = false; windowEvents.offline();
  assert.equal(get('listening-label').textContent, '離線等待中');
  assert.equal(timers.filter(timer => timer.delay === 180000).length, dimCountBeforeOffline, 'offline waiting does not schedule dim');
  get('mic-toggle').click(); get('mic-toggle').click();
  assert.equal(globalThis.lastRecognition, beforeOffline);
  assert.equal(get('listening-label').textContent, '離線等待中');
  globalThis.navigator.onLine = true; windowEvents.online(); await Promise.resolve(); await Promise.resolve();
  assert.notEqual(globalThis.lastRecognition, beforeOffline);
  assert.equal(get('listening-label').textContent, '聆聽中');
  const activity = JSON.parse(values.get('ting-display-log-v1'));
  assert.ok(activity.some(row => row.event === 'app-start' && row.online === false), 'startup onLine is recorded without conversation text');
  assert.equal(activity.filter(row => row.event === 'review-enter').length, 3, 'roll and pop review entries log once each');
  globalThis.lastRecognition.onerror({ error: 'not-allowed' });
  assert.equal(get('listening-label').textContent, '關閉');
  const fatalErrorDim = [...timers].reverse().find(timer => timer.delay === 180000);
  assert.ok(fatalErrorDim, 'fatal speech error schedules the idle timer');
  fatalErrorDim.fn(); assert.equal(get('idle-dimmer').hidden, false, 'fatal speech error can still dim while idle');
  const pageBeforeDimClick = get('pop-page-number').textContent;
  get('conversation').listeners.pointerdown({ target: get('idle-dimmer'), preventDefault() {} });
  assert.equal(get('idle-dimmer').hidden, false, 'fullscreen-mode pointerdown also waits for click');
  get('idle-dimmer').click();
  assert.equal(get('pop-page-number').textContent, pageBeforeDimClick, 'first tap does not trigger pop page controls');
});
