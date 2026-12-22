import { describe, it, expect } from "vitest";
import {
  computeHospitalDayCoverage,
  formatCalendarFullDate,
  formatCompactCalendarMetric,
  isActiveEngineerAccount,
  type CoverageProfileInput,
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

  it("formats compact mobile metrics in Hospital Coverage Mode", () => {
    expect(
      formatCompactCalendarMetric({
        id: "r1",
        totalDepartments: 7,
        completedDepartments: 7,
        totalIssuesReported: 0,
        totalNotes: 7,
        scheduledCount: 4,
        completedCount: 1,
        scheduledHospitalCount: 1,
        coveredHospitalCount: 1,
      }),
    ).toBe("7/7");

    expect(
      formatCompactCalendarMetric({
        id: "r2",
        totalDepartments: 0,
        completedDepartments: 0,
        totalIssuesReported: 0,
        totalNotes: 0,
        scheduledCount: 4,
        completedCount: 0,
        scheduledHospitalCount: 1,
        coveredHospitalCount: 0,
      }),
    ).toBe("0/1");

    expect(
      formatCompactCalendarMetric({
        id: "r3",
        totalDepartments: 12,
        completedDepartments: 7,
        totalIssuesReported: 1,
        totalNotes: 3,
        scheduledCount: 4,
        completedCount: 1,
        scheduledHospitalCount: 2,
        coveredHospitalCount: 1,
      }),
    ).toBe("1/2");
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

  it("only treats active accounts as active engineers", () => {
    expect(isActiveEngineerAccount("active")).toBe(true);
    expect(isActiveEngineerAccount("deactivated")).toBe(false);
    expect(isActiveEngineerAccount("archived")).toBe(false);
    expect(isActiveEngineerAccount("suspended")).toBe(false);
    expect(isActiveEngineerAccount("invited")).toBe(false);
    expect(isActiveEngineerAccount(null)).toBe(false);
  });
});

describe("computeHospitalDayCoverage", () => {
  const workDays = ["Sun", "Mon", "Tue", "Wed", "Thu"];

  const makeProfile = (
    overrides: Partial<CoverageProfileInput> & Pick<CoverageProfileInput, "userId" | "fullName">,
  ): CoverageProfileInput => ({
    hospitalId: "hosp-a",
    hospitalName: "Hospital A",
    workingDays: workDays,
    accountStatus: "active",
    ...overrides,
  });

  it("marks a single-hospital day completed with teammates covered when 1 engineer completes a round", () => {
    const profiles = [
      makeProfile({ userId: "e1", fullName: "Omer Salam" }),
      makeProfile({ userId: "e2", fullName: "Ahmed Elnour" }),
      makeProfile({ userId: "e3", fullName: "Sara Mohamed" }),
      makeProfile({ userId: "e4", fullName: "Omer Osman" }),
      makeProfile({ userId: "e5", fullName: "QA Deactivated", accountStatus: "deactivated" }),
    ];

    const result = computeHospitalDayCoverage({
      profiles,
      rounds: [
        {
          id: "round-1",
          engineerId: "e1",
          hospitalId: "hosp-a",
          status: "completed",
          totalDepartments: 7,
          completedDepartments: 7,
          totalIssuesReported: 1,
          totalNotes: 7,
        },
      ],
      dayName: "Mon",
      isPast: true,
    });

    expect(result.dayStatus).toBe("completed");
    expect(result.scheduledEngineersCount).toBe(4);
    expect(result.completedEngineersCount).toBe(1);
    expect(result.coveredEngineersCount).toBe(3);
    expect(result.missedEngineersCount).toBe(0);
    expect(result.scheduledHospitalCount).toBe(1);
    expect(result.coveredHospitalCount).toBe(1);
    expect(result.missedHospitalCount).toBe(0);
    expect(result.totalDepartments).toBe(7);
    expect(result.completedDepartments).toBe(7);
    expect(result.members.map((m) => m.profile.userId)).not.toContain("e5");
    expect(result.members.find((m) => m.profile.userId === "e1")?.status).toBe("completed");
    expect(result.members.find((m) => m.profile.userId === "e2")?.status).toBe("covered");
    expect(result.members.find((m) => m.profile.userId === "e3")?.status).toBe("covered");
    expect(result.members.find((m) => m.profile.userId === "e4")?.status).toBe("covered");
  });

  it("isolates coverage per hospital in multi-hospital organizations", () => {
    const profiles = [
      makeProfile({ userId: "a1", fullName: "Eng A1", hospitalId: "hosp-a", hospitalName: "Hospital A" }),
      makeProfile({ userId: "a2", fullName: "Eng A2", hospitalId: "hosp-a", hospitalName: "Hospital A" }),
      makeProfile({ userId: "b1", fullName: "Eng B1", hospitalId: "hosp-b", hospitalName: "Hospital B" }),
    ];

    const result = computeHospitalDayCoverage({
      profiles,
      rounds: [
        {
          id: "round-a1",
          engineerId: "a1",
          hospitalId: "hosp-a",
          status: "completed",
          totalDepartments: 7,
          completedDepartments: 7,
          totalIssuesReported: 0,
          totalNotes: 3,
        },
      ],
      dayName: "Mon",
      isPast: true,
    });

    expect(result.dayStatus).toBe("partial");
    expect(result.scheduledHospitalCount).toBe(2);
    expect(result.coveredHospitalCount).toBe(1);
    expect(result.missedHospitalCount).toBe(1);
    expect(result.members.find((m) => m.profile.userId === "a1")?.status).toBe("completed");
    expect(result.members.find((m) => m.profile.userId === "a2")?.status).toBe("covered");
    expect(result.members.find((m) => m.profile.userId === "b1")?.status).toBe("missed");
  });

  it("keeps in-progress teammate visible while marking hospital covered and avoiding double-counted depts", () => {
    const profiles = [
      makeProfile({ userId: "e1", fullName: "Eng 1" }),
      makeProfile({ userId: "e2", fullName: "Eng 2" }),
      makeProfile({ userId: "e3", fullName: "Eng 3" }),
    ];

    const result = computeHospitalDayCoverage({
      profiles,
      rounds: [
        {
          id: "r1",
          engineerId: "e1",
          hospitalId: "hosp-a",
          status: "completed",
          totalDepartments: 7,
          completedDepartments: 7,
          totalIssuesReported: 1,
          totalNotes: 4,
        },
        {
          id: "r2",
          engineerId: "e2",
          hospitalId: "hosp-a",
          status: "in_progress",
          totalDepartments: 7,
          completedDepartments: 2,
          totalIssuesReported: 2,
          totalNotes: 1,
        },
      ],
      dayName: "Mon",
      isPast: false,
    });

    expect(result.dayStatus).toBe("completed");
    expect(result.inProgressEngineersCount).toBe(1);
    expect(result.coveredEngineersCount).toBe(1);
    expect(result.totalDepartments).toBe(7);
    expect(result.completedDepartments).toBe(7);
    expect(result.totalIssuesReported).toBe(3);
    expect(result.totalNotes).toBe(5);
    expect(result.members.find((m) => m.profile.userId === "e2")?.status).toBe("in_progress");
    expect(result.members.find((m) => m.profile.userId === "e3")?.status).toBe("covered");
  });

  it("returns off_day when no active engineers are scheduled", () => {
    const profiles = [
      makeProfile({ userId: "e1", fullName: "Eng 1", workingDays: ["Sun"] }),
      makeProfile({ userId: "e2", fullName: "Archived", workingDays: ["Fri"], accountStatus: "archived" }),
    ];

    const result = computeHospitalDayCoverage({
      profiles,
      rounds: [],
      dayName: "Fri",
      isPast: true,
    });

    expect(result.dayStatus).toBe("off_day");
    expect(result.scheduledEngineersCount).toBe(0);
    expect(result.scheduledHospitalCount).toBe(0);
    expect(result.members).toHaveLength(1);
    expect(result.members[0].status).toBe("off_duty");
  });

  it("marks past uncovered hospital as missed and today uncovered hospital as scheduled/pending", () => {
    const profiles = [makeProfile({ userId: "e1", fullName: "Eng 1" })];

    const past = computeHospitalDayCoverage({
      profiles,
      rounds: [],
      dayName: "Sun",
      isPast: true,
      pendingStatus: "pending",
    });
    expect(past.dayStatus).toBe("missed");
    expect(past.missedHospitalCount).toBe(1);
    expect(past.members[0].status).toBe("missed");

    const today = computeHospitalDayCoverage({
      profiles,
      rounds: [],
      dayName: "Tue",
      isPast: false,
      pendingStatus: "pending",
    });
    expect(today.dayStatus).toBe("scheduled");
    expect(today.missedHospitalCount).toBe(0);
    expect(today.members[0].status).toBe("pending");
  });
});
