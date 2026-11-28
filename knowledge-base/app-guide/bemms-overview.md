---
title: "BEMMS Application Overview"
category: reference
equipment_types: [all]
keywords: [BEMMS, biomedical, equipment management, maintenance system, overview, purpose, what is BEMMS, app, application, hospital, medical devices, PWA]
author: "BEMMS Documentation"
last_updated: 2026-11-19
---

# BEMMS Application Overview

## What is BEMMS?

BEMMS (Biomedical Equipment Management and Maintenance System) is a multi-user web application for managing medical devices, biomedical equipment, maintenance activities, helpdesk tickets, service reports, and device information across hospital departments.

BEMMS is a Progressive Web Application (PWA) that works on:
- Android phones and iPhones
- Tablets
- Desktop computers and hospital workstations

It can be installed from a web browser and provides an app-like experience.

## Main Purpose

BEMMS provides a centralized digital platform for:

- **Registering medical devices** — Every device has one trusted record
- **Organizing devices** by organization, hospital, department, and location
- **Reporting equipment faults** — Staff can scan a QR code or select a device to report problems
- **Managing corrective maintenance** — Track repairs from report to resolution
- **Scheduling preventive maintenance** — Plan and track PM schedules
- **Recording maintenance activities** — Document all technical work with signatures
- **Tracking device status** — Real-time visibility into equipment availability
- **Maintaining device histories** — Complete audit trail of all changes
- **Generating reports** — Operational, compliance, and maintenance reporting
- **Tracking equipment downtime** — Measure and improve equipment availability

## The Central Idea

> **Every device has one trusted record. Staff can scan or select it, open a ticket quickly, and track work until biomedical maintenance is complete.**

## How BEMMS Works — The Main Flow

```
Physical device
→ QR scan or department device selection
→ Device availability/status check
→ Helpdesk ticket or maintenance request
→ Biomedical triage and assignment
→ Technical maintenance work, testing, and signatures
→ Device status/release decision
→ Ticket resolution and complete device history
```

## Organization Structure

BEMMS organizes data in a hierarchy:

```
Organization (top level)
  └── Hospital(s)
        └── Department(s)
              └── Location(s) / Room(s)
                    └── Device(s)
```

Each user is assigned to an organization and has access scopes that determine which hospitals, departments, and devices they can see and manage.

## Primary Modules

| Module | Purpose | Who Uses It |
|---|---|---|
| **Dashboard** | Role-specific overview, alerts, and work priorities | All users |
| **Scan QR** | Fast physical-device lookup by QR code | All authorized users |
| **Devices** | Inventory, device details, status, history, and documents | Department users, biomedical team, managers |
| **Helpdesk Tickets** | Problem reports, service requests, tracking, and triage | All authorized users |
| **Maintenance** | Preventive plans, tasks, corrective work, checklists, and records | Biomedical team and managers |
| **Reports** | Operational, ticket, maintenance, and compliance reporting | Managers and authorized users |
| **Notifications** | Alerts and updates needing user attention | All authenticated users |
| **Administration** | Organization setup, users, access control, and policies | Administrators and managers |

## Key Terminology

| Term | Meaning |
|---|---|
| **Problem/Issue** | The symptom or request reported by a user (doctor, nurse, staff) |
| **Helpdesk Ticket** | The trackable service record created for a reported problem or request |
| **Maintenance Task** | The assigned technical work created from a ticket or planned PM |
| **Maintenance Record** | The permanent, completed and signed technical record |
| **Device** | A medical device or piece of biomedical equipment |
| **PM** | Preventive Maintenance — scheduled maintenance to prevent failures |
| **CM** | Corrective Maintenance — unplanned repair for a failure or malfunction |
| **Triage** | The biomedical engineer's assessment of a reported problem to classify and prioritize it |

## Design Principles

1. **Simple for staff** — Doctors and nurses don't need engineering knowledge to report problems
2. **Complete for engineers** — Biomedical team has full technical tools and controlled workflows
3. **Controlled for administrators** — Secure setup and access management with audit trails
4. **One ticket system** — All requests go through Helpdesk Tickets (not separate disconnected modules)
5. **Devices are the source of truth** — The device page is the permanent operational record
6. **Role-based access** — Users see only what they're authorized to see and do
