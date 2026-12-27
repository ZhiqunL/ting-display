/* 三模式投影模塊。
 * 職責：把同一份句段資料轉成 roll-up、pop-on 與跑馬燈投影。
 * 輸入：含 ID、來源、狀態、時間與文字的句段，以及展示尺寸。
 * 輸出：有穩定句段 ID／字位錨點的純資料。注意投影不改寫對話歷史。
 */
(() => {
  const punctuation = /[。！？.!?]/u;
  const clause = /[，、；,;:：]/u;
  const whitespace = /\s/u;

  function projectRollup(segments) {
    const latestId = [...segments].reverse().find(item => item.type === 'segment')?.id ?? null;
    return segments.map(item => ({ ...item, latest: item.id === latestId }));
  }

  function projectMarquee(segments) {
    const latestId = [...segments].reverse().find(item => item.type === 'segment')?.id ?? null;
    return segments.map(item => ({ ...item, latest: item.id === latestId }));
  }

  function wrapSegment(segment, columns) {
    if (segment.type === 'marker') return [{ ...segment, offset: 0, endOffset: 0 }];
    const chars = Array.from(segment.text);
    if (!chars.length) return [];
    const width = Math.max(1, Math.floor(columns));
    const lines = [];
    for (let start = 0; start < chars.length;) {
      let end = Math.min(chars.length, start + width);
      if (end < chars.length) {
        let preferred = -1;
        for (let i = end - 1; i >= start; i--) if (punctuation.test(chars[i])) { preferred = i + 1; break; }
        if (preferred < 0) {
          for (let i = end - 1; i >= start; i--) if (clause.test(chars[i])) { preferred = i + 1; break; }
        }
        if (preferred < 0) {
          for (let i = end - 1; i >= start; i--) if (whitespace.test(chars[i])) { preferred = i + 1; break; }
        }
        if (preferred > start) end = preferred;
      }
      lines.push({ ...segment, offset: start, endOffset: end, text: chars.slice(start, end).join('') });
      start = end;
    }
    return lines;
  }

  function layoutPopOn(segments, { width, height, font, lineHeight = 1.28, padding = 24 } = {}) {
    const columns = Math.max(1, Math.floor((width - padding * 2) / Math.max(1, font)));
    const rows = Math.max(1, Math.floor((height - padding * 2) / (Math.max(1, font) * lineHeight)));
    const capacity = columns * rows, pages = [];
    let lines = [], used = 0;
    const finish = () => {
      if (!lines.length) return;
      const previous = pages.at(-1);
      pages.push({
        index: pages.length,
        lines,
        context: previous?.lines.at(-1) ? { ...previous.lines.at(-1) } : null,
        startAnchor: { segmentId: lines[0].id, offset: lines[0].offset },
        endAnchor: { segmentId: lines.at(-1).id, offset: lines.at(-1).endOffset }
      });
      lines = []; used = 0;
    };
    for (const segment of segments) {
      const wrapped = wrapSegment(segment, columns);
      if (!wrapped.length) continue;
      if (wrapped.length <= rows && used && used + wrapped.length > capacity) finish();
      for (const line of wrapped) {
        if (used >= capacity) finish();
        lines.push(line); used++;
      }
    }
    finish();
    return { columns, rows, capacity, pages };
  }

  function pageAtAnchor(pages, anchor) {
    if (!pages.length) return -1;
    if (!anchor) return pages.length - 1;
    const exact = pages.findIndex(page => page.lines.some(line =>
      line.id === anchor.segmentId && line.offset <= anchor.offset &&
      (anchor.offset < line.endOffset || line.offset === line.endOffset)));
    if (exact >= 0) return exact;
    const later = pages.findIndex(page => page.lines.some(line => line.id >= anchor.segmentId));
    return later >= 0 ? later : pages.length - 1;
  }

  globalThis.DisplayModes = Object.freeze({ projectRollup, projectMarquee, wrapSegment, layoutPopOn, pageAtAnchor });
})();
