import { deviceProofMessage, verifyDeviceSignature } from "./device_proof.ts";

Deno.test("device proof signatures validate only for the bound challenge", async () => {
  const pair = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"],
  );
  const publicKey = new Uint8Array(await crypto.subtle.exportKey("spki", pair.publicKey));
  const message = deviceProofMessage(
    "10000000-0000-4000-8000-000000000001",
    "abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG",
    "TAT_REELS",
    "20000000-0000-4000-8000-000000000002",
    "license-verification",
  );
  const rawSignature = new Uint8Array(await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    pair.privateKey,
    new TextEncoder().encode(message),
  ));
  const derSignature = rawEcdsaToDer(rawSignature);

  if (!await verifyDeviceSignature(publicKey, message, derSignature)) {
    throw new Error("Valid device proof was rejected.");
  }
  if (await verifyDeviceSignature(publicKey, `${message}\nchanged`, derSignature)) {
    throw new Error("A modified device proof was accepted.");
  }
});

function rawEcdsaToDer(signature: Uint8Array): Uint8Array {
  const r = derInteger(signature.slice(0, 32));
  const s = derInteger(signature.slice(32));
  const content = new Uint8Array([0x02, r.length, ...r, 0x02, s.length, ...s]);
  return new Uint8Array([0x30, content.length, ...content]);
}

function derInteger(value: Uint8Array): Uint8Array {
  let start = 0;
  while (start < value.length - 1 && value[start] === 0) start++;
  const integer = value.slice(start);
  if (integer[0] & 0x80) {
    return new Uint8Array([0, ...integer]);
  }
  return integer;
}
