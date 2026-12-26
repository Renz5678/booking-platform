"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import ProtectedRoute from "@/components/auth/ProtectedRoute";
import DashboardLayout from "@/components/layout/DashboardLayout";
import { DetailPageSkeleton } from "@/components/ui/LoadingState";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import { api, ApiError } from "@/lib/api";
import { isBookingPast } from "@/lib/bookingTime";
import {
  getSafeHttpUrl,
  getSafeImageSrc,
  isSafeDocumentUrl,
  openSafeDocument,
} from "@/lib/safeUrl";
import type { Booking } from "@/types";

function formatManilaDateTime(iso: string): string {
  return new Date(iso).toLocaleString("en-US", {
    timeZone: "Asia/Manila",
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export default function CounselorBookingDetailPage() {
  const params = useParams<{ id: string }>();
  const bookingId = params.id;
  const { user } = useAuth();
  const { toast, confirm } = useToast();

  const [booking, setBooking] = useState<Booking | null>(null);
  const [loading, setLoading] = useState(true);
  const [reloadTick, setReloadTick] = useState(0);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [receiptImgError, setReceiptImgError] = useState(false);

  const loadBooking = useCallback(() => {
    setReloadTick((t) => t + 1);
  }, []);

  useEffect(() => {
    if (user?.role !== "counselor") return;
    let active = true;
    api
      .get<Booking>(`/bookings/${bookingId}`)
      .then((data) => {
        if (active) setBooking(data);
      })
      .catch(() => {
        if (active) toast.error("Unable to load booking details.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [user?.role, bookingId, reloadTick, toast]);

  const handleVerifyPayment = async () => {
    if (!booking) return;
    const ok = await confirm({
      title: "Verify payment & confirm session?",
      message:
        "Confirming payment will mark this booking as Confirmed and notify the client.",
      confirmText: "Verify & Confirm",
      cancelText: "Review Again",
    });
    if (!ok) return;

    setBusyAction("verify");
    try {
      await api.post(`/payments/${booking.id}/verify`);
      toast.success("Payment verified and session confirmed.");
      await loadBooking();
    } catch (err) {
      const msg =
        err instanceof ApiError ? err.message : "Failed to verify payment.";
      toast.error(msg);
    } finally {
      setBusyAction(null);
    }
  };

  const handleRejectPayment = async () => {
    if (!booking) return;
    const ok = await confirm({
      title: "Reject payment proof?",
      message:
        "The client will be asked to re-upload a valid payment receipt.",
      confirmText: "Reject Proof",
      cancelText: "Cancel",
      variant: "danger",
    });
    if (!ok) return;

    setBusyAction("reject");
    try {
      await api.post(`/payments/${booking.id}/reject`);
      toast.info("Payment proof rejected.");
      await loadBooking();
    } catch (err) {
      const msg =
        err instanceof ApiError ? err.message : "Failed to reject payment.";
      toast.error(msg);
    } finally {
      setBusyAction(null);
    }
  };

  const handleUpdateStatus = async (status: "completed" | "no_show") => {
    if (!booking) return;
    const label = status === "completed" ? "Completed" : "No Show";
    const ok = await confirm({
      title: `Mark session as ${label}?`,
      message: `Are you sure you want to update this booking status to ${label}?`,
      confirmText: `Mark ${label}`,
      cancelText: "Cancel",
    });
    if (!ok) return;

    setBusyAction(status);
    try {
      await api.put(`/bookings/${booking.id}/status`, { status });
      toast.success(`Session marked as ${label}.`);
      await loadBooking();
    } catch (err) {
      const msg =
        err instanceof ApiError ? err.message : "Unable to update status.";
      toast.error(msg);
    } finally {
      setBusyAction(null);
    }
  };

  const handleCounselorCancel = async () => {
    if (!booking) return;
    const ok = await confirm({
      title: "Cancel this client session?",
      message:
        "Are you sure you want to cancel this session? The client will be notified.",
      confirmText: "Cancel Session",
      cancelText: "Keep Session",
      variant: "danger",
    });
    if (!ok) return;

    setBusyAction("cancel");
    try {
      await api.post(`/bookings/${booking.id}/counselor-cancel`);
      toast.success("Session cancelled.");
      await loadBooking();
    } catch (err) {
      const msg =
        err instanceof ApiError ? err.message : "Unable to cancel session.";
      toast.error(msg);
    } finally {
      setBusyAction(null);
    }
  };

  const clientName =
    booking?.client_name || booking?.client?.full_name || "Client";

  return (
    <ProtectedRoute allowedRoles={["counselor"]}>
      <DashboardLayout role="counselor">
        <div className="space-y-6">
          <Link
            href="/counselor/bookings"
            className="inline-flex min-h-[44px] sm:min-h-[32px] items-center gap-1.5 text-sm font-medium text-secondary hover:underline"
          >
            <span
              aria-hidden="true"
              className="material-symbols-outlined text-[18px]"
            >
              arrow_back
            </span>
            <span>All bookings</span>
          </Link>

          {loading ? (
            <DetailPageSkeleton label="Loading session details…" />
          ) : !booking ? (
            <div className="rounded-[4px] border border-outline-variant bg-surface-bright p-8 text-center">
              <p className="text-sm text-text-secondary">Booking not found.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <div className="space-y-6 lg:col-span-7">
                <div className="rounded-[4px] border border-outline-variant bg-surface-bright p-6">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h1 className="font-serif text-2xl font-medium text-text-primary">
                        {clientName}
                      </h1>
                    </div>
                    <span
                      className={`rounded-full px-3 py-1 text-xs font-semibold capitalize ${
                        booking.status === "confirmed"
                          ? "bg-status-success-bg text-status-success"
                          : booking.status === "pending_payment"
                            ? "bg-status-warning-bg text-status-warning"
                            : booking.status === "cancelled"
                              ? "bg-status-danger-bg text-status-danger"
                              : "bg-surface-muted text-text-secondary"
                      }`}
                    >
                      {booking.status === "no_show"
                        ? "No Show"
                        : booking.status.replaceAll("_", " ")}
                    </span>
                  </div>

                  <dl className="mt-6 grid grid-cols-1 gap-4 border-t border-border-subtle pt-5 sm:grid-cols-2">
                    <div>
                      <dt className="text-xs text-text-muted">Start Time</dt>
                      <dd className="mt-0.5 text-sm font-semibold text-text-primary tabular-nums">
                        {formatManilaDateTime(booking.scheduled_start)} PHT
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-text-muted">End Time</dt>
                      <dd className="mt-0.5 text-sm font-semibold text-text-primary tabular-nums">
                        {formatManilaDateTime(booking.scheduled_end)} PHT
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-text-muted">Session Fee</dt>
                      <dd className="mt-0.5 text-base font-semibold text-text-primary tabular-nums">
                        {booking.payment?.amount != null
                          ? `₱${Number(booking.payment.amount).toLocaleString()}`
                          : "—"}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-text-muted">Meet Link</dt>
                      <dd className="mt-0.5 text-sm">
                        {getSafeHttpUrl(booking.meeting_link) ? (
                          isBookingPast(booking.scheduled_end) ? (
                            <span className="text-text-muted">Session ended</span>
                          ) : (
                            <a
                              href={getSafeHttpUrl(booking.meeting_link)!}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex min-h-[44px] sm:min-h-[32px] items-center gap-1.5 font-semibold text-secondary underline"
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
                        ) : (
                          <span className="text-text-muted">Not generated</span>
                        )}
                      </dd>
                    </div>
                  </dl>

                  {booking.status === "confirmed" && (() => {
                    const sessionEnded = isBookingPast(booking.scheduled_end);
                    return (
                      <div className="mt-6 space-y-2.5 border-t border-outline-variant pt-5">
                        <div className="flex flex-wrap gap-2.5">
                          <button
                            type="button"
                            disabled={!!busyAction || !sessionEnded}
                            onClick={() => handleUpdateStatus("completed")}
                            className={`min-h-[44px] sm:min-h-[38px] rounded-full px-4 py-2 text-xs font-semibold transition-colors disabled:opacity-50 ${
                              sessionEnded
                                ? "bg-primary text-on-primary hover:bg-primary-hover"
                                : "border border-outline-variant bg-surface-container-low text-text-muted cursor-not-allowed"
                            }`}
                          >
                            Mark Completed
                          </button>
                          <button
                            type="button"
                            disabled={!!busyAction || !sessionEnded}
                            onClick={() => handleUpdateStatus("no_show")}
                            className={`min-h-[44px] sm:min-h-[38px] rounded-full border border-outline-variant px-4 py-2 text-xs font-semibold transition-colors disabled:opacity-50 ${
                              sessionEnded
                                ? "bg-surface-bright text-text-primary hover:bg-surface-muted"
                                : "bg-surface-container-low text-text-muted cursor-not-allowed"
                            }`}
                          >
                            Mark No Show
                          </button>
                          {!sessionEnded && (
                            <button
                              type="button"
                              disabled={!!busyAction}
                              onClick={handleCounselorCancel}
                              className="min-h-[44px] sm:min-h-[38px] rounded-full border border-status-danger/30 bg-status-danger-bg px-4 py-2 text-xs font-semibold text-status-danger transition-colors hover:bg-status-danger hover:text-white disabled:opacity-50"
                            >
                              Cancel Session
                            </button>
                          )}
                        </div>
                        {!sessionEnded && (
                          <p className="text-xs text-text-muted">
                            Mark Completed and Mark No Show become available
                            once the session ends.
                          </p>
                        )}
                      </div>
                    );
                  })()}
                </div>

                {booking.intake_form && (
                  <div className="rounded-[4px] border border-outline-variant bg-surface-bright p-6">
                    <h2 className="font-serif text-lg font-medium text-text-primary">
                      Client Intake Information
                    </h2>
                    <dl className="mt-4 space-y-3 text-sm">
                      <div>
                        <dt className="text-xs font-medium text-text-muted">
                          Concern Category
                        </dt>
                        <dd className="mt-0.5 text-text-primary">
                          {booking.intake_form.concern_category}
                        </dd>
                      </div>
                      {booking.intake_form.notes && (
                        <div>
                          <dt className="text-xs font-medium text-text-muted">
                            Notes
                          </dt>
                          <dd className="mt-0.5 whitespace-pre-line text-text-primary">
                            {booking.intake_form.notes}
                          </dd>
                        </div>
                      )}
                    </dl>
                  </div>
                )}

                <p className="text-xs text-text-muted tabular-nums">
                  Reference ID: {booking.id.slice(0, 8).toUpperCase()}
                </p>
              </div>

              {/* Payment Verification */}
              <div className="lg:col-span-5">
                <div className="rounded-[4px] border border-outline-variant bg-surface-bright p-6">
                  <h2 className="font-serif text-xl font-medium text-text-primary">
                    Payment Verification
                  </h2>
                  <p className="mt-1 text-xs text-text-secondary">
                    {booking.status === "pending_payment"
                      ? "Verify the client's uploaded proof before confirming the session."
                      : booking.status === "confirmed" ||
                          booking.status === "completed" ||
                          booking.payment?.status === "paid"
                        ? "Payment has been verified for this session."
                        : "Payment record for this booking."}
                  </p>

                  {booking.payment?.proof_url &&
                  isSafeDocumentUrl(booking.payment.proof_url) ? (
                    <div className="mt-4 space-y-4">
                      {getSafeImageSrc(booking.payment.proof_url) &&
                        !/\.pdf(?:$|[?#])/i.test(booking.payment.proof_url) && (
                        <div className="rounded-[4px] border border-outline-variant bg-background p-2">
                          {receiptImgError ? (
                            <p className="py-6 text-center text-xs text-text-muted">
                              Receipt preview unavailable. Use the link below to
                              open the file.
                            </p>
                          ) : (
                            <img
                              src={getSafeImageSrc(booking.payment.proof_url)!}
                              alt="Uploaded payment receipt preview"
                              onError={() => setReceiptImgError(true)}
                              className="mx-auto max-h-64 w-auto rounded-[4px] object-contain"
                            />
                          )}
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          openSafeDocument(booking.payment?.proof_url)
                        }
                        className="inline-flex min-h-[44px] sm:min-h-[32px] items-center gap-1.5 text-sm font-semibold text-secondary underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary rounded"
                      >
                        <span
                          aria-hidden="true"
                          className="material-symbols-outlined text-[18px]"
                        >
                          receipt_long
                        </span>
                        <span>Open Uploaded Receipt</span>
                      </button>

                      {booking.status === "pending_payment" && (
                        <div className="flex flex-wrap items-center gap-2.5 pt-2">
                          {isBookingPast(booking.scheduled_end) ? (
                            <span className="text-xs text-text-muted">
                              Session time has passed — cannot confirm.
                            </span>
                          ) : (
                            <button
                              type="button"
                              disabled={!!busyAction}
                              onClick={handleVerifyPayment}
                              className="min-h-[44px] sm:min-h-[38px] rounded-full bg-primary px-5 py-2 text-xs font-semibold text-on-primary transition-colors hover:bg-primary-hover disabled:opacity-50"
                            >
                              {busyAction === "verify"
                                ? "Verifying…"
                                : "Verify & Confirm"}
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={!!busyAction}
                            onClick={handleRejectPayment}
                            className="min-h-[44px] sm:min-h-[38px] rounded-full border border-status-danger/30 bg-status-danger-bg px-4 py-2 text-xs font-semibold text-status-danger transition-colors hover:bg-status-danger hover:text-white disabled:opacity-50"
                          >
                            {busyAction === "reject"
                              ? "Rejecting…"
                              : "Reject Proof"}
                          </button>
                        </div>
                      )}
                    </div>
                  ) : (
                    <p className="mt-4 rounded-[4px] border border-outline-variant bg-background p-4 text-xs text-text-secondary">
                      No payment proof uploaded yet.
                    </p>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </DashboardLayout>
    </ProtectedRoute>
  );
}
