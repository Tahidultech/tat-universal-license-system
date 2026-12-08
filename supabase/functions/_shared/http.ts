import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";

export type Json = Record<string, unknown>;
export type Handler = (request: Request) => Promise<unknown>;
export type AdminContext = { db: SupabaseClient; userId: string; role: string };

const allowedHeaders = "authorization, x-client-info, apikey, content-type";
const routeLimits: Record<string, { requests: number; seconds: number }> = {
  "activate-private-license": { requests: 5, seconds: 60 },
  "register-open-device": { requests: 20, seconds: 60 },
  "submit-license-request": { requests: 8, seconds: 60 },
  "verify-license": { requests: 30, seconds: 60 },
  "check-request-status": { requests: 20, seconds: 60 },
  "create-device-challenge": { requests: 40, seconds: 60 },
};

export function serve(handler: Handler): void {
  Deno.serve(async (request) => {
    const origin = request.headers.get("Origin");
    const cors = corsHeaders(origin);
    if (cors === null) {
      return response({ error: "CORS_ORIGIN_DENIED" }, 403);
    }
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: cors });
    }
    if (request.method !== "POST") {
      return response({ error: "METHOD_NOT_ALLOWED" }, 405, cors);
    }

    try {
      if (!await withinRateLimit(request)) {
        return response(
          { error: "RATE_LIMIT_EXCEEDED" },
          429,
          { ...cors, "Retry-After": "60" },
        );
      }
      const result = await handler(request);
      return response({ data: result }, 200, cors);
    } catch (error) {
      const message = error instanceof Error ? error.message : "INTERNAL_ERROR";
      const clientError = message.startsWith("INVALID_") ||
        message.startsWith("APPLICATION_") ||
        message.startsWith("SECURITY_MODE_") ||
        message.startsWith("LICENSE_") ||
        message.startsWith("REQUEST_") ||
        message.startsWith("DEVICE_") ||
        message === "ADMIN_REQUIRED" ||
        message === "UNAUTHORIZED" ||
        message === "NOT_FOUND";
      console.error("Edge function request failed", message);
      return response(
        { error: clientError ? message : "INTERNAL_ERROR" },
        message === "UNAUTHORIZED" ? 401 :
          message === "ADMIN_REQUIRED" || message === "DEVICE_BINDING_MISMATCH" ? 403 :
          clientError ? 400 : 500,
        cors,
      );
    }
  });
}

function corsHeaders(origin: string | null): Record<string, string> | null {
  return resolveCorsHeaders(origin, Deno.env.get("CORS_ALLOWED_ORIGINS") ?? null);
}

export function resolveCorsHeaders(
  origin: string | null,
  configured: string | null,
): Record<string, string> | null {
  const headers: Record<string, string> = { Vary: "Origin" };
  if (!origin) return headers;
  if (!configured) return null;
  const origins = configured.split(",").map((value) => value.trim()).filter(Boolean);
  if (
    origins.includes("*") ||
    origins.some((value) => !isAllowedOriginValue(value)) ||
    !origins.includes(origin)
  ) return null;
  headers["Access-Control-Allow-Origin"] = origin;
  headers["Access-Control-Allow-Headers"] = allowedHeaders;
  headers["Access-Control-Allow-Methods"] = "POST, OPTIONS";
  headers["Access-Control-Max-Age"] = "600";
  return headers;
}

function isAllowedOriginValue(value: string): boolean {
  try {
    const url = new URL(value);
    return url.origin === value &&
      (url.protocol === "https:" ||
        (url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)));
  } catch {
    return false;
  }
}

