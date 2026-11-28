---
title: "Electrical Safety Testing Standard Operating Procedure"
category: sop
equipment_types: [all]
keywords: [electrical safety, safety testing, ground resistance, leakage current, IEC 60601, AAMI, inspection, SOP, Class I, Class II, BF, CF, applied part]
author: "BME Department"
last_updated: 2026-04-10
---

# Electrical Safety Testing Standard Operating Procedure

Standard operating procedure for performing electrical safety tests on medical devices in accordance with IEC 60601-1 and AAMI/ANSI ES60601-1 standards.

## Purpose

To ensure that all medical electrical equipment meets minimum safety requirements for ground continuity, chassis leakage current, and patient leakage current before being placed into clinical service or returned to service after repair.

## Scope

This SOP applies to **all medical electrical equipment** maintained by the Biomedical Engineering department, including:

- Patient monitors and vital signs monitors
- Infusion pumps and syringe pumps
- Ventilators and respiratory therapy devices
- Electrosurgical units
- Defibrillators
- Surgical instruments with electrical components
- Laboratory analyzers
- Imaging equipment peripherals

## Equipment Required

1. **Electrical Safety Analyzer** (e.g., Fluke ESA615, Rigel 288+, or equivalent)
   - Must be calibrated annually with a valid calibration certificate
2. **Test leads** appropriate for the device being tested
3. **Applied part adapters** (if testing patient-connected leads)
4. **Power cord tester** (optional — for standalone cord tests)

## Test Procedure

### Pre-Test Checks

1. Visually inspect the device per the department's visual inspection checklist
2. Verify the electrical safety analyzer calibration is current
3. Record the following in the maintenance record:
   - Device serial number and asset number
   - Safety analyzer model and serial number
   - Date and technician name

### Ground Resistance Test (Class I Equipment Only)

> **Note:** Class II (double-insulated) equipment does not have a ground connection and this test is not applicable.

**Procedure:**

1. Connect the analyzer's ground test lead to the ground pin of the device's power plug
2. Connect the probe to an exposed metal surface on the device (chassis, connector panel, or earth terminal)
3. Apply the test current (≥200 mA per IEC standard) and record the resistance

**Limits:**

| Connection Type | Maximum Resistance |
|---|---|
| Power cord attached | ≤0.3 Ω |
| Detachable power cord (cord only) | ≤0.2 Ω |
| Detachable cord + device | ≤0.3 Ω |

### Chassis Leakage Current (Earth Leakage)

Measures current flowing through the protective earth conductor during normal operation and single fault conditions.

**Procedure:**

1. Connect the device to the analyzer with AC power
2. Measure in **Normal Condition** (NC): normal polarity
3. Measure in **Normal Condition Reversed** (NC-R): reversed polarity
4. Measure in **Single Fault Condition** (SFC): open ground

**Limits:**

| Condition | Type B/BF | Type CF |
|---|---|---|
| Normal | ≤500 µA | ≤500 µA |
| Single Fault (open ground) | ≤1000 µA | ≤1000 µA |

### Patient Leakage Current

Measures current that could flow through the patient when connected to applied parts.

**Procedure:**

1. Connect applied part leads to the analyzer using appropriate adapters
2. Measure current from each applied part to ground
3. Test in Normal and Single Fault conditions

**Limits (Type BF Applied Part):**

| Condition | Limit |
|---|---|
| Normal | ≤100 µA |
| Single Fault | ≤500 µA |

**Limits (Type CF Applied Part — cardiac applications):**

| Condition | Limit |
|---|---|
| Normal | ≤10 µA |
| Single Fault | ≤50 µA |

> **CAUTION:** Type CF applied parts (devices with direct cardiac connection such as pacemaker leads, intracardiac catheters) have the most stringent leakage limits. Always verify the classification before testing.

### Applied Part Classification Guide

| Classification | Symbol | Examples |
|---|---|---|
| Type B | — | Non-patient-contact equipment (analyzers, computers) |
| Type BF | BF in box | ECG leads, SpO2 sensors, NIBP cuffs, temperature probes |
| Type CF | CF in box with heart | Pacemaker leads, intracardiac ECG, catheterization equipment |

## Pass/Fail Criteria

A device **passes** electrical safety testing when:

1. Ground resistance is within limits (Class I only)
2. Chassis leakage is within limits in all test conditions
3. Patient leakage (if applicable) is within limits for the device classification
4. No visible damage or defects identified during inspection

A device **fails** when:

1. Any measurement exceeds the applicable limit
2. Ground continuity is intermittent or absent (Class I)
3. Leakage current is trending upward near limits (flag for monitoring)

## Documentation

1. Record all measurements in the BEMMS maintenance record
2. Mark pass/fail status clearly
3. If the device fails:
   - Remove from service immediately
   - Apply an "Out of Service" tag
   - Create a corrective maintenance work order
   - Notify the department using the device
4. If the device passes:
   - Apply safety inspection label with date and technician ID
   - Update the device status in BEMMS

## Frequency

| Trigger | Action |
|---|---|
| Annual PM | Full electrical safety test |
| After repair involving power supply, cord, or grounding | Full electrical safety test |
| After liquid spill incident | Full electrical safety test |
| New device incoming inspection | Full electrical safety test |
| After modification or upgrade | Full electrical safety test |

## References

- IEC 60601-1:2005+AMD1:2012+AMD2:2020 (Medical Electrical Equipment — General Requirements)
- AAMI/ANSI ES60601-1:2005/(R)2012 (American National Standard)
- NFPA 99 Health Care Facilities Code (Chapter 10 — Electrical Equipment)
- Hospital Biomedical Engineering Department Policy Manual
