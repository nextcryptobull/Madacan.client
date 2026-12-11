/**
 * Store layer: all business data access, strictly scoped by company.
 *
 * Every function takes companyId first and filters on it in every query, so
 * a client of Acme Industries can never read or mutate Madacan Group rows.
 */
const { run, query } = require('./db');

// ---------------------------------------------------------------- helpers

async function getEmployee(companyId, employeeId) {
  const rows = await query('SELECT * FROM employees WHERE company_id = ? AND id = ?', [companyId, employeeId]);
  if (rows.length === 0) return null;
  const e = rows[0];
  e.leave_balance = await getLeaveBalance(companyId, employeeId);
  e.complaints = await listComplaints(companyId, employeeId);
  return e;
}

async function getLeaveBalance(companyId, employeeId) {
  const year = new Date().getFullYear();
  let rows = await query(
    'SELECT * FROM leave_balances WHERE company_id = ? AND employee_id = ? AND year = ?',
    [companyId, employeeId, year]
  );
  if (rows.length === 0) {
    // First touch: create the default balance row for this year.
    await run(
      'INSERT OR IGNORE INTO leave_balances (company_id, employee_id, year, entitlement_days, used_days) VALUES (?,?,?,?,?)',
      [companyId, employeeId, year, 20, 0]
    );
    rows = await query(
      'SELECT * FROM leave_balances WHERE company_id = ? AND employee_id = ? AND year = ?',
      [companyId, employeeId, year]
    );
  }
  const b = rows[0];
  return {
    year: b.year,
    entitlement_days: b.entitlement_days,
    used_days: b.used_days,
    remaining_days: Math.max(0, b.entitlement_days - b.used_days),
    total_days: b.entitlement_days
  };
}

async function addUsedDays(companyId, employeeId, days) {
  const year = new Date().getFullYear();
  await getLeaveBalance(companyId, employeeId); // ensure row exists
  await run('UPDATE leave_balances SET used_days = used_days + ? WHERE company_id = ? AND employee_id = ? AND year = ?',
    [days, companyId, employeeId, year]);
}

// ---------------------------------------------------------------- employees

async function listEmployees(companyId) {
  const rows = await query('SELECT * FROM employees WHERE company_id = ? ORDER BY full_name', [companyId]);
  const out = [];
  for (const e of rows) {
    out.push({
      id: e.id,
      full_name: e.full_name,
      position: e.position,
      department: e.department,
      email: e.email,
      phone: e.phone,
      status: e.status
    });
  }
  return out;
}

// ---------------------------------------------------------------- contracts

async function listContracts(companyId) {
  return query(
    `SELECT * FROM contracts WHERE company_id = ? ORDER BY id DESC`,
    [companyId]
  );
}

async function getContract(companyId, contractId) {
  const rows = await query('SELECT * FROM contracts WHERE company_id = ? AND id = ?', [companyId, contractId]);
  return rows.length ? rows[0] : null;
}

