"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import ProtectedRoute from "@/components/auth/ProtectedRoute";
import DashboardLayout from "@/components/layout/DashboardLayout";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import { api } from "@/lib/api";
import { isBookingPast } from "@/lib/bookingTime";
import { getTimeBasedGreeting } from "@/lib/routes";
import { getSafeHttpUrl } from "@/lib/safeUrl";
import type { Booking, CounselorProfile } from "@/types";

function formatManilaDateTime(iso: string): string {
  return new Date(iso).toLocaleString("en-US", {
    timeZone: "Asia/Manila",
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export default function CounselorDashboardPage() {
  const { user } = useAuth();
  const { toast } = useToast();
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [profile, setProfile] = useState<CounselorProfile | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (user?.role !== "counselor") return;
    let active = true;
    const loadBookings = async () => {
      try {
        const [data, myProfile] = await Promise.all([
          api.get<Booking[]>("/bookings/counselor/me"),
          api
            .get<CounselorProfile>("/counselors/me/profile")
            .catch(() => null),
        ]);
        if (active && Array.isArray(data)) {
          setBookings(data);
        }
        if (active && myProfile) {
          setProfile(myProfile);
        }
      } catch {
        if (active) toast.error("Unable to load your counselor schedule.");
      } finally {
        if (active) setLoading(false);
      }
    };
    loadBookings();
    return () => {
      active = false;
    };
  }, [user?.role, toast]);

  const {
    readyForVerification,
    awaitingProof,
    upcomingConfirmed,
    completedCount,
  } = useMemo(() => {
    const pending = bookings.filter((b) => b.status === "pending_payment");
    const ready = pending.filter(
      (b) => Boolean(b.payment?.proof_url) && !isBookingPast(b.scheduled_end)
    );
    const awaiting = pending.filter(
      (b) => !b.payment?.proof_url || isBookingPast(b.scheduled_end)
    );
    const confirmed = bookings
      .filter((b) => b.status === "confirmed")
      .sort(
        (a, b) =>
          new Date(a.scheduled_start).getTime() -
          new Date(b.scheduled_start).getTime()
      );
    const completed = bookings.filter((b) => b.status === "completed").length;
    return {
      readyForVerification: ready,
      awaitingProof: awaiting,
      upcomingConfirmed: confirmed,
      completedCount: completed,
    };
  }, [bookings]);

  const displayName = user?.full_name || "Counselor";

  return (
    <ProtectedRoute allowedRoles={["counselor"]}>
      <DashboardLayout role="counselor">
        <div className="space-y-8">
          {/* Header */}
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div>
              <h1 className="font-serif text-headline-lg text-text-primary">
                {getTimeBasedGreeting()}, {displayName}
              </h1>
              <p className="mt-1 text-sm text-text-secondary">
                Review incoming payment proofs, upcoming sessions, and your
                weekly availability.
              </p>
            </div>
            <div className="flex flex-wrap gap-2.5">
              <Link
                href="/counselor/availability"
                className="inline-flex min-h-[44px] sm:min-h-[38px] items-center rounded-full border border-outline-variant bg-surface-bright px-4 py-2 text-xs font-semibold text-text-primary transition-colors hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
              >
                Manage Availability
              </Link>
              <Link
                href="/counselor/profile"
                className="inline-flex min-h-[44px] sm:min-h-[38px] items-center rounded-full bg-primary px-5 py-2 text-xs font-semibold text-on-primary transition-colors hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
              >
                Edit Profile
              </Link>
            </div>
          </div>

          {/* Pending or Deactivated Account Notice */}
          {profile && (!profile.is_active || !profile.is_verified) && (
            <div className="rounded-[4px] border border-status-warning/30 bg-status-warning-bg p-4 text-sm text-status-warning">
              {!profile.is_verified
                ? "Your counselor profile is currently pending admin verification. Make sure your PRC credentials and bio are complete in "
                : "Your counselor profile is currently deactivated and hidden from the public directory. Contact an admin or update "}
              <Link href="/counselor/profile" className="font-semibold underline">
                Profile Setup
              </Link>
              .
            </div>
          )}

          {/* Summary Cards */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="rounded-[4px] border border-outline-variant bg-surface-bright p-5">
              <p className="text-xs font-medium text-text-muted">
                Ready for Verification
              </p>
              <p className="mt-2 font-serif text-3xl font-medium text-status-warning tabular-nums">
                {loading ? "—" : readyForVerification.length}
              </p>
              {awaitingProof.length > 0 && (
                <p className="mt-1 text-xs text-text-muted tabular-nums">
                  {awaitingProof.length} awaiting proof
                </p>
              )}
            </div>
            <div className="rounded-[4px] border border-outline-variant bg-surface-bright p-5">
              <p className="text-xs font-medium text-text-muted">
                Confirmed Upcoming
              </p>
              <p className="mt-2 font-serif text-3xl font-medium text-secondary tabular-nums">
                {loading ? "—" : upcomingConfirmed.length}
              </p>
            </div>
            <div className="rounded-[4px] border border-outline-variant bg-surface-bright p-5">
              <p className="text-xs font-medium text-text-muted">
                Completed Sessions
              </p>
              <p className="mt-2 font-serif text-3xl font-medium text-text-primary tabular-nums">
                {loading ? "—" : completedCount}
              </p>
            </div>
          </div>

          {/* Ready for Verification List */}
          {readyForVerification.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-serif text-xl font-medium text-text-primary">
                  Ready for Verification ({readyForVerification.length})
                </h2>
                <Link
                  href="/counselor/bookings"
                  className="inline-flex min-h-[44px] sm:min-h-[32px] items-center px-1 text-xs font-semibold text-secondary underline"
                >
                  View all bookings
                </Link>
              </div>
              <div className="space-y-3">
                {readyForVerification.map((b) => {
                  const clientName =
                    b.client_name || b.client?.full_name || "Client";
                  return (
                    <div
                      key={b.id}
                      className="flex flex-col justify-between gap-3 rounded-[4px] border border-status-warning/40 bg-surface-bright p-5 sm:flex-row sm:items-center"
                    >
                      <div>
                        <p className="text-sm font-semibold text-text-primary">
                          {clientName}
                        </p>
                        <p className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-text-secondary tabular-nums">
                          <span>{formatManilaDateTime(b.scheduled_start)} PHT</span>
                          {b.payment?.amount != null && (
                            <span className="font-medium text-text-primary">
                              &#8369;{Number(b.payment.amount).toLocaleString()}
                            </span>
                          )}
                        </p>
                        <p className="mt-1 text-xs font-medium text-status-warning">
                          Payment proof uploaded, ready for review
                        </p>
                      </div>
                      <Link
                        href={`/counselor/bookings/${b.id}`}
                        className="inline-flex min-h-[44px] sm:min-h-[36px] shrink-0 items-center justify-center rounded-full bg-primary px-4 py-2 text-xs font-semibold text-on-primary transition-colors hover:bg-primary-hover"
                      >
                        Review Proof
                      </Link>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Awaiting Payment Proof List */}
          {awaitingProof.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-serif text-lg font-medium text-text-primary">
                  Awaiting Payment Proof ({awaitingProof.length})
                </h2>
              </div>
              <div className="space-y-2.5">
                {awaitingProof.map((b) => {
                  const clientName =
                    b.client_name || b.client?.full_name || "Client";
                  return (
                    <div
                      key={b.id}
                      className="flex flex-col justify-between gap-3 rounded-[4px] border border-outline-variant bg-surface-container-low p-4 sm:flex-row sm:items-center"
                    >
                      <div>
                        <p className="text-sm font-medium text-text-primary">
                          {clientName}
                        </p>
                        <p className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-text-secondary tabular-nums">
                          <span>{formatManilaDateTime(b.scheduled_start)} PHT</span>
                          {b.payment?.amount != null && (
                            <span className="font-medium text-text-primary">
                              &#8369;{Number(b.payment.amount).toLocaleString()}
                            </span>
                          )}
                        </p>
                        <p className="mt-0.5 text-xs text-text-muted">
                          {isBookingPast(b.scheduled_end)
                            ? "Session time has passed"
                            : "Waiting for client to upload payment proof"}
                        </p>
                      </div>
                      <Link
                        href={`/counselor/bookings/${b.id}`}
                        className="inline-flex min-h-[44px] sm:min-h-[34px] shrink-0 items-center justify-center rounded-full border border-outline-variant bg-surface-bright px-4 py-1.5 text-xs font-semibold text-text-primary transition-colors hover:bg-surface-muted"
                      >
                        View details
                      </Link>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Upcoming Confirmed Sessions */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-serif text-xl font-medium text-text-primary">
                Upcoming Confirmed Sessions
              </h2>
              <Link
                href="/counselor/bookings"
                className="inline-flex min-h-[44px] sm:min-h-[32px] items-center px-1 text-xs font-semibold text-secondary underline"
              >
                All bookings
              </Link>
            </div>

            {loading ? (
              <div className="h-32 animate-pulse rounded-[4px] border border-outline-variant bg-surface-bright" />
            ) : upcomingConfirmed.length === 0 ? (
              <div className="rounded-[4px] border border-outline-variant bg-surface-bright p-8 text-center">
                <p className="text-sm text-text-secondary">
                  No confirmed upcoming sessions right now.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {upcomingConfirmed.slice(0, 5).map((b) => {
                  const clientName =
                    b.client_name || b.client?.full_name || "Client";
                  return (
                    <div
                      key={b.id}
                      className="flex flex-col justify-between gap-3 rounded-[4px] border border-outline-variant bg-surface-bright p-5 sm:flex-row sm:items-center"
                    >
                      <div>
                        <p className="text-sm font-semibold text-text-primary">
                          {clientName}
                        </p>
                        <p className="mt-0.5 text-xs text-text-secondary tabular-nums">
                          {formatManilaDateTime(b.scheduled_start)} PHT
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2.5">
                        {isBookingPast(b.scheduled_end) ? (
                          <Link
                            href={`/counselor/bookings/${b.id}`}
                            className="inline-flex min-h-[44px] sm:min-h-[36px] items-center rounded-full bg-primary px-4 py-2 text-xs font-semibold text-on-primary transition-colors hover:bg-primary-hover"
                          >
                            Mark Outcome
                          </Link>
                        ) : (
                          getSafeHttpUrl(b.meeting_link) && (
                            <a
                              href={getSafeHttpUrl(b.meeting_link)!}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex min-h-[44px] sm:min-h-[36px] items-center gap-1.5 rounded-full bg-secondary px-4 py-2 text-xs font-semibold text-on-secondary transition-colors hover:opacity-90"
                            >
                              <span
                                aria-hidden="true"
                                className="material-symbols-outlined text-[16px]"
                              >
                                open_in_new
                              </span>
                              <span>Open Google Meet</span>
                            </a>
                          )
                        )}
                        <Link
                          href={`/counselor/bookings/${b.id}`}
                          className="inline-flex min-h-[44px] sm:min-h-[36px] items-center rounded-full border border-outline-variant bg-surface-bright px-4 py-2 text-xs font-semibold text-text-primary transition-colors hover:bg-surface-muted"
                        >
                          View details
                        </Link>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </DashboardLayout>
    </ProtectedRoute>
  );
}
