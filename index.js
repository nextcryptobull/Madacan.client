const express = require('express');
const axios = require('axios');
require('dotenv').config();
const { createClient } = require('@libsql/client');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());

// In-memory storage for demo purposes
let tickets = [];
let ticketIdCounter = 1;

// Turso Database Client
let tursoClient = null;
let tursoConnected = false;

try {
  tursoClient = createClient({
    url: process.env.TURSO_DATABASE_URL,
    authToken: process.env.TURSO_AUTH_TOKEN
  });
  tursoConnected = true;
  console.log('Turso database connected successfully');
} catch (error) {
  console.error('Failed to connect to Turso:', error.message);
  console.log('Using in-memory storage instead');
}

// Initialize Turso tables
async function initTursoTables() {
  if (!tursoConnected || !tursoClient) {
    console.log('Skipping Turso table initialization (not connected)');
    return;
  }

  try {
    await tursoClient.execute(`
      CREATE TABLE IF NOT EXISTS employees (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        email TEXT,
        department TEXT,
        position TEXT,
        status TEXT DEFAULT 'active',
        complaints INTEGER DEFAULT 0,
        leave_balance INTEGER DEFAULT 20,
        resolution_history TEXT DEFAULT '[]'
      )
    `);
    
    await tursoClient.execute(`
      CREATE TABLE IF NOT EXISTS contracts (
        id TEXT PRIMARY KEY,
        employee_id TEXT NOT NULL,
        contract_number TEXT NOT NULL,
        start_date TEXT,
        end_date TEXT,
        status TEXT,
        FOREIGN KEY (employee_id) REFERENCES employees(id)
      )
    `);
    
    await tursoClient.execute(`
      CREATE TABLE IF NOT EXISTS purchase_orders (
        id TEXT PRIMARY KEY,
        contract_id TEXT NOT NULL,
        po_number TEXT NOT NULL,
        amount REAL,
        status TEXT,
        FOREIGN KEY (contract_id) REFERENCES contracts(id)
      )
    `);
    
    console.log('Turso tables initialized successfully');
  } catch (error) {
    console.error('Error initializing Turso tables:', error);
  }
}

// Initialize tables on startup
initTursoTables();

// Basic health check endpoint
app.get('/health', (req, res) => {
  res.json({ 
    status: 'OK', 
    message: 'Madacan client is running',
    tursoConnected: tursoConnected
  });
});

