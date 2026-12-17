/**
 * Seeding: companies, demo client users, employees, leave balances, contracts,
 * POs, complaints and HR tickets. Runs only when the new tables are empty;
 * legacy rows from the previous app version are adopted into the first company.
 */
const { run, query, readLegacyRows } = require('./db');

const YEAR = new Date().getFullYear();

const COMPANIES = [
  { name: 'Madacan Group' },
  { name: 'Acme Industries' },
  { name: 'Northwind Logistics' }
];

const USERS = [
  // username, password, full name, position, company
  { username: 'client1', password: 'client123', full_name: 'Amira Hassan', position: 'Operations Manager', company: 'Madacan Group' },
  { username: 'client2', password: 'client123', full_name: 'Daniel Okafor', position: 'Procurement Lead', company: 'Acme Industries' },
  { username: 'client3', password: 'client123', full_name: 'Sofia Reyes', position: 'HR Business Partner', company: 'Northwind Logistics' }
];

const EMPLOYEES = {
  'Madacan Group': [
    { full_name: 'Kwame Mensah', position: 'Field Engineer', department: 'Engineering', email: 'kwame@madacan.com', phone: '+254 700 100 001' },
    { full_name: 'Amina Yusuf', position: 'HR Officer', department: 'Human Resources', email: 'amina@madacan.com', phone: '+254 700 100 002' },
    { full_name: 'Grace Wachira', position: 'Accountant', department: 'Finance', email: 'grace@madacan.com', phone: '+254 700 100 003' }
  ],
  'Acme Industries': [
    { full_name: 'Peter Mwangi', position: 'Machine Operator', department: 'Production', email: 'peter@acme.com', phone: '+254 700 200 001' },
    { full_name: 'Lucia Njeri', position: 'QA Inspector', department: 'Quality', email: 'lucia@acme.com', phone: '+254 700 200 002' }
  ],
  'Northwind Logistics': [
    { full_name: 'Tom Barasa', position: 'Fleet Supervisor', department: 'Operations', email: 'tom@northwind.com', phone: '+254 700 300 001' },
    { full_name: 'Zawadi Otieno', position: 'Dispatcher', department: 'Operations', email: 'zawadi@northwind.com', phone: '+254 700 300 002' }
  ]
};

const CONTRACTS = {
  'Madacan Group': [
    { contract_number: 'MG-C-2024-001', contract_type: 'Service Agreement', client_name: 'Acme Industries', start_date: '2024-01-15', end_date: '2024-12-31', value_amount: 120000, status: 'active', employee: 'Kwame Mensah',
      pos: [
        { po_number: 'MG-PO-1001', description: 'Engineering services Q1', amount: 30000, order_date: '2024-02-01', status: 'received' },
        { po_number: 'MG-PO-1002', description: 'Engineering services Q2', amount: 30000, order_date: '2024-05-01', status: 'received' }
      ] },
    { contract_number: 'MG-C-2024-002', contract_type: 'Consulting', client_name: 'Northwind Logistics', start_date: '2024-03-01', end_date: '2025-02-28', value_amount: 80000, status: 'active', employee: 'Amina Yusuf',
      pos: [
        { po_number: 'MG-PO-1003', description: 'HR advisory retainer', amount: 20000, order_date: '2024-03-15', status: 'received' }
      ] },
    { contract_number: 'MG-C-2024-003', contract_type: 'Support', client_name: 'Acme Industries', start_date: '2024-06-01', end_date: '2025-05-31', value_amount: 45000, status: 'active', employee: 'Grace Wachira', pos: [] }
  ],
  'Acme Industries': [
    { contract_number: 'AC-C-2024-010', contract_type: 'Maintenance', client_name: 'Acme Industries', start_date: '2024-02-01', end_date: '2024-12-31', value_amount: 96000, status: 'active', employee: 'Peter Mwangi',
      pos: [
        { po_number: 'AC-PO-2001', description: 'Line maintenance H1', amount: 48000, order_date: '2024-02-10', status: 'received' },
        { po_number: 'AC-PO-2002', description: 'Line maintenance H2', amount: 48000, order_date: '2024-08-10', status: 'received' }
      ] },
    { contract_number: 'AC-C-2024-011', contract_type: 'Audit', client_name: 'Northwind Logistics', start_date: '2024-04-01', end_date: '2024-10-31', value_amount: 35000, status: 'completed', employee: 'Lucia Njeri',
      pos: [ { po_number: 'AC-PO-2003', description: 'Quality audit', amount: 35000, order_date: '2024-04-05', status: 'closed' } ] }
  ],
  'Northwind Logistics': [
    { contract_number: 'NW-C-2024-020', contract_type: 'Staffing', client_name: 'Madacan Group', start_date: '2024-05-01', end_date: '2025-04-30', value_amount: 150000, status: 'active', employee: 'Tom Barasa',
      pos: [
        { po_number: 'NW-PO-3001', description: 'Drivers staffing', amount: 75000, order_date: '2024-05-02', status: 'received' },
        { po_number: 'NW-PO-3002', description: 'Dispatch staffing', amount: 75000, order_date: '2024-11-02', status: 'open' }
      ] }
  ]
};

