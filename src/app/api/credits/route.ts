import { NextResponse } from "next/server";
import type { FrameForgeDatabaseClient } from "@/lib/neon-db.types";
import { getFrameForgePool } from "@/lib/neon-db";
import { requireNeonUser } from "@/lib/neon-jwt";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  let userId: string;

  try {
    userId = await requireNeonUser(request);
  } catch {
    return NextResponse.json({ error: "Sign in to view your cloud credits." }, { status: 401 });
  }

  let client: FrameForgeDatabaseClient | undefined;
  try {
    client = await getFrameForgePool().connect();
    await client.query("BEGIN");

    const account = await client.query<{ id: string }>(
      'SELECT id FROM neon_auth."user" WHERE id = $1::uuid AND "emailVerified" = TRUE',
      [userId],
    );

    if (account.rowCount !== 1) {
      await client.query("ROLLBACK");
      return NextResponse.json(
        { error: "Verify your email address before activating your Free Cloud wallet." },
        { status: 403 },
      );
    }

    const walletResult = await client.query<{
      balance: string;
      lifetime_earned: string;
      lifetime_spent: string;
    }>(
      "SELECT balance, lifetime_earned, lifetime_spent FROM frameforge.ensure_wallet($1::uuid)",
      [userId],
    );

    const ledgerResult = await client.query<{
      id: string;
      entry_type: string;
      direction: string;
      amount: string;
      balance_after: string;
      description: string;
      created_at: Date;
    }>(
      `SELECT id, entry_type, direction, amount, balance_after, description, created_at
       FROM frameforge.credit_ledger
       WHERE user_id = $1::uuid
       ORDER BY created_at DESC
       LIMIT 20`,
      [userId],
    );

    await client.query("COMMIT");

    const wallet = walletResult.rows[0];
    if (!wallet) {
      throw new Error("Wallet initialization returned no row.");
    }

    return NextResponse.json(
      {
        wallet: {
          balance: Number(wallet.balance),
          lifetimeEarned: Number(wallet.lifetime_earned),
          lifetimeSpent: Number(wallet.lifetime_spent),
        },
        transactions: ledgerResult.rows.map((row) => ({
          id: row.id,
          type: row.entry_type,
          direction: row.direction,
          amount: Number(row.amount),
          balanceAfter: Number(row.balance_after),
          description: row.description,
          createdAt: row.created_at,
        })),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    if (client) {
      try {
        await client.query("ROLLBACK");
      } catch {
        // Keep the original request error.
      }
    }
    console.error("FrameForge credit wallet request failed:", error instanceof Error ? error.message : "Unknown error");
    return NextResponse.json(
      { error: "The cloud wallet is temporarily unavailable. Please try again." },
      { status: 503 },
    );
  } finally {
    client?.release();
  }
}
