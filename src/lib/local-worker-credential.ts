import {
  createCipheriv,
  createDecipheriv,
  createHash,
  hkdfSync,
  randomBytes,
} from "node:crypto";

const CREDENTIAL_CONTEXT = "frameforge/local-worker-credential/v1";
const IV_LENGTH = 12;
const AUTH_TAG_LENGTH = 16;

export type EncryptedLocalWorkerToken = {
  ciphertext: Buffer;
  iv: Buffer;
  authTag: Buffer;
  fingerprint: string;
};

function getCredentialEncryptionKey(): Buffer {
  const masterSecret = process.env.NEON_AUTH_COOKIE_SECRET;
  if (!masterSecret || Buffer.byteLength(masterSecret, "utf8") < 32) {
    throw new Error("NEON_AUTH_COOKIE_SECRET must be configured with at least 32 bytes.");
  }

  return Buffer.from(
    hkdfSync(
      "sha256",
      Buffer.from(masterSecret, "utf8"),
      Buffer.from("frameforge-server-side-encryption-v1", "utf8"),
      Buffer.from(CREDENTIAL_CONTEXT, "utf8"),
      32,
    ),
  );
}

export function encryptLocalWorkerToken(token: string): EncryptedLocalWorkerToken {
  if (!/^[A-Za-z0-9_-]{32,256}$/.test(token)) {
    throw new Error("The local worker token has an invalid format.");
  }

  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv("aes-256-gcm", getCredentialEncryptionKey(), iv);
  const ciphertext = Buffer.concat([
    cipher.update(token, "utf8"),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();
  const fingerprint = createHash("sha256").update(token, "utf8").digest("hex").slice(0, 12);

  return { ciphertext, iv, authTag, fingerprint };
}

export function decryptLocalWorkerToken(input: {
  ciphertext: Buffer;
  iv: Buffer;
  authTag: Buffer;
}): string {
  if (
    !Buffer.isBuffer(input.ciphertext) ||
    !Buffer.isBuffer(input.iv) ||
    !Buffer.isBuffer(input.authTag) ||
    input.iv.length !== IV_LENGTH ||
    input.authTag.length !== AUTH_TAG_LENGTH ||
    input.ciphertext.length < 32
  ) {
    throw new Error("The stored local worker credential is invalid.");
  }

  const decipher = createDecipheriv("aes-256-gcm", getCredentialEncryptionKey(), input.iv);
  decipher.setAuthTag(input.authTag);
  const plaintext = Buffer.concat([
    decipher.update(input.ciphertext),
    decipher.final(),
  ]).toString("utf8");

  if (!/^[A-Za-z0-9_-]{32,256}$/.test(plaintext)) {
    throw new Error("The decrypted local worker credential is invalid.");
  }
  return plaintext;
}
