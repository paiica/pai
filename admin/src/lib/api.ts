import { useAuthStore } from "@/store/auth.store";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api/v1";

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public data?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

async function request<T>(
  endpoint: string,
  options: RequestInit = {},
  accessToken?: string,
  retry = true,
): Promise<T> {
  const headers: HeadersInit = {
    "Content-Type": "application/json",
    ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
    ...options.headers,
  };

  const res = await fetch(`${API_URL}${endpoint}`, {
    ...options,
    headers,
    credentials: "omit",
  });

  if (res.status === 401 && retry) {
    const refreshed = await useAuthStore.getState().refreshTokens();
    if (refreshed) {
      const newToken = useAuthStore.getState().accessToken;
      return request<T>(endpoint, options, newToken ?? undefined, false);
    }
    useAuthStore.getState().logout();
    throw new ApiError("Session expired", 401);
  }

  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new ApiError(data.message || "Request failed", res.status, data);
  }

  return res.json();
}

// Fetches a file from the API with the admin's token and saves it in the
// browser, so protected files never need a public link. Uses the server's
// file name when the response exposes one, otherwise `fallbackName`.
async function download(endpoint: string, fallbackName: string, accessToken?: string, retry = true): Promise<void> {
  const res = await fetch(`${API_URL}${endpoint}`, {
    method: "GET",
    headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {},
    credentials: "omit",
  });

  if (res.status === 401 && retry) {
    const refreshed = await useAuthStore.getState().refreshTokens();
    if (refreshed) {
      const newToken = useAuthStore.getState().accessToken;
      return download(endpoint, fallbackName, newToken ?? undefined, false);
    }
    useAuthStore.getState().logout();
    throw new ApiError("Session expired", 401);
  }

  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new ApiError(data.message || "Download failed", res.status, data);
  }

  let filename = fallbackName;
  const disposition = res.headers.get("Content-Disposition") ?? "";
  const utf8 = disposition.match(/filename\*=UTF-8''([^;]+)/i);
  const plain = disposition.match(/filename="([^"]+)"/i);
  try {
    if (utf8) filename = decodeURIComponent(utf8[1]);
    else if (plain) filename = plain[1];
  } catch { /* keep the fallback name */ }

  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const api = {
  get: <T>(endpoint: string, token?: string) =>
    request<T>(endpoint, { method: "GET" }, token),

  post: <T>(endpoint: string, body: unknown, token?: string) =>
    request<T>(endpoint, { method: "POST", body: JSON.stringify(body) }, token),

  put: <T>(endpoint: string, body: unknown, token?: string) =>
    request<T>(endpoint, { method: "PUT", body: JSON.stringify(body) }, token),

  patch: <T>(endpoint: string, body: unknown, token?: string) =>
    request<T>(endpoint, { method: "PATCH", body: JSON.stringify(body) }, token),

  delete: <T>(endpoint: string, token?: string, body?: unknown) =>
    request<T>(endpoint, { method: "DELETE", ...(body ? { body: JSON.stringify(body) } : {}) }, token),

  download: (endpoint: string, fallbackName: string, token?: string) =>
    download(endpoint, fallbackName, token),
};
