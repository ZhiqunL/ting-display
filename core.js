/*
 * 訊息資料模塊
 * 職責：建立展示訊息。輸入：文字與來源。輸出：訊息物件或 null。
 * 注意：保留換行與空白，拒絕只有空白的文字。
 */
export const MAX_TEXT = 50000;
export function createMessage(text, source = 'typed', now = Date.now()) {
  if (typeof text !== 'string' || !text.trim() || text.length > MAX_TEXT) return null;
  return { text, source, createdAt: now };
}

/*
 * 常用句資料模塊
 * 職責：管理本機句子與備份格式。輸入：句子、索引或 JSON。
 * 輸出：新的資料陣列或驗證錯誤。注意：操作不直接修改原陣列。
 */
export const DEFAULT_SETTINGS = Object.freeze({ mode: 'auto', size: 100, speed: 80, theme: 'dark' });
export const STORAGE_KEY = 'ting-display-v1';
export function defaultData() {
  return { version: 1, phrases: ['請再說一次', '請稍等一下', '謝謝'], settings: { ...DEFAULT_SETTINGS } };
}
export function validPhrase(s) {
  return typeof s === 'string' && !!s.trim() && s.length <= MAX_TEXT;
}
export function changePhrases(phrases, action, index, value) {
  const next = [...phrases];
  if (action === 'add' && validPhrase(value) && next.length < 200) next.push(value);
  if (action === 'edit' && index >= 0 && index < next.length && validPhrase(value)) next[index] = value;
  if (action === 'delete' && index >= 0 && index < next.length) next.splice(index, 1);
  if (action === 'move' && index >= 0 && index < next.length && Number.isInteger(value) && value >= 0 && value < next.length) {
    next.splice(value, 0, next.splice(index, 1)[0]);
  }
  return next;
}
export function validateData(data) {
  if (!data || data.version !== 1 || !Array.isArray(data.phrases) ||
      data.phrases.length > 200 || !data.phrases.every(validPhrase) || !data.settings) {
    throw new Error('備份格式不正確。');
  }
  const s = data.settings;
  if (!['auto', 'static', 'marquee', 'segments'].includes(s.mode) ||
      !['dark', 'light', 'yellow'].includes(s.theme) ||
      !Number.isFinite(s.size) || s.size < 50 || s.size > 150 ||
      !Number.isFinite(s.speed) || s.speed < 20 || s.speed > 200) {
    throw new Error('設定格式不正確。');
  }
  return { version: 1, phrases: [...data.phrases], settings: { mode: s.mode, size: s.size, speed: s.speed, theme: s.theme } };
}
export function loadData(storage) {
  try {
    const raw = storage.getItem(STORAGE_KEY);
    return raw ? validateData(JSON.parse(raw)) : defaultData();
  } catch { return defaultData(); }
}
export function saveData(storage, data) {
  storage.setItem(STORAGE_KEY, JSON.stringify(validateData(data)));
}

/*
 * 展示計算模塊
 * 職責：依文字與尺寸選擇模式、切段及計算字級。
 * 輸入：文字、尺寸、設定。輸出：純資料，不操作畫面。
 * 注意：切段保留所有字元，優先在標點或空白後切開。
 */
export function splitText(text, limit = 24) {
  if (!text) return [];
  const chars = Array.from(text);
  const max = Math.max(1, Math.floor(limit) || 1);
  const parts = [];
  for (let start = 0; start < chars.length;) {
    let end = Math.min(start + max, chars.length);
    if (end < chars.length) {
      for (let i = end - 1; i >= start + Math.floor(max / 2); i--) {
        if (/[，。！？、；：,.!?;:\s]/u.test(chars[i])) { end = i + 1; break; }
      }
    }
    parts.push(chars.slice(start, end).join(''));
    start = end;
  }
  return parts;
}
export function resolveMode(text, mode) {
  if (mode !== 'auto') return mode;
  return Array.from(text).length > 40 ? 'segments' : 'static';
}
export function segmentLimit(width, height) {
  return Math.max(8, Math.min(40, Math.floor((width * height) / 18000)));
}
export function fitFont(measure, width, height, scale = 100) {
  let low = 8, high = Math.max(8, Math.floor(Math.min(width, height) * 0.9 * scale / 100));
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    const box = measure(mid);
    if (box.width <= width && box.height <= height) low = mid;
    else high = mid - 1;
  }
  return low;
}
export function stepIndex(index, delta, count) {
  return Math.max(0, Math.min(Math.max(0, count - 1), index + delta));
}

/*
 * 狀態管理模塊
 * 職責：控制展示生命週期與重複開啟。輸入：訊息與模式事件。
 * 輸出：展示狀態。注意：計時與畫面由呈現模塊處理。
 */
export function createDisplayState() {
  return { message: null, mode: 'static', parts: [], index: 0, paused: false, rotated: false };
}
export function openDisplay(state, message, settings, width, height) {
  if (state.message || !message) return state;
  const mode = resolveMode(message.text, settings.mode);
  return { ...createDisplayState(), message, mode,
    parts: mode === 'segments' ? splitText(message.text, segmentLimit(width, height)) : [message.text] };
}

/*
 * 未來傳輸介面
 * 職責：描述未來傳遞訊息的邊界。輸入：訊息物件。輸出：傳送結果。
 * 注意：第一版僅在本機展示，沒有網路傳輸實作。
 */
export const localTransport = Object.freeze({
  async send(message) {
    return message ? { ok: true, message } : { ok: false, error: '缺少訊息' };
  }
});
