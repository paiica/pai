import { createCipheriv, createDecipheriv, randomBytes } from "crypto";

// Field-level encryption for the sensitive site_settings values (Stripe,
// Resend, S3, AI provider keys) — see SiteSettingsService's
// SENSITIVE_SETTING_KEYS. Encrypted values are stored with a version
// prefix ("enc:v1:") so decrypt() can distinguish them from the plaintext
// legacy rows that predate this change and pass those through unchanged,
// rather than requiring a single coordinated cutover moment where every
// row must already be migrated before the new code can read anything.
const PREFIX = "enc:v1:";
const ALGORITHM = "aes-256-gcm";

// If SETTINGS_ENCRYPTION_KEY isn't set (e.g. local dev), encryption is
// simply skipped — upsert() stores plaintext (no prefix) and decrypt()
// passes everything through unchanged, so environments without the key
// configured behave exactly as they did before this capability existed.
function getKey(): Buffer | null {
  const raw = process.env.SETTINGS_ENCRYPTION_KEY;
  if (!raw) return null;
  const key = Buffer.from(raw, "base64");
  if (key.length !== 32) {
    throw new Error("SETTINGS_ENCRYPTION_KEY must decode to exactly 32 bytes (base64-encoded AES-256 key)");
  }
  return key;
}

export function encryptSettingValue(value: string): string {
  const key = getKey();
  if (!key) return value;
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const ciphertext = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  // iv.authTag.ciphertext, each base64 — concatenated with "." since none
  // of the three segments can themselves contain an unescaped "."
  return PREFIX + [iv, authTag, ciphertext].map((b) => b.toString("base64")).join(".");
}

export function decryptSettingValue(value: string): string {
  if (!value.startsWith(PREFIX)) return value; // legacy plaintext row, or encryption disabled
  const key = getKey();
  if (!key) {
    // Encrypted rows exist but no key is configured to read them — fail
    // loudly rather than silently handing back ciphertext to a caller
    // that will then try to use it as a real Stripe/Resend/S3 credential.
    throw new Error("Encountered an encrypted site_setting value but SETTINGS_ENCRYPTION_KEY is not configured");
  }
  const [ivB64, authTagB64, ciphertextB64] = value.slice(PREFIX.length).split(".");
  const iv = Buffer.from(ivB64, "base64");
  const authTag = Buffer.from(authTagB64, "base64");
  const ciphertext = Buffer.from(ciphertextB64, "base64");
  const decipher = createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(authTag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
}
