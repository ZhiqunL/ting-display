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
  advanceMarquee, screenTapAction, landscapeSize
} = globalThis.DisplayCore;
const { DIM_MS, RELEASE_MS, bubblePosition, stagePoint, isDrag } = globalThis.DisplayTools;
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
let quickNoticeTimer = 0;
let controlsVisible = true;
const sizeNames = { 4: '特大', 5: '大', 6: '中', 8: '小', 10: '特小' };
const DRAFT_KEY = 'ting-display-draft', HINT_KEY = 'ting-display-hint-seen', BUBBLE_KEY = 'ting-display-bubble';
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
  data.phrases.forEach(text => area.append(button(text, () => start(text, 'phrase'))));
  if (!data.phrases.length) area.textContent = '尚無常用句，請點管理新增。';
}
function resetEditor() {
  editing = -1; el('phrase-input').value = '';
  el('save-phrase').textContent = '新增句子'; el('cancel-edit').hidden = true;
}
function updatePhrases(action, index, value) {
  data.phrases = changePhrases(data.phrases, action, index, value);
  persist(); renderPhrases(); renderEditor();
}
function renderEditor() {
  const list = el('edit-list');
  list.replaceChildren();
  data.phrases.forEach((text, index) => {
    const item = document.createElement('div'); item.className = 'edit-item';
    const p = document.createElement('p'); p.textContent = text;
    const row = document.createElement('div'); row.className = 'row';
    row.append(
      button('編輯', () => {
        editing = index; el('phrase-input').value = text;
        el('save-phrase').textContent = '儲存修改'; el('cancel-edit').hidden = false;
        el('phrase-input').focus();
      }),
      button('上移', () => { resetEditor(); updatePhrases('move', index, index - 1); }, index === 0),
      button('下移', () => { resetEditor(); updatePhrases('move', index, index + 1); }, index === data.phrases.length - 1),
      button('刪除', () => {
        if (confirm('確定刪除這句常用句？')) { resetEditor(); updatePhrases('delete', index); }
      })
    );
    item.append(p, row); list.append(item);
  });
}
el('manage').onclick = () => { resetEditor(); renderEditor(); el('editor').showModal(); };
el('close-editor').onclick = () => el('editor').close();
el('cancel-edit').onclick = resetEditor;
el('save-phrase').onclick = () => {
  const text = el('phrase-input').value;
  if (!validPhrase(text)) { alert('請輸入非空白句子。'); return; }
  if (editing < 0 && data.phrases.length >= 200) { alert('常用句最多 200 筆。'); return; }
  updatePhrases(editing < 0 ? 'add' : 'edit', editing, text); resetEditor();
};
el('delete-all').onclick = () => {
  if (confirm('確定清除全部常用句？此操作無法復原。')) {
    data.phrases = []; persist(); resetEditor(); renderEditor(); renderPhrases();
  }
};
function renderSettings() {
  for (const key of ['mode', 'theme', 'size', 'speed']) el(key).value = data.settings[key];
  el('size-value').textContent = sizeNames[data.settings.size] + '（每行約 ' + data.settings.size + ' 字）';
  el('speed-value').textContent = data.settings.speed.toFixed(1) + ' 字／秒';
  el('idle-dim').checked = data.settings.idleDim;
  el('speech-min').value = data.settings.speechMin;
  el('speech-max').value = data.settings.speechMax;
}
el('open-settings').onclick = () => el('settings').showModal();
el('close-settings').onclick = () => el('settings').close();
el('idle-dim').addEventListener('input', () => { data.settings.idleDim = el('idle-dim').checked; persist(); });
for (const [id, key] of [['speech-min', 'speechMin'], ['speech-max', 'speechMax']]) {
  el(id).addEventListener('change', () => {
    const value = Number(el(id).value);
    if (Number.isFinite(value) && value >= .5 && value <= 10 && Number.isInteger(value * 2)) {
      data.settings[key] = value;
      if (data.settings.speechMin > data.settings.speechMax) {
        if (key === 'speechMin') data.settings.speechMax = value;
        else data.settings.speechMin = value;
      }
      persist();
    }
    renderSettings();
  });
}
for (const key of ['mode', 'theme', 'size', 'speed']) {
  el(key).addEventListener('input', () => {
    data.settings[key] = ['size', 'speed'].includes(key) ? Number(el(key).value) : el(key).value;
    persist(); renderSettings();
  });
}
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
el('show').onclick = () => start(el('message').value, 'typed');
el('clear').onclick = () => {
  if (!el('message').value || confirm('確定清除目前輸入？')) {
    el('message').value = ''; updateInput(); writeLocal(DRAFT_KEY, '');
  }
};

