export interface CalendarRoundMetrics {
  id: string;
  totalDepartments: number;
  completedDepartments: number;
  totalIssuesReported: number;
  totalNotes: number;
  scheduledCount?: number;
  completedCount?: number;
  coveredCount?: number;
  inProgressCount?: number;
  missedCount?: number;
  scheduledHospitalCount?: number;
  coveredHospitalCount?: number;
  teamBreakdown?: {
    id: string;
    name: string;
    hospital: string;
    status: string;
    roundId?: string;
  }[];
}

export type CoverageDayStatus =
  | "completed"
  | "partial"
  | "missed"
  | "in_progress"
  | "scheduled"
  | "off_day";

export interface CoverageProfileInput {
  userId: string;
  fullName: string;
  hospitalId: string | null;
  hospitalName: string;
  jobTitle?: string | null;
  workingDays: string[];
  accountStatus?: string | null;
}

export interface CoverageRoundInput {
  id: string;
  engineerId: string;
  hospitalId?: string | null;
  status: string;
  totalDepartments?: number | null;
  completedDepartments?: number | null;
  totalIssuesReported?: number | null;
  totalNotes?: number | null;
  startedAt?: string | Date | null;
  completedAt?: string | Date | null;
}

export interface CoverageTeamMember<TRound extends CoverageRoundInput = CoverageRoundInput> {
  profile: CoverageProfileInput;
  isWorkingDay: boolean;
  status: string;
  round: TRound | null;
}

export interface HospitalDayCoverageResult<TRound extends CoverageRoundInput = CoverageRoundInput> {
  dayStatus: CoverageDayStatus;
  scheduledEngineersCount: number;
  completedEngineersCount: number;
  coveredEngineersCount: number;
  inProgressEngineersCount: number;
  missedEngineersCount: number;
  offDutyEngineersCount: number;
  scheduledHospitalCount: number;
  coveredHospitalCount: number;
  inProgressHospitalCount: number;
  missedHospitalCount: number;
  totalDepartments: number;
  completedDepartments: number;
  totalIssuesReported: number;
  totalNotes: number;
  members: CoverageTeamMember<TRound>[];
}

const UNASSIGNED_HOSPITAL_KEY = "__unassigned__";

export function isActiveEngineerAccount(accountStatus?: string | null): boolean {
  return accountStatus === "active";
}

function normalizeHospitalKey(hospitalId?: string | null): string {
  return hospitalId || UNASSIGNED_HOSPITAL_KEY;
}

function pickBestHospitalRound<TRound extends CoverageRoundInput>(
  rounds: TRound[],
): TRound {
  return [...rounds].sort((a, b) => {
    const aDone = a.status === "completed" ? 1 : 0;
    const bDone = b.status === "completed" ? 1 : 0;
    if (aDone !== bDone) return bDone - aDone;

    const aProg = a.completedDepartments ?? 0;
    const bProg = b.completedDepartments ?? 0;
    if (aProg !== bProg) return bProg - aProg;

    const aTime = new Date(a.completedAt ?? a.startedAt ?? 0).getTime();
    const bTime = new Date(b.completedAt ?? b.startedAt ?? 0).getTime();
    return bTime - aTime;
  })[0];
}

/**
 * Computes Hospital Coverage Mode status for a single day across active engineers.
 * One completed round covers its hospital for that day; teammates in that hospital
 * without their own round are marked `covered` rather than `missed`.
 */
