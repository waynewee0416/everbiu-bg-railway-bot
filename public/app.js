const STORAGE_PHONE_KEY = 'everbiu_bg_member_phone';

let appState = null;
let latestWhatsappText = '';
let currentFilter = 'all';
let matchSearchQuery = '';
let gameSearchQuery = '';
let memberSearchQuery = '';
let returnToMatchModalAfterAdd = false;

const memberSelect = document.getElementById('currentMemberSelect');
const setupBanner = document.getElementById('setupBanner');
const toastEl = document.getElementById('toast');

memberSelect.addEventListener('change', () => {
  localStorage.setItem(STORAGE_PHONE_KEY, memberSelect.value);
  if (appState) {
    renderSessions();
    renderMatches();
    renderMembers();
  }
});

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatScore(score) {
  const num = Number(score);
  return Number.isInteger(num) ? String(num) : String(Number(num.toFixed(2)));
}

function formatMatchWhatsappText(match) {
  const medals = ['🥇', '🥈', '🥉'];
  const ruleHint = match.scoringRule === 'lowest' ? '（低分勝）' : '';
  const lines = [
    `🏆 *${appState?.groupName || 'Everbiu BG'} 對局戰績 #${match.id}*`,
    `📅 日期：${match.dateKey} (${match.weekday})`,
    `🎲 遊戲：*${match.gameName}*${ruleHint}`,
  ];
  if (match.gameNote) {
    lines.push(`🧩 擴充／備註：${match.gameNote}`);
  }
  lines.push('');
  (match.results || []).forEach((r, idx) => {
    const prefix = medals[idx] || `${idx + 1}.`;
    const crown = r.isWinner ? ' 👑' : '';
    lines.push(`${prefix} ${r.name}：*${formatScore(r.score)}* 分${crown}`);
  });
  return lines.join('\n');
}

function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.remove('hidden');
  clearTimeout(toastEl._timer);
  toastEl._timer = setTimeout(() => toastEl.classList.add('hidden'), 2600);
}

function openModal(id) {
  document.getElementById(id).classList.remove('hidden');
}

function closeModal(id) {
  document.getElementById(id).classList.add('hidden');
}

function switchTab(target) {
  document.querySelectorAll('.tab-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.tab === target);
  });
  document.getElementById('tabSessions').classList.toggle('hidden', target !== 'sessions');
  document.getElementById('tabMatches').classList.toggle('hidden', target !== 'matches');
  document.getElementById('tabGames').classList.toggle('hidden', target !== 'games');
  document.getElementById('tabMembers').classList.toggle('hidden', target !== 'members');
  document.getElementById('tabVenue').classList.toggle('hidden', target !== 'venue');
}

document.querySelectorAll('[data-close-modal]').forEach((btn) => {
  btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
});

document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) backdrop.classList.add('hidden');
  });
});

function getCurrentMember() {
  if (!appState) return null;
  const selectedPhone = memberSelect.value;
  if (!selectedPhone) return null;
  return (appState.members || []).find((m) => m.phone === selectedPhone) || null;
}

function requireCurrentMember() {
  const member = getCurrentMember();
  if (!member) {
    showToast('請先在上方「你的身分」選取成員，或點「＋ 登記電話」加入人員庫！');
    memberSelect.focus();
    return null;
  }
  return member;
}

async function apiRequest(path, method = 'GET', body = null) {
  const res = await fetch(path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({ ok: false, error: '回傳格式異常' }));
  if (!res.ok || !data.ok) {
    throw new Error(data.error || `請求失敗 (${res.status})`);
  }
  return data;
}

function populateIdentitySelector() {
  const members = appState?.members || [];
  const savedPhone = localStorage.getItem(STORAGE_PHONE_KEY) || memberSelect.value;

  memberSelect.innerHTML =
    '<option value="">選擇你的群組身分…</option>' +
    members
      .map(
        (m) =>
          `<option value="${escapeHtml(m.phone)}">${escapeHtml(m.name)} (${escapeHtml(m.phoneDisplay)})</option>`
      )
      .join('');

  if (savedPhone && members.some((m) => m.phone === savedPhone)) {
    memberSelect.value = savedPhone;
  } else if (members.length > 0 && !savedPhone) {
    memberSelect.value = '';
  }

  // 更新開新局的遊戲建議清單
  const datalist = document.getElementById('gamesDatalist');
  if (datalist) {
    datalist.innerHTML = (appState?.games || [])
      .map((g) => `<option value="${escapeHtml(g.name)}"></option>`)
      .join('');
  }
}

function applyPayload(payload) {
  appState = payload.state;
  latestWhatsappText = payload.whatsappText || '';
  setupBanner.classList.add('hidden');
  document.getElementById('groupNameHeading').textContent = appState.groupName;
  populateIdentitySelector();
  renderSessions();
  renderMatches();
  renderGames();
  renderMembers();
  renderVenueAndShare();
}

async function fetchState(silent = false) {
  try {
    const data = await apiRequest('/api/state');
    applyPayload(data);
    if (!silent) showToast('已同步最新資料');
  } catch (err) {
    setupBanner.textContent = `⚠️ ${err.message}`;
    setupBanner.classList.remove('hidden');
    document.getElementById('sessionsGrid').innerHTML =
      '<div class="empty-state">暫時無法載入資料，請查看上方提示。</div>';
  }
}

function isSamePlayer(playerEntry, currentMember) {
  if (!currentMember || !playerEntry) return false;
  if (playerEntry.memberPhone && playerEntry.memberPhone === currentMember.phone) return true;
  return playerEntry.name.toLowerCase() === currentMember.name.toLowerCase();
}

