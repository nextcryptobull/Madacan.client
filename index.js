/**
 * Madacan Client — company client portal.
 *
 * Composition root: boots the database (schema + seed + legacy adoption),
 * mounts the authenticated API under /api and serves the SPA from public/.
 */
require('dotenv').config();
const path = require('path');
const express = require('express');

const db = require('./src/db');
const auth = require('./src/auth');
const { seedIfEmpty, adoptLegacyRows } = require('./src/seed');
const apiRoutes = require('./src/routes');

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));
app.use('/api', apiRoutes);

// ------------------------------------------------------------ diagnostics

app.get('/health', (req, res) => {
  res.json({
    status: 'OK',
    message: 'Madacan client is running',
    database: db.dbMode()
  });
});

app.get('/api/status', (req, res) => {
  res.json({
    status: 'connected',
    timestamp: new Date().toISOString(),
    service: 'madacan-client',
    database: db.dbMode()
  });
});

// Database diagnostic endpoint: every table, its columns and row counts.
app.get('/api/db-status', async (req, res) => {
  const report = {
    envVarsPresent: {
      TURSO_DATABASE_URL: !!process.env.TURSO_DATABASE_URL,
      TURSO_AUTH_TOKEN: !!process.env.TURSO_AUTH_TOKEN
    },
    databaseMode: db.dbMode(),
    clientInitialized: false,
    allTables: [],
    tableDetails: {},
    errors: []
  };
  try {
    const rows = await db.query(
      "SELECT name, sql FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'");
    report.allTables = rows.map(r => ({ name: r.name, createSql: r.sql }));
    for (const row of rows) {
      const tableName = row.name;
      try {
        const cols = await db.query(`PRAGMA table_info("${tableName}")`);
        const count = await db.query(`SELECT COUNT(*) AS n FROM "${tableName}"`);
        report.tableDetails[tableName] = {
          columns: cols.map(c => ({ name: c.name, type: c.type })),
          rowCount: count[0].n
        };
      } catch (e) {
        report.tableDetails[tableName] = { error: e.message };
      }
    }
    report.clientInitialized = true;
  } catch (e) {
    report.errors.push('Schema introspection failed: ' + e.message);
  }
  res.json(report);
});

// ------------------------------------------------------------ errors & 404

app.use((err, req, res, next) => {
  console.error('Server error:', err);
  res.status(500).json({ success: false, error: 'Internal server error', message: err.message });
});

app.use((req, res) => {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({ success: false, error: 'API endpoint not found' });
  }
  res.status(404).json({ success: false, error: 'Page not found' });
});

// ------------------------------------------------------------ boot

async function boot() {
  auth.setRun(db.run);
  await db.ensureSchema();
  await seedIfEmpty();
  await adoptLegacyRows();
}

if (require.main === module) {
  const PORT = process.env.PORT || 3000;
  boot()
    .then(() => {
      app.listen(PORT, () => {
        console.log(`Madacan client portal listening on http://localhost:${PORT}`);
        console.log(`Database mode: ${db.dbMode()}`);
        console.log('Demo logins: client1/client123 (Madacan Group), client2/client123 (Acme), client3/client123 (Northwind)');
      });
    })
    .catch(err => {
      console.error('Boot failed:', err);
      process.exit(1);
    });
}

// Vercel serverless handler: schema/seed run lazily on first request.
let bootPromise = null;
function ensureBooted() {
  if (!bootPromise) bootPromise = boot().catch(err => { bootPromise = null; throw err; });
  return bootPromise;
}
module.exports = (req, res) => {
  ensureBooted().then(() => app(req, res)).catch(err => {
    res.status(500).json({ success: false, error: 'Boot failed', message: err.message });
  });
};
