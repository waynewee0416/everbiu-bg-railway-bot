import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { formatAllSessions, formatSessionBlock } from './botEngine.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export function createWebServer({
  store,
  botEngine,
  getWaClient = () => null,
  onWebMutation = null,
  webUrl = '',
  cloudflareApiUrl = '',
  storageDir = '',
  hasRailwayVolume = false,
  adminToken = '',
  webhookSecret = '',
}) {
  const app = express();
  app.use(express.json());

  const notify = async (text) => {
    if (typeof onWebMutation === 'function' && text) {
      await onWebMutation(text);
    }
  };

  // 管理員密碼驗證中介層（若設定了 ADMIN_TOKEN 才會啟用密碼保護）
  const requireAdmin = (req, res, next) => {
    if (!adminToken) return next();
    const authHeader = req.headers.authorization || '';
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const queryToken = typeof req.query.token === 'string' ? req.query.token.trim() : '';
    if (bearer === adminToken || queryToken === adminToken) {
      return next();
    }
    return res.status(401).json({
      ok: false,
      authRequired: true,
      error: '請輸入正確的 ADMIN_TOKEN 管理密碼。',
    });
  };

  // 1. Railway 健康檢查路徑（必須免驗證並隨時回傳 200 OK）
  app.get('/health', (_req, res) => {
    const wa = getWaClient();
    const waStatus = wa ? wa.getStatus().connectionState : 'disabled';
    res.status(200).json({
      ok: true,
      service: 'everbiu-bg-railway-bot',
      mode: cloudflareApiUrl ? 'cloudflare_sync' : 'local_volume',
      whatsapp: waStatus,
    });
  });

  // 2. Railway 管理與掃碼配對頁面 (/admin 或 /qr)
  app.get(['/admin', '/qr'], (_req, res) => {
    res.sendFile(path.join(__dirname, '../public/admin.html'));
  });

  app.use(express.static(path.join(__dirname, '../public')));

  // 3. 管理後台 API（讀取 QR Code、連線狀態、已加入群組 ID、重設登入憑證）
  app.get('/api/admin/status', requireAdmin, (_req, res) => {
    const wa = getWaClient();
    res.json({
      ok: true,
      mode: cloudflareApiUrl ? 'cloudflare_sync' : 'local_volume',
      cloudflareApiUrl,
      publicWebUrl: webUrl,
      storageDir,
      hasRailwayVolume,
      adminProtected: Boolean(adminToken),
      whatsapp: wa
        ? wa.getStatus()
        : {
            connectionState: 'disabled',
            hasQr: false,
            qrSvg: '',
            joinedGroups: [],
          },
    });
  });

  app.post('/api/admin/refresh-groups', requireAdmin, async (_req, res) => {
    const wa = getWaClient();
    if (!wa) return res.status(400).json({ ok: false, error: 'WhatsApp 模組未啟用。' });
    const groups = await wa.refreshGroups();
    return res.json({ ok: true, joinedGroups: groups });
  });

  app.post('/api/admin/target-group', requireAdmin, (req, res) => {
    const wa = getWaClient();
    if (!wa) return res.status(400).json({ ok: false, error: 'WhatsApp 模組未啟用。' });
    const jid = wa.setTargetGroupJid(req.body?.targetGroupJid || '');
    return res.json({ ok: true, targetGroupJid: jid });
  });

  app.post('/api/admin/test-message', requireAdmin, async (req, res) => {
    const wa = getWaClient();
    if (!wa) return res.status(400).json({ ok: false, error: 'WhatsApp 模組未啟用。' });
    const customText =
      (req.body?.text || '').trim() ||
      '🤖 *Everbiu BG 約局小幫手* 已於 Railway 雲端上線！輸入 `/局` 查看開局名單，或輸入 `/幫助` 查看所有指令。';
    const result = await wa.sendGroupNotice(customText, req.body?.targetGroupJid || '');
    if (!result.ok) return res.status(400).json(result);
    return res.json({ ok: true });
  });

  app.post('/api/admin/reset-auth', requireAdmin, async (_req, res) => {
    const wa = getWaClient();
    if (!wa) return res.status(400).json({ ok: false, error: 'WhatsApp 模組未啟用。' });
    await wa.resetAuthAndReconnect();
    return res.json({ ok: true });
  });

  // 4. 接收來自 Cloudflare 預約網頁的同步推播 Webhook（選配）
  app.post('/api/webhook/notify', async (req, res) => {
    const expectedSecret = webhookSecret || adminToken;
    if (expectedSecret) {
      const provided =
        (req.headers['x-webhook-secret'] || '').toString().trim() ||
        (req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
      if (provided !== expectedSecret) {
        return res.status(401).json({ ok: false, error: 'Webhook 密鑰驗證失敗。' });
      }
    }

    const text = (req.body?.text || '').toString().trim();
    if (!text) return res.status(400).json({ ok: false, error: '缺少 text 欄位。' });

    const wa = getWaClient();
    if (!wa) return res.status(503).json({ ok: false, error: 'WhatsApp Bot 未啟用。' });
    const sent = await wa.sendGroupNotice(text);
    return res.status(sent.ok ? 200 : 503).json(sent);
  });

  // 5. 預約看板 REST API（同時支援本地模式與 Cloudflare 代理模式）
  app.get('/api/state', async (_req, res) => {
    try {
      const state = await store.getState();
      res.json({
        ok: true,
        state,
        whatsappText: formatAllSessions(state, webUrl),
      });
    } catch (err) {
      res.status(502).json({ ok: false, error: err.message });
    }
  });

  app.post('/api/sessions', async (req, res) => {
    try {
      const { rawDate, maxPlayers, title, host, hostNote } = req.body || {};
      const result = await store.createSession({ rawDate, maxPlayers, title, host, hostNote });
      if (!result.ok) return res.status(400).json(result);

      await notify(
        `🆕 [網頁同步] *${result.session.host}* 開咗新局！\n\n${formatSessionBlock(result.session)}`
      );
      const state = await store.getState();
      return res.json({ ok: true, session: result.session, state });
    } catch (err) {
      return res.status(502).json({ ok: false, error: err.message });
    }
  });

  app.post('/api/sessions/join', async (req, res) => {
    try {
      const { rawDate, playerName, note } = req.body || {};
      if (!playerName || !playerName.trim()) {
        return res.status(400).json({ ok: false, error: '請輸入群組暱稱。' });
      }
      const result = await store.joinSession({ rawDate, playerName, note: note || '' });
      if (!result.ok) return res.status(400).json(result);

      const fullTag = result.becameFull
        ? `\n🎉 *${result.session.dateKey} 滿 ${result.session.maxPlayers} 人成團啦！*`
        : '';
      await notify(
        `✅ [網頁同步] *${playerName.trim()}* 已加入 *${result.session.dateKey} (${result.session.weekday})*！${fullTag}\n\n${formatSessionBlock(result.session)}`
      );
      const state = await store.getState();
      return res.json({ ok: true, ...result, state });
    } catch (err) {
      return res.status(502).json({ ok: false, error: err.message });
    }
  });

  app.post('/api/sessions/leave', async (req, res) => {
    try {
      const { rawDate, playerName } = req.body || {};
      const result = await store.leaveSession({ rawDate, playerName });
      if (!result.ok) return res.status(400).json(result);

      await notify(
        `👋 [網頁同步] *${playerName.trim()}* 已退出 *${result.session.dateKey} (${result.session.weekday})*。\n\n${formatSessionBlock(result.session)}`
      );
      const state = await store.getState();
      return res.json({ ok: true, ...result, state });
    } catch (err) {
      return res.status(502).json({ ok: false, error: err.message });
    }
  });

  app.post('/api/sessions/switch', async (req, res) => {
    try {
      const { fromDate, toDate, playerName, note } = req.body || {};
      const result = await store.switchSession({
        fromDate,
        toDate,
        playerName,
        note: note ?? null,
      });
      if (!result.ok) return res.status(400).json(result);

      const fullTag = result.becameFull
        ? `\n🎉 *${result.toSession.dateKey} 滿 ${result.toSession.maxPlayers} 人成團啦！*`
        : '';
      await notify(
        `🔄 [網頁同步] *${playerName.trim()}* 由 *${result.fromSession.dateKey}* 轉場到 *${result.toSession.dateKey}*！${fullTag}\n\n${formatSessionBlock(result.toSession)}`
      );
      const state = await store.getState();
      return res.json({ ok: true, ...result, state });
    } catch (err) {
      return res.status(502).json({ ok: false, error: err.message });
    }
  });

  app.delete('/api/sessions', async (req, res) => {
    try {
      const { rawDate } = req.body || {};
      const result = await store.deleteSession({ rawDate });
      if (!result.ok) return res.status(400).json(result);

      await notify(
        `🗑️ [網頁同步] 已取消 *${result.session.dateKey} (${result.session.weekday})* 的開局。`
      );
      const state = await store.getState();
      return res.json({ ok: true, ...result, state });
    } catch (err) {
      return res.status(502).json({ ok: false, error: err.message });
    }
  });

  app.put('/api/venue', async (req, res) => {
    try {
      const venueInfo = await store.updateVenueInfo(req.body || {});
      const state = await store.getState();
      return res.json({ ok: true, venueInfo, state });
    } catch (err) {
      return res.status(502).json({ ok: false, error: err.message });
    }
  });

  app.post('/api/bot/message', async (req, res) => {
    const { text, senderName } = req.body || {};
    const result = await botEngine.handleMessage({ text, senderName });
    const state = await store.getState();
    return res.json({
      ok: true,
      handled: Boolean(result),
      reply: result?.reply || null,
      event: result?.event || null,
      state,
    });
  });

  return app;
}
