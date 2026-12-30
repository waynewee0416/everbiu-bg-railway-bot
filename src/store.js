import fs from 'node:fs';
import path from 'node:path';

const WEEKDAYS_ZH = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];

export function normalizePhone(raw) {
  if (!raw || typeof raw !== 'string') return null;
  let cleaned = raw.trim();
  if (cleaned.includes('@')) {
    if (cleaned.endsWith('@lid')) return null;
    cleaned = cleaned.split('@')[0];
  }
  if (cleaned.includes(':')) {
    cleaned = cleaned.split(':')[0];
  }
  const digits = cleaned.replace(/\D/g, '');
  if (!digits) return null;
  if (digits.length === 8 && /^[456789]/.test(digits)) {
    return `852${digits}`;
  }
  if (digits.length < 8 || digits.length > 15) {
    return null;
  }
  return digits;
}

export function formatPhoneDisplay(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('852') && digits.length === 11) {
    return `+852 ${digits.slice(3, 7)} ${digits.slice(7)}`;
  }
  if (digits.startsWith('853') && digits.length === 11) {
    return `+853 ${digits.slice(3, 7)} ${digits.slice(7)}`;
  }
  if (digits.startsWith('886') && digits.length === 12) {
    return `+886 ${digits.slice(3, 6)} ${digits.slice(6, 9)} ${digits.slice(9)}`;
  }
  return `+${digits}`;
}

/**
 * 從 Baileys v7 GroupParticipant 物件提取標準化電話號碼（支援 @s.whatsapp.net 與 LID phoneNumber 欄位）
 */
export function extractParticipantPhone(participant, lidToPhoneMap = null) {
  if (!participant) return '';
  const candidates = [participant.id, participant.phoneNumber, participant.jid];
  for (const c of candidates) {
    if (typeof c === 'string') {
      const norm = normalizePhone(c);
      if (norm) {
        if (lidToPhoneMap && typeof participant.id === 'string' && participant.id.endsWith('@lid')) {
          lidToPhoneMap.set(participant.id, norm);
        }
        if (lidToPhoneMap && typeof participant.lid === 'string' && participant.lid.endsWith('@lid')) {
          lidToPhoneMap.set(participant.lid, norm);
        }
        return norm;
      }
    }
  }
  if (lidToPhoneMap && typeof participant.id === 'string' && lidToPhoneMap.has(participant.id)) {
    return lidToPhoneMap.get(participant.id);
  }
  return '';
}

/**
 * 從收到訊息 msg.key 提取發話者的 WhatsApp 電話號碼
 */
export function extractSenderPhone(msgKey, lidToPhoneMap = null) {
  if (!msgKey) return '';
  const candidates = [msgKey.participant, msgKey.participantAlt, msgKey.remoteJid];
  for (const c of candidates) {
    if (typeof c === 'string' && !c.endsWith('@g.us')) {
      const norm = normalizePhone(c);
      if (norm) return norm;
      if (lidToPhoneMap && c.endsWith('@lid') && lidToPhoneMap.has(c)) {
        return lidToPhoneMap.get(c);
      }
    }
  }
  return '';
}

export function normalizeDateInput(raw, referenceDate = new Date()) {
  if (!raw || typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/[（）()]/g, '');

  let day;
  let month;
  let year = referenceDate.getFullYear();

  const dmMatch = cleaned.match(/^(\d{1,2})[\/\-](\d{1,2})$/);
  const ymdMatch = cleaned.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})$/);

  if (ymdMatch) {
    year = Number(ymdMatch[1]);
    month = Number(ymdMatch[2]);
    day = Number(ymdMatch[3]);
  } else if (dmMatch) {
    day = Number(dmMatch[1]);
    month = Number(dmMatch[2]);
    const refMonth = referenceDate.getMonth() + 1;
    if (refMonth >= 11 && month <= 2) {
      year += 1;
    } else if (refMonth <= 2 && month >= 11) {
      year -= 1;
    }
  } else {
    return null;
  }

  if (month < 1 || month > 12 || day < 1 || day > 31) return null;

  const dateObj = new Date(year, month - 1, day);
  if (
    dateObj.getFullYear() !== year ||
    dateObj.getMonth() !== month - 1 ||
    dateObj.getDate() !== day
  ) {
    return null;
  }

  const mm = String(month).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  return {
    dateKey: `${day}/${month}`,
    isoDate: `${year}-${mm}-${dd}`,
    weekday: WEEKDAYS_ZH[dateObj.getDay()],
  };
}

