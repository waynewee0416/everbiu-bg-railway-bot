import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import {
  BookingStore,
  normalizeDateInput,
  extractParticipantPhone,
  extractSenderPhone,
} from '../src/store.js';
import { CloudflareApiStore } from '../src/cloudflareStore.js';
import { BotEngine } from '../src/botEngine.js';
import cloudflareWorker, {
  resetSchemaCacheForTests,
} from '../../everbiu-bg-cloudflare/src/worker.js';

const fixedRefDate = () => new Date(2026, 11, 29); // 2026-12-29 (星期二)

function createLocalFixture() {
  const store = new BookingStore({ referenceDate: fixedRefDate });
  const engine = new BotEngine(store, {
    webUrl: 'https://everbiu.example.com',
    referenceDate: fixedRefDate,
  });
  return { store, engine };
}

function createMockD1() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys = ON;');

  function makeStmt(sql, params = []) {
    return {
      bind(...args) {
        return makeStmt(sql, args);
      },
      async first() {
        return sqlite.prepare(sql).get(...params) ?? null;
      },
      async all() {
        return { results: sqlite.prepare(sql).all(...params), success: true };
      },
      async run() {
        const info = sqlite.prepare(sql).run(...params);
        return {
          success: true,
          meta: {
            changes: info.changes,
            last_row_id: Number(info.lastInsertRowid || 0),
          },
        };
      },
      _executeForBatch() {
        const stmt = sqlite.prepare(sql);
        if (sql.trim().toUpperCase().startsWith('SELECT')) {
          return { results: stmt.all(...params), success: true };
        }
        const info = stmt.run(...params);
        return {
          results: [],
          success: true,
          meta: {
            changes: info.changes,
            last_row_id: Number(info.lastInsertRowid || 0),
          },
        };
      },
    };
  }

  return {
    prepare(sql) {
      return makeStmt(sql);
    },
    async batch(statements) {
      sqlite.exec('BEGIN');
      try {
        const out = statements.map((s) => s._executeForBatch());
        sqlite.exec('COMMIT');
        return out;
      } catch (err) {
        sqlite.exec('ROLLBACK');
        throw err;
      }
    },
  };
}

test('normalizeDateInput handles D/M format and cross-year rollover', () => {
  const dec = normalizeDateInput('28/12', fixedRefDate());
  assert.equal(dec.dateKey, '28/12');
  assert.equal(dec.isoDate, '2026-12-28');
  assert.equal(dec.weekday, '星期一');

  const jan = normalizeDateInput('3/1', fixedRefDate());
  assert.equal(jan.dateKey, '3/1');
  assert.equal(jan.isoDate, '2027-01-03');
  assert.equal(jan.weekday, '星期日');
});

test('extractParticipantPhone and extractSenderPhone support @s.whatsapp.net JIDs and Baileys v7 @lid mappings', () => {
  const lidMap = new Map();

  // Direct phone JID
  assert.equal(
    extractParticipantPhone({ id: '85291234501@s.whatsapp.net' }, lidMap),
    '85291234501'
  );

  // Baileys v7 LID participant carrying phoneNumber field
  assert.equal(
    extractParticipantPhone(
      { id: '998877665544@lid', phoneNumber: '85291234502@s.whatsapp.net' },
      lidMap
    ),
    '85291234502'
  );
  assert.equal(lidMap.get('998877665544@lid'), '85291234502');

  // Subsequent incoming message from that LID resolves phone via lidMap or participantAlt
  assert.equal(
    extractSenderPhone(
      { remoteJid: '120363000000@g.us', participant: '998877665544@lid' },
      lidMap
    ),
    '85291234502'
  );
  assert.equal(
    extractSenderPhone(
      {
        remoteJid: '120363000000@g.us',
        participant: '1122334455@lid',
        participantAlt: '85291234503:4@s.whatsapp.net',
      },
      lidMap
    ),
    '85291234503'
  );
});

test('ignores ordinary chat messages so the bot never spams the group', async () => {
  const { engine } = createLocalFixture();
  assert.equal(
    await engine.handleMessage({ text: '明明綠燈 轉眼變成紅燈', senderName: 'Wayne' }),
    null
  );
  assert.equal(
    await engine.handleMessage({ text: 'game 梗係要4丁人～', senderName: 'kc' }),
    null
  );
});

