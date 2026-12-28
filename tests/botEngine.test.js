import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { BookingStore, normalizeDateInput } from '../src/store.js';
import { CloudflareApiStore } from '../src/cloudflareStore.js';
import { BotEngine } from '../src/botEngine.js';
import cloudflareWorker, {
  resetSchemaCacheForTests,
} from '../../everbiu-bg-cloudflare/src/worker.js';

const fixedRefDate = () => new Date(2026, 11, 28); // 2026-12-28

function createLocalFixture() {
  const store = new BookingStore({ referenceDate: fixedRefDate });
  const engine = new BotEngine(store, { webUrl: 'https://everbiu.example.com' });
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
        return { success: true, meta: { changes: info.changes } };
      },
      _executeForBatch() {
        const stmt = sqlite.prepare(sql);
        if (sql.trim().toUpperCase().startsWith('SELECT')) {
          return { results: stmt.all(...params), success: true };
        }
        const info = stmt.run(...params);
        return { results: [], success: true, meta: { changes: info.changes } };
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

test('+1 joins a session with note, updates note if re-sent, and blocks when full', async () => {
  const { engine, store } = createLocalFixture();

  const r1 = await engine.handleMessage({ text: '+1 30/12 19:00 Catan', senderName: 'Janette@bg' });
  assert.equal(r1.mutated, true);
  assert.match(r1.reply, /Janette@bg \(19:00 Catan\)/);

  const r2 = await engine.handleMessage({ text: '+1 30/12 19:30 Catan', senderName: 'Janette@bg' });
  assert.equal(r2.mutated, true);
  assert.match(r2.reply, /已更新/);
  assert.match(r2.reply, /19:30 Catan/);

  const r3 = await engine.handleMessage({ text: '+1 30/12', senderName: 'Kelvin' });
  assert.equal(r3.mutated, true);
  assert.match(r3.reply, /滿 4 人成團啦/);

  const r4 = await engine.handleMessage({ text: '+1 30/12', senderName: 'Sam' });
  assert.equal(r4.mutated, false);
  assert.match(r4.reply, /已經滿人/);
  assert.equal(store.findSession('30/12').players.length, 4);
});

test('-1 removes a player and /轉 atomically switches sessions', async () => {
  const { engine, store } = createLocalFixture();

  const dupBlocked = await engine.handleMessage({ text: '/轉 30/12 28/12', senderName: 'Allan Koh' });
  assert.equal(dupBlocked.mutated, false);
  assert.match(dupBlocked.reply, /已經在 28\/12/);
  assert.ok(store.findSession('30/12').players.some((p) => p.name === 'Allan Koh'));

  await engine.handleMessage({ text: '+1 30/12', senderName: 'Janette@bg' });
  const fullBlocked = await engine.handleMessage({ text: '/轉 30/12 28/12', senderName: 'Janette@bg' });
  assert.equal(fullBlocked.mutated, false);
  assert.match(fullBlocked.reply, /已滿人/);
  assert.ok(store.findSession('30/12').players.some((p) => p.name === 'Janette@bg'));

  const moved = await engine.handleMessage({ text: '/轉 30/12 29/12 19:15', senderName: 'Allan Koh' });
  assert.equal(moved.mutated, true);
  assert.ok(!store.findSession('30/12').players.some((p) => p.name === 'Allan Koh'));
  const p29 = store.findSession('29/12').players.find((p) => p.name === 'Allan Koh');
  assert.equal(p29.note, '19:15');

  const left = await engine.handleMessage({ text: '-1 29/12', senderName: 'Allan Koh' });
  assert.equal(left.mutated, true);
  assert.ok(!store.findSession('29/12').players.some((p) => p.name === 'Allan Koh'));
});

test('CloudflareApiStore syncs Railway WhatsApp Bot commands directly with Cloudflare D1 Worker', async () => {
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
  });

  // 1. WhatsApp /局 reads live D1 state
  const listRes = await engine.handleMessage({ text: '/局', senderName: 'Wayne' });
  assert.match(listRes.reply, /28\/12 \(星期一\)/);
  assert.match(listRes.reply, /https:\/\/everbiu-bg-booking\.example\.workers\.dev/);

  // 2. WhatsApp +1 mutates D1 and rejects duplicate empty +1 without wiping note
  const joinRes = await engine.handleMessage({
    text: '+1 29/12 19:00 Catan',
    senderName: 'Janette@bg',
  });
  assert.equal(joinRes.mutated, true);
  assert.match(joinRes.reply, /Janette@bg \(19:00 Catan\)/);

  const dupJoin = await engine.handleMessage({ text: '+1 29/12', senderName: 'Janette@bg' });
  assert.equal(dupJoin.mutated, false);
  assert.match(dupJoin.reply, /已經在 29\/12/);

  // 3. WhatsApp /開局 writes new session to Cloudflare D1
  const createRes = await engine.handleMessage({
    text: '/開局 4/1 6人 血染鐘樓',
    senderName: 'Lara@botc',
  });
  assert.equal(createRes.mutated, true);
  assert.match(createRes.reply, /\*4\/1 \(星期一\)\*｜血染鐘樓/);

  // 4. WhatsApp /轉 moves player in D1
  const switchRes = await engine.handleMessage({
    text: '/轉 29/12 4/1 19:30',
    senderName: 'Janette@bg',
  });
  assert.equal(switchRes.mutated, true);
  const state = await cfStore.getState();
  assert.ok(state.sessions.find((s) => s.dateKey === '4/1').players.some((p) => p.name === 'Janette@bg'));

  // 5. WhatsApp /設定地點 updates Cloudflare D1 venue FAQ
  const venueUpd = await engine.handleMessage({
    text: '/設定地點 旺角好景商業中心 1502 室',
    senderName: 'Wayne',
  });
  assert.equal(venueUpd.mutated, true);
  assert.match(venueUpd.reply, /好景商業中心 1502 室/);
});