export function rankMatchResults(rawResults, scoringRule = 'highest') {
  if (!Array.isArray(rawResults)) return [];
  const lowestWins = scoringRule === 'lowest';
  const sorted = [...rawResults].sort((a, b) =>
    lowestWins ? a.score - b.score : b.score - a.score
  );
  const bestScore = sorted.length > 0 ? sorted[0].score : null;
  return sorted.map((r) => ({
    ...r,
    isWinner: bestScore !== null && r.score === bestScore,
  }));
}

export function createDefaultData() {
  return {
    groupName: 'Everbiu BG 約戰交流區',
    venueInfo: {
      location: '旺角／油麻地 Party Room（請以 `/設定地點 新地址` 或在網頁版更新實際地址）',
      fee: '約 HK$60–$100 / 位（視乎人數與時段平分，實際按當日開局為準）',
      hours: '平日 19:00–23:30｜週末及公眾假期 14:00–23:00',
      rules: [
        '一般預設 4 人成團，可於開局時自訂人數上限',
        '報名時可順便寫上預計到達時間（例如 `19:00`）或想玩的遊戲',
        '完局後請於網頁版「對局紀錄」選擇遊戲庫與群組人員記錄分數',
      ],
    },
    games: [
      { id: 1, name: '卡坦島 Catan', minPlayers: 3, maxPlayers: 4, scoringRule: 'highest', category: '策略交易' },
      { id: 2, name: '璀璨寶石 Splendor', minPlayers: 2, maxPlayers: 4, scoringRule: 'highest', category: '引擎構築' },
      { id: 3, name: '殖民火星 Terraforming Mars', minPlayers: 1, maxPlayers: 5, scoringRule: 'highest', category: '重策經營' },
      { id: 4, name: '翼展 Wingspan', minPlayers: 1, maxPlayers: 5, scoringRule: 'highest', category: '卡牌引擎' },
      { id: 5, name: '血染鐘樓 Blood on the Clocktower', minPlayers: 5, maxPlayers: 15, scoringRule: 'highest', category: '陣營推理' },
      { id: 6, name: '牛頭王 6 nimmt!', minPlayers: 2, maxPlayers: 10, scoringRule: 'lowest', category: '輕鬆派對' },
    ],
    members: [
      { phone: '85291234501', name: 'Wayne', source: 'whatsapp', inGroup: true, updatedAt: '2026-12-27T10:00:00Z' },
      { phone: '85291234502', name: 'Allan Koh', source: 'whatsapp', inGroup: true, updatedAt: '2026-12-27T10:00:00Z' },
      { phone: '85291234503', name: 'KY', source: 'whatsapp', inGroup: true, updatedAt: '2026-12-27T10:00:00Z' },
      { phone: '85291234504', name: 'kc', source: 'whatsapp', inGroup: true, updatedAt: '2026-12-27T10:00:00Z' },
      { phone: '85291234505', name: 'Janette@bg', source: 'whatsapp', inGroup: true, updatedAt: '2026-12-27T10:00:00Z' },
      { phone: '85291234506', name: 'Lara@botc', source: 'whatsapp', inGroup: true, updatedAt: '2026-12-27T10:00:00Z' },
    ],
    sessions: [
      {
        id: '2026-12-28',
        dateKey: '28/12',
        isoDate: '2026-12-28',
        weekday: '星期一',
        title: '平日收工 Board Game 局',
        maxPlayers: 4,
        host: 'Wayne',
        players: [
          { name: 'Wayne', memberPhone: '85291234501', note: '', joinedAt: '2026-12-27T10:00:00Z' },
          { name: 'Allan Koh', memberPhone: '85291234502', note: '', joinedAt: '2026-12-27T11:15:00Z' },
          { name: 'KY', memberPhone: '85291234503', note: '19:00', joinedAt: '2026-12-27T12:00:00Z' },
          { name: 'kc', memberPhone: '85291234504', note: '', joinedAt: '2026-12-27T15:13:00Z' },
        ],
      },
      {
        id: '2026-12-29',
        dateKey: '29/12',
        isoDate: '2026-12-29',
        weekday: '星期二',
        title: '輕鬆策略局',
        maxPlayers: 4,
        host: 'Wayne',
        players: [{ name: 'Wayne', memberPhone: '85291234501', note: '', joinedAt: '2026-12-27T10:01:00Z' }],
      },
      {
        id: '2026-12-30',
        dateKey: '30/12',
        isoDate: '2026-12-30',
        weekday: '星期三',
        title: '中策 / 派對遊戲局',
        maxPlayers: 4,
        host: 'Wayne',
        players: [
          { name: 'Wayne', memberPhone: '85291234501', note: '', joinedAt: '2026-12-27T10:02:00Z' },
          { name: 'Allan Koh', memberPhone: '85291234502', note: '', joinedAt: '2026-12-27T13:30:00Z' },
        ],
      },
      {
        id: '2027-01-03',
        dateKey: '3/1',
        isoDate: '2027-01-03',
        weekday: '星期日',
        title: '週末全日桌遊局',
        maxPlayers: 4,
        host: 'Wayne',
        players: [{ name: 'Wayne', memberPhone: '85291234501', note: '', joinedAt: '2026-12-27T10:03:00Z' }],
      },
    ],
    matches: [
      {
        id: 1,
        dateKey: '28/12',
        isoDate: '2026-12-28',
        weekday: '星期一',
        gameId: 1,
        recordedBy: 'Wayne',
        createdAt: '2026-12-28T23:10:00Z',
        results: [
          { memberPhone: '85291234501', score: 10 },
          { memberPhone: '85291234503', score: 9 },
          { memberPhone: '85291234502', score: 8 },
          { memberPhone: '85291234504', score: 7 },
        ],
      },
    ],
  };
}

