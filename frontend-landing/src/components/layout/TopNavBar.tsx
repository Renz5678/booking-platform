"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Spinner } from "@/components/ui/LoadingState";
import { useAuth } from "@/context/AuthContext";
import { getDashboardPathForRole, isAuthRoute } from "@/lib/routes";

interface NavItem {
  href: string;
  label: string;
  icon: string;
  match: (p: string) => boolean;
}

const PUBLIC_NAV_LINKS: NavItem[] = [
  { href: "/", label: "Home", icon: "home", match: (p) => p === "/" },
  {
    href: "/counselors",
    label: "Counselors",
    icon: "search",
    match: (p) => p === "/counselors" || p.startsWith("/counselors/"),
  },
  { href: "/faq", label: "FAQ", icon: "help", match: (p) => p === "/faq" },
  {
    href: "/contact",
    label: "Contact",
    icon: "mail",
    match: (p) => p === "/contact",
  },
];

const COUNSELOR_NAV_LINKS: NavItem[] = [
  {
    href: "/counselor/dashboard",
    label: "Dashboard",
    icon: "space_dashboard",
    match: (p) => p === "/counselor/dashboard",
  },
  {
    href: "/counselor/availability",
    label: "Availability",
    icon: "calendar_month",
    match: (p) =>
      p === "/counselor/availability" ||
      p.startsWith("/counselor/availability/"),
  },
  {
    href: "/counselor/bookings",
    label: "Bookings",
    icon: "event_note",
    match: (p) =>
      p === "/counselor/bookings" || p.startsWith("/counselor/bookings/"),
  },
  {
    href: "/counselor/profile",
    label: "Profile",
    icon: "badge",
    match: (p) =>
      p === "/counselor/profile" || p.startsWith("/counselor/profile/"),
  },
];