// Example API endpoint
app.get('/api/status', async (req, res) => {
  try {
    // This would typically call the Madacan API
    res.json({ 
      status: 'connected',
      timestamp: new Date().toISOString(),
      service: 'madacan-client',
      tursoConnected: tursoConnected
    });
  } catch (error) {
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Employee endpoints - Fetch from Turso or in-memory
app.get('/api/employees', async (req, res) => {
  try {
    if (tursoConnected && tursoClient) {
      const result = await tursoClient.execute('SELECT * FROM employees');
      return res.json({
        success: true,
        data: result.rows,
        source: 'turso'
      });
    } else {
      // Return sample data if Turso not connected
      return res.json({
        success: true,
        data: [
          { id: 'EMP001', name: 'John Doe', email: 'john.doe@company.com', department: 'Engineering', position: 'Developer', status: 'active', complaints: 2, leave_balance: 15, resolution_history: '[{"date":"2024-01-15","action":"Resolved complaint","status":"closed"}]' },
          { id: 'EMP002', name: 'Jane Smith', email: 'jane.smith@company.com', department: 'HR', position: 'HR Manager', status: 'active', complaints: 0, leave_balance: 20, resolution_history: '[]' },
          { id: 'EMP003', name: 'Bob Johnson', email: 'bob.johnson@company.com', department: 'Finance', position: 'Accountant', status: 'active', complaints: 1, leave_balance: 18, resolution_history: '[]' }
        ],
        source: 'memory'
      });
    }
  } catch (error) {
    console.error('Error fetching employees:', error);
    res.status(500).json({ 
      success: false,
      error: 'Failed to fetch employees',
      message: error.message
    });
  }
});

// Contract endpoints - Fetch from Turso or in-memory
app.get('/api/contracts', async (req, res) => {
  try {
    if (tursoConnected && tursoClient) {
      const result = await tursoClient.execute('SELECT * FROM contracts');
      return res.json({
        success: true,
        data: result.rows,
        source: 'turso'
      });
    } else {
      // Return sample data if Turso not connected
      return res.json({
        success: true,
        data: [
          { id: 'C001', employee_id: 'EMP001', contract_number: 'CNT-2024-001', start_date: '2024-01-01', end_date: '2024-12-31', status: 'active' },
          { id: 'C002', employee_id: 'EMP002', contract_number: 'CNT-2024-002', start_date: '2024-02-01', end_date: '2024-11-30', status: 'active' },
          { id: 'C003', employee_id: 'EMP003', contract_number: 'CNT-2024-003', start_date: '2024-03-01', end_date: '2024-10-31', status: 'active' }
        ],
        source: 'memory'
      });
    }
  } catch (error) {
    console.error('Error fetching contracts:', error);
    res.status(500).json({ 
      success: false,
      error: 'Failed to fetch contracts',
      message: error.message
    });
  }
});

// Purchase Order endpoints - Fetch from Turso or in-memory
app.get('/api/po', async (req, res) => {
  try {
    if (tursoConnected && tursoClient) {
      const result = await tursoClient.execute('SELECT * FROM purchase_orders');
      return res.json({
        success: true,
        data: result.rows,
        source: 'turso'
      });
    } else {
      // Return sample data if Turso not connected
      return res.json({
        success: true,
        data: [
          { id: 'PO001', contract_id: 'C001', po_number: 'PO-2024-001', amount: 50000, status: 'approved' },
          { id: 'PO002', contract_id: 'C001', po_number: 'PO-2024-002', amount: 35000, status: 'pending' },
          { id: 'PO003', contract_id: 'C002', po_number: 'PO-2024-003', amount: 45000, status: 'approved' }
        ],
        source: 'memory'
      });
    }
  } catch (error) {
    console.error('Error fetching purchase orders:', error);
    res.status(500).json({ 
      success: false,
      error: 'Failed to fetch purchase orders',
      message: error.message
    });
  }
});

// Get employee with contracts and POs
app.get('/api/employees/:id/details', async (req, res) => {
  try {
    const employeeId = req.params.id;
    
    if (tursoConnected && tursoClient) {
      // Get employee
      const employeeResult = await tursoClient.execute(
        'SELECT * FROM employees WHERE id = ?',
        [employeeId]
      );
      
      if (employeeResult.rows.length === 0) {
        return res.status(404).json({ 
          success: false,
          error: 'Employee not found'
        });
      }
      
      // Get contracts for this employee
      const contractsResult = await tursoClient.execute(
        'SELECT * FROM contracts WHERE employee_id = ?',
        [employeeId]
      );
      
      // Get POs for each contract
      const contracts = contractsResult.rows.map(contract => {
        const poResult = tursoClient.execute(
          'SELECT * FROM purchase_orders WHERE contract_id = ?',
          [contract.id]
        );
        return {
          ...contract,
          purchase_orders: poResult.rows
        };
      });
      
      return res.json({
        success: true,
        data: {
          employee: employeeResult.rows[0],
          contracts: contracts
        },
        source: 'turso'
      });
    } else {
      // Return sample data if Turso not connected
      return res.json({
        success: true,
        data: {
          employee: { id: employeeId, name: 'Sample Employee', email: 'sample@company.com', department: 'Engineering', position: 'Developer', status: 'active', complaints: 2, leave_balance: 15, resolution_history: '[{"date":"2024-01-15","action":"Resolved complaint","status":"closed"}]' },
          contracts: [
            { id: 'C001', employee_id: employeeId, contract_number: 'CNT-2024-001', start_date: '2024-01-01', end_date: '2024-12-31', status: 'active', purchase_orders: [
              { id: 'PO001', contract_id: 'C001', po_number: 'PO-2024-001', amount: 50000, status: 'approved' },
              { id: 'PO002', contract_id: 'C001', po_number: 'PO-2024-002', amount: 35000, status: 'pending' }
            ]}
          ]
        },
        source: 'memory'
      });
    }
  } catch (error) {
    console.error('Error fetching employee details:', error);
    res.status(500).json({ 
      success: false,
      error: 'Failed to fetch employee details',
      message: error.message
    });
  }
});

// Client endpoints for reporting issues

// Submit leave/permission request
app.post('/api/leave-request', (req, res) => {
  const { employeeName, employeeId, leaveType, startDate, endDate, reason } = req.body;
  
  if (!employeeName || !employeeId || !leaveType || !startDate || !endDate) {
    return res.status(400).json({ error: 'Missing required fields' });
  }

  const ticket = {
    id: ticketIdCounter++,
    type: 'leave_permission',
    employeeName,
    employeeId,
    leaveType,
    startDate,
    endDate,
    reason,
    status: 'open',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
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
    id: ticketIdCounter++,
    type: 'contract_end',
    employeeName,
    employeeId,
    contractEndDate,
    reason,
    notes,
    status: 'open',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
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
    id: ticketIdCounter++,
    type: 'demerit_points',
    employeeName,
    employeeId,
    points,
    violationType,
    description,
    reportedBy,
    status: 'open',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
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
    id: ticketIdCounter++,
    type: 'absence',
    employeeName,
    employeeId,
    absenceType,
    startDate,
    endDate,
    reason,
    isExcused,
    status: 'open',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };

  tickets.push(ticket);
  res.status(201).json(ticket);
});

// Submit behavior report (late/wrong behavior)
app.post('/api/behavior-report', (req, res) => {
  const { employeeName, employeeId, behaviorType, description, severity, reportedBy } = req.body;
  
  if (!employeeName || !employeeId || !behaviorType || !description) {
    return res.status(400).json({ error: 'Missing required fields' });
  }

  const ticket = {
    id: ticketIdCounter++,
    type: 'behavior_report',
    employeeName,
    employeeId,
    behaviorType,
    description,
    severity,
    reportedBy,
    status: 'open',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };

  tickets.push(ticket);
  res.status(201).json(ticket);
});

// HR endpoints for managing tickets

// Get all open tickets
app.get('/api/hr/tickets', (req, res) => {
  const openTickets = tickets.filter(ticket => ticket.status === 'open');
  res.json(openTickets);
});

// Get all tickets (including closed)
app.get('/api/hr/tickets/all', (req, res) => {
  res.json(tickets);
});

// Get specific ticket by ID
app.get('/api/hr/tickets/:id', (req, res) => {
  const ticket = tickets.find(t => t.id === parseInt(req.params.id));
  if (!ticket) {
    return res.status(404).json({ error: 'Ticket not found' });
  }
  res.json(ticket);
});

// Update ticket status and add HR action
app.put('/api/hr/tickets/:id', (req, res) => {
  const { status, actionTaken, notes } = req.body;
  const ticket = tickets.find(t => t.id === parseInt(req.params.id));
  
  if (!ticket) {
    return res.status(404).json({ error: 'Ticket not found' });
  }

  ticket.status = status || ticket.status;
  ticket.actionTaken = actionTaken || ticket.actionTaken;
  ticket.notes = notes || ticket.notes;
  ticket.updatedAt = new Date().toISOString();

  res.json(ticket);
});

// Close a ticket
app.patch('/api/hr/tickets/:id/close', (req, res) => {
  const ticket = tickets.find(t => t.id === parseInt(req.params.id));
  
  if (!ticket) {
    return res.status(404).json({ error: 'Ticket not found' });
  }

  ticket.status = 'closed';
  ticket.updatedAt = new Date().toISOString();

  res.json(ticket);
});

// Delete a ticket
app.delete('/api/hr/tickets/:id', (req, res) => {
  const ticketIndex = tickets.findIndex(t => t.id === parseInt(req.params.id));
  
  if (ticketIndex === -1) {
    return res.status(404).json({ error: 'Ticket not found' });
  }

  tickets.splice(ticketIndex, 1);
  res.json({ message: 'Ticket deleted successfully' });
});

// Get ticket statistics
app.get('/api/hr/tickets/stats', (req, res) => {
  const stats = {
    total: tickets.length,
    open: tickets.filter(t => t.status === 'open').length,
    closed: tickets.filter(t => t.status === 'closed').length,
    byType: {}
  };

  // Count by ticket type
  tickets.forEach(ticket => {
    if (!stats.byType[ticket.type]) {
      stats.byType[ticket.type] = 0;
    }
    stats.byType[ticket.type]++;
  });

  res.json(stats);
});

// Serve the frontend for the root path
app.get('/', (req, res) => {
  res.send(`<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Madacan Client</title>
    <style>
        * {
            margin: 0;
            padding: 0;
            box-sizing: border-box;
        }
        body {
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Oxygen, Ubuntu, sans-serif;
            background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
            min-height: 100vh;
            padding: 20px;
        }
        .container {
            max-width: 1200px;
            margin: 0 auto;
        }
        .header {
            background: white;
            padding: 20px 30px;
            border-radius: 12px;
            margin-bottom: 20px;
            box-shadow: 0 4px 6px rgba(0,0,0,0.1);
        }
        .header h1 {
            color: #333;
            font-size: 28px;
        }
        .stats-grid {
            display: grid;
            grid-template-columns: repeat(auto-fit, minmax(250px, 1fr));
            gap: 20px;
            margin-bottom: 20px;
        }
        .stat-card {
            background: white;
            padding: 20px;
            border-radius: 12px;
            box-shadow: 0 4px 6px rgba(0,0,0,0.1);
        }
        .stat-card h3 {
            color: #666;
            font-size: 14px;
            margin-bottom: 10px;
        }
        .stat-card .value {
            font-size: 32px;
            font-weight: bold;
            color: #333;
        }
        .stat-card .trend {
            font-size: 14px;
            margin-top: 5px;
        }
        .tab-container {
            background: white;
            border-radius: 12px;
            box-shadow: 0 4px 6px rgba(0,0,0,0.1);
            overflow: hidden;
        }
        .tabs {
            display: flex;
            background: #f5f5f5;
            border-bottom: 1px solid #ddd;
        }
        .tab {
            padding: 15px 25px;
            cursor: pointer;
            font-weight: 500;
            color: #666;
            border-bottom: 3px solid transparent;
            transition: all 0.3s;
        }
        .tab:hover {
            background: #e8e8e8;
        }
        .tab.active {
            color: #667eea;
            border-bottom-color: #667eea;
            background: white;
        }
        .tab-content {
            padding: 20px;
        }
        .tab-pane {
            display: none;
        }
        .tab-pane.active {
            display: block;
        }
        .form-group {
            margin-bottom: 15px;
        }
        .form-group label {
            display: block;
            margin-bottom: 5px;
            font-weight: 500;
            color: #333;
        }
        .form-group input, .form-group select, .form-group textarea {
            width: 100%;
            padding: 12px;
            border: 1px solid #ddd;
            border-radius: 8px;
            font-size: 14px;
            transition: border-color 0.3s;
        }
        .form-group input:focus, .form-group select:focus, .form-group textarea:focus {
            outline: none;
            border-color: #667eea;
        }
        .btn {
            background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
            color: white;
            padding: 12px 24px;
            border: none;
            border-radius: 8px;
            cursor: pointer;
            font-size: 14px;
            font-weight: 500;
            transition: transform 0.2s, box-shadow 0.2s;
        }
        .btn:hover {
            transform: translateY(-2px);
            box-shadow: 0 4px 8px rgba(0,0,0,0.2);
        }
        .btn-secondary {
            background: #f5f5f5;
            color: #333;
        }
        .btn-secondary:hover {
            background: #e8e8e8;
        }
        .employee-list {
            display: grid;
            grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
            gap: 15px;
        }
        .employee-card {
            background: white;
            padding: 20px;
            border-radius: 12px;
            box-shadow: 0 2px 4px rgba(0,0,0,0.1);
            cursor: pointer;
            transition: all 0.3s;
            border: 2px solid transparent;
        }
        .employee-card:hover {
            transform: translateY(-4px);
            box-shadow: 0 8px 16px rgba(0,0,0,0.15);
            border-color: #667eea;
        }
        .employee-card h3 {
            color: #333;
            font-size: 18px;
            margin-bottom: 10px;
        }
        .employee-card .info {
            color: #666;
            font-size: 14px;
            margin-bottom: 5px;
        }
        .employee-card .status {
            display: inline-block;
            padding: 4px 12px;
            border-radius: 20px;
            font-size: 12px;
            font-weight: 500;
        }
        .status-active {
            background: #e8f5e9;
            color: #2e7d32;
        }
        .status-inactive {
            background: #ffebee;
            color: #c62828;
        }
        .modal {
            display: none;
            position: fixed;
            top: 0;
            left: 0;
            width: 100%;
            height: 100%;
            background: rgba(0,0,0,0.5);
            z-index: 1000;
            justify-content: center;
            align-items: center;
        }
        .modal.active {
            display: flex;
        }
        .modal-content {
            background: white;
            border-radius: 12px;
            max-width: 800px;
            width: 90%;
            max-height: 90vh;
            overflow-y: auto;
            box-shadow: 0 8px 16px rgba(0,0,0,0.2);
        }
        .modal-header {
            padding: 20px;
            border-bottom: 1px solid #ddd;
            display: flex;
            justify-content: space-between;
            align-items: center;
        }
        .modal-header h2 {
            color: #333;
            font-size: 24px;
        }
        .close-btn {
            background: none;
            border: none;
            font-size: 28px;
            cursor: pointer;
            color: #666;
        }
        .modal-body {
            padding: 20px;
        }
        .employee-info {
            background: #f5f5f5;
            padding: 20px;
            border-radius: 8px;
            margin-bottom: 20px;
        }
        .employee-info h3 {
            color: #333;
            margin-bottom: 15px;
        }
        .info-row {
            display: flex;
            justify-content: space-between;
            margin-bottom: 10px;
            padding-bottom: 10px;
            border-bottom: 1px solid #ddd;
        }
        .info-row:last-child {
            border-bottom: none;
        }
        .info-label {
            color: #666;
            font-weight: 500;
        }
        .info-value {
            color: #333;
            font-weight: 600;
        }
        .complaints-section {
            background: #ffebee;
            padding: 20px;
            border-radius: 8px;
            margin-bottom: 20px;
        }
        .complaints-section h3 {
            color: #c62828;
            margin-bottom: 15px;
        }
        .complaint-item {
            background: white;
            padding: 15px;
            border-radius: 8px;
            margin-bottom: 10px;
        }
        .complaint-item h4 {
            color: #333;
            font-size: 16px;
            margin-bottom: 5px;
        }
        .complaint-item p {
            color: #666;
            font-size: 14px;
        }
        .leave-balance {
            background: #e8f5e9;
            padding: 20px;
            border-radius: 8px;
            margin-bottom: 20px;
        }
        .leave-balance h3 {
            color: #2e7d32;
            margin-bottom: 15px;
        }
        .balance-display {
            display: flex;
            justify-content: space-between;
            align-items: center;
            background: white;
            padding: 20px;
            border-radius: 8px;
        }
        .balance-number {
            font-size: 48px;
            font-weight: bold;
            color: #2e7d32;
        }
        .contracts-section {
            margin-bottom: 20px;
        }
        .contracts-section h3 {
            color: #333;
            margin-bottom: 15px;
        }
        .contract-card {
            background: #f5f5f5;
            padding: 15px;
            border-radius: 8px;
            margin-bottom: 10px;
        }
        .contract-card h4 {
            color: #333;
            font-size: 16px;
            margin-bottom: 5px;
        }
        .contract-card p {
            color: #666;
            font-size: 14px;
        }
        .po-list {
            margin-top: 10px;
        }
        .po-item {
            background: white;
            padding: 10px;
            border-radius: 6px;
            margin-bottom: 5px;
            display: flex;
            justify-content: space-between;
            align-items: center;
        }
        .po-item span {
            font-size: 14px;
        }
        .po-status {
            padding: 4px 12px;
            border-radius: 20px;
            font-size: 12px;
            font-weight: 500;
        }
        .po-status-approved {
            background: #e8f5e9;
            color: #2e7d32;
        }
        .po-status-pending {
            background: #fff3e0;
            color: #f57c00;
        }
        .toast {
            position: fixed;
            bottom: 20px;
            right: 20px;
            background: #333;
            color: white;
            padding: 15px 25px;
            border-radius: 8px;
            box-shadow: 0 4px 8px rgba(0,0,0,0.2);
            transform: translateY(100px);
            opacity: 0;
            transition: all 0.3s;
        }
        .toast.show {
            transform: translateY(0);
            opacity: 1;
        }
        .toast.success {
            background: #4caf50;
        }
        .toast.error {
            background: #f44336;
        }
        .loading {
            text-align: center;
            padding: 40px;
            color: #666;
        }
        .loading-spinner {
            border: 4px solid #f3f3f3;
            border-top: 4px solid #667eea;
            border-radius: 50%;
            width: 40px;
            height: 40px;
            animation: spin 1s linear infinite;
            margin: 0 auto 20px;
        }
        @keyframes spin {
            0% { transform: rotate(0deg); }
            100% { transform: rotate(360deg); }
        }
    </style>
</head>
<body>
    <div class="container">
        <div class="header">
            <h1>Madacan Client Dashboard</h1>
        </div>

        <div class="stats-grid">
            <div class="stat-card">
                <h3>Total Employees</h3>
                <div class="value" id="totalEmployees">-</div>
                <div class="trend">Active workforce</div>
            </div>
            <div class="stat-card">
                <h3>Open Tickets</h3>
                <div class="value" id="openTickets">-</div>
                <div class="trend">Pending actions</div>
            </div>
            <div class="stat-card">
                <h3>Contracts</h3>
                <div class="value" id="totalContracts">-</div>
                <div class="trend">Active agreements</div>
            </div>
            <div class="stat-card">
                <h3>Purchase Orders</h3>
                <div class="value" id="totalPOs">-</div>
                <div class="trend">Approved & pending</div>
            </div>
        </div>

        <div class="tab-container">
            <div class="tabs">
                <div class="tab active" data-tab="employees">Employees</div>
                <div class="tab" data-tab="contracts">Contracts</div>
                <div class="tab" data-tab="po">Purchase Orders</div>
            </div>

            <div class="tab-content">
                <div class="tab-pane active" id="employees-tab">
                    <div class="form-group">
                        <label for="employeeSelect">Select Employee:</label>
                        <select id="employeeSelect" onchange="loadEmployeeDetails()">
                            <option value="">-- Select an employee --</option>
                        </select>
                    </div>
                    <div id="employeeDetails" style="display: none;">
                        <div class="employee-info">
                            <h3>Employee Information</h3>
                            <div class="info-row">
                                <span class="info-label">Name:</span>
                                <span class="info-value" id="empName">-</span>
                            </div>
                            <div class="info-row">
                                <span class="info-label">Employee ID:</span>
                                <span class="info-value" id="empId">-</span>
                            </div>
                            <div class="info-row">
                                <span class="info-label">Email:</span>
                                <span class="info-value" id="empEmail">-</span>
                            </div>
                            <div class="info-row">
                                <span class="info-label">Department:</span>
                                <span class="info-value" id="empDept">-</span>
                            </div>
                            <div class="info-row">
                                <span class="info-label">Position:</span>
                                <span class="info-value" id="empPosition">-</span>
                            </div>
                            <div class="info-row">
                                <span class="info-label">Status:</span>
                                <span class="info-value" id="empStatus">-</span>
                            </div>
                        </div>

                        <div class="complaints-section">
                            <h3>Complaints & Issues</h3>
                            <div id="complaintsList">
                                <p style="color: #666;">No complaints recorded</p>
                            </div>
                        </div>

                        <div class="leave-balance">
                            <h3>Leave Balance</h3>
                            <div class="balance-display">
                                <span>Available Leave Days</span>
                                <span class="balance-number" id="leaveBalance">-</span>
                            </div>
                        </div>

                        <div class="contracts-section">
                            <h3>Contracts & Purchase Orders</h3>
                            <div id="contractsList">
                                <p style="color: #666;">No contracts found</p>
                            </div>
                        </div>
                    </div>
                </div>

                <div class="tab-pane" id="contracts-tab">
                    <div class="loading" id="contractsLoading">
                        <div class="loading-spinner"></div>
                        <p>Loading contracts...</p>
                    </div>
                    <div class="employee-list" id="contractsList" style="display: none;"></div>
                </div>

                <div class="tab-pane" id="po-tab">
                    <div class="loading" id="poLoading">
                        <div class="loading-spinner"></div>
                        <p>Loading purchase orders...</p>
                    </div>
                    <div class="employee-list" id="poList" style="display: none;"></div>
                </div>
            </div>
        </div>
    </div>

    <div class="modal" id="employeeModal">
        <div class="modal-content">
            <div class="modal-header">
                <h2>Employee Details</h2>
                <button class="close-btn" onclick="closeModal()">&times;</button>
            </div>
            <div class="modal-body" id="modalBody">
                <!-- Content loaded dynamically -->
            </div>
        </div>
    </div>

    <div class="toast" id="toast"></div>

    <script>
        let employees = [];
        let contracts = [];
        let purchaseOrders = [];

        // Initialize the application
        async function init() {
            await loadEmployees();
            await loadContracts();
            await loadPurchaseOrders();
            updateStats();
        }

        // Load all employees
        async function loadEmployees() {
            try {
                const response = await fetch('/api/employees');
                const data = await response.json();
                
                if (data.success) {
                    employees = data.data;
                    populateEmployeeDropdown();
                    updateStats();
                }
            } catch (error) {
                showToast('Failed to load employees', 'error');
            }
        }

        // Populate employee dropdown
        function populateEmployeeDropdown() {
            const select = document.getElementById('employeeSelect');
            select.innerHTML = '<option value="">-- Select an employee --</option>';
            
            employees.forEach(emp => {
                const option = document.createElement('option');
                option.value = emp.id;
                option.textContent = emp.name;
                select.appendChild(option);
            });
        }

        // Load employee details when selected
        async function loadEmployeeDetails() {
            const employeeId = document.getElementById('employeeSelect').value;
            const detailsDiv = document.getElementById('employeeDetails');
            
            if (!employeeId) {
                detailsDiv.style.display = 'none';
                return;
            }

            detailsDiv.style.display = 'block';
            
            try {
                const response = await fetch(`/api/employees/${employeeId}/details`);
                const data = await response.json();
                
                if (data.success) {
                    displayEmployeeDetails(data.data);
                }
            } catch (error) {
                showToast('Failed to load employee details', 'error');
            }
        }

        // Display employee details
        function displayEmployeeDetails(data) {
            const emp = data.employee;
            
            document.getElementById('empName').textContent = emp.name;
            document.getElementById('empId').textContent = emp.id;
            document.getElementById('empEmail').textContent = emp.email || 'N/A';
            document.getElementById('empDept').textContent = emp.department || 'N/A';
            document.getElementById('empPosition').textContent = emp.position || 'N/A';
            
            const statusEl = document.getElementById('empStatus');
            statusEl.textContent = emp.status === 'active' ? 'Active' : 'Inactive';
            statusEl.className = `status ${emp.status === 'active' ? 'status-active' : 'status-inactive'}`;
            
            // Display complaints
            const complaintsList = document.getElementById('complaintsList');
            const complaints = JSON.parse(emp.resolution_history || '[]');
            
            if (complaints.length === 0) {
                complaintsList.innerHTML = '<p style="color: #666;">No complaints recorded</p>';
            } else {
                complaintsList.innerHTML = complaints.map(c => `
                    <div class="complaint-item">
                        <h4>${c.action || 'Issue resolved'}</h4>
                        <p>Date: ${c.date || 'N/A'} | Status: ${c.status || 'N/A'}</p>
                    </div>
                `).join('');
            }
            
            // Display leave balance
            document.getElementById('leaveBalance').textContent = emp.leave_balance || 0;
            
            // Display contracts
            const contractsList = document.getElementById('contractsList');
            if (data.contracts.length === 0) {
                contractsList.innerHTML = '<p style="color: #666;">No contracts found</p>';
            } else {
                contractsList.innerHTML = data.contracts.map(contract => {
                    const pos = contract.purchase_orders || [];
                    return `
                        <div class="contract-card">
                            <h4>Contract: ${contract.contract_number}</h4>
                            <p>Start: ${contract.start_date || 'N/A'} | End: ${contract.end_date || 'N/A'} | Status: ${contract.status || 'N/A'}</p>
                            <div class="po-list">
                                ${pos.map(po => `
                                    <div class="po-item">
                                        <span>PO: ${po.po_number} - $${po.amount?.toLocaleString() || 'N/A'}</span>
                                        <span class="po-status po-status-${po.status === 'approved' ? 'approved' : 'pending'}">${po.status || 'N/A'}</span>
                                    </div>
                                `).join('')}
                            </div>
                        </div>
                    `;
                }).join('');
            }
        }

        // Load contracts
        async function loadContracts() {
            try {
                const response = await fetch('/api/contracts');
                const data = await response.json();
                
                if (data.success) {
                    contracts = data.data;
                    displayContracts();
                }
            } catch (error) {
                showToast('Failed to load contracts', 'error');
            }
        }

        // Display contracts
        function displayContracts() {
            const loading = document.getElementById('contractsLoading');
            const list = document.getElementById('contractsList');
            
            loading.style.display = 'none';
            list.style.display = 'grid';
            
            list.innerHTML = contracts.map(contract => `
                <div class="employee-card" onclick="showContractDetails('${contract.id}')">
                    <h3>Contract: ${contract.contract_number}</h3>
                    <p class="info">Employee ID: ${contract.employee_id}</p>
                    <p class="info">Start: ${contract.start_date || 'N/A'}</p>
                    <p class="info">End: ${contract.end_date || 'N/A'}</p>
                    <p class="info">Status: ${contract.status || 'N/A'}</p>
                </div>
            `).join('');
        }

        // Load purchase orders
        async function loadPurchaseOrders() {
            try {
                const response = await fetch('/api/po');
                const data = await response.json();
                
                if (data.success) {
                    purchaseOrders = data.data;
                    displayPurchaseOrders();
                }
            } catch (error) {
                showToast('Failed to load purchase orders', 'error');
            }
        }

        // Display purchase orders
        function displayPurchaseOrders() {
            const loading = document.getElementById('poLoading');
            const list = document.getElementById('poList');
            
            loading.style.display = 'none';
            list.style.display = 'grid';
            
            list.innerHTML = purchaseOrders.map(po => `
                <div class="employee-card" onclick="showPODetails('${po.id}')">
                    <h3>PO: ${po.po_number}</h3>
                    <p class="info">Contract ID: ${po.contract_id}</p>
                    <p class="info">Amount: $${po.amount?.toLocaleString() || 'N/A'}</p>
                    <p class="info">Status: ${po.status || 'N/A'}</p>
                </div>
            `).join('');
        }

        // Update statistics
        function updateStats() {
            document.getElementById('totalEmployees').textContent = employees.length;
            document.getElementById('totalContracts').textContent = contracts.length;
            document.getElementById('totalPOs').textContent = purchaseOrders.length;
        }

        // Tab switching
        document.querySelectorAll('.tab').forEach(tab => {
            tab.addEventListener('click', function() {
                document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
                document.querySelectorAll('.tab-pane').forEach(p => p.classList.remove('active'));
                
                this.classList.add('active');
                document.getElementById(`${this.dataset.tab}-tab`).classList.add('active');
            });
        });

        // Show employee modal
        function showEmployeeDetails(employeeId) {
            const employee = employees.find(e => e.id === employeeId);
            if (!employee) return;
            
            const modal = document.getElementById('employeeModal');
            const modalBody = document.getElementById('modalBody');
            
            modalBody.innerHTML = `
                <div class="employee-info">
                    <h3>Employee Information</h3>
                    <div class="info-row">
                        <span class="info-label">Name:</span>
                        <span class="info-value">${employee.name}</span>
                    </div>
                    <div class="info-row">
                        <span class="info-label">Employee ID:</span>
                        <span class="info-value">${employee.id}</span>
                    </div>
                    <div class="info-row">
                        <span class="info-label">Email:</span>
                        <span class="info-value">${employee.email || 'N/A'}</span>
                    </div>
                    <div class="info-row">
                        <span class="info-label">Department:</span>
                        <span class="info-value">${employee.department || 'N/A'}</span>
                    </div>
                    <div class="info-row">
                        <span class="info-label">Position:</span>
                        <span class="info-value">${employee.position || 'N/A'}</span>
                    </div>
                    <div class="info-row">
                        <span class="info-label">Status:</span>
                        <span class="info-value">${employee.status === 'active' ? 'Active' : 'Inactive'}</span>
                    </div>
                </div>
                
                <div class="complaints-section">
                    <h3>Complaints & Issues</h3>
                    <div id="modalComplaints">
                        ${JSON.parse(employee.resolution_history || '[]').map(c => `
                            <div class="complaint-item">
                                <h4>${c.action || 'Issue resolved'}</h4>
                                <p>Date: ${c.date || 'N/A'} | Status: ${c.status || 'N/A'}</p>
                            </div>
                        `).join('')}
                    </div>
                </div>
                
                <div class="leave-balance">
                    <h3>Leave Balance</h3>
                    <div class="balance-display">
                        <span>Available Leave Days</span>
                        <span class="balance-number">${employee.leave_balance || 0}</span>
                    </div>
                </div>
            `;
            
            modal.classList.add('active');
        }

        // Show contract details
        function showContractDetails(contractId) {
            const contract = contracts.find(c => c.id === contractId);
            if (!contract) return;
            
            const modal = document.getElementById('employeeModal');
            const modalBody = document.getElementById('modalBody');
            
            const relatedPOs = purchaseOrders.filter(po => po.contract_id === contractId);
            
            modalBody.innerHTML = `
                <div class="employee-info">
                    <h3>Contract Details</h3>
                    <div class="info-row">
                        <span class="info-label">Contract Number:</span>
                        <span class="info-value">${contract.contract_number}</span>
                    </div>
                    <div class="info-row">
                        <span class="info-label">Employee ID:</span>
                        <span class="info-value">${contract.employee_id}</span>
                    </div>
                    <div class="info-row">
                        <span class="info-label">Start Date:</span>
                        <span class="info-value">${contract.start_date || 'N/A'}</span>
                    </div>
                    <div class="info-row">
                        <span class="info-label">End Date:</span>
                        <span class="info-value">${contract.end_date || 'N/A'}</span>
                    </div>
                    <div class="info-row">
                        <span class="info-label">Status:</span>
                        <span class="info-value">${contract.status || 'N/A'}</span>
                    </div>
                </div>
                
                <div class="contracts-section">
                    <h3>Purchase Orders</h3>
                    ${relatedPOs.length === 0 ? '<p style="color: #666;">No purchase orders found</p>' : relatedPOs.map(po => `
                        <div class="contract-card">
                            <h4>PO: ${po.po_number}</h4>
                            <p>Amount: $${po.amount?.toLocaleString() || 'N/A'} | Status: ${po.status || 'N/A'}</p>
                        </div>
                    `).join('')}
                </div>
            `;
            
            modal.classList.add('active');
        }

        // Show PO details
        function showPODetails(poId) {
            const po = purchaseOrders.find(p => p.id === poId);
            if (!po) return;
            
            const modal = document.getElementById('employeeModal');
            const modalBody = document.getElementById('modalBody');
            
            modalBody.innerHTML = `
                <div class="employee-info">
                    <h3>Purchase Order Details</h3>
                    <div class="info-row">
                        <span class="info-label">PO Number:</span>
                        <span class="info-value">${po.po_number}</span>
                    </div>
                    <div class="info-row">
                        <span class="info-label">Contract ID:</span>
                        <span class="info-value">${po.contract_id}</span>
                    </div>
                    <div class="info-row">
                        <span class="info-label">Amount:</span>
                        <span class="info-value">$${po.amount?.toLocaleString() || 'N/A'}</span>
                    </div>
                    <div class="info-row">
                        <span class="info-label">Status:</span>
                        <span class="info-value">${po.status || 'N/A'}</span>
                    </div>
                </div>
            `;
            
            modal.classList.add('active');
        }

        // Close modal
        function closeModal() {
            document.getElementById('employeeModal').classList.remove('active');
        }

        // Show toast notification
        function showToast(message, type = 'success') {
            const toast = document.getElementById('toast');
            toast.textContent = message;
            toast.className = `toast ${type} show`;
            
            setTimeout(() => {
                toast.classList.remove('show');
            }, 3000);
        }

        // Close modal on outside click
        document.getElementById('employeeModal').addEventListener('click', function(e) {
            if (e.target === this) {
                closeModal();
            }
        });

        // Initialize on page load
        init();
    </script>
</body>
</html>`);
});

app.listen(PORT, () => {
  console.log(`Madacan client server running on port ${PORT}`);
});

module.exports = app;