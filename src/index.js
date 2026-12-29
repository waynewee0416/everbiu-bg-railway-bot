import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BookingStore } from './store.js';
import { CloudflareApiStore } from './cloudflareStore.js';
import { BotEngine } from './botEngine.js';
import { createWebServer } from './server.js';
import { startWhatsAppBot } from './whatsappBot.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';

// Railway 掛載 Volume 時會自動注入 RAILWAY_VOLUME_MOUNT_PATH（例如 /data）
// 把 WhatsApp 登入憑證與本地備份資料統一放在同一個 Volume 目錄，符合 Railway 單一服務掛載單一 Volume 的規範
const RAILWAY_VOLUME = process.env.RAILWAY_VOLUME_MOUNT_PATH || '';
const STORAGE_DIR =
  process.env.STORAGE_DIR || RAILWAY_VOLUME || path.join(__dirname, '../storage');

const WA_AUTH_DIR = process.env.WA_AUTH_DIR || path.join(STORAGE_DIR, 'auth_info');
const DATA_FILE = process.env.DATA_FILE || path.join(STORAGE_DIR, 'bookings.json');

const CLOUDFLARE_API_URL = (process.env.CLOUDFLARE_API_URL || '').trim().replace(/\/+$/, '');
const RAILWAY_DEFAULT_URL = process.env.RAILWAY_PUBLIC_DOMAIN
  ? `https://${process.env.RAILWAY_PUBLIC_DOMAIN}`
  : '';
const PUBLIC_WEB_URL =
  (process.env.PUBLIC_WEB_URL || '').trim() || CLOUDFLARE_API_URL || RAILWAY_DEFAULT_URL;

const ADMIN_TOKEN = (process.env.ADMIN_TOKEN || '').trim();
const WEBHOOK_SECRET = (process.env.WEBHOOK_SECRET || '').trim();
const TARGET_GROUP_JID = (process.env.TARGET_GROUP_JID || '').trim();
const NOTIFY_ON_WEB = process.env.NOTIFY_GROUP_ON_WEB_ACTION !== 'false';
const DISABLE_WHATSAPP = process.env.DISABLE_WHATSAPP === 'true';

const store = CLOUDFLARE_API_URL
  ? new CloudflareApiStore({ apiBaseUrl: CLOUDFLARE_API_URL })
  : new BookingStore({ filePath: DATA_FILE });

const botEngine = new BotEngine(store, { webUrl: PUBLIC_WEB_URL });

let waClient = null;

const app = createWebServer({
  store,
  botEngine,
  getWaClient: () => waClient,
  webUrl: PUBLIC_WEB_URL,
  cloudflareApiUrl: CLOUDFLARE_API_URL,
  storageDir: STORAGE_DIR,
  hasRailwayVolume: Boolean(RAILWAY_VOLUME || process.env.STORAGE_DIR),
  adminToken: ADMIN_TOKEN,
  webhookSecret: WEBHOOK_SECRET,
  onWebMutation: async (text) => {
    if (NOTIFY_ON_WEB && waClient) {
      await waClient.sendGroupNotice(text);
    }
  },
});

const server = app.listen(PORT, HOST, () => {
  console.log(`🚀 Everbiu BG Railway 服務已啟動：http://${HOST}:${PORT}`);
  console.log(`🔑 WhatsApp 網頁掃碼與群組管理後台：${RAILWAY_DEFAULT_URL || `http://localhost:${PORT}`}/admin`);
  if (CLOUDFLARE_API_URL) {
    console.log(`☁️ 資料模式：已串接 Cloudflare D1 預約看板 (${CLOUDFLARE_API_URL})`);
  } else {
    console.log(`💾 資料模式：本地持久化儲存 (${DATA_FILE})`);
  }
  if (!RAILWAY_VOLUME && process.env.RAILWAY_ENVIRONMENT) {
    console.warn('⚠️ 偵測到運行於 Railway 但尚未掛載 Volume！請於 Railway 服務新增 Volume 並掛載至 /data，以免重新部署後需要重掃 QR Code。');
  }
});

if (!DISABLE_WHATSAPP) {
  startWhatsAppBot({
    botEngine,
    store,
    authDir: WA_AUTH_DIR,
    targetGroupJid: TARGET_GROUP_JID,
  })
    .then((client) => {
      waClient = client;
    })
    .catch((err) => {
      console.error('WhatsApp Bot 啟動失敗：', err);
    });
} else {
  console.log('ℹ️ DISABLE_WHATSAPP=true，目前未啟動 WhatsApp 連線。');
}

// 優雅關閉（避免 Railway 重新部署切換容器時發生雙重連線衝突）
async function shutdown(signal) {
  console.log(`收到 ${signal}，正在安全關閉 WhatsApp 連線與伺服器…`);
  if (waClient) {
    await waClient.stop();
  }
  server.close(() => {
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 5000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
