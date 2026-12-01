import { describe, expect, it } from "vitest";
import { emptyData, makeLead } from "../src/lib/model";
import { performanceReport, periodRange } from "../src/lib/analytics";

const leadInput = (companyName: string, source = "Google Maps", groupId?: string) => ({
  companyName,
  phone: "0701234567",
  website: "",
  industry: "",
  city: "",
  contactName: "",
  notes: "",
  status: "Ej kontaktad" as const,
  source,
  groupId,
});

describe("Performance Analytics", () => {
  it("computes fair month-to-date and previous-month ranges", () => {
    const month = periodRange("month", "2026-12-15");
    expect(month.start).toBe("2026-12-01");
    expect(month.end).toBe("2026-12-15");
    expect(month.prevStart).toBe("2026-11-01");
    expect(month.prevEnd).toBe("2026-11-15");

    const prevMonth = periodRange("prevMonth", "2026-03-10");
    expect(prevMonth.start).toBe("2026-02-01");
    expect(prevMonth.end).toBe("2026-02-28");
    expect(prevMonth.prevStart).toBe("2026-01-01");
    expect(prevMonth.prevEnd).toBe("2026-01-31");
  });

  it("breaks down outcomes, time-of-day answer rates, sources, and month pacing", () => {
    const d = emptyData();
    d.groups = [
      {
        id: "g1",
        name: "Västkust",
        color: "#16724c",
        createdAt: "2026-11-01T08:00:00Z",
      },
    ];
    const l1 = makeLead(leadInput("Bolag A", "Google Maps", "g1"));
    const l2 = makeLead(leadInput("Bolag B", "Instagram"));
    d.leads = [l1, l2];

    // 4 calls in December (month):
    // 3 calls at 10:30 CET (09:30 UTC in Dec): 2 answered (1 meeting, 1 interested), 1 missed
    // 1 call at 14:30 CET (13:30 UTC in Dec): 0 answered
    d.calls = [
      {
        id: "c1",
        leadId: l1.id,
        outcome: "Möte bokat",
        notes: "",
        createdAt: "2026-12-01T09:30:00Z",
      },
      {
        id: "c2",
        leadId: l1.id,
        outcome: "Intresserad",
        notes: "",
        createdAt: "2026-12-02T09:30:00Z",
      },
      {
        id: "c3",
        leadId: l2.id,
        outcome: "Inget svar",
        notes: "",
        createdAt: "2026-12-03T09:30:00Z",
      },
      {
        id: "c4",
        leadId: l2.id,
        outcome: "Inget svar",
        notes: "",
        createdAt: "2026-12-03T13:30:00Z",
      },
      // Previous month comparison call
      {
        id: "prev1",
        leadId: l2.id,
        outcome: "Inget svar",
        notes: "",
        createdAt: "2026-11-02T09:30:00Z",
      },
    ];

    const range = periodRange("month", "2026-12-03");
    const report = performanceReport(
      d,
      range,
      new Date("2026-12-03T15:00:00Z"),
      "month",
    );

    expect(report.current.attempts).toBe(4);
    expect(report.current.answered).toBe(2);
    expect(report.current.answerRate).toBe(50);
    expect(report.current.meetings).toBe(1);
    expect(report.previous.attempts).toBe(1);
    expect(report.callsPerMeeting).toBe(4);
    expect(report.positiveCalls).toBe(2);

    // Best time slot should be 10-12 (3 calls, 2 answered = 66.7%)
    expect(report.bestTimeSlot?.key).toBe("10-12");
    expect(report.bestTimeSlot?.attempts).toBe(3);
    expect(report.bestTimeSlot?.answered).toBe(2);

    // Source breakdown
    expect(report.bySource[0]).toMatchObject({
      name: "Google Maps",
      attempts: 2,
      answered: 2,
      answerRate: 100,
      interestedAndMeetings: 2,
    });
    expect(report.byGroup.find((g) => g.name === "Västkust")?.attempts).toBe(2);

    // Month pacing: Dec 1-3, 2026 has 3 working days (Tue, Wed, Thu), total 23 weekdays in Dec 2026
    expect(report.monthPacing?.elapsedWorkingDays).toBe(3);
    expect(report.monthPacing?.totalWorkingDays).toBe(23);
    expect(report.monthPacing?.projectedCalls).toBe(Math.round((4 / 3) * 23));
  });
});
