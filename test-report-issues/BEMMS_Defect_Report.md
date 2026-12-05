# BEMMS — Defect Report and Recommendations

- **Prepared for:** BEMMS development team
- **Tested build:** https://omerabdaslam--bemms-serve.us-east.modal.run (live Modal deployment)
- **Test date:** 2026-11-29
- **Scope:** 42 functional tests, a role-access matrix, 14 end-to-end integration steps, report/export checks

---

## 1. Summary

The application is usable end to end: a fault can be reported by QR scan or device search, triaged, put on parts hold, resolved with an electronic signature, closed and reopened, with device status and history updating at each step. The main problems are **authorization**, a few **unfinished modules**, and **reports that disagree with the data**.

| Result | Count |
|---|---|
| Functional tests passed | 27 |
| Functional tests failed | 14 |
| Not run (needs a phone + printed label) | 1 |
| Issues logged | 22 (2 Critical, 3 High, 11 Medium, 6 Low) |

**Fix these first, in this order:**

| # | Issue | What is broken | Route |
|---|---|---|---|
| 1 | ISS-01 | Any signed-in user opens user administration and can add/edit accounts | `/admin/users` |
| 2 | ISS-02 | Any role sees every department's devices, purchase cost, and Add Device | `/devices`, `/devices/{id}` |
| 3 | ISS-11 | "New Plan" → 404, so preventive maintenance can never be planned | `/maintenance/plans/new` |
| 4 | ISS-03 | Duplicate asset numbers accepted — two devices share `HOSP-ICU-002` | `/devices/new` |
| 5 | ISS-22 | No "In triage" / "Waiting for requester" state; clarification changes nothing | `/tickets/{id}` |
| 6 | ISS-14, ISS-15, ISS-16 | Reports undercount tickets, PM compliance 0% vs 100% on dashboard, cost/workload always zero | `/reports/*` |

## 2. How to reproduce

Test accounts (password `admin123` unless noted): `admin` (SYS ADMIN), `engineer` (BIOMED_ENG), `laboratory` / `radiology` / `emergency` (dept managers), `qa_nurse` / `qa.nurse@bemms.local` / `Test1234!` (STAFF, ICU).

Data used: seeded Singa Hospital, 7 departments, 32 devices, plus test records created during the pass — `QA-TEST-001` (QA Ventilator Test Unit), `DEV-2026-SFFZMQ` (the duplicate-asset device), `QA Test Department` (`QAT`), tickets `TCK-202611-07223` and `TCK-202611-89365`.

Screenshots are named after the test or issue (`ISS-01_*.jpeg`, `TC-21_*.jpeg`, …) and are in the `screenshots/` folder of this package (the exported CSV evidence is in `logs/`). Every issue below lists the files that show it; the file names match exactly.

## 3. Recommendations (systemic, beyond the individual bugs)

1. **Put authorization in one place.** ISS-01, ISS-02, ISS-07 and ISS-18 are the same root cause: the check is done by hiding a link, not by guarding the route. A small middleware or a per-route guard that maps `route → required permission` would close all four. Return **403**, not a generic error page or HTTP 500.
2. **Apply department scope in the query layer**, not in the component. Right now the list is filtered in the UI while the detail route and the API serve any record. Scope every read (`devices`, `tickets`, `reports`, `scan`) by the caller's department/hospital.
3. **Let the database enforce uniqueness.** Asset number and serial number should have unique indexes; the form should then show "Asset number already used by HOSP-ICU-002" instead of creating a second record (ISS-03).
4. **Finish the ticket state machine or change the spec.** Chapter 5 expects New → In triage → In progress → Waiting for parts → Waiting for requester → Resolved → Closed. The app has no triage/requester states (ISS-22), so clarification requests are invisible to the ward. Either add the two states with their transitions, or update the documented expected results.
5. **One query per metric.** ISS-14, ISS-15 and ISS-16 all come from reports computing their own numbers with different filters than the dashboard/list pages. Reuse one aggregate service and join department names instead of printing UUIDs (ISS-13).
6. **Close the device lifecycle.** There is no archive, delete or decommission path (ISS-12), so records can never leave the inventory and test records cannot be cleaned up. Add a `DECOMMISSIONED` status plus an archive action that keeps history.
7. **Seed data should reference real records.** The three PM plans point at assets that do not exist (ISS-17); fix the seed so a demo can be followed end to end.
8. **Pick one responsive strategy.** The pages ship a desktop form and a mobile form at the same time (duplicate `id`s, one hidden at 0×0) and the layout collapses below ~800 px (ISS-04, ISS-19, ISS-21). Render one form and hide it with CSS, and give the page header/action row `flex-wrap` so titles and buttons stop overlapping.
9. **Add a cheap regression test for the security rows.** A table of `role × route → expected 200/403` run against the API would have caught ISS-01/02/07/18 and takes little effort to maintain.

