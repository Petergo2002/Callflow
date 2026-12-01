import {
  Data,
  Status,
  dateKey,
  metrics,
  outcomes,
  sessionSeconds,
  shiftDate,
  sourceName,
  stockholmInput,
  weekStart,
} from "./model";

export type AnalyticsPeriod =
  | "today"
  | "week"
  | "month"
  | "prevMonth"
  | "last30"
  | "custom";

export interface PeriodRange {
  start: string;
  end: string;
  prevStart: string;
  prevEnd: string;
  comparisonLabel: string;
  days: number;
}

function monthDays(year: number, month1to12: number) {
  return new Date(Date.UTC(year, month1to12, 0)).getUTCDate();
}

function previousMonthKey(day: string) {
  const year = Number(day.slice(0, 4));
  const month = Number(day.slice(5, 7));
  const prevYear = month === 1 ? year - 1 : year;
  const prevMonth = month === 1 ? 12 : month - 1;
  return `${prevYear}-${String(prevMonth).padStart(2, "0")}`;
}

/** Computes the active date range and a fair previous comparison range in Stockholm dates. */
export function periodRange(
  period: AnalyticsPeriod,
  today = dateKey(),
  customStart = shiftDate(today, -29),
  customEnd = today,
): PeriodRange {
  let start = today;
  let end = today;
  let prevStart = shiftDate(today, -1);
  let prevEnd = shiftDate(today, -1);
  let comparisonLabel = "jämfört med igår";

  if (period === "week") {
    start = weekStart(today);
    end = today;
    const span =
      Math.round(
        (new Date(end + "T12:00:00Z").getTime() -
          new Date(start + "T12:00:00Z").getTime()) /
          86400000,
      ) + 1;
    prevStart = shiftDate(start, -7);
    prevEnd = shiftDate(prevStart, span - 1);
    comparisonLabel = "jämfört med samma tid förra veckan";
  } else if (period === "month") {
    start = today.slice(0, 7) + "-01";
    end = today;
    const prevMonth = previousMonthKey(today);
    const prevYear = Number(prevMonth.slice(0, 4));
    const prevMonNum = Number(prevMonth.slice(5, 7));
    const dayNum = Number(today.slice(8, 10));
    const maxPrevDay = monthDays(prevYear, prevMonNum);
    prevStart = `${prevMonth}-01`;
    prevEnd = `${prevMonth}-${String(Math.min(dayNum, maxPrevDay)).padStart(2, "0")}`;
    comparisonLabel = "jämfört med samma tid förra månaden";
  } else if (period === "prevMonth") {
    const prevMonth = previousMonthKey(today);
    const prevYear = Number(prevMonth.slice(0, 4));
    const prevMonNum = Number(prevMonth.slice(5, 7));
    start = `${prevMonth}-01`;
    end = `${prevMonth}-${String(monthDays(prevYear, prevMonNum)).padStart(2, "0")}`;
    const twoMonthsAgo = previousMonthKey(start);
    const twoYear = Number(twoMonthsAgo.slice(0, 4));
    const twoMonNum = Number(twoMonthsAgo.slice(5, 7));
    prevStart = `${twoMonthsAgo}-01`;
    prevEnd = `${twoMonthsAgo}-${String(monthDays(twoYear, twoMonNum)).padStart(2, "0")}`;
    comparisonLabel = "jämfört med månaden innan";
  } else if (period === "last30") {
    start = shiftDate(today, -29);
    end = today;
    prevStart = shiftDate(start, -30);
    prevEnd = shiftDate(start, -1);
    comparisonLabel = "jämfört med föregående 30 dagar";
  } else if (period === "custom") {
    start = customStart;
    end = customEnd;
    const rawDays =
      start && end && start <= end
        ? Math.round(
            (new Date(end + "T12:00:00Z").getTime() -
              new Date(start + "T12:00:00Z").getTime()) /
              86400000,
          ) + 1
        : 1;
    prevEnd = start ? shiftDate(start, -1) : today;
    prevStart = shiftDate(prevEnd, -Math.max(1, rawDays) + 1);
    comparisonLabel = `jämfört med föregående ${rawDays} dgr`;
  }

  const days =
    start && end && start <= end
      ? Math.round(
          (new Date(end + "T12:00:00Z").getTime() -
            new Date(start + "T12:00:00Z").getTime()) /
            86400000,
        ) + 1
      : 1;

  return { start, end, prevStart, prevEnd, comparisonLabel, days };
}

