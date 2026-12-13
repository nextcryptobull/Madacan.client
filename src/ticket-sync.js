const { run, query } = require('./db');

async function applyHrEvent(event) {
  const sourceId = String(event.sourceId);
  if (event.type === 'complaint_status') {
    const rows = await query('SELECT id FROM complaints WHERE id = ? LIMIT 1', [Number(sourceId)]);
    if (!rows.length) throw new Error('Client complaint not found');
    await run(`UPDATE complaints SET status = ?, acknowledged_at = COALESCE(acknowledged_at, CASE WHEN ? = 'acknowledged' THEN datetime('now') END),
      resolution = COALESCE(?, resolution), resolved_at = CASE WHEN ? IN ('resolved','closed') THEN COALESCE(?, datetime('now')) ELSE resolved_at END WHERE id = ?`,
      [event.data.status, event.data.status, event.data.resolution || null, event.data.status, event.data.dateResolved || null, Number(sourceId)]);
  } else if (event.type === 'leave_ticket_status') {
    const rows = await query("SELECT id FROM hr_tickets WHERE source_type = 'leave' AND source_id = ? LIMIT 1", [sourceId]);
    if (!rows.length) throw new Error('Client leave ticket not found');
    await run(`UPDATE hr_tickets SET status = ?, acknowledged_at = COALESCE(acknowledged_at, CASE WHEN ? = 'acknowledged' THEN datetime('now') END),
      registered_at = CASE WHEN ? = 'registered' THEN datetime('now') ELSE registered_at END, updated_at = datetime('now') WHERE id = ?`,
      [event.data.status, event.data.status, event.data.status, rows[0].id]);
  } else if (event.type === 'hiring_status') {
    await run('UPDATE hiring_requests SET status = ?, hr_job_offer_id = COALESCE(?, hr_job_offer_id), updated_at = datetime(\'now\') WHERE id = ?',
      [event.data.status, event.data.jobOfferId || null, Number(sourceId)]);
  } else if (event.type === 'hiring_candidate') {
    await run(`INSERT INTO hiring_candidates (company_id, request_id, candidate_id, application_id, display_name, status, updated_at)
      VALUES ((SELECT company_id FROM hiring_requests WHERE id = ?), ?, ?, ?, ?, ?, datetime('now'))
      ON CONFLICT(request_id, candidate_id) DO UPDATE SET status = excluded.status, application_id = excluded.application_id, updated_at = datetime('now')`,
      [Number(event.sourceId), Number(event.sourceId), event.data.candidateId, event.data.applicationId, event.data.displayName, event.data.status]);
  } else {
    throw new Error(`Unsupported HR event: ${event.type}`);
  }
  await run('INSERT OR IGNORE INTO integration_inbox (id, payload) VALUES (?, ?)', [`${event.type}:${sourceId}:${event.data.status || ''}`, JSON.stringify(event)]);
}

module.exports = { applyHrEvent };
