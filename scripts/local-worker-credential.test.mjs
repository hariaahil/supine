import assert from "node:assert/strict";
import test from "node:test";

process.env.FRAMEFORGE_CREDENTIAL_ENCRYPTION_KEY = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=";

const {
  encryptLocalWorkerToken,
  decryptLocalWorkerToken,
} = await import("../src/lib/local-worker-credential.ts");

const sampleToken = "abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG";

test("local worker token encrypts and decrypts with AES-256-GCM", () => {
  const encrypted = encryptLocalWorkerToken(sampleToken);
  assert.notEqual(encrypted.ciphertext.toString("utf8"), sampleToken);
  assert.equal(encrypted.iv.length, 12);
  assert.equal(encrypted.authTag.length, 16);
  assert.match(encrypted.fingerprint, /^[a-f0-9]{12}$/);
  assert.equal(
    decryptLocalWorkerToken({
      ciphertext: encrypted.ciphertext,
      iv: encrypted.iv,
      authTag: encrypted.authTag,
    }),
    sampleToken,
  );
});

test("tampered ciphertext or authentication tag is rejected", () => {
  const encrypted = encryptLocalWorkerToken(sampleToken);
  const tamperedTag = Buffer.from(encrypted.authTag);
  tamperedTag[0] ^= 0xff;
  assert.throws(() => decryptLocalWorkerToken({
    ciphertext: encrypted.ciphertext,
    iv: encrypted.iv,
    authTag: tamperedTag,
  }));
});

test("invalid worker token formats are rejected before encryption", () => {
  assert.throws(() => encryptLocalWorkerToken("too-short"));
  assert.throws(() => encryptLocalWorkerToken("token.with.dots.and.invalid.characters!!!"));
});

test("credentials cannot be decrypted with a different server master secret", () => {
  const encrypted = encryptLocalWorkerToken(sampleToken);
  process.env.FRAMEFORGE_CREDENTIAL_ENCRYPTION_KEY = "AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQE=";
  assert.throws(() => decryptLocalWorkerToken({
    ciphertext: encrypted.ciphertext,
    iv: encrypted.iv,
    authTag: encrypted.authTag,
  }));
});