function renderSessions() {
  if (!appState) return;
  const me = getCurrentMember();
  const sessions = appState.sessions || [];
  const openCount = sessions.filter((s) => s.players.length < s.maxPlayers).length;
  const myCount = me
    ? sessions.filter((s) => s.players.some((p) => isSamePlayer(p, me))).length
    : 0;

  document.getElementById('statsSummary').innerHTML = `
    <span class="stat-pill">共 <strong>${sessions.length}</strong> 個開局日</span>
    <span class="stat-pill open">${openCount} 個尚有空位</span>
    ${me ? `<span class="stat-pill mine">你已報 ${myCount} 局</span>` : ''}
  `;

  const filtered = sessions.filter((s) => {
    const isFull = s.players.length >= s.maxPlayers;
    if (currentFilter === 'open') return !isFull;
    if (currentFilter === 'full') return isFull;
    return true;
  });

  const grid = document.getElementById('sessionsGrid');
  if (!filtered.length) {
    grid.innerHTML =
      '<div class="empty-state">暫無符合篩選條件的開局，點右上角「＋ 開新局」發起一局吧！</div>';
    return;
  }

  grid.innerHTML = filtered
    .map((s) => {
      const count = s.players.length;
      const remaining = Math.max(0, s.maxPlayers - count);
      const isFull = remaining === 0;
      const pct = Math.min(100, Math.round((count / s.maxPlayers) * 100));
      const myEntry = me && s.players.find((p) => isSamePlayer(p, me));

      let slotsHtml = '';
      for (let i = 0; i < s.maxPlayers; i++) {
        const p = s.players[i];
        if (p) {
          const isMe = isSamePlayer(p, me);
          slotsHtml += `
            <div class="slot-row ${isMe ? 'is-me' : ''}">
              <div class="slot-left">
                <span class="slot-index">${i + 1}.</span>
                <span class="slot-name">${escapeHtml(p.name)}</span>
                ${isMe ? '<span class="slot-me-tag">（你）</span>' : ''}
              </div>
              ${p.note ? `<span class="slot-note">${escapeHtml(p.note)}</span>` : ''}
            </div>
          `;
        } else {
          slotsHtml += `
            <div class="slot-row is-empty">
              <div class="slot-left">
                <span class="slot-index">${i + 1}.</span>
                <span>空位待加入</span>
              </div>
            </div>
          `;
        }
      }

      const actionsHtml = myEntry
        ? `
          <button type="button" class="btn btn-ghost" data-action="edit" data-date="${s.dateKey}">✏️ 備註</button>
          <button type="button" class="btn btn-ghost" data-action="switch" data-date="${s.dateKey}">🔄 轉場</button>
          <button type="button" class="btn btn-danger btn-compact" data-action="leave" data-date="${s.dateKey}">退出</button>
        `
        : isFull
        ? `<button type="button" class="btn btn-ghost" disabled>名額已滿 (${count}/${s.maxPlayers})</button>`
        : `<button type="button" class="btn btn-primary" data-action="join" data-date="${s.dateKey}">＋ 加入 ${s.dateKey} 這局</button>`;

      return `
        <article class="session-card">
          <div>
            <div class="session-head">
              <div>
                <div class="session-date-row">
                  <h2 class="session-date">${escapeHtml(s.dateKey)} (${escapeHtml(s.weekday)})</h2>
                  <span class="status-badge ${isFull ? 'full' : 'open'}">
                    ${isFull ? '✅ 已成團' : `缺 ${remaining} 人`}
                  </span>
                </div>
                <p class="session-title">${escapeHtml(s.title)}</p>
              </div>
              <div class="icon-actions">
                <button type="button" class="icon-btn" title="將此場名單帶入網頁記局" data-action="record-match" data-date="${s.dateKey}">🏆</button>
                <button type="button" class="icon-delete" title="刪除此日開局" data-action="delete" data-date="${s.dateKey}">🗑️</button>
              </div>
            </div>

            <div class="progress-wrap">
              <div class="progress-meta">
                <span>報名進度</span>
                <strong>${count} / ${s.maxPlayers}</strong>
              </div>
              <div class="progress-track">
                <div class="progress-fill ${isFull ? 'full' : ''}" style="width: ${pct}%"></div>
              </div>
            </div>

            <div class="slots-list">${slotsHtml}</div>
          </div>

          <div class="card-actions">${actionsHtml}</div>
        </article>
      `;
    })
    .join('');

  grid.querySelectorAll('[data-action]').forEach((btn) => {
    btn.addEventListener('click', () => handleSessionAction(btn.dataset.action, btn.dataset.date));
  });
}

