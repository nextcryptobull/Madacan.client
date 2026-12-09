const express = require('express');
const app = express();

app.get('/api/po', (req, res) => {
  try {
    // TODO: Implement actual database connection
    // const poNumbers = await database.query('SELECT * FROM purchase_orders');
    // res.json({ data: poNumbers });
    
    throw new Error('DATABASE NOT IMPLEMENTED: Connect to real database');
  } catch (error) {
    console.error('DATABASE FAILURE:', error);
    throw error; // Let Vercel return a 500 so the error is visible
  }
});

module.exports = app;