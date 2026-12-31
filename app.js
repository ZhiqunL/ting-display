/*
 * 正式畫面控制模塊
 * 職責：串接記憶體對話、語音辨識、三種投影與使用者操作。
 * 輸入：DOM 事件、辨識場次與設定；輸出：畫面、常用句及隱私操作記錄。
 * 注意：對話內文只留在記憶體；所有使用者文字以 textContent 呈現。
 */
(() => {
  const el = id => document.getElementById(id);
  const { createConversation } = globalThis.ConversationTools;
  const { projectRollup, projectMarquee, layoutPopOn, pageAtAnchor } = globalThis.DisplayModes;
  const { createSpeechController } = globalThis.SpeechTools;
  const { TinyAsrEngine, MANIFEST } = globalThis.TinyAsrTools;
  const { loadData, saveData, changePhrases, validPhrase, FONT_LEVELS } = globalThis.DisplayCore;
  const version = globalThis.APP_VERSION || '1.7.0';
  const testRecognition = new URLSearchParams(globalThis.location?.search || '').has('test') ? globalThis.__TING_TEST_RECOGNITION__ : null;
  const Recognition = testRecognition || globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition || null;
  let storage;
  try { storage = globalThis.localStorage; storage.getItem('ting-display-v1'); }
  catch { const memory = new Map(); storage = { getItem: k => memory.get(k) ?? null, setItem: (k, v) => memory.set(k, v) }; }
  let data = loadData(storage), conversation = createConversation();
  const now = () => Date.now();
  let log = globalThis.ActivityLogTools.createActivityLog({ storage, version });
  log.record('app-start', { online: navigator.onLine });
  let mode = data.settings.mode, micIntent = false, listening = false, follow = true, pauseReason = null, rollLeftBottom = false;
  let activeEngine = data.settings.engine || 'cloud', fallbackActive = false, engineGeneration = 0, sessionCounter = 0, activeSessionId = null, sessionStartedAt = 0, lastSpeechOutputAt = 0, noOutputSinceAt = 0, lastFinalSequence = 0, agingHintForOutputAt = null;
  let popLayout = { pages: [] }, popIndex = -1, popAnchor = null, popTimer = 0, popSignature = '';
  let insertReturn = null, editing = -1, idleTimer = 0, idleAt = now(), idleExpired = false, idleReturnHasConversation = false, idleCloseAllowed = false, rotated = false;
  let dictation = null, dictationRestore = false, dictationTarget = null, dictationButton = null, dictationHelp = null, dictationStart = 0, dictationEnd = 0, dictationBase = '', watchdogTimer = 0, interimSince = 0;
  let marqueeFrame = 0, marqueeTime = 0, activeRegistration = null, waitingWorker = null, wakeLock = null, wakeLockRequest = null;
  let noticeTimer = 0, networkProbeTimer = 0, rollProgrammaticTop = null, updateRequested = false, updateReloading = false, presentationDismissed = false, modelInstallController = null;
  const fontPx = { 10: 32, 8: 40, 6: 50, 5: 64, 4: 80 };
  const shouldListen = () => micIntent && pauseReason === null;
  async function probeNetwork() {
    if (navigator.onLine === false) return false;
    const controller = new AbortController(), timeout = setTimeout(() => controller.abort(), 4000);
    try {
      const response = await fetch('https://www.google.com/generate_204', { mode: 'no-cors', cache: 'no-store', signal: controller.signal });
      return response.type === 'opaque' || response.ok;
    } catch { return false; } finally { clearTimeout(timeout); }
  }
  async function waitForNetwork() {
    clearTimeout(networkProbeTimer);
    if (!micIntent || pauseReason !== 'offline') return;
    if (await probeNetwork()) {
      if (micIntent && pauseReason === 'offline') { pauseReason = null; setConversationNotice(''); startListening(); }
      return;
    }
    renderState(); networkProbeTimer = setTimeout(waitForNetwork, 5000);
  }
  function startListening() {
    if (!micIntent) return;
    if (!el('insert-cover').hidden) { pauseReason = 'insert'; renderState(); return; }
    pauseReason = null; voice.start(); renderState();
  }
  function armWatchdog() {
    clearTimeout(watchdogTimer);
    if (!shouldListen() || !listening || activeEngine !== 'cloud') return;
    const outputClock = lastSpeechOutputAt || noOutputSinceAt || sessionStartedAt || now();
    const wait = interimSince ? 8000 : Math.max(0, 30000 - (now() - outputClock));
    watchdogTimer = setTimeout(() => {
      if (!shouldListen() || activeEngine !== 'cloud') return;
      if (interimSince) { log.record('watchdog-restart', { engineId: activeEngine, sessionAgeMs: now() - sessionStartedAt }); voice.restart('watchdog'); }
      else if (agingHintForOutputAt !== (lastSpeechOutputAt || noOutputSinceAt || sessionStartedAt)) { agingHintForOutputAt = lastSpeechOutputAt || noOutputSinceAt || sessionStartedAt; el('restart-listening').hidden = false; log.record('session-aging-hint', { engineId: activeEngine, sessionAgeMs: now() - sessionStartedAt, sinceOutputMs: now() - (lastSpeechOutputAt || noOutputSinceAt || sessionStartedAt) }); }
    }, wait);
  }
  const offlineEngine = new TinyAsrEngine({
    onState(info) {
      if (info.state === 'loading' || info.state === 'installed') { pauseReason = micIntent ? 'loading' : pauseReason; renderState(); }
      if (info.state === 'listening') { activeEngine = 'tinyasr'; listening = true; pauseReason = null; setConversationNotice(''); if (el('home-notice').textContent.includes('目前離線')) el('home-notice').textContent = ''; renderState(); }
      if (info.state === 'error') {
        listening = false; pauseReason = 'engine-error';
        if (activeSessionId !== null) { conversation.endSession(activeSessionId, { reason: 'error' }); log.record('speech-end', { sessionId: activeSessionId, reason: 'error', engineId: 'tinyasr', sessionAgeMs: now() - sessionStartedAt, sinceOutputMs: lastSpeechOutputAt ? now() - lastSpeechOutputAt : 0 }); activeSessionId = null; }
        setConversationNotice(info.message || '離線引擎失敗，已暫停收音。', 0); renderState();
      }
    },
    onEvent(event) {
      if (event.sessionId !== activeSessionId || event.sequence <= lastFinalSequence) return;
      lastFinalSequence = event.sequence;
      conversation.updateSpeech(event.sessionId, event.finals, event.interim, now(), event.sequence);
      if (event.finals.length || event.interim) { lastSpeechOutputAt = now(); noteActivity(); el('restart-listening').hidden = true; }
      if (event.finals.length) for (const text of event.finals) log.record('speech-final', { length: Array.from(text).length, engineId: 'tinyasr', sessionId: event.sessionId, sessionAgeMs: now() - sessionStartedAt, sinceOutputMs: 0 });
      render();
    }
  });
  let cloudSessionMap = new Map(), cloudSequence = new Map();
  const cloudVoice = globalThis.SpeechTools.createSpeechController({ Recognition,
    onSessionStart(id, info) {
      activeEngine = 'cloud';
      const sessionId = ++sessionCounter; cloudSessionMap.set(id, sessionId); cloudSequence.set(sessionId, 0); activeSessionId = sessionId; sessionStartedAt = now(); if (!lastSpeechOutputAt && !noOutputSinceAt) noOutputSinceAt = sessionStartedAt;
      conversation.beginSession(sessionId);
      if (info.previousEndReason === 'restart' && info.gapMs >= 2000) addInterruption(info.gapMs);
      if (pauseReason === 'background' || pauseReason === 'offline') pauseReason = null;
      log.record('speech-start', { sessionId, engineId: 'cloud' }); render();
      armWatchdog();
    },
    onResult(finals, interim, id) {
      const sessionId = cloudSessionMap.get(id); if (!sessionId) return;
      el('home-notice').textContent = '';
      if (pauseReason === 'offline') pauseReason = null;
      if (interim && !interimSince) interimSince = now();
      const finalElapsed = interimSince ? now() - interimSince : 0;
      if (finals.length) interimSince = 0;
      const sequence = (cloudSequence.get(sessionId) || 0) + 1; cloudSequence.set(sessionId, sequence);
      conversation.updateSpeech(sessionId, finals, interim, now(), sequence);
      if (interim || finals.length) { lastSpeechOutputAt = now(); el('restart-listening').hidden = true; }
      for (const text of finals) log.record('speech-final', { length: Array.from(text).length, elapsedMs: finalElapsed, engineId: 'cloud', sessionId, sessionAgeMs: now() - sessionStartedAt, sinceOutputMs: 0 });
      if (!interim && !finals.length) interimSince = 0;
      armWatchdog(); if (finals.some(text => text.trim())) noteActivity(); render();
    },
    onSessionEnd({ sessionId, reason }) {
      clearTimeout(watchdogTimer); listening = false;
      const unifiedId = cloudSessionMap.get(sessionId); cloudSessionMap.delete(sessionId);
      if (unifiedId) conversation.endSession(unifiedId, { reason });
      if (activeSessionId === unifiedId) activeSessionId = null;
      log.record('speech-end', { sessionId: unifiedId || sessionId, reason, engineId: 'cloud', sessionAgeMs: sessionStartedAt ? now() - sessionStartedAt : 0 });
      if (['background', 'offline', 'error', 'watchdog'].includes(reason)) addInterruption();
      render();
    },
    onStatus(value) { listening = value; renderState(); el('marquee-view').classList.toggle('marquee-listening', shouldListen()); if (value) armWatchdog(); },
    onError(message, code) {
      if (code === 'network') { setConversationNotice('網路中斷，正在檢查離線引擎…', 0); log.record('speech-error', { errorCode: code, engineId: 'cloud' }); fallbackFromCloud(); return; }
      if (['not-allowed', 'service-not-allowed', 'audio-capture', 'language-not-supported', 'retry-exhausted'].includes(code)) { micIntent = false; pauseReason = null; }
      el('conversation-notice').textContent = message; el('home-notice').textContent = message;
      log.record('speech-error', { errorCode: code || 'unknown' }); renderState();
      if (!micIntent) resetIdle();
    }
  });

  async function startOffline({ fallback = false } = {}) {
    const generation = ++engineGeneration;
    activeEngine = 'tinyasr'; fallbackActive = fallback; listening = false; pauseReason = 'loading'; renderState();
    try {
      if (!await offlineEngine.isInstalled()) {
        log.record('model-download-start', { engineId: 'tinyasr' });
        await offlineEngine.install({ signal: modelInstallController?.signal, onProgress: info => {
          const message = `下載 ${info.name}：${Math.round(info.loaded / 1024 / 1024)} / ${Math.max(1, Math.round(info.total / 1024 / 1024))} MB`;
          el('model-status').textContent = message; el('home-notice').textContent = message; setConversationNotice(message, 0);
        } });
        log.record('model-download-end', { engineId: 'tinyasr', bytes: MANIFEST.model.bytes + MANIFEST.vad.bytes });
      }
      await offlineEngine.prepareAudioContext();
      await offlineEngine.load();
      if (generation !== engineGeneration || !micIntent || pauseReason === 'insert' || idleExpired) return;
      const id = ++sessionCounter; activeSessionId = id; lastFinalSequence = 0; sessionStartedAt = now(); if (!lastSpeechOutputAt && !noOutputSinceAt) noOutputSinceAt = sessionStartedAt;
      conversation.beginSession(id); log.record('speech-start', { sessionId: id, engineId: 'tinyasr' });
      if (fallback) log.record('engine-fallback', { engineId: 'tinyasr' });
      await offlineEngine.start(id);
      if (generation === engineGeneration && micIntent) { listening = true; pauseReason = null; renderState(); }
    } catch (error) {
      if (generation !== engineGeneration) return;
      if (activeSessionId !== null) { conversation.endSession(activeSessionId, { reason: 'error' }); activeSessionId = null; }
      listening = false; pauseReason = 'engine-error'; setConversationNotice(error?.message || '離線引擎無法啟動，請到設定檢查模型。', 0); log.record('speech-error', { errorCode: 'offline-start-failed', engineId: 'tinyasr' }); renderState();
    }
  }
  async function fallbackFromCloud() {
    if (!micIntent) return;
    pauseReason = 'offline'; listening = false; renderState();
    if (await offlineEngine.isInstalled()) { await startOffline({ fallback: true }); return; }
    setConversationNotice('網路中斷，等待連線後再開始辨識。', 0); waitForNetwork();
  }
  const voice = {
    get wanted() { return micIntent; },
    get supported() { return data.settings.engine === 'tinyasr' ? !!offlineEngine.AudioContextClass && !!navigator.mediaDevices?.getUserMedia : !!Recognition; },
    get capabilities() { return activeEngine === 'tinyasr' ? offlineEngine.capabilities : Object.freeze({ id: 'cloud', revisableInterim: true, finalRevisions: true }); },
    start() {
      if (data.settings.engine === 'tinyasr' || fallbackActive) { offlineEngine.prepareAudioContext().catch(() => {}); startOffline({ fallback: fallbackActive }); return; }
      activeEngine = 'cloud';
      if (!Recognition) { pauseReason = 'engine-error'; setConversationNotice('此環境沒有雲端語音辨識；可在設定下載離線模型。', 0); renderState(); return; }
      if (navigator.onLine === false) { fallbackFromCloud(); return; }
      offlineEngine.prepareAudioContext().catch(() => {});
      pauseReason = null; cloudVoice.start(); renderState();
    },
    stop(reason = 'manual') {
      ++engineGeneration; clearTimeout(watchdogTimer); listening = false;
      if (offlineEngine.loading) offlineEngine.cancel();
      if (activeEngine === 'tinyasr') {
        if (activeSessionId !== null) {
          conversation.endSession(activeSessionId, { reason });
          log.record('speech-end', { sessionId: activeSessionId, reason, engineId: 'tinyasr', sessionAgeMs: now() - sessionStartedAt, sinceOutputMs: lastSpeechOutputAt ? now() - lastSpeechOutputAt : 0 });
          activeSessionId = null;
        }
        offlineEngine.stop();
      }
      else cloudVoice.stop(reason);
      renderState();
    },
    restart(reason = 'watchdog') {
      if (activeEngine === 'tinyasr') return false;
      cloudVoice.restart(reason); return true;
    }
  };

  function persist() { try { saveData(storage, data); } catch { el('home-notice').textContent = '設定無法儲存。'; } }
  function setTheme() { document.body.classList.toggle('dark', data.settings.theme === 'dark'); el('conversation-theme').value = data.settings.theme; el('theme').value = data.settings.theme; }
  function setFont() {
    document.documentElement.style.setProperty('--font-size', fontPx[data.settings.size] + 'px');
    const area = el('font-controls'); area.replaceChildren();
    FONT_LEVELS.forEach((size, i) => { const b = document.createElement('button'); b.textContent = ['最大','大','中','小','最小'][i]; b.setAttribute('aria-pressed', String(data.settings.size === size)); b.onclick = () => { data.settings.size = size; persist(); setFont(); render(); log.record('font-change', { size }); }; area.append(b); });
  }
  function idleDelay() { return data.settings.idleMinutes === 0 ? 0 : data.settings.testFastMode ? 5000 : data.settings.idleMinutes * 60000; }
  function idleCoverOpen() { return el('idle-cover').open === true; }
  function stopIdleActivities() {
    if (voice.wanted) voice.stop('idle-timeout');
    micIntent = false; pauseReason = 'idle-timeout'; listening = false;
    clearTimeout(networkProbeTimer); networkProbeTimer = 0; clearTimeout(watchdogTimer); watchdogTimer = 0;
    stopDictation(false);
  }
  function expireIdle() {
    if (idleExpired || data.settings.idleMinutes === 0) return false;
    idleExpired = true; clearTimeout(idleTimer); idleTimer = 0;
    idleReturnHasConversation = !el('conversation').hidden || conversation.segments.length > 0;
    stopIdleActivities(); releaseWakeLock();
    el('idle-continue').textContent = idleReturnHasConversation ? '接續對話' : '繼續使用';
    el('idle-cover-message').textContent = idleReturnHasConversation ? '是否接續這段對話，或開新對話？' : '閒置逾時。您可以繼續使用 App。';
    el('idle-new').hidden = !idleReturnHasConversation;
    el('idle-cover').showModal(); log.record('idle-cover'); renderState();
    return true;
  }
  function checkIdleExpiry() {
    const delay = idleDelay();
    if (!delay || idleExpired) return false;
    if (now() - idleAt >= delay) return expireIdle();
    resetIdle(); return false;
  }
  function resetIdle() {
    clearTimeout(idleTimer); idleTimer = 0;
    const delay = idleDelay();
    if (delay && !idleExpired) idleTimer = setTimeout(checkIdleExpiry, Math.max(0, delay - (now() - idleAt)));
  }
  function noteActivity() {
    if (idleCoverOpen() || idleExpired) return;
    if (checkIdleExpiry()) return;
    idleAt = now(); resetIdle();
  }
  function setConversationNotice(message, duration = 3500) {
    clearTimeout(noticeTimer); el('conversation-notice').textContent = message;
    noticeTimer = message && duration > 0 ? setTimeout(() => { el('conversation-notice').textContent = ''; }, duration) : 0;
  }
  function addInterruption(gapMs = 0) { conversation.addInterruption(); log.record('interruption-marker', { elapsedMs: gapMs }); render(); }
  function renderState() {
    const state = pauseReason === 'offline' && micIntent ? '離線等待中' : pauseReason === 'loading' && micIntent ? '載入模型中' : (pauseReason === 'insert' || pauseReason === 'dictation') && micIntent ? '插播暫停' : shouldListen() ? (listening ? '聆聽中' : '正在啟動') : '已暫停';
    el('listening-state').classList.toggle('is-listening', state === '聆聽中');
    el('listening-state').classList.toggle('is-paused', state !== '聆聽中' && state !== '載入模型中' && state !== '正在啟動');
    el('listening-state').classList.toggle('is-switching', state === '載入模型中' || state === '正在啟動');
    el('listening-label').textContent = state;
    el('engine-label').textContent = activeEngine === 'tinyasr' || fallbackActive ? 'TinyASR 離線' : '雲端語音';
    el('engine-disclosure').textContent = activeEngine === 'tinyasr' || fallbackActive
      ? '目前辨識在本機進行，不會把收音或辨識文字送到雲端。首次下載模型時，網站部署來源會看到下載要求的 IP 位址。'
      : '目前使用瀏覽器提供的雲端語音辨識，收音會交由其辨識服務處理。可選 TinyASR 在本機辨識。';
    el('mic-label').textContent = micIntent ? '暫停聆聽' : '開始聆聽';
    el('mic-toggle').classList.toggle('is-listening', state === '聆聽中');
    el('mic-toggle').classList.toggle('is-paused', state !== '聆聽中' && state !== '載入模型中' && state !== '正在啟動');
    el('mic-toggle').classList.toggle('is-switching', state === '載入模型中' || state === '正在啟動');
    if (!el('insert-cover').hidden) {
      el('insert-paused').textContent = micIntent ? '已暫停聆聽' : '對話尚未開始聆聽';
      el('insert-return').textContent = micIntent ? '繼續聆聽' : '返回';
    }
    el('start-voice-label').textContent = voice.supported ? '開始講話' : '語音辨識不可用，改用打字';
  }
  function appendItem(item, parent, className) {
    const node = document.createElement('div'); node.className = className;
    node.dataset.segmentId = item.id; node.dataset.offset = item.offset || 0; node.textContent = item.text;
    parent.append(node); return node;
  }
  function renderRoll() {
    const area = el('roll-view'), oldTop = area.scrollTop;
    area.replaceChildren();
    let lines = [];
    for (const item of projectRollup(conversation.segments)) {
      if (item.type === 'marker') lines.push({ item, text: item.text, offset: 0 });
      else {
        const columns = Math.max(1, Math.floor((area.clientWidth - 32) / fontPx[data.settings.size]));
        for (const line of globalThis.DisplayModes.wrapSegment(item, columns)) lines.push({ item, text: line.text, offset: line.offset });
      }
    }
    const shown = follow ? lines.slice(-data.settings.visibleLines) : lines;
    shown.forEach(({ item, text, offset }) => {
      const node = appendItem({ ...item, text, offset }, area, 'segment-block ' + (item.type === 'marker' ? 'marker' : item.latest ? 'latest' : 'old') + ' ' + item.status + (item.source === 'typed' || item.source === 'phrase' ? ' inserted' : ''));
    });
    area.scrollTop = follow ? area.scrollHeight : oldTop;
  }
  function renderPop() {
    const body = el('pop-body'), box = body.getBoundingClientRect();
    const segments = conversation.segments, width = box.width || el('reader').clientWidth, height = box.height || el('reader').clientHeight;
    const font = fontPx[data.settings.size], rows = data.settings.visibleLines;
    const signature = JSON.stringify([segments.map(item => [item.id, item.type, item.status, item.text]), width, height, font, rows]);
    const changed = signature !== popSignature;
    popLayout = layoutPopOn(segments, { width, height, font, rows });
    popSignature = signature;
    if (!popLayout.pages.length) { popIndex = -1; body.replaceChildren(); el('pop-context').hidden = true; el('pop-page-number').textContent = ''; return; }
    if (follow && popIndex < 0) popIndex = 0;
    if (follow && popIndex >= 0 && popIndex < popLayout.pages.length - 1 && !popTimer) {
      popTimer = setTimeout(() => { popTimer = 0; if (follow && popIndex < popLayout.pages.length - 1) { popIndex++; renderPop(); } }, 1500);
    }
    else if (!follow && changed) { const relocated = pageAtAnchor(popLayout.pages, popAnchor); if (relocated >= 0) popIndex = relocated; }
    popIndex = Math.max(0, Math.min(popLayout.pages.length - 1, popIndex));
    const page = popLayout.pages[popIndex]; body.replaceChildren();
    page.lines.forEach(line => appendItem(line, body, 'pop-line ' + line.status));
    const context = el('pop-context'); context.hidden = true; context.textContent = '';
    el('pop-page-number').textContent = `${popIndex + 1} / ${popLayout.pages.length}`;
    el('pop-prev').disabled = popIndex === 0; el('pop-next').disabled = popIndex >= popLayout.pages.length - 1;
    popAnchor = page.startAnchor;
    el('back-latest').hidden = follow;
  }
  function renderMarquee() {
    const track = el('marquee-track'), before = el('marquee-view').scrollLeft;
    track.replaceChildren(); projectMarquee(conversation.segments).forEach(item => {
      const node = document.createElement('span'); node.className = 'marquee-item ' + (item.type === 'marker' ? 'marker' : item.latest ? 'latest' : 'old') + ' ' + item.status; node.textContent = item.text; track.append(node);
    });
    if (!follow) el('marquee-view').scrollLeft = before; else el('marquee-view').scrollLeft = track.scrollWidth;
    if (shouldListen() && !marqueeFrame) marqueeFrame = requestAnimationFrame(animateMarquee);
  }
  function animateMarquee(time) {
    marqueeFrame = 0;
    if (!shouldListen() || mode !== 'marquee' || !el('insert-cover').hidden || !follow) return;
    const dt = marqueeTime ? Math.min(.1, (time - marqueeTime) / 1000) : 0; marqueeTime = time;
    const view = el('marquee-view'); view.scrollLeft += dt * fontPx[data.settings.size] * data.settings.speed;
    marqueeFrame = requestAnimationFrame(animateMarquee);
  }
  function render() {
    el('roll-view').hidden = mode !== 'roll'; el('pop-view').hidden = mode !== 'pop'; el('marquee-view').hidden = mode !== 'marquee';
    el('marquee-view').classList.toggle('marquee-listening', shouldListen());
    el('mode-label').textContent = mode === 'roll' ? '連續' : mode === 'pop' ? '整頁' : '跑馬';
    el('conversation').classList.toggle('rail-left', data.settings.railSide === 'left');
    el('reader').classList.toggle('pop-mode', mode === 'pop');
    el('more-panel').classList.toggle('rail-left', data.settings.railSide === 'left');
    renderRoll(); renderPop(); renderMarquee(); renderState();
    el('back-latest').hidden = follow;
  }
  function enter({ listen = false, phrase = null } = {}) {
    presentationDismissed = false; rollLeftBottom = false;
    el('home').hidden = true; el('conversation').hidden = false;
    if (!history.state?.conversation) history.pushState({ conversation: true }, '');
    log.record('conversation-start', { mode });
    if (listen && voice.supported) { micIntent = true; startListening(); log.record('mic-on'); }
    render(); resetIdle();
    if (phrase) insert(phrase, 'phrase');
    requestPresentation();
  }
  async function requestPresentation(force = false) {
    if (el('conversation').hidden || (presentationDismissed && !force)) return;
    if (force) presentationDismissed = false;
    try {
      if (!document.fullscreenElement) await document.documentElement.requestFullscreen?.();
      if (!document.fullscreenElement) throw new Error('fullscreen denied');
      if (!screen.orientation?.lock) throw new Error('orientation lock unsupported');
      await screen.orientation.lock(data.settings.orientation);
      el('restore-presentation').hidden = true;
    } catch {
      el('restore-presentation').textContent = `點一下恢復${data.settings.orientation === 'landscape' ? '橫屏' : '直屏'}`;
      el('restore-presentation').hidden = false;
    }
    acquireWakeLock();
  }
  async function acquireWakeLock() {
    const needed = !idleExpired && !idleCoverOpen() && (data.settings.idleMinutes === 0 || !el('conversation').hidden);
    if (!needed || wakeLock || wakeLockRequest) return;
    if (!navigator.wakeLock?.request) { setWakeLockNotice('此環境無法保持螢幕常亮。'); return; }
    const request = (async () => {
      try {
        const lock = await navigator.wakeLock.request('screen');
        const stillNeeded = !idleExpired && !idleCoverOpen() && (data.settings.idleMinutes === 0 || !el('conversation').hidden);
        if (!stillNeeded) { await lock.release?.(); return; }
        wakeLock = lock;
        lock.addEventListener?.('release', () => { if (wakeLock === lock) wakeLock = null; });
        setWakeLockNotice('');
      } catch { setWakeLockNotice('此環境無法保持螢幕常亮。'); }
    })();
    wakeLockRequest = request;
    try { await request; } finally { if (wakeLockRequest === request) wakeLockRequest = null; }
  }
  function setWakeLockNotice(message) { if (!el('conversation').hidden) el('conversation-notice').textContent = message; else el('home-notice').textContent = message; }
  function releaseWakeLock() {
    const lock = wakeLock; wakeLock = null;
    try { Promise.resolve(lock?.release?.()).catch(() => {}); } catch {}
  }
  function insert(text, source) {
    if (!text?.trim()) return;
    if (!el('conversation').hidden && !insertReturn) {
      insertReturn = { mode };
      pauseReason = 'insert';
      if (voice.wanted) voice.stop('insert');
    }
    conversation.insert(text, source); mode = 'pop';
    el('insert-text').textContent = text.trim(); el('insert-paused').textContent = micIntent ? '已暫停聆聽' : '對話尚未開始聆聽';
    el('insert-return').textContent = micIntent ? '繼續聆聽' : '返回';
    el('insert-cover').hidden = false; render(); log.record(source === 'phrase' ? 'insert-phrase' : 'insert-typed', { length: Array.from(text).length, source }); resetIdle();
  }
  function returnInsert() {
    el('insert-cover').hidden = true;
    if (insertReturn) { mode = insertReturn.mode; insertReturn = null; }
    if (pauseReason === 'insert') pauseReason = null;
    startListening();
    render(); resetIdle();
  }
  function showTyping() { el('typing-dialog').showModal(); el('message').focus(); }
  function phrasesRender() {
    const area = el('phrases'); area.replaceChildren();
    data.phrases.forEach((text, index) => { const row = document.createElement('div'); row.className = 'phrase-row';
      const pick = document.createElement('button'); pick.textContent = text; pick.onclick = () => { el('phrases-dialog').close(); if (el('conversation').hidden) enter(); insert(text, 'phrase'); };
      const edit = document.createElement('button'); edit.textContent = '編輯'; edit.onclick = () => editPhrase(index); row.append(pick, edit); area.append(row); });
    if (!data.phrases.length) area.textContent = '尚無常用句，請新增。';
  }
  function editPhrase(index = -1) { editing = index; el('phrase-input').value = index < 0 ? '' : data.phrases[index]; el('editor-title').textContent = index < 0 ? '新增常用句' : '編輯常用句'; el('delete-phrase').hidden = index < 0; el('editor').showModal(); }
  el('open-settings').onclick = () => el('settings').showModal(); el('close-settings').onclick = () => el('settings').close();
  async function refreshModelStatus() {
    const installed = await offlineEngine.isInstalled().catch(() => false);
    el('model-status').textContent = installed
      ? `模型與 VAD 已下載、雜湊正確${offlineEngine.ready ? '，試載成功' : '，尚未試載'}。INT4 模型 ${MANIFEST.model.bytes.toLocaleString()} bytes，安裝總量 ${(MANIFEST.model.bytes + MANIFEST.vad.bytes).toLocaleString()} bytes（上限 256 MiB），執行約需 ${MANIFEST.runtimeMemoryEstimateMiB} MiB RAM（依裝置而異）；TinyASR ${MANIFEST.revision.slice(0, 12)}。`
      : offlineEngine.wasInstalled() ? '模型快取已不存在或雜湊不符；請重新下載後再聆聽。' : '離線模型尚未下載。選擇 TinyASR 會下載約 39 MB；可取消或稍後再試。';
    el('cancel-model-download').hidden = !offlineEngine.loading;
    el('remove-offline-model').disabled = !installed;
  }
  el('speech-engine').value = data.settings.engine;
  const installUrl = globalThis.location?.href && /^https?:$/.test(globalThis.location.protocol) ? new URL('./', globalThis.location.href).href : 'https://zhiqunl.github.io/ting-display/';
  el('install-link').href = installUrl; el('install-link').textContent = installUrl;
  const isLineBrowser = /Line\//i.test(String(navigator.userAgent || ''));
  if (isLineBrowser) el('install-share-notice').textContent = 'LINE 內建瀏覽器請點右上角選單，選「在預設瀏覽器開啟」，再安裝 App。';
  el('share-install-link').onclick = async () => {
    try {
      if (navigator.share) await navigator.share({ title: '聽無來看覓', text: '開啟並安裝聽無來看覓；安裝後再下載 TinyASR 離線模型。', url: installUrl });
      else { await navigator.clipboard.writeText(installUrl); el('install-share-notice').textContent = '分享功能不可用，已複製連結。'; }
    } catch (error) { if (error?.name !== 'AbortError') el('install-share-notice').textContent = '無法開啟分享面板，請使用「複製連結」。'; }
  };
  el('copy-install-link').onclick = async () => {
    try { await navigator.clipboard.writeText(installUrl); el('install-share-notice').textContent = '安裝連結已複製。'; }
    catch { el('install-share-notice').textContent = `請複製安裝網址：${installUrl}`; }
  };
  el('speech-engine').onchange = async event => {
    const next = event.target.value === 'tinyasr' ? 'tinyasr' : 'cloud';
    if (voice.wanted) voice.stop('engine-switch');
    data.settings.engine = next; activeEngine = next; fallbackActive = false; persist();
    log.record('engine-change', { engineId: next }); renderState();
    if (micIntent && !el('conversation').hidden) { pauseReason = null; startListening(); }
    if (next === 'tinyasr') {
      el('model-status').textContent = '正在下載離線模型…'; el('cancel-model-download').hidden = false;
      offlineEngine.install({ onProgress: info => { el('model-status').textContent = `下載 ${info.name}：${Math.round(info.loaded / 1024 / 1024)} / ${Math.max(1, Math.round(info.total / 1024 / 1024))} MB`; } })
        .then(() => refreshModelStatus()).catch(error => { el('model-status').textContent = error.name === 'AbortError' ? '模型下載已取消。' : `模型下載失敗：${error.message}`; });
    } else refreshModelStatus();
  };
  el('check-offline-ready').onclick = async () => {
    const button = el('check-offline-ready'); button.disabled = true; el('model-status').textContent = '正在下載並檢查模型…';
    try {
      await offlineEngine.install({ onProgress: info => { el('model-status').textContent = `下載 ${info.name}：${Math.round(info.loaded / 1024 / 1024)} / ${Math.max(1, Math.round(info.total / 1024 / 1024))} MB`; } });
      await offlineEngine.prepareAudioContext(); await offlineEngine.load();
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true }); stream.getTracks().forEach(track => track.stop());
      el('model-status').textContent = `離線就緒：TinyASR ${MANIFEST.revision.slice(0, 12)}，模型與 VAD 雜湊正確，試載成功，麥克風權限可用。模型 ${MANIFEST.model.bytes.toLocaleString()} bytes。`;
    } catch (error) { el('model-status').textContent = `離線檢查失敗：${error.message || '未知錯誤'}。目前未顯示為就緒。`; }
    finally { button.disabled = false; el('cancel-model-download').hidden = !offlineEngine.loading; el('remove-offline-model').disabled = !(await offlineEngine.isInstalled().catch(() => false)); }
  };
  el('cancel-model-download').onclick = () => { offlineEngine.cancel(); log.record('model-download-cancel', { engineId: 'tinyasr' }); };
  el('remove-offline-model').onclick = async () => { if (activeEngine === 'tinyasr' && voice.wanted) { voice.stop('model-remove'); pauseReason = 'engine-error'; }
    await offlineEngine.remove(); log.record('model-remove', { engineId: 'tinyasr' }); await refreshModelStatus(); renderState(); };
  refreshModelStatus();
  el('open-typing').onclick = showTyping; el('rail-typing').onclick = showTyping;
  function stopDictation(restore = true) {
    const active = dictation; dictation = null;
    if (active) { active.onresult = null; active.onerror = null; active.onend = null; try { active.abort(); } catch {} }
    if (dictationButton) dictationButton.textContent = '🎤 聽寫填入';
    dictationTarget = dictationButton = dictationHelp = null;
    if (restore && dictationRestore && !el('conversation').hidden) { pauseReason = null; startListening(); renderState(); }
    dictationRestore = false;
  }
  function toggleDictation(target, button, help) {
    if (dictation) { stopDictation(); return; }
    if (data.settings.engine !== 'cloud' || fallbackActive || navigator.onLine === false) { help.textContent = '目前使用離線引擎或網路中斷；聽寫填入暫停，避免音訊送到雲端。'; return; }
    if (!Recognition) { help.textContent = '此環境不支援雲端語音辨識，請直接輸入文字或選擇離線引擎。'; return; }
    dictationRestore = shouldListen();
    if (dictationRestore) { pauseReason = 'dictation'; voice.stop('dictation'); }
    dictationTarget = target; dictationButton = button; dictationHelp = help;
    dictationStart = target.selectionStart ?? target.value.length; dictationEnd = target.selectionEnd ?? target.value.length; dictationBase = target.value;
    const rec = new Recognition(); dictation = rec; rec.lang = 'zh-TW'; rec.continuous = false; rec.interimResults = true;
    button.textContent = '■ 停止聽寫';
    rec.onresult = event => {
      let text = ''; for (let i = 0; i < event.results.length; i++) text += event.results[i]?.[0]?.transcript || '';
      target.value = dictationBase.slice(0, dictationStart) + text + dictationBase.slice(dictationEnd);
      const caret = dictationStart + text.length; target.setSelectionRange?.(caret, caret);
      if (target.id === 'message') el('show').disabled = !target.value.trim();
    };
    rec.onerror = () => { help.textContent = '語音辨識失敗，請改用打字。'; stopDictation(); };
    rec.onend = () => { if (dictation === rec) stopDictation(); };
    try { rec.start(); } catch { stopDictation(); help.textContent = '無法啟動語音辨識，請改用打字。'; }
  }
  el('close-typing').onclick = () => { stopDictation(); el('typing-dialog').close(); };
  el('typing-dialog').addEventListener('close', () => { if (dictationTarget === el('message')) stopDictation(); });
  el('type-dictate').onclick = () => toggleDictation(el('message'), el('type-dictate'), el('typing-help'));
  el('phrase-dictate').onclick = () => toggleDictation(el('phrase-input'), el('phrase-dictate'), el('phrase-error'));
  el('editor').addEventListener('close', () => { if (dictationTarget === el('phrase-input')) stopDictation(); });
  el('message').oninput = () => { el('show').disabled = !el('message').value.trim(); };
  el('show').onclick = () => { const text = el('message').value.trim(); el('typing-dialog').close(); if (el('conversation').hidden) enter(); insert(text, 'typed'); el('message').value = ''; el('show').disabled = true; };
  el('open-phrase-list').onclick = el('rail-phrases').onclick = () => { phrasesRender(); el('phrases-dialog').showModal(); };
  el('close-phrases-dialog').onclick = () => el('phrases-dialog').close(); el('add-phrase-btn').onclick = () => editPhrase();
  el('close-editor').onclick = () => el('editor').close(); el('save-phrase').onclick = () => { const text = el('phrase-input').value; if (!validPhrase(text)) { el('phrase-error').textContent = '請輸入非空白句子。'; return; } data.phrases = changePhrases(data.phrases, editing < 0 ? 'add' : 'edit', editing, text); persist(); el('editor').close(); phrasesRender(); };
  el('delete-phrase').onclick = () => { if (editing >= 0) { data.phrases = changePhrases(data.phrases, 'delete', editing); persist(); el('editor').close(); phrasesRender(); } };
  el('start-voice').onclick = () => { if (!voice.supported) { el('home-notice').textContent = '語音辨識不可用，請使用打字。'; return; } enter({ listen: true }); };
  el('resume-conversation').onclick = () => { presentationDismissed = false; el('conversation').hidden = false; el('home').hidden = true; render(); resetIdle(); requestPresentation(); };
  el('mic-toggle').onclick = () => {
    micIntent = !micIntent;
    if (micIntent) {
      if (dictation) stopDictation(false);
      if (pauseReason === 'insert') { pauseReason = null; el('insert-cover').hidden = true; mode = insertReturn?.mode || mode; insertReturn = null; }
      if (pauseReason === 'background' || pauseReason === 'offline' || pauseReason === 'dictation' || pauseReason === 'engine-error') pauseReason = null;
      startListening(); log.record('mic-on');
    } else { if (voice.wanted) voice.stop('manual'); log.record('mic-off'); }
    render(); resetIdle();
  };
  el('insert-return').onclick = returnInsert;
  el('insert-add-phrase').onclick = () => {
    const text = el('insert-text').textContent;
    if (data.phrases.includes(text)) { setConversationNotice('這句已在常用句中。'); return; }
    if (data.phrases.length >= 200) { setConversationNotice('常用句最多 200 筆。'); return; }
    data.phrases = changePhrases(data.phrases, 'add', -1, text); persist();
    setConversationNotice('已新增至常用句。'); log.record('phrase-save', { length: Array.from(text).length });
  };
  el('mode-toggle').onclick = () => { mode = mode === 'roll' ? 'pop' : mode === 'pop' ? 'marquee' : 'roll'; data.settings.mode = mode; persist(); follow = true; rollLeftBottom = false; rollProgrammaticTop = null; if (mode === 'pop') popIndex = Math.max(0, popLayout.pages.length - 1); render(); log.record('mode-change', { mode }); };
  el('back-latest').onclick = () => { follow = true; rollLeftBottom = false; rollProgrammaticTop = null; if (mode === 'pop') popIndex = popLayout.pages.length - 1; render(); log.record('review-latest'); };
  el('marquee-view').addEventListener('scroll', () => {
    const view = el('marquee-view'), atLatest = view.scrollWidth - view.scrollLeft - view.clientWidth < 24;
    if (follow && !atLatest) { follow = false; log.record('review-enter'); }
    else if (!follow && atLatest) follow = true;
    el('back-latest').hidden = follow;
  });
  let marqueePointer = null;
  el('marquee-view').addEventListener('pointerdown', event => { marqueePointer = { id: event.pointerId, x: event.clientX }; }, { passive: true });
  el('marquee-view').addEventListener('pointermove', event => {
    if (marqueePointer?.id !== event.pointerId || !follow || Math.abs(event.clientX - marqueePointer.x) < 12) return;
    follow = false; el('back-latest').hidden = false; log.record('review-enter');
  }, { passive: true });
  el('marquee-view').addEventListener('pointerup', () => { marqueePointer = null; }, { passive: true });
  el('marquee-view').addEventListener('pointercancel', () => { marqueePointer = null; }, { passive: true });
  let rollTouchY = null;
  function enterRollReview() { if (!follow) return; follow = false; rollLeftBottom = false; renderRoll(); const area = el('roll-view'); rollProgrammaticTop = Math.max(0, area.scrollHeight - area.clientHeight); area.scrollTop = rollProgrammaticTop; el('back-latest').hidden = false; log.record('review-enter'); }
  el('roll-view').addEventListener('wheel', e => { if (follow && e.deltaY < 0) enterRollReview(); });
  el('roll-view').addEventListener('touchstart', e => { rollTouchY = e.touches[0]?.clientY ?? null; }, { passive: true });
  el('roll-view').addEventListener('touchend', e => {
    const y = e.changedTouches[0]?.clientY;
    if (rollTouchY !== null && y !== undefined) {
      if (follow && y > rollTouchY + 12) enterRollReview();
      else if (!follow && rollLeftBottom && y < rollTouchY - 12 && el('roll-view').scrollHeight - el('roll-view').scrollTop - el('roll-view').clientHeight < 30) el('back-latest').click();
    }
    rollTouchY = null;
  }, { passive: true });
  el('roll-view').onscroll = e => {
    if (rollProgrammaticTop !== null) { const programmatic = Math.abs(e.target.scrollTop - rollProgrammaticTop) < 1; rollProgrammaticTop = null; if (programmatic) return; }
    if (!follow) { const distance = Math.max(0, e.target.scrollHeight - e.target.scrollTop - e.target.clientHeight); if (distance >= 30) rollLeftBottom = true; else if (rollLeftBottom) { follow = true; rollLeftBottom = false; renderRoll(); } }
    el('back-latest').hidden = follow;
  };
  el('pop-prev').onclick = () => { if (popIndex > 0) { if (follow) { follow = false; log.record('review-enter'); } popIndex--; renderPop(); } };
  el('pop-next').onclick = () => { if (popIndex < popLayout.pages.length - 1) { popIndex++; follow = popIndex === popLayout.pages.length - 1; renderPop(); } };
  el('pop-view').addEventListener('click', event => {
    if (event.target.closest?.('button')) return;
    const rect = el('pop-view').getBoundingClientRect();
    if (event.clientX < rect.left + rect.width / 2) el('pop-prev').click(); else el('pop-next').click();
  });
  el('more-toggle').onclick = () => { el('more-panel').hidden = !el('more-panel').hidden; resetIdle(); };
  el('conversation').addEventListener('pointerdown', () => noteActivity(), { passive: true });
  el('conversation').addEventListener('wheel', () => noteActivity(), { passive: true });
  el('close-more').onclick = () => { el('more-panel').hidden = true; };
  el('restart-listening').onclick = () => { el('restart-listening').hidden = true; agingHintForOutputAt = lastSpeechOutputAt || noOutputSinceAt || sessionStartedAt; setConversationNotice('正在重新聆聽…', 2500); if (activeEngine === 'cloud') voice.restart('manual-hint'); };
  el('conversation-theme').onchange = el('theme').onchange = e => { data.settings.theme = e.target.value; persist(); setTheme(); log.record('theme-change', { theme: data.settings.theme }); };
  el('conversation-speed').onchange = e => { data.settings.speed = Number(e.target.value); persist(); log.record('speed-change', { speed: data.settings.speed }); };
  el('size').onchange = e => { data.settings.size = Number(e.target.value); persist(); setFont(); render(); };
  el('visible-lines').onchange = e => { data.settings.visibleLines = Number(e.target.value); persist(); render(); };
  el('speed').onchange = e => { data.settings.speed = Number(e.target.value); el('conversation-speed').value = e.target.value; persist(); };
  el('idle-minutes').onchange = e => { data.settings.idleMinutes = Number(e.target.value); idleAt = now(); idleExpired = false; persist(); resetIdle(); if (data.settings.idleMinutes === 0) acquireWakeLock(); else if (el('conversation').hidden) releaseWakeLock(); };
  el('test-fast-mode').checked = data.settings.testFastMode;
  el('test-fast-mode').onchange = e => { data.settings.testFastMode = e.target.checked; persist(); resetIdle(); };
  el('layout-diagnostic').onclick = async () => {
    const box = el('home').getBoundingClientRect(), safe = getComputedStyle(el('safe-area-probe')), root = document.scrollingElement;
    const elements = Object.fromEntries(['home-head','home-start','home-actions','app-version'].map(id => { const r = el(id).getBoundingClientRect(); return [id, { top: r.top, right: r.right, bottom: r.bottom, left: r.left, width: r.width, height: r.height }]; }));
    const report = JSON.stringify({ version, online: navigator.onLine, viewportHeight: globalThis.visualViewport?.height ?? globalThis.innerHeight, innerHeight: globalThis.innerHeight, scrollY: globalThis.scrollY, document: { scrollHeight: root?.scrollHeight ?? 0, clientHeight: root?.clientHeight ?? 0 }, safeArea: { top: safe.paddingTop, right: safe.paddingRight, bottom: safe.paddingBottom, left: safe.paddingLeft }, home: { top: box.top, right: box.right, bottom: box.bottom, left: box.left, width: box.width, height: box.height }, elements }, null, 2);
    const output = el('diagnostic-output'); output.value = report; output.hidden = false;
    try { await navigator.clipboard.writeText(report); el('settings-notice').textContent = '畫面量測已複製。'; } catch { el('settings-notice').textContent = '請複製下方量測內容。'; }
  };
  el('swap-rail').onclick = () => { data.settings.railSide = data.settings.railSide === 'right' ? 'left' : 'right'; persist(); render(); log.record('rail-change', { railSide: data.settings.railSide }); };
  el('orientation-toggle').onclick = () => { data.settings.orientation = data.settings.orientation === 'landscape' ? 'portrait' : 'landscape'; persist(); el('orientation-toggle').textContent = data.settings.orientation === 'landscape' ? '切換至直屏' : '切換至橫屏'; requestPresentation(true); };
  el('restore-presentation').onclick = () => { presentationDismissed = false; requestPresentation(true); };
  el('idle-cover').addEventListener('cancel', event => event.preventDefault());
  el('idle-cover').addEventListener('close', () => { if (idleCloseAllowed) idleCloseAllowed = false; else if (idleExpired) el('idle-cover').showModal(); });
  document.addEventListener('fullscreenchange', () => {
    const active = !el('conversation').hidden;
    if (!active || document.fullscreenElement) el('restore-presentation').hidden = true;
    else { presentationDismissed = true; el('restore-presentation').textContent = `點一下恢復${data.settings.orientation === 'landscape' ? '橫屏' : '直屏'}`; el('restore-presentation').hidden = false; }
  });
  el('flip-reading').onclick = () => { rotated = !rotated; el('reader').classList.toggle('rotate-reading', rotated); log.record('rotate'); };
  el('export-log').onclick = () => { const blob = new Blob([JSON.stringify(log.snapshot(), null, 2)], { type: 'application/json' }); const url = URL.createObjectURL(blob); const link = document.createElement('a'); link.href = url; link.download = `ting-display-log-${new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z')}.json`; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); };
  el('end-dialog-open').onclick = () => el('end-dialog').showModal(); el('keep-dialog').onclick = () => el('end-dialog').close();
  el('confirm-end').onclick = () => { voice.stop('end'); micIntent = false; pauseReason = null; conversation.clear(); insertReturn = null; el('end-dialog').close(); el('insert-cover').hidden = true; el('more-panel').hidden = true; setConversationNotice(''); for (const id of ['typing-dialog','phrases-dialog','editor']) if (el(id).open) el(id).close(); el('conversation').hidden = true; el('home').hidden = false; el('resume-conversation').hidden = true; presentationDismissed = false; follow = true; rollLeftBottom = false; rollProgrammaticTop = null; el('restore-presentation').hidden = true; log.record('conversation-end'); if (history.state?.conversation) history.back(); try { document.exitFullscreen?.().catch?.(() => {}); screen.orientation?.unlock?.(); } catch {} if (data.settings.idleMinutes !== 0) releaseWakeLock(); resetIdle(); };
  function closeIdleCover() { idleCloseAllowed = true; el('idle-cover').close(); }
  el('idle-continue').onclick = () => {
    closeIdleCover(); idleExpired = false; idleAt = now(); pauseReason = null;
    if (!idleReturnHasConversation) { resetIdle(); acquireWakeLock(); return; }
    micIntent = false; render(); log.record('idle-resume'); resetIdle();
    if (!el('conversation').hidden) { if (!presentationDismissed) requestPresentation(); else acquireWakeLock(); }
    else acquireWakeLock();
  };
  el('idle-new').onclick = () => {
    closeIdleCover(); idleExpired = false; idleAt = now();
    conversation.clear(); follow = true; rollLeftBottom = false; insertReturn = null; micIntent = false; pauseReason = null;
    for (const id of ['settings', 'typing-dialog', 'phrases-dialog', 'editor', 'end-dialog']) if (el(id).open) el(id).close();
    el('more-panel').hidden = true; el('insert-cover').hidden = true; el('conversation').hidden = true; el('home').hidden = false; el('resume-conversation').hidden = true;
    presentationDismissed = false; el('restore-presentation').hidden = true;
    try { document.exitFullscreen?.().catch?.(() => {}); screen.orientation?.unlock?.(); } catch {}
    releaseWakeLock(); log.record('conversation-end'); render(); resetIdle();
  };
  el('check-update').onclick = async () => { const note = el('settings-notice'); if (!activeRegistration) { note.textContent = '目前無法檢查更新。'; return; } try { await activeRegistration.update(); note.textContent = '檢查完成。'; } catch { note.textContent = '檢查更新失敗。'; } };
  el('update-app').onclick = () => { if (conversation.segments.length) { log.record('app-update-blocked'); const message = '這段對話尚未結束，更新會清除內容。請先繼續或結束對話。'; if (el('conversation').hidden) el('home-notice').textContent = message; else setConversationNotice(message, 6000); return; } if (waitingWorker) { updateRequested = true; waitingWorker.postMessage({ type: 'ACTIVATE_UPDATE' }); } else location.reload(); };
  window.addEventListener('offline', () => {
    el('home-notice').textContent = activeEngine === 'tinyasr' ? '目前離線；TinyASR 可繼續本機辨識。' : '目前離線，正在檢查離線引擎。';
    if (micIntent && activeEngine === 'cloud') { voice.stop('offline'); pauseReason = 'offline'; fallbackFromCloud(); }
    renderState();
  });
  window.addEventListener('online', () => {
    if (activeEngine === 'tinyasr' || fallbackActive) { if (el('home-notice').textContent.includes('目前離線')) el('home-notice').textContent = ''; return; }
    el('home-notice').textContent = '';
    if (pauseReason === 'offline') waitForNetwork();
  });
  window.addEventListener('pagehide', () => { if (micIntent) { pauseReason = 'background'; if (voice.wanted) voice.stop('background'); } });
  window.addEventListener('pageshow', () => { if (checkIdleExpiry()) return; if (pauseReason === 'background') { pauseReason = null; startListening(); } if (!el('conversation').hidden && !presentationDismissed) requestPresentation(); else acquireWakeLock(); });
  window.addEventListener('resize', () => { render(); });
  window.addEventListener('popstate', () => {
    if (idleCoverOpen()) { history.pushState(history.state || {}, ''); return; }
    if (el('conversation').hidden) return;
    const dialog = ['end-dialog', 'editor', 'phrases-dialog', 'typing-dialog'].map(el).find(node => node.open);
    if (!el('more-panel').hidden || dialog) {
      el('more-panel').hidden = true; dialog?.close(); history.pushState({ conversation: true }, ''); return;
    }
    if (document.fullscreenElement) { presentationDismissed = true; el('restore-presentation').textContent = `點一下恢復${data.settings.orientation === 'landscape' ? '橫屏' : '直屏'}`; el('restore-presentation').hidden = false; try { document.exitFullscreen?.().catch?.(() => {}); screen.orientation?.unlock?.(); } catch {} history.pushState({ conversation: true }, ''); return; }
    micIntent = false; pauseReason = null; if (voice.wanted) voice.stop('manual');
    el('conversation').hidden = true; el('home').hidden = false;
    setConversationNotice('');
    if (conversation.segments.length) el('resume-conversation').hidden = false;
    try { document.exitFullscreen?.().catch?.(() => {}); screen.orientation?.unlock?.(); } catch {} if (data.settings.idleMinutes !== 0) releaseWakeLock();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && micIntent && pauseReason !== 'insert' && pauseReason !== 'dictation') { pauseReason = 'background'; if (voice.wanted) voice.stop('background'); }
    else if (!document.hidden) { if (checkIdleExpiry()) return; acquireWakeLock(); if (pauseReason === 'background') { pauseReason = null; startListening(); } if (!el('conversation').hidden && !presentationDismissed) requestPresentation(); }
  });
  document.addEventListener('pointerdown', () => noteActivity(), { capture: true, passive: true });
  document.addEventListener('touchstart', () => noteActivity(), { capture: true, passive: true });
  document.addEventListener('wheel', () => noteActivity(), { capture: true, passive: true });
  document.addEventListener('input', () => noteActivity(), { capture: true });
  document.addEventListener('keydown', e => { if (idleCoverOpen()) { if (e.key === 'Escape') e.preventDefault(); return; } noteActivity(); if (e.key === 'Escape') { if (el('more-panel').hidden === false) el('more-panel').hidden = true; } if (mode === 'pop' && e.key === 'ArrowLeft') el('pop-prev').click(); if (mode === 'pop' && e.key === 'ArrowRight') el('pop-next').click(); });
  el('app-version').textContent = '版本 ' + version; el('settings-version').textContent = '版本 ' + version;
  el('theme').value = data.settings.theme; el('speed').value = String(data.settings.speed); el('conversation-speed').value = String(data.settings.speed); el('idle-minutes').value = String(data.settings.idleMinutes); el('visible-lines').value = String(data.settings.visibleLines); el('orientation-toggle').textContent = data.settings.orientation === 'landscape' ? '切換至直屏' : '切換至橫屏';
  el('speech-engine').value = data.settings.engine;
  if (navigator.onLine === false) el('home-notice').textContent = data.settings.engine === 'tinyasr' ? '目前離線；TinyASR 可在模型已下載時本機辨識。' : '目前離線；可在設定選擇 TinyASR 離線辨識。';
  setTheme(); setFont(); renderState(); resetIdle(); if (data.settings.idleMinutes === 0) acquireWakeLock();
  navigator.serviceWorker?.addEventListener('controllerchange', () => { if (updateRequested && !updateReloading) { updateReloading = true; location.reload(); } });
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || ['localhost','127.0.0.1'].includes(location.hostname))) navigator.serviceWorker.register('./sw.js').then(reg => { activeRegistration = reg; waitingWorker = reg.waiting; el('update-app').hidden = !waitingWorker; reg.addEventListener('updatefound', () => { const worker = reg.installing; worker?.addEventListener('statechange', () => { if (worker.state === 'installed' && navigator.serviceWorker.controller) { waitingWorker = worker; el('update-app').hidden = false; } }); }); }).catch(() => {});
})();
