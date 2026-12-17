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

  // The HR feed contract is { success: true, data: { employees: [...] } }.
  // Never interpret a malformed/partial response as an empty roster: the stale
  // cleanup below is destructive and must run only after a validated full feed.
  if (!body || body.success !== true || !body.data || !Array.isArray(body.data.employees)) {
    return { success: false, error: 'HRWorkspace returned an incomplete employee feed; no client records were changed' };
  }
  const employees = body.data.employees;
  let inserted = 0;
  let updated = 0;
  let skipped = 0;
  let removed = 0;
  let adopted = 0; // HR PO numbers auto-created as client purchase_orders

  // Client PO numbers with their owning company (company of the PO itself).
  const poRows = await db.query(
    `SELECT po_number, company_id FROM purchase_orders
      WHERE po_number IS NOT NULL AND TRIM(po_number) <> ''`
  );
  const poOwners = new Map(); // normalized po_number -> Set<company_id>
  for (const row of poRows) {
    const key = String(row.po_number).trim().toUpperCase();
    if (!poOwners.has(key)) poOwners.set(key, new Set());
    poOwners.get(key).add(row.company_id);
  }

  // Fallback company for PO adoption: when HR assigns an employee a PO number
  // that the client has never recorded, the sync creates the purchase order on
  // the client's behalf so the employee still gets listed under its PO.
  // The demo dataset ships several companies, so "first by id" would misplace
  // adopted POs on a company nobody logs into; pick the most active client
  // instead — the company owning the most purchase orders, tie-broken by the
  // most synced employees, then by the earliest created company.
  const fallbackCompany = (
    await db.query(
      `SELECT c.id FROM companies c
       LEFT JOIN purchase_orders po ON po.company_id = c.id
       LEFT JOIN employees e ON e.company_id = c.id AND e.hr_employee_id IS NOT NULL
       GROUP BY c.id
       ORDER BY COUNT(DISTINCT po.id) DESC, COUNT(DISTINCT e.id) DESC, c.id ASC
       LIMIT 1`
    )
  )[0] || null;

  const linkedIds = new Set();
  for (const emp of employees) {
    if (!emp.id) { skipped++; continue; }

    // Look up the existing link first. If HR changes an employee to a new PO
    // that has not yet been entered in the client portal, adopt that PO under
    // the employee's current company rather than an unrelated global fallback.
    const existing = await db.query('SELECT id, company_id FROM employees WHERE hr_employee_id = ?', [emp.id]);
    const poNumber = String(emp.poNumber ?? emp.po_number ?? '').trim();
    if (!poNumber) { skipped++; continue; }
    const owners = poOwners.get(poNumber.toUpperCase()) || new Set();
    let companyId = existing.length && owners.has(existing[0].company_id)
      ? existing[0].company_id
      : owners.size === 1 ? [...owners][0] : null;
    if (owners.size > 1 && !companyId) {
      // Duplicate PO numbers across companies are ambiguous. Keep an existing
      // employee untouched rather than moving it to an arbitrary tenant.
      if (existing.length) linkedIds.add(emp.id);
      skipped++;
      continue;
    }
    if (!companyId) {
      const adoptionCompanyId = existing[0]?.company_id || fallbackCompany?.id;
      if (adoptionCompanyId) {
      // PO adoption: unknown PO number — materialize it as a client
      // purchase_order (open, zero amount, on a dedicated "HR PO" contract)
      // so the employee is listed AND the PO row shows in Contracts & POs
      // (the list JOINs contracts on contract_id).
      if (fallbackCompany) {
        // contracts.start_date is NOT NULL — fall back to a safe epoch date
        // when the HR employee has no dateEmbauche recorded.
        const startDate = (emp.dateEmbauche ? String(emp.dateEmbauche).substring(0, 10) : '') || '1970-01-01';
        const contract = await db.run(
          `INSERT INTO contracts (company_id, employee_id, hr_employee_id, contract_number, contract_type, client_name, start_date, status)
           VALUES (?,?,?,?,?,?,?,?)`,
          [adoptionCompanyId, null, emp.id, poNumber, 'po-adopted', '', startDate, 'active']
        );
        const contractId = Number(contract.lastInsertRowid);
        await db.run(
          `INSERT INTO purchase_orders (company_id, contract_id, po_number, description, amount, currency, order_date, status)
           VALUES (?,?,?,?,0,'USD','','open')`,
          [adoptionCompanyId, contractId, poNumber, 'Adopted from HRWorkspace employee PO#']
        );
        companyId = adoptionCompanyId;
        if (!poOwners.has(poNumber.toUpperCase())) poOwners.set(poNumber.toUpperCase(), new Set());
        poOwners.get(poNumber.toUpperCase()).add(companyId);
        adopted++;
      } else { skipped++; continue; }
    }
    linkedIds.add(emp.id);

    const fullName = [emp.prenoms, emp.nom].filter(Boolean).join(' ').trim();
    const position = emp.poste || '';
    const department = emp.department || '';
    const clientDepartment = emp.clientDepartment || '';
    const matricule = emp.matricule || '';
    const badgeNumber = emp.badgeNumber || '';
    const status = emp.archived ? 'archived' : 'active';
    const photoUrl = emp.photoUrl || emp.photo_url || null;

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
    adopted,
    total: employees.length,
    pulledAt: new Date().toISOString(),
  };
}

module.exports = { pullHrEmployees };
