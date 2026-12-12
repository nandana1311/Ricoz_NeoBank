export function resolveProxyTarget(
  env?: Record<string, string | undefined>,
): string;

export function buildUpstreamUrl(
  requestUrlString: string,
  targetBaseUrl: string,
): URL;

export function sanitizeSetCookieForSameOrigin(cookieHeader: string): string;

export function buildUpstreamHeaders(incomingHeaders: Headers): Headers;

export function buildProxyResponseHeaders(upstreamHeaders: Headers): Headers;

export function proxyApiRequest(
  request: Request,
  options?: {
    targetBaseUrl?: string;
    fetchImpl?: typeof fetch;
    env?: Record<string, string | undefined>;
  },
): Promise<Response>;
