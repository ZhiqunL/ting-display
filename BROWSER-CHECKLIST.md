# v1.6.4–1.6.5 browser verification checklist

Run from a local HTTPS or localhost server after clearing the old service-worker cache. These checks use a real browser and real scroll/layout events; mock DOM checks do not replace them.

## Roll-up review

1. Start a conversation with enough accumulated text to overflow the reader. Repeat at the smallest and largest font sizes (4 and 10).
2. Swipe down to enter history. Confirm it remains near the latest text and `review-enter` is logged once.
3. Move at least 30 CSS pixels away from the bottom, then scroll back within 30 pixels. Confirm follow resumes. Repeat entering and exiting.
4. With less than 30 pixels of scroll range, confirm only “回到最新” exits review.

## Offline startup

1. Load once online so the PWA is cached. Enable airplane mode and cold-launch/reload it.
2. Confirm the home notice appears, speech recognition does not start before the user asks, and the LOG records the startup `navigator.onLine` value without any transcript content.
3. Reconnect. Confirm no recognition starts without a live mic intent.

## Home viewport

1. Check 360×780 and short landscape viewports (including 880×360 and 780×320), with normal system font scale.
2. Run “複製畫面量測”. Compare `document.scrollHeight` and `document.clientHeight`, safe-area values, `home-start`, `home-actions`, and `app-version` rectangles.
3. Confirm the version remains visible. If user font scaling makes the page taller, scrolling is allowed and controls must not be clipped. Pull-to-refresh remains enabled.

## Idle dim

1. Pause listening and wait for the configured dim timeout. Confirm the dark translucent layer covers the reader, including an active insert page.
2. Tap once. Confirm pointerdown leaves the layer visible until click; only the layer clears, and the insert-return or other control underneath is not activated.
3. Confirm listening and offline/reconnect waiting do not dim. Confirm insert-return restarts the idle timer from that interaction.

## Fullscreen restore

1. Deny fullscreen/orientation once. Confirm the dedicated “點一下恢復橫屏” button remains visible.
2. Tap unrelated conversation controls; confirm they do not retry fullscreen. Tap the dedicated button; confirm successful fullscreen and orientation lock hide it.
3. Exit fullscreen externally and confirm `fullscreenchange` restores the prompt without automatic re-entry. End the conversation and start another; confirm dismissal state was cleared.
