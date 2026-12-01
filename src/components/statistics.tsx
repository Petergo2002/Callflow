"use client";
import { useMemo, useState } from "react";
import {
  ArrowDownRight,
  ArrowUpRight,
  Award,
  CalendarDays,
  Clock3,
  Flame,
  Phone,
  PhoneIncoming,
  Target,
  TrendingUp,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
} from "recharts";
import { Data, dateKey, shiftDate, streak } from "@/lib/model";
import {
  AnalyticsPeriod,
  performanceReport,
  periodRange,
} from "@/lib/analytics";
import { duration, StatusBadge } from "./shared";
import { Button } from "./ui/button";

const periodOptions: { id: AnalyticsPeriod; label: string }[] = [
  { id: "today", label: "Idag" },
  { id: "week", label: "Vecka" },
  { id: "month", label: "Denna månad" },
  { id: "prevMonth", label: "Förra månaden" },
  { id: "last30", label: "30 dgr" },
  { id: "custom", label: "Egen" },
];

function DeltaBadge({
  current,
  previous,
  unit = "",
  decimals = 0,
}: {
  current: number;
  previous: number;
  unit?: string;
  decimals?: number;
}) {
  const diff = current - previous;
  if (Math.abs(diff) < 0.05) {
    return <span className="delta-pill neutral">Oförändrat</span>;
  }
  const up = diff > 0;
  const formatted = `${up ? "+" : ""}${decimals ? diff.toFixed(decimals) : Math.round(diff)}${unit}`;
  return (
    <span className={`delta-pill ${up ? "up" : "down"}`}>
      {up ? <ArrowUpRight size={11} /> : <ArrowDownRight size={11} />}
      {formatted}
    </span>
  );
}

