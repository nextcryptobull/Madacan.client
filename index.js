const express = require('express');
require('dotenv').config();

const app = express();
app.use(express.json());

// In-memory storage for demo purposes
let tickets = [];
let ticketIdCounter = 1;

// Turso Database Client - lazily initialized
let tursoClient = null;
let tursoInitError = null;
let tablesInitialized = false;

function getTursoClient() {
  if (tursoClient) return tursoClient;
  const url = process.env.TURSO_DATABASE_URL;
  const authToken = process.env.TURSO_AUTH_TOKEN;
  if (!url || !authToken) {
    tursoInitError = 'Missing TURSO_DATABASE_URL or TURSO_AUTH_TOKEN env var';
    return null;
  }
  try {
    const { createClient } = require('@libsql/client');
    tursoClient = createClient({ url, authToken });
    return tursoClient;
  } catch (err) {
    tursoInitError = 'Turso client init failed: ' + err.message;
    console.error(tursoInitError);
    return null;
  }
}

// Auto-create the tables the app expects, if they don't exist yet.
// This makes the app work out-of-the-box once Turso credentials are set.
async function initDatabase() {
  if (tablesInitialized) return true;
  const client = getTursoClient();
  if (!client) return false;
  try {
    await client.execute(`
      CREATE TABLE IF NOT EXISTS employees (
        id TEXT PRIMARY KEY,
        name TEXT,
        email TEXT,
        department TEXT,
        position TEXT,
        status TEXT,
        complaints INTEGER DEFAULT 0,
        leave_balance INTEGER DEFAULT 0,
        resolution_history TEXT
      )
    `);
    await client.execute(`
      CREATE TABLE IF NOT EXISTS contracts (
        id TEXT PRIMARY KEY,
        employee_id TEXT,
        contract_number TEXT,
        start_date TEXT,
        end_date TEXT,
        status TEXT
      )
    `);
    await client.execute(`
      CREATE TABLE IF NOT EXISTS purchase_orders (
        id TEXT PRIMARY KEY,
        contract_id TEXT,
        po_number TEXT,
        amount REAL,
        status TEXT
      )
    `);
    tablesInitialized = true;
    return true;
  } catch (err) {
    tursoInitError = 'Table init failed: ' + err.message;
    console.error(tursoInitError);
    return false;
  }
}

// Sample data used when Turso is not configured
const SAMPLE_EMPLOYEES = [
  { id: 'EMP001', name: 'John Doe', email: 'john.doe@company.com', department: 'Engineering', position: 'Developer', status: 'active', complaints: 2, leave_balance: 15, resolution_history: [{ date: '2024-01-15', action: 'Resolved complaint', status: 'closed' }, { date: '2024-03-20', action: 'Leave approved', status: 'closed' }] },
  { id: 'EMP002', name: 'Jane Smith', email: 'jane.smith@company.com', department: 'HR', position: 'HR Manager', status: 'active', complaints: 0, leave_balance: 20, resolution_history: [{ date: '2024-02-10', action: 'Performance review completed', status: 'closed' }] },
  { id: 'EMP003', name: 'Bob Johnson', email: 'bob.johnson@company.com', department: 'Finance', position: 'Accountant', status: 'active', complaints: 1, leave_balance: 18, resolution_history: [{ date: '2024-04-05', action: 'Warning issued', status: 'closed' }] },
  { id: 'EMP004', name: 'Alice Brown', email: 'alice.brown@company.com', department: 'Engineering', position: 'QA Engineer', status: 'active', complaints: 0, leave_balance: 22, resolution_history: [] },
  { id: 'EMP005', name: 'Charlie Wilson', email: 'charlie.wilson@company.com', department: 'Operations', position: 'Operations Lead', status: 'active', complaints: 3, leave_balance: 10, resolution_history: [{ date: '2024-05-01', action: 'Complaint under review', status: 'open' }] }
];

