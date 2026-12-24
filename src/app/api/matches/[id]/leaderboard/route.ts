import { NextResponse } from "next/server";
import { getLeaderboard, getMatchById } from "@/lib/db";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const match = await getMatchById(id);
  if (!match) {
    return NextResponse.json({ error: "Match not found" }, { status: 404 });
  }

  const leaderboard = await getLeaderboard(id);
  return NextResponse.json({ leaderboard });
}
