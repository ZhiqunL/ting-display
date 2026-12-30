# 測試報告

版本 1.6.5，2026-12-30

## 自動測試

執行 `npm test`，46 項測試通過。涵蓋場次事件、辨識錯誤退避與看門狗、roll-up 回看離底門檻、pop-on 2／3／4 行、一句一頁、插播降亮與遮罩 pointerdown/click 不穿透、恢復橫屏專用按鈕、LOG 白名單與啟動連線狀態、設定遷移。`?test=1` 可注入假辨識器到正式 controller。

`node --check app.js speech.js sw.js` 與 `git diff --check` 通過。

## 真瀏覽器／真機驗收

此 Codex 執行環境沒有可用瀏覽器；不以 mock 測試宣稱真瀏覽器通過。顧問複審安排 headless Chromium 驗收，Android PWA 冷啟動／飛航、下拉重整與方向鎖仍待真機。步驟見 `BROWSER-CHECKLIST.md`。

未推送、未打包 release。
