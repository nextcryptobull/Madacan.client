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
        position TEXT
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
          { id: 'EMP001', name: 'John Doe', email: 'john.doe@company.com', department: 'Engineering', position: 'Developer' },
          { id: 'EMP002', name: 'Jane Smith', email: 'jane.smith@company.com', department: 'HR', position: 'HR Manager' },
          { id: 'EMP003', name: 'Bob Johnson', email: 'bob.johnson@company.com', department: 'Finance', position: 'Accountant' }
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
          employee: { id: employeeId, name: 'Sample Employee', email: 'sample@company.com', department: 'Engineering', position: 'Developer' },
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
        body {
            font-family: Arial, sans-serif;
            max-width: 800px;
            margin: 0 auto;
            padding: 20px;
            background-color: #f5f5f5;
        }
        .container {
            background: white;
            padding: 30px;
            border-radius: 8px;
            box-shadow: 0 2px 10px rgba(0,0,0,0.1);
        }
        h1 {
            color: #333;
            text-align: center;
            margin-bottom: 30px;
        }
        .status-card {
            background: #e8f5e9;
            padding: 20px;
            border-radius: 8px;
            margin-bottom: 20px;
            border-left: 4px solid #4caf50;
        }
        .api-test {
            background: #e3f2fd;
            padding: 20px;
            border-radius: 8px;
            margin-bottom: 20px;
            border-left: 4px solid #2196f3;
        }
        .form-group {
            margin-bottom: 15px;
        }
        label {
            display: block;
            margin-bottom: 5px;
            font-weight: bold;
        }
        input, select, textarea {
            width: 100%;
            padding: 10px;
            border: 1px solid #ddd;
            border-radius: 4px;
            box-sizing: border-box;
        }
        button {
            background: #4caf50;
            color: white;
            padding: 12px 24px;
            border: none;
            border-radius: 4px;
            cursor: pointer;
            font-size: 16px;
        }
        button:hover {
            background: #45a049;
        }
        .result {
            margin-top: 20px;
            padding: 15px;
            border-radius: 4px;
            background: #f9f9f9;
            border: 1px solid #ddd;
        }
        .success {
            background: #e8f5e9;
            border-color: #4caf50;
            color: #2e7d32;
        }
        .error {
            background: #ffebee;
            border-color: #f44336;
            color: #c62828;
        }
    </style>
</head>
<body>
    <div class="container">
        <h1>Madacan Client Dashboard</h1>
        
        <div class="status-card">
            <h2>System Status</h2>
            <p>This is the Madacan Client application. The backend API is running and ready to accept requests.</p>
            <p><strong>Current Time:</strong> <span id="currentTime"></span></p>
            <p><strong>Turso Status:</strong> <span id="tursoStatus">Checking...</span></p>
        </div>

        <div class="api-test">
            <h2>API Test</h2>
            <p>Test the API endpoints to verify they're working:</p>
            
            <div class="form-group">
                <button onclick="testStatusAPI()">Test Status API</button>
            </div>
            
            <div class="form-group">
                <button onclick="testHealthAPI()">Test Health API</button>
            </div>
            
            <div id="apiResult" class="result" style="display: none;"></div>
        </div>

        <div class="api-test">
            <h2>Submit Ticket</h2>
            <form id="ticketForm">
                <div class="form-group">
                    <label for="ticketType">Ticket Type:</label>
                    <select id="ticketType" required>
                        <option value="">Select type...</option>
                        <option value="leave_permission">Leave/Permission Request</option>
                        <option value="contract_end">Contract End Notification</option>
                        <option value="demerit_points">Demerit Points Report</option>
                        <option value="absence">Absence Report</option>
                        <option value="behavior_report">Behavior Report</option>
                    </select>
                </div>
                
                <div class="form-group">
                    <label for="employeeName">Employee Name:</label>
                    <input type="text" id="employeeName" required>
                </div>
                
                <div class="form-group">
                    <label for="employeeId">Employee ID:</label>
                    <input type="text" id="employeeId" required>
                </div>
                
                <div class="form-group">
                    <label for="reason">Reason/Description:</label>
                    <textarea id="reason" rows="4" required></textarea>
                </div>
                
                <button type="submit">Submit Ticket</button>
            </form>
            
            <div id="ticketResult" class="result" style="display: none;"></div>
        </div>
    </div>

    <script>
        // Update current time
        function updateTime() {
            document.getElementById('currentTime').textContent = new Date().toLocaleString();
        }
        updateTime();
        setInterval(updateTime, 1000);

        // Check Turso status
        async function checkTursoStatus() {
            try {
                const response = await fetch('/api/status');
                const data = await response.json();
                const tursoStatus = document.getElementById('tursoStatus');
                if (data.tursoConnected) {
                    tursoStatus.textContent = 'Connected';
                    tursoStatus.style.color = '#4caf50';
                } else {
                    tursoStatus.textContent = 'Using In-Memory Storage';
                    tursoStatus.style.color = '#ff9800';
                }
            } catch (error) {
                document.getElementById('tursoStatus').textContent = 'Error';
                document.getElementById('tursoStatus').style.color = '#f44336';
            }
        }
        checkTursoStatus();

        // Test Status API
        async function testStatusAPI() {
            try {
                const response = await fetch('/api/status');
                const data = await response.json();
                showResult('apiResult', 'Status API Response: ' + JSON.stringify(data), 'success');
            } catch (error) {
                showResult('apiResult', 'Error: ' + error.message, 'error');
            }
        }

        // Test Health API
        async function testHealthAPI() {
            try {
                const response = await fetch('/health');
                const data = await response.json();
                showResult('apiResult', 'Health API Response: ' + JSON.stringify(data), 'success');
            } catch (error) {
                showResult('apiResult', 'Error: ' + error.message, 'error');
            }
        }

        // Handle ticket form submission
        document.getElementById('ticketForm').addEventListener('submit', async function(e) {
            e.preventDefault();
            
            const ticketData = {
                type: document.getElementById('ticketType').value,
                employeeName: document.getElementById('employeeName').value,
                employeeId: document.getElementById('employeeId').value,
                reason: document.getElementById('reason').value
            };

            try {
                const response = await fetch('/api/leave-request', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify(ticketData)
                });

                if (response.ok) {
                    const data = await response.json();
                    showResult('ticketResult', 'Ticket submitted successfully! ID: ' + data.id, 'success');
                    document.getElementById('ticketForm').reset();
                } else {
                    const error = await response.json();
                    showResult('ticketResult', 'Error: ' + error.error, 'error');
                }
            } catch (error) {
                showResult('ticketResult', 'Error: ' + error.message, 'error');
            }
        });

        // Show result
        function showResult(elementId, message, type) {
            const element = document.getElementById(elementId);
            element.textContent = message;
            element.className = 'result ' + type;
            element.style.display = 'block';
        }
    </script>
</body>
</html>`);
});

// For Vercel serverless deployment
if (process.env.NODE_ENV === 'production') {
  module.exports = app;
} else {
  // For local development
  app.listen(PORT, () => {
    console.log(`Madacan client server running on port ${PORT}`);
  });
  module.exports = app;
}