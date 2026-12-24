import { NextResponse } from "next/server";
import { authenticateRequest, requireAuth } from "@/lib/auth";
import { ensureDb, getMatchById, getUserPredictions } from "@/lib/db";
import type { PredictionBucket } from "@/lib/types";

const VALID_BUCKETS: PredictionBucket[] = ["0-5", "6-10", "11+"];

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const match = await getMatchById(id);
  if (!match) {
    return NextResponse.json({ error: "Match not found" }, { status: 404 });
  }

  const user = await authenticateRequest(request);
  if (!user) {
    return NextResponse.json({ predictions: [] });
  }

  const predictions = await getUserPredictions(id, match.cycleNumber, user.id);
  return NextResponse.json({ predictions });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth(request);
  if ("error" in auth) return auth.error;

  const { id } = await context.params;
  const match = await getMatchById(id);
  if (!match) {
    return NextResponse.json({ error: "Match not found" }, { status: 404 });
  }

  try {
    const body = (await request.json()) as {
      innings?: unknown;
      over?: unknown;
      bucket?: unknown;
    };

    const innings = Number(body.innings);
    const over = Number(body.over);
    const bucket = String(body.bucket || "") as PredictionBucket;

    if (![1, 2].includes(innings)) {
      return NextResponse.json(
        { error: "Innings must be 1 or 2" },
        { status: 400 }
      );
    }
    if (
      !Number.isInteger(over) ||
      over < 1 ||
      over > match.oversPerInnings
    ) {
      return NextResponse.json(
        { error: `Over must be an integer between 1 and ${match.oversPerInnings}` },
        { status: 400 }
      );
    }
    if (!VALID_BUCKETS.includes(bucket)) {
      return NextResponse.json(
        { error: "Bucket must be one of: 0-5, 6-10, 11+" },
        { status: 400 }
      );
    }

    const prisma = await ensureDb();

    // Lock predictions once the innings is past or the target over has started (any ball bowled in that over)
    if (match.status === "completed" || innings < match.currentInnings) {
      return NextResponse.json(
        { error: "Predictions are locked for completed innings" },
        { status: 409 }
      );
    }

    const startedBall = await prisma.ball.findFirst({
      where: {
        matchId: id,
        cycleNumber: match.cycleNumber,
        innings,
        overNum: over,
      },
      select: { id: true },
    });

    if (startedBall) {
      return NextResponse.json(
        { error: `Over ${over} has already started — predictions are locked` },
        { status: 409 }
      );
    }

    const existing = await prisma.prediction.findUnique({
      where: {
        matchId_cycleNumber_userId_innings_overNum: {
          matchId: id,
          cycleNumber: match.cycleNumber,
          userId: auth.user.id,
          innings,
          overNum: over,
        },
      },
    });

    if (existing) {
      return NextResponse.json(
        { error: "You have already submitted a prediction for this over" },
        { status: 409 }
      );
    }

    const created = await prisma.prediction.create({
      data: {
        matchId: id,
        cycleNumber: match.cycleNumber,
        userId: auth.user.id,
        innings,
        overNum: over,
        bucket,
      },
    });

    return NextResponse.json(
      {
        prediction: {
          id: created.id,
          matchId: created.matchId,
          innings: created.innings,
          over: created.overNum,
          bucket: created.bucket,
          points: created.points,
          createdAt: created.createdAt.toISOString(),
        },
      },
      { status: 201 }
    );
  } catch {
    return NextResponse.json(
      { error: "Invalid prediction payload" },
      { status: 400 }
    );
  }
}
