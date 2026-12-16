import type { ErrorBody, ErrorCode } from "./types";

export class ApiError extends Error {
  readonly status: number;
  readonly code: ErrorCode | undefined;

  constructor(status: number, message: string, code?: ErrorCode) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }

  /** The server had no free transcode slot or RAM; worth retrying later. */
  get isBusy(): boolean {
    return this.status === 503;
  }
}

/** Codes that mean the whole app has to go back to a sign-in step. */
export type AuthInterruption = Extract<ErrorCode, "not_signed_in" | "password_change_required">;

type AuthListener = (code: AuthInterruption) => void;
const authListeners = new Set<AuthListener>();

/**
 * Any call can be answered with not_signed_in (token revoked elsewhere) or
 * password_change_required, so the app reacts in one place instead of in
 * every caller.
 */
export function onAuthInterrupted(listener: AuthListener): () => void {
  authListeners.add(listener);
  return () => authListeners.delete(listener);
}

interface ApiRequest {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  json?: unknown;
  signal?: AbortSignal;
  keepalive?: boolean;
}

/**
 * Same-origin call that relies on the HttpOnly movie_token cookie. The web
 * app never reads or stores the token itself.
 */
export async function apiFetch<T>(path: string, request: ApiRequest = {}): Promise<T> {
  const { json, ...init } = request;
  const response = await fetch(path, {
    ...init,
    credentials: "same-origin",
    headers: {
      Accept: "application/json",
      ...(json === undefined ? {} : { "Content-Type": "application/json" }),
    },
    body: json === undefined ? undefined : JSON.stringify(json),
  });

  if (response.status === 204) {
    return undefined as T;
  }

  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    throw toApiError(response, body);
  }
  return body as T;
}

function toApiError(response: Response, body: unknown): ApiError {
  const parsed = isErrorBody(body) ? body : null;
  const error = new ApiError(
    response.status,
    parsed?.error ?? `${response.status} ${response.statusText}`,
    parsed?.code,
  );
  if (error.code === "not_signed_in" || error.code === "password_change_required") {
    const code = error.code;
    authListeners.forEach((listener) => listener(code));
  }
  return error;
}

function isErrorBody(value: unknown): value is ErrorBody {
  return typeof value === "object" && value !== null && typeof (value as ErrorBody).error === "string";
}
