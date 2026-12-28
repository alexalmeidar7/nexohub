import { useEffect, useMemo, useRef, memo } from "react";
import { format, isSameDay } from "date-fns";
import { ptBR } from "date-fns/locale";

const NEXO_CYAN = "#0055ff";
const NEXO_DARK = "#0A2540";
const HOUR_H = 48; // px per hour
const START_HOUR = 0;
const END_HOUR = 24;

export interface WeekDay<T> {
  dateStr: string;
  date: Date;
  events: T[];
}

export interface GridEvent {
  key: string;
  title: string;
  startMin: number;
  endMin: number;
  color: string;
  subtitle?: string;
  note?: string;
  local?: string;
  recorrencia?: string;
  recorrenciaLabel?: string;
  status?: string;
  statusLabel?: string;
  statusColor?: string;
  participantes?: string[];
  tipoEvento?: string;
  raw: any;
  externalHref?: string;
}

interface Props<T> {
  weekDays: WeekDay<T>[];
  externalEvents?: Record<string, GridEvent[]>;
  now: Date;
  selectedDate?: Date;
  toGridEvent: (evt: T, dateStr: string) => GridEvent | null;
  onSelectDate: (d: Date) => void;
  onEventClick: (evt: T, dateStr: string) => void;
  getFeriadoNome?: (d: Date) => string | null | undefined;
}

function layoutColumns(events: GridEvent[]) {
  // Simple overlap resolution: group overlapping events, split width.
  const sorted = [...events].sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin);
  const result: { ev: GridEvent; col: number; cols: number }[] = [];
  let cluster: GridEvent[] = [];
  let clusterEnd = -1;

  const flush = () => {
    if (!cluster.length) return;
    const cols: GridEvent[][] = [];
    for (const ev of cluster) {
      let placed = false;
      for (const col of cols) {
        if (col[col.length - 1].endMin <= ev.startMin) {
          col.push(ev);
          placed = true;
          break;
        }
      }
      if (!placed) cols.push([ev]);
    }
    cols.forEach((col, ci) => col.forEach((ev) => result.push({ ev, col: ci, cols: cols.length })));
    cluster = [];
    clusterEnd = -1;
  };

  for (const ev of sorted) {
    if (cluster.length && ev.startMin >= clusterEnd) flush();
    cluster.push(ev);
    clusterEnd = Math.max(clusterEnd, ev.endMin);
  }
  flush();
  return result;
}