async function acquireWakeLock() {
  const request = ++wakeRequest;
  if (!('wakeLock' in navigator)) { notice('此瀏覽器不支援展示時保持亮屏。'); return; }
  try {
    const lock = await navigator.wakeLock.request('screen');
    if (!display.message || request !== wakeRequest) { await lock.release(); return; }
    wakeLock = lock;
    lock.addEventListener('release', () => { if (wakeLock === lock) wakeLock = null; });
  } catch { if (display.message && request === wakeRequest) notice('瀏覽器未允許保持亮屏。'); }
}
async function releaseWakeLock() {
  ++wakeRequest;
  const lock = wakeLock; wakeLock = null;
  if (lock) { try { await lock.release(); } catch {} }
}
document.addEventListener('visibilitychange', () => {
  if (!display.message) return;
  if (document.visibilityState === 'visible') {
    resetIdle(); if (!wakeLock) acquireWakeLock();
  } else if (speechActive) stopSpeech();
});
// 閒置計時只由操作重設，跑馬燈動畫不算操作。
let idleTimer = 0, idleLevel = 'bright';
function resetIdle() {
  clearTimeout(idleTimer);
  const wasReleased = idleLevel === 'release';
  idleLevel = 'bright'; el('idle-shade').hidden = true;
  if (wasReleased && display.message) acquireWakeLock();
  if (!display.message || !data.settings.idleDim) return;
  idleTimer = setTimeout(() => {
    idleLevel = 'dim'; el('idle-shade').hidden = false;
    if (display.mode !== 'marquee') idleTimer = setTimeout(() => {
      idleLevel = 'release'; releaseWakeLock();
    }, RELEASE_MS - DIM_MS);
  }, DIM_MS);
}
el('display').addEventListener('pointerdown', () => {
  if (display.message) resetIdle();
}, true);
el('display').addEventListener('click', () => { el('display-hint').hidden = true; }, true);
function showDisplayHint() {
  let seen;
  try { seen = JSON.parse(readLocal(HINT_KEY, '{}')) || {}; } catch { seen = {}; }
  const mode = display.mode === 'marquee' ? 'marquee' : 'large';
  if (seen[mode]) return;
  seen[mode] = true; writeLocal(HINT_KEY, JSON.stringify(seen));
  const hint = el('display-hint');
  hint.replaceChildren();
  if (mode === 'marquee') {
    hint.className = ''; hint.textContent = '點一下暫停／繼續 · 長按顯示控制';
  } else {
    hint.className = 'hint-three';
    for (const label of ['點左邊上一段', '長按顯示控制', '點右邊下一段']) {
      const part = document.createElement('span'); part.textContent = label; hint.append(part);
    }
  }
  hint.hidden = false;
}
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
function start(text, source) {
  const message = createMessage(text, source);
  const size = landscapeSize(innerWidth, innerHeight);
  const next = openDisplay(display, message, data.settings, size.width, size.height);
  if (next === display) return;
  display = next; offset = 0; lastTime = 0; remaining = 0;
  el('home').hidden = true; el('display').hidden = false;
  el('display').classList.toggle('landscape-fallback', size.rotated);
  el('stage').className = data.settings.theme;
  offset = display.metrics.areaWidth;
  renderDisplay(); showControls(); acquireWakeLock(); resetIdle(); showDisplayHint(); placeBubble();
  updateSpeechButton();
  if (display.mode === 'marquee') frame = requestAnimationFrame(animate);
  // 必須在點擊事件中要求全螢幕；拒絕時仍可使用展示。
  requestFullscreen();
}
function requestFullscreen() {
  const request = ++orientationRequest;
  const enter = async () => {
    try {
      if (!document.fullscreenElement && el('display').requestFullscreen) await el('display').requestFullscreen();
      if (request !== orientationRequest || !display.message || !document.fullscreenElement) return;
      const orientation = globalThis.screen?.orientation;
      if (!orientation?.lock) return;
      await orientation.lock('landscape');
      if (request !== orientationRequest || !display.message) { orientation.unlock(); return; }
      orientationLocked = true;
    } catch {} // 不支援或拒絕鎖定時維持裝置目前方向。
  };
  enter();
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
function renderDisplay() {
  if (!display.message) return;
  const text = el('display-text');
  text.textContent = display.parts[display.index] ?? '';
  el('page-count').textContent = (display.index + 1) + ' / ' + display.parts.length;
  el('prev').disabled = display.index === 0;
  el('next').disabled = display.index >= display.parts.length - 1;
  const box = el('viewport');
  box.style.width = display.metrics.areaWidth + 'px';
  box.style.height = display.metrics.areaHeight + 'px';
  box.style.transform = 'translate(-50%, -50%) rotate(' + display.rotation + 'deg)';
  const speechBox = el('speech-view');
  speechBox.style.width = box.style.width; speechBox.style.height = box.style.height;
  speechBox.style.transform = box.style.transform;
  speechBox.style.fontSize = display.metrics.font + 'px';
  text.style.fontSize = display.metrics.font + 'px';
  el('segment-controls').hidden = display.mode !== 'segments';
  el('marquee-controls').hidden = display.mode !== 'marquee';
  box.classList.toggle('marquee', display.mode === 'marquee');
  el('current-size').textContent = sizeNames[data.settings.size];
  el('current-speed').textContent = data.settings.speed.toFixed(1) + ' 字／秒';
  if (display.mode === 'marquee') {
    text.textContent = display.message.text.replace(/[\r\n]+/g, ' ');
    text.style.transform = 'translateX(' + offset + 'px)';
    return;
  }
  text.style.transform = '';
  text.textContent = balancedLines(display.parts[display.index] ?? '', display.metrics.perLine).join('\n');
}
function animate(time) {
  if (!display.message || display.mode !== 'marquee') return;
  if (!display.paused) {
    const text = el('display-text');
    if (speechActive) {
      if (lastTime) {
        const font = display.metrics.font;
        stream.tick(Math.max(0, time - lastTime) / 1000, font, data.settings.speechMin, data.settings.speechMax);
      }
      el('speech-line').style.transform = 'translateX(' + stream.offset + 'px)';
    } else if (lastTime) {
      const next = advanceMarquee({ offset, remaining }, Math.max(0, time - lastTime),
        display.metrics.areaWidth, text.scrollWidth, display.metrics.font, data.settings.speed);
      offset = next.offset; remaining = next.remaining;
    }
    if (!speechActive) text.style.transform = 'translateX(' + offset + 'px)';
  }
  lastTime = time; frame = requestAnimationFrame(animate);
}
function togglePlayback() {
  display.paused = !display.paused; lastTime = 0;
}
function adjustSpeed(delta) {
  data.settings.speed = Math.max(1, Math.min(5, data.settings.speed + delta));
  persist(); renderSettings();
  el('current-speed').textContent = data.settings.speed.toFixed(1) + ' 字／秒';
}
el('slower').onclick = () => adjustSpeed(-.5);
el('faster').onclick = () => adjustSpeed(.5);
function step(delta) {
  display = goToSegment(display, delta); renderDisplay();
}
el('prev').onclick = () => step(-1);
el('next').onclick = () => step(1);
function reconfigure(rotation = display.rotation) {
  if (!display.message) return;
  const old = display.metrics;
  const travelled = display.mode === 'marquee' ? (old.areaWidth - offset) / old.font : 0;
  const size = landscapeSize(innerWidth, innerHeight);
  el('display').classList.toggle('landscape-fallback', size.rotated);
  display = reflowDisplay(display, data.settings, size.width, size.height, rotation);
  if (display.mode === 'marquee') offset = display.metrics.areaWidth - travelled * display.metrics.font;
  if (speechActive) {
    stream.resize(display.metrics.areaWidth, speechMeasure(display.metrics.font), display.metrics.font / old.font);
    el('speech-line').style.transform = 'translateX(' + stream.offset + 'px)';
  }
  lastTime = 0;
  renderDisplay(); placeBubble();
}
el('rotate').onclick = () => reconfigure((display.rotation + 90) % 360);
function adjustSize(delta) {
  const index = FONT_LEVELS.indexOf(data.settings.size);
  data.settings.size = FONT_LEVELS[Math.max(0, Math.min(FONT_LEVELS.length - 1, index + delta))];
  persist(); renderSettings(); reconfigure();
}
el('size-minus').onclick = () => adjustSize(1);
el('size-plus').onclick = () => adjustSize(-1);
// 觸控模塊。長按切換控制列，短按依展示模式執行，避免長按後再觸發點擊。
let pressTimer = 0, press = null, suppressClick = false;
function toggleControls() { controlsVisible ? hideControls() : showControls(); }
function cancelPress() { clearTimeout(pressTimer); press = null; }
el('stage').addEventListener('pointerdown', event => {
  if (!display.message || (event.button !== undefined && event.button !== 0)) return;
  cancelPress(); suppressClick = false;
  press = { x: event.clientX, y: event.clientY, id: event.pointerId };
  pressTimer = setTimeout(() => { suppressClick = true; toggleControls(); }, 500);
});
el('stage').addEventListener('pointermove', event => {
  if (press && press.id === event.pointerId && Math.hypot(event.clientX - press.x, event.clientY - press.y) > 12) cancelPress();
});
for (const name of ['pointerup', 'pointercancel', 'pointerleave']) el('stage').addEventListener(name, cancelPress);
el('stage').addEventListener('contextmenu', event => event.preventDefault());
el('stage').addEventListener('click', event => {
  if (!display.message) return;
  if (suppressClick) { suppressClick = false; return; }
  const rect = el('stage').getBoundingClientRect();
  const rotated = landscapeSize(innerWidth, innerHeight).rotated;
  const x = rotated ? event.clientY - rect.top : event.clientX - rect.left;
  const action = screenTapAction(display.mode, x, display.metrics.areaWidth);
  if (action === 'pause') togglePlayback();
  else step(action === 'previous' ? -1 : 1);
});
for (const id of ['controls', 'segment-controls']) {
  el(id).addEventListener('pointerdown', event => event.stopPropagation());
  el(id).addEventListener('click', event => { event.stopPropagation(); if (display.message) showControls(); });
}
// 常用句氣泡以邊緣與高度比例儲存位置，旋轉後重新吸附。
let bubbleSaved;
try { bubbleSaved = JSON.parse(readLocal(BUBBLE_KEY, '{}')); } catch { bubbleSaved = {}; }
let bubbleSide = bubbleSaved?.side === 'left' ? 'left' : 'right';
let bubbleFraction = Number.isFinite(bubbleSaved?.fraction) ? bubbleSaved.fraction : .65;
let drag = null, dragged = false;
function bubbleSize() { return landscapeSize(innerWidth, innerHeight); }
function placeBubble() {
  if (!display.message) return;
  const size = bubbleSize();
  const pos = bubblePosition(size.width, size.height, bubbleSide, bubbleFraction,
    display.mode === 'segments' ? size.height - 96 : null);
  el('phrase-bubble').style.left = (pos.x - 28) + 'px';
  el('phrase-bubble').style.top = (pos.y - 28) + 'px';
}
function bubblePoint(event) {
  return stagePoint(event, el('stage').getBoundingClientRect(), bubbleSize().rotated);
}
const bubble = el('phrase-bubble');
bubble.addEventListener('pointerdown', event => {
  event.stopPropagation();
  if (event.button !== undefined && event.button !== 0) return;
  dragged = false; drag = { point: bubblePoint(event), id: event.pointerId };
  bubble.setPointerCapture?.(event.pointerId);
});
bubble.addEventListener('pointermove', event => {
  if (!drag || drag.id !== event.pointerId) return;
  const point = bubblePoint(event), size = bubbleSize();
  if (!dragged && !isDrag(drag.point, point)) return;
  dragged = true;
  bubble.style.left = Math.max(0, Math.min(size.width - 56, point.x - 28)) + 'px';
  bubble.style.top = Math.max(0, Math.min(size.height - 56, point.y - 28)) + 'px';
});
function finishDrag(event) {
  if (!drag || drag.id !== event.pointerId) return;
  if (dragged) {
    const point = bubblePoint(event), size = bubbleSize();
    bubbleSide = point.x < size.width / 2 ? 'left' : 'right';
    bubbleFraction = point.y / size.height;
    placeBubble();
    const pos = bubblePosition(size.width, size.height, bubbleSide, bubbleFraction,
      display.mode === 'segments' ? size.height - 96 : null);
    bubbleFraction = pos.fraction;
    writeLocal(BUBBLE_KEY, JSON.stringify({ side: bubbleSide, fraction: bubbleFraction }));
  }
  drag = null;
}
for (const name of ['pointerup', 'pointercancel']) bubble.addEventListener(name, finishDrag);
function closePhrasePanel() { el('phrase-overlay').hidden = true; }
function openPhrasePanel() {
  const list = el('display-phrases'); list.replaceChildren();
  data.phrases.forEach(text => list.append(button(text, () => { switchPhrase(text); closePhrasePanel(); })));
  if (!data.phrases.length) list.textContent = '尚無常用句。';
  el('phrase-overlay').hidden = false;
}
bubble.addEventListener('click', event => {
  event.stopPropagation();
  if (dragged) { dragged = false; return; }
  openPhrasePanel();
});
el('phrase-overlay').addEventListener('pointerdown', event => event.stopPropagation());
el('phrase-overlay').addEventListener('click', event => {
  event.stopPropagation(); if (event.target === el('phrase-overlay')) closePhrasePanel();
});
function switchPhrase(text) {
  const message = createMessage(text, 'phrase');
  if (!message || !display.message) return;
  if (speechActive) stopSpeech();
  cancelAnimationFrame(frame);
  const size = bubbleSize(), rotation = display.rotation;
  display = openDisplay(createDisplayState(), message, data.settings, size.width, size.height, rotation);
  offset = display.metrics.areaWidth; remaining = 0; lastTime = 0;
  renderDisplay(); placeBubble(); updateSpeechButton(); resetIdle(); showControls();
  if (display.mode === 'marquee') frame = requestAnimationFrame(animate);
}

// 語音僅在跑馬燈中啟用，確認後交由瀏覽器的雲端辨識服務處理。
const stream = new SpeechStream();
let speechActive = false, speechNoticeTimer = 0;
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
function speechNotice(text, persistent = false) {
  const notice = el('speech-notice'); notice.textContent = text; notice.hidden = false;
  clearTimeout(speechNoticeTimer);
  if (!persistent) speechNoticeTimer = setTimeout(() => { notice.hidden = true; }, 4000);
}
// 僅修改有變動的文字尾端，保留文字流與捲動位置。
function speechText(element, value) {
  const node = element.firstChild;
  if (node?.nodeType === 3) {
    const old = node.data;
    let common = 0;
    while (common < old.length && common < value.length && old[common] === value[common]) common++;
    if (common !== old.length || common !== value.length) node.replaceData(common, old.length - common, value.slice(common));
  } else if (element.textContent !== value) element.textContent = value;
}
function renderSpeech() {
  speechText(el('speech-final'), stream.confirmed);
  speechText(el('speech-interim'), stream.interimText);
}
function updateSpeechButton() {
  const button = el('microphone');
  button.disabled = !Recognition;
  button.textContent = speechActive ? '停止語音' : '🎙';
  button.setAttribute?.('aria-label', speechActive ? '停止語音輸入' : '開啟語音輸入');
  if (display.mode === 'marquee' && !Recognition) speechNotice('此環境不支援語音辨識，請使用打字展示。', true);
}
const speech = createSpeechController({ Recognition,
  onResult(finals, interim) {
    stream.update(finals, interim); renderSpeech();
  },
  onStatus(listening) { el('listening-indicator').hidden = !listening; },
  onError(message) { stopSpeech(); speechNotice(message); }
});
function stopSpeech() {
  speechActive = false; speech.stop(); stream.reset();
  el('speech-view').hidden = true; el('viewport').hidden = false;
  if (display.message) {
    offset = display.metrics.areaWidth; remaining = 0; lastTime = 0;
    renderDisplay(); updateSpeechButton();
  }
}
el('microphone').onclick = () => {
  if (speechActive) { stopSpeech(); return; }
  if (!Recognition || display.mode !== 'marquee') return;
  if (navigator.onLine === false) { speechNotice('語音辨識需要網路，請改用打字展示。'); return; }
  if (!confirm('語音辨識需要網路，聲音會傳送至 Google 進行辨識。確定開啟？')) return;
  speechActive = true; stream.reset(display.metrics.areaWidth, speechMeasure(display.metrics.font));
  el('speech-line').style.transform = 'translateX(' + stream.offset + 'px)';
  renderSpeech(); lastTime = 0; display.paused = false;
  el('speech-view').hidden = false; el('viewport').hidden = true;
  updateSpeechButton(); speech.start();
};
window.addEventListener('offline', () => {
  if (speechActive) { stopSpeech(); speechNotice('語音辨識需要網路，請改用打字展示。'); }
});
function exitDisplay() {
  if (!display.message) return;
  if (speechActive) stopSpeech();
  display = createDisplayState(); cancelAnimationFrame(frame); clearTimeout(controlTimer); cancelPress();
  clearTimeout(idleTimer); idleLevel = 'bright'; el('idle-shade').hidden = true;
  el('display-hint').hidden = true; el('speech-notice').hidden = true; clearTimeout(speechNoticeTimer); closePhrasePanel();
  releaseOrientation();
  el('display').hidden = true; el('home').hidden = false;
  releaseWakeLock();
  if (document.fullscreenElement && document.exitFullscreen) {
    try { Promise.resolve(document.exitFullscreen()).catch(() => {}); } catch {}
  }
}
el('exit').onclick = exitDisplay;
document.addEventListener('keydown', event => {
  if (!display.message) return;
  resetIdle();
  if (event.key === 'Escape') exitDisplay();
  if (event.key === 'ArrowLeft') step(-1);
  if (event.key === 'ArrowRight') step(1);
});
window.addEventListener('resize', () => reconfigure());
el('app-version').textContent = '版本 ' + globalThis.APP_VERSION;
el('message').value = readLocal(DRAFT_KEY, '');
renderPhrases(); renderSettings(); updateInput();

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