## 4. Retest checklist after fixes

- [ ] Sign in as `qa_nurse` and `engineer`: `/admin/users`, `/admin/roles`, `/admin/audit-logs`, `/admin` → 403 page, no data (ISS-01, ISS-07).
- [ ] As `qa_nurse`: `/devices` lists only ICU; another department's device URL → 403; no Add Device button (ISS-02).
- [ ] `/devices/new` with asset `HOSP-ICU-002` → refused with a field-level message (ISS-03).
- [ ] Create a PM plan, see it Active, and confirm a work order/occurrence appears with a due date (ISS-11, ISS-17).
- [ ] Ticket: triage → status "In triage"; request clarification → "Waiting for requester"; ward reply → back to "In triage" (ISS-22).
- [ ] Reports: ticket total equals `/tickets`; PM compliance matches the dashboard; cost shows the recorded part; group column shows department names (ISS-13…ISS-16).
- [ ] A DEPT MGR export returns 403 and the Reports entry is hidden for roles without `REPORTS:VIEW` (ISS-18).
- [ ] Archive a device that has tickets: it leaves the active list, its history is still readable (ISS-12).
- [ ] At 800 px wide: device detail, ticket detail and maintenance tabs are readable, no overlapping buttons, no duplicate form IDs (ISS-04, ISS-19, ISS-21).
- [ ] Transfer a device and confirm the room field is saved and appears in the history (ISS-10).

---

# Detailed issues

Severity: **Critical** = security / data integrity, **High** = core feature broken, **Medium** = wrong behaviour or blocked workflow, **Low** = cosmetic / inconsistent text.

Status column is for the dev: `OPEN` until fixed, then `FIXED (commit)`.

---

## ISS-01 — Any signed-in user can open Administration → Users and manage accounts

| | |
|---|---|
| Severity | **Critical** (broken access control) |
| Route | `/admin/users` |
| Status | FIXED (code verified; ready for staging retest) |

**Steps**
1. Sign in as `qa_nurse` (STAFF, ICU), `engineer` (BIOMED_ENG) or `laboratory` (STAFF, Clinical Lab).
2. Navigate to `/admin/users` (or click Administration in the sidebar if shown).
3. The full User Governance page loads: all 8 accounts with names, emails, roles, facility, last login, plus **Add User**, **View user details** and **Edit user profile** for every account.

**Expected** — access denied (redirect to dashboard or a 403 page). A clinical staff or biomedical engineer must never see user administration.

**Actual** — full user list and edit links render for **all three non-admin roles tested**. `/admin` itself returns a 500 error page for those roles, and `/admin/roles` + `/admin/audit-logs` also 500, so the guard is inconsistent: `/admin/users` is the one that leaks.

**Evidence** — `screenshots/ISS-01_staff-user-admin.jpeg`, `screenshots/ISS-01_engineer-admin-users.jpeg`

**Fix hint** — enforce the role check server-side in the `/admin/*` layout or middleware (e.g. allow only SYS_ADMIN / ORG_ADMIN / HOSP_ADMIN), not just by hiding the sidebar link. Verify with `qa_nurse`, `engineer`, `laboratory` and `emergency`.

---

## ISS-02 — STAFF user sees every department's devices and an Add Device button

| | |
|---|---|
| Severity | **Critical** (data scope + write access) |
| Routes | `/devices`, `/devices/{id}`, `/devices/new` |
| Status | FIXED (code verified; ready for staging retest) |

