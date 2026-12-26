const SENSITIVE_PARAMS = new Set(["token", "email", "code", "state"]);
const SENSITIVE_HEADERS = new Set(["cookie", "authorization"]);

export function scrubSentryUrl(raw?: string): string | undefined {
  if (!raw) return raw;
  try {
    const isAbsolute = /^[a-z]+:\/\//i.test(raw);
    const parsed = new URL(raw, "https://scrub.local");
    let changed = false;
    parsed.searchParams.forEach((_val, key) => {
      if (SENSITIVE_PARAMS.has(key.toLowerCase())) {
        parsed.searchParams.set(key, "[REDACTED]");
        changed = true;
      }
    });
    if (!changed) return raw;
    return isAbsolute
      ? parsed.toString()
      : `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return raw.replace(
      /([?&](?:token|email|code|state)=)[^&#]*/gi,
      "$1[REDACTED]"
    );
  }
}

function scrubQueryString(
  query: unknown
): unknown {
  if (typeof query === "string") {
    const prefix = query.startsWith("?") ? "" : "?";
    const scrubbed = scrubSentryUrl(`/${prefix}${query}`);
    if (!scrubbed) return query;
    const idx = scrubbed.indexOf("?");
    return idx >= 0 ? scrubbed.slice(idx + 1) : query;
  }
  if (Array.isArray(query)) {
    return query.map((entry) => {
      if (Array.isArray(entry) && typeof entry[0] === "string") {
        if (SENSITIVE_PARAMS.has(entry[0].toLowerCase())) {
          return [entry[0], "[REDACTED]"];
        }
      }
      return entry;
    });
  }
  if (query && typeof query === "object") {
    const out: Record<string, unknown> = { ...(query as Record<string, unknown>) };
    for (const key of Object.keys(out)) {
      if (SENSITIVE_PARAMS.has(key.toLowerCase())) {
        out[key] = "[REDACTED]";
      }
    }
    return out;
  }
  return query;
}

function scrubEvent<
  T extends {
    request?: {
      url?: string;
      query_string?: unknown;
      headers?: Record<string, string>;
    };
    transaction?: string;
    breadcrumbs?: Array<{ data?: Record<string, unknown> }>;
  },
>(event: T): T {
  if (event.request?.url) {
    event.request.url = scrubSentryUrl(event.request.url);
  }
  if (event.request?.query_string !== undefined) {
    event.request.query_string = scrubQueryString(event.request.query_string);
  }
  if (event.request?.headers && typeof event.request.headers === "object") {
    for (const key of Object.keys(event.request.headers)) {
      const lower = key.toLowerCase();
      if (SENSITIVE_HEADERS.has(lower)) {
        event.request.headers[key] = "[REDACTED]";
      } else if (lower === "referer" && typeof event.request.headers[key] === "string") {
        event.request.headers[key] = scrubSentryUrl(event.request.headers[key]) ?? "";
      }
    }
  }
  if (event.transaction) {
    event.transaction = scrubSentryUrl(event.transaction);
  }
  if (Array.isArray(event.breadcrumbs)) {
    event.breadcrumbs.forEach((crumb) => {
      if (typeof crumb.data?.url === "string") {
        crumb.data.url = scrubSentryUrl(crumb.data.url);
      }
      if (typeof crumb.data?.to === "string") {
        crumb.data.to = scrubSentryUrl(crumb.data.to);
      }
      if (typeof crumb.data?.from === "string") {
        crumb.data.from = scrubSentryUrl(crumb.data.from);
      }
    });
  }
  return event;
}

export const sentryBeforeSend = <
  T extends {
    request?: {
      url?: string;
      query_string?: unknown;
      headers?: Record<string, string>;
    };
    transaction?: string;
    breadcrumbs?: Array<{ data?: Record<string, unknown> }>;
  },
>(
  event: T
): T => scrubEvent(event);

export const sentryBeforeSendTransaction = <
  T extends {
    request?: {
      url?: string;
      query_string?: unknown;
      headers?: Record<string, string>;
    };
    transaction?: string;
    breadcrumbs?: Array<{ data?: Record<string, unknown> }>;
  },
>(
  event: T
): T => scrubEvent(event);

const isProd = process.env.NODE_ENV === "production";

export const sentryBaseOptions = {
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN || undefined,
  environment: process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT || process.env.NODE_ENV,
  tracesSampleRate: isProd ? 0.1 : 1.0,
  sendDefaultPii: false,
  beforeSend: sentryBeforeSend,
  beforeSendTransaction: sentryBeforeSendTransaction,
};