export class BookingStore {
  constructor({ filePath = null, initialData = null, referenceDate = () => new Date() } = {}) {
    this.filePath = filePath;
    this.referenceDate = referenceDate;
    const defaults = createDefaultData();
    this.data = initialData ? structuredClone(initialData) : this._load();
    if (!Array.isArray(this.data.games) || !this.data.games.length) {
      this.data.games = structuredClone(defaults.games);
    }
    if (!Array.isArray(this.data.members)) {
      this.data.members = structuredClone(defaults.members);
    }
    if (!Array.isArray(this.data.matches)) {
      this.data.matches = [];
    }
    this._sortAll();
  }

  _load() {
    if (this.filePath && fs.existsSync(this.filePath)) {
      try {
        const raw = fs.readFileSync(this.filePath, 'utf-8');
        return JSON.parse(raw);
      } catch {
        // fallback
      }
    }
    return createDefaultData();
  }

  _save() {
    this._sortAll();
    if (!this.filePath) return;
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    fs.writeFileSync(this.filePath, JSON.stringify(this.data, null, 2), 'utf-8');
  }

  _sortAll() {
    this.data.sessions.sort((a, b) => a.isoDate.localeCompare(b.isoDate));
    this.data.matches.sort(
      (a, b) => b.isoDate.localeCompare(a.isoDate) || Number(b.id) - Number(a.id)
    );
  }

  _ensureMemberByPhone(rawPhone, rawName, source = 'whatsapp') {
    const phone = normalizePhone(rawPhone);
    if (!phone) return '';
    const cleanName = String(rawName || '').trim() || `群友 ${phone.slice(-4)}`;
    const existing = this.data.members.find((m) => m.phone === phone);
    if (!existing) {
      this.data.members.push({
        phone,
        name: cleanName,
        source,
        inGroup: true,
        updatedAt: new Date().toISOString(),
      });
    } else if (
      cleanName &&
      !/^群友\s*\d+$/.test(cleanName) &&
      (/^群友\s*\d+$/.test(existing.name) || existing.name === existing.phone)
    ) {
      existing.name = cleanName;
      existing.updatedAt = new Date().toISOString();
    }
    return phone;
  }

  getState() {
    const state = structuredClone(this.data);
    state.members = state.members.map((m) => ({
      ...m,
      phoneDisplay: formatPhoneDisplay(m.phone),
    }));
    const memberByPhone = new Map(state.members.map((m) => [m.phone, m]));
    const gameById = new Map(state.games.map((g) => [Number(g.id), g]));

    state.matches = state.matches.map((m) => {
      const game = gameById.get(Number(m.gameId));
      const scoringRule = game?.scoringRule || 'highest';
      const enriched = (m.results || []).map((r) => {
        const mem = memberByPhone.get(r.memberPhone);
        return {
          memberPhone: r.memberPhone,
          phoneDisplay: formatPhoneDisplay(r.memberPhone),
          name: mem ? mem.name : r.name || formatPhoneDisplay(r.memberPhone),
          score: Number(r.score),
        };
      });
      return {
        ...m,
        gameName: game ? game.name : `遊戲 #${m.gameId}`,
        gameNote: m.gameNote || '',
        scoringRule,
        results: rankMatchResults(enriched, scoringRule),
      };
    });

    return state;
  }

