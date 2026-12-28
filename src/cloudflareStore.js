import { normalizeDateInput } from './store.js';

/**
 * 串接部署於 Cloudflare Workers + D1 的預約網頁 API，
 * 讓 Railway 上的 WhatsApp 群組 Bot 與 Cloudflare 網頁看板共用同一份雲端資料庫。
 */
export class CloudflareApiStore {
  constructor({ apiBaseUrl, fetchImpl = globalThis.fetch, referenceDate = () => new Date() }) {
    if (!apiBaseUrl) {
      throw new Error('必須提供 CLOUDFLARE_API_URL');
    }
    this.baseUrl = apiBaseUrl.replace(/\/+$/, '');
    this.fetchImpl = fetchImpl;
    this.referenceDate = referenceDate;
  }

  async _request(path, method = 'GET', body = null) {
    const headers = { 'X-Source': 'whatsapp-bot' };
    if (body) headers['Content-Type'] = 'application/json';
    const res = await this.fetchImpl(`${this.baseUrl}${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({
      ok: false,
      error: `Cloudflare API 回傳非 JSON 格式 (HTTP ${res.status})`,
    }));
    return { status: res.status, data };
  }

  _matchSession(sessions, rawDate) {
    const normalized = normalizeDateInput(rawDate, this.referenceDate());
    if (!normalized) return null;
    return (
      (sessions || []).find(
        (s) => s.dateKey === normalized.dateKey || s.isoDate === normalized.isoDate
      ) || null
    );
  }

  async getState() {
    const { data } = await this._request('/api/state');
    if (!data.ok) {
      throw new Error(data.error || '無法從 Cloudflare 讀取開局資料');
    }
    return data.state;
  }

  async findSession(rawDate) {
    const state = await this.getState();
    return this._matchSession(state.sessions, rawDate);
  }

  async createSession({ rawDate, maxPlayers = 4, title = '', host, hostNote = '' }) {
    const normalized = normalizeDateInput(rawDate, this.referenceDate());
    if (!normalized) {
      return { ok: false, error: '日期格式不正確，請使用 `日/月` 格式（例如 `4/1` 或 `28/12`）。' };
    }
    const { data } = await this._request('/api/sessions', 'POST', {
      rawDate: normalized.isoDate,
      maxPlayers,
      title,
      host,
      hostNote,
    });
    if (!data.ok) return { ok: false, error: data.error || '建立開局失敗' };
    const session = this._matchSession(data.state.sessions, normalized.dateKey);
    return { ok: true, session };
  }

  async joinSession({ rawDate, playerName, note = '' }) {
    const cleanName = String(playerName || '').trim();
    const cleanNote = String(note || '').trim();

    // 先檢查是否已在名單內且未附新備註，避免 WhatsApp 重複輸入 +1 清空原有備註
    const beforeState = await this.getState();
    const beforeSession = this._matchSession(beforeState.sessions, rawDate);
    if (!beforeSession) {
      return {
        ok: false,
        error: `找不到 ${rawDate} 的開局。你可以先輸入 \`/局\` 查看現有日期，或用 \`/開局 ${rawDate}\` 開新局。`,
      };
    }

    const existing = beforeSession.players.find(
      (p) => p.name.toLowerCase() === cleanName.toLowerCase()
    );
    if (existing && (cleanNote === '' || cleanNote === existing.note)) {
      return {
        ok: false,
        error: `${cleanName} 已經在 ${beforeSession.dateKey} (${beforeSession.weekday}) 的名單內！如需更新時間備註，可輸入 \`+1 ${beforeSession.dateKey} 19:30\`。`,
      };
    }

    const { data } = await this._request('/api/sessions/join', 'POST', {
      rawDate: beforeSession.dateKey,
      playerName: cleanName,
      note: cleanNote,
    });
    if (!data.ok) return { ok: false, error: data.error || '報名失敗' };

    const session = this._matchSession(data.state.sessions, beforeSession.dateKey);
    return {
      ok: true,
      updatedNote: Boolean(data.updatedNote),
      becameFull: Boolean(data.becameFull),
      session,
    };
  }

  async leaveSession({ rawDate, playerName }) {
    const { data } = await this._request('/api/sessions/leave', 'POST', {
      rawDate,
      playerName,
    });
    if (!data.ok) return { ok: false, error: data.error || '退出失敗' };
    const session = this._matchSession(data.state.sessions, rawDate);
    return { ok: true, session };
  }

  async switchSession({ fromDate, toDate, playerName, note = null }) {
    const { data } = await this._request('/api/sessions/switch', 'POST', {
      fromDate,
      toDate,
      playerName,
      note,
    });
    if (!data.ok) return { ok: false, error: data.error || '轉場失敗' };

    const fromSession = this._matchSession(data.state.sessions, fromDate);
    const toSession = this._matchSession(data.state.sessions, toDate);
    return {
      ok: true,
      fromSession,
      toSession,
      becameFull: Boolean(data.becameFull),
    };
  }

  async deleteSession({ rawDate }) {
    const before = await this.findSession(rawDate);
    if (!before) {
      return { ok: false, error: `找不到 ${rawDate} 的開局。` };
    }
    const { data } = await this._request('/api/sessions', 'DELETE', { rawDate: before.dateKey });
    if (!data.ok) return { ok: false, error: data.error || '刪除開局失敗' };
    return { ok: true, session: before };
  }

  async updateVenueInfo(patch) {
    const { data } = await this._request('/api/venue', 'PUT', patch);
    if (!data.ok) {
      throw new Error(data.error || '更新場地資訊失敗');
    }
    return data.state.venueInfo;
  }
}