test('/局 lists all open sessions with status tags', async () => {
  const { engine } = createLocalFixture();
  const res = await engine.handleMessage({ text: '/局', senderName: 'Wayne' });
  assert.ok(res);
  assert.match(res.reply, /28\/12 \(星期一\)/);
  assert.match(res.reply, /已成團 4\/4/);
  assert.match(res.reply, /29\/12 \(星期二\)/);
  assert.match(res.reply, /缺 3 人/);
});

test('+1 joins a session with senderPhone, updates note if re-sent, and blocks when full', async () => {
  const { engine, store } = createLocalFixture();

  const r1 = await engine.handleMessage({
    text: '+1 30/12 19:00 Catan',
    senderName: 'Janette@bg',
    senderPhone: '85291234505',
  });
  assert.equal(r1.mutated, true);
  assert.match(r1.reply, /Janette@bg \(19:00 Catan\)/);

  const r2 = await engine.handleMessage({
    text: '+1 30/12 19:30 Catan',
    senderName: 'Janette@bg',
    senderPhone: '85291234505',
  });
  assert.equal(r2.mutated, true);
  assert.match(r2.reply, /已更新/);
  assert.match(r2.reply, /19:30 Catan/);

  const r3 = await engine.handleMessage({
    text: '+1 30/12',
    senderName: 'Kelvin',
    senderPhone: '85297778888',
  });
  assert.equal(r3.mutated, true);
  assert.match(r3.reply, /滿 4 人成團啦/);
  // Auto-upserted senderPhone into members DB
  assert.ok(store.getState().members.some((m) => m.phone === '85297778888'));

  const r4 = await engine.handleMessage({ text: '+1 30/12', senderName: 'Sam' });
  assert.equal(r4.mutated, false);
  assert.match(r4.reply, /已經滿人/);
  assert.equal(store.findSession('30/12').players.length, 4);
});

test('-1 removes a player and /轉 atomically switches sessions', async () => {
  const { engine, store } = createLocalFixture();

  const dupBlocked = await engine.handleMessage({
    text: '/轉 30/12 28/12',
    senderName: 'Allan Koh',
    senderPhone: '85291234502',
  });
  assert.equal(dupBlocked.mutated, false);
  assert.match(dupBlocked.reply, /已經在 28\/12/);
  assert.ok(store.findSession('30/12').players.some((p) => p.name === 'Allan Koh'));

  await engine.handleMessage({
    text: '+1 30/12',
    senderName: 'Janette@bg',
    senderPhone: '85291234505',
  });
  const fullBlocked = await engine.handleMessage({
    text: '/轉 30/12 28/12',
    senderName: 'Janette@bg',
    senderPhone: '85291234505',
  });
  assert.equal(fullBlocked.mutated, false);
  assert.match(fullBlocked.reply, /已滿人/);
  assert.ok(store.findSession('30/12').players.some((p) => p.name === 'Janette@bg'));

  const moved = await engine.handleMessage({
    text: '/轉 30/12 29/12 19:15',
    senderName: 'Allan Koh',
    senderPhone: '85291234502',
  });
  assert.equal(moved.mutated, true);
  assert.ok(!store.findSession('30/12').players.some((p) => p.name === 'Allan Koh'));
  const p29 = store.findSession('29/12').players.find((p) => p.name === 'Allan Koh');
  assert.equal(p29.note, '19:15');

  const left = await engine.handleMessage({
    text: '-1 29/12',
    senderName: 'Allan Koh',
    senderPhone: '85291234502',
  });
  assert.equal(left.mutated, true);
  assert.ok(!store.findSession('29/12').players.some((p) => p.name === 'Allan Koh'));
});

