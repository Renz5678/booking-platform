"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import ProtectedRoute from "@/components/auth/ProtectedRoute";
import DashboardLayout from "@/components/layout/DashboardLayout";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import { api } from "@/lib/api";
import type { CounselorProfile } from "@/types";

interface AnalyticsResponse {
  total_bookings?: number;
  total_revenue?: number;
  status_breakdown?: Record<string, number>;
  per_counselor_stats?: Array<{
    counselor_id: string;
    total_sessions: number;
    total_revenue: number;
  }>;
}

export default function AdminAnalyticsPage() {
  const { user } = useAuth();
  const { toast } = useToast();
  const [analytics, setAnalytics] = useState<AnalyticsResponse | null>(null);
  const [counselorNames, setCounselorNames] = useState<Record<string, string>>(
    {}
  );
  const [pendingCount, setPendingCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    if (user?.role !== "admin") return;
    let active = true;
    const loadAnalytics = async () => {
      try {
        const [stats, pending, allCounselors] = await Promise.all([
          api.get<AnalyticsResponse>("/admin/analytics"),
          api.get<CounselorProfile[]>("/admin/counselors/pending"),
          api.get<CounselorProfile[]>("/admin/counselors"),
        ]);

        if (!active) return;
        setAnalytics(stats);
        setPendingCount(Array.isArray(pending) ? pending.length : 0);
        setLoadError(null);

        const map: Record<string, string> = {};
        if (Array.isArray(allCounselors)) {
          allCounselors.forEach((c) => {
            if (c.user?.full_name) map[c.id] = c.user.full_name;
          });
        }
        if (Array.isArray(pending)) {
          pending.forEach((c) => {
            if (c.user?.full_name) map[c.id] = c.user.full_name;
          });
        }
        setCounselorNames(map);
      } catch {
        if (active) {
          setLoadError("Unable to load analytics data right now.");
          toast.error("Unable to load analytics.");
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    loadAnalytics();
    return () => {
      active = false;
    };
  }, [user?.role, reloadTick, toast]);

  const statusChartData = useMemo(() => {
    const byStatus = analytics?.status_breakdown || {};
    return Object.entries(byStatus).map(([status, count]) => ({
      status:
        status === "no_show"
          ? "No Show"
          : status
              .replaceAll("_", " ")
              .replace(/\b\w/g, (ch) => ch.toUpperCase()),
      count,
    }));
  }, [analytics]);

  const counselorChartData = useMemo(() => {
    return (analytics?.per_counselor_stats || [])
      .filter((item) => item.total_sessions > 0)
      .sort((a, b) => b.total_sessions - a.total_sessions)
      .map((item) => ({
        name:
          counselorNames[item.counselor_id] ||
          `Counselor ${item.counselor_id.slice(0, 6)}`,
        bookings: item.total_sessions,
      }));
  }, [analytics, counselorNames]);

  return (
    <ProtectedRoute allowedRoles={["admin"]}>
      <DashboardLayout role="admin">
        <div className="space-y-8">
          <div>
            <h1 className="font-serif text-headline-lg text-text-primary">
              Platform Analytics
            </h1>
            <p className="mt-1 text-sm text-text-secondary">
              Booking volume, status distribution, and practitioner workload.
            </p>
          </div>

          {loadError ? (
            <div
              role="alert"
              className="rounded-[4px] border border-status-danger/30 bg-status-danger-bg p-6 text-center"
            >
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
                className="mt-4 inline-flex min-h-[44px] items-center justify-center rounded-full bg-primary px-6 py-2 text-xs font-semibold text-on-primary hover:bg-primary-hover"
              >
                Retry
              </button>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="rounded-[4px] border border-outline-variant bg-surface-bright p-5">
                  <p className="text-xs font-medium text-text-muted">
                    Total Bookings
                  </p>
                  <p className="mt-2 font-serif text-3xl font-medium text-text-primary tabular-nums">
                    {loading ? "—" : analytics?.total_bookings ?? 0}
                  </p>
                </div>
                <div className="rounded-[4px] border border-outline-variant bg-surface-bright p-5">
                  <p className="text-xs font-medium text-text-muted">
                    Total Revenue
                  </p>
                  <p className="mt-2 font-serif text-3xl font-medium text-secondary tabular-nums">
                    {loading
                      ? "—"
                      : `₱${Number(analytics?.total_revenue ?? 0).toLocaleString()}`}
                  </p>
                </div>
                <div className="rounded-[4px] border border-outline-variant bg-surface-bright p-5">
                  <p className="text-xs font-medium text-text-muted">
                    Pending Verifications
                  </p>
                  <p className="mt-2 font-serif text-3xl font-medium text-status-warning tabular-nums">
                    {loading ? "—" : pendingCount}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                <div className="rounded-[4px] border border-outline-variant bg-surface-bright p-6">
                  <h2 className="font-serif text-lg font-medium text-text-primary">
                    Bookings by Status
                  </h2>
                  <div className="mt-4 h-64">
                    {loading ? (
                      <div className="h-full animate-pulse rounded-[4px] bg-surface-muted" />
                    ) : statusChartData.length === 0 ? (
                      <div className="flex h-full items-center justify-center text-sm text-text-muted">
                        No status data available yet.
                      </div>
                    ) : (
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart
                          data={statusChartData}
                          layout="vertical"
                          margin={{ top: 4, right: 20, left: 8, bottom: 4 }}
                        >
                          <CartesianGrid
                            strokeDasharray="3 3"
                            stroke="#DCE0E4"
                            horizontal={false}
                          />
                          <XAxis
                            type="number"
                            allowDecimals={false}
                            tick={{ fontSize: 12, fill: "#4E5962" }}
                          />
                          <YAxis
                            type="category"
                            dataKey="status"
                            width={120}
                            interval={0}
                            tick={{ fontSize: 12, fill: "#111A22" }}
                          />
                          <Tooltip />
                          <Bar
                            dataKey="count"
                            fill="#175946"
                            radius={[0, 4, 4, 0]}
                          />
                        </BarChart>
                      </ResponsiveContainer>
                    )}
                  </div>
                </div>

                <div className="rounded-[4px] border border-outline-variant bg-surface-bright p-6">
                  <h2 className="font-serif text-lg font-medium text-text-primary">
                    Top Counselors
                  </h2>
                  <p className="mt-0.5 text-xs text-text-muted">
                    Showing counselors with booked sessions
                  </p>
                  <div className="mt-4 h-64">
                    {loading ? (
                      <div className="h-full animate-pulse rounded-[4px] bg-surface-muted" />
                    ) : counselorChartData.length === 0 ? (
                      <div className="flex h-full items-center justify-center text-sm text-text-muted">
                        No counselor booking data yet.
                      </div>
                    ) : (
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart
                          data={counselorChartData}
                          layout="vertical"
                          margin={{ top: 4, right: 20, left: 8, bottom: 4 }}
                        >
                          <CartesianGrid
                            strokeDasharray="3 3"
                            stroke="#DCE0E4"
                            horizontal={false}
                          />
                          <XAxis
                            type="number"
                            allowDecimals={false}
                            tick={{ fontSize: 12, fill: "#4E5962" }}
                          />
                          <YAxis
                            type="category"
                            dataKey="name"
                            width={136}
                            interval={0}
                            tick={{ fontSize: 12, fill: "#111A22" }}
                          />
                          <Tooltip />
                          <Bar
                            dataKey="bookings"
                            fill="#111A22"
                            radius={[0, 4, 4, 0]}
                          />
                        </BarChart>
                      </ResponsiveContainer>
                    )}
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      </DashboardLayout>
    </ProtectedRoute>
  );
}