const SAMPLE_CONTRACTS = [
  { id: 'C001', employee_id: 'EMP001', contract_number: 'CNT-2024-001', start_date: '2024-01-01', end_date: '2024-12-31', status: 'active' },
  { id: 'C002', employee_id: 'EMP002', contract_number: 'CNT-2024-002', start_date: '2024-02-01', end_date: '2024-11-30', status: 'active' },
  { id: 'C003', employee_id: 'EMP003', contract_number: 'CNT-2024-003', start_date: '2024-03-01', end_date: '2024-10-31', status: 'active' },
  { id: 'C004', employee_id: 'EMP004', contract_number: 'CNT-2024-004', start_date: '2024-01-15', end_date: '2025-01-14', status: 'active' },
  { id: 'C005', employee_id: 'EMP005', contract_number: 'CNT-2024-005', start_date: '2024-04-01', end_date: '2024-09-30', status: 'active' }
];

const SAMPLE_POS = [
  { id: 'PO001', contract_id: 'C001', po_number: 'PO-2024-001', amount: 50000, status: 'approved' },
  { id: 'PO002', contract_id: 'C001', po_number: 'PO-2024-002', amount: 35000, status: 'pending' },
  { id: 'PO003', contract_id: 'C002', po_number: 'PO-2024-003', amount: 45000, status: 'approved' },
  { id: 'PO004', contract_id: 'C003', po_number: 'PO-2024-004', amount: 38000, status: 'approved' },
  { id: 'PO005', contract_id: 'C004', po_number: 'PO-2024-005', amount: 42000, status: 'pending' },
  { id: 'PO006', contract_id: 'C005', po_number: 'PO-2024-006', amount: 55000, status: 'approved' }
];

// Health check
app.get('/health', (req, res) => {
  res.json({ status: 'OK', message: 'Madacan client is running', tursoConnected: !!getTursoClient() });
});

// Status endpoint
app.get('/api/status', (req, res) => {
  res.json({
    status: 'connected',
    timestamp: new Date().toISOString(),
    service: 'madacan-client',
    tursoConnected: !!getTursoClient()
  });
});

// Database diagnostic endpoint - tells you EXACTLY why Turso is/isn't working.
app.get('/api/db-status', async (req, res) => {
  const url = process.env.TURSO_DATABASE_URL;
  const token = process.env.TURSO_AUTH_TOKEN;
  const report = {
    envVarsPresent: { TURSO_DATABASE_URL: !!url, TURSO_AUTH_TOKEN: !!token },
    tursoUrl: url ? url.replace(/libsql:\/\/([^.]+).*/, 'libsql://$1.*') : null,
    clientInitialized: false,
    tablesInitialized: false,
    tables: {},
    errors: []
  };
  const client = getTursoClient();
  if (tursoInitError) report.errors.push(tursoInitError);
  if (!client) {
    return res.json(report);
  }
  report.clientInitialized = true;
  try {
    await initDatabase();
    report.tablesInitialized = tablesInitialized;
    for (const t of ['employees', 'contracts', 'purchase_orders']) {
      try {
        const r = await client.execute('SELECT COUNT(*) AS n FROM ' + t);
        report.tables[t] = { exists: true, count: r.rows[0].n };
      } catch (e) {
        report.tables[t] = { exists: false, error: e.message };
        report.errors.push(t + ': ' + e.message);
      }
    }
  } catch (e) {
    report.errors.push(e.message);
  }
  res.json(report);
});

// Employees endpoint
app.get('/api/employees', async (req, res) => {
  try {
    const client = getTursoClient();
    if (client) {
      await initDatabase();
      const result = await client.execute('SELECT * FROM employees');
      return res.json({ success: true, data: result.rows, source: 'turso' });
    }
    return res.json({ success: true, data: SAMPLE_EMPLOYEES, source: 'memory', warning: tursoInitError });
  } catch (error) {
    console.error('Error fetching employees:', error);
    return res.json({ success: true, data: SAMPLE_EMPLOYEES, source: 'memory', warning: error.message });
  }
});

