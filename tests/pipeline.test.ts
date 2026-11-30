import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emptyData, makeLead } from "../src/lib/model";
import { logCall, startSession, undoCall } from "../src/lib/engine";
import {
  latestMeetingAt,
  pipelineActionInfo,
  pipelineSummary,
  rankPipelineLeads,
} from "../src/lib/pipeline";

const input = (companyName: string, phone = "0701234567") => ({
  companyName,
  phone,
  website: "",
  industry: "",
  city: "",
  contactName: "",
  notes: "",
  status: "Ej kontaktad" as const,
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-12T10:00:00Z"));
});

afterEach(() => vi.useRealTimers());

describe("CRM Pipeline", () => {
  it("prioritizes overdue steps and unplanned warm leads before upcoming actions", () => {
    const d = emptyData();
    const upcoming = makeLead(
      { ...input("Framtida offert"), status: "Intresserad" },
      {
        nextStep: {
          kind: "offer",
          dueAt: "2026-10-14T10:00:00Z",
          note: "Skicka pris",
        },
      },
    );
    const unplanned = makeLead({
      ...input("Saknar plan", "0702222222"),
      status: "Intresserad",
    });
    const overdue = makeLead(
      { ...input("Försenad offert", "0703333333"), status: "Intresserad" },
      {
        nextStep: {
          kind: "offer",
          dueAt: "2026-10-11T10:00:00Z",
          note: "Skulle skickats igår",
        },
      },
    );
    d.leads = [upcoming, unplanned, overdue];

    const ranked = rankPipelineLeads(d, "Intresserad", new Date());
    expect(ranked.map((l) => l.companyName)).toEqual([
      "Försenad offert",
      "Saknar plan",
      "Framtida offert",
    ]);
    const summary = pipelineSummary(d, new Date());
    expect(summary).toMatchObject({
      activeCount: 3,
      needsAttention: 2,
      overdue: 1,
      upcomingMeetings: 0,
      customersCount: 0,
    });
  });

  it("extracts meeting times and flags passed meetings for follow-up", () => {
    let d = emptyData();
    const lead = makeLead(input("Mötesbolaget"));
    d.leads = [lead];
    d = logCall(d, {
      leadId: lead.id,
      outcome: "Möte bokat",
      meetingAt: "2026-10-13T12:00:00Z",
      eventId: "meeting-1",
    }).data;

    expect(latestMeetingAt(d, lead.id)).toBe("2026-10-13T12:00:00Z");
    expect(pipelineActionInfo(d, d.leads[0], new Date())).toMatchObject({
      overdue: false,
      needsPlan: false,
    });
    expect(pipelineSummary(d, new Date()).upcomingMeetings).toBe(1);

    // Move time past the meeting
    vi.setSystemTime(new Date("2026-10-13T14:00:00Z"));
    expect(pipelineActionInfo(d, d.leads[0], new Date())).toMatchObject({
      overdue: true,
      needsPlan: true,
    });
  });

  it("logs an interested call with a planned next step and supports undo", () => {
    let d = emptyData();
    d.leads = [makeLead(input("Varmt Bolag")), makeLead(input("Nästa Bolag", "0709999999"))];
    d = startSession(d, "", d.settings.defaultStatuses);
    const sid = d.sessions[0].id;
    const firstId = d.sessions[0].currentLeadId!;

    const res = logCall(d, {
      leadId: firstId,
      sessionId: sid,
      outcome: "Intresserad",
      eventId: "int-1",
      nextStep: {
        kind: "offer",
        dueAt: "2026-10-14T09:00:00Z",
        note: "Offert till VD",
      },
    });
    d = res.data;
    expect(d.leads[0].status).toBe("Intresserad");
    expect(d.leads[0].nextStep).toEqual({
      kind: "offer",
      dueAt: "2026-10-14T09:00:00Z",
      note: "Offert till VD",
    });
    expect(d.sessions[0].currentLeadId).toBe(d.leads[1].id);

    const restored = undoCall(d, res.undo!);
    expect(restored.leads[0].status).toBe("Ej kontaktad");
    expect(restored.leads[0].nextStep).toBeUndefined();
    expect(restored.sessions[0].currentLeadId).toBe(firstId);
  });
});
