/* =========================================================
 *  local/store.js — the console's own database, on this machine
 *
 *  The app used to keep everything in the hosted cloud database. When that
 *  resource was isolated (billing), the console and the public site both
 *  went dark. This module gives the same tables to the same RPC surface,
 *  backed by SQLite on disk, so `node serve.js` is a complete server on its
 *  own — no account, no quota, no network.
 *
 *  Shape for shape it mirrors backend/schema.sql: same table names, same
 *  column names, same meanings. Timestamps are ISO-8601 strings, booleans
 *  are 0/1, and JSON documents are text — the RPC layer converts them back
 *  so the clients (which were written against Postgres) see no difference.
 * ========================================================= */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { DatabaseSync } = require('node:sqlite');

const DATA_DIR = process.env.P2_DATA_DIR ? path.resolve(process.env.P2_DATA_DIR) : path.join(__dirname, '..', 'data');
const DB_FILE = path.join(DATA_DIR, 'p2.db');

const DDL = `
CREATE TABLE IF NOT EXISTS match_votes (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  match_id   TEXT NOT NULL,
  voter_id   TEXT NOT NULL,
  pick       TEXT NOT NULL,
  league     TEXT,
  kickoff    TEXT,
  home_name  TEXT,
  away_name  TEXT,
  user_id    TEXT,
  email      TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  result     TEXT,
  hit        INTEGER,
  points     INTEGER NOT NULL DEFAULT 0,
  settled_at TEXT,
  UNIQUE (match_id, voter_id)
);
CREATE INDEX IF NOT EXISTS ix_votes_match ON match_votes(match_id);
CREATE INDEX IF NOT EXISTS ix_votes_voter ON match_votes(voter_id);
CREATE INDEX IF NOT EXISTS ix_votes_kick  ON match_votes(kickoff);
CREATE INDEX IF NOT EXISTS ix_votes_created ON match_votes(created_at);

CREATE TABLE IF NOT EXISTS site_config (
  id         INTEGER PRIMARY KEY CHECK (id = 1),
  data       TEXT NOT NULL,
  version    INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS match_results (
  match_id   TEXT PRIMARY KEY,
  league     TEXT,
  kickoff    TEXT,
  home_score INTEGER,
  away_score INTEGER,
  outcome    TEXT NOT NULL,
  base_points INTEGER NOT NULL DEFAULT 10,
  settled_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS blocked_voters (
  voter_id   TEXT PRIMARY KEY,
  reason     TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS admin_audit (
  id     INTEGER PRIMARY KEY AUTOINCREMENT,
  action TEXT NOT NULL,
  detail TEXT,
  at     TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS profiles (
  user_id    TEXT PRIMARY KEY,
  username   TEXT NOT NULL,
  email      TEXT,
  banned     INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS code_rules (
  id              INTEGER PRIMARY KEY CHECK (id = 1),
  default_pct     INTEGER NOT NULL DEFAULT 10,
  template_soccer TEXT NOT NULL,
  template_hoops  TEXT NOT NULL,
  expires_days    INTEGER NOT NULL DEFAULT 30,
  send_email      INTEGER NOT NULL DEFAULT 0,
  updated_at      TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS discount_codes (
  code        TEXT PRIMARY KEY,
  match_id    TEXT UNIQUE,
  pct         INTEGER NOT NULL DEFAULT 10,
  status      TEXT NOT NULL DEFAULT 'open',
  auto_code   INTEGER NOT NULL DEFAULT 1,
  expires_at  TEXT,
  created_at  TEXT NOT NULL,
  match_label TEXT,
  league      TEXT,
  home_name   TEXT,
  away_name   TEXT,
  kickoff     TEXT,
  user_id     TEXT,
  note        TEXT
);
CREATE INDEX IF NOT EXISTS ix_codes_created ON discount_codes(created_at);

CREATE TABLE IF NOT EXISTS code_claims (
  code         TEXT NOT NULL,
  user_id      TEXT NOT NULL,
  email        TEXT,
  username     TEXT,
  status       TEXT NOT NULL DEFAULT 'open',
  email_status TEXT NOT NULL DEFAULT 'pending',
  created_at   TEXT NOT NULL,
  emailed_at   TEXT,
  UNIQUE (code, user_id)
);

CREATE TABLE IF NOT EXISTS admin_users (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  name         TEXT NOT NULL,
  key_hash     TEXT NOT NULL,
  role         TEXT NOT NULL DEFAULT 'admin',
  active       INTEGER NOT NULL DEFAULT 1,
  created_at   TEXT NOT NULL,
  last_seen_at TEXT,
  auth_version INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS admin_login_log (
  id   INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT,
  ok   INTEGER NOT NULL DEFAULT 1,
  at   TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS admin_mutation_requests (
  actor_id INTEGER NOT NULL,
  request_id TEXT NOT NULL,
  action TEXT NOT NULL,
  fingerprint TEXT NOT NULL,
  result TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY(actor_id,request_id)
);
`;