export function computeHospitalDayCoverage<TRound extends CoverageRoundInput>(params: {
  profiles: CoverageProfileInput[];
  rounds: TRound[];
  dayName: string;
  isPast: boolean;
  pendingStatus?: "scheduled" | "pending";
}): HospitalDayCoverageResult<TRound> {
  const { profiles, rounds, dayName, isPast, pendingStatus = "scheduled" } = params;

  const activeProfiles = profiles.filter((p) =>
    isActiveEngineerAccount(p.accountStatus),
  );
  const roundsByEngineer = new Map<string, TRound>();
  for (const r of rounds) {
    if (!roundsByEngineer.has(r.engineerId)) {
      roundsByEngineer.set(r.engineerId, r);
    }
  }

  // Fallback map so rounds without explicit hospitalId can still resolve via profile
  const profileHospitalByUser = new Map<string, string>();
  for (const p of profiles) {
    profileHospitalByUser.set(p.userId, normalizeHospitalKey(p.hospitalId));
  }

  const coveredHospitals = new Set<string>();
  const inProgressHospitals = new Set<string>();
  const roundsByHospital = new Map<string, TRound[]>();

  for (const r of rounds) {
    const hKey = r.hospitalId
      ? normalizeHospitalKey(r.hospitalId)
      : (profileHospitalByUser.get(r.engineerId) ?? UNASSIGNED_HOSPITAL_KEY);

    if (r.status === "completed") {
      coveredHospitals.add(hKey);
    } else if (r.status === "in_progress") {
      inProgressHospitals.add(hKey);
    }

    const list = roundsByHospital.get(hKey) ?? [];
    list.push(r);
    roundsByHospital.set(hKey, list);
  }

  const scheduledHospitals = new Set<string>();
  const members: CoverageTeamMember<TRound>[] = activeProfiles.map((profile) => {
    const isWorkingDay = profile.workingDays.includes(dayName);
    const round = roundsByEngineer.get(profile.userId) ?? null;
    const hKey = normalizeHospitalKey(profile.hospitalId);

    if (isWorkingDay) {
      scheduledHospitals.add(hKey);
    }

    let status: string;
    if (!isWorkingDay) {
      status = round ? round.status : "off_duty";
    } else if (round && round.status === "completed") {
      status = "completed";
    } else if (round && round.status === "in_progress") {
      status = "in_progress";
    } else if (coveredHospitals.has(hKey)) {
      status = "covered";
    } else if (round) {
      status = round.status;
    } else {
      status = isPast ? "missed" : pendingStatus;
    }

    return { profile, isWorkingDay, status, round };
  });

  const scheduledMembers = members.filter((m) => m.isWorkingDay);
  const completedEngineersCount = scheduledMembers.filter(
    (m) => m.status === "completed",
  ).length;
  const coveredEngineersCount = scheduledMembers.filter(
    (m) => m.status === "covered",
  ).length;
  const inProgressEngineersCount = scheduledMembers.filter(
    (m) => m.status === "in_progress",
  ).length;
  const missedEngineersCount = scheduledMembers.filter(
    (m) => m.status === "missed",
  ).length;
  const offDutyEngineersCount = members.filter((m) => !m.isWorkingDay).length;

  let coveredHospitalCount = 0;
  let inProgressHospitalCount = 0;
  for (const hKey of scheduledHospitals) {
    if (coveredHospitals.has(hKey)) {
      coveredHospitalCount++;
    } else if (inProgressHospitals.has(hKey)) {
      inProgressHospitalCount++;
    }
  }

  const scheduledHospitalCount = scheduledHospitals.size;
  const missedHospitalCount = isPast
    ? Math.max(0, scheduledHospitalCount - coveredHospitalCount - inProgressHospitalCount)
    : 0;

  let dayStatus: CoverageDayStatus;
  if (scheduledMembers.length === 0) {
    dayStatus = "off_day";
  } else if (
    coveredHospitalCount === scheduledHospitalCount &&
    coveredHospitalCount > 0
  ) {
    dayStatus = "completed";
  } else if (coveredHospitalCount > 0) {
    dayStatus = "partial";
  } else if (inProgressHospitalCount > 0) {
    dayStatus = "in_progress";
  } else if (isPast) {
    dayStatus = "missed";
  } else {
    dayStatus = "scheduled";
  }

  let totalDepartments = 0;
  let completedDepartments = 0;
  for (const hospitalRounds of roundsByHospital.values()) {
    const best = pickBestHospitalRound(hospitalRounds);
    totalDepartments += best.totalDepartments ?? 0;
    completedDepartments += best.completedDepartments ?? 0;
  }

  const totalIssuesReported = rounds.reduce(
    (acc, r) => acc + (r.totalIssuesReported ?? 0),
    0,
  );
  const totalNotes = rounds.reduce((acc, r) => acc + (r.totalNotes ?? 0), 0);

  return {
    dayStatus,
    scheduledEngineersCount: scheduledMembers.length,
    completedEngineersCount,
    coveredEngineersCount,
    inProgressEngineersCount,
    missedEngineersCount,
    offDutyEngineersCount,
    scheduledHospitalCount,
    coveredHospitalCount,
    inProgressHospitalCount,
    missedHospitalCount,
    totalDepartments,
    completedDepartments,
    totalIssuesReported,
    totalNotes,
    members,
  };
}

/**
 * Formats a compact, non-truncating metric string for narrow mobile calendar tiles.
 */
export function formatCompactCalendarMetric(
  round: CalendarRoundMetrics | null | undefined,
): string | null {
  if (!round) return null;

  if (round.scheduledHospitalCount !== undefined && round.scheduledHospitalCount > 0) {
    if (
      round.scheduledHospitalCount === 1 &&
      (round.coveredHospitalCount ?? 0) >= 1 &&
      round.totalDepartments > 0
    ) {
      return `${round.completedDepartments}/${round.totalDepartments}`;
    }
    return `${round.coveredHospitalCount ?? 0}/${round.scheduledHospitalCount}`;
  }

  if (round.scheduledCount !== undefined && round.scheduledCount > 0) {
    return `${round.completedCount ?? 0}/${round.scheduledCount}`;
  }

  if (round.totalDepartments > 0) {
    return `${round.completedDepartments}/${round.totalDepartments}`;
  }

  return null;
}

/**
 * Formats a YYYY-MM-DD calendar date into a readable full date heading.
 */
export function formatCalendarFullDate(dateStr: string): string {
  return new Date(`${dateStr}T00:00:00`).toLocaleDateString("en-US", {
    weekday: "long",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}