// Contracts endpoint
app.get('/api/contracts', async (req, res) => {
  try {
    const client = getTursoClient();
    if (client) {
      await initDatabase();
      const result = await client.execute('SELECT * FROM contracts');
      return res.json({ success: true, data: result.rows, source: 'turso' });
    }
    return res.json({ success: true, data: SAMPLE_CONTRACTS, source: 'memory', warning: tursoInitError });
  } catch (error) {
    console.error('Error fetching contracts:', error);
    return res.json({ success: true, data: SAMPLE_CONTRACTS, source: 'memory', warning: error.message });
  }
});

// Purchase Orders endpoint
app.get('/api/po', async (req, res) => {
  try {
    const client = getTursoClient();
    if (client) {
      await initDatabase();
      const result = await client.execute('SELECT * FROM purchase_orders');
      return res.json({ success: true, data: result.rows, source: 'turso' });
    }
    return res.json({ success: true, data: SAMPLE_POS, source: 'memory', warning: tursoInitError });
  } catch (error) {
    console.error('Error fetching POs:', error);
    return res.json({ success: true, data: SAMPLE_POS, source: 'memory', warning: error.message });
  }
});

// Employee details endpoint
app.get('/api/employees/:id/details', async (req, res) => {
  try {
    const employeeId = req.params.id;
    const client = getTursoClient();

    if (client) {
      await initDatabase();
      const employeeResult = await client.execute('SELECT * FROM employees WHERE id = ?', [employeeId]);
      if (employeeResult.rows.length === 0) {
        return res.status(404).json({ success: false, error: 'Employee not found' });
      }
      const contractsResult = await client.execute('SELECT * FROM contracts WHERE employee_id = ?', [employeeId]);
      const contracts = [];
      for (const contract of contractsResult.rows) {
        const poResult = await client.execute('SELECT * FROM purchase_orders WHERE contract_id = ?', [contract.id]);
        contracts.push({ ...contract, purchase_orders: poResult.rows });
      }
      return res.json({ success: true, data: { employee: employeeResult.rows[0], contracts }, source: 'turso' });
    }

    // Sample data fallback
    const employee = SAMPLE_EMPLOYEES.find(e => e.id === employeeId);
    if (!employee) {
      return res.status(404).json({ success: false, error: 'Employee not found' });
    }
    const contracts = SAMPLE_CONTRACTS
      .filter(c => c.employee_id === employeeId)
      .map(contract => ({
        ...contract,
        purchase_orders: SAMPLE_POS.filter(po => po.contract_id === contract.id)
      }));
    return res.json({ success: true, data: { employee, contracts }, source: 'memory' });
  } catch (error) {
    console.error('Error fetching employee details:', error);
    return res.status(500).json({ success: false, error: 'Failed to fetch employee details', message: error.message });
  }
});

// Submit leave/permission request
app.post('/api/leave-request', (req, res) => {
  const { employeeName, employeeId, leaveType, startDate, endDate, reason } = req.body;
  if (!employeeName || !employeeId || !leaveType || !startDate || !endDate) {
    return res.status(400).json({ error: 'Missing required fields' });
  }
  const ticket = {
    id: ticketIdCounter++, type: 'leave_permission', employeeName, employeeId,
    leaveType, startDate, endDate, reason, status: 'open',
    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
  };
  tickets.push(ticket);
  res.status(201).json(ticket);
});

// Submit contract end notification
app.post('/api/contract-end', (req, res) => {
  const { employeeName, employeeId, contractEndDate, reason, notes } = req.body;
  if (!employeeName || !employeeId || !contractEndDate) {
    return res.status(400).json({ error: 'Missing required fields' });
  }
  const ticket = {
    id: ticketIdCounter++, type: 'contract_end', employeeName, employeeId,
    contractEndDate, reason, notes, status: 'open',
    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
  };
  tickets.push(ticket);
  res.status(201).json(ticket);
});