function renderMatches() {
  if (!appState) return;
  const me = getCurrentMember();
  const matches = appState.matches || [];
  const q = matchSearchQuery.trim().toLowerCase();

  let myPlayed = 0;
  let myWins = 0;
  if (me) {
    for (const m of matches) {
      const entry = (m.results || []).find((r) => r.memberPhone === me.phone);
      if (entry) {
        myPlayed += 1;
        if (entry.isWinner) myWins += 1;
      }
    }
  }

  document.getElementById('matchStatsSummary').innerHTML = `
    <span class="stat-pill">共 <strong>${matches.length}</strong> 場對局紀錄</span>
    ${me ? `<span class="stat-pill mine">你參與 ${myPlayed} 場</span>` : ''}
    ${me && myWins > 0 ? `<span class="stat-pill gold">👑 勝出 ${myWins} 場</span>` : ''}
  `;

  const filtered = q
    ? matches.filter((m) => {
        const inGame =
          (m.gameName || '').toLowerCase().includes(q) ||
          (m.gameNote || '').toLowerCase().includes(q);
        const inDate = m.dateKey.toLowerCase().includes(q) || m.isoDate.includes(q);
        const inPlayer = (m.results || []).some(
          (r) =>
            r.name.toLowerCase().includes(q) ||
            (r.memberPhone || '').includes(q) ||
            (r.phoneDisplay || '').includes(q)
        );
        return inGame || inDate || inPlayer;
      })
    : matches;

  const grid = document.getElementById('matchesGrid');
  if (!filtered.length) {
    grid.innerHTML = q
      ? `<div class="empty-state">找不到符合「${escapeHtml(matchSearchQuery)}」的對局紀錄。</div>`
      : '<div class="empty-state">目前尚無對局紀錄，點右上角「＋ 記錄對局」選擇遊戲庫與群組成員記分吧！</div>';
    return;
  }

  const medals = ['🥇', '🥈', '🥉'];
  grid.innerHTML = filtered
    .map((m) => {
      const ruleTag = m.scoringRule === 'lowest' ? '（低分勝）' : '';
      const noteHtml = m.gameNote
        ? `<div class="match-game-note-badge">🧩 ${escapeHtml(m.gameNote)}</div>`
        : '';
      const rowsHtml = (m.results || [])
        .map((r, idx) => {
          const isMe = me && r.memberPhone === me.phone;
          const rankLabel = medals[idx] || `${idx + 1}.`;
          const rowCls = r.isWinner ? 'is-winner' : isMe ? 'is-me' : '';
          return `
            <div class="slot-row ${rowCls}">
              <div class="slot-left">
                <span class="slot-index">${rankLabel}</span>
                <div style="min-width:0;">
                  <div style="display:flex; align-items:center; gap:5px;">
                    <span class="slot-name">${escapeHtml(r.name)}</span>
                    ${r.isWinner ? '<span title="勝出">👑</span>' : ''}
                    ${isMe ? '<span class="slot-me-tag">（你）</span>' : ''}
                  </div>
                  <div class="phone-mono">${escapeHtml(r.phoneDisplay)}</div>
                </div>
              </div>
              <span class="score-pill">${escapeHtml(formatScore(r.score))} 分</span>
            </div>
          `;
        })
        .join('');

      return `
        <article class="session-card">
          <div>
            <div class="session-head">
              <div>
                <div class="session-date-row">
                  <h2 class="session-date">${escapeHtml(m.dateKey)} (${escapeHtml(m.weekday)})</h2>
                  <span class="status-badge match-id">#${m.id}</span>
                </div>
                <p class="match-game-title">🎲 ${escapeHtml(m.gameName)}${ruleTag}</p>
                ${noteHtml}
                <p class="match-meta-sub">由 ${escapeHtml(m.recordedBy || '群友')} 於網頁版記錄</p>
              </div>
              <div class="icon-actions">
                <button type="button" class="icon-btn" title="複製此場戰績貼到 WhatsApp" data-match-copy="${m.id}">📋</button>
                <button type="button" class="icon-delete" title="刪除此場對局紀錄" data-match-delete="${m.id}">🗑️</button>
              </div>
            </div>

            <div class="slots-list">${rowsHtml}</div>
          </div>
        </article>
      `;
    })
    .join('');

  grid.querySelectorAll('[data-match-copy]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const m = matches.find((item) => String(item.id) === btn.dataset.matchCopy);
      if (!m) return;
      try {
        await navigator.clipboard.writeText(formatMatchWhatsappText(m));
        showToast(`已複製 #${m.id} 對局戰績！`);
      } catch {
        showToast('瀏覽器不支援自動複製');
      }
    });
  });

  grid.querySelectorAll('[data-match-delete]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const mId = Number(btn.dataset.matchDelete);
      const m = matches.find((item) => item.id === mId);
      if (!m) return;
      if (!confirm(`確定要刪除 #${m.id}（${m.dateKey} ${m.gameName}）這筆對局紀錄嗎？`)) return;
      try {
        const data = await apiRequest('/api/matches', 'DELETE', { id: mId });
        applyPayload(data);
        showToast(`已刪除對局紀錄 #${mId}`);
      } catch (err) {
        showToast(err.message);
      }
    });
  });
}

function renderGames() {
  if (!appState) return;
  const games = appState.games || [];
  const matches = appState.matches || [];
  const q = gameSearchQuery.trim().toLowerCase();

  // 更新 BGG 同步狀態欄
  const bgg = appState.bggSync || {};
  const bggUserInput = document.getElementById('bggUsernameInput');
  const bggStatusEl = document.getElementById('bggSyncStatusText');
  const bggLinkEl = document.getElementById('bggCollectionLink');
  const activeBggUser = (bgg.username || 'hkwayne1984').trim();
  if (bggUserInput && !bggUserInput.dataset.edited) {
    bggUserInput.value = activeBggUser;
  }
  if (bggLinkEl) {
    bggLinkEl.href = `https://boardgamegeek.com/collection/user/${encodeURIComponent(
      bggUserInput?.value.trim() || activeBggUser
    )}`;
  }
  if (bggStatusEl) {
    const tokenHint = bgg.hasTokenConfigured
      ? '✅ 已設定 BGG Token（每日自動定時同步中）'
      : '💡 尚未設定 BGG_API_TOKEN（可先點右側「匯入 BGG CSV」免 Token 匯入）';
    const lastSyncPart = bgg.lastSyncedAt
      ? `上次同步：${new Date(bgg.lastSyncedAt).toLocaleString('zh-HK')}（${
          bgg.lastMethod === 'csv' ? 'CSV 匯入' : 'BGG API'
        }，共 ${bgg.totalFetched || 0} 款已擁有主遊戲）`
      : `預設帳號：${activeBggUser}・僅抓取「已擁有（Owned）」的主遊戲（自動排除擴充）`;
    bggStatusEl.textContent = `${lastSyncPart}｜${tokenHint}`;
  }

  const playCountByGame = new Map();
  for (const m of matches) {
    playCountByGame.set(m.gameId, (playCountByGame.get(m.gameId) || 0) + 1);
  }

  const bggCount = games.filter((g) => g.bggId).length;
  document.getElementById('gamesStatsSummary').innerHTML = `
    <span class="stat-pill">遊戲資料庫共 <strong>${games.length}</strong> 款桌遊</span>
    ${bggCount > 0 ? `<span class="stat-pill open">📚 來自 BGG：${bggCount} 款</span>` : ''}
  `;

  const filtered = q
    ? games.filter(
        (g) =>
          g.name.toLowerCase().includes(q) || (g.category || '').toLowerCase().includes(q)
      )
    : games;

  const grid = document.getElementById('gamesGrid');
  if (!filtered.length) {
    grid.innerHTML = '<div class="empty-state">找不到符合的遊戲，點擊「＋ 新增遊戲」或同步 BGG 收藏！</div>';
    return;
  }

  grid.innerHTML = filtered
    .map((g) => {
      const plays = playCountByGame.get(g.id) || 0;
      const ruleText = g.scoringRule === 'lowest' ? '最低分勝出' : '最高分勝出';
      const thumbHtml = g.thumbnail
        ? `<img class="bgg-thumb" src="${escapeHtml(g.thumbnail)}" alt="${escapeHtml(g.name)}" loading="lazy" />`
        : '';
      const yearPart = g.yearPublished ? ` (${g.yearPublished})` : '';
      const bggBadge = g.bggId
        ? `<a class="stat-pill" href="https://boardgamegeek.com/boardgame/${g.bggId}" target="_blank" rel="noopener noreferrer" style="text-decoration:none;">BGG #${g.bggId}</a>`
        : '';
      return `
        <article class="session-card">
          <div>
            <div class="session-head">
              <div class="game-head-with-thumb">
                ${thumbHtml}
                <div style="min-width:0;">
                  <h2 class="session-date">🎲 ${escapeHtml(g.name)}${escapeHtml(yearPart)}</h2>
                  <p class="session-title">${g.minPlayers}–${g.maxPlayers} 人｜${ruleText}${g.category ? `｜${escapeHtml(g.category)}` : ''}</p>
                </div>
              </div>
              <div class="icon-actions">
                <button type="button" class="icon-btn" title="編輯遊戲設定" data-game-edit="${g.id}">✏️</button>
                <button type="button" class="icon-delete" title="刪除遊戲" data-game-delete="${g.id}">🗑️</button>
              </div>
            </div>
            <div style="margin-top:10px; display:flex; flex-wrap:wrap; gap:6px;">
              <span class="stat-pill ${plays > 0 ? 'mine' : ''}">已記錄 <strong>${plays}</strong> 場對局</span>
              ${bggBadge}
            </div>
          </div>
        </article>
      `;
    })
    .join('');

  grid.querySelectorAll('[data-game-edit]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const g = games.find((item) => item.id === Number(btn.dataset.gameEdit));
      if (!g) return;
      returnToMatchModalAfterAdd = false;
      openGameModal(g);
    });
  });

  grid.querySelectorAll('[data-game-delete]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const g = games.find((item) => item.id === Number(btn.dataset.gameDelete));
      if (!g) return;
      if (!confirm(`確定要從遊戲資料庫刪除「${g.name}」嗎？`)) return;
      try {
        const data = await apiRequest('/api/games', 'DELETE', { id: g.id });
        applyPayload(data);
        showToast(`已刪除遊戲「${g.name}」`);
      } catch (err) {
        showToast(err.message);
      }
    });
  });
}