const DEFAULT_CONFIG = {
  announce: { on: false, text: '', level: 'info' },
  vote: { open: true, guest: false },
  /* an empty list means "every competition the site knows about". Seeding a
     concrete list here would freeze the catalogue at install time, and every
     league added later would be silently hidden by a stale whitelist. */
  leagues: [],
  theme: 'dark',
  pollSec: 5
};

let db = null;

function nowISO() { return new Date().toISOString(); }
function hashKey(k) {
  return crypto.createHash('sha256').update(String(k) + '|p2-local', 'utf8').digest('hex');
}

function open() {
  if (db) return db;
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  db = new DatabaseSync(DB_FILE);
  db.exec('PRAGMA busy_timeout = 5000;');
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(DDL);
  if(!db.prepare('PRAGMA table_info(admin_users)').all().some(c=>c.name==='auth_version'))db.exec('ALTER TABLE admin_users ADD COLUMN auth_version INTEGER NOT NULL DEFAULT 1');
  /* migrate older databases that predate the guest-email column */
  const mvCols = db.prepare('PRAGMA table_info(match_votes)').all().map(c => c.name);
  if (!mvCols.includes('email')) {
    db.exec('ALTER TABLE match_votes ADD COLUMN email TEXT');
  }

  /* seed the singleton rows once */
  const t = nowISO();
  if (!db.prepare('SELECT 1 AS x FROM site_config WHERE id = 1').get()) {
    db.prepare('INSERT INTO site_config (id, data, version, updated_at) VALUES (1, ?, 1, ?)')
      .run(JSON.stringify(DEFAULT_CONFIG), t);
  }
  if (!db.prepare('SELECT 1 AS x FROM code_rules WHERE id = 1').get()) {
    db.prepare('INSERT INTO code_rules (id, default_pct, template_soccer, template_hoops, expires_days, send_email, updated_at) ' +
      'VALUES (1, 10, ?, ?, 30, 0, ?)')
      .run('{home}{hs}{as}{away}{MMDD}', '{team}{MMDD}', t);
  }
  return db;
}

/* ---- tiny helpers the RPC layer leans on ---- */
const q = {
  all(sql, ...p) { return open().prepare(sql).all(...p); },
  get(sql, ...p) { return open().prepare(sql).get(...p); },
  run(sql, ...p) { return open().prepare(sql).run(...p); },
  exec(sql) { return open().exec(sql); }
};

let txDepth = 0;
/* Re-entrant: admin_settle_issue opens a transaction and then reuses
   admin_settle_match, which opens its own. Nested BEGIN is an error in
   SQLite, so only the outermost call owns the transaction. */
function tx(fn) {
  if (txDepth > 0) return fn();
  open().exec('BEGIN IMMEDIATE');
  txDepth++;
  try {
    const out = fn();
    open().exec('COMMIT');
    return out;
  } catch (e) {
    try { open().exec('ROLLBACK'); } catch (e2) { /* already rolled back */ }
    throw e;
  } finally {
    txDepth--;
  }
}

function audit(action, detail) {
  const actor=require('./audit-context').auditActor();
  const data=Object.assign({},detail&&typeof detail==='object'?detail:{}, {__actor:actor});
  q.run('INSERT INTO admin_audit (action, detail, at) VALUES (?,?,?)',
    action, JSON.stringify(data), nowISO());
}

/* ---- date helpers (the machine is the operator's own clock) ---- */
function ymd(d) {
  const x = d instanceof Date ? d : new Date(d);
  if (isNaN(x.getTime())) return '';
  return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0');
}
function daysAgoISO(n) { return new Date(Date.now() - n * 864e5).toISOString(); }

module.exports = { open, q, tx, audit, nowISO, hashKey, ymd, daysAgoISO, DB_FILE, DEFAULT_CONFIG,withAuditActor:require('./audit-context').withAuditActor };
