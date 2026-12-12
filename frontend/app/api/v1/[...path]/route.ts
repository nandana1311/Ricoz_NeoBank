import { proxyApiRequest } from "@/lib/api-proxy.mjs";

async function handle(request: Request): Promise<Response> {
  return proxyApiRequest(request);
}

export const GET = handle;
export const HEAD = handle;
export const POST = handle;
export const PUT = handle;
export const PATCH = handle;
export const DELETE = handle;
export const OPTIONS = handle;