export default function TopNavBar() {
  const pathname = usePathname();
  const { user, isLoading, logout } = useAuth();
  const [openPathname, setOpenPathname] = useState<string | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);
  const isMobileOpen = openPathname === pathname;

  useEffect(() => {
    if (!isMobileOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenPathname(null);
    };
    const onResize = () => {
      if (window.innerWidth >= 1024) setOpenPathname(null);
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", onResize);
    };
  }, [isMobileOpen]);

  const onClientOrCounselorWorkspace = Boolean(
    pathname?.startsWith("/dashboard") ||
      pathname === "/counselor" ||
      (pathname?.startsWith("/counselor/") && !isAuthRoute(pathname))
  );
  const onAccount = Boolean(pathname?.startsWith("/account"));
  const onAdmin = Boolean(pathname?.startsWith("/admin"));

  if (isAuthRoute(pathname) || onAdmin) return null;
  if (onAccount && (isLoading || user?.role === "admin")) return null;
  if (onClientOrCounselorWorkspace && (isLoading || !user)) return null;

  const handleLogout = async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await logout();
    } catch (err) {
      console.error("Failed to log out", err);
    } finally {
      setLoggingOut(false);
    }
  };

  const dashboardHref = getDashboardPathForRole(user?.role);
  const useCounselorNav =
    user?.role === "counselor" &&
    (pathname === "/counselor" ||
      pathname?.startsWith("/counselor/") ||
      onAccount);

  const navLinks: NavItem[] = user
    ? useCounselorNav
      ? COUNSELOR_NAV_LINKS
      : [
          {
            href: dashboardHref,
            label: "Dashboard",
            icon: "space_dashboard",
            match: (p) =>
              p === dashboardHref || p.startsWith(`${dashboardHref}/`),
          },
          ...PUBLIC_NAV_LINKS.slice(1),
        ]
    : PUBLIC_NAV_LINKS;

  const brandHref = user ? dashboardHref : "/";

  return (
    <header className="sticky top-[var(--crisis-banner-h,0px)] z-40 border-b border-outline-variant bg-surface">
      <nav
        aria-label="Primary"
        className="mx-auto flex max-w-container-max items-center justify-between gap-4 px-4 py-3.5 md:px-margin-desktop"
      >
        <Link
          href={brandHref}
          translate="no"
          className="inline-flex min-h-[44px] lg:min-h-[36px] items-center whitespace-nowrap rounded-md px-1 -ml-1 font-serif text-[26px] font-medium leading-none tracking-[-0.02em] text-primary transition-opacity hover:opacity-85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
        >
          Alaga
        </Link>

        {/* Desktop Nav */}
        <div
          className={
            user
              ? "hidden lg:flex items-center gap-1 font-label-md"
              : "hidden lg:flex items-center gap-7"
          }
        >
          {navLinks.map((item) => {
            const active = item.match(pathname || "/");
            if (user) {
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={`inline-flex min-h-[38px] items-center whitespace-nowrap rounded-full px-4 py-2 transition-[background-color,color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${
                    active
                      ? "bg-secondary-container text-on-secondary-container font-semibold"
                      : "text-on-surface-variant hover:bg-surface-container-low hover:text-primary"
                  }`}
                >
                  {item.label}
                </Link>
              );
            }
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`nav-draw inline-flex min-h-[36px] items-center py-1 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${
                  active
                    ? "text-primary hover:opacity-80"
                    : "text-on-surface-variant hover:text-primary"
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </div>

        {/* Desktop Actions */}
        <div className="hidden lg:flex items-center gap-2.5 shrink-0">
          {isLoading ? (
            <div className="h-10 w-40 animate-pulse rounded-full bg-surface-container-low" />
          ) : user ? (
            <>
              <a
                href="tel:1553"
                className="inline-flex min-h-[36px] items-center gap-1 whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-semibold text-secondary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
              >
                <span
                  className="material-symbols-outlined text-[15px]"
                  aria-hidden="true"
                >
                  call
                </span>
                <span>1553</span>
              </a>
              <Link
                href="/account"
                aria-current={onAccount ? "page" : undefined}
                className={`inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-2 font-label-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${
                  onAccount
                    ? "bg-secondary-container text-on-secondary-container font-semibold"
                    : "text-primary hover:bg-surface-container-low"
                }`}
              >
                <span
                  className="material-symbols-outlined text-[18px]"
                  aria-hidden="true"
                >
                  account_circle
                </span>
                Account
              </Link>
              <button
                type="button"
                disabled={loggingOut}
                onClick={handleLogout}
                className="inline-flex min-h-[38px] items-center gap-2 whitespace-nowrap rounded-full border border-outline-variant px-4 py-2 font-label-md text-on-surface-variant transition-colors hover:border-error/40 hover:bg-error-container/30 hover:text-error disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-error/40"
              >
                {loggingOut && <Spinner size="sm" />}
                <span>{loggingOut ? "Signing out…" : "Log Out"}</span>
              </button>
            </>
          ) : (
            <div className="flex items-center gap-4">
              <Link
                href="/login"
                className="nav-draw inline-flex min-h-[36px] items-center py-1 text-sm font-medium text-primary hover:opacity-80"
              >
                Log in
              </Link>
              <Link
                href="/signup"
                data-fill
                className="btn-fill rounded-full bg-primary px-6 py-2.5 text-sm font-semibold text-on-primary"
              >
                <span className="btn__fill" aria-hidden="true" />
                Begin care
              </Link>
            </div>
          )}
        </div>

        {/* Mobile & Tablet Nav Toggle */}
        <div className="lg:hidden flex items-center gap-2 shrink-0">
          {user && (
            <a
              href="tel:1553"
              className="inline-flex min-h-[44px] items-center gap-1 whitespace-nowrap px-2.5 text-xs font-semibold text-secondary underline"
            >
              <span
                className="material-symbols-outlined text-[16px]"
                aria-hidden="true"
              >
                call
              </span>
              <span>1553</span>
            </a>
          )}
          <button
            type="button"
            onClick={() =>
              setOpenPathname((prev) => (prev === pathname ? null : pathname))
            }
            aria-label={isMobileOpen ? "Close menu" : "Open menu"}
            aria-expanded={isMobileOpen}
            aria-controls="mobile-nav-drawer"
            className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-primary transition-all hover:bg-surface-container-low active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
          >
            <span aria-hidden="true" className="material-symbols-outlined">
              {isMobileOpen ? "close" : "menu"}
            </span>
          </button>
        </div>
      </nav>

      {/* Mobile & Tablet Drawer */}
      {isMobileOpen && (
        <div
          id="mobile-nav-drawer"
          data-lenis-prevent
          className="lg:hidden flex max-h-[calc(100dvh-var(--crisis-banner-h,0px)-4.5rem)] flex-col gap-1.5 overflow-y-auto overscroll-contain border-t border-outline-variant bg-surface-bright px-4 py-3 animate-slide-up"
        >
          {navLinks.map((item) => {
            const active = item.match(pathname || "/");
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                onClick={() => setOpenPathname(null)}
                className={`flex min-h-[44px] items-center gap-3 rounded-[4px] px-4 py-2.5 font-label-md transition-colors ${
                  active
                    ? "bg-secondary-container text-on-secondary-container font-semibold"
                    : "text-on-surface hover:bg-surface-container-low"
                }`}
              >
                <span
                  className="material-symbols-outlined text-[20px]"
                  aria-hidden="true"
                >
                  {item.icon}
                </span>
                {item.label}
              </Link>
            );
          })}
          <div className="my-1.5 border-t border-outline-variant pt-2">
            {user ? (
              <div className="grid grid-cols-2 gap-2">
                <Link
                  href="/account"
                  aria-current={onAccount ? "page" : undefined}
                  onClick={() => setOpenPathname(null)}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-full border border-outline-variant px-4 py-2.5 text-center font-label-md text-primary"
                >
                  Account
                </Link>
                <button
                  type="button"
                  disabled={loggingOut}
                  onClick={() => {
                    setOpenPathname(null);
                    handleLogout();
                  }}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full border border-error/30 px-4 py-2.5 text-center font-label-md text-error disabled:opacity-60"
                >
                  {loggingOut && <Spinner size="sm" />}
                  <span>{loggingOut ? "Signing out…" : "Log Out"}</span>
                </button>
              </div>
            ) : (
              <div className="flex flex-col gap-2.5">
                <Link
                  href="/login"
                  onClick={() => setOpenPathname(null)}
                  className="flex min-h-[44px] items-center justify-center rounded-full border border-outline-variant px-5 py-3 text-center text-sm font-semibold text-primary"
                >
                  Log in
                </Link>
                <Link
                  href="/signup"
                  onClick={() => setOpenPathname(null)}
                  className="flex min-h-[44px] items-center justify-center rounded-full bg-secondary px-5 py-3 text-center text-sm font-semibold text-on-secondary"
                >
                  Begin care
                </Link>
              </div>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
