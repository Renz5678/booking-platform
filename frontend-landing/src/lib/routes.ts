export function isWorkspaceRoute(pathname: string | null): boolean {
  if (!pathname) return false;
  return (
    pathname.startsWith("/dashboard") ||
    pathname.startsWith("/counselor/") ||
    pathname === "/counselor" ||
    pathname.startsWith("/admin") ||
    pathname.startsWith("/account")
  );
}

export function isAuthRoute(pathname: string | null): boolean {
  if (!pathname) return false;
  return (
    pathname === "/login" ||
    pathname === "/signup" ||
    pathname === "/forgot-password" ||
    pathname === "/reset-password" ||
    pathname === "/counselor/setup"
  );
}

export function getSafeRedirectPath(raw: string | null): string | null {
  if (!raw) return null;
  return /^\/(?![/\\])[^\r\n\\]*$/.test(raw) ? raw : null;
}

export function getDashboardPathForRole(role?: string | null): string {
  switch (role) {
    case "admin":
      return "/admin/dashboard";
    case "counselor":
      return "/counselor/dashboard";
    default:
      return "/dashboard";
  }
}

export function getTimeBasedGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

export function getInitials(name?: string | null): string {
  if (!name) return "U";
  const withoutCredentials = name.split(",")[0].trim();
  const honorifics = new Set([
    "dr",
    "mr",
    "ms",
    "mrs",
    "mx",
    "prof",
    "sir",
    "maam",
    "ma'am",
    "engr",
    "atty",
  ]);
  const parts = withoutCredentials
    .split(/\s+/)
    .filter((part) => {
      const normalized = part.replace(/\.+$/g, "").toLowerCase();
      return normalized.length > 0 && !honorifics.has(normalized);
    });
  if (parts.length === 0) return withoutCredentials.slice(0, 2).toUpperCase() || "U";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}
