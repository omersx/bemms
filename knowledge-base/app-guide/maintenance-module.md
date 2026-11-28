---
title: "BEMMS Maintenance Module Guide"
category: reference
equipment_types: [all]
keywords: [maintenance, maintenance task, corrective maintenance, preventive maintenance, PM, CM, work order, task status, checklist, maintenance type, inspection, calibration, troubleshooting, repair, testing, maintenance record, sign, approve, review, engineer round]
author: "BEMMS Documentation"
last_updated: 2026-11-19
---

# BEMMS Maintenance Module Guide

## Overview

The Maintenance module is where biomedical engineers and technicians manage all technical work on medical devices. It handles:
- Corrective maintenance (unplanned repairs)
- Preventive maintenance (scheduled PM)
- Inspections and calibrations
- Testing and verification
- Complete maintenance records with signatures

## Maintenance Types

| Type | Description | Triggered By |
|---|---|---|
| **Corrective Maintenance** | Unplanned repair for a device failure or malfunction | Helpdesk ticket, engineer observation |
| **Preventive Maintenance (PM)** | Scheduled maintenance to prevent failures | PM schedule, automatic alerts |
| **Inspection** | Scheduled or requested equipment inspection | PM plan, inspection request ticket |
| **Calibration** | Measurement accuracy verification and adjustment | PM plan, calibration schedule |
| **Electrical Safety Testing** | IEC 60601-1 electrical safety compliance test | PM plan, after repair, after liquid spill |
| **Troubleshooting** | Investigation to diagnose the root cause of a problem | Ticket triage — first stage before repair |
| **Installation** | New equipment setup and verification | New device acquisition |
| **Modification** | Authorized changes to equipment configuration | Engineering change request |

> **Important:** Only biomedical engineers and managers classify the maintenance type. Staff and department managers report symptoms; engineers decide the technical classification.

## Maintenance Task Workflow

```
Created → Assigned → In Progress → Testing → Review → Completed
                         ↕              ↕
                   Waiting for Parts  On Hold
```

### Task Statuses

| Status | Meaning |
|---|---|
| **Created** | Task created from ticket or PM schedule |
| **Assigned** | Assigned to a specific technician or engineer |
| **In Progress** | Active technical work is underway |
| **Waiting for Parts** | Work paused, waiting for replacement parts |
| **On Hold** | Temporarily paused with documented reason |
| **Testing** | Verification and testing phase |
| **Review** | Work complete, awaiting engineer review |
| **Completed** | Fully completed, signed, and documented |
| **Cancelled** | Task cancelled with documented reason |

## Creating a Maintenance Task

### From a Helpdesk Ticket
1. Open the ticket in the triage queue
2. Review the reporter's description and device history
3. Click **Create Maintenance Task**
4. Select the maintenance type
5. Set priority and assignment
6. The ticket is linked to the new task

### From a PM Schedule
PM tasks are automatically generated based on the preventive maintenance schedule. When a PM is due:
1. A task appears in the maintenance queue
2. The biomedical manager or engineer assigns it
3. The technician performs the scheduled PM checklist

### Manual Creation
1. Navigate to **Maintenance** → **Tasks**
2. Click **Create Task**
3. Select the device
4. Choose the maintenance type
5. Fill in the work details
6. Assign to a team member

## Performing Maintenance Work

### As a Biomedical Technician

1. **Accept the task** from your assigned work list
2. **Update status** to "In Progress"
3. **Perform the work:**
   - Follow the maintenance checklist (if applicable)
   - Record your findings and observations
   - Document parts used
   - Record measurements and test results
   - Take photos of relevant findings
4. **Update work stage** as you progress (Investigating → Repairing → Testing)
5. **Complete checklists** — mark each item as pass/fail
6. **Request review** when work is complete

### As a Biomedical Engineer

1. **Review** the technician's work, findings, and test results
2. **Confirm diagnosis** and root cause
3. **Sign the maintenance record** (electronic signature)
4. **Decide device status:**
   - Release to Operational (device is safe and functional)
   - Keep Under Maintenance (more work needed)
   - Set Out of Service (device cannot be repaired)
5. **Resolve the linked ticket** (if applicable)

## Preventive Maintenance Scheduling

### Setting Up PM Plans

1. Navigate to **Maintenance** → **PM Plans** (or Administration)
2. Create a PM plan specifying:
   - Target devices or device categories
   - PM interval (e.g., every 6 months, annually)
   - Required checklist items
   - Required tests and measurements
3. The system automatically generates PM tasks when due

### PM Compliance

BEMMS tracks PM completion rates:
- **On Time** — PM completed before the due date
- **Late** — PM completed after the due date
- **Overdue** — PM not yet completed and past due date
- **Skipped** — PM intentionally skipped with documented reason

### PM Alerts

The system generates alerts for:
- Upcoming PM due dates (warning window)
- Overdue PM tasks
- Devices with no PM plan assigned
- PM compliance falling below targets

## Maintenance Records

A maintenance record is the permanent, completed technical document. It includes:

- Device identification
- Maintenance type and classification
- Reporter's original description (preserved, never altered)
- Engineer's diagnosis and root cause
- Work performed and parts used
- Checklist results
- Test measurements and results
- Electronic signatures (performer, reviewer, approver)
- Device status decision and release
- Timestamps for all actions

> **Important:** Completed and signed maintenance records cannot be altered. Any correction requires a documented amendment with a new signature.

## Engineer Rounds

Engineer rounds allow biomedical engineers to perform systematic department visits:
1. Select a department to visit
2. Review all devices in the department
3. Record observations for each device
4. Flag devices that need maintenance
5. Document the round with timestamps

This feature can be enabled/disabled per organization in Administration → Settings.

## Electronic Signatures

BEMMS uses electronic signatures for accountability on maintenance records:

| Signature Type | Who Signs | When |
|---|---|---|
| **Performed** | The technician or engineer who did the work | After completing maintenance work |
| **Reviewed** | The reviewing engineer | After reviewing the completed work |
| **Approved** | The authorizing manager or engineer | For critical device release decisions |

Signatures require re-authentication (password entry) and are permanently recorded with the signer's identity, timestamp, and meaning.
