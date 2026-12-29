# Everbiu BG 約戰交流區 — Railway 雲端託管 WhatsApp 群組 Bot

這套專案專為 **Railway** 24 小時常駐雲端託管最佳化，內建 **網頁清晰 QR Code 掃碼後台（`/admin`）**、**單一 Volume 持久化憑證**，並支援直接與你部署於 **Cloudflare Workers + D1** 的預約網頁雙向即時同步。

---

## 檔案結構

```text
everbiu-bg-bot/
├── Dockerfile              # Railway 容器建置檔（Node.js 22 穩定環境）
├── railway.json            # Railway 部署設定（單一實例、自動重啟、/health 健康檢查）
├── package.json            # 套件與啟動指令
├── .env.example            # Railway 環境變數範本
├── .dockerignore
├── .gitignore
├── src/
│   ├── index.js            # 主程式（自動偵測 Railway Volume 與優雅關機）
│   ├── whatsappBot.js      # Baileys WhatsApp 群組連線、SVG QR Code 與重連管理
│   ├── botEngine.js        # WhatsApp 群組指令解析與格式化引擎
│   ├── cloudflareStore.js  # 串接 Cloudflare Workers + D1 預約看板資料介面
│   ├── store.js            # 本地持久化備援資料庫（未設定 Cloudflare 時自動啟用）
│   └── server.js           # Express 服務（/health、/admin 後台、Webhook 接收）
├── public/
│   ├── admin.html          # Railway 專用 WhatsApp 掃碼配對與群組 ID 管理後台
│   └── index.html          # 內建備用預約看板頁面
└── tests/
    └── botEngine.test.js   # 自動化測試
```

---

## Railway 雲端部署詳細步驟（透過 GitHub）

> 💡 **費用參考**：Railway Hobby 方案月費 US$5（內含每月 US$5 資源額度），這套輕量 Node.js Bot 每月實際消耗僅約 US$1–2，完全包在 US$5 額度內不會超支，且 24 小時不休眠。

### 第一步：將此資料夾上傳至 GitHub

