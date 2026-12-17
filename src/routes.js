/**
 * All API routes. Every data endpoint requires a client session and scopes
 * queries to the client's own company (data isolation between companies).
 */
const express = require('express');
const crypto = require('crypto');
const db = require('./db');
const { verifyPassword, createSession, registerClient, requireClient } = require('./auth');
const store = require('./store');
const { applyHrEvent } = require('./ticket-sync');
const { flushOutbox } = require('./integration');
const { pullHrEmployees } = require('./sync-employees');
const router = express.Router();

function ok(res, data, extra) {
  res.json({ success: true, data, ...(extra || {}) });
}
function fail(res, status, error) {
  res.status(status).json({ success: false, error });
}

function wrap(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(err => {
      console.error('API error on', req.method, req.path, err.message);
      if (err.status) return fail(res, err.status, err.message);
      fail(res, 500, 'Internal server error');
    });
  };
}

function requireHrIntegration(req, res, next) {
  const secret = process.env.HR_LEAVE_SYNC_SECRET;
  if (!secret) return fail(res, 503, 'HR leave synchronization is not configured');
  const provided = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const expectedBuffer = Buffer.from(secret);
  const providedBuffer = Buffer.from(provided);
  if (expectedBuffer.length !== providedBuffer.length || !crypto.timingSafeEqual(expectedBuffer, providedBuffer)) {
    return fail(res, 401, 'Unauthorized');
  }
  next();
}

// ------------------------------------------------------------ auth

// Client account creation is reserved for the Madacan HR team (MAW HR
// members) acting from HRWorkspace over the integration; the public signup
// flow was removed from the login page. Guarded by the shared integration
// secret (Bearer) like the other HR-to-client endpoints.
router.post('/auth/signup', requireHrIntegration, wrap(async (req, res) => {
  const body = req.body || {};
  const data = {
    username: String(body.username || '').trim(),
    password: String(body.password || ''),
    full_name: String(body.full_name || '').trim(),
    position: String(body.position || '').trim(),
    company: String(body.company || body.company_name || '').trim()
  };
  if (!/^[A-Za-z0-9._-]{3,64}$/.test(data.username)) {
    return fail(res, 400, 'Username must be 3-64 characters using letters, numbers, dots, underscores or hyphens');
  }
  if (data.password.length < 8 || data.password.length > 128) {
    return fail(res, 400, 'Password must be between 8 and 128 characters');
  }
  if (!data.full_name || data.full_name.length > 120) return fail(res, 400, 'Full name is required (maximum 120 characters)');
  if (!data.position || data.position.length > 120) return fail(res, 400, 'Position is required (maximum 120 characters)');
  if (!data.company || data.company.length > 160) return fail(res, 400, 'Company is required (maximum 160 characters)');

  try {
    const account = await registerClient(db.getDb(), data);
    const token = await createSession(db.run, db.query, account.user.id);
    res.status(201).json({ success: true, data: { token, ...account } });
  } catch (err) {
    if (/UNIQUE constraint failed/i.test(err.message || '')) {
      return fail(res, 409, 'That username or company is already registered');
    }
    throw err;
  }
}));

router.post('/auth/login', wrap(async (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password) return fail(res, 400, 'username and password are required');

  const rows = await db.query(
    `SELECT u.*, c.name AS company_name FROM client_users u
       JOIN companies c ON c.id = u.company_id
      WHERE u.username = ?`, [String(username).trim()]);
  if (rows.length === 0) return fail(res, 401, 'Invalid username or password');

  const user = rows[0];
  if (!verifyPassword(password, user.password_hash)) return fail(res, 401, 'Invalid username or password');

  const token = await createSession(db.run, db.query, user.id);
  ok(res, {
    token,
    user: {
      id: user.id, username: user.username, full_name: user.full_name,
      position: user.position, role: user.role
    },
    company: { id: user.company_id, name: user.company_name }
  });
}));

router.post('/auth/logout', requireClient, wrap(async (req, res) => {
  const header = req.headers['authorization'] || '';
  const token = header.slice(7);
  await db.run('DELETE FROM client_sessions WHERE token = ?', [token]);
  ok(res, { loggedOut: true });
}));

router.get('/auth/me', requireClient, wrap(async (req, res) => {
  // Profile: full name, position and company of the logged-in client.
  ok(res, {
    user: req.user,
    company: req.company
  });
}));

