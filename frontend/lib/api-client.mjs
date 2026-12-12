const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:5000";
const API_PREFIX = "/api/v1/";
const UNSAFE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const CSRF_COOKIE_NAMES = ["__Host-ricoz_csrf", "ricoz_csrf_dev"];
const CSRF_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

/**
 * @typedef {Object} ApiMeta
 * @property {string} requestId
 *
 * @template T
 * @typedef {Object} ApiEnvelope
 * @property {T | null} data
 * @property {ApiMeta} meta
 * @property {{code: string, message: string} | null} error
 */

export class ApiClientError extends Error {
  /**
   * @param {string} code
   * @param {string} message
   * @param {{status?: number, requestId?: string | null}} [details]
   */
  constructor(code, message, { status = 0, requestId = null } = {}) {
    super(message);
    this.name = "ApiClientError";
    this.code = code;
    this.status = status;
    this.requestId = requestId;
  }
}

/**
 * @param {string} cookieHeader
 * @returns {string | null}
 */
export function readCsrfToken(cookieHeader) {
  if (typeof cookieHeader !== "string" || cookieHeader.length === 0) {
    return null;
  }

  for (const cookieName of CSRF_COOKIE_NAMES) {
    const matches = [];
    for (const part of cookieHeader.split(";")) {
      const separator = part.indexOf("=");
      if (separator < 0 || part.slice(0, separator).trim() !== cookieName) {
        continue;
      }

      matches.push(part.slice(separator + 1).trim());
    }

    if (matches.length > 1) {
      return null;
    }
    if (matches.length === 1) {
      return CSRF_TOKEN_PATTERN.test(matches[0]) ? matches[0] : null;
    }
  }

  return null;
}

function readBrowserCsrfToken() {
  return typeof document === "undefined"
    ? null
    : readCsrfToken(document.cookie);
}

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * @param {unknown} value
 * @returns {value is ApiEnvelope<unknown>}
 */
function isApiEnvelope(value) {
  return (
    isRecord(value) &&
    Object.hasOwn(value, "data") &&
    isRecord(value.meta) &&
    typeof value.meta.requestId === "string" &&
    (value.error === null ||
      (isRecord(value.error) &&
        typeof value.error.code === "string" &&
        typeof value.error.message === "string"))
  );
}

function getApiBaseUrl(baseUrl) {
  if (typeof baseUrl !== "string" || baseUrl.trim().length === 0) {
    throw new TypeError("An API base URL is required.");
  }

  let url;
  try {
    url = new URL(baseUrl);
  } catch {
    throw new TypeError("The API base URL must be a valid absolute URL.");
  }

  if (
    (url.protocol !== "http:" && url.protocol !== "https:") ||
    url.search ||
    url.hash
  ) {
    throw new TypeError("The API base URL must be an HTTP(S) URL without a query or fragment.");
  }

  url.pathname = `${url.pathname.replace(/\/+$/, "")}${API_PREFIX}`;
  return url.toString();
}

function resolveDefaultBaseUrl() {
  if (
    typeof globalThis.window !== "undefined" &&
    globalThis.window.location &&
    typeof globalThis.window.location.origin === "string" &&
    /^https?:\/\//i.test(globalThis.window.location.origin)
  ) {
    return globalThis.window.location.origin;
  }

  return API_BASE_URL;
}

/**
 * @param {{
 *   baseUrl?: string,
 *   fetchImpl?: typeof fetch,
 *   csrfTokenReader?: () => string | null
 * }} [options]
 */
export function createApiClient({
  baseUrl,
  fetchImpl = globalThis.fetch,
  csrfTokenReader = readBrowserCsrfToken,
} = {}) {
  const explicitApiBaseUrl =
    baseUrl !== undefined ? getApiBaseUrl(baseUrl) : null;
  if (typeof fetchImpl !== "function") {
    throw new TypeError("A fetch implementation is required.");
  }

  return {
    /**
     * @template T
     * @param {string} path
     * @param {RequestInit} [options]
     * @returns {Promise<T>}
     */
    async request(path, options = {}) {
      if (
        typeof path !== "string" ||
        path.trim().length === 0 ||
        path.includes("://")
      ) {
        throw new TypeError("An API endpoint path is required.");
      }

      const apiBaseUrl =
        explicitApiBaseUrl ?? getApiBaseUrl(resolveDefaultBaseUrl());
      const endpoint = path.replace(/^\/+/, "");
      const method = (options.method || "GET").toUpperCase();
      const headers = new Headers(options.headers);
      if (UNSAFE_METHODS.has(method)) {
        const csrfToken = csrfTokenReader();
        if (csrfToken && CSRF_TOKEN_PATTERN.test(csrfToken)) {
          headers.set("X-CSRF-Token", csrfToken);
        } else {
          headers.delete("X-CSRF-Token");
        }
      }

      const response = await fetchImpl(new URL(endpoint, apiBaseUrl), {
        ...options,
        method,
        headers,
        credentials: "include",
      });

      /** @type {unknown} */
      let payload;
      try {
        payload = await response.json();
      } catch {
        throw new ApiClientError(
          "INVALID_API_RESPONSE",
          "The server returned an invalid response.",
          {
            status: response.status,
            requestId: response.headers.get("X-Request-Id"),
          },
        );
      }

      if (!isApiEnvelope(payload)) {
        throw new ApiClientError(
          "INVALID_API_RESPONSE",
          "The server returned an invalid response.",
          {
            status: response.status,
            requestId: response.headers.get("X-Request-Id"),
          },
        );
      }

      if (!response.ok || payload.error !== null) {
        if (!payload.error) {
          throw new ApiClientError(
            "INVALID_API_RESPONSE",
            "The server returned an invalid response.",
            {
              status: response.status,
              requestId: payload.meta.requestId,
            },
          );
        }

        throw new ApiClientError(payload.error.code, payload.error.message, {
          status: response.status,
          requestId: payload.meta.requestId,
        });
      }

      return /** @type {T} */ (payload.data);
    },

    /**
     * @template T
     * @param {string} path
     * @param {unknown} body
     * @returns {Promise<T>}
     */
    post(path, body) {
      return this.request(path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
    },
  };
}

export const apiClient = createApiClient();
