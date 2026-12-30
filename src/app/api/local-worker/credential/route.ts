import { NextResponse } from "next/server";
import { decryptLocalWorkerToken, encryptLocalWorkerToken } from "@/lib/local-worker-credential";
import { getFrameForgePool } from "@/lib/neon-db";
import { requireNeonUser } from "@/lib/neon-jwt";
import { DEFAULT_LOCAL_WORKER_URL, normalizeWorkerBaseUrl } from "@/lib/local-worker-url";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

remove fixed urlfunction jsonError(message: string, status: number) {
  return NextResponse.json(
    { error: message },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}

async function authenticatedUser(request: Request): Promise<string | NextResponse> {
  try {
    return await requireNeonUser(request);
  } catch {
    return jsonError("Sign in to manage your local FrameForge PC.", 401);
  }
}

export async function GET(request: Request) {
  const user = await authenticatedUser(request);
  if (user instanceof NextResponse) return user;

  try {
    const result = await getFrameForgePool().query(
      `SELECT device_label, worker_url, token_ciphertext, token_iv, token_auth_tag,
              token_fingerprint, updated_at
       FROM frameforge.local_worker_credentials
       WHERE user_id = $1::uuid`,
      [user],
    );

    if (result.rowCount !== 1) {
      return NextResponse.json(
        { credential: null },
        { headers: { "Cache-Control": "no-store" } },
      );
    }

    const row = result.rows[0] as {
      device_label: string;
      worker_url: string;
      token_ciphertext: Buffer;
      token_iv: Buffer;
      token_auth_tag: Buffer;
      token_fingerprint: string;
      updated_at: Date;
    };

    const workerToken = decryptLocalWorkerToken({
      ciphertext: row.token_ciphertext,
      iv: row.token_iv,
      authTag: row.token_auth_tag,
    });

    await getFrameForgePool().query(
      `UPDATE frameforge.local_worker_credentials
       SET last_used_at = now()
       WHERE user_id = $1::uuid`,
      [user],
    );

    return NextResponse.json(
      {
        credential: {
          workerUrl: normalizeWorkerBaseUrl(row.worker_url || DEFAULT_LOCAL_WORKER_URL),
          workerToken,
          deviceLabel: row.device_label,
          tokenFingerprint: row.token_fingerprint,
          updatedAt: row.updated_at,
        },
      },
      { headers: { "Cache-Control": "no-store", Pragma: "no-cache" } },
    );
  } catch {
    return jsonError("Your saved local worker credential could not be read. Reconnect this PC to replace it.", 503);
  }
}

export async function PUT(request: Request) {
  const user = await authenticatedUser(request);
  if (user instanceof NextResponse) return user;

  let token: string;
  let workerUrl = DEFAULT_LOCAL_WORKER_URL;
  let deviceLabel = "My PC";
  try {
    const body = await request.json() as Record<string, unknown>;
    if (typeof body.workerToken !== "string") {
      return jsonError("A local worker credential is required.", 400);
    }
    token = body.workerToken.trim();
    if (body.workerUrl !== undefined && typeof body.workerUrl !== "string") {
      return jsonError("The worker URL must be a string.", 400);
    }
    try {
      workerUrl = typeof body.workerUrl === "string"
        ? normalizeWorkerBaseUrl(body.workerUrl)
        : DEFAULT_LOCAL_WORKER_URL;
    } catch (error) {
      return jsonError(error instanceof Error ? error.message : "The worker URL is not allowed.", 400);
    }
    if (typeof body.deviceLabel === "string") {
      deviceLabel = body.deviceLabel.trim().replace(/\s+/g, " ").slice(0, 64) || "My PC";
    }
    if (!/^[A-Za-z0-9_-]{32,256}$/.test(token)) {
      return jsonError("The local worker credential has an invalid format.", 400);
    }
  } catch {
    return jsonError("The credential request is invalid.", 400);
  }

  try {
    const encrypted = encryptLocalWorkerToken(token);
    await getFrameForgePool().query(
      `INSERT INTO frameforge.local_worker_credentials
         (user_id, device_label, worker_url, token_ciphertext, token_iv, token_auth_tag, token_fingerprint)
       VALUES ($1::uuid, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (user_id) DO UPDATE SET
         device_label = EXCLUDED.device_label,
         worker_url = EXCLUDED.worker_url,
         token_ciphertext = EXCLUDED.token_ciphertext,
         token_iv = EXCLUDED.token_iv,
         token_auth_tag = EXCLUDED.token_auth_tag,
         token_fingerprint = EXCLUDED.token_fingerprint,
         updated_at = now()`,
      [
        user,
        deviceLabel,
        workerUrl,
        encrypted.ciphertext,
        encrypted.iv,
        encrypted.authTag,
        encrypted.fingerprint,
      ],
    );

    return NextResponse.json(
      {
        saved: true,
        credential: {
          deviceLabel,
          tokenFingerprint: encrypted.fingerprint,
        },
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return jsonError("The local worker credential could not be saved securely.", 503);
  }
}

export async function DELETE(request: Request) {
  const user = await authenticatedUser(request);
  if (user instanceof NextResponse) return user;

  try {
    await getFrameForgePool().query(
      `DELETE FROM frameforge.local_worker_credentials
       WHERE user_id = $1::uuid`,
      [user],
    );
    return NextResponse.json(
      { deleted: true },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return jsonError("The saved local worker credential could not be removed.", 503);
  }
}