**Steps**
1. Sign in as `qa_nurse` (STAFF, ICU).
2. Open `/devices`. The list contains devices from Emergency, OR, Radiology, Laboratory and Pediatrics — e.g. `HOSP-EM-001`, `HOSP-OR-002`, `HOSP-RAD-001` — plus an **Add Device** button.
3. Open `/devices/{em-device-id}` directly. The Emergency defibrillator profile loads with "Report a Problem" and "QR Code" actions.

**Expected** — only ICU devices, no Add Device action, no access to other departments' device profiles.

**Actual** — whole hospital inventory visible, cross-department profiles open, Add Device offered.

**Evidence** — `screenshots/ISS-02_staff-sees-all-devices.jpeg`, `screenshots/ISS-02_staff-opens-EM-device.jpeg`

**Fix hint** — apply the user's `departmentId` scope in the device query (server-side) and guard `/devices/new` by role. The dashboard already scopes correctly ("My Department · ICU"), so the filter exists but is not applied on `/devices`.

---

## ISS-03 — Duplicate asset number accepted when registering a device

| | |
|---|---|
| Severity | **High** (breaks device identification / QR lookup) |
| Route | `/devices/new` |
| Status | FIXED (code verified; ready for staging retest) |

**Steps**
1. Sign in as `admin` → Devices → **Add Device**.
2. Name `QA Test Infusion Pump`, Asset # `HOSP-ICU-002` (already used by Patient Monitor IntelliVue), Hospital Singa, Department ICU.
3. Save.

**Expected** — save refused with a validation message; no record created.

**Actual** — "Device registered successfully!", new device `DEV-2026-SFFZMQ` created with asset `HOSP-ICU-002`. Two devices now share one asset number, and `/scan` accepts asset numbers, so the scan lookup is ambiguous.

**Evidence** — `screenshots/TC-08_duplicate-asset-accepted.jpeg`, `screenshots/TC-08_duplicate-visible-in-list.jpeg`

**Fix hint** — unique index on `assetNumber` per hospital + a server-side pre-check with a friendly message. Also check serial number if it is meant to be unique.

---

## ISS-04 — Device detail and Administration pages collapse at narrow widths

| | |
|---|---|
| Severity | **High** (pages unusable on small laptops / split screen) |
| Routes | `/devices/{id}`, `/admin/*` |
| Status | FIXED (code verified; ready for staging retest) |

**Steps**
1. Use a window ≤ 800 px wide (or a 1366 px laptop at 150 % zoom).
2. Open any device profile, or Administration → Users.

**Expected** — name and content readable, action buttons inside the viewport.

**Actual** — the device name renders one character per line in a ~30 px column; header actions (Edit, Transfer Device, Change Device Status) overflow off-screen and cannot be clicked; admin page titles collapse the same way. `body.scrollWidth` is 785 px while the viewport is 800 px, so the grid is over-constrained.

**Evidence** — `screenshots/DEFECT_device-detail-layout-collapsed.jpeg`, `screenshots/ISS-04_admin-layout-collapsed.jpeg`

**Fix hint** — the page header grid needs `minmax(0,1fr)` / `min-w-0` on the title cell so the text column can shrink without collapsing, and the action row should wrap. Test at 768 / 1024 / 1366 px.

---

## ISS-05 — Status filter from the dashboard is ignored

| | |
|---|---|
| Severity | **Medium** |
| Route | `/devices?status=out_of_service` |
| Status | FIXED (code verified; ready for staging retest) |

**Steps**
1. As `admin`, open `/devices?status=out_of_service` (this is the link behind the "Out of Service" dashboard card, which shows 0).

**Expected** — empty list (0 devices out of service), or at least only out-of-service devices.

**Actual** — all 30+ devices are listed; the query parameter has no effect. There is also no department/status filter control on the page.

**Evidence** — `screenshots/TC-09_status-filter-ignored.jpeg`

**Fix hint** — read `searchParams.status` and filter server-side; the same param is used by the dashboard card, so fixing it also fixes the drill-down.

---

## ISS-06 — Newly created user cannot sign in with the username

| | |
|---|---|
| Severity | **Medium** |
| Routes | `/admin/users` → Add User, `/login` |
| Status | FIXED (code verified; ready for staging retest) |

