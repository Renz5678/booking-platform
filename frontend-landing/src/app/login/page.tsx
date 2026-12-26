"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { FormEvent, Suspense, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { api, ApiError } from "@/lib/api";
import { getDashboardPathForRole, getSafeRedirectPath } from "@/lib/routes";

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { checkAuth } = useAuth();

  const isVerified = searchParams.get("verified") === "true";
  const isReset = searchParams.get("reset") === "true";
  const rawRedirect = searchParams.get("redirect");
  const safeRedirect = getSafeRedirectPath(rawRedirect);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [loginStage, setLoginStage] = useState<0 | 1 | 2 | 3>(0);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsLoading(true);
    setLoginStage(1);

    try {
      await api.post("/auth/login", {
        email: email.trim(),
        password,
      });

      setLoginStage(2);
      const me = await checkAuth();

      setLoginStage(3);
      const destination = safeRedirect || getDashboardPathForRole(me?.role);
      router.push(destination);
    } catch (err) {
      setLoginStage(0);
      setIsLoading(false);
      if (err instanceof ApiError) {
        setError(err.message || "Invalid email or password.");
      } else {
        setError("Unable to sign in right now. Please try again.");
      }
    }
  };

  const progressSteps = [
    { id: 1, label: "Verifying credentials" },
    { id: 2, label: "Loading your account" },
    { id: 3, label: "Opening your workspace" },
  ];
  const progressPercent =
    loginStage === 1 ? 33 : loginStage === 2 ? 70 : loginStage === 3 ? 100 : 0;

  if (loginStage > 0) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="rounded-[4px] border border-outline-variant bg-surface-bright p-8 sm:p-10 animate-fade-in"
      >
        <div className="text-center">
          <span className="font-serif text-3xl text-primary">Alaga</span>
          <h1 className="mt-3 font-serif text-2xl font-medium text-text-primary">
            Signing you in…
          </h1>
          <p className="mt-1.5 text-sm text-text-secondary">
            Preparing your private workspace.
          </p>
        </div>

        <div className="mt-6 h-1.5 w-full overflow-hidden rounded-full bg-surface-container">
          <div
            className="h-full rounded-full bg-secondary transition-all duration-300 ease-out"
            style={{ width: `${progressPercent}%` }}
          />
        </div>

        <ul className="mt-6 space-y-3 text-sm">
          {progressSteps.map((step) => {
            const done = loginStage > step.id;
            const active = loginStage === step.id;
            return (
              <li
                key={step.id}
                className={`flex items-center gap-3 transition-colors duration-200 ${
                  done || active ? "text-text-primary" : "text-text-muted"
                }`}
              >
                {done ? (
                  <span
                    aria-hidden="true"
                    className="material-symbols-outlined text-[20px] text-secondary"
                  >
                    check_circle
                  </span>
                ) : active ? (
                  <span
                    aria-hidden="true"
                    className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-secondary border-t-transparent"
                  />
                ) : (
                  <span
                    aria-hidden="true"
                    className="h-4 w-4 shrink-0 rounded-full border border-outline-variant"
                  />
                )}
                <span className={active ? "font-semibold" : "font-normal"}>
                  {step.label}
                </span>
              </li>
            );
          })}
        </ul>
      </div>
    );
  }

  return (
    <div className="rounded-[4px] border border-outline-variant bg-surface-bright p-7 sm:p-9">
      <div className="text-center">
        <Link
          href="/"
          className="inline-block font-serif text-3xl font-medium tracking-tight text-primary transition-colors hover:text-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded"
        >
          Alaga
        </Link>
        <h1 className="mt-3 font-serif text-2xl font-medium text-text-primary">
          Welcome back
        </h1>
        <p className="mt-1.5 text-sm text-text-secondary">
          Sign in to view live availability, manage bookings, or join your
          session.
        </p>
      </div>

      {isVerified && (
        <div
          role="status"
          className="mt-5 flex items-start gap-2.5 rounded-xl border border-status-success/30 bg-status-success-bg px-4 py-3 text-xs font-medium text-status-success"
        >
          <span
            aria-hidden="true"
            className="material-symbols-outlined text-[18px] shrink-0"
          >
            check_circle
          </span>
          <span>
            Your email is verified. Sign in below to access your account.
          </span>
        </div>
      )}

      {isReset && (
        <div
          role="status"
          className="mt-5 flex items-start gap-2.5 rounded-xl border border-status-success/30 bg-status-success-bg px-4 py-3 text-xs font-medium text-status-success"
        >
          <span
            aria-hidden="true"
            className="material-symbols-outlined text-[18px] shrink-0"
          >
            check_circle
          </span>
          <span>
            Your password has been reset. Sign in below with your new password.
          </span>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="mt-5 flex items-start gap-2.5 rounded-xl border border-status-danger/30 bg-status-danger-bg px-4 py-3 text-xs font-medium text-status-danger"
        >
          <span
            aria-hidden="true"
            className="material-symbols-outlined text-[18px] shrink-0"
          >
            error
          </span>
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="mt-6 space-y-5">
        <div>
          <label
            htmlFor="login-email"
            className="block text-sm font-medium text-text-primary"
          >
            Email Address
          </label>
          <input
            id="login-email"
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            className="mt-1.5 w-full rounded-[4px] border border-outline-variant bg-background px-4 py-2.5 text-sm text-text-primary placeholder:text-text-muted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          />
        </div>

        <div>
          <label
            htmlFor="login-password"
            className="block text-sm font-medium text-text-primary"
          >
            Password
          </label>
          <div className="relative mt-1.5">
            <input
              id="login-password"
              type={showPassword ? "text" : "password"}
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter your password"
              className="w-full rounded-[4px] border border-outline-variant bg-background py-2.5 pl-4 pr-11 text-sm text-text-primary placeholder:text-text-muted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? "Hide password" : "Show password"}
              className="absolute right-1 top-1/2 -translate-y-1/2 flex h-11 w-11 md:h-9 md:w-9 items-center justify-center rounded-lg text-text-muted transition-colors hover:bg-surface-muted hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <span
                aria-hidden="true"
                className="material-symbols-outlined text-[18px]"
              >
                {showPassword ? "visibility_off" : "visibility"}
              </span>
            </button>
          </div>
          <div className="mt-2 text-right">
            <Link
              href="/forgot-password"
              className="inline-flex min-h-[44px] md:min-h-[32px] items-center text-xs font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded px-1"
            >
              Forgot password?
            </Link>
          </div>
        </div>

        <button
          type="submit"
          disabled={isLoading}
          className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-full bg-primary px-6 py-3 text-sm font-semibold text-on-primary transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
        >
          {isLoading ? (
            <>
              <span
                aria-hidden="true"
                className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent"
              />
              <span>Signing in…</span>
            </>
          ) : (
            <span>Sign In</span>
          )}
        </button>
      </form>

      <div className="mt-6 border-t border-border-subtle pt-5 text-center text-sm text-text-secondary">
        New to Alaga?{" "}
        <Link
          href={
            safeRedirect
              ? `/signup?redirect=${encodeURIComponent(safeRedirect)}`
              : "/signup"
          }
          className="inline-flex min-h-[44px] md:min-h-[32px] items-center font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded px-1"
        >
          Create a free account
        </Link>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <div className="flex min-h-[calc(100vh-4rem)] flex-col items-center justify-center bg-background px-4 py-12">
      <div className="w-full max-w-md">
        <div className="mb-4">
          <Link
            href="/"
            className="inline-flex min-h-[44px] md:min-h-[32px] items-center gap-1.5 text-xs font-medium text-text-secondary transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded px-1.5 py-1"
          >
            <span
              aria-hidden="true"
              className="material-symbols-outlined text-[16px]"
            >
              arrow_back
            </span>
            <span>Back to Home</span>
          </Link>
        </div>

        <Suspense
          fallback={
            <div className="rounded-[4px] border border-outline-variant bg-surface-bright p-7 sm:p-9">
              <h1 className="font-serif text-headline-lg text-primary">
                Welcome back
              </h1>
              <div className="mt-6 h-64 animate-pulse rounded-[4px] bg-surface-muted" />
            </div>
          }
        >
          <LoginForm />
        </Suspense>
      </div>
    </div>
  );
}
