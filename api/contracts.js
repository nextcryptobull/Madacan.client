const express = require('express');
const app = express();

app.get('/api/contracts', (req, res) => {
  res.json({
    success: true,
    data: {
      contracts: [
        { id: 1, number: 'CON-001', status: 'Active' },
        { id: 2, number: 'CON-002', status: 'Active' },
        { id: 3, number: 'CON-003', status: 'Inactive' }
      ],
      message: 'Contracts retrieved successfully'
    }
  });
});

module.exports = app;