// ------------------------------------------------------------ dashboard (scoped)

router.get('/dashboard', requireClient, wrap(async (req, res) => {
  const companyId = req.company.id;
  // Refresh the employee list from HRWorkspace on dashboard load: employees
  // appear here only when HR assigns them to a PO matching one of this
  // company's purchase orders (sync-employees pull rule).
  // The pull result is returned as pullInfo (and logged) so a silent failure
  // (missing env, rejected secret, feed error) is diagnosable from the API.
  let pullInfo;
  try {
    pullInfo = await pullHrEmployees();
    if (pullInfo && pullInfo.success === false) console.error('HR pull failed:', pullInfo.error);
  } catch (e) {
    console.error('HR pull failed:', e.message);
    pullInfo = { success: false, error: e.message };
  }
  const employees = await store.listEmployees(companyId);
  const contracts = await store.listContracts(companyId);
  const pos = await store.listPurchaseOrders(companyId);
  const tickets = await store.listHrTickets(companyId);
  const hiring = await store.listHiringRequests(companyId);
  await flushOutbox(10);
  ok(res, { employees, contracts, purchase_orders: pos, hr_tickets: tickets, hiring, pullInfo });
}));

// ------------------------------------------------------------ employees

router.get('/employees', requireClient, wrap(async (req, res) => {
  ok(res, await store.listEmployees(req.company.id));
}));

router.get('/employees/:id', requireClient, wrap(async (req, res) => {
  const employee = await store.getEmployee(req.company.id, req.params.id);
  if (!employee) return fail(res, 404, 'Employee not found for this company');
  const leaves = await store.listLeaves(req.company.id, employee.id);
  ok(res, { ...employee, leaves });
}));

// ------------------------------------------------------------ contracts (full CRUD)

router.get('/contracts', requireClient, wrap(async (req, res) => {
  ok(res, await store.listContracts(req.company.id));
}));

router.post('/contracts', requireClient, wrap(async (req, res) => {
  const b = req.body || {};
  if (!b.contract_number) return fail(res, 400, 'contract_number is required');
  const contract = await store.createContract(req.company.id, b);
  res.status(201).json({ success: true, data: contract });
}));

router.put('/contracts/:id', requireClient, wrap(async (req, res) => {
  const contract = await store.updateContract(req.company.id, req.params.id, req.body || {});
  if (!contract) return fail(res, 404, 'Contract not found for this company');
  ok(res, contract);
}));

router.delete('/contracts/:id', requireClient, wrap(async (req, res) => {
  const deleted = await store.deleteContract(req.company.id, req.params.id);
  if (!deleted) return fail(res, 404, 'Contract not found for this company');
  ok(res, { deleted: true });
}));

// ------------------------------------------------------------ HR tickets (client view)

// The frontend tickets window polls GET /api/hr/tickets and closes rows via
// PATCH /api/hr/tickets/:id (public/index.html). Both were missing, causing
// the 404s on the HR tickets tab. Company-scoped like every other list.
router.get('/hr/tickets', requireClient, wrap(async (req, res) => {
  ok(res, await store.listHrTickets(req.company.id));
}));

router.get('/hr/tickets/:id', requireClient, wrap(async (req, res) => {
  const ticket = await store.getHrTicket(req.company.id, req.params.id);
  if (!ticket) return fail(res, 404, 'Ticket not found for this company');
  ok(res, ticket);
}));

router.patch('/hr/tickets/:id', requireClient, wrap(async (req, res) => {
  const b = req.body || {};
  const valid = ['open', 'pending', 'in_progress', 'acknowledged', 'resolved', 'closed'];
  if (b.status && !valid.includes(b.status)) {
    return fail(res, 400, `status must be one of: ${valid.join(', ')}`);
  }
  const ticket = await store.updateHrTicket(req.company.id, req.params.id, b);
  if (!ticket) return fail(res, 404, 'Ticket not found for this company');
  ok(res, ticket);
}));

router.delete('/hr/tickets/:id', requireClient, wrap(async (req, res) => {
  const deleted = await store.deleteHrTicket(req.company.id, req.params.id);
  if (!deleted) return fail(res, 404, 'Ticket not found for this company');
  ok(res, { deleted: true });
}));

// ------------------------------------------------------------ purchase orders (full CRUD)

router.get('/purchase-orders', requireClient, wrap(async (req, res) => {

  ok(res, await store.listPurchaseOrders(req.company.id));
}));

