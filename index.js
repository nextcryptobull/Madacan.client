const express = require('express');
const axios = require('axios');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());

// Serve static files from public directory
app.use(express.static('public'));

// In-memory storage for demo purposes
let tickets = [];
let ticketIdCounter = 1;

// Basic health check endpoint
app.get('/health', (req, res) => {
  res.json({ status: 'OK', message: 'Madacan client is running' });
});

// Example API endpoint
app.get('/api/status', async (req, res) => {
  try {
    // This would typically call the Madacan API
    res.json({ 
      status: 'connected',
      timestamp: new Date().toISOString(),
      service: 'madacan-client'
    });
  } catch (error) {
    res.status(500).json({ error: 'Internal server error' });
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
  res.sendFile('index.html', { root: 'public' });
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