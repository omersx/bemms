---
title: "BEMMS Administration and Settings Guide"
category: reference
equipment_types: [all]
keywords: [administration, settings, admin, organization, hospital, department, location, user management, add user, create user, manage users, system settings, features, feature flag, reference data, audit log, policy, configuration]
author: "BEMMS Documentation"
last_updated: 2026-11-19
---

# BEMMS Administration and Settings Guide

## Administration Overview

The Administration module is the control center for configuring BEMMS. It allows authorized administrators to manage the organization structure, users, device reference data, workflows, policies, and system settings.

> **Principle:** Administrators manage access, structure, and policies. Biomedical roles manage technical decisions. These are kept separate.

## Administration Sections

```
Administration
├── Dashboard           — Overview of system health and pending items
├── Organization        — Organization details and branding
├── Hospitals           — Hospital setup within the organization
├── Departments         — Department configuration per hospital
├── Locations           — Room/area management within departments
├── Users               — User accounts and role assignments
├── Access Scopes       — User access scope management
├── Device Categories   — Equipment type classification
├── Manufacturers       — Manufacturer reference data
├── Device Models       — Model reference data per manufacturer
├── System Settings     — Organization-level feature flags and preferences
└── Audit Logs          — View system audit trail
```

## Managing the Organization Structure

### Organizations
- Each BEMMS installation can support one or more organizations
- Organization settings include name, branding, and feature flags
- All data is isolated between organizations

### Hospitals
1. Navigate to **Administration** → **Hospitals**
2. Click **Add Hospital**
3. Enter the hospital name, code, and contact information
4. The hospital becomes available for department and device assignment

### Departments
1. Navigate to **Administration** → **Departments**
2. Select the hospital
3. Click **Add Department**
4. Enter department name, code, and type (Clinical, Administrative, Support, etc.)
5. Departments organize devices and control user access scopes

### Locations
1. Navigate to the department
2. Click **Add Location**
3. Enter the room name, building, and floor
4. Locations provide precise device placement tracking

## User Management

### Adding a New User
1. Navigate to **Administration** → **Users**
2. Click **Add User** or **Invite User**
3. Enter the user's email, full name, and other details
4. Assign one or more roles (e.g., BIOMED_ENG, STAFF)
5. Set access scopes (which hospitals/departments they can access)
6. Save — the user receives an invitation or can sign in

### Assigning Roles
- Each user can have multiple roles
- Roles determine what actions the user can perform
- Roles are listed in the User Roles and Permissions document

### Managing Access Scopes
Access scopes control which data a user can see:
1. Open the user's profile
2. Navigate to **Access Scopes**
3. Add scopes by selecting hospitals and/or departments
4. The user can only see devices, tickets, and maintenance within their scopes

## System Settings

### Feature Flags
Organization-level feature flags enable or disable optional features:

| Feature | Description |
|---|---|
| **Engineer Rounds** | Enable/disable the engineer rounds feature |
| **AI Copilot** | Enable/disable the AI Engineering Copilot |

To toggle a feature:
1. Navigate to **Administration** → **System Settings** → **Features**
2. Toggle the feature on or off
3. The change takes effect immediately for all users in the organization

## Device Reference Data

### Device Categories
Manage the types of equipment in your inventory:
- Navigate to **Administration** → **Device Categories**
- Add categories like: Infusion Pump, Patient Monitor, Ventilator, Defibrillator, etc.
- Categories help organize devices and can drive PM schedules

### Manufacturers
Manage equipment manufacturer records:
- Navigate to **Administration** → **Manufacturers**
- Add manufacturers like: GE Healthcare, Philips, BD, Medtronic, etc.

### Device Models
Manage specific equipment models:
- Navigate to **Administration** → **Device Models**
- Each model is linked to a manufacturer
- Models help with accurate device identification and PM protocol selection

## Audit Logs

BEMMS maintains a complete audit trail of important actions:

- User account changes (creation, role changes, deactivation)
- Device status changes
- Maintenance record signatures
- Configuration and policy changes
- Access scope modifications

To view audit logs:
1. Navigate to **Administration** → **Audit Logs**
2. Filter by date range, user, action type, or entity
3. Each entry shows: who, what, when, and from which IP address

## Dashboard Navigation

### Desktop
The main navigation is a persistent sidebar on the left side. Users see only the modules they're authorized to use.

### Mobile
The bottom navigation bar provides quick access:
```
Home | Scan | Report | My Work | More
```

| Tab | What It Does |
|---|---|
| **Home** | Opens your role-specific dashboard |
| **Scan** | Opens QR camera scanning |
| **Report** | Quick access to report a device problem |
| **My Work** | Your tickets (staff) or assigned tasks (biomedical) |
| **More** | Devices, Reports, Notifications, Profile, Administration |