router.post('/purchase-orders', requireClient, wrap(async (req, res) => {
  const b = req.body || {};
  if (!b.po_number) return fail(res, 400, 'po_number is required');
  if (!b.contract_id) return fail(res, 400, 'contract_id is required');
  const po = await store.createPurchaseOrder(req.company.id, b);
  res.status(201).json({ success: true, data: po });
}));

router.put('/purchase-orders/:id', requireClient, wrap(async (req, res) => {
  const po = await store.updatePurchaseOrder(req.company.id, req.params.id, req.body || {});
  if (!po) return fail(res, 404, 'Purchase order not found for this company');
  ok(res, po);
}));

router.delete('/purchase-orders/:id', requireClient, wrap(async (req, res) => {
  const deleted = await store.deletePurchaseOrder(req.company.id, req.params.id);
  if (!deleted) return fail(res, 404, 'Purchase order not found for this company');
  ok(res, { deleted: true });
}));

// ------------------------------------------------------------ HR integrations

router.post('/integrations/hr/ticket-event', requireHrIntegration, wrap(async (req, res) => {
  await applyHrEvent(req.body);
  ok(res, { processed: true });
}));

router.post('/integrations/client/tickets', requireHrIntegration, wrap(async (req, res) => {
  const { ticket_id, status, notes } = req.body;
  
  if (!ticket_id) {
    return fail(res, 400, 'ticket_id is required');
  }
  
  // Update the ticket status in the database
  const updated = await db.run(
    `UPDATE hr_tickets 
     SET status = ?, updated_at = CURRENT_TIMESTAMP, notes = ?
     WHERE id = ?`,
    [status || 'pending', notes || '', ticket_id]
  );
  
  if (updated.changes === 0) {
    return fail(res, 404, 'Ticket not found');
  }
  
  ok(res, { 
    ticket_id, 
    status: status || 'pending',
    updated_at: new Date().toISOString()
  });
}));

// ------------------------------------------------------------ sync (HR pull)

function authorizeCronOrAdmin(req, res, next) {
  // Vercel Cron requests carry Authorization: Bearer ${CRON_SECRET}
  // (CRON_SECRET is auto-injected as an env var on Vercel).
  const cronSecret = process.env.CRON_SECRET;
  if (cronSecret) {
    const provided = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    const expected = Buffer.from(cronSecret);
    const supplied = Buffer.from(provided);
    if (expected.length === supplied.length && crypto.timingSafeEqual(expected, supplied)) {
      return next();
    }
  }
  // Manual/admin trigger: same shared integration secret as the pull itself.
  const secret = process.env.CLIENT_INTEGRATION_SECRET;
  if (secret) {
    const provided = (req.headers['x-integration-secret'] || '').trim()
      || (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    const expected = Buffer.from(secret);
    const supplied = Buffer.from(provided);
    if (expected.length === supplied.length && crypto.timingSafeEqual(expected, supplied)) {
      return next();
    }
  }
  return fail(res, 401, 'Unauthorized: cron secret or integration secret required');
}

const pullEmployeesHandler = wrap(async (req, res) => {
  const result = await pullHrEmployees();
  if (!result.success) return fail(res, 502, result.error || 'Pull from HRWorkspace failed');
  ok(res, { inserted: result.inserted, updated: result.updated, skipped: result.skipped, adopted: result.adopted || 0, removed: result.removed || 0, total: result.total },
    { pulledAt: result.pulledAt });
});

// GET for Vercel Cron (hourly), POST for manual triggers — both guarded.
router.get('/sync/pull-employees', authorizeCronOrAdmin, pullEmployeesHandler);
router.post('/sync/pull-employees', authorizeCronOrAdmin, pullEmployeesHandler);

// ------------------------------------------------------------ integrations (outgoing)

router.post('/integrations/client', requireClient, wrap(async (req, res) => {
  const { type, data } = req.body;
  if (!type || !data) return fail(res, 400, 'type and data are required');
  
  const outboxId = await db.run(
    `INSERT INTO integration_outbox (company_id, type, data, created_at)
     VALUES (?, ?, ?, CURRENT_TIMESTAMP)`,
    [req.company.id, type, JSON.stringify(data)]
  );
  
  ok(res, { 
    id: outboxId.id,
    queued: true,
    message: 'Event queued for processing'
  });
}));

module.exports = router;