async function createContract(companyId, data) {
  const result = await run(
    `INSERT INTO contracts
       (company_id, employee_id, contract_number, contract_type, client_name, start_date, end_date, value_amount, currency, status, notes)
     VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    [companyId, data.employee_id || null, data.contract_number, data.contract_type || '', data.client_name || '',
     data.start_date || '', data.end_date || '', Number(data.value_amount) || 0, data.currency || 'USD',
     data.status || 'active', data.notes || '']
  );
  const rows = await query('SELECT * FROM contracts WHERE company_id = ? ORDER BY id DESC LIMIT 1', [companyId]);
  return rows[0];
}

async function updateContract(companyId, contractId, data) {
  const existing = await getContract(companyId, contractId);
  if (!existing) return null;
  await run(
    `UPDATE contracts SET
       employee_id = ?, contract_number = ?, contract_type = ?, client_name = ?, start_date = ?, end_date = ?,
       value_amount = ?, currency = ?, status = ?, notes = ?, updated_at = datetime('now')
     WHERE company_id = ? AND id = ?`,
    [data.employee_id === undefined ? existing.employee_id : (data.employee_id || null),
     data.contract_number || existing.contract_number,
     data.contract_type === undefined ? existing.contract_type : data.contract_type,
     data.client_name === undefined ? existing.client_name : data.client_name,
     data.start_date === undefined ? existing.start_date : data.start_date,
     data.end_date === undefined ? existing.end_date : data.end_date,
     data.value_amount === undefined ? existing.value_amount : (Number(data.value_amount) || 0),
     data.currency || existing.currency,
     data.status || existing.status,
     data.notes === undefined ? existing.notes : data.notes,
     companyId, contractId]
  );
  return getContract(companyId, contractId);
}

async function deleteContract(companyId, contractId) {
  const existing = await getContract(companyId, contractId);
  if (!existing) return false;
  await run('DELETE FROM purchase_orders WHERE company_id = ? AND contract_id = ?', [companyId, contractId]);
  await run('DELETE FROM contracts WHERE company_id = ? AND id = ?', [companyId, contractId]);
  return true;
}

// ---------------------------------------------------------------- purchase orders

async function listPurchaseOrders(companyId) {
  return query(
    `SELECT po.*, c.contract_number
       FROM purchase_orders po
       JOIN contracts c ON c.id = po.contract_id AND c.company_id = ?
      WHERE po.company_id = ?
      ORDER BY po.id DESC`,
    [companyId, companyId]
  );
}

async function getPurchaseOrder(companyId, poId) {
  const rows = await query('SELECT * FROM purchase_orders WHERE company_id = ? AND id = ?', [companyId, poId]);
  return rows.length ? rows[0] : null;
}

async function createPurchaseOrder(companyId, data) {
  const contract = await getContract(companyId, data.contract_id);
  if (!contract) {
    const err = new Error('Contract not found for this company');
    err.status = 404;
    throw err;
  }
  await run(
    `INSERT INTO purchase_orders
       (company_id, contract_id, po_number, description, amount, currency, order_date, status)
     VALUES (?,?,?,?,?,?,?,?)`,
    [companyId, data.contract_id, data.po_number, data.description || '', Number(data.amount) || 0,
     data.currency || 'USD', data.order_date || '', data.status || 'open']
  );
  const rows = await query('SELECT * FROM purchase_orders WHERE company_id = ? ORDER BY id DESC LIMIT 1', [companyId]);
  return rows[0];
}

async function updatePurchaseOrder(companyId, poId, data) {
  const existing = await getPurchaseOrder(companyId, poId);
  if (!existing) return null;
  if (data.contract_id !== undefined && data.contract_id !== existing.contract_id) {
    const contract = await getContract(companyId, data.contract_id);
    if (!contract) {
      const err = new Error('Contract not found for this company');
      err.status = 404;
      throw err;
    }
  }
  await run(
    `UPDATE purchase_orders SET
       contract_id = ?, po_number = ?, description = ?, amount = ?, currency = ?, order_date = ?, status = ?,
       updated_at = datetime('now')
     WHERE company_id = ? AND id = ?`,
    [data.contract_id === undefined ? existing.contract_id : data.contract_id,
     data.po_number || existing.po_number,
     data.description === undefined ? existing.description : data.description,
     data.amount === undefined ? existing.amount : (Number(data.amount) || 0),
     data.currency || existing.currency,
     data.order_date === undefined ? existing.order_date : data.order_date,
     data.status || existing.status,
     companyId, poId]
  );
  return getPurchaseOrder(companyId, poId);
}

async function deletePurchaseOrder(companyId, poId) {
  const existing = await getPurchaseOrder(companyId, poId);
  if (!existing) return false;
  await run('DELETE FROM purchase_orders WHERE company_id = ? AND id = ?', [companyId, poId]);
  return true;
}

// ---------------------------------------------------------------- leaves

async function listLeaves(companyId, employeeId) {
  return query(
    'SELECT * FROM leaves WHERE company_id = ? AND employee_id = ? ORDER BY start_date DESC',
    [companyId, employeeId]
  );
}

/**
 * Create a leave record that is approved on creation, immediately increase the
 * employee's used-days, and open an HR ticket asking HR to recognize and
 * register the approved leave for balance adjustment.
 */
async function createLeave(companyId, data) {
  const employee = await getEmployeeRow(companyId, data.employee_id);
  if (!employee) {
    const err = new Error('Employee not found for this company');
    err.status = 404;
    throw err;
  }
  const days = Number(data.days) || computeDays(data.start_date, data.end_date) || 1;
  await run(
    `INSERT INTO leaves (company_id, employee_id, leave_type, start_date, end_date, days, reason, status)
     VALUES (?,?,?,?,?,?,?,?)`,
    [companyId, data.employee_id, data.leave_type || 'annual', data.start_date, data.end_date,
     days, data.reason || '', 'approved']
  );
  const leaveRows = await query('SELECT * FROM leaves WHERE company_id = ? ORDER BY id DESC LIMIT 1', [companyId]);
  const leave = leaveRows[0];

  // Approved leave is already reflected in the balance used_days.
  await addUsedDays(companyId, data.employee_id, days);

  // HR ticket: the leave is approved, HR must recognize and register it for
  // balance adjustment.
  await run(
    `INSERT INTO hr_tickets (company_id, employee_id, employee_name, ticket_type, title, description, status)
     VALUES (?,?,?,?,?,?,?)`,
    [companyId, employee.id, employee.full_name, 'leave_registration',
     `Leave approved – recognize and register for balance adjustment`,
     `${employee.full_name}: ${days} day(s) of ${data.leave_type || 'annual'} leave from ${data.start_date} to ${data.end_date}. ` +
     `The leave is APPROVED by the company client. HR must recognize this leave and register it in the system for leave balance adjustment. ` +
     `Reason: ${data.reason || 'n/a'}`,
     'open']
  );

  return { leave, balance: await getLeaveBalance(companyId, data.employee_id) };
}

async function getEmployeeRow(companyId, employeeId) {
  const rows = await query('SELECT * FROM employees WHERE company_id = ? AND id = ?', [companyId, employeeId]);
  return rows.length ? rows[0] : null;
}

function computeDays(start, end) {
  if (!start || !end) return 1;
  const ms = new Date(end) - new Date(start);
  if (isNaN(ms) || ms < 0) return 1;
  return Math.max(1, Math.round(ms / 86400000) + 1);
}

// ---------------------------------------------------------------- complaints

async function listComplaints(companyId, employeeId) {
  return query(
    'SELECT * FROM complaints WHERE company_id = ? AND employee_id = ? ORDER BY id DESC',
    [companyId, employeeId]
  );
}

async function createComplaint(companyId, data) {
  const employee = await getEmployeeRow(companyId, data.employee_id);
  if (!employee) {
    const err = new Error('Employee not found for this company');
    err.status = 404;
    throw err;
  }
  await run(
    'INSERT INTO complaints (company_id, employee_id, complaint_type, description, severity, status) VALUES (?,?,?,?,?,?)',
    [companyId, data.employee_id, data.complaint_type || 'general', data.description || '', data.severity || 'medium', 'received']
  );
  const rows = await query('SELECT * FROM complaints WHERE company_id = ? ORDER BY id DESC LIMIT 1', [companyId]);
  return rows[0];
}

// ---------------------------------------------------------------- HR tickets

async function listHrTickets(companyId) {
  return query(
    'SELECT * FROM hr_tickets WHERE company_id = ? ORDER BY id DESC',
    [companyId]
  );
}

async function getHrTicket(companyId, ticketId) {
  const rows = await query('SELECT * FROM hr_tickets WHERE company_id = ? AND id = ?', [companyId, ticketId]);
  return rows.length ? rows[0] : null;
}

async function updateHrTicket(companyId, ticketId, data) {
  const existing = await getHrTicket(companyId, ticketId);
  if (!existing) return null;
  await run(
    `UPDATE hr_tickets SET status = ?, title = title, description = description, updated_at = datetime('now')
     WHERE company_id = ? AND id = ?`,
    [data.status || existing.status, companyId, ticketId]
  );
  return getHrTicket(companyId, ticketId);
}

async function deleteHrTicket(companyId, ticketId) {
  const existing = await getHrTicket(companyId, ticketId);
  if (!existing) return false;
  await run('DELETE FROM hr_tickets WHERE company_id = ? AND id = ?', [companyId, ticketId]);
  return true;
}

module.exports = {
  listEmployees, getEmployee, getLeaveBalance,
  listContracts, getContract, createContract, updateContract, deleteContract,
  listPurchaseOrders, getPurchaseOrder, createPurchaseOrder, updatePurchaseOrder, deletePurchaseOrder,
  listLeaves, createLeave,
  listComplaints, createComplaint,
  listHrTickets, getHrTicket, updateHrTicket, deleteHrTicket
};