**Steps**
1. As `admin`: Add User → Staff, Full Name `QA Test Nurse`, email `qa.nurse@bemms.local`, username `qa_nurse`, password `Test1234!`, ICU.
2. Sign out. Sign in with `qa_nurse` / `Test1234!`.

**Expected** — sign-in succeeds (the login form says "Username or Email", and the create form asks for "Username / Employee ID").

**Actual** — "Invalid username, email, or password." Signing in with `qa.nurse@bemms.local` / `Test1234!` works, so the account and password are fine; the username is either not stored or not used by the login lookup.

**Evidence** — `screenshots/ISS-06_username-login-failed.jpeg`

**Fix hint** — store the `username` field on create and include it in the auth lookup (`OR username = $1 OR email = $1`). Seeded accounts log in by username, so the login query is fine — the create path is dropping the value.

---

## ISS-07 — `/admin` shows a generic error page for a non-admin instead of a denial

| | |
|---|---|
| Severity | **Medium** |
| Route | `/admin` |
| Status | FIXED (code verified; ready for staging retest) |

**Steps**
1. Sign in as `qa_nurse` (STAFF) and open `/admin`.

**Expected** — clean "not authorized" message or redirect to the dashboard.

**Actual** — "Something went wrong — An unexpected error occurred. Our engineering team has been notified. Error ID: 1902161895". Looks like a crash, and the same role can still open `/admin/users` (ISS-01), so the guard is inconsistent.

**Evidence** — `screenshots/ISS-07_admin-generic-error.jpeg`

**Fix hint** — return/raise a typed `ForbiddenError` and render a 403 page; add the same guard to every `/admin/*` route.

---

## ISS-08 — QR page says "No active QR label" while a label exists

| | |
|---|---|
| Severity | **Low** (confusing, not blocking) |
| Route | `/devices/{id}/qr` |
| Status | FIXED (code verified; ready for staging retest) |

**Steps**
1. As `admin`, open a device that already shows a QR on its profile (`HOSP-ICU-002`).
2. Open the QR page.

**Expected** — the active label is displayed.

**Actual** — "No active QR label for this device" with a **Generate QR Label** button; clicking it warns "Are you sure you want to regenerate this QR label? The previous QR code will be revoked." Contradictory state, and a user can revoke a printed label by accident.

**Evidence** — `screenshots/TC-12_qr-page-before.jpeg`

**Fix hint** — load the existing active label on mount; only show Generate when none is active.

---

## ISS-09 — Signed-out QR scan redirects to login (design check)

| | |
|---|---|
| Severity | **Medium** (depends on intended design) |
| Route | `/scan/{qrRef}` |
| Status | FIXED (redirect to `/login?callbackUrl=/scan/{ref}`; scope-checked after login) |

**Steps**
1. Sign out. Open `/scan/dv_pY8LPFPFZk` (a valid label).

**Expected per test plan (TC-15)** — a public safety page: device name, asset tag, availability, and a prompt to sign in.

**Actual** — redirected to `/login`; the QR reference is lost, so after signing in the user is not taken to the device.

**Evidence** — `screenshots/TC-15_signed-out-scan-redirects-login.jpeg`

**Fix hint** — if the public page is intended, exclude `/scan/*` from the auth middleware. If not, keep the redirect but preserve `callbackUrl=/scan/{ref}` (it is currently dropped).

---

## ISS-10 — Transfer Device drops the Location field

| | |
|---|---|
| Severity | **Medium** |
| Route | `/devices/{id}` → Transfer Device |
| Status | FIXED (code verified; ready for staging retest) |

**Steps**
1. As `admin`, open `QA Ventilator Test Unit` (`QA-TEST-001`), click **Transfer Device**.
2. Choose Singa Hospital → Intensive Care Unit (ICU), Location `QA Bay 3`, Reason `Department Change`, Confirm.

**Expected** — department and room both update; the history entry shows the new room.

**Actual** — "Device transferred successfully", department updates, but Location / Room still shows the old `QA Bay 2`. The history entry records the department and note only, no location. The typed value is kept in the form state (re-opening the dialog shows `QA Bay 3`), so it is captured by the UI and discarded on submit.

