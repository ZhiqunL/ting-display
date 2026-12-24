import test from 'node:test';
import assert from 'node:assert/strict';

// 以簡化 DOM 驗證事件連接。實際排版與辨識服務仍需裝置驗證。
test('展示控制、語音停止回看、返回及常用句操作', async () => {
  class Element {
    constructor() {
      this.value = ''; this.textContent = ''; this.hidden = false; this.children = [];
      this.style = {}; this.listeners = {}; this.scrollWidth = 200;
      const classes = new Set();
      this.classList = {
        toggle(name, force) { if (force ?? !classes.has(name)) classes.add(name); else classes.delete(name); },
        contains: name => classes.has(name)
      };
    }
    addEventListener(name, fn) { this.listeners[name] = fn; }
    append(...items) { this.children.push(...items); }
    replaceChildren() { this.children = []; }
    showModal() { this.open = true; }
    close() { this.open = false; }
    focus() {}
    getBoundingClientRect() { return { left: 0, top: 0, right: 800, width: 800, height: 400 }; }
    click() { const e = { stopPropagation() {} }; this.onclick?.(e); this.listeners.click?.(e); }
  }
  const elements = new Map(), values = new Map(), events = {};
  const get = id => {
    if (!elements.has(id)) elements.set(id, new Element());
    return elements.get(id);
  };
  for (const id of ['display', 'speech-view', 'phrase-overlay', 'adjust-panel', 'latest']) get(id).hidden = true;
  globalThis.document = { getElementById: get, createElement: () => new Element(),
    addEventListener(name, fn) { events[name] = fn; }, fullscreenElement: null };
  globalThis.window = { addEventListener(name, fn) { events[name] = fn; } };
  globalThis.localStorage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
  globalThis.innerWidth = 800; globalThis.innerHeight = 400;
  let updateCalls = 0, registrationCalls = 0;
  const registration = {
    waiting: null, installing: null, active: {},
    async update() { updateCalls++; },
    addEventListener() {}
  };
  const worker = {
    controller: null,
    register() { registrationCalls++; return Promise.resolve(registration); },
    addEventListener() {}
  };
  Object.defineProperty(globalThis, 'navigator', { value: { onLine: true, serviceWorker: worker }, configurable: true });
  globalThis.location = { protocol: 'https:', hostname: '' };
  globalThis.confirm = () => true; globalThis.alert = () => {};
  let recognition, tick, backs = 0;
  globalThis.SpeechRecognition = class {
    constructor() { recognition = this; }
    start() { this.onstart(); }
    abort() { this.aborted = true; }
  };
  globalThis.history = {
    state: null, pushState(state) { this.state = state; },
    back() { backs++; this.state = null; events.popstate?.(); }
  };
  globalThis.requestAnimationFrame = fn => { tick = fn; return 1; };
  globalThis.cancelAnimationFrame = () => {};
  const realTimeout = globalThis.setTimeout, realClear = globalThis.clearTimeout;
  const timers = new Map(); let timerId = 0;
  globalThis.setTimeout = fn => { timers.set(++timerId, fn); return timerId; };
  globalThis.clearTimeout = id => timers.delete(id);
  try {
    await import('../core.js'); await import('../display-tools.js'); await import('../speech.js');
    await import('../version.js'); await import('../app.js');
    await Promise.resolve(); await Promise.resolve();
    assert.equal(registrationCalls, 1);
    const initialChecks = updateCalls;
    await get('check-update').onclick();
    assert.equal(updateCalls, initialChecks + 1);
    assert.equal(get('notice').textContent, '檢查完成，目前已是最新版本。');
    assert.equal(get('show').disabled, true);
    get('message').value = '甲乙丙丁戊己庚辛壬癸'.repeat(8); get('message').oninput();
    get('quick-add').click();
    assert.ok(JSON.parse(values.get('ting-display-v1')).phrases.includes(get('message').value));
    get('mode').value = 'large'; get('mode').listeners.input();
    get('show').click(); assert.equal(get('display').hidden, false);
    const first = get('display-text').textContent;
    get('stage').listeners.click({ clientX: 700, clientY: 100 });
    assert.notEqual(get('display-text').textContent, first);
    get('stage').listeners.click({ clientX: 100, clientY: 100 });
    assert.equal(get('display-text').textContent, first);
    get('display-vertical').click(); assert.ok(get('viewport').classList.contains('vertical'));
    get('display-size').click();
    assert.equal(get('adjust-panel').hidden, false);
    get('adjust-content').children[0].children[2].click();
    assert.equal(JSON.parse(values.get('ting-display-v1')).settings.size, 5);
    get('close-adjust').click(); get('rotate').click();
    assert.match(get('viewport').style.transform, /rotate\(90deg\)/);
    events.popstate(); assert.equal(get('display').hidden, true);
    get('start-voice').click();
    assert.equal(get('listening-indicator').hidden, false);
    const interim = [{ transcript: '測試語音' }]; interim.isFinal = false;
    recognition.onresult({ results: [interim] });
    tick(100); tick(200);
    const oldRecognition = recognition;
    get('voice-toggle').click();
    assert.equal(oldRecognition.aborted, true);
    assert.equal(get('voice-toggle').textContent, '▶ 清除重講');
    assert.equal(get('review-hint').hidden, false);
    const frozen = get('speech-line').style.transform;
    oldRecognition.onresult({ results: [interim] });
    tick(300); assert.equal(get('speech-line').style.transform, frozen);
    get('voice-toggle').click();
    assert.equal(get('speech-line').children.length, 0);
    assert.equal(get('listening-indicator').hidden, false);
    get('open-phrases').click(); assert.equal(get('phrase-overlay').hidden, false);
    events.popstate(); assert.equal(get('phrase-overlay').hidden, true);
    get('exit').click(); assert.equal(get('display').hidden, true); assert.equal(backs, 1);
    get('manage').click(); get('phrase-input').value = '新增句'; get('save-phrase').click();
    assert.ok(JSON.parse(values.get('ting-display-v1')).phrases.includes('新增句'));
    assert.equal(values.get('ting-display-draft'), '甲乙丙丁戊己庚辛壬癸'.repeat(8));
  } finally { globalThis.setTimeout = realTimeout; globalThis.clearTimeout = realClear; }
});
