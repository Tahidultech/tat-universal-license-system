import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

const P256_SPKI_PREFIX = "3059301306072a8648ce3d020106082a8648ce3d030107034200";

export function deviceProofMessage(
  challengeId: string,
  challenge: string,
  appCode: string,
  deviceUuid: string,
  purpose: string,
): string {
  return [
    "TAT_LICENSE_DEVICE_PROOF_V1",
    challengeId,
    challenge,
    appCode,
    deviceUuid,
    purpose,
  ].join("\n");
}

export async function assertDeviceProof(
  db: SupabaseClient,
  input: {
    appCode: string;
    deviceUuid: string;
    purpose: string;
    challengeId: unknown;
    challenge: unknown;
    devicePublicKey: unknown;
    deviceSignature: unknown;
  },
): Promise<string> {
  if (
    typeof input.challengeId !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
      .test(input.challengeId) ||
    typeof input.challenge !== "string" ||
    !/^[A-Za-z0-9_-]{40,50}$/.test(input.challenge) ||
    typeof input.devicePublicKey !== "string" ||
    typeof input.deviceSignature !== "string"
  ) {
    throw new Error("DEVICE_PROOF_REQUIRED");
  }

  const publicKeyBytes = decodeBase64(input.devicePublicKey);
  if (
    publicKeyBytes.length !== 91 ||
    toHex(publicKeyBytes.slice(0, 26)) !== P256_SPKI_PREFIX
  ) {
    throw new Error("DEVICE_PUBLIC_KEY_INVALID");
  }
  const message = deviceProofMessage(
    input.challengeId,
    input.challenge,
    input.appCode,
    input.deviceUuid,
    input.purpose,
  );
  const valid = await verifyDeviceSignature(
    publicKeyBytes,
    message,
    decodeBase64(input.deviceSignature),
  );
  if (!valid) throw new Error("DEVICE_PROOF_INVALID");

  const { data, error } = await db.rpc("consume_device_challenge", {
    p_id: input.challengeId,
    p_app_code: input.appCode,
    p_device_uuid: input.deviceUuid,
    p_purpose: input.purpose,
    p_challenge: input.challenge,
  });
  if (error) throw error;
  if (data !== true) throw new Error("DEVICE_CHALLENGE_INVALID");
  return input.devicePublicKey;
}

export async function verifyDeviceSignature(
  publicKeyBytes: Uint8Array,
  message: string,
  derSignature: Uint8Array,
): Promise<boolean> {
  if (
    publicKeyBytes.length !== 91 ||
    toHex(publicKeyBytes.slice(0, 26)) !== P256_SPKI_PREFIX
  ) return false;
  const publicKey = await crypto.subtle.importKey(
    "spki",
    asArrayBuffer(publicKeyBytes),
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["verify"],
  );
  return await crypto.subtle.verify(
    { name: "ECDSA", hash: "SHA-256" },
    publicKey,
    asArrayBuffer(derEcdsaToRaw(derSignature)),
    asArrayBuffer(new TextEncoder().encode(message)),
  );
}

function asArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const buffer = new ArrayBuffer(bytes.length);
  new Uint8Array(buffer).set(bytes);
  return buffer;
}

function decodeBase64(value: string): Uint8Array {
  if (value.length > 2048 || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) {
    throw new Error("DEVICE_PROOF_INVALID");
  }
  try {
    return Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
  } catch {
    throw new Error("DEVICE_PROOF_INVALID");
  }
}

function derEcdsaToRaw(der: Uint8Array): Uint8Array {
  if (der.length < 8 || der[0] !== 0x30) throw new Error("DEVICE_PROOF_INVALID");
  let offset = 1;
  const sequenceLength = der[offset++];
  if (sequenceLength !== der.length - 2 || der[offset++] !== 0x02) {
    throw new Error("DEVICE_PROOF_INVALID");
  }
  const rLength = der[offset++];
  const r = der.slice(offset, offset + rLength);
  offset += rLength;
  if (der[offset++] !== 0x02) throw new Error("DEVICE_PROOF_INVALID");
  const sLength = der[offset++];
  const s = der.slice(offset, offset + sLength);
  offset += sLength;
  if (offset !== der.length) throw new Error("DEVICE_PROOF_INVALID");
  return new Uint8Array([...integerTo32Bytes(r), ...integerTo32Bytes(s)]);
}

function integerTo32Bytes(value: Uint8Array): Uint8Array {
  let start = 0;
  while (start < value.length - 1 && value[start] === 0) start++;
  const integer = value.slice(start);
  if (integer.length > 32) throw new Error("DEVICE_PROOF_INVALID");
  const output = new Uint8Array(32);
  output.set(integer, 32 - integer.length);
  return output;
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}
