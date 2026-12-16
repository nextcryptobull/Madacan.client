/**
 * Store layer: all business data access, strictly scoped by company.
 *
 * Every function takes companyId first and filters on it in every query, so
 * a client of Acme Industries can never read or mutate Madacan Group rows.
 */
const { run, query } = require('./db');
const { queueOutbox } = require('./integration');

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
      [companyId, employeeId, year, 0, 0]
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
    source_year: b.hr_balance_year || null,
    source_month: b.hr_balance_month || null,
    remaining_days: Math.max(0, b.entitlement_days - b.used_days),
    total_days: b.entitlement_days
  };
}

/** Link an HRWorkspace employee and replace entitlement with its latest entered month. */
async function syncLeaveEntitlement(data) {
  const hrEmployeeId = String(data.hrEmployeeId || '').trim();
  const fullName = String(data.fullName || '').trim();
  const companyName = String(data.companyName || '').trim();
  const email = String(data.email || '').trim();
  const year = Number(data.year);
  const month = Number(data.month);
  const balance = Number(data.balance);
  if (!hrEmployeeId || hrEmployeeId.length > 200) {
    const err = new Error('hrEmployeeId is required'); err.status = 400; throw err;
  }
  if (!Number.isInteger(year) || year < 2000 || year > 2100 || !Number.isInteger(month) || month < 1 || month > 12) {
    const err = new Error('A valid source year and month are required'); err.status = 400; throw err;
  }
  if (!Number.isFinite(balance) || balance < 0 || balance > 10000) {
    const err = new Error('balance must be a number between 0 and 10000'); err.status = 400; throw err;
  }

  if (!companyName) {
    const err = new Error('companyName is required'); err.status = 400; throw err;
  }
  const companies = await query('SELECT id FROM companies WHERE name = ?', [companyName]);
  if (companies.length !== 1) {
    const err = new Error('Configured client company was not found'); err.status = 404; throw err;
  }
  const companyId = companies[0].id;

  let employees = await query('SELECT * FROM employees WHERE hr_employee_id = ? AND company_id = ?', [hrEmployeeId, companyId]);
  if (employees.length === 0 && email) {
    employees = await query('SELECT * FROM employees WHERE LOWER(TRIM(email)) = LOWER(?) AND company_id = ?', [email, companyId]);
  }
  if (employees.length === 0 && fullName) {
    employees = await query('SELECT * FROM employees WHERE LOWER(TRIM(full_name)) = LOWER(?) AND company_id = ?', [fullName, companyId]);
  }
  if (employees.length === 0) {
    const err = new Error('No unique client employee matches the HR employee ID, email or full name'); err.status = 404; throw err;
  }
  if (employees.length > 1) {
    const err = new Error('More than one client employee matches; set hr_employee_id to disambiguate'); err.status = 409; throw err;
  }

  const employee = employees[0];
  await run('UPDATE employees SET hr_employee_id = ? WHERE id = ?', [hrEmployeeId, employee.id]);
  const currentYear = new Date().getFullYear();
  await run(
    `INSERT INTO leave_balances
      (company_id, employee_id, year, entitlement_days, used_days, hr_balance_year, hr_balance_month, synced_at)
     VALUES (?,?,?,?,0,?,?,datetime('now'))
     ON CONFLICT(employee_id, year) DO UPDATE SET
       entitlement_days = excluded.entitlement_days,
       hr_balance_year = excluded.hr_balance_year,
       hr_balance_month = excluded.hr_balance_month,
       synced_at = datetime('now')`,
    [employee.company_id, employee.id, currentYear, balance, year, month]
  );
  return { employeeId: employee.id, hrEmployeeId, balance: await getLeaveBalance(employee.company_id, employee.id) };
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
      client_department: e.client_department,
      matricule: e.matricule,
      badge_number: e.badge_number,
      email: e.email,
      phone: e.phone,
      status: e.status,
      photo_url: e.photo_url || null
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
    `INSERT INTO hr_tickets (company_id, employee_id, employee_name, ticket_type, title, description, status, source_type, source_id)
     VALUES (?,?,?,?,?,?,?,'leave',?)`,
    [companyId, employee.id, employee.full_name, 'leave_registration',
     `Leave approved – recognize and register for balance adjustment`,
     `${employee.full_name}: ${days} day(s) of ${data.leave_type || 'annual'} leave from ${data.start_date} to ${data.end_date}. ` +
     `The leave is APPROVED by the company client. HR must recognize this leave and register it in the system for leave balance adjustment. ` +
     `Reason: ${data.reason || 'n/a'}`,
     'open', String(leave.id)]
  );
  const companyRows = await query('SELECT name FROM companies WHERE id = ?', [companyId]);
  await queueOutbox('leave_submitted', leave.id, {
    companyName: companyRows[0]?.name || '',
    hrEmployeeId: employee.hr_employee_id || '',
    fullName: employee.full_name,
    email: employee.email || '',
    startDate: data.start_date,
    endDate: data.end_date,
    leaveType: data.leave_type || 'annual',
    days,
    reason: data.reason || ''
  });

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
  const complaint = rows[0];
  const companyRows = await query('SELECT name FROM companies WHERE id = ?', [companyId]);
  await queueOutbox('complaint_submitted', complaint.id, {
    companyName: companyRows[0]?.name || '',
    hrEmployeeId: employee.hr_employee_id || '',
    fullName: employee.full_name,
    email: employee.email || '',
    complaint_type: data.complaint_type || 'general',
    severity: data.severity || 'medium',
    description: data.description || ''
  });
  return complaint;
}

async function createHiringRequest(companyId, data) {
  await run(`INSERT INTO hiring_requests
    (company_id, title, department, description, skills, headcount, salary_min, salary_max, deadline, status)
    VALUES (?,?,?,?,?,?,?,?,?, 'submitted')`,
    [companyId, data.title, data.department || '', data.description || '', data.skills || '',
     Number(data.headcount) || 1, Number(data.salaryMin) || 0, Number(data.salaryMax) || 0, data.deadline || '']);
  const rows = await query('SELECT * FROM hiring_requests WHERE company_id = ? ORDER BY id DESC LIMIT 1', [companyId]);
  const companyRows = await query('SELECT name FROM companies WHERE id = ?', [companyId]);
  await queueOutbox('hiring_requested', rows[0].id, { ...rows[0], companyName: companyRows[0]?.name || '' });
  return rows[0];
}

async function listHiringRequests(companyId) {
  const requests = await query('SELECT * FROM hiring_requests WHERE company_id = ? ORDER BY id DESC', [companyId]);
  const candidates = await query('SELECT * FROM hiring_candidates WHERE company_id = ? ORDER BY id DESC', [companyId]);
  return { requests, candidates };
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
  listEmployees, getEmployee, getLeaveBalance, syncLeaveEntitlement,
  listContracts, getContract, createContract, updateContract, deleteContract,
  listPurchaseOrders, getPurchaseOrder, createPurchaseOrder, updatePurchaseOrder, deletePurchaseOrder,
  listLeaves, createLeave,
  listComplaints, createComplaint,
  createHiringRequest, listHiringRequests,
  listHrTickets, getHrTicket, updateHrTicket, deleteHrTicket
};
