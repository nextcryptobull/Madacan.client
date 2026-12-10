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

// Database diagnostic endpoint - introspects the ACTUAL schema of your Turso DB.
// Visit /api/db-status to see every table, its columns, and row counts.
app.get('/api/db-status', async (req, res) => {
  const url = process.env.TURSO_DATABASE_URL;
  const token = process.env.TURSO_AUTH_TOKEN;
  const report = {
    envVarsPresent: { TURSO_DATABASE_URL: !!url, TURSO_AUTH_TOKEN: !!token },
    tursoUrl: url ? url.replace(/libsql:\/\/([^.]+).*/, 'libsql://$1.*') : null,
    clientInitialized: false,
    allTables: [],
    tableDetails: {},
    errors: []
  };
  const client = getTursoClient();
  if (tursoInitError) report.errors.push(tursoInitError);
  if (!client) {
    return res.json(report);
  }
  report.clientInitialized = true;
  try {
    // List ALL tables in the database (SQLite/libsql compatible)
    const tablesResult = await client.execute(
      "SELECT name, sql FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'"
    );
    report.allTables = tablesResult.rows.map(r => ({ name: r.name, createSql: r.sql }));

    // For each table, get its columns and row count
    for (const row of tablesResult.rows) {
      const tableName = row.name;
      try {
        const colsResult = await client.execute('PRAGMA table_info("' + tableName + '")');
        const countResult = await client.execute('SELECT COUNT(*) AS n FROM "' + tableName + '"');
        // Also grab a sample row so we can see real values
        let sample = null;
        try {
          const sampleResult = await client.execute('SELECT * FROM "' + tableName + '" LIMIT 1');
          sample = sampleResult.rows[0] || null;
        } catch (e) { /* ignore sample errors */ }
        report.tableDetails[tableName] = {
          columns: colsResult.rows.map(c => ({ name: c.name, type: c.type })),
          rowCount: countResult.rows[0].n,
          sampleRow: sample
        };
      } catch (e) {
        report.tableDetails[tableName] = { error: e.message };
      }
    }
  } catch (e) {
    report.errors.push('Schema introspection failed: ' + e.message);
  }
  res.json(report);
});

// Generic helper: run a query and return rows, or a clear error
async function queryAll(sql, params) {
  const client = getTursoClient();
  if (!client) {
    return { data: [], source: 'memory', warning: tursoInitError };
  }
  try {
    const result = await client.execute({ sql, args: params || [] });
    return { data: result.rows, source: 'turso', warning: null };
  } catch (error) {
    console.error('Query failed:', sql, error.message);
    return { data: [], source: 'memory', warning: error.message };
  }
}

// Employees endpoint - using correct column names from your schema
app.get('/api/employees', async (req, res) => {
  console.log('API /api/employees called');
  const r = await queryAll('SELECT * FROM Employee');
  console.log('Employees query result:', r);
  res.json({ success: true, ...r });
});

// Contracts endpoint - using correct column names
app.get('/api/contracts', async (req, res) => {
  console.log('API /api/contracts called');
  const r = await queryAll('SELECT * FROM JobOffer');
  console.log('Contracts query result:', r);
  res.json({ success: true, ...r });
});

// Purchase Orders endpoint - using correct column names and path
app.get('/api/po', async (req, res) => {
  console.log('API /api/po called');
  const r = await queryAll('SELECT * FROM purchase_orders');
  console.log('PO query result:', r);
  res.json({ success: true, ...r });
});

// Employee details endpoint - using correct column names
app.get('/api/employees/:id/details', async (req, res) => {
  try {
    const employeeId = req.params.id;
    const client = getTursoClient();

    if (client) {
      const employeeResult = await client.execute('SELECT * FROM Employee WHERE id = ?', [employeeId]);
      if (employeeResult.rows.length === 0) {
        return res.status(404).json({ success: false, error: 'Employee not found' });
      }

      // Get contracts
      const contractsResult = await client.execute('SELECT * FROM JobOffer WHERE employeeId = ?', [employeeId]);
      const contracts = [];
      for (const contract of contractsResult.rows) {
        const poResult = await client.execute('SELECT * FROM purchase_orders WHERE contractId = ?', [contract.id]);
        contracts.push({ ...contract, purchase_orders: poResult.rows });
      }

      // Get absence records
      const absenceResult = await client.execute('SELECT * FROM AbsenceRecord WHERE employeeId = ?', [employeeId]);
      const absences = absenceResult.rows;

      // Get performance complaints
      const complaintsResult = await client.execute('SELECT * FROM PerformanceComplaint WHERE employeeId = ?', [employeeId]);
      const complaints = complaintsResult.rows;

      // Calculate leave balance (simplified - you may want to adjust this logic)
      const totalLeaveDays = absences.reduce((sum, a) => sum + (parseInt(a.days || 0) || 0), 0);

      return res.json({
        success: true,
        data: {
          employee: employeeResult.rows[0],
          contracts,
          absences,
          complaints,
          leaveBalance: totalLeaveDays
        },
        source: 'turso'
      });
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

// Error handling middleware
app.use((err, req, res, next) => {
  console.error('Server error:', err);
  res.status(500).json({ error: 'Internal server error', message: err.message });
});

// Catch-all route for non-API requests
app.get('*', (req, res) => {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({ error: 'API endpoint not found' });
  }
  res.status(404).json({ error: 'Page not found' });
});

// Vercel serverless handler wrapper
module.exports = (req, res) => {
  app(req, res);
};