const LEAVE_BALANCES = {
  // company -> employee -> { entitlement, used }
  'Madacan Group': {
    'Kwame Mensah': { entitlement: 0, used: 5 },
    'Amina Yusuf': { entitlement: 0, used: 8 },
    'Grace Wachira': { entitlement: 0, used: 2 }
  },
  'Acme Industries': {
    'Peter Mwangi': { entitlement: 0, used: 10 },
    'Lucia Njeri': { entitlement: 0, used: 0 }
  },
  'Northwind Logistics': {
    'Tom Barasa': { entitlement: 0, used: 4 },
    'Zawadi Otieno': { entitlement: 0, used: 1 }
  }
};

const COMPLAINTS = {
  'Madacan Group': [
    { employee: 'Kwame Mensah', complaint_type: 'performance', description: 'Missed two site inspections in October', severity: 'medium', status: 'received' },
    { employee: 'Grace Wachira', complaint_type: 'conduct', description: 'Delayed monthly reconciliation by a week', severity: 'low', status: 'resolved' }
  ],
  'Acme Industries': [
    { employee: 'Peter Mwangi', complaint_type: 'attendance', description: 'Repeated late arrivals during morning shift', severity: 'medium', status: 'pending' }
  ]
};

const HR_TICKETS = {
  'Madacan Group': [
    { employee: 'Kwame Mensah', ticket_type: 'leave_registration',
      title: 'Leave approved – recognize and register for balance adjustment',
      description: 'Annual leave (5 days) approved by the company client. HR must recognize this leave and register it in the system for leave balance adjustment.',
      status: 'open' }
  ]
};

async function tableCount(table) {
  const rows = await query(`SELECT COUNT(*) AS n FROM ${table}`);
  return rows[0].n;
}

async function getCompanyId(name) {
  const rows = await query('SELECT id FROM companies WHERE name = ?', [name]);
  return rows.length ? rows[0].id : null;
}

async function getEmployeeId(companyId, fullName) {
  const rows = await query('SELECT id FROM employees WHERE company_id = ? AND full_name = ?', [companyId, fullName]);
  return rows.length ? rows[0].id : null;
}

