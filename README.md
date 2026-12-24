# 每日產業投資報告

每天早上更新的繁體中文財經報告網頁（PWA），涵蓋全球與台灣產業，並送出無聲推播。

| 台灣時間 | 做什麼 | 在哪裡執行 |
|---|---|---|
| 06:17 | 抓市場數據與新聞標題 | GitHub Actions |
| 約 07:10 | 寫產業分析（見 `content/撰寫說明.md`） | Claude 排程 |
| 分析推送後 | 更新網站、送出推播 | GitHub Actions |
| 08:37 | 如果沒有分析，改發市場數據快報 | GitHub Actions |

GitHub 的定時工作可能延遲。

## 設定

1. 專案設為公開，Settings → Pages → Source 選 GitHub Actions。
2. Settings → Secrets and variables → Actions 新增 `VAPID_PRIVATE_KEY` 與 `PUSH_SUBSCRIPTIONS`（訂閱碼，一行一台裝置）。
3. 手機打開網站，在「推播設定」取得訂閱碼。

市場數據來自證交所、櫃買中心與 Yahoo Finance（非官方介面，可能變動）。內容不構成投資建議。