  // === Games DB ===
  addGame({ name, minPlayers = 2, maxPlayers = 4, scoringRule = 'highest', category = '' }) {
    const cleanName = String(name || '').trim();
    if (!cleanName) return { ok: false, error: '請輸入遊戲名稱。' };
    if (this.data.games.some((g) => g.name.toLowerCase() === cleanName.toLowerCase())) {
      return { ok: false, error: `遊戲庫內已有「${cleanName}」。` };
    }
    const minP = Math.max(1, Math.min(30, Number(minPlayers) || 2));
    const maxP = Math.max(minP, Math.min(30, Number(maxPlayers) || 4));
    const nextId = this.data.games.reduce((mx, g) => Math.max(mx, Number(g.id) || 0), 0) + 1;
    const game = {
      id: nextId,
      name: cleanName,
      minPlayers: minP,
      maxPlayers: maxP,
      scoringRule: scoringRule === 'lowest' ? 'lowest' : 'highest',
      category: String(category || '').trim(),
      createdAt: new Date().toISOString(),
    };
    this.data.games.push(game);
    this._save();
    return { ok: true, game: structuredClone(game) };
  }

  updateGame({ id, name, minPlayers, maxPlayers, scoringRule, category }) {
    const game = this.data.games.find((g) => Number(g.id) === Number(id));
    if (!game) return { ok: false, error: '找不到該款遊戲紀錄。' };
    const cleanName = String(name ?? game.name).trim();
    if (!cleanName) return { ok: false, error: '遊戲名稱不可為空。' };
    if (
      this.data.games.some(
        (g) => Number(g.id) !== Number(id) && g.name.toLowerCase() === cleanName.toLowerCase()
      )
    ) {
      return { ok: false, error: `遊戲名稱「${cleanName}」已被使用。` };
    }
    game.name = cleanName;
    game.minPlayers = Math.max(1, Math.min(30, Number(minPlayers ?? game.minPlayers) || 2));
    game.maxPlayers = Math.max(
      game.minPlayers,
      Math.min(30, Number(maxPlayers ?? game.maxPlayers) || 4)
    );
    if (scoringRule !== undefined) {
      game.scoringRule = scoringRule === 'lowest' ? 'lowest' : 'highest';
    }
    if (category !== undefined) {
      game.category = String(category).trim();
    }
    this._save();
    return { ok: true, game: structuredClone(game) };
  }

  deleteGame({ id }) {
    const gameId = Number(id);
    const usedCount = this.data.matches.filter((m) => Number(m.gameId) === gameId).length;
    if (usedCount > 0) {
      return {
        ok: false,
        error: `此遊戲已有 ${usedCount} 場對局紀錄綁定，無法直接刪除。`,
      };
    }
    this.data.games = this.data.games.filter((g) => Number(g.id) !== gameId);
    this._save();
    return { ok: true };
  }

  // === Members DB (keyed by WhatsApp phone) ===
  upsertMember({ phone: rawPhone, name, source = 'manual', inGroup = true }) {
    const phone = normalizePhone(rawPhone);
    if (!phone) {
      return { ok: false, error: '請輸入有效的 WhatsApp 電話號碼。' };
    }
    const cleanName = String(name || '').trim();
    if (!cleanName) {
      return { ok: false, error: '請輸入成員顯示名稱／群組暱稱。' };
    }

    const existing = this.data.members.find((m) => m.phone === phone);
    const now = new Date().toISOString();
    if (existing) {
      existing.name = cleanName;
      existing.inGroup = Boolean(inGroup);
      existing.updatedAt = now;
    } else {
      this.data.members.push({
        phone,
        name: cleanName,
        source: source === 'whatsapp' ? 'whatsapp' : 'manual',
        inGroup: Boolean(inGroup),
        updatedAt: now,
      });
    }

    for (const s of this.data.sessions) {
      for (const p of s.players) {
        if (p.memberPhone === phone) p.name = cleanName;
      }
    }
    this._save();
    return {
      ok: true,
      member: {
        phone,
        phoneDisplay: formatPhoneDisplay(phone),
        name: cleanName,
        source: existing ? existing.source : source,
        inGroup: Boolean(inGroup),
      },
    };
  }

