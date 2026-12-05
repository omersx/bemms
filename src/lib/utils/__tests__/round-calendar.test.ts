import { describe, it, expect } from "vitest";
import {
  formatCalendarFullDate,
  formatCompactCalendarMetric,
} from "../round-calendar";

describe("round-calendar helpers", () => {
  it("formats compact mobile team metrics without ellipsis truncation", () => {
    expect(
      formatCompactCalendarMetric({
        id: "r1",
        totalDepartments: 0,
        completedDepartments: 0,
        totalIssuesReported: 0,
        totalNotes: 0,
        scheduledCount: 3,
        completedCount: 0,
      }),
    ).toBe("0/3");

    expect(
      formatCompactCalendarMetric({
        id: "r2",
        totalDepartments: 7,
        completedDepartments: 7,
        totalIssuesReported: 0,
        totalNotes: 7,
        scheduledCount: 3,
        completedCount: 1,
      }),
    ).toBe("1/3");
  });

  it("formats compact single-engineer department metrics when scheduledCount is absent", () => {
    expect(
      formatCompactCalendarMetric({
        id: "r3",
        totalDepartments: 7,
        completedDepartments: 5,
        totalIssuesReported: 1,
        totalNotes: 3,
      }),
    ).toBe("5/7");

    expect(formatCompactCalendarMetric(null)).toBeNull();
  });

  it("formats YYYY-MM-DD calendar dates cleanly", () => {
    expect(formatCalendarFullDate("2026-10-29")).toContain("Oct 29, 2026");
  });
});
