/**
 * WhatsApp 群組指令解析與格式化引擎
 * 注意：記局（記錄對局分數）功能已取消 Chatbot 指令，統一於網頁版選取「遊戲資料庫」與「群組人員電話資料庫」進行。
 */

export function formatScoreValue(score) {
  const num = Number(score);
  return Number.isInteger(num) ? String(num) : String(Number(num.toFixed(2)));
}

export function formatSessionBlock(session) {
  const count = session.players.length;
  const remaining = Math.max(0, session.maxPlayers - count);
  const statusTag =
    remaining === 0
      ? `✅ 已成團 ${count}/${session.maxPlayers}`
      : `🪑 ${count}/${session.maxPlayers}（缺 ${remaining} 人）`;
  const titleLine =
    session.title && session.title !== '自由約開 Game' ? `｜${session.title}` : '';

  const lines = [`📅 *${session.dateKey} (${session.weekday})*${titleLine} [${statusTag}]`];

  for (let i = 0; i < session.maxPlayers; i++) {
    const player = session.players[i];
    if (player) {
      const noteText = player.note ? ` (${player.note})` : '';
      lines.push(`${i + 1}. ${player.name}${noteText}`);
    } else {
      lines.push(`${i + 1}. `);
    }
  }

  return lines.join('\n');
}

export function formatMatchBlock(match) {
  const medals = ['🥇', '🥈', '🥉'];
  const gameTitle = match.gameName || match.game || '桌遊對局';
  const ruleHint = match.scoringRule === 'lowest' ? '（低分勝）' : '';
  const lines = [
    `🏆 *#${match.id}｜${match.dateKey} (${match.weekday}) — ${gameTitle}${ruleHint}*`,
  ];
  if (match.gameNote) {
    lines.push(`🧩 擴充／備註：${match.gameNote}`);
  }
  (match.results || []).forEach((r, idx) => {
    const prefix = medals[idx] || `${idx + 1}.`;
    const crown = r.isWinner ? ' 👑' : '';
    lines.push(`${prefix} ${r.name}：*${formatScoreValue(r.score)}* 分${crown}`);
  });
  return lines.join('\n');
}

export function formatMatchList(state, query = '', webUrl = '') {
  const matches = state.matches || [];
  const q = query.trim().toLowerCase();
  const filtered = q
    ? matches.filter(
        (m) =>
          (m.gameName || m.game || '').toLowerCase().includes(q) ||
          (m.gameNote || '').toLowerCase().includes(q) ||
          m.dateKey.toLowerCase().includes(q) ||
          m.isoDate.includes(q) ||
          (m.results || []).some(
            (r) => r.name.toLowerCase().includes(q) || (r.memberPhone || '').includes(q)
          )
      )
    : matches;

  const webHint = webUrl ? `\n🌐 前往網頁版記錄新對局：${webUrl}` : '\n💡 新增對局紀錄請於網頁版看板進行。';

  if (!filtered.length) {
    const emptyMsg = q
      ? `找不到符合「${query.trim()}」的對局紀錄。`
      : '目前暫時未有對局紀錄。';
    return `🏆 *${state.groupName} — 對局戰績紀錄*\n\n${emptyMsg}${webHint}`;
  }

  const shown = filtered.slice(0, 8);
  const titleSuffix = q ? `（篩選：${query.trim()}）` : `（最近 ${shown.length} 場）`;
  const body = shown.map(formatMatchBlock).join('\n\n');
  const moreHint =
    filtered.length > shown.length
      ? `\n\n_（尚有 ${filtered.length - shown.length} 場較早紀錄，可到網頁版查看完整列表）_`
      : '';

  return (
    `🏆 *${state.groupName} — 對局戰績紀錄* ${titleSuffix}\n\n` +
    `${body}${moreHint}\n` +
    webHint
  );
}

export function formatAllSessions(state, webUrl = '') {
  if (!state.sessions.length) {
    const webLine = webUrl ? `\n🌐 預約與記局網頁：${webUrl}` : '';
    return (
      `🎲 *${state.groupName} — 約開 Game 名單*\n\n` +
      `目前暫時未有開局日期。\n` +
      `輸入 \`/開局 4/1\` 或 \`/開局 4/1 4人 Catan\` 立即發起第一局！` +
      webLine
    );
  }

  const header = `🎲 *${state.groupName} — 約開 Game 名單*\n`;
  const body = state.sessions.map(formatSessionBlock).join('\n\n');
  const webHint = webUrl ? `\n🌐 網頁版預約／記錄對局：${webUrl}` : '';
  const footer =
    `\n\n💡 快速指令：\n` +
    `• \`+1 29/12 19:00\` 加入並備註｜\`-1 29/12\` 退出\n` +
    `• \`/轉 29/12 30/12\` 轉場｜\`/開局 4/1 6人 血染鐘樓\` 開新局\n` +
    `• \`/戰績\` 查看對局戰績｜\`/地點\` 查場地` +
    webHint;

  return `${header}\n${body}${footer}`;
}

