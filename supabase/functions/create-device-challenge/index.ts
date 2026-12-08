import {
  assertPackageName,
  assertUuid,
  readBody,
  requiredString,
  serviceClient,
  serve,
  throwIfError,
} from "../_shared/http.ts";
import { findActiveApp } from "../_shared/licensing.ts";
import { deviceProofMessage } from "../_shared/device_proof.ts";

serve(async (request) => {
  const body = await readBody(request);
  const appCode = requiredString(body, "app_code", 64);
  const packageName = requiredString(body, "package_name", 255);
  const deviceUuid = requiredString(body, "device_uuid", 64);
  const purpose = requiredString(body, "purpose", 32);
  assertPackageName(packageName);
  assertUuid(deviceUuid, "device_uuid");
  const db = serviceClient();
  const app = await findActiveApp(db, appCode);
  if (app.package_name !== packageName) throw new Error("APPLICATION_PACKAGE_MISMATCH");
  if (
    typeof app.security_mode !== "string" ||
    !["open", "request", "private"].includes(app.security_mode)
  ) throw new Error("INVALID_SECURITY_MODE");
  const expectedMode: Record<string, string> = {
    "open-registration": "open",
    "request-submit": "request",
    "request-status": "request",
    "license-verification": app.security_mode,
    "private-activation": "private",
  };
  if (expectedMode[purpose] !== app.security_mode) {
    throw new Error("SECURITY_MODE_MISMATCH");
  }

  const challengeId = crypto.randomUUID();
  const challengeBytes = crypto.getRandomValues(new Uint8Array(32));
  const challenge = base64Url(challengeBytes);
  const { error } = await db.rpc("create_device_challenge", {
    p_id: challengeId,
    p_app_code: appCode,
    p_device_uuid: deviceUuid,
    p_purpose: purpose,
    p_challenge: challenge,
  });
  throwIfError(error);
  return {
    challenge_id: challengeId,
    challenge,
    signing_payload: deviceProofMessage(
      challengeId,
      challenge,
      appCode,
      deviceUuid,
      purpose,
    ),
  };
});

function base64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}
