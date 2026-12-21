import test from 'node:test';
import assert from 'node:assert/strict';

// 以簡化的畫面物件測試事件連接。實際排版與瀏覽器能力仍需裝置測試。
test('畫面事件可展示、旋轉、分段並管理本機常用句', async () => {
  class Element {
    constructor() {
      this.value = ''; this.textContent = ''; this.hidden = false; this.children = [];
      this.style = {}; this.listeners = {}; this.clientWidth = 400; this.clientHeight = 700;
      this.scrollWidth = 200; this.scrollHeight = 100;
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
    getBoundingClientRect() { return { left: 0, top: 0, width: 400, height: 800 }; }
    click() { const event = { stopPropagation() { this.stopped = true; } }; this.onclick?.(event); this.listeners.click?.(event); }
  }
  const elements = new Map(), values = new Map();
  const get = id => {
    if (!elements.has(id)) elements.set(id, new Element());
    return elements.get(id);
  };
  const documentListeners = {};
  globalThis.document = {
    getElementById: get, createElement: () => new Element(),
    addEventListener(name, fn) { (documentListeners[name] ??= []).push(fn); }, fullscreenElement: null
  };
  globalThis.window = { addEventListener() {} };
  globalThis.localStorage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
  globalThis.innerWidth = 400; globalThis.innerHeight = 800;
  let registered = false, reloads = 0, controllerChange, activation;
  const waiting = { postMessage(message) { activation = message.type; } };
  let checks = 0;
  const registration = { waiting, update() { checks++; return Promise.resolve(); }, addEventListener() {} };
  const worker = { controller: {}, register() { registered = true; return Promise.resolve(registration); },
    addEventListener(name, fn) { if (name === 'controllerchange') controllerChange = fn; } };
  Object.defineProperty(globalThis, 'navigator', { value: { serviceWorker: worker }, configurable: true });
  globalThis.location = { protocol: 'https:', hostname: '', reload() { reloads++; } };
  globalThis.confirm = () => true; globalThis.alert = () => {};
  let recognition;
  globalThis.SpeechRecognition = class {
    constructor() { recognition = this; }
    start() { this.onstart(); }
    abort() {}
  };
  let tick;
  globalThis.requestAnimationFrame = fn => { tick = fn; return 1; }; globalThis.cancelAnimationFrame = () => {};
  await import('../core.js');
  await import('../display-tools.js');
  await import('../speech.js');
  await import('../version.js');
  await import('../app.js');
  assert.equal(get('app-version').textContent, '版本 1.4.2');
  await Promise.resolve();
  assert.equal(registered, true);
  assert.equal(checks, 1);
  document.visibilityState = 'hidden'; documentListeners.visibilitychange.forEach(fn => fn());
  assert.equal(checks, 1);
  document.visibilityState = 'visible'; documentListeners.visibilitychange.forEach(fn => fn());
  assert.equal(checks, 2);
  assert.equal(get('update-app').hidden, false);
  assert.equal(get('show').disabled, true);
  get('message').value = '  '; get('message').oninput();
  assert.equal(get('quick-add').disabled, true);
  get('message').value = '快速收藏'; get('message').oninput();
  assert.equal(values.get('ting-display-draft'), '快速收藏');
  assert.equal(get('quick-add').disabled, false);
  get('quick-add').click();
  assert.equal(get('message').value, '快速收藏');
  assert.equal(get('quick-notice').textContent, '已新增至常用句。');
  assert.ok(JSON.parse(values.get('ting-display-v1')).phrases.includes('快速收藏'));
  get('quick-add').click();
  assert.equal(get('quick-notice').textContent, '已在常用句中。');
  assert.equal(JSON.parse(values.get('ting-display-v1')).phrases.filter(p => p === '快速收藏').length, 1);
  get('mode').value = 'large'; get('mode').listeners.input();
  let locked = '', unlocked = false;
  globalThis.screen = { orientation: { async lock(value) { locked = value; }, unlock() { unlocked = true; } } };
  get('display').requestFullscreen = async () => { document.fullscreenElement = get('display'); };
  get('message').value = '甲乙丙丁戊己庚辛壬癸'.repeat(8); get('message').oninput();
  assert.equal(get('show').disabled, false);
  get('show').click();
  await Promise.resolve(); await Promise.resolve();
  assert.equal(locked, 'landscape');
  assert.equal(get('display').hidden, false);
  assert.equal(get('display-hint').hidden, false);
  assert.deepEqual(JSON.parse(values.get('ting-display-hint-seen')), { large: true });
  assert.deepEqual(get('display-hint').children.map(p => p.textContent), ['點左邊上一段', '長按顯示控制', '點右邊下一段']);
  get('display').listeners.click(); assert.equal(get('display-hint').hidden, true);
  assert.equal(get('segment-controls').hidden, false);
  const first = get('display-text').textContent;
  get('next').click(); assert.notEqual(get('display-text').textContent, first);
  get('prev').click(); assert.equal(get('display-text').textContent, first);
  const click = { stopped: false, stopPropagation() { this.stopped = true; } };
  get('controls').listeners.click(click); assert.equal(click.stopped, true);
  get('stage').listeners.click({ clientY: 700 }); assert.notEqual(get('display-text').textContent, first);
  get('stage').listeners.click({ clientY: 100 }); assert.equal(get('display-text').textContent, first);
  get('stage').listeners.pointerdown({ button: 0, pointerId: 1, clientX: 10, clientY: 100 });
  await new Promise(resolve => setTimeout(resolve, 520));
  get('stage').listeners.pointerup();
  assert.ok(get('stage').classList.contains('controls-hidden'));
  get('stage').listeners.click({ clientY: 700 }); assert.equal(get('display-text').textContent, first);
  get('rotate').click(); assert.match(get('viewport').style.transform, /rotate\(90deg\)/);
  get('size-plus').click(); assert.equal(get('current-size').textContent, '大');
  get('size-minus').click(); assert.equal(get('current-size').textContent, '中');
  for (let i = 0; i < 50; i++) get('show').click();
  get('exit').click(); assert.equal(get('display').hidden, true);
  get('manage').click(); get('phrase-input').value = '新增測試句'; get('save-phrase').click();
  assert.ok(get('phrases').children.some(b => b.textContent === '新增測試句'));
  const stored = JSON.parse(values.get('ting-display-v1'));
  assert.ok(stored.phrases.includes('新增測試句'));
  get('phrases').children.at(-1).click();
  assert.equal(get('display-text').textContent, '新增測試句');
  assert.equal(get('display-hint').hidden, true);
  get('exit').click(); get('delete-all').click();
  assert.equal(JSON.parse(values.get('ting-display-v1')).phrases.length, 0);
  get('file').files = [{ size: 100, text: async () => JSON.stringify(stored) }];
  await get('file').onchange();
  assert.ok(JSON.parse(values.get('ting-display-v1')).phrases.includes('新增測試句'));
  get('mode').value = 'marquee'; get('mode').listeners.input();
  document.fullscreenElement = null; locked = ''; unlocked = false;
  get('show').click();
  assert.equal(get('display-hint').hidden, false);
  assert.deepEqual(JSON.parse(values.get('ting-display-hint-seen')), { large: true, marquee: true });
  get('display').listeners.click(); assert.equal(get('display-hint').hidden, true);
  await Promise.resolve(); await Promise.resolve();
  assert.equal(locked, 'landscape');
  tick(100); tick(200);
  assert.equal(get('display-text').style.transform, 'translateX(775.6px)');
  tick(4300); assert.equal(get('display-text').style.transform, 'translateX(-200px)');
  tick(5300);
  get('stage').listeners.click({ clientY: 400 }); tick(9000);
  assert.equal(get('display-text').style.transform, 'translateX(-200px)');
  get('stage').listeners.click({ clientY: 400 }); tick(9100); tick(10099);
  assert.equal(get('display-text').style.transform, 'translateX(-200px)');
  tick(10100); assert.equal(get('display-text').style.transform, 'translateX(800px)');
  get('stage').listeners.click({ clientY: 400 });
  const paused = get('display-text').style.transform; tick(10200);
  assert.equal(get('display-text').style.transform, paused);
  get('stage').listeners.click({ clientY: 400 }); tick(10300); tick(10400);
  assert.notEqual(get('display-text').style.transform, paused);
  get('faster').click(); assert.equal(get('speed-value').textContent, '2.5 字／秒');
  const before = get('display-text').style.transform;
  get('faster').click(); assert.equal(get('display-text').style.transform, before);
  get('microphone').click();
  assert.equal(get('listening-indicator').hidden, false);
  assert.equal(get('speech-line').style.transform, 'translateX(1600px)');
  const interim = [{ transcript: '暫定語音' }]; interim.isFinal = false;
  recognition.onresult({ results: [interim] });
  assert.equal(get('speech-interim').textContent, '暫定語音');
  tick(10500); tick(10600);
  const speechPosition = get('speech-line').style.transform;
  tick(10700); assert.notEqual(get('speech-line').style.transform, speechPosition);
  const beforeFinal = get('speech-line').style.transform;
  const final = [{ transcript: '暫定語音' }]; final.isFinal = true;
  recognition.onresult({ results: [final] });
  assert.equal(get('speech-final').textContent, '暫定語音');
  assert.equal(get('speech-interim').textContent, '');
  assert.equal(get('speech-line').style.transform, beforeFinal);
  assert.equal(values.get('ting-display-draft'), '甲乙丙丁戊己庚辛壬癸'.repeat(8));
  get('microphone').click(); assert.equal(get('listening-indicator').hidden, true);
  get('phrase-bubble').click(); assert.equal(get('phrase-overlay').hidden, false);
  get('phrase-overlay').listeners.click({ target: get('phrase-overlay'), stopPropagation() {} });
  assert.equal(get('phrase-overlay').hidden, true);
  get('exit').click();
  assert.equal(unlocked, true);
  get('clear').click(); assert.equal(values.get('ting-display-draft'), '');
  assert.equal(reloads, 0);
  globalThis.confirm = () => false; get('update-app').click(); assert.equal(activation, undefined);
  globalThis.confirm = () => true; get('update-app').click(); assert.equal(activation, 'ACTIVATE_UPDATE');
  get('message').value = '展示中更新'; get('message').oninput(); get('show').click();
  controllerChange(); assert.equal(reloads, 0);
  get('exit').click(); get('update-app').click(); assert.equal(reloads, 1);
});
