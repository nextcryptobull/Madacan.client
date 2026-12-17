/**
 * Database layer.
 *
 * Uses the @libsql/client for both remote Turso databases and local files, so
 * the exact same client API is used everywhere (single code path):
 *   - TURSO_DATABASE_URL + TURSO_AUTH_TOKEN set  -> remote Turso (production)
 *   - otherwise                                  -> local SQLite file (dev/demo)
 *
 * On startup it creates the schema if missing, migrates tables from previous
 * versions of this app (Employee / JobOffer / purchase_orders ...) and hands
 * them to the seeding step.
 */
const path = require('path');
const fs = require('fs');
const os = require('os');
const { createClient } = require('@libsql/client');

let client = null;
let initError = null;
let dbMode = 'none';

function resolveLocalFile() {
  if (process.env.DATABASE_FILE) return process.env.DATABASE_FILE;
  // On Vercel the filesystem is read-only except /tmp.
  if (process.env.VERCEL) return path.join(os.tmpdir(), 'madacan-client.db');
  return path.join(__dirname, '..', 'data', 'madacan-client.db');
}

function getDb() {
  if (client) return client;

  const url = process.env.TURSO_DATABASE_URL;
  const token = process.env.TURSO_AUTH_TOKEN;
  try {
    if (url && token) {
      client = createClient({ url, authToken: token });
      dbMode = 'turso';
    } else {
      const file = resolveLocalFile();
      fs.mkdirSync(path.dirname(file), { recursive: true });
      client = createClient({ url: 'file:' + file });
      dbMode = 'local';
    }
    return client;
  } catch (err) {
    initError = 'Database init failed: ' + err.message;
    console.error(initError);
    return null;
  }
}

/** Run a write/DDL statement. Throws on failure. */
async function run(sql, params) {
  const db = getDb();
  if (!db) throw new Error(initError || 'Database unavailable');
  const result = await db.execute({ sql, args: params || [] });
  return result;
}

/** Run a read query. Throws on failure. */
async function query(sql, params) {
  const db = getDb();
  if (!db) throw new Error(initError || 'Database unavailable');
  const result = await db.execute({ sql, args: params || [] });
  return result.rows;
}