// Submit demerit points report
app.post('/api/demerit-points', (req, res) => {
  const { employeeName, employeeId, points, violationType, description, reportedBy } = req.body;
  if (!employeeName || !employeeId || !points || !violationType) {
    return res.status(400).json({ error: 'Missing required fields' });
  }
  const ticket = {
    id: ticketIdCounter++, type: 'demerit_points', employeeName, employeeId,
    points, violationType, description, reportedBy, status: 'open',
    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
  };
  tickets.push(ticket);
  res.status(201).json(ticket);
});

// Submit absence report
app.post('/api/absence', (req, res) => {
  const { employeeName, employeeId, absenceType, startDate, endDate, reason, isExcused } = req.body;
  if (!employeeName || !employeeId || !absenceType || !startDate) {
    return res.status(400).json({ error: 'Missing required fields' });
  }
  const ticket = {
    id: ticketIdCounter++, type: 'absence', employeeName, employeeId,
    absenceType, startDate, endDate, reason, isExcused, status: 'open',
    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
  };
  tickets.push(ticket);
  res.status(201).json(ticket);
});

// Submit behavior report
app.post('/api/behavior-report', (req, res) => {
  const { employeeName, employeeId, behaviorType, description, severity, reportedBy } = req.body;
  if (!employeeName || !employeeId || !behaviorType || !description) {
    return res.status(400).json({ error: 'Missing required fields' });
  }
  const ticket = {
    id: ticketIdCounter++, type: 'behavior_report', employeeName, employeeId,
    behaviorType, description, severity, reportedBy, status: 'open',
    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
  };
  tickets.push(ticket);
  res.status(201).json(ticket);
});

// HR endpoints
app.get('/api/hr/tickets', (req, res) => {
  res.json(tickets.filter(t => t.status === 'open'));
});

app.get('/api/hr/tickets/all', (req, res) => {
  res.json(tickets);
});

app.get('/api/hr/tickets/:id', (req, res) => {
  const ticket = tickets.find(t => t.id === parseInt(req.params.id));
  if (!ticket) return res.status(404).json({ error: 'Ticket not found' });
  res.json(ticket);
});

app.put('/api/hr/tickets/:id', (req, res) => {
  const { status, actionTaken, notes } = req.body;
  const ticket = tickets.find(t => t.id === parseInt(req.params.id));
  if (!ticket) return res.status(404).json({ error: 'Ticket not found' });
  ticket.status = status || ticket.status;
  ticket.actionTaken = actionTaken || ticket.actionTaken;
  ticket.notes = notes || ticket.notes;
  ticket.updatedAt = new Date().toISOString();
  res.json(ticket);
});

app.patch('/api/hr/tickets/:id/close', (req, res) => {
  const ticket = tickets.find(t => t.id === parseInt(req.params.id));
  if (!ticket) return res.status(404).json({ error: 'Ticket not found' });
  ticket.status = 'closed';
  ticket.updatedAt = new Date().toISOString();
  res.json(ticket);
});

app.delete('/api/hr/tickets/:id', (req, res) => {
  const idx = tickets.findIndex(t => t.id === parseInt(req.params.id));
  if (idx === -1) return res.status(404).json({ error: 'Ticket not found' });
  tickets.splice(idx, 1);
  res.json({ message: 'Ticket deleted successfully' });
});

app.get('/api/hr/tickets/stats', (req, res) => {
  const stats = {
    total: tickets.length,
    open: tickets.filter(t => t.status === 'open').length,
    closed: tickets.filter(t => t.status === 'closed').length,
    byType: {}
  };
  tickets.forEach(ticket => {
    stats.byType[ticket.type] = (stats.byType[ticket.type] || 0) + 1;
  });
  res.json(stats);
});

// Catch-all route for non-API requests - this should not be needed as Vercel serves public/index.html
// But adding it as a fallback in case there are routing issues
app.get('*', (req, res) => {
  // For Vercel, this should never be called for static files since they're served by the CDN
  // Only for API routes that don't match above
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({ error: 'API endpoint not found' });
  }
  // For non-API routes, let Vercel handle static file serving
  res.status(404).json({ error: 'Page not found' });
});

// Export the app for Vercel serverless functions
module.exports = app;