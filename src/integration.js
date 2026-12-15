const { run, query } = require('./db');

async function flushOutbox(limit = 20) {
  const pending = await query("SELECT * FROM integration_outbox WHERE status = 'pending' ORDER BY created_at LIMIT ?", [limit]);
  for (const row of pending) {
    const baseUrl = process.env.HRWORKSPACE_URL?.trim().replace(/\/$/, '');
    // Preferred shared secret for the client→HR push; falls back to the
    // legacy HR_LEAVE_SYNC_SECRET so a partially-migrated deploy still works.
    const secret = process.env.CLIENT_INTEGRATION_SECRET?.trim() || process.env.HR_LEAVE_SYNC_SECRET?.trim();
    if (!baseUrl || !secret) {
      await run('UPDATE integration_outbox SET last_error = ? WHERE id = ?', ['HR integration is not configured', row.id]);
      continue;
    }
    try {
      const response = await fetch(`${baseUrl}/api/integrations/client`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-integration-secret': secret, Authorization: `Bearer ${secret}` },
        body: row.payload,
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) throw new Error(`HRWorkspace returned ${response.status}`);
      await run("UPDATE integration_outbox SET status = 'sent', sent_at = datetime('now'), last_error = NULL WHERE id = ?", [row.id]);
    } catch (error) {
      await run('UPDATE integration_outbox SET attempts = attempts + 1, last_error = ? WHERE id = ?', [error.message, row.id]);
    }
  }
}

async function queueOutbox(type, sourceId, data) {
  const id = `${type}:${sourceId}:${data.status || ''}`;
  await run(`INSERT OR IGNORE INTO integration_outbox (id, type, source_id, payload, status, attempts, created_at)
             VALUES (?, ?, ?, ?, 'pending', 0, datetime('now'))`,
    [id, type, String(sourceId), JSON.stringify({ type, sourceId, data })]);
  await flushOutbox(10);
}

module.exports = { queueOutbox, flushOutbox };