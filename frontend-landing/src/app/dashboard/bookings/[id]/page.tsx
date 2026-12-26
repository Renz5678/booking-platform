"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { ChangeEvent, FormEvent, useCallback, useEffect, useState } from "react";
import ProtectedRoute from "@/components/auth/ProtectedRoute";
import RescheduleModal from "@/components/dashboard/RescheduleModal";
import DashboardLayout from "@/components/layout/DashboardLayout";
import { DetailPageSkeleton } from "@/components/ui/LoadingState";
import { useToast } from "@/context/ToastContext";
import { api, ApiError, API_BASE_URL } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { isBookingPast } from "@/lib/bookingTime";
import { site } from "@/data/site";
import {
  getSafeHttpUrl,
  getSafeImageSrc,
  isSafeDocumentUrl,
  openSafeDocument,
} from "@/lib/safeUrl";
import type { Booking } from "@/types";

const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5MB
const ALLOWED_PROOF_MIMES = new Set([
  "application/pdf",
  "image/jpeg",
  "image/jpg",
  "image/png",
]);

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

export default function ClientBookingDetailPage() {
  const params = useParams<{ id: string }>();
  const bookingId = params.id;
  const { user } = useAuth();
  const { toast, confirm } = useToast();

  const [booking, setBooking] = useState<Booking | null>(null);
  const [loading, setLoading] = useState(true);
  const [reloadTick, setReloadTick] = useState(0);
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [syncingCalendar, setSyncingCalendar] = useState(false);
  const [showReschedule, setShowReschedule] = useState(false);
  const [qrImgError, setQrImgError] = useState(false);
  const [proofImgError, setProofImgError] = useState(false);

  const loadBooking = useCallback(() => {
    setReloadTick((t) => t + 1);
  }, []);

  const handleSyncCalendar = async () => {
    setSyncingCalendar(true);
    try {
      const res = await api.post<{ msg?: string }>(
        `/bookings/${encodeURIComponent(bookingId)}/sync-calendar`,
        {}
      );
      toast.success(res?.msg || "Synced to your Google Calendar.");
      loadBooking();
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : "Unable to sync with Google Calendar right now.";
      toast.error(msg);
    } finally {
      setSyncingCalendar(false);
    }
  };

  useEffect(() => {
    if (user?.role !== "client") return;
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

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] || null;
    if (!file) {
      setProofFile(null);
      return;
    }
    if (!ALLOWED_PROOF_MIMES.has(file.type)) {
      toast.error("Unsupported file type. Please upload a PDF, JPG, or PNG.");
      e.target.value = "";
      setProofFile(null);
      return;
    }
    if (file.size > MAX_FILE_SIZE_BYTES) {
      toast.error("File is too large. Please upload an image or PDF under 5 MB.");
      e.target.value = "";
      setProofFile(null);
      return;
    }
    setProofFile(file);
  };

  const handleUploadProof = async (e: FormEvent) => {
    e.preventDefault();
    if (!booking || !proofFile) {
      toast.error("Please select a payment receipt file first.");
      return;
    }

    setUploading(true);
    try {
      const formData = new FormData();
      formData.append("file", proofFile);
      await api.post(`/payments/${booking.id}/proof`, formData);
      toast.success(
        "Payment proof uploaded! Your counselor will verify it shortly."
      );
      setProofFile(null);
      await loadBooking();
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : "Failed to upload payment proof.";
      toast.error(msg);
    } finally {
      setUploading(false);
    }
  };

  const handleCancel = async () => {
    if (!booking) return;
    const ok = await confirm({
      title: "Cancel this session?",
      message:
        "Are you sure you want to cancel this booking? This action cannot be undone.",
      confirmText: "Cancel Session",
      cancelText: "Keep Booking",
      variant: "danger",
    });
    if (!ok) return;

    setCancelling(true);
    try {
      await api.post(`/bookings/${booking.id}/cancel`);
      toast.success("Booking cancelled.");
      await loadBooking();
    } catch (err) {
      const msg =
        err instanceof ApiError ? err.message : "Unable to cancel booking.";
      toast.error(msg);
    } finally {
      setCancelling(false);
    }
  };

  return (
    <ProtectedRoute allowedRoles={["client"]}>
      <DashboardLayout role="client">
        <div className="space-y-6">
          <Link
            href="/dashboard"
            className="inline-flex min-h-[44px] sm:min-h-[32px] items-center gap-1.5 text-sm font-medium text-secondary hover:underline"
          >
            <span
              aria-hidden="true"
              className="material-symbols-outlined text-[18px]"
            >
              arrow_back
            </span>
            <span>Back to Dashboard</span>
          </Link>

          {loading ? (
            <DetailPageSkeleton label="Loading booking details…" />
          ) : !booking ? (
            <div className="rounded-[4px] border border-outline-variant bg-surface-bright p-8 text-center">
              <p className="text-sm text-text-secondary">
                Booking not found or you do not have permission to view it.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              {/* Main Booking Info */}
              <div className="space-y-6 lg:col-span-7">
                <div className="rounded-[4px] border border-outline-variant bg-surface-bright p-6">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h1 className="font-serif text-2xl font-medium text-text-primary">
                        Session with{" "}
                        {booking.counselor_name ||
                          booking.counselor?.user?.full_name ||
                          "Licensed Counselor"}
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
                      {booking.status.replaceAll("_", " ")}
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
                      <dt className="text-xs text-text-muted">
                        Payment Status
                      </dt>
                      <dd className="mt-0.5 text-sm font-medium capitalize text-text-primary">
                        {booking.payment?.status || "Awaiting proof"}
                      </dd>
                    </div>
                  </dl>

                  {(() => {
                    const past = isBookingPast(booking.scheduled_end);
                    const safeMeetLink = getSafeHttpUrl(booking.meeting_link);
                    return (
                      <>
                        {booking.status === "confirmed" && !past && (
                          <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-border-subtle pt-5">
                            {safeMeetLink ? (
                              <a
                                href={safeMeetLink}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex min-h-[44px] sm:min-h-[38px] items-center gap-2 rounded-full bg-secondary px-5 py-2 text-xs font-semibold text-on-secondary transition-colors hover:opacity-90"
                              >
                                <span
                                  aria-hidden="true"
                                  className="material-symbols-outlined text-[18px]"
                                >
                                  open_in_new
                                </span>
                                <span>Open Google Meet</span>
                              </a>
                            ) : (
                              <span className="text-xs text-text-muted">
                                Your counselor will share your session link before the appointment.
                              </span>
                            )}
                            <a
                              href={`${API_BASE_URL}/bookings/${encodeURIComponent(booking.id)}/ics`}
                              download={`booking_${booking.id}.ics`}
                              className="inline-flex min-h-[44px] sm:min-h-[38px] items-center gap-1.5 rounded-full border border-outline-variant bg-surface-bright px-4 py-2 text-xs font-semibold text-text-primary transition-colors hover:bg-surface-muted"
                            >
                              <span
                                aria-hidden="true"
                                className="material-symbols-outlined text-[16px]"
                              >
                                event
                              </span>
                              <span>Add to Calendar</span>
                            </a>
                            {user?.google_calendar_connected && (
                              <button
                                type="button"
                                disabled={syncingCalendar}
                                onClick={handleSyncCalendar}
                                className="inline-flex min-h-[44px] sm:min-h-[38px] items-center gap-1.5 rounded-full border border-outline-variant bg-surface-bright px-4 py-2 text-xs font-semibold text-text-primary transition-colors hover:bg-surface-muted disabled:opacity-50"
                              >
                                <span
                                  aria-hidden="true"
                                  className={`material-symbols-outlined text-[16px] ${
                                    syncingCalendar ? "animate-spin" : ""
                                  }`}
                                >
                                  sync
                                </span>
                                <span>
                                  {syncingCalendar
                                    ? "Syncing…"
                                    : "Resync Google Calendar"}
                                </span>
                              </button>
                            )}
                          </div>
                        )}

                        {(booking.status === "pending_payment" ||
                          booking.status === "confirmed") &&
                          !past && (
                            <div className="mt-5 flex flex-wrap gap-3 border-t border-border-subtle pt-5">
                              <button
                                type="button"
                                onClick={() => setShowReschedule(true)}
                                className="min-h-[44px] sm:min-h-[38px] rounded-full border border-outline-variant bg-surface-bright px-4 py-2 text-xs font-semibold text-text-primary transition-colors hover:bg-surface-muted"
                              >
                                Reschedule Session
                              </button>
                              <button
                                type="button"
                                disabled={cancelling}
                                onClick={handleCancel}
                                className="min-h-[44px] sm:min-h-[38px] rounded-full border border-status-danger/30 bg-status-danger-bg px-4 py-2 text-xs font-semibold text-status-danger transition-colors hover:bg-status-danger hover:text-white disabled:opacity-50"
                              >
                                {cancelling ? "Cancelling…" : "Cancel Booking"}
                              </button>
                            </div>
                          )}

                        {past && (
                          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-border-subtle pt-5">
                            <span className="text-xs text-text-muted">
                              This session&apos;s scheduled time has passed.
                            </span>
                            <Link
                              href="/counselors"
                              className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-primary-hover"
                            >
                              Book Another Session
                            </Link>
                          </div>
                        )}
                      </>
                    );
                  })()}
                </div>

                {/* Intake Summary */}
                {booking.intake_form && (
                  <div className="rounded-[4px] border border-outline-variant bg-surface-bright p-6">
                    <h2 className="font-serif text-lg font-medium text-text-primary">
                      Your Intake Notes
                    </h2>
                    <dl className="mt-4 space-y-3 text-sm">
                      <div>
                        <dt className="text-xs font-medium text-text-muted">
                          Focus / Concern
                        </dt>
                        <dd className="mt-0.5 text-text-primary">
                          {booking.intake_form.concern_category}
                        </dd>
                      </div>
                      {booking.intake_form.notes && (
                        <div>
                          <dt className="text-xs font-medium text-text-muted">
                            Additional Notes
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

              {/* Payment Proof Column */}
              <div
                className={`lg:col-span-5 ${
                  booking.status === "pending_payment"
                    ? "order-first lg:order-none"
                    : ""
                }`}
              >
                <div className="rounded-[4px] border border-outline-variant bg-surface-bright p-6">
                  <h2 className="font-serif text-xl font-medium text-text-primary">
                    Payment &amp; Proof
                  </h2>
                  {booking.status === "pending_payment" ? (
                    <p className="mt-1 text-xs text-text-secondary">
                      Send your session fee via GCash using your counselor&apos;s
                      details below, then upload a screenshot or PDF of your
                      receipt (max 5 MB).
                    </p>
                  ) : (
                    <p className="mt-1 text-xs text-text-secondary">
                      {booking.payment?.status === "paid" ||
                      booking.status === "confirmed" ||
                      booking.status === "completed"
                        ? "Your payment has been verified for this session."
                        : "Payment record for this booking."}
                    </p>
                  )}

                  {booking.status === "pending_payment" &&
                    !isBookingPast(booking.scheduled_end) && (
                      <div className="mt-5 border-t border-outline-variant pt-5 space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-text-primary">
                            Pay via GCash
                          </span>
                          {booking.payment?.amount != null && (
                            <span className="text-xs font-semibold text-secondary tabular-nums">
                              &#8369;
                              {Number(booking.payment.amount).toLocaleString()}
                            </span>
                          )}
                        </div>

                        {booking.counselor?.gcash_number ||
                        booking.counselor?.gcash_qr_url ? (
                          <>
                            {booking.counselor?.gcash_number && (
                              <div className="flex items-center justify-between gap-2 rounded-[4px] border border-outline-variant bg-surface-bright px-3 py-2">
                                <div>
                                  <p className="text-[11px] text-text-muted">
                                    GCash Number
                                  </p>
                                  <p className="text-sm font-semibold text-text-primary tabular-nums">
                                    {booking.counselor.gcash_number}
                                  </p>
                                </div>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    try {
                                      await navigator.clipboard.writeText(
                                        booking.counselor?.gcash_number || ""
                                      );
                                      toast.success("GCash number copied.");
                                    } catch {
                                      toast.error("Unable to copy number.");
                                    }
                                  }}
                                  className="inline-flex min-h-[44px] sm:min-h-[32px] items-center gap-1 rounded-full border border-outline-variant bg-background px-3 py-1 text-xs font-semibold text-text-primary transition-colors hover:bg-surface-muted"
                                >
                                  <span
                                    aria-hidden="true"
                                    className="material-symbols-outlined text-[14px]"
                                  >
                                    content_copy
                                  </span>
                                  Copy
                                </button>
                              </div>
                            )}

                            {getSafeImageSrc(booking.counselor?.gcash_qr_url) && (
                              <div className="rounded-[4px] border border-outline-variant bg-white p-3 text-center">
                                {qrImgError ? (
                                  <p className="py-6 text-xs text-text-muted">
                                    QR preview unavailable. Use the GCash number
                                    above to pay.
                                  </p>
                                ) : (
                                  <img
                                    src={getSafeImageSrc(booking.counselor?.gcash_qr_url)!}
                                    alt="Counselor GCash QR code"
                                    onError={() => setQrImgError(true)}
                                    className="mx-auto max-h-56 w-auto rounded object-contain"
                                  />
                                )}
                                <p className="mt-2 text-[11px] text-text-muted">
                                  Scan with your GCash app to pay
                                </p>
                              </div>
                            )}
                          </>
                        ) : (
                          <p className="text-xs text-text-secondary">
                            Your counselor hasn&apos;t added their GCash
                            details yet. Please check back shortly or contact{" "}
                            <a
                              href={`mailto:${site.email}`}
                              className="font-semibold text-primary hover:underline"
                            >
                              {site.email}
                            </a>{" "}
                            for payment instructions.
                          </p>
                        )}
                      </div>
                    )}

                  {booking.payment?.proof_url &&
                    isSafeDocumentUrl(booking.payment.proof_url) && (
                      <div className="mt-4 rounded-[4px] border border-status-success/30 bg-status-success-bg p-4 text-xs text-status-success">
                        <p className="font-semibold">
                          Payment proof has been submitted.
                        </p>
                        {booking.payment.proof_url.startsWith("data:image/") ||
                        /\.(png|jpe?g|webp)$/i.test(booking.payment.proof_url) ? (
                          proofImgError ? (
                            <p className="mt-2 text-xs text-text-secondary">
                              Receipt preview unavailable.
                            </p>
                          ) : (
                            <img
                              src={getSafeImageSrc(booking.payment.proof_url) || undefined}
                              alt="Uploaded payment receipt"
                              onError={() => setProofImgError(true)}
                              className="mt-2 max-h-40 w-auto rounded-[4px] border border-outline-variant bg-white object-contain"
                            />
                          )
                        ) : null}
                        <button
                          type="button"
                          onClick={() =>
                            openSafeDocument(booking.payment?.proof_url)
                          }
                          className="mt-2 inline-flex min-h-[44px] sm:min-h-[32px] items-center gap-1.5 font-semibold text-secondary underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary rounded"
                        >
                          <span
                            aria-hidden="true"
                            className="material-symbols-outlined text-[16px]"
                          >
                            receipt_long
                          </span>
                          <span>View uploaded receipt</span>
                        </button>
                      </div>
                    )}

                  {booking.status === "pending_payment" &&
                    (isBookingPast(booking.scheduled_end) ? (
                      <p className="mt-4 rounded-xl border border-border-subtle bg-background p-4 text-xs text-text-secondary">
                        Payment upload closed — this session&apos;s scheduled
                        time has passed.
                      </p>
                    ) : (
                      <form onSubmit={handleUploadProof} className="mt-5 space-y-4">
                      <div>
                        <label
                          htmlFor="payment-proof-input"
                          className="block text-xs font-semibold uppercase tracking-wider text-text-muted"
                        >
                          Select Receipt File
                        </label>
                        <input
                          id="payment-proof-input"
                          type="file"
                          accept="image/jpeg,image/png,.pdf"
                          onChange={handleFileChange}
                          className="mt-2 block w-full rounded-xl border border-border-subtle bg-background p-2.5 text-xs text-text-secondary file:mr-3 file:rounded-lg file:border-0 file:bg-primary-light file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-primary hover:file:bg-primary/20"
                        />
                        {proofFile && (
                          <p className="mt-2 text-xs text-text-secondary tabular-nums">
                            Selected: <strong>{proofFile.name}</strong> (
                            {(proofFile.size / 1024).toFixed(0)} KB)
                          </p>
                        )}
                      </div>

                      <button
                        type="submit"
                        disabled={uploading || !proofFile}
                        className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full bg-primary px-5 py-2.5 text-sm font-semibold text-on-primary transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
                      >
                        {uploading ? (
                          <>
                            <span
                              aria-hidden="true"
                              className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent"
                            />
                            <span>Uploading…</span>
                          </>
                        ) : (
                          <span>Upload Payment Proof</span>
                        )}
                      </button>
                    </form>
                    ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {showReschedule && booking && (
          <RescheduleModal
            booking={booking}
            onClose={() => setShowReschedule(false)}
            onSuccess={loadBooking}
          />
        )}
      </DashboardLayout>
    </ProtectedRoute>
  );
}