  syncGroupMembers(incoming = [], { replaceGroupMembership = false } = {}) {
    if (!Array.isArray(incoming)) return { ok: false, error: 'members 必須為陣列。' };
    if (replaceGroupMembership && incoming.length > 0) {
      for (const m of this.data.members) {
        if (m.source === 'whatsapp') m.inGroup = false;
      }
    }

    const now = new Date().toISOString();
    let syncedCount = 0;
    for (const item of incoming) {
      const phone = normalizePhone(item?.phone);
      if (!phone) continue;
      syncedCount += 1;
      const rawName = String(item?.name || '').trim();
      const isPlaceholder = !rawName || /^群友\s*\d+$/.test(rawName) || rawName === phone;
      const existing = this.data.members.find((m) => m.phone === phone);
      if (!existing) {
        this.data.members.push({
          phone,
          name: !isPlaceholder ? rawName : `群友 ${phone.slice(-4)}`,
          source: 'whatsapp',
          inGroup: true,
          updatedAt: now,
        });
      } else {
        if (!isPlaceholder && (/^群友\s*\d+$/.test(existing.name) || existing.name === phone)) {
          existing.name = rawName;
        }
        existing.inGroup = true;
        existing.updatedAt = now;
      }
    }
    this._save();
    return { ok: true, syncedCount };
  }

  deleteMember({ phone: rawPhone }) {
    const phone = normalizePhone(rawPhone);
    if (!phone) return { ok: false, error: '電話號碼格式不正確。' };
    const usedCount = this.data.matches.filter((m) =>
      (m.results || []).some((r) => r.memberPhone === phone)
    ).length;
    if (usedCount > 0) {
      return {
        ok: false,
        error: `此電話成員已有 ${usedCount} 場對局紀錄綁定，無法直接刪除。`,
      };
    }
    this.data.members = this.data.members.filter((m) => m.phone !== phone);
    this._save();
    return { ok: true };
  }

  // === Sessions ===
  findSession(rawDate) {
    const normalized = normalizeDateInput(rawDate, this.referenceDate());
    if (!normalized) return null;
    return (
      this.data.sessions.find(
        (s) => s.dateKey === normalized.dateKey || s.isoDate === normalized.isoDate
      ) || null
    );
  }

  createSession({ rawDate, maxPlayers = 4, title = '', host, hostPhone = '', hostNote = '' }) {
    const normalized = normalizeDateInput(rawDate, this.referenceDate());
    if (!normalized) {
      return { ok: false, error: '日期格式不正確，請使用 `日/月` 格式（例如 `4/1` 或 `28/12`）。' };
    }

    const existing = this.findSession(normalized.dateKey);
    if (existing) {
      return {
        ok: false,
        error: `${existing.dateKey} (${existing.weekday}) 已經有局，直接輸入 \`+1 ${existing.dateKey}\` 即可加入！`,
      };
    }

    const resolvedPhone = this._ensureMemberByPhone(hostPhone, host);
    const limit = Math.max(2, Math.min(20, Number(maxPlayers) || 4));
    const session = {
      id: normalized.isoDate,
      dateKey: normalized.dateKey,
      isoDate: normalized.isoDate,
      weekday: normalized.weekday,
      title: title.trim() || '自由約開 Game',
      maxPlayers: limit,
      host: host || '群友',
      players: host
        ? [
            {
              name: host,
              memberPhone: resolvedPhone,
              note: hostNote.trim(),
              joinedAt: new Date().toISOString(),
            },
          ]
        : [],
    };

    this.data.sessions.push(session);
    this._save();
    return { ok: true, session: structuredClone(session) };
  }