function GoogleWeekGridComponent<T>({
  weekDays,
  externalEvents,
  now,
  selectedDate,
  toGridEvent,
  onSelectDate,
  onEventClick,
  getFeriadoNome,
}: Props<T>) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const fimRef = useRef<HTMLDivElement>(null);
  const posicionada = useRef("");

  const hours = useMemo(
    () => Array.from({ length: END_HOUR - START_HOUR }, (_, i) => START_HOUR + i),
    [],
  );

  const laidOut = useMemo(
    () =>
      weekDays.map((d) => ({
        ...d,
        items: layoutColumns(
          [...(d.events.map((e) => toGridEvent(e, d.dateStr)).filter(Boolean) as GridEvent[]), ...(externalEvents?.[d.dateStr] || [])],
        ),
      })),
    [weekDays, toGridEvent, externalEvents],
  );

  // Opens on the first event of the week on the screen (all days share the same hours), right below the dates.
  const semana = weekDays[0]?.dateStr ?? "";
  const primeiroDaSemana = useMemo(() => {
    const inicios = laidOut.flatMap((day) => day.items.filter(({ ev }) => ev.subtitle !== "Dia inteiro").map(({ ev }) => ev.startMin));
    return inicios.length ? Math.min(...inicios) : null;
  }, [laidOut]);

  useEffect(() => {
    const area = scrollRef.current;
    if (!area) return;
    // Once per week, and again only when a week that looked empty receives its events.
    const estado = `${semana}:${primeiroDaSemana === null ? "vazia" : "eventos"}`;
    if (posicionada.current === estado || posicionada.current === `${semana}:eventos`) return;
    posicionada.current = estado;
    const agora = new Date(), minuto = primeiroDaSemana ?? Math.max(START_HOUR * 60, (agora.getHours() - 1) * 60);
    const destino = Math.max(0, ((minuto - START_HOUR * 60) / 60) * HOUR_H - 6);
    // A first event at night also reaches the top: the page gains the space it lacks below the last hour.
    const fim = fimRef.current, cabecalho = area.firstElementChild?.clientHeight ?? 0;
    if (fim) fim.style.height = `${primeiroDaSemana === null ? 0 : Math.max(0, destino + area.clientHeight - cabecalho - (END_HOUR - START_HOUR) * HOUR_H)}px`;
    area.scrollTop = destino;
  }, [semana, primeiroDaSemana]);

  const nowMin = now.getHours() * 60 + now.getMinutes();
  const nowTop = ((nowMin - START_HOUR * 60) / 60) * HOUR_H;
  const todayIdx = weekDays.findIndex((d) => isSameDay(d.date, now));

  return (
    <div className="flex flex-col h-full overflow-hidden" style={{ fontFamily: "'Montserrat', sans-serif" }}>
      {/* Single scrollable surface: sticky header stays fixed while body scrolls */}
      <div ref={scrollRef} data-testid="week-grid-scroll" className="relative overflow-y-auto flex-1" style={{ minHeight: 0, maxHeight: "min(70vh, 640px)" }}>
        {/* Day header */}
        <div
          className="grid sticky top-0 z-20 shrink-0"
          style={{
            gridTemplateColumns: `56px repeat(7, minmax(0, 1fr))`,
            background: "#FFFFFF",
            borderBottom: "1px solid #E5F5FB",
          }}
        >
          <div />
          {weekDays.map(({ date, dateStr }) => {
            const isToday = isSameDay(date, now);
            const isSel = selectedDate && isSameDay(date, selectedDate);
            const feriado = getFeriadoNome?.(date);
            return (
              <button
                key={dateStr}
                type="button"
                onClick={() => onSelectDate(date)}
                className="flex flex-col items-center gap-1 py-2 transition-colors"
                style={{ borderLeft: "1px solid #EEF6FA", background: isSel ? "#F4FCFF" : "transparent" }}
                title={feriado || undefined}
              >
                <span
                  className="text-[10px] font-bold uppercase tracking-widest"
                  style={{ color: isToday ? NEXO_CYAN : feriado ? "#EF4444" : "rgba(10,37,64,0.5)" }}
                >
                  {format(date, "EEE", { locale: ptBR }).replace(".", "").slice(0, 3)}
                </span>
                <span
                  className="flex items-center justify-center rounded-full text-[17px] font-semibold"
                  style={{
                    width: 34,
                    height: 34,
                    background: isToday ? NEXO_CYAN : "transparent",
                    color: isToday ? "#FFFFFF" : NEXO_DARK,
                  }}
                >
                  {format(date, "dd")}
                </span>
              </button>
            );
          })}
        </div>

        {/* Time grid */}
        <div
          className="grid relative"
          style={{ gridTemplateColumns: `56px repeat(7, minmax(0, 1fr))` }}
        >
          {/* Hour gutter */}
          <div className="relative">
            {hours.map((h) => (
              <div
                key={h}
                className="relative"
                style={{ height: HOUR_H }}
              >
                <span
                  className="absolute right-2 -top-[7px] text-[10px] font-medium"
                  style={{ color: "rgba(10,37,64,0.45)" }}
                >
                  {h === 0 ? "" : `${String(h).padStart(2, "0")}:00`}
                </span>
              </div>
            ))}
          </div>

          {/* Day columns */}
          {laidOut.map(({ dateStr, date, items }, dayIdx) => {
            const feriado = getFeriadoNome?.(date);
            return (
              <div
                key={dateStr}
                className="relative"
                style={{
                  borderLeft: "1px solid #EEF6FA",
                  background: feriado ? "rgba(239,68,68,0.03)" : "transparent",
                }}
              >
                {hours.map((h) => (
                  <div
                    key={h}
                    style={{ height: HOUR_H, borderTop: "1px solid #F1F7FA" }}
                  />
                ))}

                {/* Now indicator */}
                {dayIdx === todayIdx && (
                  <div
                    className="absolute left-0 right-0 z-10 pointer-events-none"
                    style={{ top: nowTop }}
                  >
                    <div style={{ height: 2, background: "#EA4335" }} />
                    <div
                      style={{
                        width: 10,
                        height: 10,
                        borderRadius: "50%",
                        background: "#EA4335",
                        marginTop: -6,
                        marginLeft: -5,
                      }}
                    />
                  </div>
                )}

                {/* Events */}
                {items.map(({ ev, col, cols }) => {
                  const top = ((ev.startMin - START_HOUR * 60) / 60) * HOUR_H;
                  const height = Math.max(20, ((ev.endMin - ev.startMin) / 60) * HOUR_H - 2);
                  const widthPct = 100 / cols;
                  const hasTime = height > 30;
                  const hasNote = height > 46 && !!ev.note;
                  const hasMeta = height > 62;
                  const hasPeople = height > 84;
                  return (
                    <button
                      key={ev.key}
                      type="button"
                      data-nexo-skip
                      onClick={() => {
                        if (ev.key.startsWith("google:")) {
                          if (ev.externalHref) {
                            if (window.houseMixDesktop?.isDesktop) void window.houseMixDesktop.openExternal(ev.externalHref);
                            else window.open(ev.externalHref, "_blank", "noopener,noreferrer");
                          }
                          return;
                        }
                        onEventClick(ev.raw, dateStr);
                      }}
                      className="absolute text-left overflow-hidden transition-shadow hover:shadow-md flex flex-col"
                      style={{
                        top,
                        height,
                        left: `calc(${col * widthPct}% + 1px)`,
                        width: `calc(${widthPct}% - 2px)`,
                        borderRadius: 0,
                        padding: "4px 6px",
                        background: `color-mix(in srgb, ${ev.color} 10%, #FFFFFF)`,
                        borderLeft: `4px solid ${ev.color}`,
                        borderTop: `1px solid color-mix(in srgb, ${ev.color} 25%, #FFFFFF)`,
                        borderRight: `1px solid color-mix(in srgb, ${ev.color} 20%, #FFFFFF)`,
                        borderBottom: `1px solid color-mix(in srgb, ${ev.color} 20%, #FFFFFF)`,
                        color: NEXO_DARK,
                        lineHeight: 1.25,
                        gap: 1,
                      }}
                      title={`${ev.title}${ev.subtitle ? ` — ${ev.subtitle}` : ""}${ev.note ? `\n${ev.note}` : ""}`}
                    >
                      {ev.key.startsWith("google:") ? <span className="flex items-center gap-1 text-[9px] font-bold" style={{color:"#4285f4"}}><svg aria-label="Google Agenda" role="img" width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d="M21.35 12.24c0-.71-.06-1.39-.18-2.04H12v3.87h5.24a4.48 4.48 0 0 1-1.94 2.94v2.44h3.14c1.84-1.69 2.91-4.18 2.91-7.21zM12 22c2.7 0 4.97-.9 6.63-2.45l-3.14-2.44c-.87.58-1.98.93-3.49.93-2.61 0-4.82-1.76-5.61-4.13H3.15v2.52A10 10 0 0 0 12 22zM6.39 13.91a6 6 0 0 1 0-3.82V7.57H3.15a10 10 0 0 0 0 8.86zM12 5.96c1.47 0 2.79.51 3.83 1.51l2.87-2.87A9.61 9.61 0 0 0 12 2a10 10 0 0 0-8.85 5.57l3.24 2.52C7.18 7.72 9.39 5.96 12 5.96z"/></svg>{ev.subtitle==="Dia inteiro"?"Dia inteiro":null}</span> : hasTime && ev.subtitle && (
                        <span
                          className="block text-[9px] font-bold uppercase tracking-wide truncate"
                          style={{ color: ev.color }}
                        >
                          {ev.subtitle}
                        </span>
                      )}
                      <span className="block text-[11px] font-bold truncate" style={{ letterSpacing: "-0.01em" }}>
                        {ev.title}
                      </span>
                      {hasNote && (
                        <span
                          className="block text-[9.5px] font-medium overflow-hidden"
                          style={{
                            color: "rgba(10,37,64,0.72)",
                            display: "-webkit-box",
                            WebkitBoxOrient: "vertical",
                            WebkitLineClamp: height > 80 ? 3 : 2,
                          }}
                        >
                          {ev.note}
                        </span>
                      )}
                      {hasMeta && (
                        <div className="flex items-center gap-1 flex-wrap mt-auto">
                          {ev.local && (
                            <span className="text-[8.5px] font-semibold uppercase tracking-wide truncate" style={{ color: "rgba(10,37,64,0.55)", maxWidth: "100%" }}>
                              {ev.local}
                            </span>
                          )}
                          {ev.recorrencia && ev.recorrencia !== "unico" && (
                            <span
                              className="text-[8px] font-bold px-1"
                              style={{ backgroundColor: `${ev.color}1F`, color: ev.color, borderRadius: 0 }}
                            >
                              {ev.recorrenciaLabel}
                            </span>
                          )}
                          {ev.status && ev.status !== "ativo" && ev.statusLabel && ev.statusColor && (
                            <span
                              className="text-[8px] font-bold px-1"
                              style={{ backgroundColor: `${ev.statusColor}1F`, color: ev.statusColor, borderRadius: 0 }}
                            >
                              {ev.statusLabel}
                            </span>
                          )}
                        </div>
                      )}
                      {hasPeople && ev.participantes && ev.participantes.length > 0 && (
                        <span className="block text-[8.5px] truncate" style={{ color: "rgba(10,37,64,0.5)" }}>
                          {ev.participantes.slice(0, 3).join(", ")}
                          {ev.participantes.length > 3 && ` +${ev.participantes.length - 3}`}
                        </span>
                      )}
                    </button>
                  );
                })}

              </div>
            );
          })}
        </div>
        <div ref={fimRef} aria-hidden/>
      </div>
    </div>
  );
}
 
const GoogleWeekGrid = memo(GoogleWeekGridComponent) as typeof GoogleWeekGridComponent;
export default GoogleWeekGrid;