function renderMembers() {
  if (!appState) return;
  const members = appState.members || [];
  const matches = appState.matches || [];
  const me = getCurrentMember();
  const q = memberSearchQuery.trim().toLowerCase();

  const statsByPhone = new Map();
  for (const m of matches) {
    for (const r of m.results || []) {
      const prev = statsByPhone.get(r.memberPhone) || { played: 0, wins: 0 };
      prev.played += 1;
      if (r.isWinner) prev.wins += 1;
      statsByPhone.set(r.memberPhone, prev);
    }
  }

  const inGroupCount = members.filter((m) => m.inGroup).length;
  document.getElementById('membersStatsSummary').innerHTML = `
    <span class="stat-pill">人員資料庫共 <strong>${members.length}</strong> 位</span>
    <span class="stat-pill open">${inGroupCount} 位在 WhatsApp 群組內</span>
  `;

  const filtered = q
    ? members.filter(
        (m) =>
          m.name.toLowerCase().includes(q) ||
          m.phone.includes(q) ||
          (m.phoneDisplay || '').includes(q)
      )
    : members;

  const grid = document.getElementById('membersGrid');
  if (!filtered.length) {
    grid.innerHTML =
      '<div class="empty-state">找不到符合的成員，點擊「＋ 新增／更新成員」以電話號碼登記！</div>';
    return;
  }

  grid.innerHTML = filtered
    .map((m) => {
      const st = statsByPhone.get(m.phone) || { played: 0, wins: 0 };
      const isMe = me && me.phone === m.phone;
      const sourceBadge =
        m.source === 'whatsapp'
          ? '<span class="status-badge full">WhatsApp 群組</span>'
          : '<span class="status-badge match-id">手動登記</span>';

      return `
        <article class="session-card">
          <div>
            <div class="session-head">
              <div>
                <div class="session-date-row">
                  <h2 class="session-date">${escapeHtml(m.name)} ${isMe ? '<span class="slot-me-tag">（你）</span>' : ''}</h2>
                  ${sourceBadge}
                </div>
                <p class="phone-mono" style="margin:4px 0 0;">📱 ${escapeHtml(m.phoneDisplay)}</p>
              </div>
              <div class="icon-actions">
                <button type="button" class="icon-btn" title="編輯成員暱稱" data-member-edit="${escapeHtml(m.phone)}">✏️</button>
                <button type="button" class="icon-delete" title="刪除成員" data-member-delete="${escapeHtml(m.phone)}">🗑️</button>
              </div>
            </div>
            <div class="stats-pills" style="margin-top:10px;">
              <span class="stat-pill">參與 <strong>${st.played}</strong> 場</span>
              ${st.wins > 0 ? `<span class="stat-pill gold">👑 勝出 ${st.wins} 場</span>` : ''}
            </div>
          </div>
        </article>
      `;
    })
    .join('');

  grid.querySelectorAll('[data-member-edit]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const m = members.find((item) => item.phone === btn.dataset.memberEdit);
      if (!m) return;
      returnToMatchModalAfterAdd = false;
      openMemberModal(m);
    });
  });

  grid.querySelectorAll('[data-member-delete]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const m = members.find((item) => item.phone === btn.dataset.memberDelete);
      if (!m) return;
      if (!confirm(`確定要刪除成員「${m.name}（${m.phoneDisplay}）」嗎？`)) return;
      try {
        const data = await apiRequest('/api/members', 'DELETE', { phone: m.phone });
        applyPayload(data);
        showToast(`已刪除成員 ${m.name}`);
      } catch (err) {
        showToast(err.message);
      }
    });
  });
}

