import type { ApiErrorBody, AuthResponse, FieldError } from "@/types/api";

const API_BASE = "/api/v1";

type QueryParams = Record<string, string | number | boolean | null | undefined>;

interface RequestOptions {
  method?: "GET" | "POST" | "PATCH" | "DELETE";
  query?: object;
  body?: unknown;
  formData?: FormData;
  signal?: AbortSignal;
  /** Auth endpoints opt out so a rejected login is not mistaken for an expired session. */
  refreshOnUnauthorized?: boolean;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: ApiErrorBody["error"]["details"];

  constructor(status: number, code: string, message: string, details: ApiErrorBody["error"]["details"] = null) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }

  /** Field-level messages from a 422 response. */
  get fieldErrors(): FieldError[] {
    return Array.isArray(this.details) ? this.details : [];
  }
}

// The access token lives in module memory only. It is lost on reload by design and
// restored from the httpOnly refresh cookie.
let accessToken: string | null = null;
let refreshInFlight: Promise<AuthResponse> | null = null;
let sessionExpiredHandler: (() => void) | null = null;

export function setAccessToken(token: string | null): void {
  accessToken = token;
}

export function setSessionExpiredHandler(handler: (() => void) | null): void {
  sessionExpiredHandler = handler;
}

function buildUrl(path: string, query?: object): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries((query ?? {}) as QueryParams)) {
    if (value === undefined || value === null || value === "") continue;
    params.set(key, String(value));
  }
  const queryString = params.toString();
  return `${API_BASE}${path}${queryString ? `?${queryString}` : ""}`;
}

async function send(path: string, options: RequestOptions): Promise<Response> {
  const headers = new Headers({ Accept: "application/json" });
  if (accessToken) headers.set("Authorization", `Bearer ${accessToken}`);

  let body: BodyInit | undefined;
  if (options.formData) {
    body = options.formData;
  } else if (options.body !== undefined) {
    headers.set("Content-Type", "application/json");
    body = JSON.stringify(options.body);
  }

  try {
    return await fetch(buildUrl(path, options.query), {
      method: options.method ?? "GET",
      headers,
      body,
      credentials: "include",
      signal: options.signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new ApiError(0, "network_error", "Could not reach the server. Check your connection and try again.");
  }
}

async function toApiError(response: Response): Promise<ApiError> {
  try {
    const payload = (await response.json()) as Partial<ApiErrorBody>;
    if (payload.error?.message) {
      return new ApiError(response.status, payload.error.code, payload.error.message, payload.error.details);
    }
  } catch {
    // Not JSON: a proxy or gateway answered instead of the API.
  }
  return new ApiError(response.status, "unexpected_response", `The server returned an error (${response.status}).`);
}

/**
 * Exchanges the refresh cookie for a new access token. Refresh tokens rotate on use,
 * so concurrent callers must share one request or all but the first would be rejected.
 */
export function refreshSession(): Promise<AuthResponse> {
  refreshInFlight ??= (async () => {
    try {
      const response = await send("/auth/refresh", { method: "POST" });
      if (!response.ok) throw await toApiError(response);
      const session = (await response.json()) as AuthResponse;
      accessToken = session.access_token;
      return session;
    } finally {
      refreshInFlight = null;
    }
  })();
  return refreshInFlight;
}

async function execute(path: string, options: RequestOptions): Promise<Response> {
  let response = await send(path, options);

  if (response.status === 401 && options.refreshOnUnauthorized !== false) {
    try {
      await refreshSession();
    } catch {
      accessToken = null;
      sessionExpiredHandler?.();
      throw await toApiError(response);
    }
    response = await send(path, options);
  }

  if (!response.ok) throw await toApiError(response);
  return response;
}

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const response = await execute(path, options);
  return (await response.json()) as T;
}

/** For endpoints that answer 204 No Content. */
export async function requestNoContent(path: string, options: RequestOptions = {}): Promise<void> {
  await execute(path, options);
}

export async function requestText(path: string, options: RequestOptions = {}): Promise<string> {
  const response = await execute(path, options);
  return response.text();
}

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error && error.message) return error.message;
  return "Something went wrong. Try again.";
}

export function isApiError(error: unknown, code?: string): error is ApiError {
  return error instanceof ApiError && (code === undefined || error.code === code);
}
