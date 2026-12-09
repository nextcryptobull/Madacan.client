const express = require('express');
const app = express();

app.get('/api/_dbtest', (req, res) => {
  const out = {
    hasUrl: !!process.env.TURSO_DATABASE_URL,
    hasToken: !!process.env.TURSO_AUTH_TOKEN,
    urlPrefix: process.env.TURSO_DATABASE_URL?.slice(0, 12),
    importOk: false,
    connectOk: false,
  };
  
  try {
    // Test if we can import and connect
    const { createClient } = require('@libsql/client/web');
    out.importOk = true;
    
    const client = createClient({
      url: process.env.TURSO_DATABASE_URL,
      authToken: process.env.TURSO_AUTH_TOKEN,
    });
    
    const r = client.execute('SELECT name FROM sqlite_master WHERE type=\'table\'');
    out.connectOk = true;
    out.tables = r.rows.map(row => row.name);
  } catch (e) {
    out.error = e.message;
    out.code = e.code;
  }
  
  res.status(200).json(out);
});

module.exports = app;