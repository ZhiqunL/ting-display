/* 對話句段模塊。
 * 職責：以記憶體句段保存語音、打字、常用句與中斷標記。
 * 輸入：辨識場次事件、插播文字及時間，輸出可供各模式投影的句段快照。
 * 注意：場次邊界會封存暫定字，舊場次事件一律拒收，內容不寫入儲存空間。
 */
(() => {
  const MAX_HISTORY_CHARS = 10000;
  const SOURCES = new Set(['speech', 'typed', 'phrase']);

  function createConversation({ maxChars = MAX_HISTORY_CHARS, clock = () => Date.now() } = {}) {
    const segments = [];
    let nextId = 1, activeSession = null, draftId = null, trimmed = false, lastSequence = -1;
    const find = id => segments.find(item => item.id === id);
    const countChars = () => segments.reduce((sum, item) =>
      sum + (item.type === 'segment' ? Array.from(item.text).length : 0), 0);
    const append = values => {
      const item = { id: nextId++, type: 'segment', source: values.source, status: values.status,
        text: values.text, time: values.time ?? clock(), sessionId: values.sessionId ?? null };
      segments.push(item);
      return item;
    };
    const addTrimNotice = () => {
      if (trimmed) return;
      segments.unshift({ id: nextId++, type: 'marker', source: 'notice', status: 'final',
        text: '較早內容已略去', time: clock(), sessionId: null });
      trimmed = true;
    };
    const prune = () => {
      let removed = false;
      while (countChars() > maxChars) {
        const index = segments.findIndex(item => item.type === 'segment' && item.id !== draftId);
        if (index < 0) break;
        segments.splice(index, 1); removed = true;
      }
      if (removed) addTrimNotice();
    };
    const freezeDraft = sessionId => {
      const item = find(draftId);
      if (item && item.sessionId === sessionId && item.status === 'interim') item.status = 'unconfirmed';
      if (item?.sessionId === sessionId) draftId = null;
    };

    return {
      get segments() { return segments.map(item => ({ ...item })); },
      get activeSession() { return activeSession; },
      get charCount() { return countChars(); },
      get maxChars() { return maxChars; },
      get trimmed() { return trimmed; },

      beginSession(sessionId, time = clock()) {
        if (sessionId === null || sessionId === undefined) return false;
        if (activeSession !== null && activeSession !== sessionId) this.endSession(activeSession, { time });
        activeSession = sessionId;
        lastSequence = -1;
        return true;
      },

      updateSpeech(sessionId, finals = [], interim = '', time = clock(), sequence = null) {
        if (sessionId !== activeSession) return false;
        if (sequence !== null) {
          if (!Number.isSafeInteger(sequence) || sequence <= lastSequence) return false;
          lastSequence = sequence;
        }
        for (const raw of finals) {
          const text = String(raw ?? '').trim();
          if (!text) continue;
          let item = find(draftId);
          if (item && item.sessionId === sessionId && item.status === 'interim') {
            item.text = text; item.status = 'final'; item.time = time;
            draftId = null;
          } else {
            item = append({ source: 'speech', status: 'final', text, time, sessionId });
          }
        }
        const value = String(interim ?? '').trim();
        if (value) {
          let item = find(draftId);
          if (!item || item.sessionId !== sessionId || item.status !== 'interim') {
            item = append({ source: 'speech', status: 'interim', text: value, time, sessionId });
            draftId = item.id;
          } else {
            item.text = value; item.time = time;
          }
        }
        prune();
        return true;
      },

      endSession(sessionId, { time = clock(), reason = 'ended' } = {}) {
        if (sessionId !== activeSession) return false;
        freezeDraft(sessionId);
        activeSession = null;
        lastSequence = -1;
        return reason;
      },

      insert(text, source = 'typed', time = clock()) {
        if (!SOURCES.has(source) || typeof text !== 'string' || !text.trim()) return null;
        if (activeSession !== null) freezeDraft(activeSession);
        const item = append({ source, status: 'final', text: text.trim(), time, sessionId: activeSession });
        prune();
        return { ...item };
      },

      addInterruption(text = '這裡有一段沒聽到', time = clock()) {
        const marker = { id: nextId++, type: 'marker', source: 'interruption', status: 'final',
          text, time, sessionId: activeSession };
        segments.push(marker);
        return { ...marker };
      },

      anchorAt(segmentId, offset = 0) {
        const index = segments.findIndex(item => item.id === segmentId);
        if (index < 0) return null;
        const item = segments[index];
        const length = item.type === 'segment' ? Array.from(item.text).length : 0;
        return { segmentId, offset: Math.max(0, Math.min(length, Math.floor(offset))) };
      },

      resolveAnchor(anchor) {
        if (!anchor) return null;
        let index = segments.findIndex(item => item.id === anchor.segmentId);
        if (index < 0 && segments.length && anchor.segmentId < segments[0].id) index = 0;
        if (index < 0) return null;
        const item = segments[index];
        const length = item.type === 'segment' ? Array.from(item.text).length : 0;
        const offset = Math.max(0, Math.min(length, Math.floor(anchor.offset || 0)));
        return { segmentId: item.id, offset, index };
      },

      clear() {
        segments.length = 0; nextId = 1; activeSession = null; draftId = null; trimmed = false; lastSequence = -1;
      }
    };
  }

  globalThis.ConversationTools = Object.freeze({ MAX_HISTORY_CHARS, createConversation });
})();
