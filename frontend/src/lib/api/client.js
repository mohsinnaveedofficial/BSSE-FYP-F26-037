import axios from "axios";

export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:3000";

export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  withCredentials: true,
  headers: {
    "Content-Type": "application/json",
    Accept: "application/json",
  },
  timeout: 15000,
});

/**
 * Normalizes NestJS / Axios errors into a consistent shape for UI & toasts.
 */
export function normalizeApiError(error) {
  if (axios.isAxiosError(error)) {
    const status = error.response?.status ?? 0;
    const data = error.response?.data;
    const rawMessage = data?.message;
    const messages = Array.isArray(rawMessage)
      ? rawMessage
      : rawMessage
        ? [String(rawMessage)]
        : [error.message || "Request failed"];

    return {
      status,
      message: messages[0],
      messages,
      error: data?.error || error.code || "Error",
      isNetworkError: !error.response,
    };
  }

  return {
    status: 0,
    message: error instanceof Error ? error.message : "Unexpected error",
    messages: [error instanceof Error ? error.message : "Unexpected error"],
    error: "Error",
    isNetworkError: false,
  };
}

let refreshPromise = null;

async function refreshAccessToken() {
  if (!refreshPromise) {
    refreshPromise = apiClient.post("/auth/refresh").finally(() => {
      refreshPromise = null;
    });
  }
  return refreshPromise;
}

apiClient.interceptors.request.use(
  (config) => {
    if (typeof window !== "undefined" && !config.headers["X-Request-Id"]) {
      config.headers["X-Request-Id"] =
        typeof crypto !== "undefined" && crypto.randomUUID
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    }
    return config;
  },
  (error) => Promise.reject(error),
);

const AUTH_SKIP_REFRESH_PATHS = [
  "/auth/login",
  "/auth/register",
  "/auth/refresh",
  "/auth/logout",
  "/auth/login-otp/verify",
  "/auth/verify-email-otp",
  "/auth/reset-password",
  "/auth/invitations",
  "/auth/login-otp/send",
];

apiClient.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error?.config;
    const status = error?.response?.status;
    const url = originalRequest?.url || "";

    const shouldSkipRefresh = AUTH_SKIP_REFRESH_PATHS.some((path) =>
      url.includes(path),
    );

    if (
      status === 401 &&
      originalRequest &&
      !originalRequest._retry &&
      !shouldSkipRefresh
    ) {
      originalRequest._retry = true;
      try {
        await refreshAccessToken();
        return apiClient(originalRequest);
      } catch (refreshError) {
        return Promise.reject(refreshError);
      }
    }

    return Promise.reject(error);
  },
);
