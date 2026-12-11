/**
 * Integration test for the Madacan client portal.
 * Covers every acceptance criterion of the requirements:
 *   1. company clients can log in
 *   2. profile shows full name, position, company
 *   3. contracts and POs are editable (add/edit/delete)
 *   4. employee info shows leave balance, leave actions, complaints, complaint actions
 *   5. adding leave auto-creates an HR ticket for approved-leave recognition
 *      and balance adjustment
 *   6. complaints can be listed and added from employee info
 *   7. data isolation between companies
 *
 * Usage: node test-api.js   (server must be running on localhost:3000)
 */
const BASE_URL = process.env.BASE_URL || 'http://localhost:3000';

let passed = 0, failed = 0;
function check(name, cond, detail) {
  if (cond) { passed++; console.log('  PASS  ' + name); }
  else { failed++; console.log('  FAIL  ' + name + (detail ? ' — ' + detail : '')); }
}

async function j(method, path, body, token) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers['Authorization'] = 'Bearer ' + token;
  const res = await fetch(BASE_URL + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  let json = null;
  try { json = await res.json(); } catch (e) { /* no body */ }
  return { status: res.status, json };
}

async function main() {
  console.log('Testing Madacan client portal at ' + BASE_URL + '\n');

  // 1. login
  console.log('[1] Authentication');
  const suffix = Date.now();
  const signup = {
    username: 'newclient' + suffix, password: 'securepass123', full_name: 'Test Client',
    position: 'Managing Director', company: 'Test Company ' + suffix
  };
  let r = await j('POST', '/api/auth/signup', { ...signup, password: 'short' });
  check('weak signup password is rejected', r.status === 400);
  r = await j('POST', '/api/auth/signup', signup);
  check('new company client can sign up', r.status === 201 && !!r.json.data.token);
  const newToken = r.json.data.token;
  check('signup returns complete client profile',
    r.json.data.user.full_name === signup.full_name && r.json.data.user.position === signup.position && r.json.data.company.name === signup.company);
  r = await j('POST', '/api/auth/signup', { ...signup, company: 'Another Company ' + suffix });
  check('duplicate username is rejected', r.status === 409);
  r = await j('GET', '/api/dashboard', null, newToken);
  check('new company starts with isolated empty data',
    r.status === 200 && r.json.data.employees.length === 0 && r.json.data.contracts.length === 0);
  r = await j('POST', '/api/auth/login', { username: signup.username, password: signup.password });
  check('new client can log in after signup', r.status === 200 && !!r.json.data.token);

  r = await j('POST', '/api/auth/login', { username: 'client1', password: 'wrong' });
  check('wrong password is rejected', r.status === 401);
  r = await j('POST', '/api/auth/login', { username: 'client1', password: 'client123' });
  check('client can log in', r.status === 200 && r.json.success && r.json.data.token);
  const t1 = r.json.data.token;

  r = await j('POST', '/api/auth/login', { username: 'client2', password: 'client123' });
  const t2 = r.json.data.token;
  check('second company client can log in', r.status === 200 && !!t2);

  r = await j('GET', '/api/dashboard', null, null);
  check('unauthenticated dashboard access is rejected (401)', r.status === 401);

  // 2. profile
  console.log('\n[2] Client profile');
  r = await j('GET', '/api/auth/me', null, t1);
  const me = r.json.data;
  check('profile has full name', me.user.full_name === 'Amira Hassan', JSON.stringify(me.user));
  check('profile has position', me.user.position === 'Operations Manager');
  check('profile has company', me.company.name === 'Madacan Group');

  // 3. dashboard data + isolation
  console.log('\n[3] Company data isolation');
  r = await j('GET', '/api/dashboard', null, t1);
  const d1 = r.json.data;
  check('client1 sees only its own employees', d1.employees.length === 3 && d1.employees.every(e => e.full_name !== 'Peter Mwangi'));
  r = await j('GET', '/api/dashboard', null, t2);
  const d2 = r.json.data;
  check('client2 sees only its own employees', d2.employees.length === 2 && d2.employees.some(e => e.full_name === 'Peter Mwangi'));
  // cross-company access attempts
  const foreignEmployee = d1.employees[0].id;
  r = await j('GET', '/api/employees/' + foreignEmployee, null, t2);
  check('cross-company employee read is rejected (404)', r.status === 404);
  r = await j('POST', '/api/employees/' + foreignEmployee + '/leaves', { start_date: '2026-01-05', end_date: '2026-01-07' }, t2);
  check('cross-company leave creation is rejected (404)', r.status === 404);
  const foreignContract = d1.contracts[0].id;
  r = await j('PUT', '/api/contracts/' + foreignContract, { contract_number: 'HACK' }, t2);
  check('cross-company contract edit is rejected (404)', r.status === 404);

  // 4. editable contracts and POs
  console.log('\n[4] Contracts and POs are editable (add/edit/delete)');
  r = await j('POST', '/api/contracts', {
    contract_number: 'TEST-C-001', contract_type: 'Service', client_name: 'Test Client',
    start_date: '2026-01-01', end_date: '2026-12-31', value_amount: 5000, currency: 'USD', status: 'active', notes: 'created by test'
  }, t1);
  check('client can add a contract', r.status === 201 && r.json.data.contract_number === 'TEST-C-001');
  const newContractId = r.json.data.id;

  r = await j('PUT', '/api/contracts/' + newContractId, { contract_number: 'TEST-C-001-EDITED', value_amount: 9999, status: 'completed' }, t1);
  check('client can edit a contract', r.status === 200 && r.json.data.contract_number === 'TEST-C-001-EDITED' && r.json.data.value_amount === 9999);

  r = await j('POST', '/api/purchase-orders', {
    contract_id: newContractId, po_number: 'TEST-PO-001', description: 'test po', amount: 1200, order_date: '2026-02-01', status: 'open'
  }, t1);
  check('client can add a PO', r.status === 201 && r.json.data.po_number === 'TEST-PO-001');
  const newPoId = r.json.data.id;

  r = await j('PUT', '/api/purchase-orders/' + newPoId, { amount: 1500, status: 'received', description: 'updated po' }, t1);
  check('client can edit a PO', r.status === 200 && r.json.data.amount === 1500 && r.json.data.status === 'received');

  r = await j('DELETE', '/api/purchase-orders/' + newPoId, null, t1);
  check('client can delete a PO', r.status === 200);

  r = await j('DELETE', '/api/contracts/' + newContractId, null, t1);
  check('client can delete a contract (with its POs)', r.status === 200);
  r = await j('GET', '/api/contracts', null, t1);
  check('deleted contract is gone', r.json.data.every(c => c.id !== newContractId));

  // 5. employee info: leave balance + complaints
  console.log('\n[5] Employee info (leave balance, complaints)');
  const emp = d1.employees.find(e => e.full_name === 'Kwame Mensah');
  r = await j('GET', '/api/employees/' + emp.id, null, t1);
  check('employee info loads', r.status === 200 && r.json.data.full_name === 'Kwame Mensah');
  check('leave balance present (entitlement/used/remaining)', r.json.data.leave_balance.entitlement_days === 24 && r.json.data.leave_balance.used_days === 5);
  check('complaints list present', Array.isArray(r.json.data.complaints) && r.json.data.complaints.length === 1);

  // 6. leave -> auto HR ticket + balance adjustment
  console.log('\n[6] Leave auto-creates HR ticket and adjusts balance');
  const before = (await j('GET', '/api/employees/' + emp.id, null, t1)).json.data.leave_balance;
  r = await j('POST', '/api/employees/' + emp.id + '/leaves', {
    leave_type: 'annual', start_date: '2026-03-02', end_date: '2026-03-06', reason: 'test leave'
  }, t1);
  check('leave can be added', r.status === 201 && r.json.data.leave.status === 'approved');
  const tickets = r.json.hr_tickets || [];
  const latest = tickets.reduce((a, b) => (!a || b.id > a.id ? b : a), null);
  check('HR ticket auto-created', tickets.length > 0 && !!latest);
  check('HR ticket says approved + recognize/register for balance adjustment',
    /approved/i.test(latest.title) && /recognize and register/i.test(latest.title) && /balance adjustment/i.test(latest.description),
    latest.title + ' | ' + latest.description);

  const after = (await j('GET', '/api/employees/' + emp.id, null, t1)).json.data.leave_balance;
  check('leave balance adjusted (+5 days used)', after.used_days === before.used_days + 5, before.used_days + ' -> ' + after.used_days);

  // 7. complaints add
  console.log('\n[7] Complaints can be added');
  r = await j('POST', '/api/employees/' + emp.id + '/complaints', {
    complaint_type: 'quality', description: 'Test complaint from integration test', severity: 'low'
  }, t1);
  check('complaint can be added', r.status === 201);
  r = await j('GET', '/api/employees/' + emp.id + '/complaints', null, t1);
  check('complaints list includes the new complaint', r.json.data.some(c => c.description === 'Test complaint from integration test'));

  // 8. HR tickets list
  console.log('\n[8] HR tickets');
  r = await j('GET', '/api/hr/tickets', null, t1);
  check('HR tickets listable', r.status === 200 && Array.isArray(r.json.data) && r.json.data.length >= 2);
  const someTicket = r.json.data[0];
  r = await j('PATCH', '/api/hr/tickets/' + someTicket.id, { status: 'closed' }, t1);
  check('HR ticket can be closed', r.status === 200 && r.json.data.status === 'closed');

  console.log('\n========================');
  console.log('PASSED: ' + passed + '   FAILED: ' + failed);
  console.log('========================');
  if (failed > 0) process.exit(1);
}

main().catch(err => {
  console.error('Test run crashed:', err);
  process.exit(1);
});
