import fs from 'node:fs';
import makeWASocket, {
  DisconnectReason,
  useMultiFileAuthState,
} from '@whiskeysockets/baileys';
import pino from 'pino';
import QRCode from 'qrcode';
import qrcodeTerminal from 'qrcode-terminal';

function extractMessageText(msg) {
  const content = msg?.message;
  if (!content) return '';
  return (
    content.conversation ||
    content.extendedTextMessage?.text ||
    content.ephemeralMessage?.message?.extendedTextMessage?.text ||
    content.ephemeralMessage?.message?.conversation ||
    content.imageMessage?.caption ||
    content.videoMessage?.caption ||
    ''
  );
}

/**
 * 專為 Railway 雲端託管設計的 WhatsApp 群組 Bot 管理器：
 * - 將登入憑證存放於 Railway Volume 持久化目錄（避免重新部署後掉線）
 * - 提供 SVG QR Code 與群組清單給 /admin 網頁後台，免去在雲端 Log 掃變形文字碼的困擾
 * - 支援自動重連與一鍵重置憑證重新配對
 */
export async function startWhatsAppBot({
  botEngine,
  authDir,
  targetGroupJid = '',
}) {
  fs.mkdirSync(authDir, { recursive: true });
  const logger = pino({ level: process.env.LOG_LEVEL || 'warn' });

  let sock = null;
  let activeGroupJid = targetGroupJid.trim();
  let connectionState = 'initializing'; // initializing | qr_ready | connected | disconnected | logged_out
  let latestQrRaw = '';
  let latestQrSvg = '';
  let qrUpdatedAt = null;
  let connectedUser = null;
  let joinedGroups = [];
  let reconnectTimer = null;
  let isShuttingDown = false;

  async function refreshGroups() {
    if (!sock || connectionState !== 'connected') return joinedGroups;
    try {
      const groupsMap = await sock.groupFetchAllParticipating();
      joinedGroups = Object.values(groupsMap)
        .map((g) => ({
          id: g.id,
          subject: g.subject || '未命名群組',
          size: Array.isArray(g.participants) ? g.participants.length : 0,
        }))
        .sort((a, b) => a.subject.localeCompare(b.subject, 'zh-Hant'));
    } catch (err) {
      console.warn('⚠️ 讀取已加入群組清單失敗：', err.message);
    }
    return joinedGroups;
  }

  async function connect() {
    if (isShuttingDown) return;
    clearTimeout(reconnectTimer);
    connectionState = 'initializing';

    const { state, saveCreds } = await useMultiFileAuthState(authDir);

    sock = makeWASocket({
      auth: state,
      logger,
      printQRInTerminal: false,
      markOnlineOnConnect: false,
    });

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', async (update) => {
      const { connection, lastDisconnect, qr } = update;

      if (qr) {
        connectionState = 'qr_ready';
        latestQrRaw = qr;
        qrUpdatedAt = new Date().toISOString();
        try {
          latestQrSvg = await QRCode.toString(qr, {
            type: 'svg',
            margin: 2,
            width: 280,
          });
        } catch (err) {
          console.warn('產生 SVG QR Code 失敗：', err.message);
        }

        console.log('\n📱 請打開 Railway 服務網址的 /admin 頁面掃描清晰 QR Code，或掃描下方終端機條碼：');
        qrcodeTerminal.generate(qr, { small: true });
      }

      if (connection === 'open') {
        connectionState = 'connected';
        latestQrRaw = '';
        latestQrSvg = '';
        connectedUser = {
          id: sock.user?.id || '',
          name: sock.user?.name || 'WhatsApp 副號',
        };
        console.log(`✅ WhatsApp Bot 已成功連線！（帳號：${connectedUser.name || connectedUser.id}）`);

        const groups = await refreshGroups();
        if (!activeGroupJid && groups.length > 0) {
          console.log('ℹ️ 目前尚未設定 TARGET_GROUP_JID，已加入的群組 ID 如下（亦可於 /admin 網頁一鍵複製）：');
          groups.forEach((g) => {
            console.log(`   • ${g.subject} (${g.size}人) => ${g.id}`);
          });
        }
      }

      if (connection === 'close') {
        const statusCode = lastDisconnect?.error?.output?.statusCode;
        const isLoggedOut = statusCode === DisconnectReason.loggedOut;

        if (isLoggedOut) {
          connectionState = 'logged_out';
          connectedUser = null;
          console.error('❌ WhatsApp 已從手機端登出。請前往 /admin 後台點擊「清除舊憑證並重新配對」以產生新 QR Code。');
        } else if (!isShuttingDown) {
          connectionState = 'disconnected';
          console.warn(`⚠️ WhatsApp 連線中斷 (狀態碼: ${statusCode ?? '未知'})，將於 4 秒後自動重連…`);
          reconnectTimer = setTimeout(() => {
            connect().catch((err) => console.error('重連失敗：', err));
          }, 4000);
        }
      }
    });

    sock.ev.on('messages.upsert', async ({ messages, type }) => {
      if (type !== 'notify') return;

      for (const msg of messages) {
        try {
          if (!msg.message || msg.key.fromMe) continue;
          const remoteJid = msg.key.remoteJid || '';
          if (!remoteJid.endsWith('@g.us')) continue;

          // 若已設定目標群組 ID，則只回應該群組
          if (activeGroupJid && remoteJid !== activeGroupJid) continue;

          const text = extractMessageText(msg);
          if (!text) continue;

          const senderName =
            msg.pushName ||
            (msg.key.participant ? msg.key.participant.split('@')[0] : '群友');

          const result = await botEngine.handleMessage({ text, senderName });
          if (!result || !result.reply) continue;

          if (!activeGroupJid) {
            activeGroupJid = remoteJid;
          }

          await sock.sendMessage(remoteJid, { text: result.reply }, { quoted: msg });
        } catch (err) {
          console.error('處理群組訊息時發生錯誤：', err);
        }
      }
    });
  }

  await connect();

  return {
    getStatus() {
      return {
        connectionState,
        hasQr: Boolean(latestQrSvg),
        qrSvg: latestQrSvg,
        qrUpdatedAt,
        connectedUser,
        targetGroupJid: activeGroupJid,
        lockedByEnv: Boolean(targetGroupJid.trim()),
        joinedGroups,
      };
    },

    async refreshGroups() {
      return await refreshGroups();
    },

    setTargetGroupJid(jid) {
      activeGroupJid = String(jid || '').trim();
      return activeGroupJid;
    },

    async resetAuthAndReconnect() {
      clearTimeout(reconnectTimer);
      try {
        sock?.end?.(undefined);
      } catch {
        // 忽略關閉舊連線錯誤
      }
      sock = null;
      connectedUser = null;
      joinedGroups = [];
      latestQrRaw = '';
      latestQrSvg = '';
      fs.rmSync(authDir, { recursive: true, force: true });
      fs.mkdirSync(authDir, { recursive: true });
      await connect();
    },

    async sendGroupNotice(text, overrideJid = '') {
      const target = overrideJid || activeGroupJid;
      if (!sock || connectionState !== 'connected' || !target || !text) {
        return { ok: false, error: 'WhatsApp 尚未連線或未指定目標群組 ID（TARGET_GROUP_JID）。' };
      }
      try {
        await sock.sendMessage(target, { text });
        return { ok: true };
      } catch (err) {
        console.warn('發送群組通知失敗：', err.message);
        return { ok: false, error: err.message };
      }
    },

    async stop() {
      isShuttingDown = true;
      clearTimeout(reconnectTimer);
      try {
        sock?.end?.(undefined);
      } catch {
        // ignore
      }
    },
  };
}