export function Statistics({ data }: { data: Data }) {
  const [period, setPeriod] = useState<AnalyticsPeriod>("month");
  const today = dateKey();
  const [customStart, setCustomStart] = useState(shiftDate(today, -29));
  const [customEnd, setCustomEnd] = useState(today);
  const [timingView, setTimingView] = useState<"hours" | "weekdays">("hours");
  const [sourceView, setSourceView] = useState<"source" | "group">("source");

  const range = useMemo(
    () => periodRange(period, today, customStart, customEnd),
    [period, today, customStart, customEnd],
  );
  const valid = !!range.start && !!range.end && range.start <= range.end;
  const report = useMemo(
    () =>
      performanceReport(
        data,
        valid
          ? range
          : {
              ...range,
              start: today,
              end: today,
              days: 1,
            },
        new Date(),
        period,
      ),
    [data, range, valid, today, period],
  );

  const timingRows =
    timingView === "hours" ? report.timeSlots : report.weekdays;
  const dimensionRows =
    sourceView === "source" ? report.bySource : report.byGroup;
  const maxOutcomeCount = Math.max(
    1,
    ...report.outcomeBreakdown.map((o) => o.count),
  );
  const maxTimingAttempts = Math.max(1, ...timingRows.map((t) => t.attempts));

  return (
    <>
      <div className="page-heading">
        <div>
          <div className="eyebrow muted mb-2">Prestanda & Insikter</div>
          <h1>Se vad som för dig framåt.</h1>
          <p>
            Följ samtal, svarsfrekvens, möten och vilka tider eller listor som
            ger bäst utdelning.
          </p>
        </div>
        <div className="analytics-period-wrap">
          <div
            className="period-pills"
            role="group"
            aria-label="Statistikperiod"
          >
            {periodOptions.map((opt) => (
              <Button
                key={opt.id}
                size="sm"
                variant={period === opt.id ? "default" : "secondary"}
                onClick={() => setPeriod(opt.id)}
              >
                {opt.label}
              </Button>
            ))}
          </div>
          {period === "custom" && (
            <div className="period-control">
              <CalendarDays size={14} className="muted" />
              <input
                type="date"
                aria-label="Från datum"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
              />
              <input
                type="date"
                aria-label="Till datum"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
              />
            </div>
          )}
        </div>
      </div>

      {!valid || range.days > 3660 ? (
        <div className="error-box">Välj en giltig period på högst tio år.</div>
      ) : (
        <>
          <div className="metrics-row mb-6">
            <div className="metric">
              <div className="metric-title">
                <Phone size={13} />
                Samtalsförsök
              </div>
              <div className="metric-value-row">
                <span className="metric-value">{report.current.attempts}</span>
                <DeltaBadge
                  current={report.current.attempts}
                  previous={report.previous.attempts}
                />
              </div>
              <div className="metric-sub">
                {report.current.unique} unika företag ·{" "}
                {range.comparisonLabel}
              </div>
            </div>

            <div className="metric">
              <div className="metric-title">
                <PhoneIncoming size={13} />
                Besvarade samtal
              </div>
              <div className="metric-value-row">
                <span className="metric-value">{report.current.answered}</span>
                <DeltaBadge
                  current={report.current.answerRate}
                  previous={report.previous.answerRate}
                  unit=" %e"
                  decimals={1}
                />
              </div>
              <div className="metric-sub good">
                {report.current.answerRate.toFixed(1)} % svarsfrekvens
              </div>
            </div>

            <div className="metric">
              <div className="metric-title">
                <TrendingUp size={13} />
                Möten bokade
              </div>
              <div className="metric-value-row">
                <span className="metric-value">{report.current.meetings}</span>
                <DeltaBadge
                  current={report.current.meetings}
                  previous={report.previous.meetings}
                />
              </div>
              <div className="metric-sub good">
                {report.callsPerMeeting
                  ? `${report.callsPerMeeting.toFixed(1)} samtal per möte`
                  : `${report.current.conversion.toFixed(1)} % av försöken`}
              </div>
            </div>

            <div className="metric">
              <div className="metric-title">
                <Target size={13} />
                Nya kunder
              </div>
              <div className="metric-value-row">
                <span className="metric-value">{report.current.customers}</span>
                <DeltaBadge
                  current={report.current.customers}
                  previous={report.previous.customers}
                />
              </div>
              <div className="metric-sub">
                {report.positiveCalls} positiva samtal totalt
              </div>
            </div>
          </div>

          <div className="analytics-insights mb-6">
            <div className="insight-card">
              <span className="insight-label">
                <TrendingUp size={13} />
                {report.monthPacing ? "Månadstakt" : "Dagsmål"}
              </span>
              {report.monthPacing ? (
                <>
                  <strong>
                    ~{report.monthPacing.projectedCalls} samtal
                  </strong>
                  <small>
                    Snitt {report.monthPacing.avgPerWorkingDay.toFixed(1)}{" "}
                    samtal/arbetsdag ({report.monthPacing.elapsedWorkingDays} av{" "}
                    {report.monthPacing.totalWorkingDays} arbetsdagar)
                  </small>
                </>
              ) : (
                <>
                  <strong>
                    {report.goalDaysCount
                      ? Math.round(
                          (report.achievedGoalDays / report.goalDaysCount) *
                            100,
                        )
                      : 0}{" "}
                    % måluppfyllnad
                  </strong>
                  <small>
                    {report.achievedGoalDays} av {report.goalDaysCount}{" "}
                    arbetsdagar nådde dagsmålet
                  </small>
                </>
              )}
            </div>

            <div className="insight-card">
              <span className="insight-label">
                <Clock3 size={13} />
                Bästa ringtid
              </span>
              {report.bestTimeSlot ? (
                <>
                  <strong>
                    kl {report.bestTimeSlot.label} (
                    {report.bestTimeSlot.answerRate.toFixed(0)} % svar)
                  </strong>
                  <small>
                    {report.bestTimeSlot.answered} svar av{" "}
                    {report.bestTimeSlot.attempts} samtal i perioden
                  </small>
                </>
              ) : (
                <>
                  <strong>Samlar data</strong>
                  <small>
                    Minst 3 samtal i samma tidsfönster behövs för ranking
                  </small>
                </>
              )}
            </div>

            <div className="insight-card">
              <span className="insight-label">
                <Award size={13} />
                Bästa ringdag
              </span>
              {report.bestWeekday ? (
                <>
                  <strong>
                    {report.bestWeekday.label} (
                    {report.bestWeekday.answerRate.toFixed(0)} % svar)
                  </strong>
                  <small>
                    {report.bestWeekday.answered} svar ·{" "}
                    {report.bestWeekday.meetings} bokade möten
                  </small>
                </>
              ) : (
                <>
                  <strong>Samlar data</strong>
                  <small>
                    Minst 3 samtal på en veckodag behövs för ranking
                  </small>
                </>
              )}
            </div>

            <div className="insight-card">
              <span className="insight-label">
                <Flame size={13} />
                Fokus & tempo
              </span>
              <strong>
                {report.focusSeconds > 0
                  ? duration(report.focusSeconds)
                  : "0m 00s"}
              </strong>
              <small>
                {report.callsPerHour
                  ? `${Math.round(report.callsPerHour)} samtal/timme`
                  : "Inga avslutade fokusminuter ännu"}{" "}
                · {report.completedFollowUps} uppföljningar klara ·{" "}
                {streak(data)} dgr streak
              </small>
            </div>
          </div>

          <section className="panel">
            <div className="panel-header">
              <div>
                <h2>Samtal och svar över tid</h2>
                <p>
                  {range.start} — {range.end} · Europe/Stockholm
                </p>
              </div>
              <div className="flex">
                <span className="analytics-legend">
                  <i className="dot-answered" /> Besvarade
                </span>
                <span className="analytics-legend">
                  <i className="dot-missed" /> Inget svar
                </span>
                <span className="badge badge-green">
                  {report.current.attempts} samtal
                </span>
              </div>
            </div>
            <div className="panel-body">
              <div className="analytics-chart">
                <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                  <BarChart
                    data={report.dailySeries}
                    barSize={report.dailySeries.length > 14 ? 15 : 28}
                    margin={{ top: 10, right: 5, left: 5, bottom: 0 }}
                  >
                    <CartesianGrid
                      vertical={false}
                      stroke="var(--line)"
                      strokeDasharray="3 4"
                    />
                    <XAxis
                      dataKey="label"
                      axisLine={false}
                      tickLine={false}
                      tick={{ fontSize: 10, fill: "var(--muted)" }}
                      dy={7}
                    />
                    <Tooltip
                      cursor={{ fill: "var(--surface2)" }}
                      contentStyle={{
                        background: "var(--surface)",
                        border: "1px solid var(--line)",
                        borderRadius: 7,
                        fontSize: 12,
                      }}
                      labelFormatter={(_, payload) =>
                        payload?.[0]?.payload?.day || ""
                      }
                      formatter={(value, name) => [
                        value,
                        name === "answered"
                          ? "Besvarade"
                          : name === "unanswered"
                            ? "Inget svar"
                            : "Samtal",
                      ]}
                    />
                    <Bar
                      dataKey="answered"
                      stackId="calls"
                      fill="var(--green)"
                      radius={[0, 0, 0, 0]}
                    />
                    <Bar
                      dataKey="unanswered"
                      stackId="calls"
                      fill="#bbd3c2"
                      radius={[4, 4, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              {range.days > 62 && (
                <p className="footnote">
                  Diagrammet visar de senaste 62 dagarna i perioden. Nyckeltalen
                  avser hela perioden.
                </p>
              )}
            </div>
          </section>

          <div className="analytics-columns">
            <section className="panel">
              <div className="panel-header">
                <div>
                  <h2>Samtalstratt & utfall</h2>
                  <p>Från uppringning till möte och kund.</p>
                </div>
                <span className="muted text-xs">
                  {report.positiveRateOfAnswered.toFixed(0)} % positiva av svar
                </span>
              </div>
              <div className="panel-body">
                <div className="funnel-strip">
                  <div>
                    <span>Försök</span>
                    <strong>{report.current.attempts}</strong>
                  </div>
                  <div>
                    <span>Besvarade</span>
                    <strong>
                      {report.current.answered}{" "}
                      <small>
                        ({report.current.answerRate.toFixed(0)} %)
                      </small>
                    </strong>
                  </div>
                  <div>
                    <span>Positiva</span>
                    <strong>
                      {report.positiveCalls}{" "}
                      <small>
                        ({report.positiveRateOfAnswered.toFixed(0)} %)
                      </small>
                    </strong>
                  </div>
                  <div>
                    <span>Möten</span>
                    <strong>
                      {report.current.meetings}{" "}
                      <small>
                        ({report.meetingRateOfAnswered.toFixed(0)} % av svar)
                      </small>
                    </strong>
                  </div>
                </div>

                <div className="outcome-bars">
                  {report.outcomeBreakdown.map((item) => (
                    <div className="outcome-bar-row" key={item.outcome}>
                      <div className="outcome-bar-head">
                        <StatusBadge status={item.outcome} />
                        <span>
                          <strong>{item.count}</strong>{" "}
                          <small className="muted">
                            ({item.share.toFixed(0)} %)
                          </small>
                        </span>
                      </div>
                      <div className="outcome-bar-track">
                        <div
                          className="outcome-bar-fill"
                          style={{
                            width: `${item.count ? Math.max(4, (item.count / maxOutcomeCount) * 100) : 0}%`,
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </section>

            <section className="panel">
              <div className="panel-header">
                <div>
                  <h2>När svarar folk bäst?</h2>
                  <p>Svarsfrekvens och möten uppdelat på tid.</p>
                </div>
                <div className="flex">
                  <Button
                    size="sm"
                    variant={timingView === "hours" ? "default" : "secondary"}
                    onClick={() => setTimingView("hours")}
                  >
                    Tid på dagen
                  </Button>
                  <Button
                    size="sm"
                    variant={timingView === "weekdays" ? "default" : "secondary"}
                    onClick={() => setTimingView("weekdays")}
                  >
                    Veckodag
                  </Button>
                </div>
              </div>
              <div className="panel-body">
                <div className="timing-list">
                  {timingRows.map((row) => (
                    <div className="timing-row" key={row.key}>
                      <span className="timing-label">{row.label}</span>
                      <div className="timing-bar-wrap">
                        <div
                          className="timing-bar-total"
                          style={{
                            width: `${row.attempts ? Math.max(6, (row.attempts / maxTimingAttempts) * 100) : 0}%`,
                          }}
                        >
                          <div
                            className="timing-bar-answered"
                            style={{
                              width: `${row.attempts ? (row.answered / row.attempts) * 100 : 0}%`,
                            }}
                          />
                        </div>
                      </div>
                      <span className="timing-meta">
                        {row.attempts > 0 ? (
                          <>
                            <strong>{row.answerRate.toFixed(0)} %</strong>{" "}
                            <small className="muted">
                              ({row.answered}/{row.attempts})
                            </small>
                          </>
                        ) : (
                          <small className="muted">—</small>
                        )}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </section>
          </div>

          <section className="panel mt-6">
            <div className="panel-header">
              <div>
                <h2>Prestanda per lista & källa</h2>
                <p>Vilka källor eller grupper ger högst svarsfrekvens och flest möten.</p>
              </div>
              <div className="flex">
                <Button
                  size="sm"
                  variant={sourceView === "source" ? "default" : "secondary"}
                  onClick={() => setSourceView("source")}
                >
                  Per källa
                </Button>
                <Button
                  size="sm"
                  variant={sourceView === "group" ? "default" : "secondary"}
                  onClick={() => setSourceView("group")}
                >
                  Per grupp
                </Button>
              </div>
            </div>
            <div className="panel-body">
              {dimensionRows.length === 0 ? (
                <p className="footnote">
                  Inga samtal registrerade i den valda perioden ännu.
                </p>
              ) : (
                <div className="analytics-table-wrap">
                  <table className="analytics-table">
                    <thead>
                      <tr>
                        <th>{sourceView === "source" ? "Källa" : "Grupp"}</th>
                        <th>Samtal</th>
                        <th>Besvarade</th>
                        <th>Svarsfrekvens</th>
                        <th>Intresserade & Möten</th>
                        <th>Kunder</th>
                      </tr>
                    </thead>
                    <tbody>
                      {dimensionRows.map((row) => (
                        <tr key={row.id}>
                          <td>
                            <span className="pipeline-group-tag">
                              {row.color && (
                                <i style={{ backgroundColor: row.color }} />
                              )}
                              <strong>{row.name}</strong>
                            </span>
                          </td>
                          <td>{row.attempts}</td>
                          <td>{row.answered}</td>
                          <td>{row.answerRate.toFixed(1)} %</td>
                          <td>{row.interestedAndMeetings}</td>
                          <td>{row.customers}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>

          <p className="footnote">
            Ett försök räknas först när ett resultat registreras. Alla utfall
            utom ”Inget svar” räknas som besvarade. Möten och nya kunder räknas
            vid företagets första registrerade utfall. Jämförelserna ställs mot
            motsvarande föregående period i svensk tid (Europe/Stockholm).
          </p>
        </>
      )}
    </>
  );
}
