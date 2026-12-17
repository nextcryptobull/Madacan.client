# Employee Pictures Integration — HRWorkspace → Client Repository

## Investigation Summary

This document records the findings of the investigation into adding employee
pictures from the HRWorkspace application to the Madacan Client repository.

---

## 1. HRWorkspace API — Employee Data Endpoints

HRWorkspace is a **custom internal application** (repo: `nextcryptobull/HRWorkspace`),
not a public SaaS product, so there is no published external API documentation.
The integration contract is defined in code on both sides.

**Endpoint used by the Client repository:**
```
GET {HRWORKSPACE_URL}/api/integrations/hr
```

This endpoint returns a JSON feed of employees in the shape:
```json
{
  "data": {
    "employees": [
      {
        "id": "...",
        "matricule": "...",
        "nom": "...",
        "prenoms": "...",
        "poste": "...",
        "department": "...",
        "clientDepartment": "...",
        "badgeNumber": "...",
        "poNumber": "...",
        "archived": false,
        "photoUrl": "https://..." | null,
        "photo_url": "https://..." | null
      }
    ]
  }
}
```

The Client pulls this feed in `src/sync-employees.js` via `pullHrEmployees()`.

---

## 2. Where HRWorkspace actually stores employee photos

Employee-form uploads and webcam captures do **not** write the employee photo
into the `Employee.photoUrl` column. They call:

```
POST /api/employees/{id}/documents
multipart fields: file, type=photo
```

The route `src/app/api/employees/[id]/documents/route.ts` uploads the bytes
through `src/lib/cloudinary.ts` when Cloudinary is configured, then creates a
`Document` row containing `type='photo'`, `filePath`,
`cloudinaryUrl`, and `cloudinaryPublicId`.

HRWorkspace derives `employee.photoUrl` in `src/lib/turso-direct.ts` from
the latest non-deleted `Document` row of type `photo`, preferring
`cloudinaryUrl` and falling back to `filePath`. The `Employee.photoUrl`
column is only a legacy fallback; it is not populated by this employee
document-upload flow.

The integration feed must therefore read the latest photo `Document` row,
not only select `Employee.photoUrl`. It must also turn local `/uploads/...`
paths into absolute URLs on the HRWorkspace host before sending them to the
client portal.

---

## 3. Authentication Requirements & Data Access Permissions

**Authentication mechanism: shared integration secret (header-based)**

The Client → HRWorkspace call authenticates using a shared secret passed in
the `x-integration-secret` HTTP header:

```js
// src/sync-employees.js
response = await fetch(`${baseUrl}/api/integrations/hr`, {
  headers: { 'x-integration-secret': secret },
  signal: AbortSignal.timeout(15000),
});
```

**Required environment variables (Client side):**
| Variable | Purpose |
|---|---|
| `HRWORKSPACE_URL` | Base URL of the HRWorkspace deployment |
| `CLIENT_INTEGRATION_SECRET` | Shared secret sent in `x-integration-secret` header |

**Failure modes handled:**
- HTTP 401 / 503 → secret rejected or integration not configured
- Timeout (15s) → HRWorkspace unreachable
- Non-JSON response → invalid feed

**Access scoping:** Employees only enter the Client view when their HR-assigned
`poNumber` matches one of the Client company's purchase orders. This is a
business-rule filter, not just auth — it ensures a client only sees employees
staffed on their own POs.

---

## 4. Client Repository Structure for Storing Employee Pictures

**Database schema (`src/db.js`):**

The `employees` table now includes a `photo_url` column:
```sql
CREATE TABLE IF NOT EXISTS employees (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  company_id INTEGER NOT NULL,
  full_name TEXT NOT NULL,
  position TEXT NOT NULL DEFAULT '',
  department TEXT NOT NULL DEFAULT '',
  client_department TEXT NOT NULL DEFAULT '',
  matricule TEXT NOT NULL DEFAULT '',
  badge_number TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active',
  hr_employee_id TEXT,
  photo_url TEXT,                              -- ← NEW
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
```

**Sync logic (`src/sync-employees.js`):**
- On INSERT: `photo_url` is stored from the HR feed
- On UPDATE: `photo_url` is refreshed on every sync
- On stale PO link: the employee row is deleted (photo goes with it)

**Dashboard UI (`public/dashboard.html`):**
- Employee Directory table now has a "Photo" column
- CSS classes `.employee-photo` (rounded image) and
  `.employee-photo-placeholder` (fallback avatar) are defined
- Photos render at 40×40px with `object-fit: cover`

**Storage approach:** HRWorkspace uploads image bytes to Cloudinary when
`CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET`
are configured. The resulting secure URL is stored in the HRWorkspace
`Document` row. Madacan.client stores only that URL in `employees.photo_url`;
it does not need Cloudinary credentials or a second copy of the image.

---

## 5. Data Privacy Compliance Assessment

Transferring employee images between systems raises privacy considerations.
Key points for this integration:

### What is transferred
- A **URL string** pointing to the employee photo — not the image bytes
- The URL is only stored for employees already linked to a client PO
  (business-rule filter limits exposure)

### Compliance considerations

| Concern | Status | Notes |
|---|---|---|
| **Lawful basis** | ⚠️ Verify | Employment contract / legitimate interest likely covers internal HR use, but client-facing display should be confirmed with the employee's consent or contract terms |
| **Data minimization** | ✅ Good | Only employees on the client's POs are visible; only the URL (not bytes) is stored |
| **Purpose limitation** | ⚠️ Verify | Photos are used for directory identification — confirm this matches the purpose for which the photo was originally collected |
| **Retention** | ✅ Handled | When the PO link is removed, the employee row (including `photo_url`) is deleted from the Client DB |
| **Access control** | ✅ Good | Client users are company-scoped; only their own PO-linked employees are visible |
| **Cross-border transfer** | ⚠️ Verify | If HRWorkspace and Client are in different jurisdictions, confirm transfer legality |
| **Right to erasure** | ✅ Partial | Deleting from HRWorkspace removes the source; Client sync will drop the row on next pull. However, the URL may remain cached in CDN/browser |

### Recommendations
1. **Obtain explicit consent** from employees before displaying their photo to
   external clients, or add a per-employee "photo visible to clients" flag in
   HRWorkspace.
2. **Audit logging**: log when client users view the employee directory.
3. **CDN/cache TTL**: ensure the photo URL has a short cache TTL so deletions
   propagate quickly.
4. **Review with DPO/legal**: this assessment is technical; a formal privacy
   impact assessment should be conducted by the data protection officer.

---

## Conclusion

The integration is **technically complete**:
- ✅ HRWorkspace exposes `photoUrl` in the employee feed
- ✅ Client DB schema stores `photo_url`
- ✅ Sync logic transfers the URL
- ✅ Dashboard UI renders the photo

The **privacy/compliance review** is the remaining gate before production use —
this requires a business/legal decision, not a code change.
