"use client";

import { useMemo, useRef, useState } from "react";

export type WeeklySlotMap = Record<string, Set<number>>;

export interface WeeklySlotGridProps {
  currentWeekStart: Date;
  onWeekChange: (newMonday: Date) => void;
  availableWeeklySlots: WeeklySlotMap;
  loadingSlots: boolean;
  onSelectRange: (dateStr: string, minHour: number, maxHour: number) => void;
  isHighlighted?: (dateStr: string, hour: number) => boolean;
  highlightLabel?: string;
}

const HOURS = [7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20];

export function formatLocalDate(d: Date): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function getManilaHour(isoString: string): number {
  const d = new Date(isoString);
  const manilaStr = d.toLocaleString("en-US", {
    timeZone: "Asia/Manila",
    hour: "numeric",
    hour12: false,
  });
  const hr = parseInt(manilaStr, 10);
  return hr === 24 ? 0 : hr;
}

export function buildManilaSlotIso(dateStr: string, hour: number): string {
  const hrStr = String(hour).padStart(2, "0");
  return `${dateStr}T${hrStr}:00:00+08:00`;
}

export function formatDisplayDate(dateStr: string): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  if (!y || !m || !d) return dateStr;
  const date = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  return date.toLocaleDateString("en-US", {
    timeZone: "Asia/Manila",
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function getCurrentWeekMonday(): Date {
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  const day = now.getDay();
  const diff = now.getDate() - day + (day === 0 ? -6 : 1);
  now.setDate(diff);
  return now;
}

function formatHour(hour: number): string {
  const suffix = hour >= 12 ? "PM" : "AM";
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${h12}:00 ${suffix}`;
}

export default function WeeklySlotGrid({
  currentWeekStart,
  onWeekChange,
  availableWeeklySlots,
  loadingSlots,
  onSelectRange,
  isHighlighted,
  highlightLabel = "Selected",
}: WeeklySlotGridProps) {
  const [dragDay, setDragDay] = useState<string | null>(null);
  const [dragStartHour, setDragStartHour] = useState<number | null>(null);
  const [dragEndHour, setDragEndHour] = useState<number | null>(null);
  const [mobileDayOverride, setMobileDayOverride] = useState<string | null>(
    null
  );

  const thisWeekMonday = useMemo(() => getCurrentWeekMonday(), []);
  const isCurrentWeek =
    formatLocalDate(currentWeekStart) <= formatLocalDate(thisWeekMonday);

  const weekDays = useMemo(() => {
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(currentWeekStart);
      d.setDate(d.getDate() + i);
      return {
        dateStr: formatLocalDate(d),
        dayName: d.toLocaleDateString("en-US", { weekday: "short" }),
        dateLabel: d.toLocaleDateString("en-US", {
          month: "short",
          day: "numeric",
        }),
        fullLabel: d.toLocaleDateString("en-US", {
          weekday: "long",
          month: "short",
          day: "numeric",
        }),
      };
    });
  }, [currentWeekStart]);

  const totalOpenSlots = useMemo(() => {
    return weekDays.reduce(
      (sum, d) => sum + (availableWeeklySlots[d.dateStr]?.size || 0),
      0
    );
  }, [weekDays, availableWeeklySlots]);

  const activeMobileDay = useMemo(() => {
    if (
      mobileDayOverride &&
      weekDays.some((d) => d.dateStr === mobileDayOverride)
    ) {
      return mobileDayOverride;
    }
    const firstWithOpen = weekDays.find(
      (d) => (availableWeeklySlots[d.dateStr]?.size || 0) > 0
    );
    return firstWithOpen?.dateStr || weekDays[0]?.dateStr || "";
  }, [mobileDayOverride, weekDays, availableWeeklySlots]);

  const shiftWeek = (offsetDays: number) => {
    const next = new Date(currentWeekStart);
    next.setDate(next.getDate() + offsetDays);
    setMobileDayOverride(null);
    onWeekChange(next);
  };

  const lastPointerTypeRef = useRef<string>("mouse");

  const handleMouseDown = (dateStr: string, hour: number, isOpen: boolean) => {
    if (!isOpen || lastPointerTypeRef.current === "touch") return;
    setDragDay(dateStr);
    setDragStartHour(hour);
    setDragEndHour(hour);
  };

  const handleTouchOrClick = (dateStr: string, hour: number, isOpen: boolean) => {
    if (!isOpen || dragDay) return;
    if (lastPointerTypeRef.current === "touch" && isHighlighted) {
      const selectedHours = HOURS.filter((h) => isHighlighted(dateStr, h));
      if (selectedHours.length > 0 && !selectedHours.includes(hour)) {
        const minH = Math.min(...selectedHours, hour);
        const maxH = Math.max(...selectedHours, hour);
        const daySet = availableWeeklySlots[dateStr];
        let contiguous = true;
        for (let h = minH; h <= maxH; h++) {
          if (!daySet?.has(h)) {
            contiguous = false;
            break;
          }
        }
        if (contiguous) {
          onSelectRange(dateStr, minH, maxH);
          return;
        }
      }
    }
    onSelectRange(dateStr, hour, hour);
  };

  const handleMouseEnter = (dateStr: string, hour: number, isOpen: boolean) => {
    if (!dragDay || dragDay !== dateStr || dragStartHour === null || !isOpen) {
      return;
    }
    const minH = Math.min(dragStartHour, hour);
    const maxH = Math.max(dragStartHour, hour);
    const daySet = availableWeeklySlots[dateStr];
    for (let h = minH; h <= maxH; h++) {
      if (!daySet?.has(h)) return;
    }
    setDragEndHour(hour);
  };

  const commitDrag = () => {
    if (dragDay && dragStartHour !== null && dragEndHour !== null) {
      const minH = Math.min(dragStartHour, dragEndHour);
      const maxH = Math.max(dragStartHour, dragEndHour);
      onSelectRange(dragDay, minH, maxH);
    }
    setDragDay(null);
    setDragStartHour(null);
    setDragEndHour(null);
  };

  const isInDrag = (dateStr: string, hour: number) => {
    if (dragDay !== dateStr || dragStartHour === null || dragEndHour === null) {
      return false;
    }
    const minH = Math.min(dragStartHour, dragEndHour);
    const maxH = Math.max(dragStartHour, dragEndHour);
    return hour >= minH && hour <= maxH;
  };

  return (
    <div
      className="select-none space-y-4"
      onMouseUp={commitDrag}
      onMouseLeave={commitDrag}
    >
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={isCurrentWeek || loadingSlots}
            onClick={() => shiftWeek(-7)}
            aria-label="Previous week"
            className="inline-flex min-h-[44px] sm:min-h-[34px] items-center gap-1 rounded-[4px] border border-outline-variant bg-background px-3 py-1.5 text-xs font-semibold text-text-primary transition-colors hover:bg-surface-muted disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
          >
            <span
              aria-hidden="true"
              className="material-symbols-outlined text-[16px]"
            >
              chevron_left
            </span>
            <span>Prev</span>
          </button>

          <button
            type="button"
            disabled={isCurrentWeek || loadingSlots}
            onClick={() => {
              setMobileDayOverride(null);
              onWeekChange(thisWeekMonday);
            }}
            className="min-h-[44px] sm:min-h-[34px] rounded-[4px] border border-outline-variant bg-background px-3 py-1.5 text-xs font-semibold text-text-secondary transition-colors hover:bg-surface-muted hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
          >
            This Week
          </button>

          <button
            type="button"
            disabled={loadingSlots}
            onClick={() => shiftWeek(7)}
            aria-label="Next week"
            className="inline-flex min-h-[44px] sm:min-h-[34px] items-center gap-1 rounded-[4px] border border-outline-variant bg-background px-3 py-1.5 text-xs font-semibold text-text-primary transition-colors hover:bg-surface-muted disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
          >
            <span>Next</span>
            <span
              aria-hidden="true"
              className="material-symbols-outlined text-[16px]"
            >
              chevron_right
            </span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs text-text-secondary">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-secondary-container border border-secondary/50" />
            Available
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-secondary" />
            {highlightLabel}
          </span>
          <span className="hidden sm:inline text-text-muted">
            Click or drag down for multi-hour sessions (PHT)
          </span>
        </div>
      </div>

      {/* Empty Week Helper */}
      {!loadingSlots && totalOpenSlots === 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[4px] border border-status-warning/30 bg-status-warning-bg px-4 py-3 text-xs text-status-warning">
          <span>
            No open slots found for this week. Try checking the next week.
          </span>
          <button
            type="button"
            onClick={() => shiftWeek(7)}
            className="inline-flex min-h-[44px] sm:min-h-[32px] shrink-0 items-center px-1 font-semibold underline hover:no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary rounded"
          >
            Go to Next Week
          </button>
        </div>
      )}

      {/* Mobile Single-Day View (< sm) */}
      <div className="space-y-3 sm:hidden">
        <div
          role="group"
          aria-label="Choose a day"
          className="grid grid-cols-7 gap-1 rounded-[4px] border border-outline-variant bg-surface-container-low p-1"
        >
          {weekDays.map((day) => {
            const count = availableWeeklySlots[day.dateStr]?.size || 0;
            const active = day.dateStr === activeMobileDay;
            return (
              <button
                key={day.dateStr}
                type="button"
                aria-pressed={active}
                onClick={() => setMobileDayOverride(day.dateStr)}
                className={`flex min-h-[48px] flex-col items-center justify-center rounded-[4px] px-0.5 py-1 text-[11px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary ${
                  active
                    ? "bg-primary text-on-primary"
                    : "text-text-primary hover:bg-surface-bright"
                }`}
              >
                <span>{day.dayName.slice(0, 2)}</span>
                <span className="tabular-nums text-[10px] opacity-80">
                  {day.dateLabel.split(" ")[1]}
                </span>
                <span
                  className={`mt-0.5 text-[9px] tabular-nums ${
                    active
                      ? "text-on-primary/90"
                      : count > 0
                        ? "text-secondary"
                        : "text-text-muted"
                  }`}
                >
                  {count > 0 ? `${count}` : "–"}
                </span>
              </button>
            );
          })}
        </div>

        {loadingSlots ? (
          <div className="space-y-2">
            {[1, 2, 3, 4].map((n) => (
              <div
                key={n}
                className="h-11 animate-pulse rounded-[4px] bg-surface-muted"
              />
            ))}
          </div>
        ) : (
          (() => {
            const dayObj = weekDays.find((d) => d.dateStr === activeMobileDay);
            const openHours = HOURS.filter(
              (h) => !!availableWeeklySlots[activeMobileDay]?.has(h)
            );
            if (!dayObj || openHours.length === 0) {
              return (
                <div className="rounded-[4px] border border-outline-variant bg-surface-container-low p-4 text-center text-xs text-text-secondary">
                  No open slots on {dayObj?.fullLabel || "this day"}. Select
                  another day above.
                </div>
              );
            }
            return (
              <div className="space-y-2">
                <p className="text-xs font-semibold text-text-primary">
                  {dayObj.fullLabel} ({openHours.length}{" "}
                  {openHours.length === 1 ? "slot" : "slots"})
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {openHours.map((hour) => {
                    const active = !!isHighlighted?.(activeMobileDay, hour);
                    return (
                      <button
                        key={hour}
                        type="button"
                        aria-pressed={active}
                        onClick={() => onSelectRange(activeMobileDay, hour, hour)}
                        className={`min-h-[44px] rounded-[4px] border px-3 py-2 text-xs font-semibold tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary ${
                          active
                            ? "border-secondary bg-secondary text-on-secondary"
                            : "border-secondary/35 bg-secondary-container text-secondary hover:bg-secondary/15"
                        }`}
                      >
                        {formatHour(hour)}
                        {active ? ` (${highlightLabel})` : ""}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })()
        )}
      </div>

      {/* Desktop/Tablet 7-Column Grid (sm+) */}
      <div
        data-lenis-prevent
        className="hidden sm:block overflow-x-auto rounded-[4px] border border-outline-variant bg-background"
      >
        <div className="min-w-[600px]">
          {/* Day Headers */}
          <div className="grid grid-cols-8 border-b border-outline-variant bg-surface-container-low">
            <div className="sticky left-0 z-10 border-r border-outline-variant bg-surface-container-low p-2.5 text-center text-[11px] font-semibold uppercase tracking-wider text-text-muted">
              Time
            </div>
            {weekDays.map((day) => (
              <div
                key={day.dateStr}
                className="border-l border-outline-variant p-2.5 text-center"
              >
                <div className="text-xs font-semibold text-text-primary">
                  {day.dayName}
                </div>
                <div className="text-[11px] text-text-muted tabular-nums">
                  {day.dateLabel}
                </div>
              </div>
            ))}
          </div>

          {/* Hour Rows */}
          {loadingSlots ? (
            <div className="space-y-2 p-4">
              {[1, 2, 3, 4, 5].map((n) => (
                <div
                  key={n}
                  className="h-9 animate-pulse rounded-[4px] bg-surface-muted"
                />
              ))}
            </div>
          ) : (
            HOURS.map((hour) => (
              <div
                key={hour}
                className="grid grid-cols-8 border-b border-outline-variant last:border-b-0"
              >
                <div className="sticky left-0 z-10 flex items-center justify-center border-r border-outline-variant bg-background/95 px-2 py-1.5 text-xs font-medium text-text-secondary tabular-nums">
                  {formatHour(hour)}
                </div>
                {weekDays.map((day) => {
                  const isOpen = !!availableWeeklySlots[day.dateStr]?.has(hour);
                  const active =
                    isInDrag(day.dateStr, hour) ||
                    !!isHighlighted?.(day.dateStr, hour);

                  return (
                    <div
                      key={`${day.dateStr}-${hour}`}
                      className="border-l border-outline-variant p-1"
                    >
                      <button
                        type="button"
                        disabled={!isOpen}
                        aria-pressed={active}
                        aria-label={`${day.fullLabel} at ${formatHour(hour)} - ${
                          active
                            ? highlightLabel
                            : isOpen
                              ? "Available"
                              : "Unavailable"
                        }`}
                        onPointerDown={(e) => {
                          lastPointerTypeRef.current = e.pointerType;
                        }}
                        onMouseDown={() =>
                          handleMouseDown(day.dateStr, hour, isOpen)
                        }
                        onMouseEnter={() =>
                          handleMouseEnter(day.dateStr, hour, isOpen)
                        }
                        onClick={() =>
                          handleTouchOrClick(day.dateStr, hour, isOpen)
                        }
                        className={`h-8 w-full rounded-[4px] text-[11px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary ${
                          active
                            ? "bg-secondary text-on-secondary"
                            : isOpen
                              ? "border border-secondary/30 bg-secondary-container text-secondary hover:bg-secondary/20 cursor-pointer"
                              : "bg-surface-muted/40 text-text-muted/40 cursor-not-allowed"
                        }`}
                      >
                        {active ? highlightLabel : isOpen ? "Open" : "—"}
                      </button>
                    </div>
                  );
                })}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