  joinSession({ rawDate, playerName, memberPhone = '', note = '' }) {
    const session = this.findSession(rawDate);
    if (!session) {
      return {
        ok: false,
        error: `找不到 ${rawDate} 的開局。你可以先輸入 \`/局\` 查看現有日期，或用 \`/開局 ${rawDate}\` 開新局。`,
      };
    }

    const cleanName = playerName.trim();
    const cleanNote = note.trim();
    const resolvedPhone = this._ensureMemberByPhone(memberPhone, cleanName);

    const existingPlayer = session.players.find(
      (p) =>
        (resolvedPhone && p.memberPhone === resolvedPhone) ||
        p.name.toLowerCase() === cleanName.toLowerCase()
    );

    if (existingPlayer) {
      if (resolvedPhone && !existingPlayer.memberPhone) {
        existingPlayer.memberPhone = resolvedPhone;
      }
      if (cleanNote !== existingPlayer.note && cleanNote !== '') {
        existingPlayer.note = cleanNote;
        this._save();
        return {
          ok: true,
          updatedNote: true,
          becameFull: false,
          session: structuredClone(session),
        };
      }
      return {
        ok: false,
        error: `${cleanName} 已經在 ${session.dateKey} (${session.weekday}) 的名單內！如需更新時間備註，可輸入 \`+1 ${session.dateKey} 19:30\`。`,
      };
    }

    if (session.players.length >= session.maxPlayers) {
      return {
        ok: false,
        error: `${session.dateKey} (${session.weekday}) 已經滿人（${session.players.length}/${session.maxPlayers}）！請輸入 \`/局\` 查看其他有空位的日子。`,
      };
    }

    session.players.push({
      name: cleanName,
      memberPhone: resolvedPhone,
      note: cleanNote,
      joinedAt: new Date().toISOString(),
    });
    const becameFull = session.players.length === session.maxPlayers;
    this._save();

    return {
      ok: true,
      updatedNote: false,
      becameFull,
      session: structuredClone(session),
    };
  }

  leaveSession({ rawDate, playerName, memberPhone = '' }) {
    const session = this.findSession(rawDate);
    if (!session) {
      return { ok: false, error: `找不到 ${rawDate} 的開局。` };
    }

    const normPhone = normalizePhone(memberPhone) || '';
    const idx = session.players.findIndex(
      (p) =>
        (normPhone && p.memberPhone === normPhone) ||
        p.name.toLowerCase() === playerName.trim().toLowerCase()
    );
    if (idx === -1) {
      return {
        ok: false,
        error: `${playerName} 目前不在 ${session.dateKey} (${session.weekday}) 的名單內。`,
      };
    }

    session.players.splice(idx, 1);
    this._save();
    return { ok: true, session: structuredClone(session) };
  }

  switchSession({ fromDate, toDate, playerName, memberPhone = '', note = null }) {
    const source = this.findSession(fromDate);
    if (!source) return { ok: false, error: `找不到原日期 ${fromDate} 的開局。` };
    const target = this.findSession(toDate);
    if (!target) {
      return {
        ok: false,
        error: `找不到目標日期 ${toDate} 的開局，請先確認日期或用 \`/開局 ${toDate}\` 建立。`,
      };
    }
    if (source.isoDate === target.isoDate) {
      return { ok: false, error: '原日期與目標日期相同，無需轉場。' };
    }

    const normPhone = this._ensureMemberByPhone(memberPhone, playerName);
    const srcIdx = source.players.findIndex(
      (p) =>
        (normPhone && p.memberPhone === normPhone) ||
        p.name.toLowerCase() === playerName.trim().toLowerCase()
    );
    if (srcIdx === -1) {
      return {
        ok: false,
        error: `${playerName} 不在 ${source.dateKey} 的名單內，如需直接報名 ${target.dateKey} 請輸入 \`+1 ${target.dateKey}\`。`,
      };
    }

    const candidatePhone = source.players[srcIdx].memberPhone || normPhone;
    const alreadyInTarget = target.players.some(
      (p) =>
        (candidatePhone && p.memberPhone === candidatePhone) ||
        p.name.toLowerCase() === playerName.trim().toLowerCase()
    );
    if (alreadyInTarget) {
      return { ok: false, error: `${playerName} 已經在 ${target.dateKey} 的名單內了！` };
    }

    if (target.players.length >= target.maxPlayers) {
      return {
        ok: false,
        error: `目標日期 ${target.dateKey} (${target.weekday}) 已滿人（${target.players.length}/${target.maxPlayers}），因此未動用你原本在 ${source.dateKey} 的位置。`,
      };
    }

    const [moved] = source.players.splice(srcIdx, 1);
    const nextNote = note !== null && note !== '' ? note.trim() : moved.note;
    target.players.push({
      name: moved.name,
      memberPhone: candidatePhone,
      note: nextNote,
      joinedAt: new Date().toISOString(),
    });
    const becameFull = target.players.length === target.maxPlayers;
    this._save();

    return {
      ok: true,
      fromSession: structuredClone(source),
      toSession: structuredClone(target),
      becameFull,
    };
  }

