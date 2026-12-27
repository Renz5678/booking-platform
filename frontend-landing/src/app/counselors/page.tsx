"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { FormEvent, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import WeeklySlotGrid, {
  buildManilaSlotIso,
  formatDisplayDate,
  formatLocalDate,
  getManilaHour,
  type WeeklySlotMap,
} from "@/components/dashboard/WeeklySlotGrid";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import { api, ApiError } from "@/lib/api";
import { getCaptchaToken } from "@/lib/captcha";
import { getInitials } from "@/lib/routes";
import { getSafePhotoSrc } from "@/lib/safeUrl";
import type { CounselorProfile } from "@/types";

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

function CounselorsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, isLoading: authLoading } = useAuth();
  const { toast } = useToast();

  const initialSearch = searchParams.get("q") || "";
  const initialSpec = searchParams.get("spec") || "All";
  const deepLinkedCounselorId = searchParams.get("counselor");
  const deepLinkedDate = searchParams.get("date");

  const [counselors, setCounselors] = useState<CounselorProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [searchQuery, setSearchQuery] = useState(initialSearch);
  const [selectedSpec, setSelectedSpec] = useState(initialSpec);

  // Booking modal state
  const [manualBookingCounselor, setManualBookingCounselor] =
    useState<CounselorProfile | null>(null);
  const [dismissedDeepLinkId, setDismissedDeepLinkId] = useState<string | null>(null);
  const [bookingStep, setBookingStep] = useState<1 | 2>(1);
  const [currentWeekStart, setCurrentWeekStart] = useState<Date>(() => {
    const baseDate = deepLinkedDate ? new Date(`${deepLinkedDate}T00:00:00`) : new Date();
    return getMonday(isNaN(baseDate.getTime()) ? new Date() : baseDate);
  });
  const [weeklySlots, setWeeklySlots] = useState<WeeklySlotMap>({});
  const [loadedSlotsKey, setLoadedSlotsKey] = useState<string>("");

  const [selectedDate, setSelectedDate] = useState<string>("");
  const [selectedStartHour, setSelectedStartHour] = useState<number | null>(
    null
  );
  const [selectedEndHour, setSelectedEndHour] = useState<number | null>(null);

  // Intake form state
  const [reason, setReason] = useState("");
  const [modality, setModality] = useState("Video Call (Google Meet)");
  const [emergencyContactName, setEmergencyContactName] = useState("");
  const [emergencyContactPhone, setEmergencyContactPhone] = useState("");
  const [additionalNotes, setAdditionalNotes] = useState("");
  const [privacyAgreed, setPrivacyAgreed] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let active = true;
    api
      .get<CounselorProfile[]>("/counselors")
      .then((data) => {
        if (!active) return;
        setCounselors(Array.isArray(data) ? data : []);
        setLoadError(null);
      })
      .catch(() => {
        if (!active) return;
        setCounselors([]);
        setLoadError("Unable to load counselors right now. Please try again.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [reloadTick]);

  const bookingCounselor = useMemo(() => {
    if (manualBookingCounselor) return manualBookingCounselor;
    if (
      !deepLinkedCounselorId ||
      dismissedDeepLinkId === deepLinkedCounselorId ||
      loading ||
      authLoading ||
      user?.role !== "client"
    ) {
      return null;
    }
    return counselors.find((c) => c.id === deepLinkedCounselorId) || null;
  }, [
    manualBookingCounselor,
    deepLinkedCounselorId,
    dismissedDeepLinkId,
    loading,
    authLoading,
    user?.role,
    counselors,
  ]);

  const specializations = useMemo(() => {
    const set = new Set<string>();
    counselors.forEach((c) => {
      c.specialization_tags?.forEach((s) => set.add(s));
    });
    return ["All", ...Array.from(set).sort()];
  }, [counselors]);

  const updateUrlFilters = useCallback(
    (q: string, spec: string) => {
      const params = new URLSearchParams();
      if (q.trim()) params.set("q", q.trim());
      if (spec && spec !== "All") params.set("spec", spec);
      const qs = params.toString();
      router.replace(qs ? `/counselors?${qs}` : "/counselors", {
        scroll: false,
      });
    },
    [router]
  );

  const filteredCounselors = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return counselors.filter((c) => {
      const matchesSpec =
        selectedSpec === "All" ||
        c.specialization_tags?.includes(selectedSpec);
      if (!matchesSpec) return false;
      if (!q) return true;
      const name = c.user?.full_name?.toLowerCase() || "";
      const bio = c.bio?.toLowerCase() || "";
      const specs = (c.specialization_tags || []).join(" ").toLowerCase();
      return name.includes(q) || bio.includes(q) || specs.includes(q);
    });
  }, [counselors, searchQuery, selectedSpec]);

  const activeCounselorId = bookingCounselor?.id || null;
  const currentSlotsKey = activeCounselorId
    ? `${activeCounselorId}:${formatLocalDate(currentWeekStart)}`
    : "";
  const loadingSlots = Boolean(currentSlotsKey) && loadedSlotsKey !== currentSlotsKey;

  useEffect(() => {
    if (!activeCounselorId) return;
    let active = true;
    const end = new Date(currentWeekStart);
    end.setDate(end.getDate() + 6);
    const startStr = formatLocalDate(currentWeekStart);
    const endStr = formatLocalDate(end);
    const reqKey = `${activeCounselorId}:${startStr}`;

    api
      .get<Record<string, { available?: string[]; occupied?: string[] }>>(
        `/availability/${activeCounselorId}/slots?start_date=${startStr}&end_date=${endStr}&duration=60`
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
        if (active) setLoadedSlotsKey(reqKey);
      });

    return () => {
      active = false;
    };
  }, [activeCounselorId, currentWeekStart]);

  const openBookingModal = useCallback(
    (counselor: CounselorProfile, targetDateStr?: string | null) => {
      if (!user) {
        toast.info(
          "Please sign in to view live availability and book a session."
        );
        router.push(
          `/login?redirect=${encodeURIComponent(
            `/counselors?counselor=${counselor.id}`
          )}`
        );
        return;
      }

      if (user.role !== "client") {
        toast.info("Only client accounts can book counseling sessions.");
        return;
      }

      const baseDate = targetDateStr
        ? new Date(`${targetDateStr}T00:00:00`)
        : new Date();
      const monday = getMonday(
        isNaN(baseDate.getTime()) ? new Date() : baseDate
      );

      setManualBookingCounselor(counselor);
      setBookingStep(1);
      setLoadedSlotsKey("");
      setCurrentWeekStart(monday);
      setSelectedDate("");
      setSelectedStartHour(null);
      setSelectedEndHour(null);
      setReason("");
      setAdditionalNotes("");
      setPrivacyAgreed(false);
    },
    [user, toast, router]
  );

  const closeBookingModal = useCallback(() => {
    setManualBookingCounselor(null);
    if (deepLinkedCounselorId) {
      setDismissedDeepLinkId(deepLinkedCounselorId);
      updateUrlFilters(searchQuery, selectedSpec);
    }
  }, [deepLinkedCounselorId, searchQuery, selectedSpec, updateUrlFilters]);

  // Escape key closes modal
  useEffect(() => {
    if (!bookingCounselor) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !submitting) {
        closeBookingModal();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [bookingCounselor, submitting, closeBookingModal]);

  const handleWeekChange = (newMonday: Date) => {
    setLoadedSlotsKey("");
    setCurrentWeekStart(newMonday);
    setSelectedDate("");
    setSelectedStartHour(null);
    setSelectedEndHour(null);
  };

  const handleSelectRange = (dateStr: string, minHour: number, maxHour: number) => {
    setSelectedDate(dateStr);
    setSelectedStartHour(minHour);
    setSelectedEndHour(maxHour + 1);
  };

  const durationHours =
    selectedStartHour !== null && selectedEndHour !== null
      ? selectedEndHour - selectedStartHour
      : 0;
  const estimatedTotal = durationHours > 0 ? 700 * durationHours : 0;

  const handleBookingSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (
      !bookingCounselor ||
      !selectedDate ||
      selectedStartHour === null ||
      selectedEndHour === null
    ) {
      toast.error("Please select an available time slot first.");
      return;
    }
    if (!reason.trim()) {
      toast.error("Please share a brief reason for your counseling session.");
      return;
    }
    if (!privacyAgreed) {
      toast.error("Please acknowledge the confidentiality notice to continue.");
      return;
    }

    setSubmitting(true);
    try {
      const startIso = buildManilaSlotIso(selectedDate, selectedStartHour);
      const endIso = buildManilaSlotIso(selectedDate, selectedEndHour);

      const notesCombined = [
        modality ? `Preferred format: ${modality}` : "",
        emergencyContactName.trim()
          ? `Emergency contact: ${emergencyContactName.trim()} ${
              emergencyContactPhone.trim()
                ? `(${emergencyContactPhone.trim()})`
                : ""
            }`
          : "",
        additionalNotes.trim(),
      ]
        .filter(Boolean)
        .join("\n");

      const captchaToken = await getCaptchaToken("booking");
      const res = await api.post<{ id?: string; booking_id?: string }>(
        "/bookings/",
        {
          counselor_id: bookingCounselor.id,
          scheduled_start: startIso,
          scheduled_end: endIso,
          intake_concern_category: reason.trim(),
          intake_notes: notesCombined || undefined,
          captcha_token: captchaToken,
          honeypot: "",
        }
      );

      toast.success("Booking created! Complete your payment proof to confirm.");
      setManualBookingCounselor(null);
      if (deepLinkedCounselorId) setDismissedDeepLinkId(deepLinkedCounselorId);
      router.push(`/dashboard/bookings/${res.booking_id || res.id}`);
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : "Unable to create booking. The slot may no longer be available.";
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="bg-background py-12 sm:py-16">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        {/* Header */}
        <div className="max-w-2xl">
          <h1 className="font-serif text-headline-xl text-text-primary">
            Find the right counselor for you
          </h1>
          <p className="mt-3 min-h-[48px] text-body-md text-text-secondary">
            Browse PRC-licensed mental health professionals.{" "}
            {user ? (
              "Sessions are \u20B1700 per hour."
            ) : (
              <span>
                <Link
                  href="/login?redirect=/counselors"
                  className="inline-flex min-h-[44px] sm:min-h-[32px] items-center px-1 font-semibold text-secondary underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary rounded"
                >
                  Sign in
                </Link>{" "}
                when you&apos;re ready to view live time slots and book a
                session.
              </span>
            )}
          </p>
        </div>

        {/* Search & Filter Controls */}
        <div className="mt-8 space-y-4">
          <div className="relative max-w-md">
            <label htmlFor="counselor-search" className="sr-only">
              Search counselors by name, bio, or specialization
            </label>
            <span
              aria-hidden="true"
              className="material-symbols-outlined pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[20px] text-text-muted"
            >
              search
            </span>
            <input
              id="counselor-search"
              type="search"
              value={searchQuery}
              onChange={(e) => {
                const val = e.target.value;
                setSearchQuery(val);
                updateUrlFilters(val, selectedSpec);
              }}
              placeholder="Search by name or focus area…"
              className="w-full rounded-[4px] border border-outline-variant bg-surface-bright py-2.5 pl-11 pr-4 text-sm text-text-primary placeholder:text-text-muted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
            />
          </div>

          <div
            role="group"
            aria-label="Filter by specialization"
            className="flex min-h-[40px] flex-wrap gap-2"
          >
            {loading && specializations.length <= 1 ? (
              <>
                <span className="inline-flex min-h-[40px] sm:min-h-[36px] items-center rounded-full bg-primary px-4 py-1.5 text-xs font-medium text-white shadow-sm">
                  All
                </span>
                {[1, 2, 3, 4, 5].map((n) => (
                  <span
                    key={n}
                    aria-hidden="true"
                    className="inline-flex min-h-[40px] sm:min-h-[36px] w-24 animate-pulse rounded-full border border-border-subtle bg-surface-elevated"
                  />
                ))}
              </>
            ) : (
              specializations.map((spec) => {
                const active = selectedSpec === spec;
                return (
                  <button
                    key={spec}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      setSelectedSpec(spec);
                      updateUrlFilters(searchQuery, spec);
                    }}
                    className={`min-h-[40px] sm:min-h-[36px] rounded-full px-4 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                      active
                        ? "bg-primary text-white shadow-sm"
                        : "border border-border-subtle bg-surface-elevated text-text-secondary hover:bg-surface-muted hover:text-text-primary"
                    }`}
                  >
                    {spec}
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Counselor Grid */}
        <div className="mt-8">
          {loading ? (
            <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <div
                  key={n}
                  className="h-72 animate-pulse rounded-[4px] border border-outline-variant bg-surface-bright"
                />
              ))}
            </div>
          ) : loadError ? (
            <div className="rounded-[4px] border border-status-danger/30 bg-status-danger-bg p-10 text-center">
              <p className="text-sm font-medium text-status-danger">
                {loadError}
              </p>
              <button
                type="button"
                onClick={() => {
                  setLoading(true);
                  setLoadError(null);
                  setReloadTick((t) => t + 1);
                }}
                className="mt-4 inline-flex min-h-[44px] sm:min-h-[38px] items-center rounded-full bg-primary px-5 py-2 text-sm font-semibold text-on-primary transition-colors hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
              >
                Retry
              </button>
            </div>
          ) : filteredCounselors.length === 0 ? (
            <div className="rounded-[4px] border border-outline-variant bg-surface-bright p-12 text-center">
              <span
                aria-hidden="true"
                className="material-symbols-outlined text-4xl text-text-muted"
              >
                person_search
              </span>
              <h2 className="mt-3 font-serif text-xl font-medium text-text-primary">
                No matching counselors found
              </h2>
              <p className="mt-1 text-sm text-text-secondary">
                Try clearing your search or selecting a different focus area.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSearchQuery("");
                  setSelectedSpec("All");
                  updateUrlFilters("", "All");
                }}
                className="mt-5 inline-flex min-h-[44px] sm:min-h-[38px] items-center rounded-full bg-primary px-5 py-2 text-sm font-semibold text-on-primary transition-colors hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
              >
                Reset Filters
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
              {filteredCounselors.map((counselor) => {
                const fullName =
                  counselor.user?.full_name || "Licensed Counselor";
                return (
                  <article
                    key={counselor.id}
                    className="flex flex-col justify-between rounded-[4px] border border-outline-variant bg-surface-bright p-6 transition-colors hover:border-primary/40"
                  >
                    <div>
                      <div className="flex items-start gap-4">
                        {getSafePhotoSrc(counselor.photo_url) ? (
                          <img
                            src={getSafePhotoSrc(counselor.photo_url)!}
                            alt={fullName}
                            className="h-14 w-14 shrink-0 rounded-full object-cover object-top border border-outline-variant"
                          />
                        ) : (
                          <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-secondary-container font-serif text-lg font-medium text-secondary">
                            {getInitials(fullName)}
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <h2 className="truncate text-lg font-semibold text-text-primary">
                            {fullName}
                          </h2>
                          <p className="mt-0.5 text-xs font-medium text-secondary">
                            PRC-Verified Practitioner
                          </p>
                        </div>
                      </div>

                      {counselor.specialization_tags &&
                        counselor.specialization_tags.length > 0 && (
                          <div className="mt-4 flex flex-wrap gap-1.5">
                            {counselor.specialization_tags
                              .slice(0, 4)
                              .map((spec) => (
                                <span
                                  key={spec}
                                  className="rounded-full bg-surface-muted px-2.5 py-0.5 text-xs font-medium text-text-secondary"
                                >
                                  {spec}
                                </span>
                              ))}
                          </div>
                        )}

                      <p className="mt-4 line-clamp-3 text-body-sm text-text-secondary">
                        {counselor.bio ||
                          "Providing compassionate, evidence-based, and confidential mental health care."}
                      </p>
                    </div>

                    <div className="mt-6 border-t border-outline-variant pt-4">
                      <div
                        className={`flex flex-wrap items-center gap-3 ${
                          user ? "justify-between" : "justify-end"
                        }`}
                      >
                        {user && (
                          <div>
                            <span className="text-xs text-text-muted">
                              Session Rate
                            </span>
                            <p className="text-sm font-semibold text-text-primary tabular-nums">
                              &#8369;700 / hr
                            </p>
                          </div>
                        )}
                        <div className="flex flex-wrap items-center gap-2">
                          <Link
                            href={`/counselors/${counselor.id}`}
                            className="inline-flex min-h-[44px] sm:min-h-[38px] items-center justify-center rounded-full border border-outline-variant bg-surface-bright px-3.5 py-2 text-xs font-semibold text-text-primary transition-colors hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
                          >
                            View Profile
                          </Link>
                          <button
                            type="button"
                            onClick={() => openBookingModal(counselor)}
                            className="inline-flex min-h-[44px] sm:min-h-[38px] items-center justify-center rounded-full bg-primary px-4 py-2 text-xs font-semibold text-on-primary transition-colors hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
                          >
                            {user ? "Book Session" : "Sign in to Book"}
                          </button>
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* 2-Step Booking Modal */}
      {bookingCounselor && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="booking-modal-title"
          data-lenis-prevent
          className="fixed inset-0 z-50 flex items-center justify-center bg-primary/45 p-4 animate-fade-in overscroll-contain"
          onClick={(e) => {
            if (e.target === e.currentTarget && !submitting) {
              closeBookingModal();
            }
          }}
        >
          <div className="relative flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-[8px] border border-outline-variant bg-surface-bright shadow-2xl animate-scale-in">
            {/* Modal Header */}
            <div className="flex shrink-0 items-center justify-between border-b border-outline-variant px-4 sm:px-6 py-4">
              <div>
                <p className="text-xs font-medium text-secondary">
                  Step {bookingStep} of 2:{" "}
                  {bookingStep === 1
                    ? "Select Available Time"
                    : "Intake & Request"}
                </p>
                <h2
                  id="booking-modal-title"
                  className="font-serif text-xl font-medium text-text-primary"
                >
                  Book with {bookingCounselor.user?.full_name || "Counselor"}
                </h2>
              </div>
              <button
                type="button"
                aria-label="Close booking dialog"
                disabled={submitting}
                onClick={closeBookingModal}
                className="flex h-11 w-11 sm:h-9 sm:w-9 items-center justify-center rounded-[4px] text-text-muted transition-colors hover:bg-surface-muted hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
              >
                <span
                  aria-hidden="true"
                  className="material-symbols-outlined text-[20px]"
                >
                  close
                </span>
              </button>
            </div>

            {bookingStep === 1 ? (
              <>
                <div data-lenis-prevent className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 space-y-4">
                  <WeeklySlotGrid
                    currentWeekStart={currentWeekStart}
                    onWeekChange={handleWeekChange}
                    availableWeeklySlots={weeklySlots}
                    loadingSlots={loadingSlots}
                    onSelectRange={handleSelectRange}
                    isHighlighted={(dateStr, hour) =>
                      dateStr === selectedDate &&
                      selectedStartHour !== null &&
                      selectedEndHour !== null &&
                      hour >= selectedStartHour &&
                      hour < selectedEndHour
                    }
                    highlightLabel="Selected"
                  />

                  {/* Tap-accessible Duration Selector */}
                  {selectedDate && selectedStartHour !== null && (
                    <div className="flex flex-wrap items-center gap-3 rounded-[4px] border border-outline-variant bg-surface-container-low px-4 py-3">
                      <span className="text-xs font-semibold text-text-primary">
                        Duration:
                      </span>
                      {[1, 2].map((hrs) => {
                        const canFit = Array.from(
                          { length: hrs },
                          (_, i) => selectedStartHour + i
                        ).every((h) => !!weeklySlots[selectedDate]?.has(h));
                        const active = durationHours === hrs;
                        return (
                          <button
                            key={hrs}
                            type="button"
                            disabled={!canFit}
                            aria-pressed={active}
                            onClick={() =>
                              setSelectedEndHour(selectedStartHour + hrs)
                            }
                            className={`min-h-[44px] sm:min-h-[34px] rounded-full px-4 py-1.5 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary ${
                              active
                                ? "bg-secondary text-on-secondary"
                                : "border border-outline-variant bg-surface-bright text-text-primary hover:bg-surface-muted"
                            }`}
                          >
                            {hrs} {hrs === 1 ? "hr" : "hrs"} (&#8369;
                            {(700 * hrs).toLocaleString()})
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Sticky Step 1 Footer */}
                <div className="flex shrink-0 flex-col justify-between gap-3 border-t border-outline-variant bg-surface-bright px-4 sm:px-6 py-3.5 sm:flex-row sm:items-center">
                  {selectedDate &&
                  selectedStartHour !== null &&
                  selectedEndHour !== null ? (
                    <div>
                      <p className="text-xs text-text-muted">
                        Selected Session (PHT)
                      </p>
                      <p className="text-sm font-semibold text-text-primary tabular-nums">
                        {formatDisplayDate(selectedDate)},{" "}
                        {formatHourLabel(selectedStartHour)} &ndash;{" "}
                        {formatHourLabel(selectedEndHour)} ({durationHours}{" "}
                        {durationHours === 1 ? "hr" : "hrs"})
                      </p>
                      <p className="text-xs font-semibold text-secondary tabular-nums">
                        Estimated Total: &#8369;
                        {estimatedTotal.toLocaleString()}
                      </p>
                    </div>
                  ) : (
                    <p className="text-xs sm:text-sm text-text-secondary">
                      Select an open slot above (&#8369;700/hr).
                    </p>
                  )}

                  <button
                    type="button"
                    disabled={
                      !selectedDate ||
                      selectedStartHour === null ||
                      selectedEndHour === null
                    }
                    onClick={() => setBookingStep(2)}
                    className="inline-flex min-h-[44px] sm:min-h-[40px] shrink-0 items-center justify-center gap-2 rounded-full bg-primary px-5 py-2.5 text-sm font-semibold text-on-primary transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
                  >
                    <span>Continue to Intake Details</span>
                    <span
                      aria-hidden="true"
                      className="material-symbols-outlined text-[18px]"
                    >
                      arrow_forward
                    </span>
                  </button>
                </div>
              </>
            ) : (
              <form onSubmit={handleBookingSubmit} className="flex flex-1 flex-col overflow-hidden">
                <div data-lenis-prevent className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 space-y-5">
                  <div className="rounded-[4px] border border-outline-variant bg-secondary-container/45 p-4 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-semibold text-text-primary tabular-nums">
                          {selectedDate ? formatDisplayDate(selectedDate) : ""},{" "}
                          {selectedStartHour !== null &&
                            formatHourLabel(selectedStartHour)}{" "}
                          &ndash;{" "}
                          {selectedEndHour !== null &&
                            formatHourLabel(selectedEndHour)}
                        </span>
                        <p className="text-xs text-text-secondary tabular-nums">
                          Total Fee: &#8369;{estimatedTotal.toLocaleString()}{" "}
                          ({durationHours}{" "}
                          {durationHours === 1 ? "hr" : "hrs"} at &#8369;700/hr)
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setBookingStep(1)}
                        className="inline-flex min-h-[44px] sm:min-h-[32px] items-center px-2 text-xs font-semibold text-secondary underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary rounded"
                      >
                        Change Time
                      </button>
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="intake-reason"
                      className="block text-sm font-medium text-text-primary"
                    >
                      What brings you to counseling?{" "}
                      <span className="text-status-danger">*</span>
                    </label>
                    <textarea
                      id="intake-reason"
                      required
                      maxLength={500}
                      rows={3}
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      placeholder="Share briefly what you'd like to focus on in this session…"
                      className="mt-1.5 w-full rounded-[4px] border border-outline-variant bg-background px-4 py-2.5 text-sm text-text-primary placeholder:text-text-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
                    />
                    <p className="mt-1 text-right text-xs text-text-muted tabular-nums">
                      {reason.length}/500
                    </p>
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="intake-modality"
                        className="block text-sm font-medium text-text-primary"
                      >
                        Preferred Session Format
                      </label>
                      <div className="relative mt-1.5">
                        <select
                          id="intake-modality"
                          value={modality}
                          onChange={(e) => setModality(e.target.value)}
                          className="select-control min-h-[44px] w-full rounded-[4px] border border-outline-variant bg-background py-2.5 pl-4 pr-10 text-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
                        >
                          <option value="Video Call (Google Meet)">
                            Video Call (Google Meet)
                          </option>
                          <option value="Audio Only Call">Audio Only Call</option>
                        </select>
                        <span
                          aria-hidden="true"
                          className="material-symbols-outlined pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[20px] text-text-muted"
                        >
                          expand_more
                        </span>
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="intake-notes"
                        className="block text-sm font-medium text-text-primary"
                      >
                        Additional Notes (Optional)
                      </label>
                      <input
                        id="intake-notes"
                        type="text"
                        value={additionalNotes}
                        onChange={(e) => setAdditionalNotes(e.target.value)}
                        placeholder="Language preference, accessibility needs, etc."
                        className="mt-1.5 w-full rounded-[4px] border border-outline-variant bg-background px-4 py-2.5 text-sm text-text-primary placeholder:text-text-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="intake-emergency-name"
                        className="block text-sm font-medium text-text-primary"
                      >
                        Emergency Contact Name (Optional)
                      </label>
                      <input
                        id="intake-emergency-name"
                        type="text"
                        value={emergencyContactName}
                        onChange={(e) =>
                          setEmergencyContactName(e.target.value)
                        }
                        placeholder="Trusted family member or friend"
                        className="mt-1.5 w-full rounded-[4px] border border-outline-variant bg-background px-4 py-2.5 text-sm text-text-primary placeholder:text-text-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="intake-emergency-phone"
                        className="block text-sm font-medium text-text-primary"
                      >
                        Emergency Contact Phone (Optional)
                      </label>
                      <input
                        id="intake-emergency-phone"
                        type="tel"
                        value={emergencyContactPhone}
                        onChange={(e) =>
                          setEmergencyContactPhone(e.target.value)
                        }
                        placeholder="09XX-XXX-XXXX"
                        className="mt-1.5 w-full rounded-[4px] border border-outline-variant bg-background px-4 py-2.5 text-sm text-text-primary placeholder:text-text-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
                      />
                    </div>
                  </div>

                  <label className="flex min-h-[44px] items-start gap-2.5 rounded-[4px] border border-outline-variant bg-background p-3.5 text-xs text-text-secondary cursor-pointer">
                    <input
                      type="checkbox"
                      required
                      checked={privacyAgreed}
                      onChange={(e) => setPrivacyAgreed(e.target.checked)}
                      className="mt-0.5 h-4 w-4 shrink-0 rounded border-border-strong text-secondary focus:ring-secondary"
                    />
                    <span>
                      I understand that my intake notes are confidential under
                      RA 10173 and will be shared only with my selected
                      counselor.{" "}
                      <span className="font-semibold text-status-danger">
                        * (Required)
                      </span>
                    </span>
                  </label>
                </div>

                {/* Sticky Step 2 Footer */}
                <div className="flex shrink-0 flex-col-reverse gap-2.5 border-t border-outline-variant bg-surface-bright px-4 sm:px-6 py-3.5 sm:flex-row sm:justify-between">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => setBookingStep(1)}
                    className="min-h-[44px] sm:min-h-[40px] rounded-full border border-outline-variant bg-surface-bright px-5 py-2 text-sm font-semibold text-text-primary transition-colors hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
                  >
                    Back to Time Selection
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="inline-flex min-h-[44px] sm:min-h-[40px] items-center justify-center gap-2 rounded-full bg-primary px-6 py-2 text-sm font-semibold text-on-primary transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
                  >
                    {submitting ? (
                      <>
                        <span
                          aria-hidden="true"
                          className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent"
                        />
                        <span>Submitting Request…</span>
                      </>
                    ) : (
                      <span>Request Slot &amp; Proceed to Payment</span>
                    )}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default function CounselorsPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
          <h1 className="font-serif text-headline-xl text-primary mb-6">
            Licensed Counselors &amp; Psychologists
          </h1>
          <div className="h-64 animate-pulse rounded-[4px] border border-outline-variant bg-surface-bright" />
        </div>
      }
    >
      <CounselorsContent />
    </Suspense>
  );
}
