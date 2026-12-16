import { Platform } from "react-native";

import { env } from "./env";
import { resolveLocalhostUrl } from "./localUrl";

type RequestOptions = {
  method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  body?: unknown;
  token?: string | null;
  /** Extra request headers, e.g. a short-lived grant; cannot override auth or client headers. */
  headers?: Record<string, string>;
  /** Limit a request that would otherwise leave a screen loading indefinitely. */
  timeoutMs?: number;
};

export type ApiError = Error & {
  status?: number;
  payload?: unknown;
};

/** `code` is the API's reason, e.g. MFA_REQUIRED when the session predates an authenticator. */
type UnauthorizedHandler = (reason: { code?: string }) => void | Promise<void>;
let unauthorizedHandler: UnauthorizedHandler | null = null;

export function setUnauthorizedHandler(handler: UnauthorizedHandler | null) {
  unauthorizedHandler = handler;
}

function handleUnauthorized(status: number, hadToken: boolean, payload?: unknown) {
  if (status === 401 && hadToken && unauthorizedHandler) {
    const code = typeof payload === "object" && payload && "code" in payload ? String((payload as { code?: unknown }).code) : undefined;
    void unauthorizedHandler({ code });
  }
}

/**
 * Extracts a human-readable message from an API error. Prefers `payload.reasons`
 * (friendly explanations), falls back to `error.message` unless it looks like a raw
 * machine-readable code (e.g. "password_reused", "weak_password"), in which case the
 * provided fallback is used instead.
 */
export function getErrorMessage(error: unknown, fallback: string): string {
  const payload = (error as ApiError | undefined)?.payload as { reasons?: unknown } | undefined;
  if (Array.isArray(payload?.reasons) && payload!.reasons.length) {
    return payload!.reasons.map(String).join(" ");
  }
  if (error instanceof Error && error.message && !/^[a-z][a-z0-9_]*$/.test(error.message)) {
    return error.message;
  }
  return fallback;
}

export function apiBaseUrl() {
  const base = resolveLocalhostUrl(env.apiUrl);
  if (!base) {
    throw Object.assign(new Error("Mobile API URL is not configured. Set EXPO_PUBLIC_API_URL."), {
      status: 0
    });
  }
  if (!__DEV__ && /^http:\/\/(localhost|127\.0\.0\.1|10\.0\.2\.2)(?=:\d+|\/|$)/i.test(base)) {
    throw Object.assign(new Error("This production app build points to a local API. Configure EXPO_PUBLIC_API_URL with the production HTTPS origin and rebuild."), {
      status: 0
    });
  }
  return base;
}

function connectionMessage(baseUrl: string): string {
  if (__DEV__) {
    return `Could not connect to the local NoLSAF API at ${baseUrl}. Start the API and confirm this device can reach your computer.`;
  }
  return "We could not connect to NoLSAF right now. Check your connection and try again.";
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = {
    ...options.headers,
    Accept: "application/json",
    "X-NoLSAF-Client": "TRAVELLER_APP"
  };

  if (options.body != null) {
    headers["Content-Type"] = "application/json";
  }

  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }

  const baseUrl = apiBaseUrl();
  let response: Response;
  const controller = options.timeoutMs ? new AbortController() : null;
  const timeout = controller ? setTimeout(() => controller.abort(), options.timeoutMs) : null;
  try {
    response = await fetch(`${baseUrl}${path}`, {
      method: options.method ?? "GET",
      headers,
      // This app authenticates purely with the Bearer token. Never send cookies:
      // React Native's fetch otherwise stores the server's Set-Cookie and re-sends
      // it, which makes the API treat requests as cookie-authenticated and blocks
      // mutations with a CSRF error.
      credentials: "omit",
      body: options.body != null ? JSON.stringify(options.body) : undefined,
      signal: controller?.signal
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : "Network request failed";
    throw Object.assign(new Error(controller?.signal.aborted ? "NoLSAF is taking too long to respond. Try again." : connectionMessage(baseUrl)), {
      status: 0,
      payload: { baseUrl, path, reason }
    }) as ApiError;
  } finally {
    if (timeout) clearTimeout(timeout);
  }

  const text = await response.text();
  const payload = text ? safeJson(text) : null;

  if (!response.ok) {
    handleUnauthorized(response.status, Boolean(options.token), payload);
    const message =
      typeof payload === "object" && payload && "message" in payload
        ? String((payload as { message?: unknown }).message)
        : typeof payload === "object" && payload && "error" in payload
          ? String((payload as { error?: unknown }).error)
          : `Request failed with status ${response.status}`;

    throw Object.assign(new Error(message), {
      status: response.status,
      payload
    }) as ApiError;
  }

  return payload as T;
}

export async function apiUploadFile<T>(
  path: string,
  params: {
    token?: string | null;
    file: { uri: string; name: string; type?: string | null; file?: Blob | File | null };
    fields?: Record<string, string>;
  }
): Promise<T> {
  const form = new FormData();
  Object.entries(params.fields || {}).forEach(([key, value]) => form.append(key, value));
  if (Platform.OS === "web") {
    const webFile = params.file.file ? params.file.file : await fetch(params.file.uri).then((res) => res.blob());
    form.append("file", webFile, params.file.name);
  } else {
    form.append("file", {
      uri: params.file.uri,
      name: params.file.name,
      type: params.file.type || "application/octet-stream"
    } as any);
  }

  const headers: Record<string, string> = { Accept: "application/json", "X-NoLSAF-Client": "TRAVELLER_APP" };
  if (params.token) headers.Authorization = `Bearer ${params.token}`;

  const baseUrl = apiBaseUrl();
  let response: Response;
  try {
    response = await fetch(`${baseUrl}${path}`, {
      method: "POST",
      headers,
      credentials: "omit",
      body: form
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : "Network request failed";
    throw Object.assign(new Error(connectionMessage(baseUrl)), {
      status: 0,
      payload: { baseUrl, path, reason }
    }) as ApiError;
  }

  const text = await response.text();
  const payload = text ? safeJson(text) : null;
  if (!response.ok) {
    handleUnauthorized(response.status, Boolean(params.token), payload);
    const message =
      typeof payload === "object" && payload && "message" in payload
        ? String((payload as { message?: unknown }).message)
        : typeof payload === "object" && payload && "error" in payload
          ? String((payload as { error?: unknown }).error)
          : `Upload failed with status ${response.status}`;
    throw Object.assign(new Error(message), { status: response.status, payload }) as ApiError;
  }

  return payload as T;
}

function safeJson(text: string) {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}