**Evidence** — `screenshots/TC-10_transfer-dialog.jpeg`, `screenshots/TC-10_transfer-success.jpeg`, `screenshots/TC-10_transfer-history.jpeg`

**Fix hint** — include the location field in the transfer payload and persist it to the device + the `location_transfer_history` row.

---

## ISS-11 — "New Plan" is a 404, so preventive maintenance can never be planned

| | |
|---|---|
| Severity | **High** (core PM module unusable) |
| Route | `/maintenance/plans` → New Plan → `/maintenance/plans/new` |
| Status | FIXED (code verified; ready for staging retest) |

**Steps**
1. As `admin`, open Maintenance → PM Plans.
2. Click **New Plan**.

**Expected** — a create-plan form (device, frequency, lead time, assignee).

**Actual** — `404 Page Not Found`. Because no plan can be created, the PM Compliance report is always `0 scheduled / 0.0%` and Work Orders is always empty (TC-29, TC-30, TC-38).

**Evidence** — `screenshots/TC-29_pm-plans-list.jpeg`, `screenshots/TC-29_new-plan-404.jpeg`, `screenshots/TC-38_pm-compliance-0.jpeg`

**Fix hint** — the route file for `/maintenance/plans/new` is missing or not exported; add it and wire it to the same create endpoint the "New Plan" button expects.

---

## ISS-12 — Devices can never be archived, deleted or decommissioned

| | |
|---|---|
| Severity | **Medium** (lifecycle gap + test data cannot be removed) |
| Route | `/devices`, `/devices/{id}` |
| Status | FIXED (code verified; ready for staging retest) |

**Steps**
1. As `admin`, open the device list and any device profile.
2. Look for delete/archive: only **Edit**, **Transfer Device**, **Change Device Status** exist. The status list is Operational, Operational (restricted), Under Maintenance, Waiting for Parts, Pending Installation, Out of Service, In Storage — no retired/decommissioned state.

**Expected** — an archive/decommission action that keeps history (TC-11) and blocks hard deletion when history exists (TC-35).

**Actual** — no such action. Test records (`QA-TEST-001`, duplicate-asset `DEV-2026-SFFZMQ`, `QA Test Department`) cannot be cleaned up through the UI.

**Evidence** — `screenshots/ISS-02_staff-all-devices-add.jpeg`

**Fix hint** — add a `DECOMMISSIONED` lifecycle status + an archive action guarded by role; keep the audit trail and exclude archived devices from the active inventory report.

---

## ISS-13 — Inventory report and CSV print raw department UUIDs

| | |
|---|---|
| Severity | **Medium** |
| Route | `/reports/inventory`, `/api/reports/export?type=inventory` |
| Status | FIXED (code verified; ready for staging retest) |

**Steps**
1. As `admin`, open Reports → Inventory Report (groupBy: department).
2. Read the Group column or export the CSV.

**Expected** — "Intensive Care Unit (ICU)", "Emergency Department", …

**Actual** — `838f538f-4ecf-4a93-ad73-8be7b814f7b6`, `7df746a8-…`, etc. The CSV has the same UUIDs in the `Group` column.

**Evidence** — `screenshots/TC-36_inventory-report.jpeg`, `logs/TC-40_inventory-export.csv`

**Fix hint** — join the department name in the report query (the same join the departments page already uses) and use it as the group label.

---

## ISS-14 — Ticket performance report undercounts tickets

| | |
|---|---|
| Severity | **Medium** |
| Route | `/reports/tickets` |
| Status | FIXED (code verified; ready for staging retest) |

**Steps**
1. Create three open tickets (two via the UI, one seeded/reopened).
2. Open Reports → Ticket Performance, range 10/29–11/28.

**Expected** — 3 total, 3 open.

**Actual** — "TOTAL TICKETS 2 / OPEN 2 / RESOLVED 0" while `/tickets` lists 3 open tickets (TCK-202611-07223, TCK-202611-89365, TCK-202610-72980). The reopened ticket is the likely one being dropped.

**Evidence** — `screenshots/TC-37_ticket-report.jpeg`

**Fix hint** — check the status filter in the aggregate query; a reopened ticket may still carry a `closedAt`/`resolvedAt` value that the report treats as resolved.

---

## ISS-15 — PM compliance disagrees between dashboard and report

