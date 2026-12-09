const express = require('express');
const app = express();

app.get('/api/employees', (req, res) => {
  res.json({
    success: true,
    data: {
      employees: [
        { id: 1, name: 'John Doe', status: 'Active' },
        { id: 2, name: 'Jane Smith', status: 'Active' },
        { id: 3, name: 'Bob Johnson', status: 'Inactive' }
      ],
      message: 'Employees retrieved successfully'
    }
  });
});

module.exports = app;