export interface OutcomeStat {
  outcome: Status;
  count: number;
  share: number;
}

export interface BucketStat {
  key: string;
  label: string;
  attempts: number;
  answered: number;
  answerRate: number;
  meetings: number;
  positive: number;
}

export interface DimensionStat {
  id: string;
  name: string;
  color?: string;
  attempts: number;
  answered: number;
  answerRate: number;
  interestedAndMeetings: number;
  customers: number;
}

export interface DailyPoint {
  day: string;
  label: string;
  total: number;
  answered: number;
  unanswered: number;
  meetings: number;
}

export interface MonthPacing {
  elapsedWorkingDays: number;
  totalWorkingDays: number;
  avgPerWorkingDay: number;
  projectedCalls: number;
}

const timeBuckets = [
  { key: "08-10", label: "08–10", from: 8, to: 10 },
  { key: "10-12", label: "10–12", from: 10, to: 12 },
  { key: "12-14", label: "12–14", from: 12, to: 14 },
  { key: "14-16", label: "14–16", from: 14, to: 16 },
  { key: "16-18", label: "16–18", from: 16, to: 18 },
  { key: "other", label: "Övrig tid", from: -1, to: -1 },
] as const;

const weekdayOrder = [
  { day: 1, label: "Måndag" },
  { day: 2, label: "Tisdag" },
  { day: 3, label: "Onsdag" },
  { day: 4, label: "Torsdag" },
  { day: 5, label: "Fredag" },
  { day: 6, label: "Lördag" },
  { day: 0, label: "Söndag" },
] as const;

const positiveOutcomes = new Set<Status>([
  "Återkom senare",
  "Intresserad",
  "Möte bokat",
  "Kund",
]);

