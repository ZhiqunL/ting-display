/* 展示操作的時間與座標計算。 */
(() => {
  function idleStage(elapsed, mode, minutes) {
    if (!minutes || elapsed < minutes * 60000) return 'bright';
    return mode !== 'marquee' && elapsed >= minutes * 60000 + 120000 ? 'release' : 'dim';
  }
  function stagePoint(event, rect, rotated) {
    return rotated ? { x: event.clientY - rect.top, y: rect.right - event.clientX }
      : { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }
  function isDrag(start, point) { return Math.hypot(point.x - start.x, point.y - start.y) >= 8; }
  globalThis.DisplayTools = Object.freeze({ idleStage, stagePoint, isDrag });
})();
