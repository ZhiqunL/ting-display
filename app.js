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

function notice(message) { el('notice').textContent = message; }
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
el('message').oninput = updateInput;
el('show').onclick = () => start(el('message').value, 'typed');
el('clear').onclick = () => {
  if (!el('message').value || confirm('確定清除目前輸入？')) {
    el('message').value = ''; updateInput();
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
  if (document.visibilityState === 'visible' && display.message && !wakeLock) acquireWakeLock();
});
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
  el('pause').textContent = '暫停';
  offset = display.metrics.areaWidth;
  renderDisplay(); showControls(); acquireWakeLock();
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
    if (lastTime) {
      const next = advanceMarquee({ offset, remaining }, Math.max(0, time - lastTime),
        display.metrics.areaWidth, text.scrollWidth, display.metrics.font, data.settings.speed);
      offset = next.offset; remaining = next.remaining;
    }
    text.style.transform = 'translateX(' + offset + 'px)';
  }
  lastTime = time; frame = requestAnimationFrame(animate);
}
el('pause').onclick = () => {
  display.paused = !display.paused; lastTime = 0;
  el('pause').textContent = display.paused ? '繼續' : '暫停';
};
el('replay').onclick = () => {
  offset = display.metrics.areaWidth; remaining = 0; lastTime = 0; display.paused = false; el('pause').textContent = '暫停';
};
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
  lastTime = 0;
  renderDisplay();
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
  if (action === 'pause') el('pause').onclick();
  else step(action === 'previous' ? -1 : 1);
});
for (const id of ['controls', 'segment-controls']) {
  el(id).addEventListener('pointerdown', event => event.stopPropagation());
  el(id).addEventListener('click', event => { event.stopPropagation(); if (display.message) showControls(); });
}
function exitDisplay() {
  if (!display.message) return;
  display = createDisplayState(); cancelAnimationFrame(frame); clearTimeout(controlTimer); cancelPress();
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
  if (event.key === 'Escape') exitDisplay();
  if (event.key === 'ArrowLeft') step(-1);
  if (event.key === 'ArrowRight') step(1);
});
window.addEventListener('resize', () => reconfigure());
el('app-version').textContent = '版本 ' + globalThis.APP_VERSION;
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
    if (requested) { location.reload(); return; }
    if (wasControlled) { activatedElsewhere = true; el('update-app').hidden = false; }
  });
  worker.register('./sw.js').then(registration => {
    offer(registration);
    registration.addEventListener('updatefound', () => {
      const installing = registration.installing;
      installing?.addEventListener('statechange', () => {
        if (installing.state === 'installed' && (worker.controller || registration.active)) offer(registration, installing);
      });
    });
  }).catch(() => {});
}
})();
