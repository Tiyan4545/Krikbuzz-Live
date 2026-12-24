import { NextResponse } from "next/server";
import { getBallsSince, getMatchById } from "@/lib/db";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const match = await getMatchById(id);
  if (!match) {
    return NextResponse.json({ error: "Match not found" }, { status: 404 });
  }

  const url = new URL(request.url);
  const rawSince = url.searchParams.get("since");
  const parsed = rawSince !== null && rawSince !== "" ? Number(rawSince) : 0;
  const sinceSeq = Number.isFinite(parsed) ? parsed : 0;

  const balls = await getBallsSince(id, sinceSeq);
  return NextResponse.json({ balls });
}
