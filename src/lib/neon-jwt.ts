import { createRemoteJWKSet, jwtVerify } from "jose";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

let remoteJwks: ReturnType<typeof createRemoteJWKSet> | undefined;

function getAuthConfig() {
  const baseUrl = process.env.NEON_AUTH_BASE_URL ?? process.env.NEXT_PUBLIC_NEON_AUTH_BASE_URL;
  if (!baseUrl) {
    throw new Error("NEON_AUTH_BASE_URL is not configured.");
  }

  const normalizedBaseUrl = baseUrl.replace(/\/$/, "");
  const issuer = new URL(normalizedBaseUrl).origin;
  const jwksUrl =
    process.env.NEON_AUTH_JWKS_URL ??
    `${normalizedBaseUrl}/.well-known/jwks.json`;

  return { issuer, jwksUrl };
}

export async function requireNeonUser(request: Request): Promise<string> {
  const authorization = request.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(authorization);
  if (!match) {
    throw new Error("UNAUTHORIZED");
  }

  const { issuer, jwksUrl } = getAuthConfig();
  remoteJwks ??= createRemoteJWKSet(new URL(jwksUrl));

  try {
    const { payload } = await jwtVerify(match[1], remoteJwks, {
      algorithms: ["EdDSA"],
      issuer,
      audience: issuer,
    });

    if (typeof payload.sub !== "string" || !UUID_PATTERN.test(payload.sub)) {
      throw new Error("Invalid token subject.");
    }

    return payload.sub;
  } catch {
    throw new Error("UNAUTHORIZED");
  }
}
