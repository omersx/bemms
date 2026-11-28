---
title: "BEMMS Helpdesk Tickets Guide"
category: reference
equipment_types: [all]
keywords: [helpdesk, ticket, service ticket, report problem, fault report, service request, ticket status, triage, assignment, priority, resolution, ticket workflow, create ticket, track ticket, close ticket, comment, escalate]
author: "BEMMS Documentation"
last_updated: 2026-11-19
---

# BEMMS Helpdesk Tickets Guide

## What is a Helpdesk Ticket?

A helpdesk ticket is the trackable service record created when someone reports an equipment problem or requests maintenance. All types of service requests go through one unified ticket system.

## Ticket Types

| Type | When to Use |
|---|---|
| **Device Problem** | Equipment is malfunctioning or broken |
| **Urgent Equipment Concern** | May affect patient care — needs immediate attention |
| **Maintenance Request** | Routine maintenance or service needed |
| **Inspection Request** | Equipment inspection requested |
| **Calibration Request** | Equipment calibration needed |
| **PM Follow-up** | Follow-up from preventive maintenance findings |

## How to Report a Problem

### Method 1: QR Code Scan (Fastest)
1. Tap **Scan QR** from the menu
2. Scan the device's QR label
3. The device is automatically identified — no need to search
4. Tap **Report Problem**
5. Describe what you observed
6. Select impact: Usable / Not Usable / Urgent
7. Optionally add a photo or contact note
8. Submit — you receive a ticket number for tracking

### Method 2: Device Selection
1. Tap **Report** or navigate to **Helpdesk Tickets**
2. Select your department
3. Search or select the device
4. Describe the problem
5. Submit

### What Reporters Should Provide
- **What you observed** — Describe the symptom in plain language (e.g., "Display is blank", "Alarm keeps sounding")
- **Impact** — Is the device still usable? Is it urgent?
- **Photo** (optional) — A picture of the problem helps engineers
- **Contact info** (optional) — How the biomedical team can reach you

> **Note:** You do NOT need to select technical categories, maintenance types, or root causes. That's the biomedical engineer's job.

## Ticket Status Workflow

```
New → Open → In Progress → Pending → Resolved → Closed
                              ↕
                          On Hold
```

| Status | Meaning |
|---|---|
| **New** | Just submitted, not yet reviewed |
| **Open** | Reviewed and accepted by biomedical team |
| **In Progress** | Active work is being done |
| **Pending** | Waiting for something (parts, information, etc.) |
| **On Hold** | Temporarily paused with a reason |
| **Resolved** | Work is complete, awaiting confirmation |
| **Closed** | Fully completed and confirmed |

## Priority Levels

| Priority | Meaning | Expected Response |
|---|---|---|
| **Critical** | Immediate patient safety risk | Immediate response |
| **High** | Major clinical impact, device not usable | Same day response |
| **Medium** | Moderate impact, workaround available | Within 2-3 days |
| **Low** | Minor issue, no clinical impact | Scheduled when available |

> **Note:** Priority is set by the biomedical engineer during triage, not by the reporter. The reporter selects the **impact** level.

## Tracking Your Tickets

### As a Reporter (STAFF / DEPT_MGR)
- Your dashboard shows "My Recent Tickets" and "Tickets Needing Response"
- Click any ticket to see its current status and public progress updates
- You can add observations or additional information when requested

### As a Biomedical Team Member
- The dashboard shows the triage queue, assigned work, and critical items
- Use filters to view tickets by status, priority, department, or device

## Triage Process (Biomedical Engineers)

When a new ticket arrives:

1. **Review** the reporter's description and device history
2. **Classify** — Select the maintenance type (Corrective, Inspection, Calibration, etc.)
3. **Prioritize** — Set the priority based on clinical impact and device criticality
4. **Assign** — Assign to a biomedical technician or engineer
5. **Create maintenance task** — Convert the ticket into a formal maintenance task if needed

The four layers BEMMS tracks separately:
1. **Reporter information** — What the user observed (never changed)
2. **Engineer classification** — Technical maintenance type and category
3. **Work stage** — What's happening now (diagnosing, repairing, testing)
4. **Device decision** — Is the device operational, limited, or out of service?

## Adding Comments

Both reporters and biomedical team members can add comments to tickets:
- **Public comments** — Visible to the reporter and all team members
- **Internal notes** — Only visible to the biomedical team (marked as internal)

## Escalating a Ticket

If a ticket needs attention from a more senior engineer or manager:
1. Open the ticket
2. Use the **Escalate** action
3. Select the reason for escalation
4. The ticket is flagged for manager review