async function seedIfEmpty() {
  // Demo seed is disabled in production unless explicitly re-enabled.
  // Business rule: the client employee list is populated by the HR pull
  // (sync-employees), not by demo data — an empty list is acceptable.
  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_SEED !== 'true') {
    console.log('Seed skipped: NODE_ENV=production and ALLOW_SEED !== true.');
    return;
  }
  const userCount = await tableCount('client_users');
  if (userCount > 0) {
    console.log('Database already seeded (client_users non-empty); skipping seed.');
    return;
  }

  console.log('Seeding database with demo data...');

  // Companies
  for (const c of COMPANIES) {
    await run('INSERT INTO companies (name) VALUES (?)', [c.name]);
  }

  // Client users (scrypt hash + plaintext note in README)
  const { hashPassword } = require('./auth');
  for (const u of USERS) {
    const companyId = await getCompanyId(u.company);
    await run(
      'INSERT INTO client_users (username, password_hash, full_name, position, company_id, role) VALUES (?,?,?,?,?,?)',
      [u.username, hashPassword(u.password), u.full_name, u.position, companyId, 'client']
    );
  }

  // Employees
  for (const [companyName, list] of Object.entries(EMPLOYEES)) {
    const companyId = await getCompanyId(companyName);
    for (const e of list) {
      await run(
        'INSERT INTO employees (company_id, full_name, position, department, email, phone, status) VALUES (?,?,?,?,?,?,?)',
        [companyId, e.full_name, e.position, e.department, e.email, e.phone, 'active']
      );
    }
  }

  // Leave balances
  for (const [companyName, byEmployee] of Object.entries(LEAVE_BALANCES)) {
    const companyId = await getCompanyId(companyName);
    for (const [employeeName, b] of Object.entries(byEmployee)) {
      const employeeId = await getEmployeeId(companyId, employeeName);
      if (employeeId) {
        await run(
          'INSERT INTO leave_balances (company_id, employee_id, year, entitlement_days, used_days) VALUES (?,?,?,?,?)',
          [companyId, employeeId, YEAR, b.entitlement, b.used]
        );
      }
    }
  }

  // Contracts + POs
  for (const [companyName, list] of Object.entries(CONTRACTS)) {
    const companyId = await getCompanyId(companyName);
    for (const c of list) {
      const employeeId = c.employee ? await getEmployeeId(companyId, c.employee) : null;
      await run(
        'INSERT INTO contracts (company_id, employee_id, contract_number, contract_type, client_name, start_date, end_date, value_amount, currency, status, notes) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
        [companyId, employeeId, c.contract_number, c.contract_type, c.client_name, c.start_date, c.end_date, c.value_amount, 'USD', c.status, '']
      );
      const contractRows = await query('SELECT id FROM contracts WHERE company_id = ? AND contract_number = ?', [companyId, c.contract_number]);
      const contractId = contractRows[0].id;
      for (const po of c.pos || []) {
        await run(
          'INSERT INTO purchase_orders (company_id, contract_id, po_number, description, amount, currency, order_date, status) VALUES (?,?,?,?,?,?,?,?)',
          [companyId, contractId, po.po_number, po.description, po.amount, 'USD', po.order_date, po.status]
        );
      }
    }
  }

  // Complaints
  for (const [companyName, list] of Object.entries(COMPLAINTS)) {
    const companyId = await getCompanyId(companyName);
    for (const comp of list) {
      const employeeId = await getEmployeeId(companyId, comp.employee);
      if (employeeId) {
        await run(
          'INSERT INTO complaints (company_id, employee_id, complaint_type, description, severity, status) VALUES (?,?,?,?,?,?)',
          [companyId, employeeId, comp.complaint_type, comp.description, comp.severity, comp.status]
        );
      }
    }
  }

  // HR tickets
  for (const [companyName, list] of Object.entries(HR_TICKETS)) {
    const companyId = await getCompanyId(companyName);
    for (const t of list) {
      const employeeId = t.employee ? await getEmployeeId(companyId, t.employee) : null;
      await run(
        'INSERT INTO hr_tickets (company_id, employee_id, employee_name, ticket_type, title, description, status) VALUES (?,?,?,?,?,?,?)',
        [companyId, employeeId, t.employee || '', t.ticket_type, t.title, t.description, t.status]
      );
    }
  }

  console.log('Seed complete: 3 companies, 3 client users, 7 employees, 6 contracts, 8 POs.');
}