/** Try a DDL/insert; report but never throw (used during boot). */
async function soft(sql, params) {
  try {
    await run(sql, params);
    return true;
  } catch (err) {
    console.error('DB soft step failed:', err.message, '| SQL:', sql.substring(0, 90));
    return false;
  }
}

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS companies (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS client_users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    full_name TEXT NOT NULL,
    position TEXT NOT NULL DEFAULT '',
    company_id INTEGER NOT NULL,
    role TEXT NOT NULL DEFAULT 'client',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS client_sessions (
    token TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    expires_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS employees (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    company_id INTEGER NOT NULL,
    full_name TEXT NOT NULL,
    position TEXT NOT NULL DEFAULT '',
    department TEXT NOT NULL DEFAULT '',
    client_department TEXT NOT NULL DEFAULT '',
    matricule TEXT NOT NULL DEFAULT '',
    badge_number TEXT NOT NULL DEFAULT '',
    email TEXT NOT NULL DEFAULT '',
    phone TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'active',
    hr_employee_id TEXT,
    photo_url TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS contracts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    company_id INTEGER NOT NULL,
    employee_id INTEGER,
    hr_employee_id TEXT,
    contract_number TEXT NOT NULL,
    contract_type TEXT NOT NULL DEFAULT '',
    client_name TEXT NOT NULL DEFAULT '',
    start_date TEXT NOT NULL DEFAULT '',
    end_date TEXT NOT NULL DEFAULT '',
    value_amount REAL NOT NULL DEFAULT 0,
    currency TEXT NOT NULL DEFAULT 'USD',
    status TEXT NOT NULL DEFAULT 'active',
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS purchase_orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    company_id INTEGER NOT NULL,
    contract_id INTEGER NOT NULL,
    po_number TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    amount REAL NOT NULL DEFAULT 0,
    currency TEXT NOT NULL DEFAULT 'USD',
    order_date TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'open',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS leave_balances (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    company_id INTEGER NOT NULL,
    employee_id INTEGER NOT NULL,
    year INTEGER NOT NULL,
    entitlement_days REAL NOT NULL DEFAULT 0,
    used_days REAL NOT NULL DEFAULT 0,
    hr_balance_year INTEGER,
    hr_balance_month INTEGER,
    synced_at TEXT,
    UNIQUE (employee_id, year)
  )`,
  `CREATE TABLE IF NOT EXISTS leaves (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    company_id INTEGER NOT NULL,
    employee_id INTEGER NOT NULL,
    leave_type TEXT NOT NULL DEFAULT 'annual',
    start_date TEXT NOT NULL,
    end_date TEXT NOT NULL,
    days REAL NOT NULL DEFAULT 1,
    reason TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'approved',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS complaints (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    company_id INTEGER NOT NULL,
    employee_id INTEGER NOT NULL,
    complaint_type TEXT NOT NULL DEFAULT 'general',
    description TEXT NOT NULL,
    severity TEXT NOT NULL DEFAULT 'medium',
    status TEXT NOT NULL DEFAULT 'received',
    client_complaint_id INTEGER,
    acknowledged_at TEXT,
    resolution TEXT,
    resolved_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS hiring_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    company_id INTEGER NOT NULL,
    title TEXT NOT NULL,
    department TEXT NOT NULL DEFAULT '',
    description TEXT NOT NULL DEFAULT '',
    skills TEXT NOT NULL DEFAULT '',
    headcount INTEGER NOT NULL DEFAULT 1,
    salary_min REAL NOT NULL DEFAULT 0,
    salary_max REAL NOT NULL DEFAULT 0,
    deadline TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'submitted',
    hr_job_offer_id TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS hiring_candidates (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    company_id INTEGER NOT NULL,
    request_id INTEGER NOT NULL,
    candidate_id TEXT NOT NULL,
    application_id TEXT NOT NULL,
    display_name TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'screening',
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(request_id, candidate_id)
  )`,
  `CREATE TABLE IF NOT EXISTS integration_outbox (
    id TEXT PRIMARY KEY, type TEXT NOT NULL, source_id TEXT NOT NULL, payload TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending', attempts INTEGER NOT NULL DEFAULT 0,
    last_error TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')), sent_at TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS integration_inbox (
    id TEXT PRIMARY KEY, payload TEXT NOT NULL, processed_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS hr_tickets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    company_id INTEGER NOT NULL,
    employee_id INTEGER,
    employee_name TEXT NOT NULL DEFAULT '',
    ticket_type TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'open',
    source_type TEXT,
    source_id TEXT,
    acknowledged_at TEXT,
    registered_at TEXT,
    resolution TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`
];

/** Tables used by the previous version of this app. */
const LEGACY_TABLES = {
  employees: 'Employee',
  contracts: 'JobOffer',
  purchase_orders: 'purchase_orders'
};

async function listTables() {
  try {
    const rows = await query("SELECT name FROM sqlite_master WHERE type='table'");
    return rows.map(r => r.name);
  } catch (err) {
    return [];
  }
}

async function tableColumns(table) {
  try {
    const rows = await query(`PRAGMA table_info("${table}")`);
    return rows.map(r => r.name);
  } catch (err) {
    return [];
  }
}

/**
 * A previous version of this app already had a `purchase_orders` table with a
 * different shape (no company_id / contract link columns). If such a table
 * exists, rename it out of the way so `CREATE TABLE IF NOT EXISTS` can create
 * the new one; the renamed table is later consumed by the legacy adoption step.
 */
async function migrateOldPurchaseOrders() {
  const tables = await listTables();
  if (!tables.includes('purchase_orders')) return;
  const cols = await tableColumns('purchase_orders');
  if (cols.includes('company_id')) return; // already the new shape

  const hasLegacy = tables.includes('purchase_orders_legacy');
  await soft(`ALTER TABLE purchase_orders RENAME TO purchase_orders_legacy`);
  console.log('Legacy purchase orders table renamed to purchase_orders_legacy'
    + (hasLegacy ? ' (replacing previous legacy copy)' : ''));
}

/**
 * Rows from the legacy tables (previous version of this app) are adopted into
 * the company the demo seed creates, so clients keep seeing their old data.
 * Handled in seed.js which knows the company; here we only expose the readers.
 */
async function readLegacyRows() {
  const tables = await listTables();
  const out = {};
  for (const [newTable, legacyName] of Object.entries(LEGACY_TABLES)) {
    const name = legacyName === 'purchase_orders' ? 'purchase_orders_legacy' : legacyName;
    if (!tables.includes(name)) continue;
    try {
      out[newTable] = await query(`SELECT * FROM "${name}"`);
    } catch (err) {
      out[newTable] = [];
    }
  }
  return out;
}

async function ensureSchema() {
  await migrateOldPurchaseOrders();
  for (const ddl of SCHEMA) {
    await soft(ddl);
  }
  await soft(`ALTER TABLE employees ADD COLUMN hr_employee_id TEXT`);
  await soft(`ALTER TABLE employees ADD COLUMN client_department TEXT NOT NULL DEFAULT ''`);
  await soft(`ALTER TABLE employees ADD COLUMN matricule TEXT NOT NULL DEFAULT ''`);
  await soft(`ALTER TABLE employees ADD COLUMN badge_number TEXT NOT NULL DEFAULT ''`);
  // Existing production databases may predate employee photo support.
  // The CREATE TABLE above does not add columns to an already-existing table.
  await soft(`ALTER TABLE employees ADD COLUMN photo_url TEXT`);
  // Contracts may reference an HR employee directly (pull-employees filter key).
  await soft(`ALTER TABLE contracts ADD COLUMN hr_employee_id TEXT`);
  await soft(`CREATE INDEX IF NOT EXISTS idx_contracts_hr_employee_id ON contracts(hr_employee_id)`);
  await soft(`ALTER TABLE leave_balances ADD COLUMN hr_balance_year INTEGER`);
  await soft(`ALTER TABLE leave_balances ADD COLUMN hr_balance_month INTEGER`);
  await soft(`ALTER TABLE leave_balances ADD COLUMN synced_at TEXT`);
  for (const column of ['client_complaint_id INTEGER', 'acknowledged_at TEXT', 'resolution TEXT', 'resolved_at TEXT']) {
    await soft(`ALTER TABLE complaints ADD COLUMN ${column}`);
  }
  for (const column of ['source_type TEXT', 'source_id TEXT', 'acknowledged_at TEXT', 'registered_at TEXT', 'resolution TEXT', 'notes TEXT']) {
    await soft(`ALTER TABLE hr_tickets ADD COLUMN ${column}`);
  }
  await soft(`CREATE UNIQUE INDEX IF NOT EXISTS idx_employees_hr_id ON employees(hr_employee_id) WHERE hr_employee_id IS NOT NULL`);
  // One-time cleanup: drop ad-hoc seed rows (hr_employee_id IS NULL) from the
  // shared DB. Legit rows created via the HR pull always carry hr_employee_id.
  // Guarded by ALLOW_SEED so a local dev database with demo data survives.
  if (process.env.NODE_ENV !== 'production' || process.env.ALLOW_SEED !== 'true') {
    await soft(`DELETE FROM employees WHERE hr_employee_id IS NULL`);
  }
  // Entitlement is HR-owned: zero until HRWorkspace supplies an entered month.
  // Synced values survive restarts; legacy/demo defaults are cleared.
  await soft(`UPDATE leave_balances SET entitlement_days = 0 WHERE synced_at IS NULL`);
}

module.exports = { getDb, run, query, soft, ensureSchema, readLegacyRows, dbMode: () => dbMode };