function renderVenueAndShare() {
  if (!appState) return;
  const v = appState.venueInfo;
  const rulesHtml = (v.rules || []).map((r) => `<li>${escapeHtml(r)}</li>`).join('');

  document.getElementById('venueReadView').innerHTML = `
    <div class="venue-item">
      <div class="venue-item-label">🏠 場地地點 / 交通指引</div>
      <div class="venue-item-value">${escapeHtml(v.location)}</div>
    </div>
    <div class="venue-item">
      <div class="venue-item-label">💰 收費參考</div>
      <div class="venue-item-value">${escapeHtml(v.fee)}</div>
    </div>
    <div class="venue-item">
      <div class="venue-item-label">🕒 常見開局時間</div>
      <div class="venue-item-value">${escapeHtml(v.hours)}</div>
    </div>
    <div class="venue-item">
      <div class="venue-item-label">📋 約局規則</div>
      <ol class="venue-rules-list">${rulesHtml}</ol>
    </div>
  `;

  document.getElementById('venueGroupNameInput').value = appState.groupName;
  document.getElementById('venueLocationInput').value = v.location;
  document.getElementById('venueFeeInput').value = v.fee;
  document.getElementById('venueHoursInput').value = v.hours;
  document.getElementById('venueRulesInput').value = (v.rules || []).join('\n');

  document.getElementById('whatsappPreview').textContent = latestWhatsappText;
  document.getElementById('openWhatsappLink').href =
    `https://wa.me/?text=${encodeURIComponent(latestWhatsappText)}`;
}

// === Game Modal ===
function openGameModal(game = null) {
  document.getElementById('gameModalTitle').textContent = game
    ? `✏️ 編輯遊戲：${game.name}`
    : '🎲 新增遊戲至遊戲庫';
  document.getElementById('gameIdHidden').value = game ? String(game.id) : '';
  document.getElementById('gameNameInput').value = game ? game.name : '';
  document.getElementById('gameMinInput').value = game ? String(game.minPlayers) : '2';
  document.getElementById('gameMaxInput').value = game ? String(game.maxPlayers) : '4';
  document.getElementById('gameRuleSelect').value = game ? game.scoringRule : 'highest';
  document.getElementById('gameCategoryInput').value = game ? game.category : '';
  openModal('gameModal');
  document.getElementById('gameNameInput').focus();
}

document.getElementById('openAddGameBtn').addEventListener('click', () => {
  returnToMatchModalAfterAdd = false;
  openGameModal(null);
});

document.getElementById('inlineAddGameBtn').addEventListener('click', () => {
  returnToMatchModalAfterAdd = true;
  openGameModal(null);
});

document.getElementById('gameForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = document.getElementById('gameIdHidden').value;
  const payload = {
    id: id ? Number(id) : undefined,
    name: document.getElementById('gameNameInput').value.trim(),
    minPlayers: Number(document.getElementById('gameMinInput').value) || 2,
    maxPlayers: Number(document.getElementById('gameMaxInput').value) || 4,
    scoringRule: document.getElementById('gameRuleSelect').value,
    category: document.getElementById('gameCategoryInput').value.trim(),
  };

  try {
    const data = await apiRequest('/api/games', id ? 'PUT' : 'POST', payload);
    closeModal('gameModal');
    applyPayload(data);
    if (returnToMatchModalAfterAdd && data.game) {
      populateMatchGameOptions(data.game.id);
      returnToMatchModalAfterAdd = false;
    }
    showToast(id ? '已更新遊戲設定！' : `已將「${payload.name}」加入遊戲資料庫！`);
  } catch (err) {
    showToast(err.message);
  }
});

// === Member Modal (Phone-keyed) ===
let selectSelfAfterMemberSave = false;

function openMemberModal(member = null) {
  document.getElementById('memberModalTitle').textContent = member
    ? `✏️ 更新成員：${member.phoneDisplay}`
    : '👥 新增群組電話成員';
  const phoneEl = document.getElementById('memberPhoneInput');
  phoneEl.value = member ? member.phoneDisplay : '';
  phoneEl.readOnly = Boolean(member);
  document.getElementById('memberNameInput').value = member ? member.name : '';
  openModal('memberModal');
  (member ? document.getElementById('memberNameInput') : phoneEl).focus();
}

document.getElementById('openAddMemberBtn').addEventListener('click', () => {
  returnToMatchModalAfterAdd = false;
  selectSelfAfterMemberSave = false;
  openMemberModal(null);
});

document.getElementById('quickAddSelfBtn').addEventListener('click', () => {
  returnToMatchModalAfterAdd = false;
  selectSelfAfterMemberSave = true;
  openMemberModal(null);
});

document.getElementById('inlineAddMemberBtn').addEventListener('click', () => {
  returnToMatchModalAfterAdd = true;
  selectSelfAfterMemberSave = false;
  openMemberModal(null);
});

document.getElementById('memberForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const phone = document.getElementById('memberPhoneInput').value.trim();
  const name = document.getElementById('memberNameInput').value.trim();

  try {
    const data = await apiRequest('/api/members', 'POST', { phone, name });
    closeModal('memberModal');
    if (selectSelfAfterMemberSave && data.member) {
      localStorage.setItem(STORAGE_PHONE_KEY, data.member.phone);
      selectSelfAfterMemberSave = false;
    }
    applyPayload(data);
    if (returnToMatchModalAfterAdd && data.member) {
      refreshExistingMatchMemberSelects(data.member.phone);
      returnToMatchModalAfterAdd = false;
    }
    showToast(`已儲存成員：${name} (${data.member?.phoneDisplay || phone})`);
  } catch (err) {
    showToast(err.message);
  }
});

// === Match Modal (Strictly linked to Games DB & Members Phone DB) ===
function buildMemberOptionsHtml(selectedPhone = '') {
  const members = appState?.members || [];
  return (
    '<option value="">選擇參與人員（電話基準）…</option>' +
    members
      .map(
        (m) =>
          `<option value="${escapeHtml(m.phone)}" ${m.phone === selectedPhone ? 'selected' : ''}>${escapeHtml(m.name)}（${escapeHtml(m.phoneDisplay)}）</option>`
      )
      .join('')
  );
}

