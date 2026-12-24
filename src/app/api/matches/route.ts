import { NextResponse } from "next/server";
import {
  getAllMatches,
  getCurrentCycleBalls,
  getInningsSummaries,
} from "@/lib/db";
import { computeMatchScorecard } from "@/lib/cricket";

export async function GET() {
  const matches = await getAllMatches();
  const enriched = await Promise.all(
    matches.map(async (match) => {
      const cycleBalls = await getCurrentCycleBalls(
        match.id,
        match.cycleNumber
      );
      const scorecard = computeMatchScorecard(match, cycleBalls);
      const summaries = await getInningsSummaries(match.id, match.cycleNumber);
      return {
        ...match,
        scorecard,
        recentBalls: cycleBalls.slice(-30),
        summaries,
      };
    })
  );

  return NextResponse.json({ matches: enriched });
}
