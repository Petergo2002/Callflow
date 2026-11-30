"use client";
import { useDeferredValue, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  AlertCircle,
  ArrowRight,
  CalendarCheck,
  Check,
  Clock3,
  Kanban,
  Phone,
  Search,
  Sparkles,
  User,
} from "lucide-react";
import { useStore } from "@/lib/store";
import { Lead, Status, statuses } from "@/lib/model";
import { completeNextStep, updateLead } from "@/lib/engine";
import { matchesLead } from "@/lib/lead-search";
import {
  pipelineActionInfo,
  pipelineStageMeta,
  pipelineStages,
  pipelineSummary,
  rankPipelineLeads,
  relativeContactAge,
} from "@/lib/pipeline";
import { Button } from "./ui/button";
import { Empty, StatusBadge } from "./shared";

type PipelineFilter = "all" | "attention" | "meetings";

export function Pipeline({
  onOpen,
  onCall,
}: {
  onOpen: (lead: Lead) => void;
  onCall: (id: string) => void;
}) {
  const { data, mutate } = useStore();
  const params = useSearchParams();
  const stageParam = params.get("stage");
  const initialStage = pipelineStages.includes(stageParam as Status)
    ? (stageParam as Status)
    : "";

  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);

  const [query, setQuery] = useState("");
  const deferred = useDeferredValue(query);
  const [group, setGroup] = useState("");
  const [filter, setFilter] = useState<PipelineFilter>("all");
  const [focusStage, setFocusStage] = useState<Status | "">(initialStage);
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dragOverStage, setDragOverStage] = useState<Status | null>(null);
  const [feedback, setFeedback] = useState("");

  const nowDate = useMemo(() => new Date(now), [now]);

  const summary = useMemo(
    () => (data ? pipelineSummary(data, nowDate) : null),
    [data, nowDate],
  );

  const visibleLeads = useMemo(() => {
    if (!data) return [];
    const nowMs = nowDate.getTime();
    return data.leads.filter((l) => {
      if (!pipelineStages.includes(l.status)) return false;
      if (focusStage && l.status !== focusStage) return false;
      if (group && (group === "__none__" ? !!l.groupId : l.groupId !== group))
        return false;
      if (deferred && !matchesLead(l, deferred)) return false;
      if (filter === "attention") {
        if (l.status === "Kund") return false;
        const info = pipelineActionInfo(data, l, nowDate);
        return info.overdue || info.needsPlan;
      }
      if (filter === "meetings") {
        if (l.status !== "Möte bokat") return false;
        const info = pipelineActionInfo(data, l, nowDate);
        return !!info.meetingAt && new Date(info.meetingAt).getTime() > nowMs;
      }
      return true;
    });
  }, [data, focusStage, group, deferred, filter, nowDate]);

  if (!data || !summary) return null;

  function moveStage(lead: Lead, nextStatus: Status) {
    if (lead.status === nextStatus) return;
    const ok = mutate((d) =>
      updateLead(d, lead.id, { ...lead, status: nextStatus }),
    );
    if (ok) {
      setFeedback(`${lead.companyName} flyttades till ${nextStatus}.`);
    }
  }

  const displayedStages = focusStage ? [focusStage] : pipelineStages;
  const totalInPipeline = data.leads.filter((l) =>
    pipelineStages.includes(l.status),
  ).length;

  return (
    <>
      <div className="page-heading">
        <div>
          <div className="eyebrow muted mb-2">CRM & Affärer</div>
          <h1>Pipeline</h1>
          <p>
            Alla dina varma leads, bokade möten och kunder – ordnade efter vad
            som behöver ditt nästa steg.
          </p>
        </div>
        <Button asChild>
          <Link href="/focus">
            <Phone size={14} />
            Starta ringpass
          </Link>
        </Button>
      </div>

      <div className="pipeline-stats" role="group" aria-label="Pipeline-filter">
        <button
          type="button"
          className={`pipeline-stat ${filter === "all" && !focusStage ? "active" : ""}`}
          onClick={() => {
            setFilter("all");
            setFocusStage("");
          }}
        >
          <span className="pipeline-stat-label">
            <Kanban size={13} />
            Aktiva i pipeline
          </span>
          <strong>{summary.activeCount}</strong>
          <small>Återkom · Intresserad · Möte</small>
        </button>

        <button
          type="button"
          className={`pipeline-stat ${filter === "attention" ? "active" : ""} ${summary.needsAttention > 0 ? "attention" : ""}`}
          onClick={() => {
            setFocusStage("");
            setFilter((cur) => (cur === "attention" ? "all" : "attention"));
          }}
        >
          <span className="pipeline-stat-label">
            <AlertCircle size={13} />
            Behöver åtgärd
          </span>
          <strong>{summary.needsAttention}</strong>
          <small>
            {summary.overdue > 0
              ? `${summary.overdue} försenade`
              : "Saknar nästa steg eller passerat"}
          </small>
        </button>

        <button
          type="button"
          className={`pipeline-stat ${filter === "meetings" ? "active" : ""}`}
          onClick={() => {
            setFocusStage("");
            setFilter((cur) => (cur === "meetings" ? "all" : "meetings"));
          }}
        >
          <span className="pipeline-stat-label">
            <CalendarCheck size={13} />
            Kommande möten
          </span>
          <strong>{summary.upcomingMeetings}</strong>
          <small>Inbokade tider</small>
        </button>

        <button
          type="button"
          className={`pipeline-stat ${focusStage === "Kund" ? "active" : ""}`}
          onClick={() => {
            setFilter("all");
            setFocusStage((cur) => (cur === "Kund" ? "" : "Kund"));
          }}
        >
          <span className="pipeline-stat-label">
            <Sparkles size={13} />
            Vunna kunder
          </span>
          <strong>{summary.customersCount}</strong>
          <small>Klicka för att filtrera</small>
        </button>
      </div>

      <div className="toolbar">
        <div className="search-field">
          <Search size={15} />
          <input
            aria-label="Sök i pipeline"
            placeholder="Sök företag, kontakt, telefon eller anteckning…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <select
          aria-label="Filtrera grupp i pipeline"
          value={group}
          onChange={(e) => setGroup(e.target.value)}
        >
          <option value="">Alla grupper</option>
          <option value="__none__">Utan grupp</option>
          {data.groups.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
        </select>
        {focusStage && (
          <Button
            size="sm"
            variant="secondary"
            onClick={() => setFocusStage("")}
          >
            Visa alla kolumner
          </Button>
        )}
        {(filter !== "all" || query || group || focusStage) && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setFilter("all");
              setQuery("");
              setGroup("");
              setFocusStage("");
            }}
          >
            Rensa filter
          </Button>
        )}
      </div>

      {feedback && (
        <div className="pipeline-feedback" role="status">
          <span>{feedback}</span>
          <button
            type="button"
            className="table-link"
            onClick={() => setFeedback("")}
          >
            Dölj
          </button>
        </div>
      )}

      {totalInPipeline === 0 ? (
        <div className="panel">
          <Empty
            title="Din pipeline är tom ännu."
            description="Så fort ett samtal blir Återkom senare, Intresserad, Möte bokat eller Kund hamnar företaget här så att du lätt kan driva affären vidare."
          />
          <div className="flex justify-center pb-6">
            <Button asChild>
              <Link href="/focus">
                <Phone size={14} />
                Starta ringpass
              </Link>
            </Button>
          </div>
        </div>
      ) : (
        <div
          className={`pipeline-board ${displayedStages.length === 1 ? "single" : ""}`}
        >
          {displayedStages.map((stage) => {
            const meta =
              pipelineStageMeta[
                stage as "Återkom senare" | "Intresserad" | "Möte bokat" | "Kund"
              ];
            const cards = rankPipelineLeads(data, stage, nowDate, visibleLeads);
            const isDropTarget = dragOverStage === stage && draggedId !== null;
            return (
              <section
                key={stage}
                aria-label={`Kolumn ${meta.title}`}
                className={`pipeline-column ${isDropTarget ? "drag-over" : ""}`}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (dragOverStage !== stage) setDragOverStage(stage);
                }}
                onDragLeave={() => {
                  if (dragOverStage === stage) setDragOverStage(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOverStage(null);
                  const id = e.dataTransfer.getData("text/plain") || draggedId;
                  setDraggedId(null);
                  const dropped = data.leads.find((l) => l.id === id);
                  if (dropped && dropped.status !== stage)
                    moveStage(dropped, stage);
                }}
              >
                <header className="pipeline-col-head">
                  <div>
                    <div className="flex">
                      <StatusBadge status={stage} />
                      <span className="key">{cards.length}</span>
                    </div>
                    <p>{meta.subtitle}</p>
                  </div>
                </header>

                <div className="pipeline-cards">
                  {cards.length === 0 ? (
                    <p className="pipeline-col-empty">{meta.empty}</p>
                  ) : (
                    cards.map((lead) => {
                      const info = pipelineActionInfo(data, lead, nowDate);
                      const groupObj = data.groups.find(
                        (g) => g.id === lead.groupId,
                      );
                      const callsCount = data.calls.filter(
                        (c) => c.leadId === lead.id,
                      ).length;
                      return (
                        <article
                          key={lead.id}
                          draggable
                          onDragStart={(e) => {
                            setDraggedId(lead.id);
                            e.dataTransfer.setData("text/plain", lead.id);
                            e.dataTransfer.effectAllowed = "move";
                          }}
                          onDragEnd={() => {
                            setDraggedId(null);
                            setDragOverStage(null);
                          }}
                          className={`pipeline-card ${draggedId === lead.id ? "dragging" : ""} ${info.overdue ? "is-overdue" : info.needsPlan ? "is-unplanned" : ""}`}
                        >
                          <div className="pipeline-card-top">
                            <button
                              type="button"
                              className="pipeline-card-title"
                              onClick={() => onOpen(lead)}
                            >
                              {lead.companyName}
                            </button>
                            <span className="pipeline-card-age">
                              {relativeContactAge(lead.lastContactedAt, nowDate)}
                            </span>
                          </div>

                          {(lead.contactName || lead.city || groupObj) && (
                            <div className="pipeline-card-meta">
                              {lead.contactName && (
                                <span>
                                  <User size={11} />
                                  {lead.contactName}
                                </span>
                              )}
                              {lead.city && <span>{lead.city}</span>}
                              {groupObj && (
                                <span className="pipeline-group-tag">
                                  <i
                                    style={{ backgroundColor: groupObj.color }}
                                  />
                                  {groupObj.name}
                                </span>
                              )}
                            </div>
                          )}

                          <div
                            className={`pipeline-next-step ${info.overdue ? "overdue" : info.needsPlan ? "needs-plan" : ""}`}
                          >
                            <Clock3 size={12} />
                            <span>{info.label}</span>
                            {lead.nextStep && (
                              <button
                                type="button"
                                className="pipeline-done-btn"
                                title="Markera nästa steg klart"
                                aria-label={`Markera nästa steg klart för ${lead.companyName}`}
                                onClick={() => {
                                  if (mutate((d) => completeNextStep(d, lead.id)))
                                    setFeedback(
                                      `Nästa steg klart för ${lead.companyName}.`,
                                    );
                                }}
                              >
                                <Check size={12} />
                              </button>
                            )}
                          </div>

                          {(info.note || lead.notes) && (
                            <p className="pipeline-card-note">
                              {info.note || lead.notes}
                            </p>
                          )}

                          <div className="pipeline-card-footer">
                            <div className="pipeline-card-links">
                              {lead.phone ? (
                                <button
                                  type="button"
                                  className="btn btn-secondary btn-sm"
                                  title={`Ring ${lead.phone} i fokusläge`}
                                  onClick={() => onCall(lead.id)}
                                >
                                  <Phone size={12} />
                                  Ring
                                </button>
                              ) : null}
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                onClick={() => onOpen(lead)}
                              >
                                {info.needsPlan ? "Planera" : "Öppna"}
                                {callsCount > 0 ? ` (${callsCount})` : ""}
                              </button>
                            </div>

                            <div className="pipeline-card-move">
                              {meta.nextStage && (
                                <button
                                  type="button"
                                  className="pipeline-advance-btn"
                                  title={`Flytta till ${meta.nextStage}`}
                                  onClick={() => moveStage(lead, meta.nextStage!)}
                                >
                                  {meta.nextLabel}
                                  <ArrowRight size={11} />
                                </button>
                              )}
                              <select
                                aria-label={`Ändra steg för ${lead.companyName}`}
                                value={lead.status}
                                onChange={(e) =>
                                  moveStage(lead, e.target.value as Status)
                                }
                              >
                                {statuses.map((s) => (
                                  <option key={s} value={s}>
                                    {s}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </div>
                        </article>
                      );
                    })
                  )}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </>
  );
}
