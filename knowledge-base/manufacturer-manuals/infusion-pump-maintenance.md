---
title: "Infusion Pump Preventive Maintenance Protocol"
category: manufacturer-manual
equipment_types: [infusion-pump]
keywords: [infusion pump, IV pump, Alaris, BD, PM, preventive maintenance, calibration, flow rate, occlusion, battery, annual inspection]
author: "BME Department"
last_updated: 2026-03-15
---

# Infusion Pump Preventive Maintenance Protocol

This document covers the standard preventive maintenance protocol for large-volume infusion pumps, based on manufacturer guidelines and biomedical engineering best practices.

## Overview

Infusion pumps are classified as **high-criticality** medical devices due to their direct role in medication delivery. Preventive maintenance must be performed:

- **Annually** at minimum (12-month interval)
- **After any major repair** involving flow mechanism components
- **Before returning to service** after extended storage (>90 days)

## Visual Inspection

### External Housing

1. Inspect the pump housing for cracks, chips, or discoloration
2. Check the IV pole clamp mechanism for proper tension and locking
3. Verify the door latch mechanism opens and closes smoothly
4. Inspect the power cord and strain relief for damage or fraying
5. Check all labels and safety markings for legibility

### Display and Controls

1. Power on the device and verify the LCD/LED display is fully functional
2. Check all buttons and touchscreen areas for proper response
3. Verify audible alarm sounds are clear and at appropriate volume
4. Confirm the backlight illuminates evenly without dark spots

### Tubing and Flow Path

1. Inspect the pump segment/channel for wear, scoring, or debris
2. Check the door gasket (if applicable) for deterioration
3. Verify the drip sensor (if equipped) is clean and properly aligned
4. Inspect the air-in-line sensor window for clarity

## Electrical Safety Testing

### Ground Resistance

- **Acceptable limit:** ≤0.2 ohms
- **Method:** Connect the ground resistance tester between the ground pin of the power plug and an exposed metal surface on the device chassis
- **Frequency:** Every PM cycle

### Leakage Current

- **Normal condition limit:** ≤100 µA (Type BF applied part)
- **Single fault condition limit:** ≤500 µA
- **Method:** Measure chassis leakage with the device connected to the analyzer, testing in both normal and reversed polarity
- **Frequency:** Every PM cycle

### Power Cord Integrity

1. Perform a continuity test on the power cord
2. Flex the cord near the plug and device connection while monitoring continuity
3. Replace the cord if any intermittent opens are detected

## Flow Rate Accuracy Testing

### Setup

1. Use a calibrated volumetric measurement device (graduated cylinder or precision scale)
2. Use the manufacturer-specified test solution (typically distilled water at 20-25°C)
3. Use the manufacturer-recommended IV administration set for testing

### Procedure

1. Prime the tubing and ensure no air bubbles are present
2. Set the pump to deliver at **25 mL/hr** and collect for 15 minutes
3. Set the pump to deliver at **100 mL/hr** and collect for 10 minutes
4. Set the pump to deliver at **500 mL/hr** (or maximum rate) and collect for 5 minutes

### Acceptance Criteria

| Rate | Tolerance | Minimum Volume (collected) |
|------|-----------|---------------------------|
| 25 mL/hr | ±5% | 6.0–6.6 mL (15 min) |
| 100 mL/hr | ±5% | 15.8–17.5 mL (10 min) |
| 500 mL/hr | ±5% | 39.6–43.8 mL (5 min) |

> **IMPORTANT:** If flow rate accuracy falls outside the ±5% tolerance at any test point, the pump must be removed from service for calibration or repair.

## Occlusion Alarm Testing

### Downstream (Distal) Occlusion

1. Set the pump to deliver at 100 mL/hr
2. Clamp the tubing downstream of the pump segment
3. Verify the occlusion alarm activates within 60 seconds (or per manufacturer specification)
4. Record the pressure reading at alarm activation

### Upstream (Proximal) Occlusion

1. Set the pump to deliver at 100 mL/hr
2. Clamp the tubing upstream of the pump segment (between the fluid bag and pump)
3. Verify the upstream occlusion alarm activates appropriately
4. Record the time to alarm

### Acceptance Criteria

- Downstream occlusion alarm must activate within manufacturer-specified time
- Alarm pressure thresholds must match the pump's configured settings
- Both audible and visual alarms must be present

## Battery Testing

### Capacity Test

1. Fully charge the battery (minimum 4 hours or until indicator shows full)
2. Disconnect AC power and run the pump at 125 mL/hr
3. Record the time until low battery alarm sounds
4. Record the time until the pump shuts down

### Acceptance Criteria

- **Minimum runtime:** 4 hours at 125 mL/hr (varies by model; check manufacturer specs)
- **Low battery alarm:** Must sound at least 30 minutes before shutdown
- If battery capacity is less than 70% of rated capacity, replace the battery

### Battery Conditioning

- Perform a full discharge/charge cycle quarterly for NiMH batteries
- Li-ion batteries do not require conditioning but should be replaced per manufacturer schedule (typically every 2-3 years)

## Air-in-Line Detection

1. Introduce a measured air bubble (0.5 mL typical threshold) into the test tubing
2. Verify the air-in-line alarm activates before the bubble reaches the distal end
3. Confirm both audible and visual alarms are present
4. Test with the pump running at 100 mL/hr

## Drug Library and Software

1. Verify the current drug library version matches the hospital's approved version
2. Check that all clinical care areas (CCAs) are correctly configured
3. Confirm Wi-Fi connectivity (if applicable) and successful communication with the drug library server
4. Document the firmware/software version number

## Documentation and Labeling

1. Record all measurements and test results in the BEMMS maintenance record
2. Apply a new PM sticker with:
   - PM completion date
   - Next PM due date
   - Technician identification
3. Update the device status in BEMMS to "In Service" if all tests pass
4. If any test fails, change device status to "Out of Service - Repair Needed"

## References

- BD Alaris System Technical Service Manual
- IEC 60601-1 (General requirements for basic safety)
- IEC 60601-2-24 (Infusion pumps — particular requirements)
- AAMI/ANSI ES60601-1 (Medical Electrical Equipment)
- Hospital Biomedical Engineering Department SOPs