1. 登入 [GitHub](https://github.com/)，點擊右上角 **+ → New repository**：
   - 名稱例如：`everbiu-bg-railway-bot`
   - 建議選擇 **Private**（私人倉庫）
2. 將 `everbiu-bg-bot/` 內所有檔案推送至該倉庫：
   ```bash
   cd everbiu-bg-bot
   git init
   git branch -M main
   git add .
   git commit -m "Initial Railway WhatsApp Bot"
   git remote add origin https://github.com/<你的用戶名>/everbiu-bg-railway-bot.git
   git push -u origin main
   ```

---

### 第二步：在 Railway 建立專案並掛載持久化硬碟（Volume）

1. 登入 [Railway](https://railway.com/) → 點擊 **New Project** → 選擇 **Deploy from GitHub repo** → 選擇 `everbiu-bg-railway-bot`。
2. **掛載 Volume（極重要！避免每次更新後要重掃 QR Code）**：
   - 在 Railway 畫布上對剛建立的服務卡片按右鍵（或按上方 `+ Create`）→ 選擇 **Volume**。
   - 選擇掛載到你的 `everbiu-bg-railway-bot` 服務。
   - **Mount Path（掛載路徑）**：輸入 `/data` 並確認。
   - *(程式會自動偵測 Railway 注入的 `RAILWAY_VOLUME_MOUNT_PATH=/data`，把 WhatsApp 登入憑證安全保存在 `/data/auth_info`。)*
3. **開啟公開網址（用來打開 `/admin` 掃描 QR Code）**：
   - 點開服務卡片 → **Settings** 分頁 → **Networking (Public Networking)** → 點擊 **Generate Domain**。
   - 你會得到一個網址，例如：`https://everbiu-bg-railway-bot-production.up.railway.app`
   - *(選配：在同一頁的 **Regions** 可把機房改選為 **Singapore (`Asia Southeast`)**，離香港最近。)*

---

### 第三步：設定 Railway 環境變數（Variables）

點開服務卡片 → **Variables** 分頁，新增以下變數後按 **Deploy**：

| 變數名稱 | 填寫內容說明 |
| --- | --- |
| `ADMIN_TOKEN` | 必填推薦：自訂一組管理密碼（例如 `everbiu2027`），用來登入 `/admin` 掃碼後台 |
| `CLOUDFLARE_API_URL` | 若你已部署 Cloudflare 網頁版，填入該網址（例如 `https://everbiu-bg-booking.xxx.workers.dev`）；若留空則使用 Railway 本地儲存 |
| `PUBLIC_WEB_URL` | 選填：Bot 回覆 `/局` 時顯示的網頁看板連結（留空會自動使用 `CLOUDFLARE_API_URL`） |
| `TARGET_GROUP_JID` | 首次先留空，下一步掃完 QR Code 後再貼回來鎖定群組 |

---

### 第四步：打開 `/admin` 網頁掃描 QR Code 並同步群組人員電話

再也不用在雲端 Log 裡掃描變形的黑白方塊！

1. 部署顯示綠色 **Active** 後，用電腦或另一部裝置打開：
   `https://<你的-railway-網址>.up.railway.app/admin`
2. 輸入你剛才設定的 `ADMIN_TOKEN` 登入後台。
3. 畫面會顯示超清晰的 **QR Code**。拿起裝有 **WhatsApp 副號** 的手機 → 打開 WhatsApp →「**已連結裝置**」→「**連結裝置**」→ 掃描畫面上的 QR Code。
4. 掃描成功後，後台狀態會立刻變成「**✅ 已連線運作中**」，並在下方自動列出副號已加入的所有 WhatsApp 群組！
5. 找到「**Everbiu BG 約戰交流區**」：
   - 點擊「**設為目標群組**」，Bot 會立即把該 WhatsApp 群組內所有成員的**電話號碼**自動寫入「**👥 人員資料庫**」（當有新群友入群或發言時亦會自動同步電話與顯示名稱；你也可隨時按「**📱 同步群組電話至人員庫**」手動同步）。
   - 點擊右上角「**📣 發送上線測試訊息**」確認群組收到通知。
   - 點擊「**📋 複製 ID**」（格式如 `120363012345678901@g.us`），回到 Railway 的 **Variables** 新增／填入 `TARGET_GROUP_JID`，確保日後重啟也永遠只回覆並同步這個群組！

---

### 第五步（選配）：讓 Cloudflare 網頁報名與記局時也即時在 WhatsApp 群組發通知

目前只要設好 `CLOUDFLARE_API_URL`，群友在 WhatsApp 打 `+1 29/12` 就會即時寫入 Cloudflare 網頁，且 WhatsApp 群組電話名單也會自動同步至 Cloudflare D1 的 `members` 人員資料表。
如果你希望反過來——**有人在 Cloudflare 網頁報名或記錄對局分數時，Bot 也在 WhatsApp 群組自動推播最新名單／戰績**：

1. 打開 Cloudflare Dashboard → 進入你的 `everbiu-bg-booking` Worker → **Settings → Variables and Secrets**。
2. 新增以下兩個變數並重新部署：
   - `BOT_WEBHOOK_URL`：`https://<你的-railway-網址>.up.railway.app/api/webhook/notify`
   - `BOT_WEBHOOK_SECRET`：填入與 Railway `ADMIN_TOKEN`（或 `WEBHOOK_SECRET`）相同的密碼。
3. 完成！從此無論在 WhatsApp 打預約指令還是在 Cloudflare 網頁操作，兩邊都會雙向即時同步與通知！

---

## 核心架構重點（網頁版專屬記局 ＋ 遊戲資料庫 ＋ WhatsApp 電話人員庫）

- **記局僅限網頁版進行**：已取消 WhatsApp Chatbot 的 `/記局` 與 `/刪戰績` 寫入指令（在群組輸入 `/記局` 時，Bot 不會寫入資料，而會貼心提示前往網頁版操作），確保每筆對局都能透過下拉選單嚴格對應資料庫紀錄，避免手打錯字。
- **🎲 遊戲資料庫**：對局紀錄必須對應遊戲資料庫內的遊戲（支援高分勝出／低分勝出計分規則、建議人數與分類管理）。
- **👥 參與人員資料庫（以 WhatsApp 群組電話為基準）**：每位成員以標準化 WhatsApp 電話號碼（如 `85291234501`）作為唯一主鍵；Bot 連線及群組名單變動時會自動同步群組電話，網頁版記局時直接從人員庫點選參與者並輸入分數。

## 支援的 WhatsApp 群組指令一覽

- `/局` 或 `/列表` — 查看所有開局日期、人數與空位
- `+1 29/12` 或 `+1 29/12 19:00 Catan` — 加入該日開局（自動關聯發訊者 WhatsApp 電話；重複輸入可更新時間／遊戲備註）
- `-1 29/12` — 退出該日開局
- `/轉 29/12 30/12` — 原子一鍵轉場（目標滿人不會弄丟原本位置）
- `/開局 4/1` 或 `/開局 4/1 6人 血染鐘樓` — 發起新開局並自動推算星期幾
- `/刪局 4/1` — 取消該日開局
- `/戰績` 或 `/戰績 Catan` — **唯讀查詢**最近對局戰績或依遊戲／成員名稱／電話搜尋（新增或刪除對局請於網頁版進行）
- `/地點`、`/收費`、`/規則`（或新人問「`請問地點係邊？`」）— 自動回覆場地與群組規則
- `/設定地點 新地址`、`/設定收費 新收費` — 即時更新固定資訊並同步至網頁
- `/幫助` — 顯示指令教學