  deleteSession({ rawDate }) {
    const session = this.findSession(rawDate);
    if (!session) return { ok: false, error: `找不到 ${rawDate} 的開局。` };
    this.data.sessions = this.data.sessions.filter((s) => s.isoDate !== session.isoDate);
    this._save();
    return { ok: true, session: structuredClone(session) };
  }

  // === Web-Only Match Recording (Strictly linked to games DB & members phone DB) ===
  recordMatch({ rawDate = '', gameId, gameNote = '', results, recordedBy = '群友' }) {
    const ref = this.referenceDate();
    const fallbackDate = `${ref.getDate()}/${ref.getMonth() + 1}`;
    const normalized = normalizeDateInput(rawDate || fallbackDate, ref);
    if (!normalized) {
      return { ok: false, error: '日期格式不正確，請選擇有效日期。' };
    }

    const numericGameId = Number(gameId);
    const game = this.data.games.find((g) => Number(g.id) === numericGameId);
    if (!game) {
      return { ok: false, error: '所選遊戲不在遊戲資料庫內，請先從遊戲資料庫選取。' };
    }

    if (!Array.isArray(results) || results.length < 2) {
      return { ok: false, error: '請從參與人員資料庫至少選取 2 位成員並輸入分數。' };
    }

    const validPhones = new Set(this.data.members.map((m) => m.phone));
    const validatedResults = [];
    const seenPhones = new Set();

    for (const item of results) {
      const phone = normalizePhone(String(item?.memberPhone || item?.phone || ''));
      const scoreNum = Number(item?.score);
      if (!phone || !validPhones.has(phone)) {
        return {
          ok: false,
          error: `參與人員（${item?.memberPhone || '未選擇'}）不在人員資料庫內。`,
        };
      }
      if (seenPhones.has(phone)) {
        return { ok: false, error: `同一場對局內重複選取了相同電話成員（${formatPhoneDisplay(phone)}）。` };
      }
      if (!Number.isFinite(scoreNum)) {
        return { ok: false, error: '請輸入有效的數字分數。' };
      }
      seenPhones.add(phone);
      validatedResults.push({ memberPhone: phone, score: scoreNum });
    }

    const nextId =
      this.data.matches.reduce((max, m) => Math.max(max, Number(m.id) || 0), 0) + 1;

    this.data.matches.push({
      id: nextId,
      dateKey: normalized.dateKey,
      isoDate: normalized.isoDate,
      weekday: normalized.weekday,
      gameId: numericGameId,
      gameNote: String(gameNote || '').trim().slice(0, 160),
      recordedBy: String(recordedBy || '').trim() || '群友',
      createdAt: new Date().toISOString(),
      results: validatedResults,
    });
    this._save();

    const fullState = this.getState();
    const match = fullState.matches.find((m) => m.id === nextId);
    return { ok: true, match };
  }

  deleteMatch({ id }) {
    const matchId = Number(id);
    const existing = this.data.matches.find((m) => Number(m.id) === matchId);
    if (!existing) {
      return { ok: false, error: `找不到編號 #${id} 的對局紀錄。` };
    }
    this.data.matches = this.data.matches.filter((m) => Number(m.id) !== matchId);
    this._save();
    return { ok: true, deletedId: matchId };
  }

  updateVenueInfo(patch) {
    if (typeof patch.groupName === 'string' && patch.groupName.trim()) {
      this.data.groupName = patch.groupName.trim();
    }
    if (typeof patch.location === 'string' && patch.location.trim()) {
      this.data.venueInfo.location = patch.location.trim();
    }
    if (typeof patch.fee === 'string' && patch.fee.trim()) {
      this.data.venueInfo.fee = patch.fee.trim();
    }
    if (typeof patch.hours === 'string' && patch.hours.trim()) {
      this.data.venueInfo.hours = patch.hours.trim();
    }
    if (Array.isArray(patch.rules)) {
      this.data.venueInfo.rules = patch.rules.map((r) => String(r).trim()).filter(Boolean);
    }
    this._save();
    return structuredClone(this.data.venueInfo);
  }
}
