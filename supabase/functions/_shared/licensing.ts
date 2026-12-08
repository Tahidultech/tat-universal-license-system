import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { assertAppCode } from "./http.ts";
import { calculateTokenExpiry } from "./token_policy.ts";

export async function hashDeviceId(androidId: string): Promise<string> {
  const secret = Deno.env.get("LICENSE_KEY_HASH_SECRET");
  if (!secret) throw new Error("SERVER_CONFIGURATION_ERROR");
  return await hmacHex(secret, androidId);
}

export async function hashLicenseKey(key: string): Promise<string> {
  const secret = Deno.env.get("LICENSE_KEY_HASH_SECRET");
  if (!secret) throw new Error("SERVER_CONFIGURATION_ERROR");
  return await hmacHex(secret, key.trim().toUpperCase());
}

async function hmacHex(secret: string, value: string): Promise<string> {
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    cryptoKey,
    new TextEncoder().encode(value),
  );
  return Array.from(new Uint8Array(signature), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function signLicenseToken(claims: Record<string, unknown>): Promise<string> {
  const encodedKey = Deno.env.get("LICENSE_TOKEN_PRIVATE_KEY");
  if (!encodedKey) throw new Error("SERVER_CONFIGURATION_ERROR");
  const keyBytes = Uint8Array.from(atob(encodedKey), (char) => char.charCodeAt(0));
  const privateKey = await crypto.subtle.importKey(
    "pkcs8",
    keyBytes,
    { name: "Ed25519" },
    false,
    ["sign"],
  );
  const header = base64Url(JSON.stringify({ alg: "EdDSA", typ: "JWT" }));
  const payload = base64Url(JSON.stringify(claims));
  const signingInput = `${header}.${payload}`;
  const signature = await crypto.subtle.sign(
    "Ed25519",
    privateKey,
    new TextEncoder().encode(signingInput),
  );
  return `${signingInput}.${base64UrlBytes(new Uint8Array(signature))}`;
}

function base64Url(value: string): string {
  return base64UrlBytes(new TextEncoder().encode(value));
}

function base64UrlBytes(value: Uint8Array): string {
  let binary = "";
  for (const byte of value) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

export async function issueLicenseToken(
  db: SupabaseClient,
  license: Record<string, unknown>,
  app: Record<string, unknown>,
): Promise<{ token: string; expiresAt: string }> {
  const now = new Date();
  const expiresAt = calculateTokenExpiry(
    now,
    typeof license.deactivate_at === "string" ? license.deactivate_at : null,
  );
  if (typeof license.device_public_key !== "string") {
    throw new Error("DEVICE_KEY_REQUIRED");
  }
  const publicKeyBytes = Uint8Array.from(
    atob(license.device_public_key),
    (char) => char.charCodeAt(0),
  );
  const keyDigest = new Uint8Array(await crypto.subtle.digest("SHA-256", publicKeyBytes));
  const { data: updated, error } = await db.from("app_licenses")
    .update({ last_verified_at: now.toISOString() })
    .eq("id", license.id)
    .eq("status", "APPROVED")
    .eq("is_active", true)
    .eq("binding_version", license.binding_version)
    .eq("device_public_key", license.device_public_key)
    .or(`deactivate_at.is.null,deactivate_at.gt.${now.toISOString()}`)
    .select("id")
    .maybeSingle();
  if (error) throw error;
  if (!updated) throw new Error("LICENSE_DEACTIVATED");

  const token = await signLicenseToken({
    iss: "tat-universal-license-system",
    iat: Math.floor(now.getTime() / 1000),
    exp: Math.floor(expiresAt.getTime() / 1000),
    app_code: license.app_code,
    license_id: license.id,
    device_uuid: license.device_uuid,
    binding_version: license.binding_version,
    device_key_fingerprint: base64UrlBytes(keyDigest),
    status: license.status,
    security_mode: app.security_mode,
    app_active: app.is_active,
  });
  return { token, expiresAt: expiresAt.toISOString() };
}

export async function findActiveApp(
  db: SupabaseClient,
  appCode: string,
): Promise<Record<string, unknown>> {
  assertAppCode(appCode);
  const { data, error } = await db.from("software_apps")
    .select("app_code,app_name,package_name,is_active,security_mode")
    .eq("app_code", appCode)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("APPLICATION_NOT_FOUND");
  if (!data.is_active) throw new Error("APPLICATION_DISABLED");
  return data;
}

