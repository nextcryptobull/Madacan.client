/**
 * UI acceptance test with Playwright: drives the real browser through every
 * acceptance criterion of the requirements.
 *
 * Prerequisites: server running on localhost:3000 with a fresh seed.
 * Run: node scripts/ui-test.js
 */
const { chromium } = require('playwright');

const BASE = process.env.BASE_URL || 'http://localhost:3000';
let passed = 0, failed = 0;
function check(name, cond, detail) {
  if (cond) { passed++; console.log('  PASS  ' + name); }
  else { failed++; console.log('  FAIL  ' + name + (detail ? ' — ' + detail : '')); }
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  page.on('pageerror', err => console.log('  [pageerror] ' + err.message));
  page.on('console', msg => { if (msg.type() === 'error') console.log('  [console.error] ' + msg.text()); });

  // 1. login page
  await page.goto(BASE);
  check('MADACAN logo loads on authentication screen',
    await page.locator('.auth-logo').evaluate(img => img.complete && img.naturalWidth > 0));
  check('MADACAN logo is the browser favicon',
    (await page.locator('link[rel="icon"]').getAttribute('href')).startsWith('data:image/png;base64,'));
  await page.fill('#loginUser', 'client1');
  await page.fill('#loginPass', 'client123');
  await page.click('#loginBtn');
  await page.waitForSelector('#appView:not(.hidden)', { timeout: 8000 });
  check('client can log in', true);
  check('MADACAN logo loads in application header',
    await page.locator('.brand-logo').evaluate(img => img.complete && img.naturalWidth > 0));
  check('contract value column is hidden',
    (await page.getByRole('columnheader', { name: 'Value', exact: true }).count()) === 0);
  check('PO amount column is hidden',
    (await page.getByRole('columnheader', { name: 'Amount', exact: true }).count()) === 0);

  // 2. profile
  const name = await page.textContent('#profileName');
  const role = await page.textContent('#profileRole');
  check('profile shows full name', name.trim() === 'Amira Hassan', name);
  check('profile shows position', role.includes('Operations Manager'), role);
  check('profile shows company', role.includes('Madacan Group'), role);

  // 3. contracts editable (UI): add
  await page.click('#tabContracts');
  const cRowsBefore = await page.locator('#contractsBody tr').count();
  await page.click('button:has-text("+ Add Contract")');
  await page.waitForSelector('#modalBackdrop:not(.hidden)');
  check('contract value and currency fields are hidden', (await page.locator('#fVal, #fCur').count()) === 0);
  await page.fill('#fNum', 'UI-C-2026-001');
  await page.fill('#fType', 'UI Test Contract');
  await page.fill('#fClient', 'UI Client Co');
  await page.selectOption('#fEmp', { label: 'Kwame Mensah' });
  await page.fill('#fStart', '2026-01-01');
  await page.fill('#fEnd', '2026-06-30');
  await page.selectOption('#fStatus', 'active');
  await page.click('#modalSave');
  await page.waitForFunction(() => document.getElementById('modalBackdrop').classList.contains('hidden'), null, { timeout: 8000 });
  await page.waitForFunction(
    n => document.querySelectorAll('#contractsBody tr').length >= n,
    cRowsBefore + 1, { timeout: 8000 });
  const rowText = await page.locator('#contractsBody tr').first().textContent();
  check('contract added via UI', rowText.includes('UI-C-2026-001'), rowText);

  // edit it
  await page.locator('#contractsBody tr').first().locator('button:has-text("Edit")').click();
  await page.waitForSelector('#modalBackdrop:not(.hidden)');
  await page.fill('#fNum', 'UI-C-2026-001-EDIT');
  await page.click('#modalSave');
  await page.waitForFunction(() => document.getElementById('modalBackdrop').classList.contains('hidden'), null, { timeout: 8000 });
  await page.waitForFunction(
    () => document.querySelector('#contractsBody tr').textContent.includes('UI-C-2026-001-EDIT'),
    null, { timeout: 8000 });
  check('contract edited via UI', true);

  // add a PO on it
  const poRowsBefore = await page.locator('#poBody tr').count();
  await page.click('button:has-text("+ Add PO")');
  await page.waitForSelector('#modalBackdrop:not(.hidden)');
  check('PO amount and currency fields are hidden', (await page.locator('#pAmount, #pCur').count()) === 0);
  await page.selectOption('#pContract', { label: 'UI-C-2026-001-EDIT' });
  await page.fill('#pNum', 'UI-PO-2026-001');
  await page.fill('#pDesc', 'PO from UI test');
  await page.fill('#pDate', '2026-02-02');
  await page.click('#modalSave');
  await page.waitForFunction(() => document.getElementById('modalBackdrop').classList.contains('hidden'), null, { timeout: 8000 });
  await page.waitForFunction(
    n => document.querySelectorAll('#poBody tr').length >= n,
    poRowsBefore + 1, { timeout: 8000 });
  check('PO added via UI', (await page.locator('#poBody tr').first().textContent()).includes('UI-PO-2026-001'));

  // edit the PO
  await page.locator('#poBody tr').first().locator('button:has-text("Edit")').click();
  await page.waitForSelector('#modalBackdrop:not(.hidden)');
  await page.fill('#pDesc', 'PO from UI test edited');
  await page.click('#modalSave');
  await page.waitForFunction(() => document.getElementById('modalBackdrop').classList.contains('hidden'), null, { timeout: 8000 });
  await page.waitForFunction(
    () => document.querySelector('#poBody tr').textContent.includes('PO from UI test edited'), null, { timeout: 8000 });
  check('PO edited via UI', true);

  // delete the PO (accept confirm dialog)
  page.once('dialog', d => d.accept());
  await page.locator('#poBody tr').first().locator('button:has-text("Delete")').click();
  await page.waitForFunction(
    n => document.querySelectorAll('#poBody tr').length <= n,
    poRowsBefore, { timeout: 8000 });
  check('PO deleted via UI', true);

  // delete the contract
  page.once('dialog', d => d.accept());
  await page.locator('#contractsBody tr').first().locator('button:has-text("Delete")').click();
  await page.waitForFunction(
    n => document.querySelectorAll('#contractsBody tr').length <= n,
    cRowsBefore, { timeout: 8000 });
  check('contract deleted via UI', !(await page.locator('#contractsBody').textContent()).includes('UI-C-2026-001-EDIT'));

  // 4. employees tab: list + dropdown
  await page.click('#tabEmployees');
  await page.waitForSelector('#viewEmployees:not(.hidden)');
  const listCount = await page.locator('#employeeList .emp-item').count();
  check('left-side employee list shows all company employees', listCount === 3, String(listCount));

  // dropdown navigation: select Kwame -> employee info opens
  await page.selectOption('#employeeJump', { label: 'Kwame Mensah — Field Engineer' });
  await page.waitForSelector('#employeeDetail .detail-head', { timeout: 8000 });
  check('dropdown selection opens Employee Info',
    (await page.textContent('#employeeDetail .detail-head h2')).includes('Kwame Mensah'));
  check('employee list still visible after dropdown selection',
    (await page.locator('#employeeList .emp-item').count()) === 3);
  check('selected employee highlighted in list',
    (await page.locator('#employeeList .emp-item.active .nm').textContent()) === 'Kwame Mensah');

  // employee info content
  const detailText = await page.textContent('#employeeDetail');
  check('Employee Information section present', detailText.includes('Employee Information'));
  check('leave balance visible in Employee Info', detailText.includes('Leave Balance') && detailText.includes('Remaining'));
  check('Add Leave button present', await page.locator('button:has-text("+ Add Leave")').count() === 1);
  check('complaints section present', detailText.includes('Complaints'));
  check('Add Complaint button present', await page.locator('button:has-text("+ Add Complaint")').count() === 1);

  // 5. leave flow via UI
  const usedBefore = Number(await page.locator('.bc-used .num').textContent());
  await page.click('button:has-text("+ Add Leave")');
  await page.waitForSelector('#modalBackdrop:not(.hidden)');
  await page.fill('#lStart', '2026-04-01');
  await page.fill('#lEnd', '2026-04-03');
  await page.fill('#lReason', 'UI test leave');
  await page.click('#modalSave');
  await page.waitForFunction(() => document.getElementById('modalBackdrop').classList.contains('hidden'), null, { timeout: 8000 });
  await page.waitForFunction(
    v => Number(document.querySelector('.bc-used .num').textContent) >= v,
    usedBefore + 3, { timeout: 8000 });
  check('Add Leave adjusts balance in UI (used +' + 3 + ')', true);

  // leave record listed
  check('leave record appears in Leave Records', (await page.textContent('#employeeDetail')).includes('UI test leave'));

  // 6. HR ticket auto-created (leave) — check HR Tickets tab
  await page.click('#tabTickets');
  await page.waitForSelector('#viewTickets:not(.hidden)');
  const ticketText = await page.textContent('#ticketsBody');
  check('HR ticket auto-created for leave',
    ticketText.includes('leave_registration') && /recognize and register/i.test(ticketText));
  check('HR ticket indicates approved leave for balance adjustment',
    /approved/i.test(ticketText) && /balance adjustment/i.test(ticketText));

  // 7. complaints flow via UI
  await page.click('#tabEmployees');
  await page.selectOption('#employeeJump', { label: 'Grace Wachira — Accountant' });
  await page.waitForSelector('#employeeDetail .detail-head', { timeout: 8000 });
  check('dropdown switch to another employee opens their info',
    (await page.textContent('#employeeDetail .detail-head h2')).includes('Grace Wachira'));

  // back to list
  await page.click('.back-btn');
  await page.waitForFunction(() => !document.querySelector('#employeeDetail .detail-head'), null, { timeout: 8000 });
  check('Back to List clears detail', true);
  const listAfterBack = await page.locator('#employeeList .emp-item').count();
  check('Back to List restores employee list (not empty)', listAfterBack === 3, String(listAfterBack));
  check('no active selection after Back to List', (await page.locator('#employeeList .emp-item.active').count()) === 0);
  const jumpValue = await page.inputValue('#employeeJump');
  check('dropdown resets after Back to List', jumpValue === '');

  // add complaint for Grace via UI
  await page.locator('#employeeList .emp-item', { hasText: 'Grace Wachira' }).click();
  await page.waitForSelector('#employeeDetail .detail-head', { timeout: 8000 });
  await page.click('button:has-text("+ Add Complaint")');
  await page.waitForSelector('#modalBackdrop:not(.hidden)');
  await page.selectOption('#cType', 'quality');
  await page.selectOption('#cSev', 'high');
  await page.fill('#cDesc', 'UI test complaint');
  await page.click('#modalSave');
  await page.waitForFunction(() => document.getElementById('modalBackdrop').classList.contains('hidden'), null, { timeout: 8000 });
  await page.waitForFunction(
    () => document.querySelector('#employeeDetail').textContent.includes('UI test complaint'),
    null, { timeout: 8000 });
  check('complaint added and listed from Employee Info', true);

  // complaint count in list for Grace (seeded 1 + new 1 = 2 records shown in detail)
  const graceDetail = await page.textContent('#employeeDetail');
  check('complaints list shown in Employee Info', graceDetail.includes('UI test complaint') && graceDetail.includes('Delayed monthly reconciliation'));

  // 8. logout
  await page.click('.btn-logout');
  await page.waitForSelector('#loginView:not(.hidden)', { timeout: 8000 });
  check('logout returns to login', true);

  // 9. signup creates a company account and signs the client in
  await page.click('#authSwitchBtn');
  await page.waitForSelector('#signupForm:not(.hidden)');
  const suffix = Date.now();
  await page.fill('#signupName', 'UI Signup Client');
  await page.fill('#signupPosition', 'Operations Director');
  await page.fill('#signupCompany', 'UI Signup Company ' + suffix);
  await page.fill('#signupUser', 'uisignup' + suffix);
  await page.fill('#signupPass', 'securepass123');
  await page.fill('#signupConfirm', 'securepass123');
  await page.click('#signupBtn');
  await page.waitForSelector('#appView:not(.hidden)', { timeout: 8000 });
  check('client can sign up through UI', (await page.textContent('#profileName')).trim() === 'UI Signup Client');
  check('signup profile includes position and company',
    (await page.textContent('#profileRole')).includes('Operations Director') &&
    (await page.textContent('#profileRole')).includes('UI Signup Company ' + suffix));
  await page.click('#tabEmployees');
  check('new company employee list is isolated and empty',
    (await page.locator('#employeeList .emp-item').count()) === 0 &&
    (await page.textContent('#employeeList')).includes('No employees found'));

  console.log('\n========================');
  console.log('UI PASSED: ' + passed + '   FAILED: ' + failed);
  console.log('========================');
  await browser.close();
  if (failed > 0) process.exit(1);
})().catch(err => {
  console.error('UI test crashed:', err);
  process.exit(1);
});
