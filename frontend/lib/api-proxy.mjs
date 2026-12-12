const DEFAULT_BACKEND_URL = "http://localhost:5000";
const ALLOWED_METHODS = new Set([
  "GET",
  "HEAD",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "OPTIONS",
]);
const BODYLESS_METHODS = new Set(["GET", "HEAD"]);
const NULL_BODY_STATUSES = new Set([101, 204, 205, 304]);
const FORWARDED_REQUEST_HEADERS = [
  "accept",
  "accept-language",
  "content-type",
  "cookie",
  "origin",
  "referer",
  "user-agent",
  "x-csrf-token",
  "x-request-id",
];
const STRIPPED_RESPONSE_HEADERS = new Set([
  "connection",
  "content-encoding",
  "content-length",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "set-cookie",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
]);

function jsonProxyError(status, code, message, requestId) {
  return new Response(
    JSON.stringify({
      data: null,
      meta: { requestId },
      error: { code, message },
    }),
    {
      status,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
        ...(requestId ? { "X-Request-Id": requestId } : {}),
      },
    },
  );
}

/**
 * Resolves and validates the upstream backend origin for the server-side proxy.
 * @param {Record<string, string | undefined>} [env]
 * @returns {string}
 */
export function resolveProxyTarget(env = process.env) {
  const candidate =
    env.API_PROXY_TARGET ||
    env.BACKEND_API_URL ||
    env.NEXT_PUBLIC_API_BASE_URL ||
    DEFAULT_BACKEND_URL;

  if (typeof candidate !== "string" || candidate.trim().length === 0) {
    throw new TypeError("A backend proxy target URL is required.");
  }

  let parsed;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new TypeError("The backend proxy target URL must be valid.");
  }

  if (
    (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
    parsed.search ||
    parsed.hash
  ) {
    throw new TypeError(
      "The backend proxy target URL must use HTTP(S) without query or hash.",
    );
  }

  parsed.pathname = parsed.pathname.replace(/\/+$/, "");
  return parsed.toString().replace(/\/+$/, "");
}

