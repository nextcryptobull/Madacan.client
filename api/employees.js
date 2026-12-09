const express = require('express');
const app = express();

app.get('/api/employees', (req, res) => {
  res.json({
    success: true,
    data: [
      { id: 1, nom: 'John', prenoms: 'Doe', matricule: 'EMP001', poste: 'Manager', categoriePro: 'A', status: 'Active', archived: false, leaveBalance: 10, resolution_history: [] },
      { id: 2, nom: 'Jane', prenoms: 'Smith', matricule: 'EMP002', poste: 'Developer', categoriePro: 'B', status: 'Active', archived: false, leaveBalance: 15, resolution_history: [] },
      { id: 3, nom: 'Bob', prenoms: 'Johnson', matricule: 'EMP003', poste: 'Analyst', categoriePro: 'C', status: 'Inactive', archived: true, leaveBalance: 5, resolution_history: [] }
    ],
    message: 'Employees retrieved successfully'
  });
});

module.exports = app;