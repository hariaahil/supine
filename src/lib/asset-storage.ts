const encoder = new TextEncoder();

function hex(bytes: Uint8Array): string {
  return [...bytes].map((value) => value.toString(16).padStart(2, "0")).join("");
}

function base64(bytes: Uint8Array): string {
  let binary = "";
  for (const value of bytes) binary += String.fromCharCode(value);
  return btoa(binary);
}

function fromBase64(value: string): Uint8Array {
  return Uint8Array.from(atob(value), (character) => character.charCodeAt(0));
}

async function digest(value: string): Promise<string> {
  return hex(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value))));
}

async function hmac(key: BufferSource, value: string): Promise<Uint8Array> {
  const imported = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", imported, encoder.encode(value)));
}

function awsEncode(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*]/g, (character) =>
    `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

function awsDate(date: Date): { short: string; full: string } {
  const full = date.toISOString().replace(/[:-]|\\.\\d{3}/g, "");
  return { short: full.slice(0, 8), full };
}

export type S3Credentials = {
  endpoint: string;
  bucket: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
};

export async function presignS3(
  credentials: S3Credentials,
  method: "PUT" | "GET" | "HEAD" | "DELETE",
  objectKey: string,
  expiresSeconds = 900,
): Promise<string> {
  const endpoint = new URL(credentials.endpoint);
  if (endpoint.protocol !== "https:" || endpoint.username || endpoint.password || endpoint.search || endpoint.hash) {
    throw new Error("Storage endpoint must be an HTTPS URL without credentials, query or fragment.");
  }
  const host = endpoint.host;
  const prefix = endpoint.pathname.replace(/\\/+$/, "");
  const encodedKey = objectKey.split("/").map(awsEncode).join("/");
  const canonicalUri = `${prefix}/${awsEncode(credentials.bucket)}/${encodedKey}`;
  const { short, full } = awsDate(new Date());
  const region = credentials.region || "auto";
  const scope = `${short}/${region}/s3/aws4_request`;
  const query: Record<string, string> = {
    "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
    "X-Amz-Credential": `${credentials.accessKeyId}/${scope}`,
    "X-Amz-Date": full,
    "X-Amz-Expires": String(expiresSeconds),
    "X-Amz-SignedHeaders": "host",
  };
  const canonicalQuery = Object.entries(query)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${awsEncode(key)}=${awsEncode(value)}`)
    .join("&");
  const canonicalRequest = `${method}\\n${canonicalUri}\\n${canonicalQuery}\\nhost:${host}\\n\\nhost\\nUNSIGNED-PAYLOAD`;
  const stringToSign = `AWS4-HMAC-SHA256\\n${full}\\n${scope}\\n${await digest(canonicalRequest)}`;
  const dateKey = await hmac(encoder.encode(`AWS4${credentials.secretAccessKey}`), short);
  const regionKey = await hmac(dateKey, region);
  const serviceKey = await hmac(regionKey, "s3");
  const signingKey = await hmac(serviceKey, "aws4_request");
  const signature = hex(await hmac(signingKey, stringToSign));
  const url = new URL(`${endpoint.origin}${canonicalUri}`);
  url.search = `${canonicalQuery}&X-Amz-Signature=${signature}`;
  return url.toString();
}

export async function encryptSecret(secret: string): Promise<string> {
  const configured = process.env.FRAMEFORGE_STORAGE_ENCRYPTION_KEY;
  if (!configured) throw new Error("Set FRAMEFORGE_STORAGE_ENCRYPTION_KEY before saving cloud storage credentials.");
  const raw = /^[A-Za-z0-9+/]{43}=$/.test(configured) ? fromBase64(configured) : encoder.encode(configured);
  if (raw.byteLength !== 32) throw new Error("FRAMEFORGE_STORAGE_ENCRYPTION_KEY must be 32 UTF-8 bytes or a base64-encoded 32-byte key.");
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt"]);
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, encoder.encode(secret)));
  return `${base64(iv)}.${base64(ciphertext)}`;
}

export async function decryptSecret(value: string): Promise<string> {
  const configured = process.env.FRAMEFORGE_STORAGE_ENCRYPTION_KEY;
  if (!configured) throw new Error("Cloud storage encryption is not configured on the server.");
  const raw = /^[A-Za-z0-9+/]{43}=$/.test(configured) ? fromBase64(configured) : encoder.encode(configured);
  if (raw.byteLength !== 32) throw new Error("FRAMEFORGE_STORAGE_ENCRYPTION_KEY must be 32 bytes.");
  const [ivValue, cipherValue] = value.split(".");
  if (!ivValue || !cipherValue) throw new Error("Stored cloud storage credentials are invalid.");
  const key = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["decrypt"]);
  const plaintext = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromBase64(ivValue) }, key, fromBase64(cipherValue));
  return new TextDecoder().decode(plaintext);
}