| | |
|---|---|
| Severity | **Medium** |
| Route | `/dashboard` vs `/reports/maintenance` |
| Status | FIXED (code verified; ready for staging retest) |

**Steps**
1. As `admin`, read the dashboard "PM Compliance" card → **100%**.
2. Open Reports → PM Compliance → **TOTAL SCHEDULED 0, COMPLIANCE RATE 0.0%**.

**Expected** — one definition. With zero scheduled tasks the dashboard should show "—" or 0%, not 100%.

**Actual** — 100% on the dashboard, 0% in the report. Three PM plans exist with next-due dates (one overdue).

**Evidence** — `screenshots/TC-38_pm-compliance-0.jpeg`

**Fix hint** — compute the dashboard value from the same query as the report; treat `scheduled = 0` as not-applicable instead of 100%.

---

## ISS-16 — Cost and workload reports are always empty

| | |
|---|---|
| Severity | **Medium** |
| Route | `/reports/costs`, `/reports/workload` |
| Status | FIXED (code verified; ready for staging retest) |

**Steps**
1. Complete a repair with a recorded spare part (`QA-PART-001 power supply board`) and a signature.
2. Open Reports → Maintenance Costs (90 days) and Engineer Workload (all time).

**Expected** — at least the part cost/labour for the resolved repair and one engineer with assigned tasks.

**Actual** — `$0.00` for total/parts/vendor/labour; workload `0 engineers / 0 tasks assigned / 0 completed`. Neither report reads the ticket/part data that the resolution flow stores.

**Evidence** — `screenshots/TC-39_cost-report-zero.jpeg`

**Fix hint** — the cost report needs a cost field on parts/labour (the resolution dialog collects a part name but no price); the workload report should count helpdesk tickets as well as maintenance tasks, or the UI should say it only covers PM tasks.

---

## ISS-17 — Seeded PM plans reference devices that are not in the inventory

| | |
|---|---|
| Severity | **Low** (demo data) |
| Route | `/maintenance/plans` |
| Status | FIXED (code verified; ready for staging retest) |

**Steps** — Open Maintenance → PM Plans. Plans list `Zoll R Series Defibrillator (ASSET-2024-001)`, `Mindray A7 (ASSET-2024-042)`, `Alaris 8100 (ASSET-2024-108)` with owners "Alex Taylor", "Sarah Jenkins", "David Chen" — none exist in `/devices` or `/team`.

**Expected** — plans attached to real inventory records (HOSP-ICU-001 …) so a due plan can open a work order for an actual device.

**Actual** — orphan references; nothing links to a device profile, and no task can be generated.

**Evidence** — `screenshots/TC-29_pm-plans-list.jpeg`

---

## ISS-18 — Permission denial returns HTTP 500 and the Reports page still renders

| | |
|---|---|
| Severity | **Low** |
| Route | `/api/reports/export`, `/reports` |
| Status | FIXED (code verified; ready for staging retest) |

**Steps**
1. Sign in as `emergency` (DEPT MGR).
2. Open `/reports` — the full hub renders.
3. Request `/api/reports/export?type=inventory`.

**Expected** — 403 with a clear message; the Reports nav/cards hidden for roles without `REPORTS:VIEW`.

**Actual** — page renders normally; the API answers `500 {"error":"Missing permission: REPORTS:VIEW"}`. A 500 is logged as a server fault and hides the real cause.

**Evidence** — `screenshots/TC-42_dept-mgr-reports-page.jpeg`

**Fix hint** — throw a typed `ForbiddenError` (403) and hide the Reports entry when the permission is absent.

---

## ISS-19 — Duplicate hidden triage form can be submitted and saves defaults

| | |
|---|---|
| Severity | **Low** |
| Route | `/tickets/{id}` |
| Status | FIXED (code verified; ready for staging retest) |

**Steps**
1. As `engineer`, open an untriaged ticket.
2. Inspect the DOM: two identical `Complete Triage & Save` forms exist (one 0×0 hidden), with duplicate IDs (`priorityCode`, `selectedMaintenanceType`, …).
3. Submitting the hidden one reports "Triage saved — assign an engineer to start work" but writes P3/defaults.

