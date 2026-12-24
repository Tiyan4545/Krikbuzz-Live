import { NextResponse } from "next/server";
import { buildMatchFactsheet } from "@/lib/cricket";
import {
  getCurrentCycleBalls,
  getInningsSummaries,
  getMatchById,
} from "@/lib/db";
import { answerMatchQuestion } from "@/lib/ai";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const match = await getMatchById(id);
  if (!match) {
    return NextResponse.json({ error: "Match not found" }, { status: 404 });
  }

  try {
    const body = (await request.json()) as { question?: unknown };
    const question =
      typeof body.question === "string" ? body.question.trim() : "";

    if (!question) {
      return NextResponse.json(
        { error: "Question is required" },
        { status: 400 }
      );
    }

    const cycleBalls = await getCurrentCycleBalls(id, match.cycleNumber);
    const summaries = await getInningsSummaries(id, match.cycleNumber);
    const factsheet = buildMatchFactsheet(match, cycleBalls, summaries);
    const answer = await answerMatchQuestion(question, factsheet);

    return NextResponse.json({ answer });
  } catch {
    return NextResponse.json(
      { error: "Invalid ask payload" },
      { status: 400 }
    );
  }
}
