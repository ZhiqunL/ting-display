/*
 * 畫面呈現模塊
 * 職責：將狀態呈現在畫面，收集按鈕與觸控操作。
 * 輸入：本機資料與展示狀態。輸出：畫面更新與使用者事件。
 * 注意：文字一律以 textContent 呈現；展示結束時釋放亮屏鎖。
 */
import {
  createMessage, changePhrases, validPhrase, validateData, loadData, saveData,
  createDisplayState, openDisplay, stepIndex, fitFont, DEFAULT_SETTINGS
} from './core.js';

const el = id => document.getElementById(id);
let data = loadData(localStorage);
let display = createDisplayState();
let editing = -1;
let frame = 0, lastTime = 0, offset = 0, wakeLock = null, controlTimer = 0;
let wakeRequest = 0;

function notice(message) { el('notice').textContent = message; }
function persist() {
  try { saveData(localStorage, data); return true; }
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
  el('size-value').textContent = data.settings.size + '%';
  el('speed-value').textContent = data.settings.speed + ' 像素／秒';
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
    saveData(localStorage, incoming); data = incoming;
    renderPhrases(); renderSettings(); notice('備份已匯入。');
  } catch (error) { notice('匯入失敗。' + error.message); }
};
function updateInput() { el('show').disabled = !createMessage(el('message').value); }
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
  el('controls').hidden = false; el('show-controls').hidden = true;
  clearTimeout(controlTimer); controlTimer = setTimeout(hideControls, 5000);
}
function hideControls() {
  el('controls').hidden = true; el('show-controls').hidden = false;
}
function start(text, source) {
  const message = createMessage(text, source);
  const next = openDisplay(display, message, data.settings, innerWidth, innerHeight);
  if (next === display) return;
  display = next; offset = 0; lastTime = 0;
  el('home').hidden = true; el('display').hidden = false;
  el('stage').className = data.settings.theme;
  el('segment-controls').hidden = display.mode !== 'segments';
  el('marquee-controls').hidden = display.mode !== 'marquee';
  el('viewport').classList.toggle('marquee', display.mode === 'marquee');
  el('pause').textContent = '暫停';
  renderDisplay(); showControls(); acquireWakeLock();
  // 必須在點擊事件中要求全螢幕；拒絕時仍可使用展示。
  requestFullscreen();
}
function requestFullscreen() {
  if (!document.fullscreenElement && el('display').requestFullscreen) {
    try { Promise.resolve(el('display').requestFullscreen()).catch(() => {}); } catch {}
  }
}
function renderDisplay() {
  if (!display.message) return;
  const text = el('display-text');
  text.textContent = display.parts[display.index] ?? '';
  el('page-count').textContent = (display.index + 1) + ' / ' + display.parts.length;
  el('prev').disabled = display.index === 0;
  el('next').disabled = display.index >= display.parts.length - 1;
  const box = el('viewport');
  text.style.transform = '';
  if (display.mode === 'marquee') {
    text.textContent = display.message.text.replace(/[\r\n]+/g, ' ');
    text.style.fontSize = Math.max(12, Math.floor(box.clientHeight * .66 * data.settings.size / 100)) + 'px';
    offset = box.clientWidth; lastTime = 0;
    cancelAnimationFrame(frame); frame = requestAnimationFrame(animate);
    return;
  }
  const width = box.clientWidth, height = box.clientHeight;
  if (!width || !height) return;
  const size = fitFont(n => {
    text.style.fontSize = n + 'px';
    return { width: text.scrollWidth, height: text.scrollHeight };
  }, width, height, data.settings.size);
  text.style.fontSize = size + 'px';
  // 明確選擇靜態且文字過長時仍提供完整的分段閱讀。
  if (text.scrollHeight > height || text.scrollWidth > width) {
    if (display.mode === 'static') {
      display = createDisplayState();
      const previous = createMessage(text.textContent, 'typed');
      display = openDisplay(display, previous, { ...data.settings, mode: 'segments' }, innerWidth, innerHeight);
      el('segment-controls').hidden = false; renderDisplay();
    }
  }
}
function animate(time) {
  if (!display.message || display.mode !== 'marquee') return;
  if (!display.paused) {
    if (lastTime) offset -= Math.min(100, time - lastTime) * data.settings.speed / 1000;
    const text = el('display-text');
    if (offset < -text.scrollWidth) { offset = -text.scrollWidth; display.paused = true; el('pause').textContent = '繼續'; }
    text.style.transform = 'translateX(' + offset + 'px)';
  }
  lastTime = time; frame = requestAnimationFrame(animate);
}
el('pause').onclick = () => {
  display.paused = !display.paused; lastTime = 0;
  el('pause').textContent = display.paused ? '繼續' : '暫停';
};
el('replay').onclick = () => {
  offset = el('viewport').clientWidth; lastTime = 0; display.paused = false; el('pause').textContent = '暫停';
};
function adjustSpeed(delta) {
  data.settings.speed = Math.max(20, Math.min(200, data.settings.speed + delta));
  persist(); renderSettings();
}
el('slower').onclick = () => adjustSpeed(-10);
el('faster').onclick = () => adjustSpeed(10);
function step(delta) {
  if (display.mode !== 'segments') return;
  display.index = stepIndex(display.index, delta, display.parts.length); renderDisplay();
}
el('prev').onclick = () => step(-1);
el('next').onclick = () => step(1);
el('rotate').onclick = () => {
  display.rotated = !display.rotated; el('stage').classList.toggle('rotated', display.rotated);
};
el('fullscreen').onclick = requestFullscreen;
el('hide-controls').onclick = hideControls;
el('show-controls').onclick = showControls;
el('viewport').onclick = () => el('controls').hidden ? showControls() : hideControls();
el('controls').addEventListener('click', showControls);
function exitDisplay() {
  if (!display.message) return;
  display = createDisplayState(); cancelAnimationFrame(frame); clearTimeout(controlTimer);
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
window.addEventListener('resize', renderDisplay);
renderPhrases(); renderSettings(); updateInput();

// 離線快取模塊。輸入為目前頁面位置，輸出為同目錄的服務工作者註冊。
// 需要 HTTPS 或 localhost；註冊失敗時基本展示仍可使用。
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
  navigator.serviceWorker.register('./sw.js').catch(() => notice('離線快取無法啟用。'));
}
