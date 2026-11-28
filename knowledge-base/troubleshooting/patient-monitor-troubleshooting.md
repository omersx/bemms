---
title: "Patient Monitor Troubleshooting Guide"
category: troubleshooting
equipment_types: [patient-monitor, vital-signs-monitor]
keywords: [patient monitor, vital signs, ECG, SpO2, NIBP, alarm, display, troubleshooting, waveform, electrode, sensor, GE, Philips, artifact]
author: "BME Department"
last_updated: 2026-02-20
---

# Patient Monitor Troubleshooting Guide

Common troubleshooting procedures for bedside patient monitors and vital signs monitoring systems. Covers ECG, SpO2, NIBP, and general system issues.

## ECG Troubleshooting

### No ECG Waveform Displayed

**Possible causes and solutions:**

1. **Loose or disconnected leads**
   - Check all electrode connections from patient to cable
   - Verify the trunk cable is fully seated in the monitor port
   - Replace suspect lead wires — internal breakage is common

2. **Dried or expired electrodes**
   - Replace electrodes; check expiration dates
   - Clean skin site with alcohol prep and allow to dry
   - Consider skin prep solution for diaphoretic patients

3. **Lead select configuration**
   - Verify the correct lead configuration is selected (Lead II, III, etc.)
   - Check that the cable type matches the monitor configuration (3-lead vs. 5-lead)

4. **Cable damage**
   - Inspect the trunk cable for visible damage, bent pins, or corrosion
   - Test with a known-good cable to isolate the issue
   - Check the cable connector for contamination or moisture

### ECG Artifact or Noisy Signal

**Possible causes and solutions:**

1. **60 Hz (mains) interference**
   - Reposition lead wires away from power cords and equipment
   - Ensure the monitor is properly grounded
   - Check for nearby electrical devices causing interference (pumps, beds, warmers)

2. **Motion artifact**
   - Secure lead wires to prevent pulling or swinging
   - Place electrodes on flat, non-muscular areas
   - Use electrode adhesive or overwrap tape for active patients

3. **Poor electrode contact**
   - Remove old electrodes and prep the skin (shave if needed, clean with alcohol)
   - Apply fresh electrodes to clean, dry skin
   - Avoid placing electrodes over bony prominences or areas with significant motion

4. **Electromagnetic interference (EMI)**
   - Move the monitor away from high-powered equipment (CT, MRI suite)
   - Check that the monitor's filters are set appropriately (Monitoring vs. Diagnostic mode)

### Incorrect Heart Rate

1. Verify lead placement matches the standard (RA, LA, RL, LL, V positions)
2. Check that QRS detection threshold is not set too high or low
3. Rule out pacemaker artifact being counted as QRS complexes
4. Try a different lead selection for HR source

## SpO2 Troubleshooting

### No SpO2 Reading

1. **Sensor positioning** — Ensure the sensor is properly aligned (emitter opposite detector)
2. **Patient factors** — Check for cold extremities, poor perfusion, nail polish, or excessive ambient light
3. **Sensor type** — Verify the correct sensor for the patient (adult finger, pediatric, ear clip, adhesive)
4. **Cable and sensor integrity** — Inspect for damage; test with a known-good sensor
5. **Monitor port** — Try a different SpO2 port if the monitor has multiple

### Erratic or Inaccurate SpO2

1. **Motion** — Use adhesive sensors for restless patients; try ear clip for hand/arm motion
2. **Low perfusion** — Try a different site (earlobe, toe, forehead sensor)
3. **Ambient light** — Cover the sensor site to block fluorescent or surgical lights
4. **Electromagnetic interference** — Move the sensor cable away from electrosurgical units
5. **Sensor age** — Replace disposable sensors per manufacturer schedule; inspect reusable sensors

### SpO2 Signal Quality Indicator

- Most monitors display a perfusion index (PI) or signal quality bar
- PI below 0.5% typically indicates unreliable readings
- If PI is consistently low, reposition the sensor or use an alternative site

## NIBP Troubleshooting

### Failure to Obtain Blood Pressure

1. **Cuff size** — Ensure proper cuff size (bladder width should be ~40% of arm circumference)
2. **Cuff positioning** — Center the bladder over the brachial artery; hose should run along the arm
3. **Motion** — Patient must remain still during measurement
4. **Cuff wrapping** — Not too tight, not too loose (one finger should fit underneath)
5. **Hose connections** — Check for kinks, leaks, or disconnections in the tubing

### Inaccurate NIBP Readings

1. **Cuff over clothing** — Always apply directly to the arm
2. **Patient position** — Arm should be at heart level; note if sitting or supine
3. **Arrhythmia** — Irregular rhythms may cause measurement errors; verify with manual BP
4. **Recent calibration** — Check when the NIBP module was last calibrated (should be annual)

### NIBP Cuff Leak Detection

1. Wrap the cuff around a rigid cylinder (the cuff packaging tube works well)
2. Inflate to 250 mmHg using the monitor's service/manual inflate mode
3. Hold for 60 seconds
4. Acceptable leak rate: ≤4 mmHg per minute (varies by manufacturer)
5. If leak exceeds the limit, inspect the cuff, hose, and connectors for the source

## General System Issues

### Monitor Will Not Power On

1. Check AC power — verify the outlet is live (plug in another device to test)
2. Check the power cord and connections
3. If battery-equipped, the battery may be fully depleted — connect AC and wait 5 minutes before retrying
4. Try a hard reset: disconnect AC and remove/disconnect the battery for 30 seconds
5. If the monitor still fails to power on, check the fuse (if accessible) or escalate to service

### Display Issues

1. **Blank display with power LED on** — Try adjusting brightness; may need display replacement
2. **Flickering display** — Check connections to the display panel; may indicate backlight failure
3. **Touchscreen not responding** — Clean the screen; try a hard reset; check for touchscreen calibration option in service menu
4. **Color distortion** — May indicate display aging; compare with a known-good unit

### Alarm Issues

1. **No audible alarms** — Check volume settings; verify the monitor is not in "Silence All" mode
2. **Constant false alarms** — Review alarm limits; adjust to appropriate ranges for the patient
3. **Alarm fatigue concerns** — Document and report to clinical engineering for alarm management review
4. **Missing alarm parameters** — Check that all needed parameters are configured and monitoring is active

## When to Escalate

Escalate to the manufacturer service representative or specialized biomedical engineer when:

- Internal component damage is suspected (boards, power supply, display)
- Software/firmware issues that cannot be resolved with standard updates
- Repeated failures of the same parameter module after cable/sensor replacement
- Safety-critical failures (incorrect readings that could affect patient care)
- Calibration failures that cannot be corrected with standard procedures

## References

- GE Healthcare CARESCAPE Patient Monitor Service Manual
- Philips IntelliVue Patient Monitor Service Guide
- IEC 60601-2-27 (Electrocardiographic monitoring equipment)
- IEC 60601-2-49 (Multifunction patient monitoring equipment)
- ECRI Institute Health Devices — Patient Monitor Inspection Procedures
