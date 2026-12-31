/* 隱私記錄模塊。
 * 職責：保存可匯出的操作與效能資料，供本機故障分析。
 * 輸入：事件名稱及白名單欄位，輸出：時間戳記的 JSON 記錄。
 * 注意：不接受文字、逐字稿、常用句或設定字串；記錄只留在本機。
 */
(() => {
  const LOG_KEY = 'ting-display-log-v1';
  const MAX_LOGS = 2000;
  const ALLOWED_EVENTS = new Set([
    'conversation-start', 'conversation-end', 'mic-on', 'mic-off', 'speech-start',
    'speech-end', 'speech-error', 'speech-final', 'watchdog-restart', 'interruption-marker', 'insert-phrase', 'insert-typed',
    'mode-change', 'review-enter', 'review-latest', 'pop-page', 'phrase-save', 'rotate', 'theme-change',
    'rail-change', 'font-change', 'speed-change', 'idle-cover', 'idle-resume', 'app-update-blocked', 'app-start',
    'engine-change', 'model-download-start', 'model-download-end', 'model-download-cancel', 'model-remove', 'engine-fallback', 'session-aging-hint'
  ]);
  const ALLOWED_FIELDS = new Set([
    'version', 'sessionId', 'segmentId', 'length', 'mode', 'size', 'speed', 'theme',
    'railSide', 'errorCode', 'elapsedMs', 'source', 'pageIndex', 'reason', 'online',
    'engineId', 'sessionAgeMs', 'sinceOutputMs', 'bytes'
  ]);

  function createActivityLog({ storage = null, clock = () => Date.now(), limit = MAX_LOGS, version = 'unknown' } = {}) {
    let entries = [];
    if (storage) {
      try {
        const parsed = JSON.parse(storage.getItem(LOG_KEY) || '[]');
        if (Array.isArray(parsed)) entries = parsed.slice(-limit).filter(item =>
          item && Number.isFinite(item.time) && ALLOWED_EVENTS.has(item.event)).map(item => ({ ...item, version: item.version || 'unknown' }));
      } catch { entries = []; }
    }
    const persist = () => {
      if (!storage) return;
      try { storage.setItem(LOG_KEY, JSON.stringify(entries)); } catch {}
    };
    return {
      record(event, metadata = {}) {
        if (!ALLOWED_EVENTS.has(event)) return false;
        const row = { time: clock(), event, version };
        for (const key of ALLOWED_FIELDS) {
          const value = metadata[key];
          if (typeof value === 'string' && value.length <= 80 ||
              typeof value === 'number' && Number.isFinite(value) ||
              typeof value === 'boolean') row[key] = value;
        }
        entries.push(row);
        if (entries.length > limit) entries = entries.slice(-limit);
        persist();
        return true;
      },
      snapshot() { return entries.map(item => ({ ...item })); },
      clear() { entries = []; persist(); },
      get length() { return entries.length; }
    };
  }

  globalThis.ActivityLogTools = Object.freeze({ LOG_KEY, MAX_LOGS, createActivityLog });
})();
