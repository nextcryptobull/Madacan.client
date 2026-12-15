/**
 * HR employee pull: fetches the employee feed from HRWorkspace
 * (GET ${HRWORKSPACE_URL}/api/integrations/hr) and upserts each employee
 * into the client `employees` table, keyed on hr_employee_id.
 *
 * Business rule: only employees that have a matching client contract (a row
 * in `contracts` whose hr_employee_id equals the HR employee id) are
 * inserted or updated. Employees without a contract are skipped — an empty
 * client list is the expected state when no contracts link to HR employees.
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

  for (const emp of employees) {
    if (!emp.id) { skipped++; continue; }

    // Filter rule: an HR employee enters the client view only when a client
    // contract references it via hr_employee_id.
    const contractRows = await db.query(
      'SELECT id, company_id FROM contracts WHERE hr_employee_id = ? LIMIT 1',
      [emp.id]
    );
    if (contractRows.length === 0) { skipped++; continue; }

    const companyId = contractRows[0].company_id;
    const fullName = [emp.prenoms, emp.nom].filter(Boolean).join(' ').trim();
    const position = emp.poste || '';
    const department = emp.department || '';
    const status = emp.archived ? 'archived' : 'active';

    const existing = await db.query('SELECT id FROM employees WHERE hr_employee_id = ?', [emp.id]);
    if (existing.length > 0) {
      await db.run(
        `UPDATE employees
          SET full_name = ?, position = ?, department = ?, status = ?
          WHERE hr_employee_id = ?`,
        [fullName, position, department, status, emp.id]
      );
      updated++;
    } else {
      await db.run(
        `INSERT INTO employees (company_id, full_name, position, department, status, hr_employee_id)
         VALUES (?,?,?,?,?,?)`,
        [companyId, fullName, position, department, status, emp.id]
      );
      inserted++;
    }
  }

  return {
    success: true,
    inserted,
    updated,
    skipped,
    total: employees.length,
    pulledAt: new Date().toISOString(),
  };
}

module.exports = { pullHrEmployees };
