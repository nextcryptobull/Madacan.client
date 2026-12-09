const express = require('express');
const app = express();

app.get('/api/contracts', (req, res) => {
  try {
    // TODO: Implement actual database connection
    // const contracts = await database.query('SELECT * FROM contracts');
    // res.json({ data: contracts });
    
    throw new Error('DATABASE NOT IMPLEMENTED: Connect to real database');
  } catch (error) {
    console.error('DATABASE FAILURE:', error);
    throw error; // Let Vercel return a 500 so the error is visible
  }
});

module.exports = app;