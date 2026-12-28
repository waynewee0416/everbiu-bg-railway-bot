import fs from 'node:fs';
import path from 'node:path';

const WEEKDAYS_ZH = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];

/**
 * 將輸入日期（例如 "28/12"、"2026-12-28"、"3/1"）標準化為 { dateKey: "D/M", isoDate: "YYYY-MM-DD", weekday: "星期X" }
 */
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
    // 支援香港常用 D/M 格式（例如 28/12, 3/1）
    day = Number(dmMatch[1]);
    month = Number(dmMatch[2]);
    // 跨年自動推算：如果目前是 11/12 月，輸入 1/2 月則視為明年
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
        '如需轉場或臨時退出，請盡早用 `-1` 或 `/轉` 更新名單方便大家補位',
      ],
    },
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
          { name: 'Wayne', note: '', joinedAt: '2026-12-27T10:00:00Z' },
          { name: 'Allan Koh', note: '', joinedAt: '2026-12-27T11:15:00Z' },
          { name: 'KY', note: '19:00', joinedAt: '2026-12-27T12:00:00Z' },
          { name: 'kc', note: '', joinedAt: '2026-12-27T15:13:00Z' },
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
        players: [{ name: 'Wayne', note: '', joinedAt: '2026-12-27T10:01:00Z' }],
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
          { name: 'Wayne', note: '', joinedAt: '2026-12-27T10:02:00Z' },
          { name: 'Allan Koh', note: '', joinedAt: '2026-12-27T13:30:00Z' },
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
        players: [{ name: 'Wayne', note: '', joinedAt: '2026-12-27T10:03:00Z' }],
      },
    ],
  };
}

export class BookingStore {
  constructor({ filePath = null, initialData = null, referenceDate = () => new Date() } = {}) {
    this.filePath = filePath;
    this.referenceDate = referenceDate;
    this.data = initialData ? structuredClone(initialData) : this._load();
    this._sortSessions();
  }

  _load() {
    if (this.filePath && fs.existsSync(this.filePath)) {
      try {
        const raw = fs.readFileSync(this.filePath, 'utf-8');
        return JSON.parse(raw);
      } catch {
        // 檔案損毀時退回預設資料
      }
    }
    return createDefaultData();
  }

  _save() {
    this._sortSessions();
    if (!this.filePath) return;
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    fs.writeFileSync(this.filePath, JSON.stringify(this.data, null, 2), 'utf-8');
  }

  _sortSessions() {
    this.data.sessions.sort((a, b) => a.isoDate.localeCompare(b.isoDate));
  }

  getState() {
    return structuredClone(this.data);
  }

  findSession(rawDate) {
    const normalized = normalizeDateInput(rawDate, this.referenceDate());
    if (!normalized) return null;
    return (
      this.data.sessions.find(
        (s) => s.dateKey === normalized.dateKey || s.isoDate === normalized.isoDate
      ) || null
    );
  }

  createSession({ rawDate, maxPlayers = 4, title = '', host, hostNote = '' }) {
    const normalized = normalizeDateInput(rawDate, this.referenceDate());
    if (!normalized) {
      return { ok: false, error: '日期格式不正確，請使用 `日/月` 格式（例如 `4/1` 或 `28/12`）。' };
    }

    const existing = this.findSession(normalized.dateKey);
    if (existing) {
      return { ok: false, error: `${existing.dateKey} (${existing.weekday}) 已經有局，直接輸入 \`+1 ${existing.dateKey}\` 即可加入！` };
    }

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
        ? [{ name: host, note: hostNote.trim(), joinedAt: new Date().toISOString() }]
        : [],
    };

    this.data.sessions.push(session);
    this._save();
    return { ok: true, session: structuredClone(session) };
  }

  joinSession({ rawDate, playerName, note = '' }) {
    const session = this.findSession(rawDate);
    if (!session) {
      return {
        ok: false,
        error: `找不到 ${rawDate} 的開局。你可以先輸入 \`/局\` 查看現有日期，或用 \`/開局 ${rawDate}\` 開新局。`,
      };
    }

    const cleanName = playerName.trim();
    const cleanNote = note.trim();
    const existingPlayer = session.players.find(
      (p) => p.name.toLowerCase() === cleanName.toLowerCase()
    );

    if (existingPlayer) {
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

  leaveSession({ rawDate, playerName }) {
    const session = this.findSession(rawDate);
    if (!session) {
      return { ok: false, error: `找不到 ${rawDate} 的開局。` };
    }

    const idx = session.players.findIndex(
      (p) => p.name.toLowerCase() === playerName.trim().toLowerCase()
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

  switchSession({ fromDate, toDate, playerName, note = null }) {
    const source = this.findSession(fromDate);
    if (!source) {
      return { ok: false, error: `找不到原日期 ${fromDate} 的開局。` };
    }
    const target = this.findSession(toDate);
    if (!target) {
      return { ok: false, error: `找不到目標日期 ${toDate} 的開局，請先確認日期或用 \`/開局 ${toDate}\` 建立。` };
    }
    if (source.isoDate === target.isoDate) {
      return { ok: false, error: '原日期與目標日期相同，無需轉場。' };
    }

    const srcIdx = source.players.findIndex(
      (p) => p.name.toLowerCase() === playerName.trim().toLowerCase()
    );
    if (srcIdx === -1) {
      return {
        ok: false,
        error: `${playerName} 不在 ${source.dateKey} 的名單內，如需直接報名 ${target.dateKey} 請輸入 \`+1 ${target.dateKey}\`。`,
      };
    }

    const alreadyInTarget = target.players.some(
      (p) => p.name.toLowerCase() === playerName.trim().toLowerCase()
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
    if (!session) {
      return { ok: false, error: `找不到 ${rawDate} 的開局。` };
    }
    this.data.sessions = this.data.sessions.filter((s) => s.isoDate !== session.isoDate);
    this._save();
    return { ok: true, session: structuredClone(session) };
  }

  updateVenueInfo(patch) {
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
