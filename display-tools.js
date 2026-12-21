/* 展示互動模塊。輸入為時間、座標與畫面尺寸，輸出供畫面套用的狀態。 */
(() => {
  const HINT_LIMIT = 5, DIM_MS = 180000, RELEASE_MS = 300000, BUBBLE_SIZE = 56;
  function idleStage(elapsed, mode, enabled) {
    if (!enabled || elapsed < DIM_MS) return 'bright';
    return mode !== 'marquee' && elapsed >= RELEASE_MS ? 'release' : 'dim';
  }
  function bubblePosition(width, height, side = 'right', fraction = .65, navTop = null) {
    const radius = BUBBLE_SIZE / 2, margin = 8;
    const min = radius + margin, max = Math.max(min, height - min);
    let y = Math.max(min, Math.min(max, height * (Number.isFinite(fraction) ? fraction : .65)));
    if (Number.isFinite(navTop) && y + radius + margin > navTop) y = Math.max(min, navTop - radius - margin);
    const edge = side === 'left' ? 'left' : 'right';
    return { x: edge === 'left' ? min : Math.max(min, width - min), y, side: edge, fraction: y / Math.max(1, height) };
  }
  function stagePoint(event, rect, rotated) {
    return rotated ? { x: event.clientY - rect.top, y: rect.right - event.clientX }
      : { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }
  function isDrag(start, point) { return Math.hypot(point.x - start.x, point.y - start.y) >= 8; }
  globalThis.DisplayTools = Object.freeze({ HINT_LIMIT, DIM_MS, RELEASE_MS, BUBBLE_SIZE, idleStage, bubblePosition, stagePoint, isDrag });
})();
