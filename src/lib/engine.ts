import {
  CallLog,
  CallingSession,
  Data,
  FollowUp,
  Lead,
  LeadInput,
  Status,
  XPEvent,
  dateKey,
  id,
  makeLead,
  outcomes,
  rankedLeads,
  sessionSeconds,
  sessionIncludesLead,
  sessionScopeValid,
  NextStep,
  nextStepSchema,
} from "./model";
import { suggestRetry } from "./lead-intelligence";

export function updateLead(data: Data, leadId: string, input: LeadInput) {
  const old = data.leads.find((l) => l.id === leadId);
  if (!old) throw new Error("Företaget finns inte längre.");
  const changed = makeLead(input, {
    ...old,
    ...input,
    updatedAt: new Date().toISOString(),
  });
  const closed = input.status === "Kund" || input.status === "Inte intresserad";
  if (closed) {
    changed.nextFollowUpAt = undefined;
    changed.nextRetryAt = undefined;
    changed.nextStep = undefined;
  }
  return {
    ...data,
    followUps: closed
      ? data.followUps.map((f) =>
        f.leadId === leadId && f.status === "pending"
          ? {
            ...f,
            status: "completed" as const,
            completedAt: changed.updatedAt,
            resolution: "closed" as const,
          }
          : f,
      )
      : data.followUps,
    leads: data.leads.map((l) => (l.id === leadId ? changed : l)),
  };
}
export function deleteLeads(data: Data, ids: string[]): Data {
  const callIds = data.calls
    .filter((c) => ids.includes(c.leadId))
    .map((c) => c.id);
  const followIds = data.followUps
    .filter((f) => ids.includes(f.leadId))
    .map((f) => f.id);
  return {
    ...data,
    leads: data.leads.filter((l) => !ids.includes(l.id)),
    calls: data.calls.filter((c) => !ids.includes(c.leadId)),
    followUps: data.followUps.filter((f) => !ids.includes(f.leadId)),
    xp: data.xp.filter(
      (e) => ![...callIds, ...followIds].includes(e.sourceEventId),
    ),
    sessions: data.sessions.map((s) => ({
      ...s,
      currentLeadId: ids.includes(s.currentLeadId || "")
        ? undefined
        : s.currentLeadId,
      visited: s.visited.filter((v) => !ids.includes(v)),
    })),
  };
}
export interface SessionFilters {
  groupId?: string;
  source?: string;
  requirePhone?: boolean;
}
export function startSession(
  data: Data,
  batch: string,
  included: Status[],
  leadId?: string,
  filters: SessionFilters = {},
): Data {
  const active = data.sessions.find((s) => s.status !== "ended");
  if (active) {
    const picked = data.leads.find((l) => l.id === leadId);
    if (!picked || sessionIncludesLead(data, picked, active))
      return changeSession(data, active.id, "active", leadId);
    data = changeSession(data, active.id, "ended");
  }
  const now = new Date().toISOString();
  const s: CallingSession = {
    id: id(),
    startedAt: now,
    activeDuration: 0,
    activeSince: now,
    status: "active",
    selectedBatch: batch,
    selectedGroup: filters.groupId,
    selectedSource: filters.source,
    requirePhone: filters.requirePhone ?? true,
    includedStatuses: included,
    visited: [],
    currentLeadId: leadId,
  };
  if (!sessionScopeValid(data, s))
    throw new Error(
      "Gruppen eller importlistan finns inte längre. Välj ett annat urval.",
    );
  if (
    leadId &&
    !data.leads.some((l) => l.id === leadId && sessionIncludesLead(data, l, s))
  )
    throw new Error("Företaget ingår inte i ringpassets urval.");
  if (!s.currentLeadId) s.currentLeadId = rankedLeads(data, s)[0]?.id;
  return { ...data, sessions: [...data.sessions, s] };
}
export function changeSession(
  data: Data,
  sessionId: string,
  status: CallingSession["status"],
  leadId?: string,
): Data {
  return {
    ...data,
    sessions: data.sessions.map((s) => {
      if (s.id !== sessionId) return s;
      if (status === "active" && !sessionScopeValid(data, s))
        throw new Error(
          "Gruppen eller importlistan har tagits bort. Ändra ringpassets urval innan du fortsätter.",
        );
      const current = data.leads.find(
        (l) => l.id === (leadId || s.currentLeadId),
      );
      const currentLeadId =
        current && sessionIncludesLead(data, current, s)
          ? current.id
          : status === "active"
            ? rankedLeads(data, s)[0]?.id
            : undefined;
      return {
        ...s,
        status,
        activeDuration: sessionSeconds(s),
        activeSince: status === "active" ? new Date().toISOString() : undefined,
        endedAt: status === "ended" ? new Date().toISOString() : undefined,
        currentLeadId,
      };
    }),
  };
}
export function configureSession(
  data: Data,
  sessionId: string,
  batch: string,
  included: Status[],
  filters: SessionFilters,
): Data {
  if (!included.length) throw new Error("Välj minst en status för ringpasset.");
  return {
    ...data,
    sessions: data.sessions.map((s) => {
      if (s.id !== sessionId || s.status === "ended") return s;
      const changed: CallingSession = {
        ...s,
        selectedBatch: batch,
        selectedGroup: filters.groupId,
        selectedSource: filters.source,
        requirePhone: filters.requirePhone ?? true,
        includedStatuses: included,
        activeDuration: sessionSeconds(s),
        status: "active",
        activeSince: new Date().toISOString(),
      };
      if (!sessionScopeValid(data, changed))
        throw new Error("Gruppen eller importlistan finns inte längre.");
      const queue = rankedLeads(data, changed);
      changed.currentLeadId = queue.some((l) => l.id === s.currentLeadId)
        ? s.currentLeadId
        : queue[0]?.id;
      return changed;
    }),
  };
}
export function refreshSessionLead(data: Data, sessionId: string): Data {
  const current = data.sessions.find((s) => s.id === sessionId);
  if (!current || current.status !== "active") return data;
  if (!sessionScopeValid(data, current))
    return changeSession(data, sessionId, "paused");
  const lead = data.leads.find((l) => l.id === current.currentLeadId);
  if (lead && sessionIncludesLead(data, lead, current)) return data;
  const next = rankedLeads(data, current)[0]?.id;
  if (next === current.currentLeadId) return data;
  return {
    ...data,
    sessions: data.sessions.map((s) =>
      s.id === sessionId ? { ...s, currentLeadId: next } : s,
    ),
  };
}
export function nextLead(
  data: Data,
  sessionId: string,
  previous = false,
  skip = true,
): Data {
  const session = data.sessions.find((s) => s.id === sessionId);
  if (!session) return data;
  if (previous) {
    const visited = [...session.visited];
    const index = visited.findLastIndex((leadId) =>
      data.leads.some(
        (l) => l.id === leadId && sessionIncludesLead(data, l, session),
      ),
    );
    if (index < 0) return data;
    const [currentLeadId] = visited.splice(index, 1);
    const leads = data.leads.map((l) =>
      l.id === currentLeadId && l.skippedInFocus
        ? {
          ...l,
          skippedInFocus: undefined,
          updatedAt: new Date().toISOString(),
        }
        : l,
    );
    return {
      ...data,
      leads,
      sessions: data.sessions.map((s) =>
        s.id === sessionId ? { ...s, visited, currentLeadId } : s,
      ),
    };
  }
  const skippedId = skip ? session.currentLeadId : undefined;
  const leads = skippedId
    ? data.leads.map((l) =>
      l.id === skippedId
        ? { ...l, skippedInFocus: true, updatedAt: new Date().toISOString() }
        : l,
    )
    : data.leads;
  const nextData = leads === data.leads ? data : { ...data, leads };
  const visited = [
    ...new Set([
      ...session.visited,
      ...(session.currentLeadId ? [session.currentLeadId] : []),
    ]),
  ];
  const currentLeadId = rankedLeads(nextData, { ...session, visited })[0]?.id;
  return {
    ...nextData,
    sessions: data.sessions.map((s) =>
      s.id === sessionId ? { ...s, visited, currentLeadId } : s,
    ),
  };
}
export interface UndoCall {
  callId: string;
  resultingLead?: Lead;
  resultingFollowUps?: FollowUp[];
  previousLead: Lead;
  previousFollowUps: FollowUp[];
  session?: CallingSession;
}
export function logCall(
  data: Data,
  args: {
    leadId: string;
    sessionId?: string;
    outcome: Status;
    eventId: string;
    followUpAt?: string;
    meetingAt?: string;
    nextStep?: NextStep;
    notes?: string;
    direction?: "incoming" | "outgoing";
  },
): { data: Data; undo?: UndoCall } {
  if (data.calls.some((c) => c.id === args.eventId)) return { data };
  if (!outcomes.includes(args.outcome))
    throw new Error("Välj ett giltigt samtalsresultat.");
  const lead = data.leads.find((l) => l.id === args.leadId);
  if (!lead) throw new Error("Företaget finns inte längre.");
  const session = data.sessions.find((s) => s.id === args.sessionId);
  if (
    args.sessionId &&
    (!session ||
      session.status !== "active" ||
      session.currentLeadId !== lead.id ||
      !sessionIncludesLead(data, lead, session))
  )
    return { data };
  const parsedStep = args.nextStep
    ? nextStepSchema.parse(args.nextStep)
    : undefined;
  if (parsedStep && new Date(parsedStep.dueAt).getTime() <= Date.now())
    throw new Error("Välj en tid i framtiden.");
  const followUpAt =
    args.followUpAt ||
    (parsedStep?.kind === "call" ? parsedStep.dueAt : undefined);
  if (
    (args.outcome === "Återkom senare" || followUpAt) &&
    (!followUpAt ||
      !Number.isFinite(new Date(followUpAt).getTime()) ||
      new Date(followUpAt).getTime() <= Date.now())
  )
    throw new Error("Välj en tid i framtiden.");
  const now = new Date().toISOString();
  const call: CallLog = {
    id: args.eventId,
    leadId: lead.id,
    sessionId: args.sessionId,
    outcome: args.outcome,
    notes: args.notes ?? lead.notes,
    createdAt: now,
    meetingAt: args.meetingAt,
    direction: args.direction || "outgoing",
  };
  const due = data.followUps.filter(
    (f) =>
      args.outcome !== "Inget svar" &&
      f.leadId === lead.id &&
      f.status === "pending" &&
      new Date(f.dueAt).getTime() <= Date.now(),
  );
  const pending = data.followUps.filter(
    (f) => f.leadId === lead.id && f.status === "pending",
  );
  const replacesFollowUps =
    !!followUpAt ||
    (!!parsedStep && parsedStep.kind !== "call") ||
    args.outcome === "Inte intresserad" ||
    args.outcome === "Kund";
  let followUps = data.followUps.map((f) =>
    due.some((d) => d.id === f.id) ||
      (replacesFollowUps && pending.some((d) => d.id === f.id))
      ? {
        ...f,
        status: "completed" as const,
        completedAt: now,
        resolution: due.some((d) => d.id === f.id)
          ? ("done" as const)
          : followUpAt || (parsedStep && parsedStep.kind !== "call")
            ? ("replaced" as const)
            : ("closed" as const),
      }
      : f,
  );
  if (followUpAt)
    followUps = [
      ...followUps,
      {
        id: id(),
        leadId: lead.id,
        dueAt: followUpAt,
        status: "pending",
        notes: parsedStep?.note || (args.notes ?? lead.notes),
        sourceCallId: call.id,
      },
    ];
  const xp: XPEvent[] = [
    {
      id: id(),
      sourceEventId: call.id,
      type: "call",
      points: 5,
      createdAt: now,
    },
  ];
  for (const f of due)
    if (!data.xp.some((e) => e.sourceEventId === f.id && e.type === "followup"))
      xp.push({
        id: id(),
        sourceEventId: f.id,
        type: "followup",
        points: 10,
        createdAt: now,
      });
  for (const [outcome, type, points] of [
    ["Möte bokat", "meeting", 30],
    ["Kund", "customer", 100],
  ] as const)
    if (
      args.outcome === outcome &&
      !data.calls.some((c) => c.leadId === lead.id && c.outcome === outcome)
    )
      xp.push({
        id: id(),
        sourceEventId: call.id,
        type,
        points,
        createdAt: now,
      });
  const nextFollowUpAt = followUps
    .filter((f) => f.leadId === lead.id && f.status === "pending")
    .sort((a, b) => a.dueAt.localeCompare(b.dueAt))[0]?.dueAt;
  let result: Data = {
    ...data,
    calls: [...data.calls, call],
    followUps,
    xp: [...data.xp, ...xp],
    leads: data.leads.map((l) =>
      l.id === lead.id
        ? {
          ...l,
          status: args.outcome,
          lastContactedAt: now,
          nextFollowUpAt,
          updatedAt: now,
          nextRetryAt: undefined,
          skippedInFocus: undefined,
          nextStep: parsedStep
            ? parsedStep
            : followUpAt
              ? {
                kind: "call",
                dueAt: followUpAt,
                note: (args.notes ?? lead.notes).slice(0, 2000),
              }
              : ["Kund", "Inte intresserad"].includes(args.outcome) ||
                (l.nextStep &&
                (l.nextStep.kind === "call" ||
                  (l.nextStep.kind === "wait" &&
                    args.direction === "incoming")) &&
                new Date(l.nextStep.dueAt) <= new Date(now) &&
                args.outcome !== "Inget svar")
              ? undefined
              : l.nextStep,
        }
        : l,
    ),
  };
  if (args.outcome === "Inget svar" && !followUpAt && !parsedStep) {
    const retry = suggestRetry(result, lead.id, new Date(now));
    result = {
      ...result,
      leads: result.leads.map((l) =>
        l.id === lead.id ? { ...l, nextRetryAt: retry } : l,
      ),
    };
  }
  if (session) result = nextLead(result, session.id, false, false);
  return {
    data: result,
    undo: {
      callId: call.id,
      resultingLead: result.leads.find((l) => l.id === lead.id),
      resultingFollowUps: result.followUps.filter((f) => f.leadId === lead.id),
      previousLead: lead,
      previousFollowUps: pending,
      session,
    },
  };
}
export function undoCall(data: Data, undo: UndoCall): Data {
  const call = data.calls.find((c) => c.id === undo.callId);
  if (!call) return data;
  const currentLead = data.leads.find((l) => l.id === call.leadId);
  if (call.leadId !== undo.previousLead.id)
    throw new Error(
      "Företaget har slagits ihop efter samtalet. Ångra sammanslagningen först.",
    );
  if (
    undo.resultingLead &&
    currentLead &&
    (currentLead.status !== undo.resultingLead.status ||
      currentLead.nextRetryAt !== undo.resultingLead.nextRetryAt ||
      JSON.stringify(currentLead.nextStep) !==
      JSON.stringify(undo.resultingLead.nextStep) ||
      JSON.stringify(data.followUps.filter((f) => f.leadId === call.leadId)) !==
      JSON.stringify(undo.resultingFollowUps))
  )
    throw new Error(
      "Nästa steg eller uppföljningarna har ändrats efter samtalet. Ångring stoppades för att bevara de senare ändringarna.",
    );
  const later = data.calls.some(
    (c, index) =>
      c.leadId === call.leadId &&
      (c.createdAt > call.createdAt || index > data.calls.indexOf(call)),
  );
  if (later)
    throw new Error(
      "Ett senare samtal finns för företaget. Ångra det senaste först.",
    );
  const restoredIds = undo.previousFollowUps
    .filter((f) =>
      data.followUps.some(
        (x) => x.id === f.id && x.completedAt === call.createdAt,
      ),
    )
    .map((f) => f.id);
  return {
    ...data,
    calls: data.calls.filter((c) => c.id !== call.id),
    leads: data.leads.map((l) =>
      l.id === call.leadId
        ? {
          ...l,
          status: undo.previousLead.status,
          lastContactedAt: undo.previousLead.lastContactedAt,
          nextFollowUpAt: undo.previousLead.nextFollowUpAt,
          nextRetryAt: undo.previousLead.nextRetryAt,
          nextStep: undo.previousLead.nextStep,
          skippedInFocus: undo.previousLead.skippedInFocus,
        }
        : l,
    ),
    followUps: data.followUps
      .filter((f) => f.sourceCallId !== call.id)
      .map((f) =>
        restoredIds.includes(f.id)
          ? undo.previousFollowUps.find((x) => x.id === f.id)!
          : f,
      ),
    xp: data.xp.filter(
      (e) =>
        e.sourceEventId !== call.id && !restoredIds.includes(e.sourceEventId),
    ),
    sessions: data.sessions.map((s) =>
      s.id === undo.session?.id && s.status !== "ended"
        ? {
          ...s,
          currentLeadId: data.leads.some(
            (l) => l.id === call.leadId && sessionIncludesLead(data, l, s),
          )
            ? call.leadId
            : s.currentLeadId,
          visited: s.visited.filter((v) => v !== call.leadId),
        }
        : s,
    ),
  };
}
export function completeFollowUp(data: Data, followId: string): Data {
  const f = data.followUps.find((f) => f.id === followId);
  if (!f || f.status === "completed") return data;
  const now = new Date().toISOString();
  const followUps = data.followUps.map((x) =>
    x.id === f.id
      ? {
        ...x,
        status: "completed" as const,
        completedAt: now,
        resolution: "done" as const,
      }
      : x,
  );
  const next = followUps
    .filter((x) => x.leadId === f.leadId && x.status === "pending")
    .sort((a, b) => a.dueAt.localeCompare(b.dueAt))[0]?.dueAt;
  return {
    ...data,
    followUps,
    leads: data.leads.map((l) =>
      l.id === f.leadId
        ? {
          ...l,
          nextFollowUpAt: next,
          nextStep:
            l.nextStep?.kind === "call" && l.nextStep.dueAt === f.dueAt
              ? next
                ? { ...l.nextStep, dueAt: next }
                : undefined
              : l.nextStep,
        }
        : l,
    ),
    xp: data.xp.some((e) => e.sourceEventId === f.id)
      ? data.xp
      : [
        ...data.xp,
        {
          id: id(),
          sourceEventId: f.id,
          type: "followup",
          points: 10,
          createdAt: now,
        },
      ],
  };
}
export function reschedule(data: Data, followId: string, dueAt: string): Data {
  const f = data.followUps.find((f) => f.id === followId);
  if (!f) throw new Error("Uppföljningen finns inte längre.");
  if (
    !Number.isFinite(new Date(dueAt).getTime()) ||
    new Date(dueAt).getTime() <= Date.now()
  )
    throw new Error("Välj en tid i framtiden.");
  const followUps = data.followUps.map((x) =>
    x.id === followId ? { ...x, dueAt } : x,
  );
  return {
    ...data,
    followUps,
    leads: data.leads.map((l) =>
      l.id === f.leadId
        ? {
          ...l,
          nextFollowUpAt: followUps
            .filter((x) => x.leadId === l.id && x.status === "pending")
            .sort((a, b) => a.dueAt.localeCompare(b.dueAt))[0]?.dueAt,
          nextRetryAt: undefined,
          nextStep:
            l.nextStep?.kind === "call"
              ? { ...l.nextStep, dueAt }
              : l.nextStep,
        }
        : l,
    ),
  };
}
export function scheduleFollowUp(
  data: Data,
  leadId: string,
  dueAt: string,
  notes = "",
): Data {
  if (!data.leads.some((l) => l.id === leadId))
    throw new Error("Företaget finns inte längre.");
  if (
    !Number.isFinite(new Date(dueAt).getTime()) ||
    new Date(dueAt).getTime() <= Date.now()
  )
    throw new Error("Välj en tid i framtiden.");
  const now = new Date().toISOString();
  return {
    ...data,
    followUps: [
      ...data.followUps.map((f) =>
        f.leadId === leadId && f.status === "pending"
          ? {
            ...f,
            status: "completed" as const,
            completedAt: now,
            resolution: "replaced" as const,
          }
          : f,
      ),
      { id: id(), leadId, dueAt, notes, status: "pending" },
    ],
    leads: data.leads.map((l) =>
      l.id === leadId
        ? {
          ...l,
          nextFollowUpAt: dueAt,
          nextRetryAt: undefined,
          nextStep: { kind: "call", dueAt, note: notes.slice(0, 2000) },
          updatedAt: now,
        }
        : l,
    ),
  };
}
export function setNextStep(data: Data, leadId: string, input: NextStep): Data {
  const step = nextStepSchema.parse(input);
  const lead = data.leads.find((l) => l.id === leadId);
  if (!lead) throw new Error("Företaget finns inte längre.");
  if (["Kund", "Inte intresserad"].includes(lead.status))
    throw new Error(
      "Öppna leadet igen genom att ändra status innan du bokar ett nästa steg.",
    );
  if (new Date(step.dueAt).getTime() <= Date.now())
    throw new Error("Välj en tid i framtiden.");
  if (step.kind === "call")
    return scheduleFollowUp(data, leadId, step.dueAt, step.note);
  const now = new Date().toISOString();
  return {
    ...data,
    leads: data.leads.map((l) =>
      l.id === leadId
        ? {
          ...l,
          nextStep: step,
          nextRetryAt: undefined,
          nextFollowUpAt: undefined,
          updatedAt: now,
        }
        : l,
    ),
    followUps: data.followUps.map((f) =>
      f.leadId === leadId && f.status === "pending"
        ? {
          ...f,
          status: "completed" as const,
          completedAt: now,
          resolution: "replaced" as const,
        }
        : f,
    ),
  };
}
export function completeNextStep(data: Data, leadId: string): Data {
  const lead = data.leads.find((l) => l.id === leadId);
  if (!lead?.nextStep) return data;
  if (lead.nextStep.kind === "call") {
    return data.followUps
      .filter(
        (f) =>
          f.leadId === leadId &&
          f.status === "pending" &&
          f.dueAt === lead.nextStep!.dueAt,
      )
      .reduce((d, f) => completeFollowUp(d, f.id), data);
  }
  return {
    ...data,
    leads: data.leads.map((l) =>
      l.id === leadId
        ? { ...l, nextStep: undefined, updatedAt: new Date().toISOString() }
        : l,
    ),
  };
}
export function completedThisWeek(data: Data, start: string) {
  return data.followUps.filter(
    (f) =>
      f.completedAt &&
      (!f.resolution || f.resolution === "done") &&
      dateKey(f.completedAt) >= start,
  ).length;
}
