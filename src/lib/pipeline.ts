import {
  Data,
  Lead,
  Status,
  dateKey,
  formatDate,
  nextStepLabels,
} from "./model";

export const pipelineStages: readonly Status[] = [
  "Återkom senare",
  "Intresserad",
  "Möte bokat",
  "Kund",
] as const;

export const activePipelineStages: readonly Status[] = [
  "Återkom senare",
  "Intresserad",
  "Möte bokat",
] as const;

export const pipelineStageMeta: Record<
  "Återkom senare" | "Intresserad" | "Möte bokat" | "Kund",
  { title: string; subtitle: string; empty: string; nextStage?: Status; nextLabel?: string }
> = {
  "Återkom senare": {
    title: "Återkom senare",
    subtitle: "Väntar på återringning",
    empty: "Inga väntande återringningar just nu.",
    nextStage: "Intresserad",
    nextLabel: "Markera Intresserad",
  },
  Intresserad: {
    title: "Intresserad",
    subtitle: "Kvalificerade möjligheter",
    empty: "Inga intresserade leads ännu. När någon vill gå vidare hamnar de här.",
    nextStage: "Möte bokat",
    nextLabel: "Boka möte",
  },
  "Möte bokat": {
    title: "Möte bokat",
    subtitle: "Bokade möten att driva i mål",
    empty: "Inga bokade möten just nu.",
    nextStage: "Kund",
    nextLabel: "Markera Kund",
  },
  Kund: {
    title: "Kund",
    subtitle: "Vunna affärer",
    empty: "Dina vunna kunder samlas här.",
  },
};

export interface PipelineActionInfo {
  label: string;
  note?: string;
  dueAt?: string;
  meetingAt?: string;
  overdue: boolean;
  needsPlan: boolean;
}

/** Finds the latest booked meeting timestamp logged for a lead. */
export function latestMeetingAt(data: Data, leadId: string): string | undefined {
  return data.calls
    .filter((c) => c.leadId === leadId && c.outcome === "Möte bokat" && c.meetingAt)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]?.meetingAt;
}

/** Computes the current CRM action state, urgency, and meeting details for a pipeline lead. */
export function pipelineActionInfo(
  data: Data,
  lead: Lead,
  now = new Date(),
): PipelineActionInfo {
  const meetingAt = latestMeetingAt(data, lead.id);
  if (lead.status === "Kund") {
    return {
      label: meetingAt ? `Möte var ${formatDate(meetingAt, true)}` : "Aktiv kund",
      meetingAt,
      overdue: false,
      needsPlan: false,
    };
  }
  const nowMs = now.getTime();
  if (lead.nextStep) {
    const overdue = new Date(lead.nextStep.dueAt).getTime() <= nowMs;
    return {
      label: `${overdue ? "Försenat: " : ""}${nextStepLabels[lead.nextStep.kind]} · ${formatDate(lead.nextStep.dueAt, true)}`,
      note: lead.nextStep.note || undefined,
      dueAt: lead.nextStep.dueAt,
      meetingAt,
      overdue,
      needsPlan: false,
    };
  }
  if (lead.nextFollowUpAt) {
    const overdue = new Date(lead.nextFollowUpAt).getTime() <= nowMs;
    return {
      label: `${overdue ? "Försenad återringning" : "Ring tillbaka"} · ${formatDate(lead.nextFollowUpAt, true)}`,
      dueAt: lead.nextFollowUpAt,
      meetingAt,
      overdue,
      needsPlan: false,
    };
  }
  if (lead.status === "Möte bokat" && meetingAt) {
    const passed = new Date(meetingAt).getTime() <= nowMs;
    return {
      label: passed
        ? `Mötet passerade ${formatDate(meetingAt, true)} · Följ upp`
        : `Möte · ${formatDate(meetingAt, true)}`,
      dueAt: meetingAt,
      meetingAt,
      overdue: passed,
      needsPlan: passed,
    };
  }
  if (lead.nextRetryAt) {
    const overdue = new Date(lead.nextRetryAt).getTime() <= nowMs;
    return {
      label: `Nästa försök · ${formatDate(lead.nextRetryAt, true)}`,
      dueAt: lead.nextRetryAt,
      meetingAt,
      overdue,
      needsPlan: false,
    };
  }
  return {
    label:
      lead.status === "Möte bokat"
        ? "Mötestid eller nästa steg saknas"
        : "Saknar nästa steg",
    meetingAt,
    overdue: false,
    needsPlan: true,
  };
}

/** Sorts pipeline leads so overdue items and leads missing a next step appear first. */
export function rankPipelineLeads(
  data: Data,
  stage: Status,
  now = new Date(),
  leads: Lead[] = data.leads,
): Lead[] {
  const stageLeads = leads.filter((l) => l.status === stage);
  if (stage === "Kund") {
    return [...stageLeads].sort((a, b) =>
      (b.lastContactedAt || b.updatedAt || b.createdAt).localeCompare(
        a.lastContactedAt || a.updatedAt || a.createdAt,
      ),
    );
  }
  return [...stageLeads].sort((a, b) => {
    const ia = pipelineActionInfo(data, a, now);
    const ib = pipelineActionInfo(data, b, now);
    const rank = (info: PipelineActionInfo) =>
      info.overdue ? 0 : info.needsPlan ? 1 : 2;
    const ra = rank(ia);
    const rb = rank(ib);
    if (ra !== rb) return ra - rb;
    if (ia.dueAt && ib.dueAt) return ia.dueAt.localeCompare(ib.dueAt);
    return (b.lastContactedAt || b.updatedAt || b.createdAt).localeCompare(
      a.lastContactedAt || a.updatedAt || a.createdAt,
    );
  });
}

/** Summarizes warm pipeline counts for the CRM header and sidebar badge. */
export function pipelineSummary(data: Data, now = new Date()) {
  const active = data.leads.filter((l) =>
    activePipelineStages.includes(l.status),
  );
  let needsAttention = 0;
  let overdue = 0;
  let upcomingMeetings = 0;
  const nowMs = now.getTime();
  for (const lead of active) {
    const info = pipelineActionInfo(data, lead, now);
    if (info.overdue || info.needsPlan) needsAttention++;
    if (info.overdue) overdue++;
    if (
      lead.status === "Möte bokat" &&
      info.meetingAt &&
      new Date(info.meetingAt).getTime() > nowMs
    ) {
      upcomingMeetings++;
    }
  }
  return {
    activeCount: active.length,
    needsAttention,
    overdue,
    upcomingMeetings,
    customersCount: data.leads.filter((l) => l.status === "Kund").length,
  };
}

/** Formats how recently a lead was contacted in plain Swedish. */
export function relativeContactAge(iso?: string, now = new Date()): string {
  if (!iso) return "Ej kontaktad";
  const today = dateKey(now);
  const day = dateKey(iso);
  if (day === today) return "Idag";
  const diffDays = Math.round(
    (new Date(today + "T12:00:00Z").getTime() -
      new Date(day + "T12:00:00Z").getTime()) /
      86400000,
  );
  if (diffDays === 1) return "Igår";
  if (diffDays > 1 && diffDays < 30) return `För ${diffDays} dgr sedan`;
  return formatDate(iso);
}
