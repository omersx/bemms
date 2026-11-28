---
title: "BEMMS User Roles and Permissions"
category: reference
equipment_types: [all]
keywords: [roles, permissions, user roles, access control, RBAC, SYS_ADMIN, ORG_ADMIN, HOSP_ADMIN, BIOMED_MGR, BIOMED_ENG, BIOMED_TECH, DEPT_MGR, STAFF, AUDITOR, authorization, who can, what can I do]
author: "BEMMS Documentation"
last_updated: 2026-11-19
---

# BEMMS User Roles and Permissions

BEMMS uses role-based access control (RBAC) to ensure users see only what they need and can only perform actions they're authorized for.

## The 9 System Roles

### SYS_ADMIN — System Administrator

**Primary responsibility:** User accounts, access management, organization setup, departments, inventory administration, system configuration, and audit review.

**Can do:**
- Manage all user accounts and role assignments
- Configure organization, hospital, and department structure
- Manage device reference data (categories, manufacturers, models)
- Configure system settings and policies
- View audit logs
- Manage QR code settings

**Cannot automatically do:**
- Technical maintenance classification or signing
- Device release decisions
- Approve maintenance work

### ORG_ADMIN — Organization Administrator

**Primary responsibility:** Organization-wide operational setup and selected policy administration.

**Can do:**
- Configure organization-level settings and policies
- Manage hospitals within the organization
- View organization-wide reports
- Manage organization users (within their scope)

**Cannot automatically do:**
- Cross-organization access
- Technical device release
- Server infrastructure control

### HOSP_ADMIN — Hospital Administrator

**Primary responsibility:** Hospital and department setup, local user scope management.

**Can do:**
- Manage departments and locations within their hospital
- Manage user access scopes for their hospital
- View hospital-level reports and dashboards

**Cannot automatically do:**
- Cross-organization access
- Technical maintenance signing or device release

### BIOMED_MGR — Biomedical Manager

**Primary responsibility:** Biomedical teams, maintenance workflow, plans, checklists, operational targets, signature policies, and technical oversight.

**Can do:**
- Manage biomedical team assignments and workload
- Configure maintenance plans and checklists
- Set PM schedules and compliance targets
- Review and approve maintenance work
- Assign/escalate tickets
- Configure signature policies
- View performance and compliance reports
- Release devices (when authorized)

**Cannot do:**
- Replace performer/reviewer identity on records (each person signs their own work)

### BIOMED_ENG — Biomedical Engineer

**Primary responsibility:** Technical triage, classification, investigation, review, and device release.

**Can do:**
- Review incoming tickets and triage them
- Select maintenance type and technical classification
- Set priority, work plan, and assignee
- Create maintenance tasks from tickets
- Investigate, diagnose, and repair equipment
- Confirm diagnosis and root cause
- Review technician work
- Sign and approve maintenance records
- Release device status (Operational, Under Maintenance, Out of Service)
- Reclassify work with documented reason

**Restricted to:** Their authorized hospital/department/device scope

### BIOMED_TECH — Biomedical Technician

**Primary responsibility:** Perform assigned technical work and document it accurately.

**Can do:**
- Accept assigned maintenance tasks
- Perform troubleshooting, repair, PM, calibration, and inspections
- Record findings, checklists, parts used, measurements, and test results
- Update work stage (Investigating, Repairing, Testing, etc.)
- Sign performed work (when authorized)
- Request review or escalation

**Cannot do:**
- Final maintenance-type decisions (can propose, but engineer confirms)
- Device release authority (unless specifically configured)
- Work outside assigned/scope-authorized tasks

### DEPT_MGR — Department Manager

**Primary responsibility:** Monitor devices and tickets in the department, coordinate access.

**Can do:**
- View department devices and their status
- View open and historical tickets for the department
- Review department availability alerts
- Confirm ticket resolution
- View department reports

**Cannot do:**
- Engineering work, signatures, or device release
- Access other departments' data (unless scoped)

### STAFF — Doctor / Department Staff

**Primary responsibility:** Identify devices, report problems, track requests.

**Can do:**
- Scan QR codes to identify devices
- View device availability status
- Report equipment problems or request maintenance
- Track their submitted tickets
- Add observations when requested by biomedical team
- View public progress updates

**Cannot do:**
- Edit technical details or internal engineering notes
- Access maintenance records or engineering workflows
- Release or change device status

### AUDITOR — Auditor / Read-Only Reviewer

**Primary responsibility:** Review authorized records for compliance and quality.

**Can do:**
- Search and view authorized records
- View audit trails, signatures, and traceability data
- Export reports for compliance review
- View configuration and policy history

**Cannot do:**
- Alter any operational records
- Change settings, policies, or user access

## Role Summary Matrix

| Role | Dashboard Focus | Daily Actions | Main Restrictions |
|---|---|---|---|
| STAFF | My reports, department alerts | Scan, report, track tickets | No technical access |
| DEPT_MGR | Department availability, tickets | Review work, confirm resolution | No engineering authority |
| BIOMED_TECH | Assigned tasks, due work | Accept, perform, document work | Only assigned work |
| BIOMED_ENG | Triage queue, critical work | Classify, assign, repair, review, release | Scoped to authorized areas |
| BIOMED_MGR | Exceptions, compliance, workload | Assign, approve, manage teams | Doesn't replace performer identity |
| HOSP_ADMIN | Hospital setup, local users | Manage departments, user scopes | No technical authority |
| ORG_ADMIN | Organization settings | Configure org-level policies | No cross-org access |
| SYS_ADMIN | System health, users, audit | Full system configuration | No automatic technical authority |
| AUDITOR | Compliance records | Search, view, export reports | Read-only |

## Access Scopes

Each user has access scopes that control which data they can see:

- **Organization scope** — Full access within the organization
- **Hospital scope** — Access limited to specific hospitals
- **Department scope** — Access limited to specific departments
- **Location scope** — Access limited to specific locations

SYS_ADMIN users bypass scope restrictions. All other users are restricted to their assigned scopes.
