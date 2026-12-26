"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import ProtectedRoute from "@/components/auth/ProtectedRoute";
import DashboardLayout from "@/components/layout/DashboardLayout";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import { api } from "@/lib/api";
import type { Booking } from "@/types";

function formatManilaDateTime(iso: string): string {
  return new Date(iso).toLocaleString("en-US", {
    timeZone: "Asia/Manila",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export default function AdminBookingsPage() {
  const { user } = useAuth();
  const { toast } = useToast();
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [search, setSearch] = useState("");

  useEffect(() => {
    if (user?.role !== "admin") return;
    let active = true;
    const loadBookings = async () => {
      setLoading(true);
      try {
        const url =
          statusFilter === "all"
            ? "/admin/bookings"
            : `/admin/bookings?status=${statusFilter}`;
        const data = await api.get<Booking[]>(url);
        if (active && Array.isArray(data)) {
          setBookings(data);
        }
      } catch {
        if (active) toast.error("Unable to load bookings.");
      } finally {
        if (active) setLoading(false);
      }
    };
    loadBookings();
    return () => {
      active = false;
    };
  }, [user?.role, statusFilter, toast]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return bookings;
    return bookings.filter((b) => {
      const client = (b.client_name || b.client?.full_name || "").toLowerCase();
      const counselor = (
        b.counselor_name ||
        b.counselor?.user?.full_name ||
        ""
      ).toLowerCase();
      return (
        client.includes(q) ||
        counselor.includes(q) ||
        b.id.toLowerCase().includes(q)
      );
    });
  }, [bookings, search]);

  return (
    <ProtectedRoute allowedRoles={["admin"]}>
      <DashboardLayout role="admin">
        <div className="space-y-6">
          <div>
            <h1 className="font-serif text-headline-lg text-text-primary">
              All Bookings
            </h1>
            <p className="mt-1 text-sm text-text-secondary">
              Search and inspect platform bookings across all clients and
              counselors.
            </p>
          </div>

          <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div className="max-w-sm flex-1">
              <label
                htmlFor="admin-booking-search"
                className="block text-xs font-semibold text-text-primary mb-1"
              >
                Search bookings
              </label>
              <div className="relative">
                <span
                  aria-hidden="true"
                  className="material-symbols-outlined pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[18px] text-text-muted"
                >
                  search
                </span>
                <input
                  id="admin-booking-search"
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Client, counselor, or ID…"
                  className="min-h-[44px] w-full rounded-[4px] border border-outline-variant bg-surface-bright py-2 pl-9 pr-4 text-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
                />
              </div>
            </div>

            <div className="w-full sm:w-52">
              <label
                htmlFor="admin-booking-status"
                className="block text-xs font-semibold text-text-primary mb-1"
              >
                Status filter
              </label>
              <div className="relative">
                <select
                  id="admin-booking-status"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="select-control min-h-[44px] w-full rounded-[4px] border border-outline-variant bg-surface-bright py-2 pl-3.5 pr-10 text-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
                >
                  <option value="all">All Statuses</option>
                  <option value="pending_payment">Pending Payment</option>
                  <option value="confirmed">Confirmed</option>
                  <option value="completed">Completed</option>
                  <option value="cancelled">Cancelled</option>
                  <option value="no_show">No Show</option>
                </select>
                <span
                  aria-hidden="true"
                  className="material-symbols-outlined pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[20px] text-text-muted"
                >
                  expand_more
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-text-secondary">
            <p className="tabular-nums">
              {loading
                ? "Loading bookings…"
                : `Showing ${filtered.length} of ${bookings.length} ${
                    bookings.length === 1 ? "booking" : "bookings"
                  }`}
            </p>
            {(search.trim() !== "" || statusFilter !== "all") && (
              <button
                type="button"
                onClick={() => {
                  setSearch("");
                  setStatusFilter("all");
                }}
                className="inline-flex min-h-[44px] sm:min-h-[28px] items-center px-1 font-semibold text-secondary underline"
              >
                Clear filters
              </button>
            )}
          </div>

          {/* Mobile Stacked Booking Cards (< md) */}
          <div className="space-y-3 md:hidden">
            {loading ? (
              <div className="h-32 animate-pulse rounded-[4px] border border-outline-variant bg-surface-bright" />
            ) : filtered.length === 0 ? (
              <div className="rounded-[4px] border border-outline-variant bg-surface-bright p-8 text-center text-sm text-text-muted">
                No bookings found.
              </div>
            ) : (
              filtered.map((b) => (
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
                  <p className="text-xs text-text-secondary tabular-nums">
                    {formatManilaDateTime(b.scheduled_start)} PHT
                  </p>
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
            <table className="w-full min-w-[680px] text-left text-sm">
              <thead className="border-b border-outline-variant bg-surface-container-low text-xs font-semibold uppercase tracking-wider text-text-muted">
                <tr>
                  <th className="px-5 py-3">Client</th>
                  <th className="px-5 py-3">Counselor</th>
                  <th className="px-5 py-3">Date &amp; Time (PHT)</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3">Amount</th>
                  <th className="px-5 py-3 text-right">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant">
                {loading ? (
                  <tr>
                    <td
                      colSpan={6}
                      className="px-5 py-8 text-center text-sm text-text-muted"
                    >
                      Loading bookings…
                    </td>
                  </tr>
                ) : filtered.length === 0 ? (
                  <tr>
                    <td
                      colSpan={6}
                      className="px-5 py-8 text-center text-sm text-text-muted"
                    >
                      No bookings found.
                    </td>
                  </tr>
                ) : (
                  filtered.map((b) => (
                    <tr key={b.id} className="hover:bg-background/60">
                      <td className="px-5 py-3 font-medium text-text-primary">
                        {b.client_name || b.client?.full_name || "Client"}
                      </td>
                      <td className="px-5 py-3 text-text-secondary">
                        {b.counselor_name ||
                          b.counselor?.user?.full_name ||
                          "Counselor"}
                      </td>
                      <td className="px-5 py-3 text-xs text-text-secondary tabular-nums">
                        {formatManilaDateTime(b.scheduled_start)}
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
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </DashboardLayout>
    </ProtectedRoute>
  );
}
