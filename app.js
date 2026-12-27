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
  const { loadData, saveData, changePhrases, validPhrase, FONT_LEVELS } = globalThis.DisplayCore;
  const version = globalThis.APP_VERSION || '1.6.0';
  const testRecognition = new URLSearchParams(globalThis.location?.search || '').has('test') ? globalThis.__TING_TEST_RECOGNITION__ : null;
  const Recognition = testRecognition || globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition || null;
  let storage;
  try { storage = globalThis.localStorage; storage.getItem('ting-display-v1'); }
  catch { const memory = new Map(); storage = { getItem: k => memory.get(k) ?? null, setItem: (k, v) => memory.set(k, v) }; }
  let data = loadData(storage), conversation = createConversation();
  let log = globalThis.ActivityLogTools.createActivityLog({ storage });
  let mode = data.settings.mode, micIntent = false, listening = false, follow = true;
  let popLayout = { pages: [] }, popIndex = -1, popAnchor = null, popTimer = 0;
  let insertReturn = null, editing = -1, idleTimer = 0, hardIdleTimer = 0, idleAt = 0, rotated = false;
  let dictation = null, dictationRestore = false;
  let marqueeFrame = 0, marqueeTime = 0, activeRegistration = null, waitingWorker = null;
  const fontPx = { 10: 32, 8: 40, 6: 50, 5: 64, 4: 80 };
  const now = () => Date.now();
  const voice = globalThis.SpeechTools.createSpeechController({ Recognition,
    onSessionStart(id, info) {
      conversation.beginSession(id);
      if (info.previousEndReason === 'restart' && info.gapMs >= 2000) addInterruption(info.gapMs);
      log.record('speech-start', { sessionId: id }); render();
    },
    onResult(finals, interim, id) { conversation.updateSpeech(id, finals, interim); resetIdle(); render(); },
    onSessionEnd({ sessionId, reason }) {
      conversation.endSession(sessionId, { reason });
      log.record('speech-end', { sessionId });
      if (['background', 'offline', 'error'].includes(reason)) addInterruption();
      render();
    },
    onStatus(value) { listening = value; renderState(); },
    onError(message) { micIntent = false; el('conversation-notice').textContent = message; el('home-notice').textContent = message; log.record('speech-error'); renderState(); }
  });

  function persist() { try { saveData(storage, data); } catch { el('home-notice').textContent = '設定無法儲存。'; } }
  function setTheme() { document.body.classList.toggle('dark', data.settings.theme === 'dark'); el('conversation-theme').value = data.settings.theme; el('theme').value = data.settings.theme; }
  function setFont() {
    document.documentElement.style.setProperty('--font-size', fontPx[data.settings.size] + 'px');
    const area = el('font-controls'); area.replaceChildren();
    FONT_LEVELS.forEach((size, i) => { const b = document.createElement('button'); b.textContent = ['最大','大','中','小','最小'][i]; b.setAttribute('aria-pressed', String(data.settings.size === size)); b.onclick = () => { data.settings.size = size; persist(); setFont(); render(); log.record('font-change', { size }); }; area.append(b); });
  }
  function resetIdle() {
    clearTimeout(idleTimer); clearTimeout(hardIdleTimer); idleAt = now();
    el('reader').classList.remove('idle-dim');
    if (!micIntent && !el('conversation').hidden) {
      if (data.settings.idleMinutes) idleTimer = setTimeout(() => el('reader').classList.add('idle-dim'), data.settings.idleMinutes * 60000);
      hardIdleTimer = setTimeout(() => { el('idle-cover').hidden = false; log.record('idle-cover'); }, 30 * 60000);
    }
  }
  function addInterruption(gapMs = 0) { conversation.addInterruption(); log.record('interruption-marker', { elapsedMs: gapMs }); render(); }
  function renderState() {
    el('listening-state').classList.toggle('is-listening', listening && micIntent);
    el('listening-label').textContent = listening && micIntent ? '正在聆聽' : '已暫停';
    el('mic-label').textContent = micIntent ? '暫停聆聽' : '開始聆聽';
    el('mic-toggle').setAttribute('aria-pressed', String(micIntent));
    el('start-voice-label').textContent = Recognition ? '開始講話' : '語音辨識不可用，改用打字';
  }
  function appendItem(item, parent, className) {
    const node = document.createElement('div'); node.className = className;
    node.dataset.segmentId = item.id; node.dataset.offset = item.offset || 0; node.textContent = item.text;
    parent.append(node); return node;
  }
  function renderRoll() {
    const area = el('roll-view'), oldTop = area.scrollTop, wasBottom = area.scrollHeight - area.scrollTop - area.clientHeight < 30;
    area.replaceChildren(); const list = projectRollup(conversation.segments);
    list.forEach(item => appendItem(item, area, 'segment-block ' + (item.type === 'marker' ? 'marker' : item.latest ? 'latest' : 'old') + ' ' + item.status + (item.source === 'typed' || item.source === 'phrase' ? ' inserted' : '')));
    if (follow && wasBottom) area.scrollTop = area.scrollHeight; else area.scrollTop = oldTop;
  }
  function renderPop() {
    const body = el('pop-body'), box = body.getBoundingClientRect();
    popLayout = layoutPopOn(conversation.segments, { width: box.width || el('reader').clientWidth, height: box.height || el('reader').clientHeight, font: fontPx[data.settings.size] });
    if (!popLayout.pages.length) { popIndex = -1; body.replaceChildren(); el('pop-context').hidden = true; el('pop-page-number').textContent = ''; return; }
    if (follow && popIndex < 0) popIndex = 0;
    if (follow && popIndex >= 0 && popIndex < popLayout.pages.length - 1 && !popTimer) {
      popTimer = setTimeout(() => { popTimer = 0; if (follow && popIndex < popLayout.pages.length - 1) { popIndex++; renderPop(); log.record('pop-page', { pageIndex: popIndex }); } }, 1500);
    }
    else { const relocated = pageAtAnchor(popLayout.pages, popAnchor); if (relocated >= 0) popIndex = relocated; }
    popIndex = Math.max(0, Math.min(popLayout.pages.length - 1, popIndex));
    const page = popLayout.pages[popIndex]; body.replaceChildren();
    page.lines.forEach(line => appendItem(line, body, 'pop-line ' + line.status));
    const context = el('pop-context'); context.hidden = !page.context; context.textContent = page.context?.text || '';
    el('pop-page-number').textContent = `${popIndex + 1} / ${popLayout.pages.length}`;
    el('pop-prev').disabled = popIndex === 0; el('pop-next').disabled = popIndex >= popLayout.pages.length - 1;
    popAnchor = page.startAnchor;
  }
  function renderMarquee() {
    const track = el('marquee-track'), before = el('marquee-view').scrollLeft;
    track.replaceChildren(); projectMarquee(conversation.segments).forEach(item => {
      const node = document.createElement('span'); node.className = 'marquee-item ' + (item.type === 'marker' ? 'marker' : item.latest ? 'latest' : 'old') + ' ' + item.status; node.textContent = item.text; track.append(node);
    });
    if (!follow) el('marquee-view').scrollLeft = before; else el('marquee-view').scrollLeft = track.scrollWidth;
    if (micIntent && !marqueeFrame) marqueeFrame = requestAnimationFrame(animateMarquee);
  }
  function animateMarquee(time) {
    marqueeFrame = 0;
    if (!micIntent || mode !== 'marquee' || !el('insert-cover').hidden) return;
    const dt = marqueeTime ? Math.min(.1, (time - marqueeTime) / 1000) : 0; marqueeTime = time;
    const view = el('marquee-view'); view.scrollLeft += dt * fontPx[data.settings.size] * data.settings.speed;
    marqueeFrame = requestAnimationFrame(animateMarquee);
  }
  function render() {
    el('roll-view').hidden = mode !== 'roll'; el('pop-view').hidden = mode !== 'pop'; el('marquee-view').hidden = mode !== 'marquee';
    el('mode-label').textContent = mode === 'roll' ? '連續' : mode === 'pop' ? '整頁' : '跑馬';
    el('conversation').classList.toggle('rail-left', data.settings.railSide === 'left');
    el('more-panel').classList.toggle('rail-left', data.settings.railSide === 'left');
    renderRoll(); renderPop(); renderMarquee(); renderState();
    el('back-latest').hidden = follow;
  }
  function enter({ listen = false, phrase = null } = {}) {
    el('home').hidden = true; el('conversation').hidden = false;
    if (!history.state?.conversation) history.pushState({ conversation: true }, '');
    log.record('conversation-start', { mode });
    if (listen && voice.supported) { micIntent = true; voice.start(); log.record('mic-on'); }
    render(); resetIdle();
    if (phrase) insert(phrase, 'phrase');
    try { screen.orientation?.lock?.('landscape')?.catch?.(() => {}); } catch {}
  }
  function insert(text, source) {
    if (!text?.trim()) return;
    if (!el('conversation').hidden && !insertReturn) {
      insertReturn = { mode, micIntent };
      if (micIntent) { micIntent = false; voice.stop('insert'); }
    }
    conversation.insert(text, source); mode = 'pop';
    el('insert-text').textContent = text.trim(); el('insert-paused').textContent = insertReturn?.micIntent ? '已暫停聆聽' : '對話尚未開始聆聽';
    el('insert-return').textContent = insertReturn?.micIntent ? '繼續聆聽' : '返回';
    el('insert-cover').hidden = false; render(); log.record(source === 'phrase' ? 'insert-phrase' : 'insert-typed', { length: Array.from(text).length, source }); resetIdle();
  }
  function returnInsert() {
    el('insert-cover').hidden = true;
    if (insertReturn) { mode = insertReturn.mode; micIntent = insertReturn.micIntent; insertReturn = null; if (micIntent) voice.start(); }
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
  el('open-typing').onclick = showTyping; el('rail-typing').onclick = showTyping;
  function stopDictation(restore = true) {
    const active = dictation; dictation = null;
    if (active) { active.onresult = null; active.onerror = null; active.onend = null; try { active.abort(); } catch {} }
    el('type-dictate').textContent = '🎤 聽寫填入';
    if (restore && dictationRestore && !el('conversation').hidden) { micIntent = true; voice.start(); renderState(); }
    dictationRestore = false;
  }
  el('close-typing').onclick = () => { stopDictation(); el('typing-dialog').close(); };
  el('typing-dialog').addEventListener('close', () => stopDictation());
  el('type-dictate').onclick = () => {
    if (dictation) { stopDictation(); return; }
    if (!voice.supported) { el('typing-help').textContent = '此環境不支援語音辨識，請直接輸入文字。'; return; }
    dictationRestore = micIntent;
    if (micIntent) { micIntent = false; voice.stop('dictation'); }
    const rec = new Recognition(); dictation = rec; rec.lang = 'zh-TW'; rec.continuous = false; rec.interimResults = true;
    el('type-dictate').textContent = '■ 停止聽寫';
    rec.onresult = event => { let text = ''; for (let i = 0; i < event.results.length; i++) text += event.results[i]?.[0]?.transcript || ''; el('message').value = text; el('show').disabled = !text.trim(); };
    rec.onerror = () => { el('typing-help').textContent = '語音辨識失敗，請改用打字。'; stopDictation(); };
    rec.onend = () => { if (dictation === rec) stopDictation(); };
    try { rec.start(); } catch { stopDictation(); el('typing-help').textContent = '無法啟動語音辨識，請改用打字。'; }
  };
  el('message').oninput = () => { el('show').disabled = !el('message').value.trim(); };
  el('show').onclick = () => { const text = el('message').value.trim(); el('typing-dialog').close(); if (el('conversation').hidden) enter(); insert(text, 'typed'); el('message').value = ''; el('show').disabled = true; };
  el('open-phrase-list').onclick = el('rail-phrases').onclick = () => { phrasesRender(); el('phrases-dialog').showModal(); };
  el('close-phrases-dialog').onclick = () => el('phrases-dialog').close(); el('add-phrase-btn').onclick = () => editPhrase();
  el('close-editor').onclick = () => el('editor').close(); el('save-phrase').onclick = () => { const text = el('phrase-input').value; if (!validPhrase(text)) { el('phrase-error').textContent = '請輸入非空白句子。'; return; } data.phrases = changePhrases(data.phrases, editing < 0 ? 'add' : 'edit', editing, text); persist(); el('editor').close(); phrasesRender(); };
  el('delete-phrase').onclick = () => { if (editing >= 0) { data.phrases = changePhrases(data.phrases, 'delete', editing); persist(); el('editor').close(); phrasesRender(); } };
  el('start-voice').onclick = () => { if (!voice.supported) { el('home-notice').textContent = '語音辨識不可用，請使用打字。'; return; } enter({ listen: true }); };
  el('resume-conversation').onclick = () => { el('conversation').hidden = false; el('home').hidden = true; render(); resetIdle(); };
  el('mic-toggle').onclick = () => { micIntent = !micIntent; if (micIntent) { voice.start(); log.record('mic-on'); } else { voice.stop('manual'); log.record('mic-off'); } render(); resetIdle(); };
  el('insert-return').onclick = returnInsert;
  el('mode-toggle').onclick = () => { mode = mode === 'roll' ? 'pop' : mode === 'pop' ? 'marquee' : 'roll'; data.settings.mode = mode; persist(); follow = true; render(); log.record('mode-change', { mode }); };
  el('back-latest').onclick = () => { follow = true; if (mode === 'pop') popIndex = popLayout.pages.length - 1; render(); log.record('review-latest'); };
  el('roll-view').onscroll = e => { follow = e.target.scrollHeight - e.target.scrollTop - e.target.clientHeight < 30; el('back-latest').hidden = follow; if (!follow) log.record('review-enter'); };
  el('pop-prev').onclick = () => { if (popIndex > 0) { follow = false; popIndex--; renderPop(); log.record('pop-page', { pageIndex: popIndex }); } };
  el('pop-next').onclick = () => { if (popIndex < popLayout.pages.length - 1) { popIndex++; follow = popIndex === popLayout.pages.length - 1; renderPop(); log.record('pop-page', { pageIndex: popIndex }); } };
  el('pop-view').addEventListener('click', event => {
    if (event.target.closest?.('button')) return;
    const rect = el('pop-view').getBoundingClientRect();
    if (event.clientX < rect.left + rect.width / 2) el('pop-prev').click(); else el('pop-next').click();
  });
  el('more-toggle').onclick = () => { el('more-panel').hidden = !el('more-panel').hidden; resetIdle(); };
  el('close-more').onclick = () => { el('more-panel').hidden = true; };
  el('conversation-theme').onchange = el('theme').onchange = e => { data.settings.theme = e.target.value; persist(); setTheme(); log.record('theme-change', { theme: data.settings.theme }); };
  el('conversation-speed').onchange = e => { data.settings.speed = Number(e.target.value); persist(); log.record('speed-change', { speed: data.settings.speed }); };
  el('size').onchange = e => { data.settings.size = Number(e.target.value); persist(); setFont(); render(); };
  el('speed').onchange = e => { data.settings.speed = Number(e.target.value); el('conversation-speed').value = e.target.value; persist(); };
  el('idle-minutes').onchange = e => { data.settings.idleMinutes = Number(e.target.value); persist(); resetIdle(); };
  el('swap-rail').onclick = () => { data.settings.railSide = data.settings.railSide === 'right' ? 'left' : 'right'; persist(); render(); log.record('rail-change', { railSide: data.settings.railSide }); };
  el('flip-reading').onclick = () => { rotated = !rotated; el('reader').classList.toggle('rotate-reading', rotated); log.record('rotate'); };
  el('export-log').onclick = () => { const blob = new Blob([JSON.stringify(log.snapshot(), null, 2)], { type: 'application/json' }); const url = URL.createObjectURL(blob); const link = document.createElement('a'); link.href = url; link.download = 'ting-display-log.json'; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); };
  el('end-dialog-open').onclick = () => el('end-dialog').showModal(); el('keep-dialog').onclick = () => el('end-dialog').close();
  el('confirm-end').onclick = () => { voice.stop('end'); micIntent = false; conversation.clear(); insertReturn = null; el('end-dialog').close(); el('insert-cover').hidden = true; el('conversation').hidden = true; el('home').hidden = false; el('resume-conversation').hidden = true; log.record('conversation-end'); if (history.state?.conversation) history.back(); resetIdle(); };
  el('idle-continue').onclick = () => { el('idle-cover').hidden = true; log.record('idle-resume'); resetIdle(); };
  el('idle-new').onclick = () => { conversation.clear(); el('idle-cover').hidden = true; micIntent = false; render(); resetIdle(); };
  el('check-update').onclick = async () => { const note = el('settings-notice'); if (!activeRegistration) { note.textContent = '目前無法檢查更新。'; return; } try { await activeRegistration.update(); note.textContent = '檢查完成。'; } catch { note.textContent = '檢查更新失敗。'; } };
  el('update-app').onclick = () => { if (conversation.segments.length) { log.record('app-update-blocked'); el('conversation-notice').textContent = '對話期間不會重新載入。'; return; } if (waitingWorker) waitingWorker.postMessage({ type: 'ACTIVATE_UPDATE' }); else location.reload(); };
  window.addEventListener('offline', () => { if (micIntent) { micIntent = false; voice.stop('offline'); } el('home-notice').textContent = '目前離線，請改用打字。'; });
  window.addEventListener('pagehide', () => { if (micIntent) { micIntent = false; voice.stop('background'); } });
  window.addEventListener('resize', () => { render(); });
  window.addEventListener('popstate', () => { if (!el('conversation').hidden) { if (micIntent) { micIntent = false; voice.stop('background'); } el('conversation').hidden = true; el('home').hidden = false; if (conversation.segments.length) el('resume-conversation').hidden = false; } });
  document.addEventListener('visibilitychange', () => { if (document.hidden && micIntent) { micIntent = false; voice.stop('background'); } });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') { if (el('more-panel').hidden === false) el('more-panel').hidden = true; resetIdle(); } if (mode === 'pop' && e.key === 'ArrowLeft') el('pop-prev').click(); if (mode === 'pop' && e.key === 'ArrowRight') el('pop-next').click(); });
  el('app-version').textContent = '版本 ' + version; el('settings-version').textContent = '版本 ' + version;
  el('theme').value = data.settings.theme; el('speed').value = String(data.settings.speed); el('conversation-speed').value = String(data.settings.speed); el('idle-minutes').value = String(data.settings.idleMinutes);
  setTheme(); setFont(); renderState(); resetIdle();
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || ['localhost','127.0.0.1'].includes(location.hostname))) navigator.serviceWorker.register('./sw.js').then(reg => { activeRegistration = reg; waitingWorker = reg.waiting; el('update-app').hidden = !waitingWorker; reg.addEventListener('updatefound', () => { const worker = reg.installing; worker?.addEventListener('statechange', () => { if (worker.state === 'installed' && navigator.serviceWorker.controller) { waitingWorker = worker; el('update-app').hidden = false; } }); }); }).catch(() => {});
})();
