import { NextResponse } from "next/server";
import { getFrameForgePool } from "@/lib/neon-db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await getFrameForgePool().query("SELECT 1 AS ok");
    return NextResponse.json(
      {
        ok: true,
        service: "frameforge",
        database: "connected",
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return NextResponse.json(
      {
        ok: false,
        service: "frameforge",
        database: "unavailable",
      },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