test('/記局 and /刪戰績 commands in WhatsApp are disabled (non-mutating web_only_notice), while Web-recorded DB matches can be viewed via /戰績', async () => {
  const { engine, store } = createLocalFixture();
  const initialCount = store.getState().matches.length;

  // 1. Typing /記局 or /刪戰績 in WhatsApp does NOT mutate state and directs user to webUrl
  const blockedRecord = await engine.handleMessage({
    text: '/記局 29/12 Catan Wayne:10 Allan Koh:8',
    senderName: 'Wayne',
    senderPhone: '85291234501',
  });
  assert.equal(blockedRecord.mutated, false);
  assert.equal(blockedRecord.event, 'web_only_notice');
  assert.match(blockedRecord.reply, /已取消 Chatbot 記局指令/);
  assert.match(blockedRecord.reply, /https:\/\/everbiu\.example\.com/);
  assert.equal(store.getState().matches.length, initialCount);

  const blockedDelete = await engine.handleMessage({
    text: '/刪戰績 1',
    senderName: 'Wayne',
  });
  assert.equal(blockedDelete.mutated, false);
  assert.equal(blockedDelete.event, 'web_only_notice');
  assert.equal(store.getState().matches.length, initialCount);

  // 2. Web Dashboard records a match referencing Games DB (id: 3 = 殖民火星) with optional expansion note & Phone Members DB
  const webMatch = store.recordMatch({
    rawDate: '29/12',
    gameId: 3,
    gameNote: '序幕擴充 Prelude + 殖民地擴充',
    recordedBy: 'Allan Koh',
    results: [
      { memberPhone: '85291234502', score: 85 },
      { memberPhone: '85291234501', score: 81 },
      { memberPhone: '85291234503', score: 79 },
    ],
  });
  assert.equal(webMatch.ok, true);
  assert.equal(webMatch.match.gameName, '殖民火星 Terraforming Mars');
  assert.equal(webMatch.match.gameNote, '序幕擴充 Prelude + 殖民地擴充');

  // 3. Read-only /戰績 in WhatsApp displays the web-recorded match & expansion note cleanly (searchable by expansion note too)
  const listFiltered = await engine.handleMessage({
    text: '/戰績 Prelude',
    senderName: 'Wayne',
  });
  assert.equal(listFiltered.event, 'match_list');
  assert.match(listFiltered.reply, /殖民火星 Terraforming Mars/);
  assert.match(listFiltered.reply, /🧩 擴充／備註：序幕擴充 Prelude \+ 殖民地擴充/);
  assert.match(listFiltered.reply, /🥇 Allan Koh：\*85\* 分 👑/);
});

test('CloudflareApiStore syncs WhatsApp group phones, web-recorded matches, and booking commands with Cloudflare D1 Worker', async () => {
  resetSchemaCacheForTests();
  const cfEnv = { DB: createMockD1() };
  const fakeFetch = async (url, init) =>
    cloudflareWorker.fetch(new Request(url, init), cfEnv, { waitUntil() {} });

  const cfStore = new CloudflareApiStore({
    apiBaseUrl: 'https://everbiu-bg-booking.example.workers.dev',
    fetchImpl: fakeFetch,
    referenceDate: fixedRefDate,
  });
  const engine = new BotEngine(cfStore, {
    webUrl: 'https://everbiu-bg-booking.example.workers.dev',
    referenceDate: fixedRefDate,
  });

  // 1. Railway Bot syncs WhatsApp group participants' phones to Cloudflare D1 members DB
  const syncRes = await cfStore.syncGroupMembers([
    { phone: '85291234501@s.whatsapp.net', name: 'Wayne' },
    { phone: '85298887777@s.whatsapp.net', name: 'Bosco' },
  ]);
  assert.equal(syncRes.ok, true);
  assert.equal(syncRes.syncedCount, 2);

  // 2. Web Dashboard records a match using synced member phone '85298887777' and gameId 2 (璀璨寶石 Splendor)
  const webRec = await cfStore.recordMatch({
    rawDate: '29/12',
    gameId: 2,
    recordedBy: 'Wayne',
    results: [
      { memberPhone: '85298887777', score: 16 },
      { memberPhone: '85291234501', score: 14 },
    ],
  });
  assert.equal(webRec.ok, true);
  assert.equal(webRec.match.results[0].name, 'Bosco');
  assert.equal(webRec.match.results[0].isWinner, true);

  // 3. WhatsApp /戰績 reads the match from Cloudflare D1 (filtering by synced phone or name)
  const listMatches = await engine.handleMessage({ text: '/戰績 Bosco', senderName: 'KY' });
  assert.match(listMatches.reply, /璀璨寶石 Splendor/);
  assert.match(listMatches.reply, /Bosco：\*16\* 分 👑/);

  // 4. WhatsApp /記局 is blocked without mutating Cloudflare D1
  const blockedBotRec = await engine.handleMessage({
    text: '/記局 29/12 Catan Wayne:10 KY:9',
    senderName: 'Wayne',
  });
  assert.equal(blockedBotRec.mutated, false);
  assert.equal(blockedBotRec.event, 'web_only_notice');

  // 5. Booking creation via WhatsApp still syncs seamlessly with senderPhone
  const createRes = await engine.handleMessage({
    text: '/開局 4/1 6人 血染鐘樓',
    senderName: 'Lara@botc',
    senderPhone: '85291234506',
  });
  assert.equal(createRes.mutated, true);
  assert.match(createRes.reply, /\*4\/1 \(星期一\)\*｜血染鐘樓/);
});
