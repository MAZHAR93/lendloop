import { MAX_WEBHOOK_SKEW_MS } from "./constants";

const encoder = new TextEncoder();

function toHex(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let out = "";
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

export function timingSafeEqualStrings(a: string, b: string): boolean {
  const aBytes = encoder.encode(a);
  const bBytes = encoder.encode(b);
  if (aBytes.length !== bBytes.length) return false;
  let diff = 0;
  for (let i = 0; i < aBytes.length; i += 1) {
    diff |= aBytes[i] ^ bBytes[i];
  }
  return diff === 0;
}

export async function computeHmacSha256Hex(
  secret: string,
  payload: string
): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(payload)
  );
  return toHex(signature);
}

export function normalizeSignatureHeader(header: string | null): string | null {
  if (!header) return null;
  const trimmed = header.trim().toLowerCase();
  if (trimmed.startsWith("sha256=")) {
    return trimmed.slice("sha256=".length);
  }
  return trimmed || null;
}

export async function verifyWebhookSignature(args: {
  secret: string;
  rawBody: string;
  signatureHeader: string | null;
}): Promise<boolean> {
  const provided = normalizeSignatureHeader(args.signatureHeader);
  if (!provided || !/^[0-9a-f]{64}$/.test(provided)) {
    return false;
  }
  const expected = await computeHmacSha256Hex(args.secret, args.rawBody);
  return timingSafeEqualStrings(provided, expected);
}

export function isFreshTimestamp(isoTimestamp: unknown): boolean {
  if (typeof isoTimestamp !== "string") return false;
  const parsed = Date.parse(isoTimestamp);
  if (Number.isNaN(parsed)) return false;
  return Math.abs(Date.now() - parsed) <= MAX_WEBHOOK_SKEW_MS;
}
