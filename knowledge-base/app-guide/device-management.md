---
title: "BEMMS Device Management Guide"
category: reference
equipment_types: [all]
keywords: [device, equipment, inventory, device management, QR code, scan, device status, lifecycle, register device, add device, device profile, asset, serial number, manufacturer, model, category, location, transfer, decommission, operational, out of service]
author: "BEMMS Documentation"
last_updated: 2026-11-19
---

# BEMMS Device Management Guide

## Device Page — The Source of Truth

The device page is the permanent operational record for each medical device. It brings together:

- Identity: name, asset number, manufacturer, model, serial number
- Location: hospital, department, room, current location
- Status: current availability and operational status
- QR label for quick scanning
- Active and historical tickets
- Preventive and corrective maintenance records
- Checklists, inspections, calibrations, and test results
- Documents and attachments
- Status/location history and audit events

## Registering a New Device

To add a new device to BEMMS:

1. Navigate to **Devices** from the main menu
2. Click **Add Device** (requires appropriate permission)
3. Fill in the required device information:
   - **Device Name** — The common name of the equipment
   - **Internal Code** — Your organization's internal identifier
   - **Asset Number** — The asset tag number
   - **Serial Number** — Manufacturer's serial number
   - **Manufacturer** — Select from the reference list
   - **Model** — Select from the reference list (filtered by manufacturer)
   - **Device Category** — The type of equipment (e.g., Infusion Pump, Patient Monitor)
   - **Hospital** — Which hospital this device belongs to
   - **Department** — Which department it's assigned to
   - **Location** — Specific room or area
4. Set the **Criticality Level** (Critical, Important, or Non-Critical)
5. Save the device record

## Device Status Codes

Devices have an operational status that reflects their current availability:

| Status | Meaning | Who Can Set |
|---|---|---|
| **Operational** | Device is available for clinical use | Biomedical engineer/manager (after maintenance/release) |
| **Under Maintenance** | Device is currently being serviced | Biomedical team (when maintenance begins) |
| **Out of Service** | Device cannot be used — awaiting repair or parts | Biomedical engineer/manager |
| **Decommissioned** | Device is permanently retired from service | Authorized manager/admin |

> **Important:** Only authorized biomedical engineers or managers can change a device's operational status. Status changes are recorded in the device history with the user, reason, and timestamp.

## Device Lifecycle

```
New Device → Incoming Inspection → Operational
                                      ↕
                              Under Maintenance
                                      ↕
                               Out of Service
                                      ↓
                              Decommissioned
```

### Incoming Inspection
Every new device must undergo incoming inspection before being placed into service, including visual inspection, electrical safety testing, and functional verification.

### In-Service
Active devices receive scheduled preventive maintenance, respond to corrective maintenance requests, and are tracked for performance and reliability.

### Decommissioning
When a device reaches end of life:
1. Remove from clinical service
2. Update status to "Decommissioned" in BEMMS
3. The device record is preserved for historical reference but excluded from active views

## QR Code System

Each device has a unique QR code label. Scanning the QR code provides instant access to the device profile:

### How to Scan
1. Tap **Scan QR** from the main menu (or bottom navigation on mobile)
2. Point your camera at the device's QR label
3. The device profile opens immediately

### What You See After Scanning
- Device name, asset number, and location
- Current operational status (Operational, Under Maintenance, etc.)
- Any active tickets or maintenance work
- Quick actions: Report a Problem, View History, Request Maintenance

### If QR Code is Missing
Use the **Device Search** to find the device by:
- Name or description
- Asset number
- Internal code
- Serial number
- Department or location

## Searching for Devices

From the **Devices** module:
1. Use the search bar to search by name, asset number, code, or serial number
2. Use filters to narrow by:
   - Hospital
   - Department
   - Status (Operational, Under Maintenance, etc.)
   - Category (Infusion Pump, Ventilator, etc.)
   - Manufacturer
   - Criticality Level
3. Click on any device to view its full profile

## Device Criticality Levels

| Level | Description | PM Interval | Examples |
|---|---|---|---|
| **Critical (High)** | Life-support or could cause direct patient harm | 6–12 months | Ventilators, defibrillators, anesthesia machines |
| **Important (Medium)** | Could affect diagnosis or treatment | 12 months | Patient monitors, electrosurgical units |
| **Non-Critical (Low)** | Minimal clinical impact if unavailable | 12–24 months | Exam lights, scales, thermometers |

## Transferring a Device

To move a device to a different department or location:
1. Open the device profile
2. Use the **Transfer** action
3. Select the new department and/or location
4. Provide a reason for the transfer
5. The transfer is recorded in the device's location history