export function formatVenueInfo(state) {
  const { venueInfo } = state;
  const rulesText = (venueInfo.rules || []).map((r, i) => `${i + 1}. ${r}`).join('\n');
  return (
    `📍 *${state.groupName} — 場地與群組資訊*\n\n` +
    `🏠 *地點*：${venueInfo.location}\n` +
    `💰 *收費*：${venueInfo.fee}\n` +
    `🕒 *時間*：${venueInfo.hours}\n\n` +
    `📋 *約局規則*：\n${rulesText}\n\n` +
    `_（管理員可用 \`/設定地點 ...\`、\`/設定收費 ...\` 更新）_`
  );
}

export function formatHelp(webUrl = '') {
  const webLine = webUrl
    ? `\n🌐 *網頁版看板（預約／遊戲庫／記錄對局）*：\n${webUrl}\n`
    : '\n💡 _記錄對局戰績請於網頁版看板進行（對應遊戲資料庫與群組電話人員庫）。_\n';
  return (
    `🤖 *Everbiu BG 約局小幫手 — 指令一覽*\n\n` +
    `📋 *瀏覽約局與戰績*\n` +
    `• \`/局\` 或 \`/列表\` — 查看所有開局日期與空位\n` +
    `• \`/戰績\` 或 \`/戰績 Catan\` — 查看已記錄的對局戰績\n\n` +
    `✋ *報名 / 退出 / 轉場*\n` +
    `• \`+1 29/12\` — 加入該日開局\n` +
    `• \`+1 29/12 19:00 Catan\` — 加入並加上到達時間／遊戲備註\n` +
    `• \`-1 29/12\` — 退出該日開局\n` +
    `• \`/轉 29/12 30/12\` — 由一日直接轉場到另一日\n\n` +
    `🆕 *開新局 / 刪局*\n` +
    `• \`/開局 4/1\` — 開新局（預設 4 人）\n` +
    `• \`/開局 4/1 6人 血染鐘樓\` — 自訂人數上限與遊戲\n` +
    `• \`/刪局 4/1\` — 取消該日開局\n\n` +
    `📍 *固定資訊*\n` +
    `• \`/地點\`、\`/收費\`、\`/規則\` — 查看場地地點、收費與規則\n` +
    `• \`/設定地點 新地址\` — 更新場地地點` +
    webLine
  );
}

function parseCreateArgs(rest) {
  const tokens = rest.trim().split(/\s+/).filter(Boolean);
  if (!tokens.length) return null;

  const rawDate = tokens[0];
  let maxPlayers = 4;
  const titleParts = [];

  for (let i = 1; i < tokens.length; i++) {
    const t = tokens[i];
    const limitMatch = t.match(/^(\d{1,2})\s*(?:人|位|p|P)$/);
    if (limitMatch) {
      maxPlayers = Number(limitMatch[1]);
    } else {
      titleParts.push(t);
    }
  }

  return {
    rawDate,
    maxPlayers,
    title: titleParts.join(' '),
  };
}

export class BotEngine {
  constructor(store, { webUrl = '' } = {}) {
    this.store = store;
    this.webUrl = webUrl;
  }