function populateMatchGameOptions(selectedGameId = '') {
  const games = appState?.games || [];
  const select = document.getElementById('matchGameSelect');
  if (!games.length) {
    select.innerHTML = '<option value="">請先點右上「＋ 新增遊戲」加入遊戲庫</option>';
    return;
  }
  select.innerHTML = games
    .map((g) => {
      const ruleText = g.scoringRule === 'lowest' ? '低分勝' : '高分勝';
      return `<option value="${g.id}" ${String(g.id) === String(selectedGameId) ? 'selected' : ''}>${escapeHtml(g.name)}（${g.minPlayers}–${g.maxPlayers}人｜${ruleText}）</option>`;
    })
    .join('');
}

function refreshExistingMatchMemberSelects(newlyAddedPhone = '') {
  const rows = Array.from(
    document.querySelectorAll('#matchPlayersContainer .match-player-row')
  );
  let assignedNew = false;
  for (const row of rows) {
    const sel = row.querySelector('.mp-member');
    const currentVal = sel.value;
    if (!currentVal && newlyAddedPhone && !assignedNew) {
      sel.innerHTML = buildMemberOptionsHtml(newlyAddedPhone);
      assignedNew = true;
    } else {
      sel.innerHTML = buildMemberOptionsHtml(currentVal);
    }
  }
  if (newlyAddedPhone && !assignedNew) {
    createMatchPlayerRow(newlyAddedPhone, '');
  }
}

function createMatchPlayerRow(selectedPhone = '', score = '') {
  const container = document.getElementById('matchPlayersContainer');
  const row = document.createElement('div');
  row.className = 'match-player-row';
  row.innerHTML = `
    <select class="mp-member" required>${buildMemberOptionsHtml(selectedPhone)}</select>
    <input type="number" step="any" class="mp-score" placeholder="分數" value="${escapeHtml(score)}" required />
    <button type="button" class="remove-row-btn" title="移除此列">✕</button>
  `;
  row.querySelector('.remove-row-btn').addEventListener('click', () => {
    if (container.querySelectorAll('.match-player-row').length <= 2) {
      showToast('對局至少需要 2 位參與人員');
      return;
    }
    row.remove();
  });
  container.appendChild(row);
}

function resolveSessionPlayerPhones(session) {
  const members = appState?.members || [];
  const byPhone = new Set(members.map((m) => m.phone));
  const byName = new Map(members.map((m) => [m.name.toLowerCase(), m.phone]));
  const phones = [];
  for (const p of session.players || []) {
    const phone =
      (p.memberPhone && byPhone.has(p.memberPhone) && p.memberPhone) ||
      byName.get(p.name.toLowerCase()) ||
      '';
    phones.push(phone);
  }
  return phones;
}

function openRecordMatchModal(preselectedDateKey = '') {
  const today = new Date();
  const todayIso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

  const sessions = appState?.sessions || [];
  const sessionSelect = document.getElementById('matchFromSessionSelect');
  sessionSelect.innerHTML =
    '<option value="">— 手動從人員資料庫選取 —</option>' +
    sessions
      .map(
        (s) =>
          `<option value="${escapeHtml(s.dateKey)}">${escapeHtml(s.dateKey)} (${escapeHtml(s.weekday)}) — ${s.players.map((p) => escapeHtml(p.name)).join(', ') || '尚無名單'}</option>`
      )
      .join('');

  populateMatchGameOptions();
  const gameNoteEl = document.getElementById('matchGameNoteInput');
  if (gameNoteEl) gameNoteEl.value = '';

  const container = document.getElementById('matchPlayersContainer');
  container.innerHTML = '';

  const matchedSession = preselectedDateKey
    ? sessions.find((s) => s.dateKey === preselectedDateKey)
    : null;

  if (matchedSession) {
    sessionSelect.value = matchedSession.dateKey;
    document.getElementById('matchDateInput').value = matchedSession.isoDate;

    // 若開局標題與遊戲資料庫某款遊戲吻合，自動預選該遊戲
    const matchedGame = (appState?.games || []).find(
      (g) =>
        g.name.toLowerCase().includes(matchedSession.title.toLowerCase()) ||
        matchedSession.title.toLowerCase().includes(g.name.toLowerCase())
    );
    if (matchedGame) {
      populateMatchGameOptions(matchedGame.id);
    }

    const phones = resolveSessionPlayerPhones(matchedSession);
    while (phones.length < 2) phones.push('');
    phones.forEach((ph) => createMatchPlayerRow(ph, ''));
  } else {
    sessionSelect.value = '';
    document.getElementById('matchDateInput').value = todayIso;
    const me = getCurrentMember();
    createMatchPlayerRow(me ? me.phone : '', '');
    createMatchPlayerRow('', '');
    createMatchPlayerRow('', '');
    createMatchPlayerRow('', '');
  }

  openModal('matchModal');
}

document.getElementById('matchFromSessionSelect').addEventListener('change', (e) => {
  const dateKey = e.target.value;
  if (!dateKey || !appState) return;
  const s = appState.sessions.find((item) => item.dateKey === dateKey);
  if (!s) return;
  document.getElementById('matchDateInput').value = s.isoDate;

  const matchedGame = (appState.games || []).find(
    (g) =>
      g.name.toLowerCase().includes(s.title.toLowerCase()) ||
      s.title.toLowerCase().includes(g.name.toLowerCase())
  );
  if (matchedGame) populateMatchGameOptions(matchedGame.id);

  const container = document.getElementById('matchPlayersContainer');
  container.innerHTML = '';
  const phones = resolveSessionPlayerPhones(s);
  while (phones.length < 2) phones.push('');
  phones.forEach((ph) => createMatchPlayerRow(ph, ''));
});

document.getElementById('addMatchPlayerRowBtn').addEventListener('click', () => {
  createMatchPlayerRow('', '');
});

document.getElementById('openMatchBtn').addEventListener('click', () => openRecordMatchModal());
document.getElementById('openMatchBtnTop').addEventListener('click', () => openRecordMatchModal());

document.getElementById('matchSearchInput').addEventListener('input', (e) => {
  matchSearchQuery = e.target.value;
  renderMatches();
});
document.getElementById('gameSearchInput').addEventListener('input', (e) => {
  gameSearchQuery = e.target.value;
  renderGames();
});
document.getElementById('memberSearchInput').addEventListener('input', (e) => {
  memberSearchQuery = e.target.value;
  renderMembers();
});

