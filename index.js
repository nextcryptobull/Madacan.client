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
    // Check if tables exist by trying to query them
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
      const result = await client.execute('SELECT * FROM employees');
      return res.json({ success: true, data: result.rows, source: 'turso' });
    }
    return res.json({ success: true, data: [], source: 'memory', warning: tursoInitError });
  } catch (error) {
    console.error('Error fetching employees:', error);
    return res.json({ success: true, data: [], source: 'memory', warning: error.message });
  }
});

// Contracts endpoint
app.get('/api/contracts', async (req, res) => {
  try {
    const client = getTursoClient();
    if (client) {
      const result = await client.execute('SELECT * FROM contracts');
      return res.json({ success: true, data: result.rows, source: 'turso' });
    }
    return res.json({ success: true, data: [], source: 'memory', warning: tursoInitError });
  } catch (error) {
    console.error('Error fetching contracts:', error);
    return res.json({ success: true, data: [], source: 'memory', warning: error.message });
  }
});

// Purchase Orders endpoint
app.get('/api/po', async (req, res) => {
  try {
    const client = getTursoClient();
    if (client) {
      const result = await client.execute('SELECT * FROM purchase_orders');
      return res.json({ success: true, data: result.rows, source: 'turso' });
    }
    return res.json({ success: true, data: [], source: 'memory', warning: tursoInitError });
  } catch (error) {
    console.error('Error fetching POs:', error);
    return res.json({ success: true, data: [], source: 'memory', warning: error.message });
  }
});

// Employee details endpoint
app.get('/api/employees/:id/details', async (req, res) => {
  try {
    const employeeId = req.params.id;
    const client = getTursoClient();

    if (client) {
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

    return res.status(404).json({ success: false, error: 'Database not connected' });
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