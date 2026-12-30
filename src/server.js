import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { formatAllSessions, formatMatchBlock, formatSessionBlock } from './botEngine.js';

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

  // 1. Railway 健康檢查路徑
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

  // 2. Railway 管理與掃碼配對頁面
  app.get(['/admin', '/qr'], (_req, res) => {
    res.sendFile(path.join(__dirname, '../public/admin.html'));
  });

  app.use(express.static(path.join(__dirname, '../public')));

  // 3. 管理後台 API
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

  app.post('/api/admin/target-group', requireAdmin, async (req, res) => {
    const wa = getWaClient();
    if (!wa) return res.status(400).json({ ok: false, error: 'WhatsApp 模組未啟用。' });
    const jid = await wa.setTargetGroupJid(req.body?.targetGroupJid || '');
    return res.json({ ok: true, targetGroupJid: jid });
  });

  app.post('/api/admin/sync-members', requireAdmin, async (_req, res) => {
    const wa = getWaClient();
    if (!wa) return res.status(400).json({ ok: false, error: 'WhatsApp 模組未啟用。' });
    const result = await wa.syncTargetGroupMembers();
    if (!result.ok) return res.status(400).json(result);
    return res.json(result);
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

  // 4. 接收來自 Cloudflare 預約網頁的同步推播 Webhook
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

  // 5. 遊戲資料庫、人員電話資料庫、預約與網頁版記局 REST API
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

  app.post('/api/games', async (req, res) => {
    try {
      const result = await store.addGame(req.body || {});
      if (!result.ok) return res.status(400).json(result);
      const state = await store.getState();
      return res.json({
        ok: true,
        game: result.game,
        state,
        whatsappText: formatAllSessions(state, webUrl),
      });
    } catch (err) {
      return res.status(502).json({ ok: false, error: err.message });
    }
  });

  app.put('/api/games', async (req, res) => {
    try {
      const result = await store.updateGame(req.body || {});
      if (!result.ok) return res.status(400).json(result);
      const state = await store.getState();
      return res.json({
        ok: true,
        state,
        whatsappText: formatAllSessions(state, webUrl),
      });
    } catch (err) {
      return res.status(502).json({ ok: false, error: err.message });
    }
  });

  app.delete('/api/games', async (req, res) => {
    try {
      const result = await store.deleteGame(req.body || {});
      if (!result.ok) return res.status(409).json(result);
      const state = await store.getState();
      return res.json({
        ok: true,
        state,
        whatsappText: formatAllSessions(state, webUrl),
      });
    } catch (err) {
      return res.status(502).json({ ok: false, error: err.message });
    }
  });

  app.post('/api/games/sync-bgg', async (req, res) => {
    try {
      if (typeof store.syncBggGames !== 'function') {
        return res.status(400).json({ ok: false, error: '目前儲存模式尚未支援 BGG 同步。' });
      }
      const result = await store.syncBggGames(req.body || {});
      if (!result.ok) return res.status(400).json(result);
      const state = await store.getState();
      return res.json({
        ok: true,
        syncMeta: result.syncMeta,
        state,
        whatsappText: formatAllSessions(state, webUrl),
      });
    } catch (err) {
      return res.status(502).json({ ok: false, error: err.message });
    }
  });

  app.post('/api/games/import-bgg-csv', async (req, res) => {
    try {
      if (typeof store.importBggCsv !== 'function') {
        return res.status(400).json({ ok: false, error: '目前儲存模式尚未支援 BGG CSV 匯入。' });
      }
      const result = await store.importBggCsv(req.body || {});
      if (!result.ok) return res.status(400).json(result);
      const state = await store.getState();
      return res.json({
        ok: true,
        syncMeta: result.syncMeta,
        state,
        whatsappText: formatAllSessions(state, webUrl),
      });
    } catch (err) {
      return res.status(502).json({ ok: false, error: err.message });
    }
  });

  app.post('/api/members', async (req, res) => {
    try {
      const result = await store.upsertMember(req.body || {});
      if (!result.ok) return res.status(400).json(result);
      const state = await store.getState();
      return res.json({
        ok: true,
        member: result.member,
        state,
        whatsappText: formatAllSessions(state, webUrl),
      });
    } catch (err) {
      return res.status(502).json({ ok: false, error: err.message });
    }
  });

  app.post('/api/members/sync', async (req, res) => {
    try {
      const { members = [], replaceGroupMembership = false } = req.body || {};
      const result = await store.syncGroupMembers(members, { replaceGroupMembership });
      if (!result.ok) return res.status(400).json(result);
      const state = await store.getState();
      return res.json({
        ok: true,
        syncedCount: result.syncedCount,
        state,
        whatsappText: formatAllSessions(state, webUrl),
      });
    } catch (err) {
      return res.status(502).json({ ok: false, error: err.message });
    }
  });

  app.delete('/api/members', async (req, res) => {
    try {
      const result = await store.deleteMember(req.body || {});
      if (!result.ok) return res.status(409).json(result);
      const state = await store.getState();
      return res.json({
        ok: true,
        state,
        whatsappText: formatAllSessions(state, webUrl),
      });
    } catch (err) {
      return res.status(502).json({ ok: false, error: err.message });
    }
  });

  app.post('/api/sessions', async (req, res) => {
    try {
      const { rawDate, maxPlayers, title, host, hostPhone, hostNote } = req.body || {};
      const result = await store.createSession({
        rawDate,
        maxPlayers,
        title,
        host,
        hostPhone,
        hostNote,
      });
      if (!result.ok) return res.status(400).json(result);

      await notify(
        `🆕 [網頁同步] *${result.session.host}* 開咗新局！\n\n${formatSessionBlock(result.session)}`
      );
      const state = await store.getState();
      return res.json({
        ok: true,
        session: result.session,
        state,
        whatsappText: formatAllSessions(state, webUrl),
      });
    } catch (err) {
      return res.status(502).json({ ok: false, error: err.message });
    }
  });

  app.post('/api/sessions/join', async (req, res) => {
    try {
      const { rawDate, playerName, memberPhone, note } = req.body || {};
      if (!playerName || !playerName.trim()) {
        return res.status(400).json({ ok: false, error: '請選擇群組成員身分。' });
      }
      const result = await store.joinSession({
        rawDate,
        playerName,
        memberPhone: memberPhone || '',
        note: note || '',
      });
      if (!result.ok) return res.status(400).json(result);

      const fullTag = result.becameFull
        ? `\n🎉 *${result.session.dateKey} 滿 ${result.session.maxPlayers} 人成團啦！*`
        : '';
      await notify(
        `✅ [網頁同步] *${playerName.trim()}* 已加入 *${result.session.dateKey} (${result.session.weekday})*！${fullTag}\n\n${formatSessionBlock(result.session)}`
      );
      const state = await store.getState();
      return res.json({
        ok: true,
        ...result,
        state,
        whatsappText: formatAllSessions(state, webUrl),
      });
    } catch (err) {
      return res.status(502).json({ ok: false, error: err.message });
    }
  });

  app.post('/api/sessions/leave', async (req, res) => {
    try {
      const { rawDate, playerName, memberPhone } = req.body || {};
      const result = await store.leaveSession({
        rawDate,
        playerName,
        memberPhone: memberPhone || '',
      });
      if (!result.ok) return res.status(400).json(result);

      await notify(
        `👋 [網頁同步] *${playerName.trim()}* 已退出 *${result.session.dateKey} (${result.session.weekday})*。\n\n${formatSessionBlock(result.session)}`
      );
      const state = await store.getState();
      return res.json({
        ok: true,
        ...result,
        state,
        whatsappText: formatAllSessions(state, webUrl),
      });
    } catch (err) {
      return res.status(502).json({ ok: false, error: err.message });
    }
  });

  app.post('/api/sessions/switch', async (req, res) => {
    try {
      const { fromDate, toDate, playerName, memberPhone, note } = req.body || {};
      const result = await store.switchSession({
        fromDate,
        toDate,
        playerName,
        memberPhone: memberPhone || '',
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
      return res.json({
        ok: true,
        ...result,
        state,
        whatsappText: formatAllSessions(state, webUrl),
      });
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
      return res.json({
        ok: true,
        ...result,
        state,
        whatsappText: formatAllSessions(state, webUrl),
      });
    } catch (err) {
      return res.status(502).json({ ok: false, error: err.message });
    }
  });

  app.post('/api/matches', async (req, res) => {
    try {
      const { rawDate, gameId, gameNote = '', results, recordedBy } = req.body || {};
      const result = await store.recordMatch({ rawDate, gameId, gameNote, results, recordedBy });
      if (!result.ok) return res.status(400).json(result);

      await notify(
        `🏆 [網頁記局] *${result.match.recordedBy}* 記錄咗新對局戰績！\n\n${formatMatchBlock(result.match)}`
      );
      const state = await store.getState();
      return res.json({
        ok: true,
        match: result.match,
        state,
        whatsappText: formatAllSessions(state, webUrl),
      });
    } catch (err) {
      return res.status(502).json({ ok: false, error: err.message });
    }
  });

  app.delete('/api/matches', async (req, res) => {
    try {
      const { id } = req.body || {};
      const result = await store.deleteMatch({ id });
      if (!result.ok) return res.status(400).json(result);

      const state = await store.getState();
      return res.json({
        ok: true,
        deletedId: Number(id),
        state,
        whatsappText: formatAllSessions(state, webUrl),
      });
    } catch (err) {
      return res.status(502).json({ ok: false, error: err.message });
    }
  });

  app.put('/api/venue', async (req, res) => {
    try {
      const venueInfo = await store.updateVenueInfo(req.body || {});
      const state = await store.getState();
      return res.json({
        ok: true,
        venueInfo,
        state,
        whatsappText: formatAllSessions(state, webUrl),
      });
    } catch (err) {
      return res.status(502).json({ ok: false, error: err.message });
    }
  });

  app.post('/api/bot/message', async (req, res) => {
    const { text, senderName, senderPhone } = req.body || {};
    const result = await botEngine.handleMessage({ text, senderName, senderPhone });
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