async function withinRateLimit(request: Request): Promise<boolean> {
  const url = new URL(request.url);
  const route = url.pathname.split("/").filter(Boolean).pop() ?? "unknown";
  const limit = routeLimits[route] ?? { requests: 120, seconds: 60 };
  const identity = (request.headers.get("cf-connecting-ip") ??
    request.headers.get("x-forwarded-for")?.split(",").pop()?.trim() ??
    "unknown").slice(0, 128);
  const bearer = request.headers.get("Authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  const isAdminRoute = route.startsWith("admin-");
  const isUserToken = isAdminRoute && bearer && bearer !== request.headers.get("apikey");
  const scopeIdentity = isUserToken
    ? `auth:${bearer}:ip:${identity}`
    : `ip:${identity}`;
  const secret = Deno.env.get("LICENSE_KEY_HASH_SECRET");
  if (!secret) throw new Error("SERVER_CONFIGURATION_ERROR");
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const digest = new Uint8Array(await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(`rate-limit:${route}:${scopeIdentity}`),
  ));
  const bucketKey = Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
  const { data, error } = await serviceClient().rpc("consume_edge_rate_limit", {
    p_bucket_key: bucketKey,
    p_max_requests: limit.requests,
    p_window_seconds: limit.seconds,
  });
  if (error) throw error;
  return data === true;
}

function response(body: Json, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...headers, "Content-Type": "application/json; charset=utf-8" },
  });
}

export async function readBody(request: Request): Promise<Json> {
  const contentLength = Number(request.headers.get("Content-Length") ?? 0);
  if (contentLength > 64 * 1024) throw new Error("INVALID_BODY");
  let text: string;
  try {
    text = await request.text();
  } catch {
    throw new Error("INVALID_JSON");
  }
  if (new TextEncoder().encode(text).byteLength > 64 * 1024) {
    throw new Error("INVALID_BODY");
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error("INVALID_JSON");
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("INVALID_BODY");
  }
  return value as Json;
}

export function requiredString(
  body: Json,
  key: string,
  maxLength = 256,
): string {
  const value = body[key];
  if (typeof value !== "string" || value.trim().length === 0 || value.length > maxLength) {
    throw new Error(`INVALID_${key.toUpperCase()}`);
  }
  return value.trim();
}

export function optionalString(
  body: Json,
  key: string,
  maxLength = 256,
): string | null {
  const value = body[key];
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string" || value.length > maxLength) {
    throw new Error(`INVALID_${key.toUpperCase()}`);
  }
  return value.trim();
}

export function validEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

export function serviceClient(): SupabaseClient {
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) throw new Error("SERVER_CONFIGURATION_ERROR");
  return createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

export async function requireAdmin(request: Request): Promise<AdminContext> {
  const authorization = request.headers.get("Authorization");
  const token = authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) throw new Error("UNAUTHORIZED");
  const db = serviceClient();
  const { data: userData, error: userError } = await db.auth.getUser(token);
  if (userError || !userData.user) throw new Error("UNAUTHORIZED");

  const { data: profile, error } = await db
    .from("admin_profiles")
    .select("role")
    .eq("id", userData.user.id)
    .maybeSingle();
  if (error) throw error;
  if (!profile || !["admin", "operator", "viewer"].includes(profile.role)) {
    throw new Error("ADMIN_REQUIRED");
  }
  return { db, userId: userData.user.id, role: profile.role };
}

export function requireRole(context: AdminContext, roles: string[]): void {
  if (!roleAllowed(context.role, roles)) throw new Error("ADMIN_REQUIRED");
}

export function roleAllowed(role: string, roles: readonly string[]): boolean {
  return roles.includes(role);
}

export function assertEmail(value: string): void {
  if (!validEmail(value)) throw new Error("INVALID_EMAIL");
}

export function assertAppCode(value: string): void {
  if (!/^[A-Z0-9][A-Z0-9_-]{1,63}$/.test(value)) {
    throw new Error("INVALID_APP_CODE");
  }
}

export function assertPackageName(value: string): void {
  if (!/^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)+$/.test(value)) {
    throw new Error("INVALID_PACKAGE_NAME");
  }
}

export function assertUuid(value: string, field: string): void {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) {
    throw new Error(`INVALID_${field.toUpperCase()}`);
  }
}

export function throwIfError(error: { message: string } | null): void {
  if (error) throw new Error(error.message);
}

export function requireRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("INVALID_SERVER_RESPONSE");
  }
  return value as Record<string, unknown>;
}
