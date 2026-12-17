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

/**
 * Codes that change who is signed in or what they may do: the first two send
 * the whole app back to a sign-in step, missing_permission means the super
 * admin took something away since the app last asked.
 */
export type AuthInterruption = Extract<ErrorCode, "not_signed_in" | "password_change_required" | "missing_permission">;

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

type PermissionsListener = (stamp: string) => void;
const permissionsListeners = new Set<PermissionsListener>();

/**
 * The server sends what the signed-in account may use with its answers
 * (the x-permissions header: the picture limit, then the granted names), so
 * a change by the super admin shows at the app's next call.
 */
export function onPermissionsSeen(listener: PermissionsListener): () => void {
  permissionsListeners.add(listener);
  return () => permissionsListeners.delete(listener);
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
  const stamp = response.headers.get("x-permissions");
  if (stamp !== null) permissionsListeners.forEach((listener) => listener(stamp));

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
  if (
    error.code === "not_signed_in" ||
    error.code === "password_change_required" ||
    error.code === "missing_permission"
  ) {
    const code = error.code;
    authListeners.forEach((listener) => listener(code));
  }
  return error;
}

function isErrorBody(value: unknown): value is ErrorBody {
  return typeof value === "object" && value !== null && typeof (value as ErrorBody).error === "string";
}
