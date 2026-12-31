import { NextResponse } from "next/server";
import { getFrameForgePool } from "@/lib/neon-db";
import { requireNeonUser } from "@/lib/neon-jwt";
import { decryptSecret, encryptSecret, presignS3, type S3Credentials } from "@/lib/asset-storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type StorageRow = {
  provider: "r2" | "s3";
  endpoint: string;
  bucket: string;
  region: string;
  access_key_id: string;
  encrypted_secret: string;
};

function error(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status, headers: { "Cache-Control": "no-store" } });
}

async function getStorage(userId: string): Promise<{ row: StorageRow; credentials: S3Credentials } | null> {
  const result = await getFrameForgePool().query<StorageRow>(
    `SELECT provider, endpoint, bucket, region, access_key_id, encrypted_secret
     FROM frameforge.asset_storage_connections WHERE user_id = $1::uuid`,
    [userId],
  );
  const row = result.rows[0];
  if (!row) return null;
  return {
    row,
    credentials: {
      endpoint: row.endpoint,
      bucket: row.bucket,
      region: row.region,
      accessKeyId: row.access_key_id,
      secretAccessKey: await decryptSecret(row.encrypted_secret),
    },
  };
}

export async function GET(request: Request) {
  let userId: string;
  try { userId = await requireNeonUser(request); } catch { return error("Sign in to manage your assets.", 401); }

  try {
    const [storage, assets] = await Promise.all([
      getFrameForgePool().query<Pick<StorageRow, "provider" | "endpoint" | "bucket" | "region" | "access_key_id">>(
        `SELECT provider, endpoint, bucket, region, access_key_id
         FROM frameforge.asset_storage_connections WHERE user_id = $1::uuid`,
        [userId],
      ),
      getFrameForgePool().query(
        `SELECT id, provider, filename, content_type AS "contentType",
                size_bytes::text AS "sizeBytes", created_at AS "createdAt"
         FROM frameforge.assets WHERE user_id = $1::uuid
         ORDER BY created_at DESC LIMIT 200`,
        [userId],
      ),
    ]);
    const connection = storage.rows[0];
    return NextResponse.json({
      connection: connection ? {
        provider: connection.provider,
        endpoint: connection.endpoint,
        bucket: connection.bucket,
        region: connection.region,
        accessKeyId: connection.access_key_id,
        connected: true,
      } : null,
      assets: assets.rows,
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (cause) {
    console.error("FrameForge asset listing failed:", cause instanceof Error ? cause.message : "unknown error");
    return error("Asset storage is not ready. Apply database migration 0004_asset_storage.sql and configure the server encryption key.", 503);
  }
}

export async function POST(request: Request) {
  let userId: string;
  try { userId = await requireNeonUser(request); } catch { return error("Sign in to manage your assets.", 401); }

  let body: Record<string, unknown>;
  try {
    const value: unknown = await request.json();
    if (!value || typeof value !== "object" || Array.isArray(value)) return error("Invalid request body.");
    body = value as Record<string, unknown>;
  } catch { return error("Request body must be valid JSON."); }

  try {
    if (body.action === "save-connection") {
      const provider = body.provider === "r2" ? "r2" : body.provider === "s3" ? "s3" : null;
      const endpoint = typeof body.endpoint === "string" ? body.endpoint.trim() : "";
      const bucket = typeof body.bucket === "string" ? body.bucket.trim() : "";
      const region = typeof body.region === "string" ? body.region.trim() : "auto";
      const accessKeyId = typeof body.accessKeyId === "string" ? body.accessKeyId.trim() : "";
      const secretAccessKey = typeof body.secretAccessKey === "string" ? body.secretAccessKey : "";
      if (!provider || !bucket || bucket.length > 255 || !accessKeyId || accessKeyId.length > 255 || !secretAccessKey || secretAccessKey.length > 512) {
        return error("Choose a storage provider and enter a bucket, access key ID and secret access key.");
      }
      let parsed: URL;
      try { parsed = new URL(endpoint); } catch { return error("Enter a valid HTTPS S3 endpoint URL."); }
      if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.search || parsed.hash) {
        return error("Storage endpoint must use HTTPS and must not contain credentials, query parameters or a fragment.");
      }
      if (parsed.pathname !== "/" && parsed.pathname !== "") return error("Enter the endpoint origin only, without a bucket or object path.");
      const encryptedSecret = await encryptSecret(secretAccessKey);
      await getFrameForgePool().query(
        `INSERT INTO frameforge.asset_storage_connections
          (user_id, provider, endpoint, bucket, region, access_key_id, encrypted_secret)
         VALUES ($1::uuid, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (user_id) DO UPDATE SET
          provider = EXCLUDED.provider, endpoint = EXCLUDED.endpoint, bucket = EXCLUDED.bucket,
          region = EXCLUDED.region, access_key_id = EXCLUDED.access_key_id,
          encrypted_secret = EXCLUDED.encrypted_secret, updated_at = now()`,
        [userId, provider, parsed.origin, bucket, region || "auto", accessKeyId, encryptedSecret],
      );
      return NextResponse.json({ ok: true, message: "Cloud storage connection saved. Credentials are encrypted server-side." }, { headers: { "Cache-Control": "no-store" } });
    }

    const stored = await getStorage(userId);
    if (!stored) return error("Connect Cloudflare R2 or S3-compatible storage first.", 409);

    if (body.action === "presign-upload") {
      const filename = typeof body.filename === "string" ? body.filename.trim() : "";
      const contentType = typeof body.contentType === "string" ? body.contentType.slice(0, 160) : "application/octet-stream";
      const size = Number(body.size);
      if (!filename || filename.length > 255 || !Number.isSafeInteger(size) || size <= 0 || size > 5 * 1024 * 1024 * 1024) {
        return error("Choose a file smaller than 5 GB.");
      }
      const safeName = filename.replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 120) || "asset";
      const objectKey = `users/${userId}/${crypto.randomUUID()}-${safeName}`;
      const uploadUrl = await presignS3(stored.credentials, "PUT", objectKey, 900);
      return NextResponse.json({ uploadUrl, objectKey, method: "PUT", expiresIn: 900 }, { headers: { "Cache-Control": "no-store" } });
    }

    if (body.action === "complete-upload") {
      const objectKey = typeof body.objectKey === "string" ? body.objectKey : "";
      const filename = typeof body.filename === "string" ? body.filename.trim() : "";
      const contentType = typeof body.contentType === "string" ? body.contentType.slice(0, 160) : "application/octet-stream";
      if (!objectKey.startsWith(`users/${userId}/`) || !filename || filename.length > 255) return error("Invalid asset upload reference.");
      const headUrl = await presignS3(stored.credentials, "HEAD", objectKey, 300);
      const head = await fetch(headUrl, { method: "HEAD", redirect: "error", signal: AbortSignal.timeout(15_000) });
      if (!head.ok) return error("The uploaded object could not be verified in your bucket.", 422);
      const sizeBytes = Number(head.headers.get("content-length") ?? 0);
      if (!Number.isSafeInteger(sizeBytes) || sizeBytes <= 0) return error("The uploaded object has no valid content length.", 422);
      const actualType = head.headers.get("content-type") ?? contentType;
      const inserted = await getFrameForgePool().query(
        `INSERT INTO frameforge.assets (user_id, provider, object_key, filename, content_type, size_bytes)
         VALUES ($1::uuid, $2, $3, $4, $5, $6)
         RETURNING id, filename, content_type AS "contentType", size_bytes::text AS "sizeBytes", created_at AS "createdAt"`,
        [userId, stored.row.provider, objectKey, filename, actualType, sizeBytes],
      );
      return NextResponse.json({ asset: inserted.rows[0] }, { headers: { "Cache-Control": "no-store" } });
    }

    if (body.action === "download") {
      const assetId = typeof body.assetId === "string" ? body.assetId : "";
      const result = await getFrameForgePool().query<{ object_key: string }>(
        "SELECT object_key FROM frameforge.assets WHERE id = $1::uuid AND user_id = $2::uuid",
        [assetId, userId],
      );
      const asset = result.rows[0];
      if (!asset) return error("Asset not found.", 404);
      const url = await presignS3(stored.credentials, "GET", asset.object_key, 300);
      return NextResponse.json({ url, expiresIn: 300 }, { headers: { "Cache-Control": "no-store" } });
    }

    if (body.action === "delete") {
      const assetId = typeof body.assetId === "string" ? body.assetId : "";
      const result = await getFrameForgePool().query<{ object_key: string }>(
        "SELECT object_key FROM frameforge.assets WHERE id = $1::uuid AND user_id = $2::uuid",
        [assetId, userId],
      );
      const asset = result.rows[0];
      if (!asset) return error("Asset not found.", 404);
      const url = await presignS3(stored.credentials, "DELETE", asset.object_key, 300);
      const removed = await fetch(url, { method: "DELETE", redirect: "error", signal: AbortSignal.timeout(15_000) });
      if (!removed.ok && removed.status !== 404) return error("The object could not be deleted from your bucket.", 502);
      await getFrameForgePool().query(
        "DELETE FROM frameforge.assets WHERE id = $1::uuid AND user_id = $2::uuid",
        [assetId, userId],
      );
      return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
    }

    return error("Unknown asset storage action.");
  } catch (cause) {
    console.error("FrameForge asset storage action failed:", cause instanceof Error ? cause.message : "unknown error");
    return error(cause instanceof Error ? cause.message.slice(0, 300) : "Asset storage request failed.", 503);
  }
}
