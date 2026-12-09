const express = require('express');
const app = express();

app.get('/api/po', (req, res) => {
  res.json({
    success: true,
    data: {
      poNumbers: ['PO-001', 'PO-002', 'PO-003'],
      message: 'PO numbers retrieved successfully'
    }
  });
});

module.exports = app;