// A lightweight fetch wrapper for interacting with the Alaga backend

const rawApiUrl = process.env.NEXT_PUBLIC_API_URL || "";
if (!rawApiUrl && process.env.NODE_ENV === "production" && typeof window !== "undefined") {
  console.error("NEXT_PUBLIC_API_URL is missing in production.");
}

export const API_BASE_URL = (
  rawApiUrl || (process.env.NODE_ENV === "production" ? "" : "http://localhost:8000")
).replace(/\/+$/, "");

export type RequestOptions = RequestInit & {
  skipAuthRefresh?: boolean;
};

const SKIP_REFRESH_ENDPOINTS = new Set([
  "/auth/login",
  "/auth/refresh",
  "/auth/logout",
]);

let refreshPromise: Promise<boolean> | null = null;

async function refreshSession(): Promise<boolean> {
  if (!refreshPromise) {
    refreshPromise = fetch(`${API_BASE_URL}/auth/refresh`, {
      method: "POST",
      credentials: "include",
      headers: { "X-Requested-With": "XMLHttpRequest" },
    })
      .then((res) => res.ok)
      .catch(() => false)
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
}

function normalizeValidationMessage(msg: string): string {
  const cleaned = msg.replace(/^Value error,\s*/i, "").trim();
  if (/not a valid email/i.test(cleaned)) {
    return "Please enter a valid email address.";
  }
  return cleaned;
}

function formatErrorDetail(detail: unknown): string | null {
  if (typeof detail === "string" && detail.trim()) {
    return normalizeValidationMessage(detail);
  }
  if (Array.isArray(detail)) {
    const messages = detail
      .map((item) => {
        if (typeof item === "string") return normalizeValidationMessage(item);
        if (item && typeof item === "object" && "msg" in item) {
          return normalizeValidationMessage(String((item as { msg: unknown }).msg));
        }
        return null;
      })
      .filter((m): m is string => Boolean(m));
    if (messages.length > 0) {
      return messages.join("; ");
    }
  }
  return null;
}

export class ApiError extends Error {
  status: number;
  data: unknown;

  constructor(status: number, message: string, data: unknown) {
    super(message);
    this.status = status;
    this.data = data;
    this.name = "ApiError";
  }
}

function serializeBody(body: unknown): BodyInit | undefined {
  if (body === undefined || body === null) return undefined;
  if (body instanceof FormData || typeof body === "string") return body;
  return JSON.stringify(body);
}

async function fetchApi<T = unknown>(
  endpoint: string,
  options: RequestOptions = {},
  hasRetried = false
): Promise<T> {
  const url = `${API_BASE_URL}${endpoint}`;

  const { skipAuthRefresh, ...fetchOptions } = options;
  const headers = new Headers(fetchOptions.headers || {});

  if (!headers.has("Content-Type") && !(fetchOptions.body instanceof FormData)) {
    headers.set("Content-Type", "application/json");
  }
  if (!headers.has("X-Requested-With")) {
    headers.set("X-Requested-With", "XMLHttpRequest");
  }

  const config: RequestInit = {
    ...fetchOptions,
    headers,
    // Ensure cookies (JWT) are included in CORS requests
    credentials: fetchOptions.credentials || "include",
  };

  const response = await fetch(url, config);

  if (
    response.status === 401 &&
    !hasRetried &&
    !skipAuthRefresh &&
    !SKIP_REFRESH_ENDPOINTS.has(endpoint)
  ) {
    const refreshed = await refreshSession();
    if (refreshed) {
      return fetchApi<T>(endpoint, options, true);
    }
  }

  let data: unknown;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (!response.ok) {
    const errObj = data as { detail?: unknown; msg?: unknown } | null;
    const errorMessage =
      formatErrorDetail(errObj?.detail) ||
      (typeof errObj?.msg === "string" ? errObj.msg : null) ||
      response.statusText ||
      "An API error occurred";
    throw new ApiError(response.status, errorMessage, data);
  }

  return data as T;
}

export const api = {
  get: <T = unknown>(endpoint: string, options?: RequestOptions) =>
    fetchApi<T>(endpoint, { ...options, method: "GET" }),
  post: <T = unknown>(
    endpoint: string,
    body?: unknown,
    options?: RequestOptions
  ) =>
    fetchApi<T>(endpoint, {
      ...options,
      method: "POST",
      body: serializeBody(body),
    }),
  put: <T = unknown>(
    endpoint: string,
    body?: unknown,
    options?: RequestOptions
  ) =>
    fetchApi<T>(endpoint, {
      ...options,
      method: "PUT",
      body: serializeBody(body),
    }),
  delete: <T = unknown>(endpoint: string, options?: RequestOptions) =>
    fetchApi<T>(endpoint, { ...options, method: "DELETE" }),
  patch: <T = unknown>(
    endpoint: string,
    body?: unknown,
    options?: RequestOptions
  ) =>
    fetchApi<T>(endpoint, {
      ...options,
      method: "PATCH",
      body: serializeBody(body),
    }),
};
