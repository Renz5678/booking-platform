"use client";

import { useEffect, useState } from "react";
import WeeklySlotGrid, {
  buildManilaSlotIso,
  formatDisplayDate,
  formatLocalDate,
  getManilaHour,
  type WeeklySlotMap,
} from "@/components/dashboard/WeeklySlotGrid";
import { useToast } from "@/context/ToastContext";
import { api, ApiError } from "@/lib/api";
import type { Booking } from "@/types";

interface RescheduleModalProps {
  booking: Booking;
  onClose: () => void;
  onSuccess: () => void;
}

function getMonday(d: Date): Date {
  const copy = new Date(d);
  copy.setHours(0, 0, 0, 0);
  const day = copy.getDay();
  const diff = copy.getDate() - day + (day === 0 ? -6 : 1);
  copy.setDate(diff);
  return copy;
}

function formatHourLabel(hour: number): string {
  const suffix = hour >= 12 ? "PM" : "AM";
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${h12}:00 ${suffix}`;
}

export default function RescheduleModal({
  booking,
  onClose,
  onSuccess,
}: RescheduleModalProps) {
  const { toast } = useToast();
  const [currentWeekStart, setCurrentWeekStart] = useState<Date>(() => {
    const startDate = new Date(booking.scheduled_start);
    const today = new Date();
    const base =
      !isNaN(startDate.getTime()) && startDate >= today ? startDate : today;
    return getMonday(base);
  });
  const [weeklySlots, setWeeklySlots] = useState<WeeklySlotMap>({});
  const [loadingSlots, setLoadingSlots] = useState(true);
  const [selectedDate, setSelectedDate] = useState("");
  const [selectedStartHour, setSelectedStartHour] = useState<number | null>(
    null
  );
  const [selectedEndHour, setSelectedEndHour] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const currentSessionSummary = (() => {
    const start = new Date(booking.scheduled_start);
    const end = new Date(booking.scheduled_end);
    if (isNaN(start.getTime()) || isNaN(end.getTime())) return "";
    const dateLabel = start.toLocaleDateString("en-US", {
      timeZone: "Asia/Manila",
      weekday: "short",
      month: "short",
      day: "numeric",
      year: "numeric",
    });
    const timeFmt = (d: Date) =>
      d.toLocaleTimeString("en-US", {
        timeZone: "Asia/Manila",
        hour: "numeric",
        minute: "2-digit",
      });
    return `${dateLabel}, ${timeFmt(start)} – ${timeFmt(end)} PHT`;
  })();

  const originalDurationHours = Math.max(
    1,
    Math.round(
      (new Date(booking.scheduled_end).getTime() -
        new Date(booking.scheduled_start).getTime()) /
        3_600_000
    )
  );

  useEffect(() => {
    let active = true;
    const end = new Date(currentWeekStart);
    end.setDate(end.getDate() + 6);
    const startStr = formatLocalDate(currentWeekStart);
    const endStr = formatLocalDate(end);

    api
      .get<Record<string, { available?: string[]; occupied?: string[] }>>(
        `/availability/${booking.counselor_id}/slots?start_date=${startStr}&end_date=${endStr}&duration=${originalDurationHours * 60}&exclude_booking_id=${encodeURIComponent(booking.id)}`
      )
      .then((data) => {
        if (!active) return;
        const map: WeeklySlotMap = {};
        Object.entries(data || {}).forEach(([dateStr, dayData]) => {
          const hours = new Set<number>();
          (dayData?.available || []).forEach((iso) => {
            if (new Date(iso).getUTCMinutes() === 0) {
              hours.add(getManilaHour(iso));
            }
          });
          map[dateStr] = hours;
        });
        setWeeklySlots(map);
      })
      .catch(() => {
        if (active) setWeeklySlots({});
      })
      .finally(() => {
        if (active) setLoadingSlots(false);
      });

    return () => {
      active = false;
    };
  }, [booking.counselor_id, booking.id, currentWeekStart, originalDurationHours]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !submitting) onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, submitting]);

  const handleConfirm = async () => {
    if (
      !selectedDate ||
      selectedStartHour === null ||
      selectedEndHour === null
    ) {
      toast.error("Please select a new time slot.");
      return;
    }

    setSubmitting(true);
    try {
      await api.put(`/bookings/${booking.id}/reschedule`, {
        new_scheduled_start: buildManilaSlotIso(
          selectedDate,
          selectedStartHour
        ),
        new_scheduled_end: buildManilaSlotIso(selectedDate, selectedEndHour),
      });
      toast.success("Session rescheduled successfully.");
      onSuccess();
      onClose();
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : "Unable to reschedule session. Please choose another slot.";
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="reschedule-modal-title"
      data-lenis-prevent
      className="fixed inset-0 z-50 flex items-center justify-center bg-primary/45 p-4 animate-fade-in overscroll-contain"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-[8px] border border-outline-variant bg-surface-bright shadow-2xl animate-scale-in">
        <div className="flex shrink-0 items-start justify-between gap-4 border-b border-outline-variant px-4 sm:px-6 py-4">
          <div>
            <h2
              id="reschedule-modal-title"
              className="font-serif text-xl font-medium text-text-primary"
            >
              Reschedule with{" "}
              {booking.counselor_name ||
                booking.counselor?.user?.full_name ||
                "your counselor"}
            </h2>
            {currentSessionSummary && (
              <p className="mt-1 text-xs text-text-secondary tabular-nums">
                Current session: {currentSessionSummary}
              </p>
            )}
          </div>
          <button
            type="button"
            aria-label="Close reschedule dialog"
            disabled={submitting}
            onClick={onClose}
            className="flex h-11 w-11 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-[4px] text-text-muted transition-colors hover:bg-surface-muted hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
          >
            <span
              aria-hidden="true"
              className="material-symbols-outlined text-[20px]"
            >
              close
            </span>
          </button>
        </div>

        <div data-lenis-prevent className="flex-1 overflow-y-auto px-4 sm:px-6 py-5">
          <WeeklySlotGrid
            currentWeekStart={currentWeekStart}
            onWeekChange={(nextMonday) => {
              setLoadingSlots(true);
              setCurrentWeekStart(nextMonday);
              setSelectedDate("");
              setSelectedStartHour(null);
              setSelectedEndHour(null);
            }}
            availableWeeklySlots={weeklySlots}
            loadingSlots={loadingSlots}
            onSelectRange={(dateStr, minH) => {
              const daySlots = weeklySlots[dateStr];
              const canFit =
                daySlots &&
                Array.from({ length: originalDurationHours }, (_, i) =>
                  daySlots.has(minH + i)
                ).every(Boolean);
              if (!canFit) return;
              setSelectedDate(dateStr);
              setSelectedStartHour(minH);
              setSelectedEndHour(minH + originalDurationHours);
            }}
            isHighlighted={(dateStr, hour) =>
              dateStr === selectedDate &&
              selectedStartHour !== null &&
              selectedEndHour !== null &&
              hour >= selectedStartHour &&
              hour < selectedEndHour
            }
            highlightLabel="New Time"
          />
        </div>

        {/* Sticky Footer */}
        <div className="flex shrink-0 flex-col justify-between gap-3 border-t border-outline-variant bg-surface-bright px-4 sm:px-6 py-3.5 sm:flex-row sm:items-center">
          {selectedDate &&
          selectedStartHour !== null &&
          selectedEndHour !== null ? (
            <div>
              <p className="text-xs text-text-muted">
                New Selected Time (PHT)
              </p>
              <p className="text-sm font-semibold text-text-primary tabular-nums">
                {formatDisplayDate(selectedDate)},{" "}
                {formatHourLabel(selectedStartHour)} &ndash;{" "}
                {formatHourLabel(selectedEndHour)}
              </p>
            </div>
          ) : (
            <p className="text-xs sm:text-sm text-text-secondary">
              Select an open slot above to reschedule your booking.
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="min-h-[44px] sm:min-h-[38px] rounded-full border border-outline-variant bg-surface-bright px-4 py-2 text-sm font-semibold text-text-primary transition-colors hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={
                submitting ||
                !selectedDate ||
                selectedStartHour === null ||
                selectedEndHour === null
              }
              onClick={handleConfirm}
              className="inline-flex min-h-[44px] sm:min-h-[38px] items-center justify-center gap-2 rounded-full bg-primary px-5 py-2 text-sm font-semibold text-on-primary transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
            >
              {submitting ? (
                <>
                  <span
                    aria-hidden="true"
                    className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent"
                  />
                  <span>Updating…</span>
                </>
              ) : (
                <span>Confirm New Time</span>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
