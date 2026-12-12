# Madacan Client

Company client portal for Madacan HR services: authenticated clients manage
their own company's contracts, purchase orders, employees, leave and complaints.

## Features

- **Authentication for company clients** — signup and login with
  username/password (scrypt-hashed), session tokens, and a client profile showing
  **full name, position and company**. Signup creates a separate company workspace.
- **Strict data isolation** — every query is scoped by `company_id`; a client
  can only see and modify data belonging to their own company.
- **Editable contracts** — clients can add, edit and delete contracts.
- **Editable purchase orders** — clients can add, edit and delete POs
  (each PO belongs to one of their contracts).
- **Employee information** — for every employee: employee information,
  leave balance, an **Add Leave** button, the complaints list and an
  **Add Complaint** button.
- **Leave functionality** — adding leave records it as *approved*, adjusts the
  employee's leave balance immediately, and **automatically creates an HR
  ticket** asking HR to recognize and register the approved leave for balance
  adjustment.
- **Employee selection & navigation** — an employee dropdown opens the
  selected employee's Employee Info; a **Back to List** button returns to the
  list and always restores the left-side employee list.

## Demo accounts

| Username | Password   | Full name     | Position              | Company             |
| -------- | ---------- | ------------- | --------------------- | ------------------- |
| client1  | client123  | Amira Hassan  | Operations Manager    | Madacan Group       |
| client2  | client123  | Daniel Okafor | Procurement Lead      | Acme Industries      |
| client3  | client123  | Sofia Reyes   | HR Business Partner   | Northwind Logistics  |

## Getting started

```bash
npm install
npm start        # http://localhost:3000
```

Without Turso credentials the app uses a local SQLite file (`data/madacan-client.db`)
and seeds it automatically on first start.

## Environment variables

Copy `.env.example` to `.env`:

```
PORT=3000
# Optional – remote Turso database (falls back to a local SQLite file)
TURSO_DATABASE_URL=libsql://your-database-name
TURSO_AUTH_TOKEN=your-auth-token-here
# Shared with HRWorkspace for automatic leave entitlement updates
HR_LEAVE_SYNC_SECRET=change-me-to-a-long-random-string
```

## Tests

With the server running on port 3000 and a fresh local database:

```bash
npm run test:api
npx playwright install chromium
npm run test:ui
```

Set `CHROMIUM_PATH` to use an existing Chromium binary and `BASE_URL` to test a
non-default server URL.

## API

All data endpoints require `Authorization: Bearer <token>` and only return the
client's own company data.

### Auth
- `POST /api/auth/signup` — `{ username, password, full_name, position, company }` → 201 + token + profile
- `POST /api/auth/login` — `{ username, password }` → token + profile
- `GET  /api/auth/me` — current profile (full name, position, company)
- `POST /api/auth/logout`

### Dashboard
- `GET /api/dashboard` — employees, contracts, POs and HR tickets in one call

### Employees
- `GET  /api/employees` — list for the client's company
- `GET  /api/employees/:id` — employee info + leave balance + complaints + leave records

### Contracts (full CRUD)
- `GET    /api/contracts`
- `POST   /api/contracts` — `{ contract_number, contract_type, client_name, employee_id, start_date, end_date, value_amount, currency, status, notes }`
- `PUT    /api/contracts/:id`
- `DELETE /api/contracts/:id` (deletes the contract's POs too)

### Purchase orders (full CRUD)
- `GET    /api/purchase-orders`
- `POST   /api/purchase-orders` — `{ contract_id, po_number, description, amount, currency, order_date, status }`
- `PUT    /api/purchase-orders/:id`
- `DELETE /api/purchase-orders/:id`

### Leave
- Entitlement defaults to **0** until HRWorkspace supplies a monthly balance. The
  most recent month explicitly entered by HR becomes the entitlement automatically;
  the client displays that source month and keeps `used_days` unchanged.
- `POST /api/integrations/hr/leave-entitlement` — server-to-server endpoint secured
  with `Authorization: Bearer $HR_LEAVE_SYNC_SECRET`. HRWorkspace calls this endpoint
  after a monthly balance is saved. HRWorkspace scopes matching to its configured
  `MADACAN_CLIENT_COMPANY_NAME`; initial employee matching uses unique email or
  full name, and subsequent updates use the stored HR employee ID.
- `GET  /api/employees/:id/leaves` — leave records + current balance
- `POST /api/employees/:id/leaves` — `{ leave_type, start_date, end_date, days?, reason? }`
  Creates the leave as **approved**, increases `used_days`, and opens an HR
  ticket titled *"Leave approved – recognize and register for balance adjustment"*.

### Complaints
- `GET  /api/employees/:id/complaints`
- `POST /api/employees/:id/complaints` — `{ complaint_type, description, severity }`

### HR tickets
- `GET    /api/hr/tickets`
- `PATCH  /api/hr/tickets/:id` — `{ status }` (e.g. close a ticket)
- `DELETE /api/hr/tickets/:id`

### Diagnostics
- `GET /health`, `GET /api/status`, `GET /api/db-status`

## Data model

companies, client_users, client_sessions, employees, contracts,
purchase_orders, leave_balances, leaves, complaints, hr_tickets — all
company-owned rows carry `company_id` for isolation.

Data from previous versions of this app (`Employee`, `JobOffer`,
`purchase_orders` legacy tables) is adopted into *Madacan Group* on startup.

## Ticket flow for leave

1. Client opens an employee → **+ Add Leave** → submits.
2. Leave is stored with status `approved`; the employee's `used_days` rises.
3. An HR ticket of type `leave_registration` is created automatically:
   *"Leave approved – recognize and register for balance adjustment"*.
4. HR sees the ticket in the HR Tickets tab, registers it and closes it.

## License

MIT