// === BGG 同步與 CSV 匯入事件 ===
const bggUserInputEl = document.getElementById('bggUsernameInput');
if (bggUserInputEl) {
  bggUserInputEl.addEventListener('input', () => {
    bggUserInputEl.dataset.edited = '1';
    const linkEl = document.getElementById('bggCollectionLink');
    const u = bggUserInputEl.value.trim() || 'hkwayne1984';
    if (linkEl) linkEl.href = `https://boardgamegeek.com/collection/user/${encodeURIComponent(u)}`;
  });
}

const syncBggBtnEl = document.getElementById('syncBggBtn');
if (syncBggBtnEl) {
  syncBggBtnEl.addEventListener('click', async () => {
    const username = (bggUserInputEl?.value || 'hkwayne1984').trim();
    if (!username) {
      showToast('請輸入 BoardGameGeek 帳號名稱');
      return;
    }
    const prevText = syncBggBtnEl.textContent;
    syncBggBtnEl.disabled = true;
    syncBggBtnEl.textContent = '⏳ 正在向 BGG 同步…';
    try {
      const data = await apiRequest('/api/games/sync-bgg', 'POST', { username });
      applyPayload(data);
      const meta = data.syncMeta || {};
      showToast(
        `📚 BGG 同步完成！共讀取 ${meta.totalFetched || 0} 款已擁有主遊戲（新增 ${meta.addedCount || 0}、更新 ${meta.updatedCount || 0}）`
      );
    } catch (err) {
      showToast(err.message);
    } finally {
      syncBggBtnEl.disabled = false;
      syncBggBtnEl.textContent = prevText;
    }
  });
}

const importBggCsvBtnEl = document.getElementById('importBggCsvBtn');
const bggCsvFileInputEl = document.getElementById('bggCsvFileInput');
if (importBggCsvBtnEl && bggCsvFileInputEl) {
  importBggCsvBtnEl.addEventListener('click', () => {
    bggCsvFileInputEl.value = '';
    bggCsvFileInputEl.click();
  });

  bggCsvFileInputEl.addEventListener('change', async () => {
    const file = bggCsvFileInputEl.files?.[0];
    if (!file) return;
    try {
      const csvText = await file.text();
      const username = (bggUserInputEl?.value || 'hkwayne1984').trim();
      const data = await apiRequest('/api/games/import-bgg-csv', 'POST', { csvText, username });
      applyPayload(data);
      const meta = data.syncMeta || {};
      showToast(
        `📄 BGG CSV 匯入完成！共匯入 ${meta.totalFetched || 0} 款已擁有主遊戲（新增 ${meta.addedCount || 0}、更新 ${meta.updatedCount || 0}）`
      );
    } catch (err) {
      showToast(err.message);
    }
  });
}

document.getElementById('matchForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const rawDate = document.getElementById('matchDateInput').value;
  const gameId = Number(document.getElementById('matchGameSelect').value);
  const gameNote = (document.getElementById('matchGameNoteInput')?.value || '').trim();
  if (!gameId) {
    showToast('請從遊戲資料庫選擇一款遊戲');
    return;
  }

  const me = getCurrentMember();
  const recordedBy = me ? me.name : '群友';

  const rows = Array.from(
    document.querySelectorAll('#matchPlayersContainer .match-player-row')
  );
  const results = [];
  const seenPhones = new Set();

  for (const row of rows) {
    const memberPhone = row.querySelector('.mp-member').value;
    const pScoreRaw = row.querySelector('.mp-score').value.trim();
    if (!memberPhone && pScoreRaw === '') continue;
    if (!memberPhone || pScoreRaw === '' || !Number.isFinite(Number(pScoreRaw))) {
      showToast('請為每一列選取人員資料庫內的成員並填寫有效分數');
      return;
    }
    if (seenPhones.has(memberPhone)) {
      showToast('同一場對局內不可重複選取同一位成員');
      return;
    }
    seenPhones.add(memberPhone);
    results.push({ memberPhone, score: Number(pScoreRaw) });
  }

  if (results.length < 2) {
    showToast('請至少選取 2 位參與人員並輸入分數');
    return;
  }

  try {
    const data = await apiRequest('/api/matches', 'POST', {
      rawDate,
      gameId,
      gameNote,
      results,
      recordedBy,
    });
    closeModal('matchModal');
    applyPayload(data);
    switchTab('matches');
    showToast('🏆 已儲存對局紀錄！');
  } catch (err) {
    showToast(err.message);
  }
});

async function handleSessionAction(action, dateKey) {
  const session = appState.sessions.find((s) => s.dateKey === dateKey);
  if (!session) return;

  if (action === 'record-match') {
    openRecordMatchModal(dateKey);
    return;
  }

  const me = requireCurrentMember();
  if (!me) return;

  if (action === 'join' || action === 'edit') {
    const existing = session.players.find((p) => isSamePlayer(p, me));
    document.getElementById('joinDateHidden').value = dateKey;
    document.getElementById('joinModalTitle').textContent =
      action === 'edit'
        ? `✏️ 更新 ${dateKey} (${session.weekday}) 備註`
        : `✋ 加入 ${dateKey} (${session.weekday})`;
    document.getElementById('joinPlayerDisplay').textContent = `${me.name} (${me.phoneDisplay})`;
    document.getElementById('joinNoteInput').value = existing ? existing.note : '';
    openModal('joinModal');
    document.getElementById('joinNoteInput').focus();
    return;
  }

  if (action === 'leave') {
    if (!confirm(`確定要把「${me.name}」從 ${dateKey} (${session.weekday}) 移出名單嗎？`)) return;
    try {
      const data = await apiRequest('/api/sessions/leave', 'POST', {
        rawDate: dateKey,
        playerName: me.name,
        memberPhone: me.phone,
      });
      applyPayload(data);
      showToast(`已退出 ${dateKey}`);
    } catch (err) {
      showToast(err.message);
    }
    return;
  }

  if (action === 'switch') {
    const targets = appState.sessions.filter(
      (s) =>
        s.dateKey !== dateKey &&
        s.players.length < s.maxPlayers &&
        !s.players.some((p) => isSamePlayer(p, me))
    );
    if (!targets.length) {
      showToast('目前沒有其他有空位且你尚未報名的日期可轉場');
      return;
    }
    document.getElementById('switchFromHidden').value = dateKey;
    document.getElementById('switchDesc').textContent =
      `將「${me.name}」由 ${dateKey} (${session.weekday}) 轉場到：`;
    document.getElementById('switchTargetSelect').innerHTML = targets
      .map(
        (t) =>
          `<option value="${escapeHtml(t.dateKey)}">${escapeHtml(t.dateKey)} (${escapeHtml(t.weekday)}) — ${t.players.length}/${t.maxPlayers} 人｜${escapeHtml(t.title)}</option>`
      )
      .join('');
    document.getElementById('switchNoteInput').value = '';
    openModal('switchModal');
    return;
  }

  if (action === 'delete') {
    if (!confirm(`確定要刪除 ${dateKey} (${session.weekday}) 這一整場開局嗎？`)) return;
    try {
      const data = await apiRequest('/api/sessions', 'DELETE', { rawDate: dateKey });
      applyPayload(data);
      showToast(`已刪除 ${dateKey} 開局`);
    } catch (err) {
      showToast(err.message);
    }
  }
}

