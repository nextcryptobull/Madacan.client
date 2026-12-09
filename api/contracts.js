const express = require('express');
const app = express();

app.get('/api/contracts', (req, res) => {
  res.json({
    success: true,
    data: [
      { id: 1, contractNumber: 'CON-001', employeeId: 1, status: 'Active', startDate: '2024-01-01', endDate: '2024-12-31' },
      { id: 2, contractNumber: 'CON-002', employeeId: 2, status: 'Active', startDate: '2024-01-15', endDate: '2024-12-15' },
      { id: 3, contractNumber: 'CON-003', employeeId: 3, status: 'Inactive', startDate: '2023-01-01', endDate: '2023-12-31' }
    ],
    message: 'Contracts retrieved successfully'
  });
});

module.exports = app;