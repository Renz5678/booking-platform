"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import ProtectedRoute from "@/components/auth/ProtectedRoute";
import DashboardLayout from "@/components/layout/DashboardLayout";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import { api, API_BASE_URL, ApiError } from "@/lib/api";
import type { AvailabilityBlock } from "@/types";

const DAYS = [
  { index: 0, label: "Mon", full: "Monday" },
  { index: 1, label: "Tue", full: "Tuesday" },
  { index: 2, label: "Wed", full: "Wednesday" },
  { index: 3, label: "Thu", full: "Thursday" },
  { index: 4, label: "Fri", full: "Friday" },
  { index: 5, label: "Sat", full: "Saturday" },
  { index: 6, label: "Sun", full: "Sunday" },
];

const HOURS = [7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20];

function formatHour(hour: number): string {
  const suffix = hour >= 12 ? "PM" : "AM";
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${h12}:00 ${suffix}`;
}

function slotKey(day: number, hour: number): string {
  return `${day}-${hour}`;
}

function blocksToSet(blocks: AvailabilityBlock[]): Set<string> {
  const set = new Set<string>();
  blocks.forEach((b) => {
    if (b.day_of_week === null) return;
    const startH = parseInt(b.start_time.split(":")[0], 10);
    const endH = parseInt(b.end_time.split(":")[0], 10);
    for (let h = startH; h < endH; h++) {
      if (HOURS.includes(h)) {
        set.add(slotKey(b.day_of_week, h));
      }
    }
  });
  return set;
}

function setToBlocks(set: Set<string>) {
  const blocks: Array<{
    day_of_week: number;
    start_time: string;
    end_time: string;
    is_recurring: boolean;
  }> = [];
  DAYS.forEach((day) => {
    let rangeStart: number | null = null;
    HOURS.forEach((hr, idx) => {
      const selected = set.has(slotKey(day.index, hr));
      if (selected && rangeStart === null) {
        rangeStart = hr;
      }
      const isLast = idx === HOURS.length - 1;
      if ((!selected || isLast) && rangeStart !== null) {
        const rangeEnd = selected && isLast ? hr + 1 : hr;
        blocks.push({
          day_of_week: day.index,
          start_time: `${String(rangeStart).padStart(2, "0")}:00:00`,
          end_time: `${String(rangeEnd).padStart(2, "0")}:00:00`,
          is_recurring: true,
        });
        rangeStart = null;
      }
    });
  });
  return blocks;
}

function CounselorAvailabilityContent() {
  const { user } = useAuth();
  const { toast, confirm } = useToast();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [selectedSlots, setSelectedSlots] = useState<Set<string>>(new Set());
  const [savedSnapshot, setSavedSnapshot] = useState<string>("");
  const [mobileDay, setMobileDay] = useState<number>(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const calendarParam = searchParams.get("calendar");

  useEffect(() => {
    if (!calendarParam) return;
    if (calendarParam === "connected") {
      toast.success("Google Calendar connected.");
    } else if (calendarParam === "error") {
      toast.error("Unable to connect Google Calendar. Please try again.");
    }
    router.replace("/counselor/availability", { scroll: false });
  }, [calendarParam, toast, router]);

  useEffect(() => {
    if (user?.role !== "counselor") return;
    let active = true;
    api
      .get<AvailabilityBlock[]>("/availability/me/blocks")
      .then((blocks) => {
        if (active && Array.isArray(blocks)) {
          const set = blocksToSet(blocks);
          setSelectedSlots(set);
          setSavedSnapshot(Array.from(set).sort().join(","));
        }
      })
      .catch(() => {
        if (active) toast.error("Unable to load your weekly availability.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [user?.role, toast]);

  const hasUnsavedChanges =
    Array.from(selectedSlots).sort().join(",") !== savedSnapshot;

  const toggleSlot = (day: number, hour: number) => {
    const key = slotKey(day, hour);
    setSelectedSlots((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const applyWeekdaysPreset = () => {
    const next = new Set<string>();
    for (let d = 0; d <= 4; d++) {
      for (let h = 9; h <= 16; h++) {
        next.add(slotKey(d, h));
      }
    }
    setSelectedSlots(next);
  };

  const clearAll = async () => {
    if (selectedSlots.size === 0) return;
    const ok = await confirm({
      title: "Clear all open hours?",
      message:
        "This removes all selected recurring weekly slots. Changes are not saved until you click Save Availability.",
      confirmText: "Clear All",
      cancelText: "Keep Hours",
      variant: "danger",
    });
    if (!ok) return;
    setSelectedSlots(new Set());
  };

  const discardChanges = () => {
    if (!savedSnapshot) {
      setSelectedSlots(new Set());
      return;
    }
    setSelectedSlots(new Set(savedSnapshot.split(",").filter(Boolean)));
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const blocks = setToBlocks(selectedSlots);
      await api.put("/availability/me/blocks", blocks);
      setSavedSnapshot(Array.from(selectedSlots).sort().join(","));
      toast.success("Weekly availability saved.");
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : "Failed to save availability.";
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  return (
    <ProtectedRoute allowedRoles={["counselor"]}>
      <DashboardLayout role="counselor">
        <div className="space-y-6 pb-24">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="font-serif text-headline-lg text-text-primary">
                  Weekly Availability
                </h1>
                {hasUnsavedChanges && (
                  <span className="rounded-full bg-status-warning-bg px-2.5 py-0.5 text-xs font-semibold text-status-warning">
                    Unsaved changes
                  </span>
                )}
              </div>
              <p className="mt-1 text-sm text-text-secondary tabular-nums">
                Set your recurring weekly hours in Philippine Time (UTC+8).{" "}
                <strong className="text-text-primary">
                  {selectedSlots.size} open{" "}
                  {selectedSlots.size === 1 ? "hour" : "hours"} / week
                </strong>
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <a
                href={`${API_BASE_URL}/calendar/google/login`}
                className="inline-flex min-h-[44px] sm:min-h-[38px] items-center rounded-full border border-outline-variant bg-surface-bright px-4 py-2 text-xs font-semibold text-text-primary transition-colors hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
              >
                Connect Google Calendar
              </a>
              <button
                type="button"
                onClick={applyWeekdaysPreset}
                className="min-h-[44px] sm:min-h-[38px] rounded-full border border-outline-variant bg-surface-bright px-4 py-2 text-xs font-semibold text-text-primary transition-colors hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
              >
                Weekdays 9 AM–5 PM
              </button>
              <button
                type="button"
                disabled={selectedSlots.size === 0}
                onClick={clearAll}
                className="min-h-[44px] sm:min-h-[38px] rounded-full border border-outline-variant bg-surface-bright px-4 py-2 text-xs font-semibold text-text-secondary transition-colors hover:bg-surface-muted disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
              >
                Clear All
              </button>
              <button
                type="button"
                disabled={saving || !hasUnsavedChanges}
                onClick={handleSave}
                className="inline-flex min-h-[44px] sm:min-h-[38px] items-center gap-2 rounded-full bg-primary px-5 py-2 text-xs font-semibold text-on-primary transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
              >
                {saving ? "Saving…" : "Save Availability"}
              </button>
            </div>
          </div>

          {!hasUnsavedChanges && !loading && (
            <p className="text-xs text-text-muted">
              No unsaved changes. Toggle hours below to update your schedule.
            </p>
          )}

          {/* Mobile Single-Day Selector (< md) */}
          <div className="space-y-3 md:hidden">
            <div
              role="group"
              aria-label="Choose day to edit"
              className="grid grid-cols-7 gap-1 rounded-[4px] border border-outline-variant bg-surface-container-low p-1"
            >
              {DAYS.map((d) => {
                const count = HOURS.filter((h) =>
                  selectedSlots.has(slotKey(d.index, h))
                ).length;
                const active = mobileDay === d.index;
                return (
                  <button
                    key={d.index}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setMobileDay(d.index)}
                    className={`flex min-h-[48px] flex-col items-center justify-center rounded-[4px] px-0.5 py-1 text-[11px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary ${
                      active
                        ? "bg-primary text-on-primary"
                        : "text-text-primary hover:bg-surface-bright"
                    }`}
                  >
                    <span>{d.label.slice(0, 2)}</span>
                    <span
                      className={`mt-0.5 text-[10px] tabular-nums ${
                        active
                          ? "text-on-primary/90"
                          : count > 0
                            ? "text-secondary"
                            : "text-text-muted"
                      }`}
                    >
                      {count}h
                    </span>
                  </button>
                );
              })}
            </div>

            {loading ? (
              <div className="space-y-2">
                {[1, 2, 3, 4, 5].map((n) => (
                  <div
                    key={n}
                    className="h-12 animate-pulse rounded-[4px] bg-surface-muted"
                  />
                ))}
              </div>
            ) : (
              <div className="divide-y divide-outline-variant rounded-[4px] border border-outline-variant bg-surface-bright">
                {HOURS.map((hour) => {
                  const dayObj = DAYS[mobileDay];
                  const active = selectedSlots.has(slotKey(dayObj.index, hour));
                  return (
                    <button
                      key={hour}
                      type="button"
                      aria-pressed={active}
                      onClick={() => toggleSlot(dayObj.index, hour)}
                      className="flex min-h-[48px] w-full items-center justify-between px-4 py-2.5 text-left transition-colors hover:bg-surface-container-low focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-secondary"
                    >
                      <span className="text-sm font-medium text-text-primary tabular-nums">
                        {formatHour(hour)}
                      </span>
                      <span
                        className={`rounded-full px-3 py-1 text-xs font-semibold ${
                          active
                            ? "bg-secondary-container text-secondary border border-secondary/35"
                            : "bg-surface-container-low text-text-muted"
                        }`}
                      >
                        {active ? "Open" : "Closed"}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Desktop/Tablet 7-Column Grid (md+) */}
          <div className="hidden md:block overflow-x-auto rounded-[4px] border border-outline-variant bg-surface-bright">
            <div className="min-w-[640px]">
              <div className="grid grid-cols-8 border-b border-outline-variant bg-surface-container-low">
                <div className="p-3 text-center text-xs font-semibold uppercase tracking-wider text-text-muted">
                  Time
                </div>
                {DAYS.map((d) => (
                  <div
                    key={d.index}
                    className="border-l border-outline-variant p-3 text-center text-xs font-semibold text-text-primary"
                  >
                    {d.label}
                  </div>
                ))}
              </div>

              {loading ? (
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
                    <div className="flex items-center justify-center px-2 py-2 text-xs font-medium text-text-secondary tabular-nums">
                      {formatHour(hour)}
                    </div>
                    {DAYS.map((day) => {
                      const active = selectedSlots.has(
                        slotKey(day.index, hour)
                      );
                      return (
                        <div
                          key={`${day.index}-${hour}`}
                          className="border-l border-outline-variant p-1.5"
                        >
                          <button
                            type="button"
                            aria-pressed={active}
                            aria-label={`${day.full} at ${formatHour(hour)} - ${
                              active ? "Available" : "Unavailable"
                            }`}
                            onClick={() => toggleSlot(day.index, hour)}
                            className={`h-9 w-full rounded-[4px] text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary ${
                              active
                                ? "border border-secondary/35 bg-secondary-container text-secondary hover:bg-secondary/20"
                                : "bg-background text-text-muted hover:bg-surface-muted"
                            }`}
                          >
                            {active ? "Open" : "—"}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Sticky Unsaved Changes Bar */}
          {hasUnsavedChanges && (
            <div className="fixed bottom-4 left-4 right-4 z-40 mx-auto flex max-w-2xl flex-wrap items-center justify-between gap-3 rounded-[4px] border border-primary/30 bg-surface-bright px-4 py-3 shadow-lg">
              <p className="text-xs sm:text-sm font-medium text-text-primary tabular-nums">
                Unsaved changes ({selectedSlots.size} open{" "}
                {selectedSlots.size === 1 ? "hour" : "hours"} / week)
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={discardChanges}
                  className="min-h-[44px] sm:min-h-[36px] rounded-full border border-outline-variant bg-surface-bright px-4 py-1.5 text-xs font-semibold text-text-primary hover:bg-surface-muted disabled:opacity-50"
                >
                  Discard changes
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleSave}
                  className="min-h-[44px] sm:min-h-[36px] rounded-full bg-primary px-5 py-1.5 text-xs font-semibold text-on-primary hover:bg-primary-hover disabled:opacity-50"
                >
                  {saving ? "Saving…" : "Save Availability"}
                </button>
              </div>
            </div>
          )}
        </div>
      </DashboardLayout>
    </ProtectedRoute>
  );
}

export default function CounselorAvailabilityPage() {
  return (
    <Suspense
      fallback={
        <ProtectedRoute allowedRoles={["counselor"]}>
          <DashboardLayout role="counselor">
            <div className="h-64 animate-pulse rounded-[4px] border border-outline-variant bg-surface-bright" />
          </DashboardLayout>
        </ProtectedRoute>
      }
    >
      <CounselorAvailabilityContent />
    </Suspense>
  );
}