// Tabs
document.querySelectorAll('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});

// Filters
document.querySelectorAll('.filter-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    currentFilter = btn.dataset.filter;
    document.querySelectorAll('.filter-btn').forEach((b) => b.classList.toggle('active', b === btn));
    renderSessions();
  });
});

// Refresh
document.getElementById('refreshBtn').addEventListener('click', () => fetchState(false));
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') fetchState(true);
});

// Join / Note Form
document.querySelectorAll('[data-note-preset]').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.getElementById('joinNoteInput').value = btn.dataset.notePreset;
  });
});

document.getElementById('joinForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const me = requireCurrentMember();
  if (!me) return;
  const rawDate = document.getElementById('joinDateHidden').value;
  const note = document.getElementById('joinNoteInput').value.trim();

  try {
    const data = await apiRequest('/api/sessions/join', 'POST', {
      rawDate,
      playerName: me.name,
      memberPhone: me.phone,
      note,
    });
    closeModal('joinModal');
    applyPayload(data);
    if (data.becameFull) {
      showToast(`🎉 ${rawDate} 滿人成團啦！`);
    } else {
      showToast(data.updatedNote ? '已更新備註！' : `已成功加入 ${rawDate}！`);
    }
  } catch (err) {
    showToast(err.message);
  }
});

// Switch Form
document.getElementById('switchForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const me = requireCurrentMember();
  if (!me) return;
  const fromDate = document.getElementById('switchFromHidden').value;
  const toDate = document.getElementById('switchTargetSelect').value;
  const note = document.getElementById('switchNoteInput').value.trim();

  try {
    const data = await apiRequest('/api/sessions/switch', 'POST', {
      fromDate,
      toDate,
      playerName: me.name,
      memberPhone: me.phone,
      note: note || null,
    });
    closeModal('switchModal');
    applyPayload(data);
    showToast(data.becameFull ? `🎉 已轉場到 ${toDate}，滿人成團！` : `已轉場到 ${toDate}！`);
  } catch (err) {
    showToast(err.message);
  }
});

// Create Session
document.getElementById('openCreateBtn').addEventListener('click', () => {
  if (!requireCurrentMember()) return;
  const today = new Date();
  const yyyy = today.getFullYear();
  const mm = String(today.getMonth() + 1).padStart(2, '0');
  const dd = String(today.getDate()).padStart(2, '0');
  document.getElementById('createDateInput').value = `${yyyy}-${mm}-${dd}`;
  document.getElementById('createMaxInput').value = '4';
  document.getElementById('createTitleInput').value = '';
  document.getElementById('createHostNoteInput').value = '';
  openModal('createModal');
});

document.getElementById('createForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const me = requireCurrentMember();
  if (!me) return;
  const rawDate = document.getElementById('createDateInput').value;
  const maxPlayers = Number(document.getElementById('createMaxInput').value) || 4;
  const title = document.getElementById('createTitleInput').value.trim();
  const hostNote = document.getElementById('createHostNoteInput').value.trim();

  try {
    const data = await apiRequest('/api/sessions', 'POST', {
      rawDate,
      maxPlayers,
      title,
      host: me.name,
      hostPhone: me.phone,
      hostNote,
    });
    closeModal('createModal');
    applyPayload(data);
    showToast('新開局已建立！');
  } catch (err) {
    showToast(err.message);
  }
});

// Venue Edit
const venueReadView = document.getElementById('venueReadView');
const venueEditForm = document.getElementById('venueEditForm');

document.getElementById('toggleEditVenueBtn').addEventListener('click', () => {
  const editing = !venueEditForm.classList.contains('hidden');
  venueEditForm.classList.toggle('hidden', editing);
  venueReadView.classList.toggle('hidden', !editing);
});

document.getElementById('cancelEditVenueBtn').addEventListener('click', () => {
  venueEditForm.classList.add('hidden');
  venueReadView.classList.remove('hidden');
});

venueEditForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const payload = {
    groupName: document.getElementById('venueGroupNameInput').value.trim(),
    location: document.getElementById('venueLocationInput').value.trim(),
    fee: document.getElementById('venueFeeInput').value.trim(),
    hours: document.getElementById('venueHoursInput').value.trim(),
    rules: document
      .getElementById('venueRulesInput')
      .value.split('\n')
      .map((r) => r.trim())
      .filter(Boolean),
  };

  try {
    const data = await apiRequest('/api/venue', 'PUT', payload);
    applyPayload(data);
    venueEditForm.classList.add('hidden');
    venueReadView.classList.remove('hidden');
    showToast('已更新場地與群規！');
  } catch (err) {
    showToast(err.message);
  }
});

// Copy WhatsApp text
document.getElementById('copyWhatsappBtn').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(latestWhatsappText);
    showToast('已複製 WhatsApp 名單到剪貼簿！');
  } catch {
    showToast('請長按下方文字手動複製');
  }
});

// Initial load
fetchState(true);