**Expected** — one form per breakpoint (CSS-hidden), no duplicate IDs.

**Actual** — two live forms; the hidden copy is a second submit path. Also makes automated testing ambiguous.

**Evidence** — `screenshots/TC-21_triage-form.jpeg`

**Fix hint** — render one form and hide it with CSS, or key the two layouts so only the visible one mounts.

---

## ISS-20 — PM checklists are "coming soon"

| | |
|---|---|
| Severity | **Low** (feature not shipped) |
| Route | `/maintenance/checklists` |
| Status | FIXED (code verified; ready for staging retest) |

**Steps** — Open Maintenance → Checklists. The page says "Checklist template management coming soon" with a disabled Create Template.

**Expected** — a checklist template editor and a pass/fail checklist on the work order, with sign-off (TC-32).

**Actual** — placeholder page; a technician cannot record checklist results.

**Evidence** — `screenshots/TC-32_checklists-coming-soon.jpeg`

---

## ISS-21 — Maintenance tabs overlap the Create Work Order button at 800 px

| | |
|---|---|
| Severity | **Low** (cosmetic) |
| Route | `/maintenance`, `/maintenance/plans`, `/maintenance/checklists` |
| Status | FIXED (code verified; ready for staging retest) |

**Steps** — Narrow the window to 800 px and open any Maintenance tab.

**Expected** — tabs and the action button on separate rows or wrapped.

**Actual** — the "Create Work Order" button sits on top of the tab strip; "PM Plans" is clipped to "PM". Same over-constrained grid as ISS-04.

**Evidence** — `screenshots/TC-29_pm-plans-list.jpeg`

---

## ISS-22 — No "In triage" or "Waiting for requester" state, so clarification never changes the ticket

| | |
|---|---|
| Severity | **Medium** (workflow gap against Chapter 5) |
| Route | `/tickets/{id}` |
| Status | FIXED (code verified; ready for staging retest) |

**Steps**
1. As `engineer`, open a ticket that is In Progress and post a clarification question to the ward (public reply).
2. Watch the ticket status before and after; then reply as the requester.

**Expected** (Chapter 5, TC-21 and TC-22) — triage moves the ticket to **In triage**; a clarification request moves it to **Waiting for requester** and the ward's reply returns it to **In triage**.

**Actual** — the only statuses in use are New → In Progress → Waiting for Parts → Resolved → Closed (reopen returns to In Progress). Saving triage leaves the ticket **In Progress** with a toast "Triage saved — assign an engineer to start work", and a clarification message changes nothing at all — the status stays In Progress and no state is recorded for the reply. A ward user therefore cannot tell that the engineer is waiting on them.

**Evidence** — `screenshots/TC-21_triage-saved-p2.jpeg`, `screenshots/TC-22_message-sent.jpeg`

**Fix hint** — add the two states to the status enum and the transition table (`in_progress → in_triage` on triage save, `→ waiting_for_requester` on a clarification request, `→ in_triage` when the requester replies), then show them in the status badge and the timeline. If the team intends a simpler model, update Chapter 5 so the expected results match the app.

---

## Minor observations (no action required yet)

- `/devices` now includes Department & Status filter controls alongside search (resolved with ISS-05).
- `/administration` (spelled out) returns 404; only `/admin` works. Fine if nothing links to it.
- The department page reports ICU "1 Down 1 Ticket" while the dashboard reports "Out of Service 0" — different definitions; document which is authoritative for the PM/availability report.
- Device search filters the visible rows but keeps every row in the DOM (client-side DataTable). Harmless, but a11y screen readers may read hidden rows.
- A department manager (`emergency`) sees the full Reports hub, but every report request fails with `Missing permission: REPORTS:VIEW` (ISS-18). Reports navigation links and hub entry are now hidden when the role lacks `REPORTS:VIEW`, and unauthorized direct access returns a 403 UI.
- Ticket closure by the engineer who did the repair is **intended** (the team wants no manager bottleneck). Chapter 5's TC-26 expects a manager-only step, so the spec wording will be updated - **no code change requested** unless the team later decides to gate P1 / life-support devices.
- The "Still Usable" fault report puts the device in "Operational (restricted)" and shows a yellow banner — good; keep that behaviour when fixing the other flows.
