import test from 'node:test';
import assert from 'node:assert/strict';

test('新版介面以對話句段驅動模式切換與文字插播', async () => {
  let fakeNow = 1_800_000_000_000;
  const realNow = Date.now; Date.now = () => fakeNow;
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
  const locks = []; let wakeRequests = 0;
  Object.defineProperty(globalThis, 'navigator', { value: { onLine: false, mediaDevices: { async getUserMedia() { return { getTracks: () => [{ stop() {} }] }; } }, wakeLock: { async request() { wakeRequests++; const lock = { released: false, addEventListener() {}, async release() { this.released = true; } }; locks.push(lock); return lock; } } }, configurable: true });
  globalThis.AudioContext = class { async resume() {} };
  globalThis.location = { protocol: 'file:', hostname: '' };
  globalThis.fetch = async () => ({ type: 'opaque', ok: false });
  globalThis.history = { state: null, pushState(s) { this.state = s; }, back() {} };
  globalThis.requestAnimationFrame = () => 1; globalThis.cancelAnimationFrame = () => {};
  const timers = []; globalThis.setTimeout = (fn, delay) => { timers.push({ fn, delay }); return timers.length; }; globalThis.clearTimeout = () => {};
  await import('../core.js'); await import('../conversation.js'); await import('../modes.js'); await import('../log.js'); await import('../speech.js'); await import('../tinyasr-engine.js'); await import('../version.js');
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
  assert.ok(timers.some(timer => timer.delay === 300000), 'legacy 3 minute preference migrates to a 5 minute timeout');
  get('insert-return').click();
  assert.equal(get('insert-cover').hidden, true);
  get('mode-toggle').click(); assert.equal(get('mode-label').textContent, '跑馬');
  get('mode-toggle').click(); assert.equal(get('mode-label').textContent, '連續');
  get('mode-toggle').click(); assert.equal(get('mode-label').textContent, '整頁');
  assert.equal(get('listening-label').textContent, '聆聽中');
  get('open-typing').click(); get('message').value = '插播檢查'; get('show').click();
  assert.equal(get('listening-label').textContent, '插播暫停');
  get('mic-toggle').click(); assert.equal(get('listening-label').textContent, '已暫停');
  get('insert-return').click(); assert.equal(get('listening-label').textContent, '已暫停');
  get('open-typing').click(); get('message').value = '重新開始檢查'; get('show').click();
  get('mic-toggle').click(); assert.equal(get('insert-cover').hidden, true);
  assert.equal(get('listening-label').textContent, '聆聽中');
  const beforeOffline = globalThis.lastRecognition;
  const idleCountBeforeOffline = timers.filter(timer => timer.delay === 300000).length;
  globalThis.navigator.onLine = false; windowEvents.offline();
  assert.equal(beforeOffline.aborted, true, 'offline fallback aborts the cloud recognizer before handing over');
  assert.equal(get('listening-label').textContent, '離線等待中');
  assert.equal(timers.filter(timer => timer.delay === 300000).length, idleCountBeforeOffline, 'offline listening keeps the already armed global timeout');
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
  assert.equal(get('listening-label').textContent, '已暫停');
  await Promise.resolve(); await Promise.resolve();
  const requestCount = wakeRequests;
  documentEvents.visibilitychange?.(); await Promise.resolve(); await Promise.resolve();
  assert.equal(wakeRequests, requestCount, 'visibility changes do not create duplicate Wake Locks');
  const expiry = [...timers].reverse().find(timer => timer.delay === 300000);
  assert.ok(expiry, 'fatal speech error keeps the global idle timeout armed');
  fakeNow += 300000; expiry.fn();
  assert.equal(get('idle-cover').open, true, 'idle expiry opens the top-layer cover');
  assert.equal(get('idle-new').hidden, false, 'an existing conversation offers a new conversation action');
  assert.ok(locks.at(-1)?.released, 'idle expiry releases the held Wake Lock');
  documentEvents.keydown?.({ key: 'Escape', preventDefault() { this.prevented = true; } });
  assert.equal(get('idle-cover').open, true, 'Escape cannot dismiss the timeout cover');
  get('idle-continue').click();
  assert.equal(get('idle-cover').open, false);
  assert.equal(get('listening-label').textContent, '已暫停', 'continuing leaves listening paused');
  await Promise.resolve(); await Promise.resolve();
  get('idle-minutes').value = '0'; get('idle-minutes').onchange({ target: { value: '0' } });
  await Promise.resolve(); await Promise.resolve();
  const keepAwakeLock = locks.find(lock => !lock.released);
  assert.ok(keepAwakeLock, 'Keep Awake holds a Wake Lock after continuing');
  const recognizerAtEnd = globalThis.lastRecognition;
  get('end-dialog-open').click(); get('confirm-end').click();
  assert.equal(recognizerAtEnd.aborted, true, 'ending returns home only after aborting cloud recognition');
  assert.equal(get('conversation').hidden, true, 'ending the conversation returns home');
  assert.equal(keepAwakeLock.released, false, 'ending a conversation keeps the Keep Awake lock');
  get('start-voice').click(); await Promise.resolve(); await Promise.resolve();
  globalThis.document.fullscreenElement = null;
  windowEvents.popstate?.();
  assert.equal(get('conversation').hidden, true, 'browser back returns home');
  assert.equal(keepAwakeLock.released, false, 'browser back keeps the Keep Awake lock');
  let selectionDownloads = 0;
  const install = globalThis.TinyAsrTools.TinyAsrEngine.prototype.install;
  globalThis.TinyAsrTools.TinyAsrEngine.prototype.install = async () => { selectionDownloads++; };
  const engineChoice = get('speech-engine'); engineChoice.value = 'tinyasr';
  await engineChoice.onchange({ target: engineChoice });
  assert.equal(selectionDownloads, 0, 'choosing TinyASR does not download until the explicit readiness action');
  engineChoice.value = 'cloud'; await engineChoice.onchange({ target: engineChoice });
  globalThis.TinyAsrTools.TinyAsrEngine.prototype.install = install;
  const prototype = globalThis.TinyAsrTools.TinyAsrEngine.prototype;
  const originalOfflineMethods = { isInstalled: prototype.isInstalled, prepareAudioContext: prototype.prepareAudioContext, load: prototype.load, start: prototype.start, stop: prototype.stop };
  let offlineEngineRef = null; const offlineStopReasons = [];
  prototype.isInstalled = async () => true;
  prototype.prepareAudioContext = async () => true;
  prototype.load = async () => true;
  prototype.start = async function (sessionId) { offlineEngineRef = this; this.sessionId = sessionId; this.active = true; this.onState({ state: 'listening' }); return true; };
  prototype.stop = async function (reason) {
    offlineStopReasons.push(reason);
    if (this.active) {
      await new Promise(resolve => setImmediate(resolve));
      this.onEvent({ sessionId: this.sessionId, sequence: 2, finals: ['我們下午去高位。'], interim: '', appendOnly: true });
    }
    this.active = false;
  };
  engineChoice.value = 'tinyasr'; await engineChoice.onchange({ target: engineChoice });
  get('start-voice').click(); await new Promise(resolve => setImmediate(resolve));
  assert.ok(offlineEngineRef?.active, 'the offline session starts for the insert ordering fixture');
  assert.match(get('engine-label').textContent, /TinyASR/, 'the insert fixture is using the offline engine');
  assert.equal(get('mic-label').textContent, '暫停聆聽', 'the insert fixture has listening intent enabled');
  offlineEngineRef.onEvent({ sessionId: offlineEngineRef.sessionId, sequence: 1, finals: [], interim: '我們下午。', appendOnly: true });
  get('open-typing').click(); get('message').value = '打字測試'; get('show').click();
  assert.equal(offlineStopReasons.length, 1, 'offline insertion stops and awaits TinyASR finish');
  get('message').value = '重複點擊不應插入'; get('show').click();
  await new Promise(resolve => setImmediate(resolve));
  const renderedSegments = get('roll-view').children.map(node => node.textContent).join('|');
  assert.equal((renderedSegments.match(/我們下午去高位。/g) || []).length, 1, `finish tail appears once: ${renderedSegments}`);
  assert.ok(renderedSegments.indexOf('我們下午去高位。') < renderedSegments.indexOf('打字測試'), 'finish tail stays before inserted text');
  assert.equal(renderedSegments.includes('重複點擊不應插入'), false, 'a second insert is ignored while finish is pending');
  get('insert-return').click(); await new Promise(resolve => setImmediate(resolve));
  get('open-typing').click(); get('message').value = '暫停期間仍要插播'; get('show').click();
  get('mic-toggle').click();
  get('mic-toggle').click();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(get('insert-cover').hidden, false, 'pausing during finish wait still opens the insert page');
  assert.equal(get('insert-text').textContent, '暫停期間仍要插播');
  assert.equal(get('listening-label').textContent, '已暫停', 'pause remains visible while the insert is pending');
  assert.equal(offlineEngineRef.active, false, 'start is ignored while the pending insert page is still waiting');
  get('insert-return').click(); await new Promise(resolve => setImmediate(resolve));
  get('open-typing').click(); get('message').value = '結束後不可冒出'; get('show').click();
  get('end-dialog-open').click(); get('confirm-end').click();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(get('conversation').hidden, true, 'end during finish wait stays on the home screen');
  assert.equal(get('insert-cover').hidden, true, 'end during finish wait does not reopen the insert page');
  assert.equal(get('roll-view').children.some(node => node.textContent.includes('結束後不可冒出')), false, 'insert text is discarded after the conversation ends');
  engineChoice.value = 'cloud'; await engineChoice.onchange({ target: engineChoice }); await new Promise(resolve => setImmediate(resolve));
  get('start-voice').click(); await new Promise(resolve => setImmediate(resolve));
  globalThis.navigator.onLine = false; windowEvents.offline(); await new Promise(resolve => setImmediate(resolve));
  assert.match(get('engine-label').textContent, /TinyASR/, 'a downloaded model takes over as cloud fallback');
  globalThis.document.hidden = true; documentEvents.visibilitychange(); await new Promise(resolve => setImmediate(resolve));
  globalThis.document.hidden = false; documentEvents.visibilitychange(); await new Promise(resolve => setImmediate(resolve));
  assert.match(get('engine-label').textContent, /TinyASR/, 'background resume keeps the active offline fallback');
  globalThis.navigator.onLine = true; windowEvents.online();
  get('mic-toggle').click(); get('mic-toggle').click(); await new Promise(resolve => setImmediate(resolve));
  assert.match(get('engine-label').textContent, /雲端語音/, 'only the user start action clears fallback and follows the cloud preference');
  for (const [name, method] of Object.entries(originalOfflineMethods)) prototype[name] = method;
  engineChoice.value = 'cloud'; await engineChoice.onchange({ target: engineChoice });
  Date.now = realNow;
});
