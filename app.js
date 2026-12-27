/*
 * 畫面呈現模塊
 * 職責：將狀態呈現在畫面，收集按鈕與觸控操作。
 * 輸入：本機資料與展示狀態。輸出：畫面更新與使用者事件。
 * 注意：文字一律以 textContent 呈現；展示結束時釋放亮屏鎖。
 */
(() => {
const {
  createMessage, changePhrases, addUniquePhrase, validPhrase, validateData, loadData, saveData,
  createDisplayState, openDisplay, reflowDisplay, goToSegment, balancedLines, FONT_LEVELS,
  advanceMarquee, screenTapAction, landscapeSize, SPEED_LEVELS
} = globalThis.DisplayCore;
const { stagePoint, isDrag } = globalThis.DisplayTools;
const { SpeechStream, createSpeechController } = globalThis.SpeechTools;

const el = id => document.getElementById(id);
// 部分瀏覽器限制本機檔案的儲存功能，無法使用時仍保留當次展示。
let storage;
try { storage = globalThis.localStorage; storage.getItem('ting-display-v1'); }
catch {
  const memory = new Map();
  storage = { getItem: key => memory.get(key) ?? null, setItem: (key, value) => memory.set(key, value) };
}
let data = loadData(storage);
let display = createDisplayState();
let editing = -1;
let frame = 0, lastTime = 0, offset = 0, remaining = 0, wakeLock = null, controlTimer = 0;
let wakeRequest = 0, orientationRequest = 0, orientationLocked = false;
let activeRegistration = null, updateCheckPending = false;
let quickNoticeTimer = 0;
let controlsVisible = true;
const sizeNames = { 4: '特大', 5: '大', 6: '中', 8: '小', 10: '特小' };
const DRAFT_KEY = 'ting-display-draft';
function readLocal(key, fallback) { try { return storage.getItem(key) ?? fallback; } catch { return fallback; } }
function writeLocal(key, value) { try { storage.setItem(key, String(value)); } catch {} }

function notice(message) {
  el('notice').textContent = message;
  if (el('settings').open) el('settings-notice').textContent = message;
}
function persist() {
  try { saveData(storage, data); return true; }
  catch { notice('無法儲存資料。請檢查瀏覽器儲存空間並先匯出備份。'); return false; }
}
function button(label, action, disabled = false) {
  const b = document.createElement('button');
  b.type = 'button'; b.textContent = label; b.disabled = disabled;
  b.addEventListener('click', action);
  return b;
}
function renderPhrases() {
  const area = el('phrases');
  area.replaceChildren();
  data.phrases.forEach((text, index) => {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = text; b.style.minHeight = '56px';
    let timer = 0, longPressed = false;
    const cancel = () => clearTimeout(timer);
    b.addEventListener('pointerdown', () => {
      longPressed = false;
      timer = setTimeout(() => {
        longPressed = true;
        openEditorFor(index);
      }, 500);
    });
    for (const evt of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(evt, cancel);
    b.addEventListener('contextmenu', e => e.preventDefault());
    b.addEventListener('click', () => {
      if (longPressed) { longPressed = false; return; }
      el('phrases-dialog').close();
      start(text, 'phrase');
    });
    area.append(b);
  });
  if (!data.phrases.length) area.textContent = '尚無常用句，請點右上「＋ 新增」。';
}
function resetEditor() {
  stopDictation();
  editing = -1; el('phrase-input').value = '';
  el('editor-title').textContent = '新增常用句';
  el('save-phrase').textContent = '儲存'; el('cancel-edit').hidden = true;
  el('phrase-edit-actions').hidden = true;
  el('dictate-notice').textContent = '';
}
function openEditorFor(index = -1) {
  resetEditor();
  if (index >= 0 && index < data.phrases.length) {
    editing = index;
    el('editor-title').textContent = '編輯常用句';
    el('phrase-input').value = data.phrases[index];
    el('phrase-edit-actions').hidden = false;
  }
  el('editor').showModal();
  el('phrase-input').focus();
}
function updatePhrases(action, index, value) {
  data.phrases = changePhrases(data.phrases, action, index, value);
  persist(); renderPhrases();
}
let dictateRec = null;
function stopDictation() {
  if (dictateRec) { try { dictateRec.abort(); } catch {} dictateRec = null; }
  if (el('dictate-phrase')) el('dictate-phrase').textContent = '🎤 用講的';
}
el('open-typing').onclick = () => el('typing-dialog').showModal();
el('close-typing').onclick = () => el('typing-dialog').close();
el('open-phrase-list').onclick = () => { renderPhrases(); el('phrases-dialog').showModal(); };
el('close-phrases-dialog').onclick = () => el('phrases-dialog').close();
el('add-phrase-btn').onclick = () => openEditorFor(-1);
el('close-editor').onclick = () => { stopDictation(); el('editor').close(); };
el('cancel-edit').onclick = resetEditor;
el('dictate-phrase').onclick = () => {
  if (dictateRec) { stopDictation(); return; }
  if (!Recognition) { el('dictate-notice').textContent = '此環境不支援語音辨識，請改用打字。'; return; }
  if (navigator.onLine === false) { el('dictate-notice').textContent = '目前離線，請改用打字。'; return; }
  const rec = new Recognition();
  rec.lang = 'zh-TW'; rec.interimResults = false; rec.continuous = false;
  dictateRec = rec;
  el('dictate-phrase').textContent = '■ 停止';
  el('dictate-notice').textContent = '聆聽中…';
  rec.onresult = event => {
    const text = event.results?.[0]?.[0]?.transcript || '';
    if (text) el('phrase-input').value = (el('phrase-input').value ? el('phrase-input').value + ' ' : '') + text;
    el('dictate-notice').textContent = text ? '已填入辨識文字。' : '';
  };
  rec.onerror = () => { el('dictate-notice').textContent = '語音辨識失敗，請改用打字。'; stopDictation(); };
  rec.onend = () => { stopDictation(); };
  try { rec.start(); } catch { el('dictate-notice').textContent = '無法啟動語音辨識。'; stopDictation(); }
};
el('save-phrase').onclick = () => {
  stopDictation();
  const text = el('phrase-input').value;
  if (!validPhrase(text)) { alert('請輸入非空白句子。'); return; }
  if (editing < 0 && data.phrases.length >= 200) { alert('常用句最多 200 筆。'); return; }
  updatePhrases(editing < 0 ? 'add' : 'edit', editing, text);
  resetEditor();
  el('editor').close();
};
el('delete-phrase').onclick = () => {
  if (editing < 0) return;
  if (confirm('確定刪除這句常用句？')) {
    updatePhrases('delete', editing);
    resetEditor();
    el('editor').close();
  }
};
function renderSettings() {
  for (const key of ['mode', 'theme', 'size']) el(key).value = data.settings[key];
  el('size-value').textContent = sizeNames[data.settings.size] + '（每行約 ' + data.settings.size + ' 字）';
  el('idle-minutes').value = data.settings.idleMinutes;
  el('vertical').checked = data.settings.vertical;
  el('settings-version').textContent = '版本 ' + globalThis.APP_VERSION;
}
el('open-settings').onclick = () => el('settings').showModal();
el('close-settings').onclick = () => el('settings').close();
el('idle-minutes').onchange = () => { data.settings.idleMinutes = Number(el('idle-minutes').value); persist(); };
el('vertical').onchange = () => { data.settings.vertical = el('vertical').checked; persist(); };
for (const key of ['mode', 'theme', 'size']) {
  el(key).addEventListener('input', () => {
    data.settings[key] = key === 'size' ? Number(el(key).value) : el(key).value;
    persist(); renderSettings();
  });
}
el('reset-hints').onclick = () => {
  writeLocal('ting-display-hints-seen', '');
  notice('已重置操作提示。');
};
el('clear-all-data').onclick = () => {
  if (!confirm('確定清除所有常用句、草稿與設定？此操作無法復原。')) return;
  try { storage.removeItem?.('ting-display-v1'); storage.removeItem?.(DRAFT_KEY); storage.removeItem?.('ting-display-hints-seen'); } catch {}
  data = loadData(storage);
  el('message').value = ''; updateInput();
  renderPhrases(); renderSettings(); notice('已清除全部資料。');
};
el('export').onclick = () => {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a'); link.href = url; link.download = 'ting-display-backup.json';
  link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
};
el('import').onclick = () => el('file').click();
el('file').onchange = async () => {
  const file = el('file').files[0]; el('file').value = '';
  if (!file) return;
  try {
    if (file.size > 12000000) throw new Error('備份檔案過大。');
    const incoming = validateData(JSON.parse(await file.text()));
    if (!confirm('匯入會取代目前的常用句與設定，確定繼續？')) return;
    // 儲存成功後才替換畫面資料，避免匯入失敗造成遺失。
    saveData(storage, incoming); data = incoming;
    renderPhrases(); renderSettings(); notice('備份已匯入。');
  } catch (error) { notice('匯入失敗。' + error.message); }
};
function updateInput() {
  const disabled = !createMessage(el('message').value);
  el('show').disabled = disabled; el('quick-add').disabled = disabled;
}
function quickNotice(message) {
  el('quick-notice').textContent = message;
  clearTimeout(quickNoticeTimer);
  quickNoticeTimer = setTimeout(() => { el('quick-notice').textContent = ''; }, 3000);
}
el('quick-add').onclick = () => {
  const result = addUniquePhrase(data.phrases, el('message').value);
  if (result.status === 'empty') return;
  if (result.status === 'duplicate') { quickNotice('已在常用句中。'); return; }
  if (result.status === 'full') { quickNotice('常用句已達 200 筆上限。'); return; }
  const updated = { ...data, phrases: result.phrases };
  try { saveData(storage, updated); }
  catch { quickNotice('無法儲存常用句，請檢查瀏覽器儲存空間。'); return; }
  data = updated; renderPhrases(); quickNotice('已新增至常用句。');
};
el('message').oninput = () => { updateInput(); writeLocal(DRAFT_KEY, el('message').value); };
el('show').onclick = () => { el('typing-dialog').close(); start(el('message').value, 'typed'); };
el('clear').onclick = () => {
  if (!el('message').value || confirm('確定清除目前輸入？')) {
    el('message').value = ''; updateInput(); writeLocal(DRAFT_KEY, '');
  }
};

async function acquireWakeLock() {
  const request = ++wakeRequest;
  if (!navigator.wakeLock) return;
  try {
    const lock = await navigator.wakeLock.request('screen');
    if (!display.message || request !== wakeRequest) { await lock.release(); return; }
    wakeLock = lock;
    lock.addEventListener('release', () => { if (wakeLock === lock) wakeLock = null; });
  } catch {}
}
async function releaseWakeLock() {
  ++wakeRequest;
  const lock = wakeLock; wakeLock = null;
  if (lock) { try { await lock.release(); } catch {} }
}
let idleTimer = 0, idleLevel = 'bright';
function resetIdle() {
  clearTimeout(idleTimer);
  const released = idleLevel === 'release';
  idleLevel = 'bright'; el('idle-shade').hidden = true;
  if (released && display.message) acquireWakeLock();
  if (!display.message || !data.settings.idleMinutes) return;
  idleTimer = setTimeout(() => {
    idleLevel = 'dim'; el('idle-shade').hidden = false;
    if (display.mode !== 'marquee') idleTimer = setTimeout(() => {
      idleLevel = 'release'; releaseWakeLock();
    }, 120000);
  }, data.settings.idleMinutes * 60000);
}
document.addEventListener('visibilitychange', () => {
  if (!display.message) return;
  if (document.visibilityState === 'visible') {
    resetIdle(); if (!wakeLock) acquireWakeLock();
  } else if (voiceListening) pauseVoice();
});
el('display').addEventListener('pointerdown', resetIdle, true);
function showControls() {
  controlsVisible = true;
  el('stage').classList.toggle('controls-hidden', false);
  clearTimeout(controlTimer); controlTimer = setTimeout(hideControls, 5000);
}
function hideControls() {
  controlsVisible = false;
  el('stage').classList.toggle('controls-hidden', true);
  clearTimeout(controlTimer);
}
function requestFullscreen() {
  const request = ++orientationRequest;
  (async () => {
    try {
      if (!document.fullscreenElement && el('display').requestFullscreen) await el('display').requestFullscreen();
      if (request !== orientationRequest || !display.message || !document.fullscreenElement) return;
      const orientation = globalThis.screen?.orientation;
      if (!orientation?.lock) return;
      await orientation.lock('landscape');
      if (request !== orientationRequest || !display.message) { orientation.unlock(); return; }
      orientationLocked = true;
    } catch {}
  })();
}
function releaseOrientation() {
  ++orientationRequest;
  if (orientationLocked) {
    try { globalThis.screen?.orientation?.unlock(); } catch {}
    orientationLocked = false;
  }
}
document.addEventListener('fullscreenchange', () => {
  if (!document.fullscreenElement) releaseOrientation();
});
let voiceMode = false, voiceListening = false;
const stream = new SpeechStream();
const Recognition = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;
let measureContext;
function speechMeasure(font) {
  if (measureContext === undefined) {
    try { measureContext = document.createElement('canvas').getContext('2d'); } catch { measureContext = null; }
  }
  const family = globalThis.getComputedStyle?.(el('speech-line')).fontFamily || 'system-ui, sans-serif';
  if (measureContext) {
    measureContext.font = '700 ' + font + 'px ' + family;
    measureContext.fontKerning = 'none';
  }
  return char => measureContext ? measureContext.measureText(char).width : font * (/^[\x00-\x7f]$/u.test(char) ? .58 : 1);
}
function renderSpeech() {
  const line = el('speech-line');
  line.replaceChildren();
  let start = 0;
  function append(end) {
    if (end <= start) return;
    const span = document.createElement('span');
    span.className = start < stream.finalCount ? 'confirmed' : 'interim';
    span.style.left = stream.widths[start] + 'px';
    span.textContent = stream.chars.slice(start, end).join('');
    line.append(span);
  }
  for (let i = 0; i < stream.chars.length; i++) {
    if (i === stream.finalCount || stream.gaps.has(i) || stream.spacers.has(i)) {
      append(i);
      start = stream.gaps.has(i) ? i + 1 : i;
    }
  }
  append(stream.chars.length);
  positionSpeech();
}
function positionSpeech() {
  el('speech-line').style.transform = 'translateX(' + stream.offset + 'px)';
  el('latest').hidden = voiceListening || stream.atLatest;
}
function updateVoiceControls() {
  el('listening-indicator').hidden = !voiceMode || !voiceListening;
  el('voice-controls').hidden = !voiceMode;
  el('voice-toggle').textContent = voiceListening ? '■ 停止' : '▶ 清除重講';
  el('review-hint').hidden = voiceListening;
  if (voiceListening) el('latest').hidden = true;
  else positionSpeech();
}
function pauseVoice() {
  if (!voiceMode || !voiceListening) return;
  voiceListening = false; speech.stop(); stream.pause();
  positionSpeech(); updateVoiceControls();
}
function beginVoice() {
  if (!Recognition || navigator.onLine === false) return;
  voiceListening = true;
  stream.reset(display.metrics.areaWidth, speechMeasure(display.metrics.font));
  el('speech-notice').hidden = true;
  lastTime = 0; renderSpeech(); updateVoiceControls(); speech.start();
}
const speech = createSpeechController({ Recognition,
  onResult(finals, interim) {
    if (!voiceListening || !voiceMode) return;
    stream.update(finals, interim); renderSpeech();
  },
  onStatus() {},
  onSessionEnd() {
    if (!voiceListening) return;
    stream.freezeInterim();
    renderSpeech();
  },
  onError(message) {
    pauseVoice();
    el('speech-notice').textContent = message; el('speech-notice').hidden = false;
  }
});
el('voice-toggle').onclick = () => { voiceListening ? pauseVoice() : beginVoice(); };
el('latest').onclick = () => { stream.goLatest(); positionSpeech(); };
window.addEventListener('offline', () => {
  if (voiceListening) {
    pauseVoice(); el('speech-notice').textContent = '語音辨識需要網路。'; el('speech-notice').hidden = false;
  }
});
function applyVertical() {
  if (!display.message || voiceMode || data.settings.mode !== 'large' || !data.settings.vertical) return;
  const m = display.metrics;
  const font = Math.max(1, Math.floor(m.contentHeight / data.settings.size));
  const columns = Math.max(1, Math.floor(m.contentWidth / (font * 1.3)));
  const capacity = data.settings.size * columns;
  const parts = globalThis.DisplayCore.splitText(display.message.text, capacity);
  display = { ...display, mode: parts.length > 1 ? 'segments' : 'static', parts,
    index: Math.min(display.index, Math.max(0, parts.length - 1)),
    metrics: { ...m, font, perLine: data.settings.size, capacity } };
}
function renderDisplay() {
  if (!display.message) return;
  const box = el('viewport'), speechBox = el('speech-view'), text = el('display-text');
  for (const item of [box, speechBox]) {
    item.style.width = display.metrics.areaWidth + 'px';
    item.style.height = display.metrics.areaHeight + 'px';
    item.style.transform = 'translate(-50%, -50%) rotate(' + display.rotation + 'deg)';
    item.style.fontSize = display.metrics.font + 'px';
  }
  text.style.fontSize = display.metrics.font + 'px';
  box.hidden = voiceMode; speechBox.hidden = !voiceMode;
  box.classList.toggle('marquee', display.mode === 'marquee');
  box.classList.toggle('vertical', display.mode !== 'marquee' && data.settings.vertical);
  el('marquee-controls').hidden = display.mode !== 'marquee';
  el('display-vertical').hidden = display.mode === 'marquee';
  el('display-vertical').textContent = data.settings.vertical ? '直排 ✓' : '直排';
  el('current-size').textContent = sizeNames[data.settings.size];
  el('current-speed').textContent = data.settings.speed + ' 檔';
  el('stage').className = data.settings.theme + (controlsVisible ? '' : ' controls-hidden');
  if (voiceMode) { renderSpeech(); updateVoiceControls(); return; }
  if (display.mode === 'marquee') {
    text.textContent = display.message.text.replace(/[\r\n]+/g, ' ');
    text.style.transform = 'translateX(' + offset + 'px)';
  } else {
    text.style.transform = '';
    text.textContent = data.settings.vertical ? display.parts[display.index] :
      balancedLines(display.parts[display.index] ?? '', display.metrics.perLine).join('\n');
  }
}
function animate(time) {
  if (!display.message || display.mode !== 'marquee') return;
  if (voiceMode) {
    if (voiceListening && lastTime) {
      stream.tick(Math.max(0, time - lastTime) / 1000, display.metrics.font, data.settings.speed);
      positionSpeech();
    }
  } else if (lastTime) {
    const text = el('display-text');
    const next = advanceMarquee({ offset, remaining }, Math.max(0, time - lastTime),
      display.metrics.areaWidth, text.scrollWidth, display.metrics.font, data.settings.speed);
    offset = next.offset; remaining = next.remaining;
    text.style.transform = 'translateX(' + offset + 'px)';
  }
  lastTime = time; frame = requestAnimationFrame(animate);
}
function start(text, source) {
  const message = source === 'voice' ? { text: '', source } : createMessage(text, source);
  const size = landscapeSize(innerWidth, innerHeight);
  const settings = source === 'voice' ? { ...data.settings, mode: 'marquee' } : data.settings;
  const next = openDisplay(display, message, settings, size.width, size.height);
  if (next === display) return;
  voiceMode = source === 'voice'; display = next; applyVertical();
  offset = display.metrics.areaWidth; lastTime = 0; remaining = 0;
  el('home').hidden = true; el('display').hidden = false;
  el('display').classList.toggle('landscape-fallback', size.rotated);
  if (globalThis.history && !history.state?.display) history.pushState({ display: true }, '');
  showControls(); renderDisplay(); acquireWakeLock(); resetIdle();
  if (voiceMode) beginVoice();
  if (display.mode === 'marquee') frame = requestAnimationFrame(animate);
  requestFullscreen();
}
function updateOnlineState() {
  const offline = navigator.onLine === false;
  el('start-voice').classList.toggle('is-offline', offline);
  el('secondary-actions').classList.toggle('is-offline', offline);
  el('start-voice-label').textContent = offline ? '目前離線，改用打字' : '開始講話';
}
window.addEventListener('online', updateOnlineState);
window.addEventListener('offline', updateOnlineState);
el('start-voice').onclick = () => {
  if (navigator.onLine === false) { el('typing-dialog').showModal(); return; }
  if (!Recognition) { notice('此環境不支援語音辨識，請使用打字展示。'); return; }
  start('', 'voice');
};
function step(delta) {
  display = goToSegment(display, delta); renderDisplay();
}
function reconfigure(rotation = display.rotation) {
  if (!display.message) return;
  const old = display.metrics;
  const travelled = (old.areaWidth - offset) / old.font;
  const size = landscapeSize(innerWidth, innerHeight);
  el('display').classList.toggle('landscape-fallback', size.rotated);
  const settings = voiceMode ? { ...data.settings, mode: 'marquee' } : data.settings;
  display = reflowDisplay(display, settings, size.width, size.height, rotation);
  applyVertical();
  offset = display.metrics.areaWidth - travelled * display.metrics.font;
  if (voiceMode) stream.resize(display.metrics.areaWidth, speechMeasure(display.metrics.font), display.metrics.font / old.font);
  lastTime = 0; renderDisplay();
}
el('rotate').onclick = () => reconfigure((display.rotation + 90) % 360);
el('display-vertical').onclick = () => {
  data.settings.vertical = !data.settings.vertical; persist(); renderSettings(); reconfigure(); showControls();
};
function closeAdjust() { el('adjust-panel').hidden = true; showControls(); }
function openAdjust(kind) {
  const panel = el('adjust-content'); panel.replaceChildren();
  el('adjust-title').textContent = kind === 'size' ? '字體大小' : kind === 'speed' ? '跑馬燈速度' : '配色';
  el('adjust-panel').hidden = false; clearTimeout(controlTimer);
  if (kind === 'theme') {
    for (const [value, label] of [['light', '暖白底深字'], ['dark', '炭灰底淺字'], ['yellow', '炭灰底黃字']]) {
      panel.append(button(label, () => { data.settings.theme = value; persist(); renderSettings(); renderDisplay(); }));
    }
    return;
  }
  const levels = kind === 'size' ? [...FONT_LEVELS].reverse() : SPEED_LEVELS;
  function refresh() {
    panel.replaceChildren();
    const index = levels.indexOf(data.settings[kind]);
    function change(i) {
      data.settings[kind] = levels[Math.max(0, Math.min(levels.length - 1, i))];
      persist(); renderSettings(); reconfigure(); refresh();
    }
    const row = document.createElement('div'); row.className = 'adjust-row';
    row.append(button('−', () => change(index - 1), index <= 0));
    const dots = document.createElement('span'); dots.textContent = levels.map((_, i) => i === index ? '●' : '○').join(' ');
    row.append(dots, button('＋', () => change(index + 1), index >= levels.length - 1)); panel.append(row);
  }
  refresh();
}
el('display-size').onclick = () => openAdjust('size');
el('display-speed').onclick = () => openAdjust('speed');
el('display-theme').onclick = () => openAdjust('theme');
el('close-adjust').onclick = closeAdjust;
function closePhrasePanel() { el('phrase-overlay').hidden = true; showControls(); }
function openPhrasePanel() {
  const list = el('display-phrases'); list.replaceChildren();
  data.phrases.forEach(text => list.append(button(text, () => { switchPhrase(text); closePhrasePanel(); })));
  if (!data.phrases.length) list.textContent = '尚無常用句。';
  el('phrase-overlay').hidden = false; clearTimeout(controlTimer);
}
el('open-phrases').onclick = openPhrasePanel;
el('close-phrases').onclick = closePhrasePanel;
function switchPhrase(text) {
  const message = createMessage(text, 'phrase');
  if (!message || !display.message) return;
  speech.stop(); voiceMode = false; voiceListening = false;
  el('voice-controls').hidden = true; el('listening-indicator').hidden = true;
  cancelAnimationFrame(frame);
  const size = landscapeSize(innerWidth, innerHeight), rotation = display.rotation;
  display = openDisplay(createDisplayState(), message, data.settings, size.width, size.height, rotation);
  applyVertical(); offset = display.metrics.areaWidth; remaining = 0; lastTime = 0;
  renderDisplay(); resetIdle();
  if (display.mode === 'marquee') frame = requestAnimationFrame(animate);
}
// 長按切換控制，暫停後才允許水平滑動回看。
let pressTimer = 0, press = null, suppressClick = false;
function cancelPress() { clearTimeout(pressTimer); press = null; }
function point(event) {
  return stagePoint(event, el('stage').getBoundingClientRect(), landscapeSize(innerWidth, innerHeight).rotated);
}
el('stage').addEventListener('pointerdown', event => {
  if (!display.message || (event.button !== undefined && event.button !== 0)) return;
  cancelPress(); suppressClick = false;
  press = { point: point(event), last: point(event), id: event.pointerId };
  pressTimer = setTimeout(() => {
    suppressClick = true; controlsVisible ? hideControls() : showControls();
  }, 500);
});
el('stage').addEventListener('pointermove', event => {
  if (!press || press.id !== event.pointerId) return;
  const p = point(event);
  if (isDrag(press.point, p)) {
    clearTimeout(pressTimer); suppressClick = true;
    if (voiceMode && !voiceListening) {
      stream.pan(p.x - press.last.x); positionSpeech();
      el('stage').setPointerCapture?.(event.pointerId);
    }
    press.last = p;
  }
});
for (const name of ['pointerup', 'pointercancel', 'pointerleave']) el('stage').addEventListener(name, cancelPress);
el('stage').addEventListener('contextmenu', event => event.preventDefault());
el('stage').addEventListener('click', event => {
  if (!display.message) return;
  if (suppressClick) { suppressClick = false; return; }
  if (display.mode === 'marquee') return;
  const action = screenTapAction(display.mode, point(event).x, display.metrics.areaWidth);
  if (display.mode === 'segments') step(action === 'previous' ? -1 : 1);
});
for (const id of ['controls', 'voice-controls', 'phrase-overlay', 'adjust-panel']) {
  el(id).addEventListener('pointerdown', event => event.stopPropagation());
  el(id).addEventListener('click', event => { event.stopPropagation(); if (id === 'controls') showControls(); });
}
function exitDisplay(fromHistory = false) {
  if (!display.message) return;
  speech.stop(); voiceMode = false; voiceListening = false;
  display = createDisplayState(); cancelAnimationFrame(frame); clearTimeout(controlTimer); cancelPress();
  clearTimeout(idleTimer); idleLevel = 'bright'; el('idle-shade').hidden = true;
  el('speech-notice').hidden = true; el('listening-indicator').hidden = true;
  el('voice-controls').hidden = true; el('phrase-overlay').hidden = true; el('adjust-panel').hidden = true;
  releaseOrientation(); el('display').hidden = true; el('home').hidden = false; releaseWakeLock();
  if (!fromHistory && globalThis.history?.state?.display) history.back();
  if (document.fullscreenElement && document.exitFullscreen) {
    try { Promise.resolve(document.exitFullscreen()).catch(() => {}); } catch {}
  }
}
el('exit').onclick = () => exitDisplay();
window.addEventListener('popstate', () => {
  if (!display.message) return;
  if (!el('adjust-panel').hidden || !el('phrase-overlay').hidden) {
    el('adjust-panel').hidden = true; el('phrase-overlay').hidden = true;
    history.pushState({ display: true }, ''); showControls(); return;
  }
  exitDisplay(true);
});
document.addEventListener('keydown', event => {
  if (!display.message) return;
  resetIdle();
  if (event.key === 'Escape') {
    if (!el('adjust-panel').hidden) closeAdjust();
    else if (!el('phrase-overlay').hidden) closePhrasePanel();
    else exitDisplay();
  }
  if (display.mode === 'segments' && event.key === 'ArrowLeft') step(-1);
  if (display.mode === 'segments' && event.key === 'ArrowRight') step(1);
});
window.addEventListener('resize', () => reconfigure());
el('app-version').textContent = '版本 ' + globalThis.APP_VERSION;
el('message').value = readLocal(DRAFT_KEY, '');
renderPhrases(); renderSettings(); updateInput(); updateOnlineState();
el('check-update').onclick = async () => {
  if (!activeRegistration) {
    notice('離線更新目前無法使用，請以 HTTPS 或 localhost 開啟。');
    return;
  }
  if (updateCheckPending) return;
  updateCheckPending = true;
  el('check-update').disabled = true;
  notice('正在檢查更新…');
  try {
    await activeRegistration.update();
    notice(activeRegistration.waiting || activeRegistration.installing
      ? '已找到新版，下載完成後可從首頁更新。'
      : '檢查完成，目前已是最新版本。');
  } catch {
    notice('檢查更新失敗，請確認網路連線後重試。');
  } finally {
    updateCheckPending = false;
    el('check-update').disabled = false;
  }
};

// 更新模塊。新版完成安裝後由使用者確認啟用，展示期間保留目前畫面。
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
  const worker = navigator.serviceWorker;
  let waiting = null, requested = false, activatedElsewhere = false;
  const offer = (registration, candidate = null) => {
    const available = registration.waiting || candidate;
    if (!available) return;
    waiting = available; el('update-app').hidden = false;
  };
  el('update-app').onclick = () => {
    if (display.message || !confirm('確定更新並重新載入頁面？')) return;
    if (activatedElsewhere) { location.reload(); return; }
    if (waiting) { requested = true; waiting.postMessage({ type: 'ACTIVATE_UPDATE' }); }
  };
  const wasControlled = !!worker.controller;
  worker.addEventListener?.('controllerchange', () => {
    if (requested) {
      requested = false;
      if (!display.message) { location.reload(); return; }
      activatedElsewhere = true; el('update-app').hidden = false; return;
    }
    if (wasControlled) { activatedElsewhere = true; el('update-app').hidden = false; }
  });
  worker.register('./sw.js').then(registration => {
    activeRegistration = registration;
    offer(registration);
    const checkUpdate = () => {
      try { Promise.resolve(registration.update?.()).catch(() => {}); } catch {}
    };
    checkUpdate();
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') checkUpdate();
    });
    const watched = new Set();
    const watch = () => {
      const installing = registration.installing;
      if (!installing || watched.has(installing)) return;
      watched.add(installing);
      const ready = () => {
        if (installing.state === 'installed' && (worker.controller || registration.active)) offer(registration, installing);
      };
      installing.addEventListener('statechange', ready); ready();
    };
    registration.addEventListener('updatefound', watch); watch();
  }).catch(() => {});
}
})();