function extractRawPathname(requestUrlString) {
  const schemeSeparator = requestUrlString.indexOf("://");
  if (schemeSeparator < 0) {
    throw new TypeError("Request URL must be absolute.");
  }
  const slashIndex = requestUrlString.indexOf("/", schemeSeparator + 3);
  if (slashIndex < 0) {
    return "/";
  }
  return requestUrlString.slice(slashIndex).split(/[?#]/, 1)[0];
}

/**
 * Builds and validates the upstream `/api/v1/*` URL, blocking traversal or loop targets.
 * @param {string} requestUrlString
 * @param {string} targetBaseUrl
 * @returns {URL}
 */
export function buildUpstreamUrl(requestUrlString, targetBaseUrl) {
  const rawPathname = extractRawPathname(requestUrlString);
  const requestUrl = new URL(requestUrlString);
  const targetBase = new URL(targetBaseUrl);

  if (targetBase.origin === requestUrl.origin) {
    throw new RangeError("Proxy target origin must differ from frontend origin.");
  }

  if (!rawPathname.startsWith("/api/v1/") || rawPathname === "/api/v1/") {
    throw new TypeError("Proxy path must start with /api/v1/.");
  }

  const suffix = rawPathname.slice("/api/v1/".length);
  if (
    suffix.length === 0 ||
    suffix.includes("\\") ||
    suffix.includes("//") ||
    suffix.includes("://") ||
    suffix.includes("@")
  ) {
    throw new TypeError("Proxy path contains disallowed characters.");
  }

  const segments = suffix.split("/");
  if (
    segments.some((segment) => {
      let decoded;
      try {
        decoded = decodeURIComponent(segment);
      } catch {
        return true;
      }
      return (
        segment === "." ||
        segment === ".." ||
        decoded === "." ||
        decoded === ".." ||
        decoded.includes("/") ||
        decoded.includes("\\")
      );
    })
  ) {
    throw new TypeError("Proxy path contains disallowed path segments.");
  }

  const pathname = requestUrl.pathname;
  if (!pathname.startsWith("/api/v1/") || pathname === "/api/v1/") {
    throw new TypeError("Proxy path must start with /api/v1/.");
  }

  const basePath = targetBase.pathname.replace(/\/+$/, "");
  const upstreamUrl = new URL(
    `${basePath}${pathname}${requestUrl.search}`,
    targetBase.origin,
  );
  if (
    upstreamUrl.origin !== targetBase.origin ||
    !upstreamUrl.pathname.startsWith(`${basePath}/api/v1/`)
  ) {
    throw new TypeError("Resolved upstream URL escaped the allowed target.");
  }

  return upstreamUrl;
}

/**
 * Normalizes an upstream Set-Cookie header so it stays host-only on the frontend origin.
 * Preserves HttpOnly, Secure, Path, SameSite, Max-Age, and Expires without exposing values.
 * @param {string} cookieHeader
 * @returns {string}
 */
export function sanitizeSetCookieForSameOrigin(cookieHeader) {
  const parts = cookieHeader
    .split(";")
    .map((part) => part.trim())
    .filter(Boolean);

  if (parts.length === 0) {
    return cookieHeader;
  }

  const [nameValue, ...attributes] = parts;
  const filteredAttributes = attributes.filter(
    (attr) => !/^domain=/i.test(attr),
  );
  return [nameValue, ...filteredAttributes].join("; ");
}

/**
 * Selects safe request headers to forward to the upstream API.
 * @param {Headers} incomingHeaders
 * @returns {Headers}
 */
export function buildUpstreamHeaders(incomingHeaders) {
  const headers = new Headers();
  for (const name of FORWARDED_REQUEST_HEADERS) {
    const value = incomingHeaders.get(name);
    if (value !== null) {
      headers.set(name, value);
    }
  }
  return headers;
}

/**
 * Copies safe response headers and preserves multiple Set-Cookie headers.
 * @param {Headers} upstreamHeaders
 * @returns {Headers}
 */
export function buildProxyResponseHeaders(upstreamHeaders) {
  const headers = new Headers();

  upstreamHeaders.forEach((value, key) => {
    if (!STRIPPED_RESPONSE_HEADERS.has(key.toLowerCase())) {
      headers.append(key, value);
    }
  });

  if (!headers.has("cache-control")) {
    headers.set("cache-control", "no-store");
  }

  const setCookies =
    typeof upstreamHeaders.getSetCookie === "function"
      ? upstreamHeaders.getSetCookie()
      : [];
  for (const cookieHeader of setCookies) {
    headers.append("set-cookie", sanitizeSetCookieForSameOrigin(cookieHeader));
  }

  return headers;
}

/**
 * Proxies an incoming `/api/v1/*` request to the configured Render backend.
 * @param {Request} request
 * @param {{
 *   targetBaseUrl?: string,
 *   fetchImpl?: typeof fetch,
 *   env?: Record<string, string | undefined>
 * }} [options]
 * @returns {Promise<Response>}
 */
export async function proxyApiRequest(
  request,
  {
    targetBaseUrl,
    fetchImpl = globalThis.fetch,
    env = process.env,
  } = {},
) {
  const requestId = request.headers.get("x-request-id") || crypto.randomUUID();
  const method = (request.method || "GET").toUpperCase();

  if (!ALLOWED_METHODS.has(method)) {
    return jsonProxyError(
      405,
      "METHOD_NOT_ALLOWED",
      "HTTP method is not allowed.",
      requestId,
    );
  }

  let resolvedTarget;
  try {
    resolvedTarget = targetBaseUrl ?? resolveProxyTarget(env);
  } catch {
    return jsonProxyError(
      502,
      "API_PROXY_MISCONFIGURED",
      "API proxy configuration is invalid.",
      requestId,
    );
  }

  let upstreamUrl;
  try {
    upstreamUrl = buildUpstreamUrl(request.url, resolvedTarget);
  } catch (error) {
    if (error instanceof RangeError) {
      return jsonProxyError(
        502,
        "API_PROXY_MISCONFIGURED",
        "API proxy configuration is invalid.",
        requestId,
      );
    }
    return jsonProxyError(
      400,
      "INVALID_API_REQUEST",
      "The API request path is invalid.",
      requestId,
    );
  }

  const upstreamHeaders = buildUpstreamHeaders(request.headers);
  if (!upstreamHeaders.has("x-request-id")) {
    upstreamHeaders.set("x-request-id", requestId);
  }

  let body;
  if (!BODYLESS_METHODS.has(method)) {
    const buffer = await request.arrayBuffer();
    if (buffer.byteLength > 0) {
      body = buffer;
    }
  }

  let upstreamResponse;
  try {
    upstreamResponse = await fetchImpl(upstreamUrl, {
      method,
      headers: upstreamHeaders,
      ...(body !== undefined ? { body } : {}),
      redirect: "manual",
    });
  } catch {
    return jsonProxyError(
      502,
      "UPSTREAM_UNAVAILABLE",
      "The backend service is temporarily unavailable.",
      requestId,
    );
  }

  const responseHeaders = buildProxyResponseHeaders(upstreamResponse.headers);
  const omitBody = method === "HEAD" || NULL_BODY_STATUSES.has(upstreamResponse.status);

  return new Response(omitBody ? null : upstreamResponse.body, {
    status: upstreamResponse.status,
    headers: responseHeaders,
  });
}
