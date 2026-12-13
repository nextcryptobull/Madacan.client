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

router.post('/auth/signup', wrap(async (req, res) => {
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
  const employees = await store.listEmployees(companyId);
  const contracts = await store.listContracts(companyId);
  const pos = await store.listPurchaseOrders(companyId);
  const tickets = await store.listHrTickets(companyId);
  const hiring = await store.listHiringRequests(companyId);
  await flushOutbox(10);
  ok(res, { employees, contracts, purchase_orders: pos, hr_tickets: tickets, hiring });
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
  await applyHrEvent(req.body || {});
  await flushOutbox(10);
  ok(res, { processed: true });
}));

router.post('/integrations/hr/leave-entitlement', requireHrIntegration, wrap(async (req, res) => {
  const result = await store.syncLeaveEntitlement(req.body || {});
  ok(res, result);
}));

// ------------------------------------------------------------ leaves

router.get('/employees/:id/leaves', requireClient, wrap(async (req, res) => {
  const employee = await store.getEmployee(req.company.id, req.params.id);
  if (!employee) return fail(res, 404, 'Employee not found for this company');
  ok(res, { leaves: await store.listLeaves(req.company.id, employee.id), leave_balance: employee.leave_balance });
}));

router.post('/employees/:id/leaves', requireClient, wrap(async (req, res) => {
  const b = req.body || {};
  if (!b.start_date || !b.end_date) return fail(res, 400, 'start_date and end_date are required');
  const result = await store.createLeave(req.company.id, { ...b, employee_id: req.params.id });
  const tickets = await store.listHrTickets(req.company.id);
  res.status(201).json({ success: true, data: result, hr_tickets: tickets });
}));

// ------------------------------------------------------------ complaints

router.get('/employees/:id/complaints', requireClient, wrap(async (req, res) => {
  const employee = await store.getEmployee(req.company.id, req.params.id);
  if (!employee) return fail(res, 404, 'Employee not found for this company');
  ok(res, employee.complaints);
}));

router.post('/employees/:id/complaints', requireClient, wrap(async (req, res) => {
  const b = req.body || {};
  if (!b.description) return fail(res, 400, 'description is required');
  const complaint = await store.createComplaint(req.company.id, { ...b, employee_id: req.params.id });
  res.status(201).json({ success: true, data: complaint });
}));

router.get('/hiring-requests', requireClient, wrap(async (req, res) => {
  ok(res, await store.listHiringRequests(req.company.id));
}));

router.post('/hiring-requests', requireClient, wrap(async (req, res) => {
  const body = req.body || {};
  if (!body.title) return fail(res, 400, 'title is required');
  const request = await store.createHiringRequest(req.company.id, body);
  res.status(201).json({ success: true, data: request });
}));

// ------------------------------------------------------------ HR tickets

router.get('/hr/tickets', requireClient, wrap(async (req, res) => {
  ok(res, await store.listHrTickets(req.company.id));
}));

router.patch('/hr/tickets/:id', requireClient, wrap(async (req, res) => {
  const ticket = await store.updateHrTicket(req.company.id, req.params.id, req.body || {});
  if (!ticket) return fail(res, 404, 'Ticket not found for this company');
  ok(res, ticket);
}));

router.delete('/hr/tickets/:id', requireClient, wrap(async (req, res) => {
  const deleted = await store.deleteHrTicket(req.company.id, req.params.id);
  if (!deleted) return fail(res, 404, 'Ticket not found for this company');
  ok(res, { deleted: true });
}));

module.exports = router;
