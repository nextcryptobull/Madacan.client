/**
 * HR employee pull: fetches the employee feed from HRWorkspace
 * (GET ${HRWORKSPACE_URL}/api/integrations/hr) and upserts each employee
 * into the client `employees` table, keyed on hr_employee_id.
 *
 * Business rule: employees are assigned to Purchase Orders by HR members in
 * HRWorkspace (Employee.poNumber). An HR employee enters the client view
 * only when one of the client's purchase orders carries a matching
 * po_number. Employees whose PO link disappears are removed from the client
 * view — an empty list is the expected state when no PO is staffed.
 */
const db = require('./db');

async function pullHrEmployees() {
  const baseUrl = (process.env.HRWORKSPACE_URL || '').trim().replace(/\/$/, '');
  const secret = (process.env.CLIENT_INTEGRATION_SECRET || '').trim();
  if (!baseUrl) return { success: false, error: 'HRWORKSPACE_URL is not configured' };
  if (!secret) return { success: false, error: 'CLIENT_INTEGRATION_SECRET is not configured' };

  let response;
  try {
    response = await fetch(`${baseUrl}/api/integrations/hr`, {
      headers: { 'x-integration-secret': secret },
      signal: AbortSignal.timeout(15000),
    });
  } catch (err) {
    return { success: false, error: `Could not reach HRWorkspace: ${err.message}` };
  }

  if (response.status === 401 || response.status === 503) {
    return { success: false, error: `HRWorkspace rejected the integration secret (HTTP ${response.status})` };
  }
  if (!response.ok) {
    return { success: false, error: `HRWorkspace returned HTTP ${response.status}` };
  }

  let body;
  try {
    body = await response.json();
  } catch (err) {
    return { success: false, error: 'Invalid JSON from HRWorkspace' };
  }

  const employees = body && body.data && Array.isArray(body.data.employees) ? body.data.employees : [];
  let inserted = 0;
  let updated = 0;
  let skipped = 0;
  let removed = 0;

  // Client PO numbers with their owning company (company of the PO itself).
  const poRows = await db.query(
    `SELECT po_number, company_id FROM purchase_orders
      WHERE po_number IS NOT NULL AND TRIM(po_number) <> ''`
  );
  const poOwners = new Map(); // normalized po_number -> company_id
  for (const row of poRows) {
    const key = String(row.po_number).trim().toUpperCase();
    if (!poOwners.has(key)) poOwners.set(key, row.company_id);
  }

  const linkedIds = new Set();
  for (const emp of employees) {
    if (!emp.id) { skipped++; continue; }

    // Match rule: the HR employee's poNumber must equal a client PO number.
    const poNumber = (emp.poNumber || '').trim();
    if (!poNumber) { skipped++; continue; }
    const companyId = poOwners.get(poNumber.toUpperCase());
    if (!companyId) { skipped++; continue; }
    linkedIds.add(emp.id);

    const fullName = [emp.prenoms, emp.nom].filter(Boolean).join(' ').trim();
    const position = emp.poste || '';
    const department = emp.department || '';
    const clientDepartment = emp.clientDepartment || '';
    const matricule = emp.matricule || '';
    const badgeNumber = emp.badgeNumber || '';
    const status = emp.archived ? 'archived' : 'active';
    const photoUrl = emp.photoUrl || emp.photo_url || null;

    const existing = await db.query('SELECT id FROM employees WHERE hr_employee_id = ?', [emp.id]);
    if (existing.length > 0) {
      await db.run(
        `UPDATE employees
          SET company_id = ?, full_name = ?, position = ?, department = ?,
              client_department = ?, matricule = ?, badge_number = ?, status = ?, photo_url = ?
          WHERE hr_employee_id = ?`,
        [companyId, fullName, position, department, clientDepartment, matricule, badgeNumber, status, photoUrl, emp.id]
      );
      updated++;
    } else {
      await db.run(
        `INSERT INTO employees
          (company_id, full_name, position, department, client_department, matricule, badge_number, status, hr_employee_id, photo_url)
         VALUES (?,?,?,?,?,?,?,?,?,?)`,
        [companyId, fullName, position, department, clientDepartment, matricule, badgeNumber, status, emp.id, photoUrl]
      );
      inserted++;
    }
  }

  // Remove client employees whose HR PO link is gone (the HR employee lost
  // the PO, or the client PO was deleted). Only rows that came from HR are
  // touched; the delete cascades nothing else (leaves/complaints reference
  // them historically and stay untouched).
  const stale = await db.query(
    'SELECT hr_employee_id FROM employees WHERE hr_employee_id IS NOT NULL'
  );
  for (const row of stale) {
    if (!linkedIds.has(row.hr_employee_id)) {
      await db.run('DELETE FROM employees WHERE hr_employee_id = ?', [row.hr_employee_id]);
      removed++;
    }
  }

  return {
    success: true,
    inserted,
    updated,
    skipped,
    removed,
    total: employees.length,
    pulledAt: new Date().toISOString(),
  };
}

module.exports = { pullHrEmployees };