/**
 * Adopt rows from the legacy tables of the previous app version into the
 * Madacan Group company so old data is not lost. Runs after seeding so the
 * target company surely exists.
 *
 * NOTE: the shared Turso DB also holds the HRWorkspace `Employee` table
 * (Prisma, CamelCase). "Legacy employee adoption" is intentionally DISABLED:
 * copying it would re-inject all 23 HR employees into the client view on every
 * boot, violating the rule that only contract-linked employees appear here.
 * Contracts and POs from the legacy app are still adopted.
 */
async function adoptLegacyRows() {
  const legacy = await readLegacyRows();
  const legacyEmployees = []; // see note above: employee adoption disabled
  const legacyContracts = legacy.contracts || [];
  const legacyPOs = legacy.purchase_orders || [];
  if (!legacyEmployees.length && !legacyContracts.length && !legacyPOs.length) return;

  const companyId = await getCompanyId('Madacan Group');
  if (!companyId) return;

  let adopted = 0;
  for (const le of legacyEmployees) {
    const fullName = [le.prenoms, le.nom].filter(Boolean).join(' ').trim() || 'Unknown Employee';
    const exists = await query('SELECT id FROM employees WHERE company_id = ? AND full_name = ?', [companyId, fullName]);
    if (exists.length > 0) continue;
    await run(
      'INSERT INTO employees (company_id, full_name, position, department, email, phone, status) VALUES (?,?,?,?,?,?,?)',
      [companyId, fullName, le.poste || '', le.department || '', le.email || '', le.phone || '', le.archived ? 'archived' : 'active']
    );
    const newId = await getEmployeeId(companyId, fullName);
    await run('INSERT INTO leave_balances (company_id, employee_id, year, entitlement_days, used_days) VALUES (?,?,?,?,?)',
      [companyId, newId, YEAR, 0, 0]);
    adopted++;
  }

  let adoptedContracts = 0;
  for (const lc of legacyContracts) {
    const num = lc.contractNumber || String(lc.id);
    const exists = await query('SELECT id FROM contracts WHERE company_id = ? AND contract_number = ?', [companyId, num]);
    if (exists.length > 0) continue;
    const emp = lc.employeeId ? await query('SELECT id FROM employees WHERE company_id = ? LIMIT 1', [companyId]) : [];
    await run(
      'INSERT INTO contracts (company_id, employee_id, contract_number, contract_type, client_name, start_date, end_date, status) VALUES (?,?,?,?,?,?,?,?)',
      [companyId, emp.length ? emp[0].id : null, num, lc.contractType || '', '', lc.startDate || '', lc.endDate || '', 'active']
    );
    adoptedContracts++;
  }

  let adoptedPOs = 0;
  for (const lpo of legacyPOs) {
    const num = lpo.poNumber || String(lpo.id);
    const exists = await query('SELECT id FROM purchase_orders WHERE company_id = ? AND po_number = ?', [companyId, num]);
    if (exists.length > 0) continue;
    const contract = await query('SELECT id FROM contracts WHERE company_id = ? LIMIT 1', [companyId]);
    if (!contract.length) continue;
    await run(
      'INSERT INTO purchase_orders (company_id, contract_id, po_number, description, amount, currency, order_date, status) VALUES (?,?,?,?,?,?,?,?)',
      [companyId, contract[0].id, num, lpo.description || '', lpo.amount || 0, lpo.currency || 'USD', lpo.orderDate || '', 'open']
    );
    adoptedPOs++;
  }

  if (adopted || adoptedContracts || adoptedPOs) {
    console.log(`Legacy data adopted into Madacan Group: ${adopted} employees, ${adoptedContracts} contracts, ${adoptedPOs} POs`);
  }
}

module.exports = { seedIfEmpty, adoptLegacyRows };