  /**
   * 非同步處理群組文字訊息。若並非 Bot 指令則回傳 null（保持安靜不打擾日常聊天）。
   */
  async handleMessage({ text, senderName = '群友', senderPhone = '' }) {
    if (!text || typeof text !== 'string') return null;
    const raw = text.trim();
    if (!raw) return null;

    try {
      // 0. 已取消 Chatbot 記局與刪戰績指令：引導群友前往網頁版選取遊戲庫與人員庫記分
      if (
        /^[\/!](?:記局|記錄對局|記錄|記分|記戰績|record|刪戰績|刪除戰績|刪對局|刪除對局|delmatch)(?:\s|$)/i.test(
          raw
        )
      ) {
        const linkPart = this.webUrl ? `\n👉 請前往網頁版操作：${this.webUrl}` : '';
        return {
          reply:
            `ℹ️ 已取消 Chatbot 記局指令！\n` +
            `為確保對局對應「遊戲資料庫」與「群組人員電話資料庫」，記局請統一在網頁版進行。${linkPart}`,
          mutated: false,
          event: 'web_only_notice',
        };
      }

      // 1. 快捷加入：+1 29/12 [備註] 或 /加入 29/12 [備註]
      const joinMatch = raw.match(
        /^(?:\+1|[\/!]?(?:加入|報名|join))\s+(\d{1,2}[\/\-]\d{1,2}(?:[\/\-]\d{2,4})?)(?:\s+(.+))?$/i
      );
      if (joinMatch) {
        const rawDate = joinMatch[1];
        const note = (joinMatch[2] || '').replace(/^[（(]|[）)]$/g, '').trim();
        const res = await this.store.joinSession({
          rawDate,
          playerName: senderName,
          memberPhone: senderPhone,
          note,
        });
        if (!res.ok) return { reply: `⚠️ ${res.error}`, mutated: false };

        const actionTitle = res.updatedNote
          ? `📝 已更新 *${senderName}* 在 *${res.session.dateKey}* 的備註`
          : `✅ *${senderName}* 已加入 *${res.session.dateKey} (${res.session.weekday})*！`;
        const fullBanner = res.becameFull
          ? `\n🎉 *${res.session.dateKey} 滿 ${res.session.maxPlayers} 人成團啦！*`
          : '';

        return {
          reply: `${actionTitle}${fullBanner}\n\n${formatSessionBlock(res.session)}`,
          mutated: true,
          event: 'join',
        };
      }

      // 2. 快捷退出：-1 29/12 或 /退出 29/12
      const leaveMatch = raw.match(
        /^(?:-1|[\/!]?(?:退出|取消|離開|leave))\s+(\d{1,2}[\/\-]\d{1,2}(?:[\/\-]\d{2,4})?)$/i
      );
      if (leaveMatch) {
        const rawDate = leaveMatch[1];
        const res = await this.store.leaveSession({
          rawDate,
          playerName: senderName,
          memberPhone: senderPhone,
        });
        if (!res.ok) return { reply: `⚠️ ${res.error}`, mutated: false };

        return {
          reply: `👋 *${senderName}* 已退出 *${res.session.dateKey} (${res.session.weekday})*。\n\n${formatSessionBlock(res.session)}`,
          mutated: true,
          event: 'leave',
        };
      }

      // 3. 轉場：/轉 29/12 30/12 [新備註]
      const switchMatch = raw.match(
        /^[\/!]?(?:轉場|轉|換日|switch)\s+(\d{1,2}[\/\-]\d{1,2}(?:[\/\-]\d{2,4})?)\s+(?:到|去|->|→)?\s*(\d{1,2}[\/\-]\d{1,2}(?:[\/\-]\d{2,4})?)(?:\s+(.+))?$/i
      );
      if (switchMatch) {
        const fromDate = switchMatch[1];
        const toDate = switchMatch[2];
        const note = switchMatch[3] ? switchMatch[3].replace(/^[（(]|[）)]$/g, '').trim() : null;
        const res = await this.store.switchSession({
          fromDate,
          toDate,
          playerName: senderName,
          memberPhone: senderPhone,
          note,
        });
        if (!res.ok) return { reply: `⚠️ ${res.error}`, mutated: false };

        const fullBanner = res.becameFull
          ? `\n🎉 *${res.toSession.dateKey} 滿 ${res.toSession.maxPlayers} 人成團啦！*`
          : '';
        return {
          reply:
            `🔄 *${senderName}* 已由 *${res.fromSession.dateKey}* 轉場到 *${res.toSession.dateKey}*！${fullBanner}\n\n` +
            `${formatSessionBlock(res.fromSession)}\n\n${formatSessionBlock(res.toSession)}`,
          mutated: true,
          event: 'switch',
        };
      }

      // 4. 開新局：/開局 4/1 [6人] [遊戲名]
      const createMatch = raw.match(/^[\/!](?:開局|開新局|新增|new|open)\s+(.+)$/i);
      if (createMatch) {
        const parsed = parseCreateArgs(createMatch[1]);
        if (!parsed) {
          return {
            reply: '⚠️ 請提供日期，例如：`/開局 4/1` 或 `/開局 4/1 6人 血染鐘樓`',
            mutated: false,
          };
        }
        const res = await this.store.createSession({
          rawDate: parsed.rawDate,
          maxPlayers: parsed.maxPlayers,
          title: parsed.title,
          host: senderName,
          hostPhone: senderPhone,
        });
        if (!res.ok) return { reply: `⚠️ ${res.error}`, mutated: false };

        return {
          reply: `🆕 *${senderName}* 開咗新局！\n\n${formatSessionBlock(res.session)}\n\n想玩嘅朋友輸入 \`+1 ${res.session.dateKey}\` 即可加入！`,
          mutated: true,
          event: 'create',
        };
      }

      // 5. 刪局：/刪局 4/1
      const deleteMatch = raw.match(
        /^[\/!](?:刪局|刪除開局|取消開局|delete)\s+(\d{1,2}[\/\-]\d{1,2}(?:[\/\-]\d{2,4})?)$/i
      );
      if (deleteMatch) {
        const res = await this.store.deleteSession({ rawDate: deleteMatch[1] });
        if (!res.ok) return { reply: `⚠️ ${res.error}`, mutated: false };
        return {
          reply: `🗑️ 已取消 *${res.session.dateKey} (${res.session.weekday})* 的開局。`,
          mutated: true,
          event: 'delete',
        };
      }

      // 6. 唯讀查詢對局戰績：/戰績 [搜尋關鍵字] 或 /對局
      const listMatchesMatch = raw.match(
        /^[\/!](?:戰績|對局|對局紀錄|對局記錄|戰績表|matches|scores)(?:\s+(.+))?$/i
      );
      if (listMatchesMatch) {
        const state = await this.store.getState();
        return {
          reply: formatMatchList(state, listMatchesMatch[1] || '', this.webUrl),
          mutated: false,
          event: 'match_list',
        };
      }

      // 7. 瀏覽約局列表：/局、/列表、/約局、/list
      if (/^[\/!](?:局|列表|約局|名單|開局表|list|games?)$/i.test(raw)) {
        const state = await this.store.getState();
        return {
          reply: formatAllSessions(state, this.webUrl),
          mutated: false,
          event: 'list',
        };
      }

      // 8. 固定資訊查詢：/地點、/場地、/收費、/規則、/info，以及新人自然提問
      if (
        /^[\/!](?:地點|場地|地址|收費|規則|資訊|info|venue)$/i.test(raw) ||
        /(?:請問|想問).{0,6}(?:地點|場地|地址)(?:係邊|喺邊|在哪)/i.test(raw)
      ) {
        const state = await this.store.getState();
        return {
          reply: formatVenueInfo(state),
          mutated: false,
          event: 'venue',
        };
      }

      // 9. 更新固定資訊：/設定地點、/設定收費、/設定時間
      const setLocMatch = raw.match(/^[\/!]設定(?:地點|場地|地址)\s+(.+)$/i);
      if (setLocMatch) {
        await this.store.updateVenueInfo({ location: setLocMatch[1] });
        const state = await this.store.getState();
        return {
          reply: `✅ 已更新場地地點！\n\n${formatVenueInfo(state)}`,
          mutated: true,
          event: 'venue_update',
        };
      }

      const setFeeMatch = raw.match(/^[\/!]設定收費\s+(.+)$/i);
      if (setFeeMatch) {
        await this.store.updateVenueInfo({ fee: setFeeMatch[1] });
        const state = await this.store.getState();
        return {
          reply: `✅ 已更新收費資訊！\n\n${formatVenueInfo(state)}`,
          mutated: true,
          event: 'venue_update',
        };
      }

      const setHoursMatch = raw.match(/^[\/!]設定時間\s+(.+)$/i);
      if (setHoursMatch) {
        await this.store.updateVenueInfo({ hours: setHoursMatch[1] });
        const state = await this.store.getState();
        return {
          reply: `✅ 已更新開放時間！\n\n${formatVenueInfo(state)}`,
          mutated: true,
          event: 'venue_update',
        };
      }

      // 10. 指令說明：/幫助、/help、/指令
      if (/^[\/!](?:幫助|幫手|指令|說明|help|menu)$/i.test(raw)) {
        return {
          reply: formatHelp(this.webUrl),
          mutated: false,
          event: 'help',
        };
      }

      return null;
    } catch (err) {
      return {
        reply: `⚠️ 系統暫時無法連線至預約資料庫：${err?.message || String(err)}`,
        mutated: false,
        event: 'error',
      };
    }
  }
}
