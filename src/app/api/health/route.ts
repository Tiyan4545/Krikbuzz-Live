import { NextResponse } from "next/server";
import { ensureDb } from "@/lib/db";
import { env } from "@/lib/env";

export async function GET() {
  try {
    const prisma = await ensureDb();
    await prisma.$queryRaw`SELECT 1`;
    return NextResponse.json({
      status: "ok",
      instanceId: env.instanceId,
    });
  } catch {
    return NextResponse.json(
      { status: "ok", db: "degraded", instanceId: env.instanceId },
      { status: 200 }
    );
  }
}