/** Builds a comprehensive performance report for the selected date range and its comparison period. */
export function performanceReport(
  data: Data,
  range: PeriodRange,
  now = new Date(),
  period?: AnalyticsPeriod,
) {
  const current = metrics(data, range.start, range.end);
  const previous = metrics(data, range.prevStart, range.prevEnd);
  const today = dateKey(now);

  const outcomeCounts = new Map<Status, number>();
  for (const o of outcomes) outcomeCounts.set(o, 0);
  for (const c of current.calls) {
    outcomeCounts.set(c.outcome, (outcomeCounts.get(c.outcome) || 0) + 1);
  }
  const outcomeBreakdown: OutcomeStat[] = outcomes.map((outcome) => {
    const count = outcomeCounts.get(outcome) || 0;
    return {
      outcome,
      count,
      share: current.attempts ? (count / current.attempts) * 100 : 0,
    };
  });

  const positiveCalls = current.calls.filter((c) =>
    positiveOutcomes.has(c.outcome),
  ).length;
  const positiveRateOfAnswered = current.answered
    ? (positiveCalls / current.answered) * 100
    : 0;
  const meetingRateOfAnswered = current.answered
    ? (current.meetings / current.answered) * 100
    : 0;
  const callsPerMeeting = current.meetings
    ? current.attempts / current.meetings
    : undefined;
  const answeredPerMeeting = current.meetings
    ? current.answered / current.meetings
    : undefined;

  const focusSeconds = data.sessions
    .filter((s) => {
      const day = dateKey(s.startedAt);
      return day >= range.start && day <= range.end;
    })
    .reduce((sum, s) => sum + sessionSeconds(s, now.getTime()), 0);
  const callsPerHour =
    focusSeconds >= 60 ? (current.attempts / focusSeconds) * 3600 : undefined;

  const completedFollowUps = data.followUps.filter((f) => {
    if (!f.completedAt || (f.resolution && f.resolution !== "done"))
      return false;
    const day = dateKey(f.completedAt);
    return day >= range.start && day <= range.end;
  }).length;

  // Time-of-day and weekday performance in Stockholm local time
  const slotMap = new Map<string, BucketStat>(
    timeBuckets.map((b) => [
      b.key,
      {
        key: b.key,
        label: b.label,
        attempts: 0,
        answered: 0,
        answerRate: 0,
        meetings: 0,
        positive: 0,
      },
    ]),
  );
  const weekdayMap = new Map<number, BucketStat>(
    weekdayOrder.map((w) => [
      w.day,
      {
        key: String(w.day),
        label: w.label,
        attempts: 0,
        answered: 0,
        answerRate: 0,
        meetings: 0,
        positive: 0,
      },
    ]),
  );

  for (const call of current.calls) {
    const local = stockholmInput(call.createdAt);
    const hour = Number(local.slice(11, 13));
    const bucket =
      timeBuckets.find((b) => b.from >= 0 && hour >= b.from && hour < b.to) ||
      timeBuckets[timeBuckets.length - 1];
    const slot = slotMap.get(bucket.key)!;
    slot.attempts++;
    if (call.outcome !== "Inget svar") slot.answered++;
    if (call.outcome === "Möte bokat") slot.meetings++;
    if (positiveOutcomes.has(call.outcome)) slot.positive++;

    const wd = new Date(local.slice(0, 10) + "T12:00:00Z").getUTCDay();
    const wStat = weekdayMap.get(wd);
    if (wStat) {
      wStat.attempts++;
      if (call.outcome !== "Inget svar") wStat.answered++;
      if (call.outcome === "Möte bokat") wStat.meetings++;
      if (positiveOutcomes.has(call.outcome)) wStat.positive++;
    }
  }

  const timeSlots = Array.from(slotMap.values()).map((s) => ({
    ...s,
    answerRate: s.attempts ? (s.answered / s.attempts) * 100 : 0,
  }));
  const weekdays = Array.from(weekdayMap.values()).map((w) => ({
    ...w,
    answerRate: w.attempts ? (w.answered / w.attempts) * 100 : 0,
  }));

  const pickBest = (list: BucketStat[]) =>
    list
      .filter((x) => x.attempts >= 3)
      .sort(
        (a, b) =>
          b.answerRate - a.answerRate ||
          b.answered - a.answered ||
          b.attempts - a.attempts,
      )[0];
  const bestTimeSlot = pickBest(timeSlots);
  const bestWeekday = pickBest(weekdays);

  // Source and group performance breakdown
  const leadsById = new Map(data.leads.map((l) => [l.id, l]));
  const groupsById = new Map(data.groups.map((g) => [g.id, g]));
  const sourceMap = new Map<string, DimensionStat>();
  const groupMap = new Map<string, DimensionStat>();

  const accumulate = (
    map: Map<string, DimensionStat>,
    id: string,
    name: string,
    outcome: Status,
    color?: string,
  ) => {
    const row = map.get(id) || {
      id,
      name,
      color,
      attempts: 0,
      answered: 0,
      answerRate: 0,
      interestedAndMeetings: 0,
      customers: 0,
    };
    row.attempts++;
    if (outcome !== "Inget svar") row.answered++;
    if (outcome === "Intresserad" || outcome === "Möte bokat")
      row.interestedAndMeetings++;
    if (outcome === "Kund") row.customers++;
    map.set(id, row);
  };

  for (const call of current.calls) {
    const lead = leadsById.get(call.leadId);
    const src = lead ? sourceName(data, lead) : "Okänd källa";
    accumulate(sourceMap, src, src, call.outcome);
    const grp = lead?.groupId ? groupsById.get(lead.groupId) : undefined;
    accumulate(
      groupMap,
      grp?.id || "__none__",
      grp?.name || "Utan grupp",
      call.outcome,
      grp?.color,
    );
  }

  const finalizeDim = (map: Map<string, DimensionStat>) =>
    Array.from(map.values())
      .map((r) => ({
        ...r,
        answerRate: r.attempts ? (r.answered / r.attempts) * 100 : 0,
      }))
      .sort(
        (a, b) =>
          b.interestedAndMeetings - a.interestedAndMeetings ||
          b.attempts - a.attempts,
      );

  const bySource = finalizeDim(sourceMap);
  const byGroup = finalizeDim(groupMap);

  // Daily chart series (last 62 days max for readability)
  const chartDays = Math.min(range.days, 62);
  const chartStart =
    range.days > 62 ? shiftDate(range.end, -61) : range.start;
  const dailyMap = new Map<string, DailyPoint>();
  for (let i = 0; i < chartDays; i++) {
    const day = shiftDate(chartStart, i);
    dailyMap.set(day, {
      day,
      label:
        chartDays <= 7
          ? new Intl.DateTimeFormat("sv-SE", {
              weekday: "short",
              timeZone: "Europe/Stockholm",
            })
              .format(new Date(day + "T12:00Z"))
              .replace(".", "")
          : day.slice(8),
      total: 0,
      answered: 0,
      unanswered: 0,
      meetings: 0,
    });
  }
  for (const call of current.calls) {
    const day = dateKey(call.createdAt);
    const pt = dailyMap.get(day);
    if (!pt) continue;
    pt.total++;
    if (call.outcome === "Inget svar") pt.unanswered++;
    else pt.answered++;
    if (call.outcome === "Möte bokat") pt.meetings++;
  }
  const dailySeries = Array.from(dailyMap.values());

  // Goal days achieved
  const goalDays = Array.from({ length: Math.min(range.days, 3660) }, (_, i) =>
    shiftDate(range.start, i),
  ).filter(
    (d) =>
      data.settings.preferredWorkingDays.includes(
        new Date(d + "T12:00:00Z").getUTCDay(),
      ) && d <= today,
  );
  const callsPerDay = new Map<string, number>();
  for (const c of current.calls) {
    const day = dateKey(c.createdAt);
    callsPerDay.set(day, (callsPerDay.get(day) || 0) + 1);
  }
  const achievedGoalDays = goalDays.filter(
    (d) => (callsPerDay.get(d) || 0) >= data.settings.dailyCallTarget,
  ).length;

  // Month pacing when viewing current month
  let monthPacing: MonthPacing | undefined;
  if (period === "month") {
    const monthPrefix = today.slice(0, 7);
    const totalDaysInMonth = monthDays(
      Number(today.slice(0, 4)),
      Number(today.slice(5, 7)),
    );
    const workingDays = data.settings.preferredWorkingDays.length
      ? data.settings.preferredWorkingDays
      : [1, 2, 3, 4, 5];
    let totalWorkingDays = 0;
    let elapsedWorkingDays = 0;
    for (let dayNum = 1; dayNum <= totalDaysInMonth; dayNum++) {
      const d = `${monthPrefix}-${String(dayNum).padStart(2, "0")}`;
      const wd = new Date(d + "T12:00:00Z").getUTCDay();
      if (!workingDays.includes(wd)) continue;
      totalWorkingDays++;
      if (d <= today) elapsedWorkingDays++;
    }
    const avgPerWorkingDay = elapsedWorkingDays
      ? current.attempts / elapsedWorkingDays
      : current.attempts;
    monthPacing = {
      elapsedWorkingDays,
      totalWorkingDays,
      avgPerWorkingDay,
      projectedCalls: Math.round(avgPerWorkingDay * totalWorkingDays),
    };
  }

  return {
    current,
    previous,
    outcomeBreakdown,
    positiveCalls,
    positiveRateOfAnswered,
    meetingRateOfAnswered,
    callsPerMeeting,
    answeredPerMeeting,
    focusSeconds,
    callsPerHour,
    completedFollowUps,
    timeSlots,
    weekdays,
    bestTimeSlot,
    bestWeekday,
    bySource,
    byGroup,
    dailySeries,
    goalDaysCount: goalDays.length,
    achievedGoalDays,
    monthPacing,
  };
}
