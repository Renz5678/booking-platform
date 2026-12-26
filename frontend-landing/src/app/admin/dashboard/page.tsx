"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import ProtectedRoute from "@/components/auth/ProtectedRoute";
import DashboardLayout from "@/components/layout/DashboardLayout";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import { api, ApiError } from "@/lib/api";
import type { Booking, CounselorProfile } from "@/types";

interface AnalyticsSummary {
  total_bookings?: number;
  confirmed_bookings?: number;
  total_revenue?: number;
  status_breakdown?: Record<string, number>;
  bookings_by_status?: Record<string, number>;
}

export default function AdminDashboardPage() {
  const { user } = useAuth();
  const { toast, confirm } = useToast();
  const [analytics, setAnalytics] = useState<AnalyticsSummary | null>(null);
  const [pendingCounselors, setPendingCounselors] = useState<
    CounselorProfile[]
  >([]);
  const [recentBookings, setRecentBookings] = useState<Booking[]>([]);
  const [loading, setLoading] = useState(true);
  const [reloadTick, setReloadTick] = useState(0);
  const [approvingId, setApprovingId] = useState<string | null>(null);

  const loadData = useCallback(() => {
    setReloadTick((t) => t + 1);
  }, []);

  useEffect(() => {
    if (user?.role !== "admin") return;
    let active = true;
    Promise.all([
      api.get<AnalyticsSummary>("/admin/analytics"),
      api.get<CounselorProfile[]>("/admin/counselors/pending"),
      api.get<Booking[]>("/admin/bookings"),
    ])
      .then(([stats, pending, bookings]) => {
        if (!active) return;
        setAnalytics(stats);
        setPendingCounselors(Array.isArray(pending) ? pending : []);
        setRecentBookings(
          Array.isArray(bookings) ? bookings.slice(0, 6) : []
        );
      })
      .catch(() => {
        if (active) toast.error("Unable to load admin overview.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [user?.role, reloadTick, toast]);

  const handleApprove = async (counselor: CounselorProfile) => {
    const ok = await confirm({
      title: "Approve counselor?",
      message: `Verify and activate ${
        counselor.user?.full_name || "this counselor"
      } so they appear in the public directory?`,
      confirmText: "Approve & Activate",
      cancelText: "Cancel",
    });
    if (!ok) return;

    setApprovingId(counselor.id);
    try {
      await api.post(`/admin/counselors/${counselor.id}/verify`);
      toast.success("Counselor approved and activated.");
      await loadData();
    } catch (err) {
      const msg =
        err instanceof ApiError ? err.message : "Failed to approve counselor.";
      toast.error(msg);
    } finally {
      setApprovingId(null);
    }
  };

  const totalBookings = analytics?.total_bookings ?? recentBookings.length;
  const confirmedBookings =
    analytics?.confirmed_bookings ??
    analytics?.status_breakdown?.confirmed ??
    analytics?.bookings_by_status?.confirmed ??
    0;
  const totalRevenue = analytics?.total_revenue ?? 0;

  return (
    <ProtectedRoute allowedRoles={["admin"]}>
      <DashboardLayout role="admin">
        <div className="space-y-8">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div>
              <h1 className="font-serif text-headline-lg text-text-primary">
                Platform Overview
              </h1>
            </div>
            <Link
              href="/admin/counselors"
              className="inline-flex min-h-[44px] sm:min-h-[38px] shrink-0 items-center justify-center gap-2 rounded-full bg-primary px-5 py-2 text-xs font-semibold text-on-primary transition-colors hover:bg-primary-hover"
            >
              <span>Manage Counselors</span>
            </Link>
          </div>

          {/* KPI Cards */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-[4px] border border-outline-variant bg-surface-bright p-5">
              <p className="text-xs font-medium text-text-muted">
                Pending Verifications
              </p>
              <p className="mt-2 font-serif text-3xl font-medium text-status-warning tabular-nums">
                {loading ? "—" : pendingCounselors.length}
              </p>
            </div>
            <div className="rounded-[4px] border border-outline-variant bg-surface-bright p-5">
              <p className="text-xs font-medium text-text-muted">
                Total Bookings
              </p>
              <p className="mt-2 font-serif text-3xl font-medium text-text-primary tabular-nums">
                {loading ? "—" : totalBookings}
              </p>
            </div>
            <div className="rounded-[4px] border border-outline-variant bg-surface-bright p-5">
              <p className="text-xs font-medium text-text-muted">
                Confirmed Sessions
              </p>
              <p className="mt-2 font-serif text-3xl font-medium text-secondary tabular-nums">
                {loading ? "—" : confirmedBookings}
              </p>
            </div>
            <div className="rounded-[4px] border border-outline-variant bg-surface-bright p-5">
              <p className="text-xs font-medium text-text-muted">
                Total Revenue
              </p>
              <p className="mt-2 font-serif text-3xl font-medium text-text-primary tabular-nums">
                {loading ? "—" : `₱${Number(totalRevenue).toLocaleString()}`}
              </p>
            </div>
          </div>

          {/* Pending Counselors */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-serif text-xl font-medium text-text-primary">
                Pending Verifications ({pendingCounselors.length})
              </h2>
              <Link
                href="/admin/counselors"
                className="inline-flex min-h-[44px] sm:min-h-[32px] items-center px-1 text-xs font-semibold text-secondary underline"
              >
                View all
              </Link>
            </div>

            {loading ? (
              <div className="h-28 animate-pulse rounded-[4px] border border-outline-variant bg-surface-bright" />
            ) : pendingCounselors.length === 0 ? (
              <div className="rounded-[4px] border border-outline-variant bg-surface-bright p-6 text-sm text-text-secondary">
                All counselor applications are reviewed.
              </div>
            ) : (
              <div className="space-y-3">
                {pendingCounselors.map((c) => (
                  <div
                    key={c.id}
                    className="flex flex-col justify-between gap-3 rounded-[4px] border border-outline-variant bg-surface-bright p-5 sm:flex-row sm:items-center"
                  >
                    <div>
                      <p className="text-sm font-semibold text-text-primary">
                        {c.user?.full_name || "Applicant"}
                      </p>
                      <p className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-text-secondary">
                        <span>{c.user?.email}</span>
                        <span>
                          {c.credentials_url
                            ? "Credentials uploaded"
                            : "Awaiting credentials"}
                        </span>
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2.5">
                      <Link
                        href={`/admin/counselors/${c.id}`}
                        className="inline-flex min-h-[44px] sm:min-h-[36px] items-center rounded-full border border-outline-variant bg-surface-bright px-4 py-2 text-xs font-semibold text-text-primary hover:bg-surface-muted"
                      >
                        View details
                      </Link>
                      <button
                        type="button"
                        disabled={approvingId === c.id}
                        onClick={() => handleApprove(c)}
                        className="min-h-[44px] sm:min-h-[36px] rounded-full bg-primary px-4 py-2 text-xs font-semibold text-on-primary hover:bg-primary-hover disabled:opacity-50"
                      >
                        {approvingId === c.id ? "Approving…" : "Approve"}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Recent Bookings */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-serif text-xl font-medium text-text-primary">
                Recent Bookings
              </h2>
              <Link
                href="/admin/bookings"
                className="inline-flex min-h-[44px] sm:min-h-[32px] items-center px-1 text-xs font-semibold text-secondary underline"
              >
                View all bookings
              </Link>
            </div>

            {/* Mobile Stacked Booking Cards (< md) */}
            <div className="space-y-3 md:hidden">
              {!loading && recentBookings.length === 0 ? (
                <div className="rounded-[4px] border border-outline-variant bg-surface-bright p-6 text-center text-sm text-text-muted">
                  No bookings recorded yet.
                </div>
              ) : (
                recentBookings.map((b) => (
                  <div
                    key={b.id}
                    className="rounded-[4px] border border-outline-variant bg-surface-bright p-4 space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold text-text-primary">
                          {b.client_name || b.client?.full_name || "Client"}
                        </p>
                        <p className="text-xs text-text-secondary">
                          with{" "}
                          {b.counselor_name ||
                            b.counselor?.user?.full_name ||
                            "Counselor"}
                        </p>
                      </div>
                      <span className="rounded-full bg-surface-container-low px-2.5 py-0.5 text-[11px] font-semibold capitalize text-text-primary">
                        {b.status === "no_show"
                          ? "No Show"
                          : b.status.replaceAll("_", " ")}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 border-t border-outline-variant pt-2.5">
                      <span className="text-sm font-semibold text-text-primary tabular-nums">
                        {b.payment?.amount != null
                          ? `₱${Number(b.payment.amount).toLocaleString()}`
                          : "—"}
                      </span>
                      <Link
                        href={`/admin/bookings/${b.id}`}
                        className="inline-flex min-h-[44px] items-center rounded-full border border-outline-variant bg-surface-bright px-4 py-2 text-xs font-semibold text-secondary underline"
                      >
                        View details
                      </Link>
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Desktop Table (md+) */}
            <div className="hidden md:block overflow-x-auto rounded-[4px] border border-outline-variant bg-surface-bright">
              <table className="w-full min-w-[600px] text-left text-sm">
                <thead className="border-b border-outline-variant bg-surface-container-low text-xs font-semibold uppercase tracking-wider text-text-muted">
                  <tr>
                    <th className="px-5 py-3">Client</th>
                    <th className="px-5 py-3">Counselor</th>
                    <th className="px-5 py-3">Status</th>
                    <th className="px-5 py-3">Amount</th>
                    <th className="px-5 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline-variant">
                  {recentBookings.map((b) => (
                    <tr key={b.id} className="hover:bg-background/60">
                      <td className="px-5 py-3 font-medium text-text-primary">
                        {b.client_name || b.client?.full_name || "Client"}
                      </td>
                      <td className="px-5 py-3 text-text-secondary">
                        {b.counselor_name ||
                          b.counselor?.user?.full_name ||
                          "Counselor"}
                      </td>
                      <td className="px-5 py-3">
                        <span className="inline-flex rounded-full bg-surface-container-low px-2.5 py-0.5 text-xs font-semibold capitalize text-text-primary">
                          {b.status === "no_show"
                            ? "No Show"
                            : b.status.replaceAll("_", " ")}
                        </span>
                      </td>
                      <td className="px-5 py-3 font-medium text-text-primary tabular-nums">
                        {b.payment?.amount != null
                          ? `₱${Number(b.payment.amount).toLocaleString()}`
                          : "—"}
                      </td>
                      <td className="px-5 py-3 text-right">
                        <Link
                          href={`/admin/bookings/${b.id}`}
                          className="inline-flex min-h-[32px] items-center px-1 text-xs font-semibold text-secondary underline"
                        >
                          View details
                        </Link>
                      </td>
                    </tr>
                  ))}
                  {!loading && recentBookings.length === 0 && (
                    <tr>
                      <td
                        colSpan={5}
                        className="px-5 py-8 text-center text-sm text-text-muted"
                      >
                        No bookings recorded yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      </DashboardLayout>
    </ProtectedRoute>
  );
}
