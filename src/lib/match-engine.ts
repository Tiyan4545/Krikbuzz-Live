import {
  computeInningsScorecard,
  computeMatchScorecard,
  generateNextSimulatedDelivery,
  isInningsComplete,
  scorePredictionBucket,
} from "./cricket";
import {
  ensureDb,
  getCurrentCycleBalls,
  getLeaderboard,
  mapBall,
  mapMatch,
} from "./db";
import { publishMatchEvent } from "./redis";
import {
  fallbackBallCommentary,
  generateBallCommentary,
  generateInningsSummary,
} from "./ai";
import { sendWicketPushNotifications } from "./push";
import type {
  BallRecord,
  ExtraType,
  InningsSummaryRecord,
  MatchRecord,
  MatchScorecard,
  PredictionBucket,
} from "./types";

export interface SimulateInput {
  runs?: number;
  isWicket?: boolean;
  extraType?: ExtraType;
  batsman?: string;
  bowler?: string;
  reset?: boolean;
}

export async function ingestDelivery(
  matchId: string,
  override?: SimulateInput
): Promise<{
  ball: BallRecord;
  scorecard: MatchScorecard;
  match: MatchRecord;
}> {
  const prisma = await ensureDb();

  const txResult = await prisma.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM matches WHERE id = ${matchId} FOR UPDATE
    `;
    if (locked.length === 0) {
      throw new Error(`Match '${matchId}' not found`);
    }

    const matchRow = await tx.match.findUniqueOrThrow({
      where: { id: matchId },
    });
    let match = mapMatch(matchRow);

    if (match.status === "completed" || override?.reset) {
      const updated = await tx.match.update({
        where: { id: matchId },
        data: {
          cycleNumber: match.cycleNumber + 1,
          currentInnings: 1,
          status: "live",
        },
      });
      match = mapMatch(updated);
    }

    const cycleBallRows = await tx.ball.findMany({
      where: { matchId, cycleNumber: match.cycleNumber },
      orderBy: { seq: "asc" },
    });
    let cycleBalls = cycleBallRows.map(mapBall);

    if (match.currentInnings === 1) {
      const inn1 = computeInningsScorecard(match, 1, cycleBalls);
      if (isInningsComplete(inn1, match.oversPerInnings, null)) {
        const updated = await tx.match.update({
          where: { id: matchId },
          data: { currentInnings: 2, status: "live" },
        });
        match = mapMatch(updated);
      }
    }

    const maxAgg = await tx.ball.aggregate({
      where: { matchId },
      _max: { seq: true },
    });
    const nextSeq = (maxAgg._max.seq ?? 0) + 1;

    const delivery = generateNextSimulatedDelivery(match, cycleBalls, override);

    const inserted = await tx.ball.create({
      data: {
        matchId,
        seq: nextSeq,
        cycleNumber: match.cycleNumber,
        innings: delivery.innings,
        overNum: delivery.overNum,
        ballInOver: delivery.ballInOver,
        displayOver: delivery.displayOver,
        batsman: delivery.batsman,
        nonStriker: delivery.nonStriker,
        bowler: delivery.bowler,
        runsOffBat: delivery.runsOffBat,
        extras: delivery.extras,
        totalRunsThisBall: delivery.totalRunsThisBall,
        extraType: delivery.extraType,
        isLegal: delivery.isLegal,
        isWicket: delivery.isWicket,
        wicketType: delivery.wicketType,
        dismissedPlayer: delivery.dismissedPlayer,
        commentary: null,
        teamScore: delivery.teamScore,
        teamWickets: delivery.teamWickets,
      },
    });

    const ball = mapBall(inserted);
    ball.commentary = fallbackBallCommentary(ball);
    cycleBalls = [...cycleBalls, ball];

    const overBalls = cycleBalls.filter(
      (b) => b.innings === delivery.innings && b.overNum === delivery.overNum
    );
    const legalInOver = overBalls.filter((b) => b.isLegal).length;

    let scoredOverInfo: {
      innings: number;
      over: number;
      actualRuns: number;
      actualBucket: PredictionBucket;
    } | null = null;

    if (delivery.isLegal && legalInOver === 6) {
      const overRuns = overBalls.reduce(
        (sum, b) => sum + b.runsOffBat + b.extras,
        0
      );
      const pendingPreds = await tx.prediction.findMany({
        where: {
          matchId,
          cycleNumber: match.cycleNumber,
          innings: delivery.innings,
          overNum: delivery.overNum,
          points: null,
        },
      });
      let actualBucket: PredictionBucket =
        overRuns <= 5 ? "0-5" : overRuns <= 10 ? "6-10" : "11+";
      for (const pred of pendingPreds) {
        const res = scorePredictionBucket(
          pred.bucket as PredictionBucket,
          overRuns
        );
        actualBucket = res.actualBucket;
        await tx.prediction.update({
          where: { id: pred.id },
          data: { points: res.points },
        });
      }
      scoredOverInfo = {
        innings: delivery.innings,
        over: delivery.overNum,
        actualRuns: overRuns,
        actualBucket,
      };
    }

    const inn1Card = computeInningsScorecard(match, 1, cycleBalls);
    const activeCard =
      delivery.innings === 1
        ? inn1Card
        : computeInningsScorecard(match, 2, cycleBalls);
    const target = delivery.innings === 2 ? inn1Card.runs + 1 : null;
    const inningsEnded = isInningsComplete(
      activeCard,
      match.oversPerInnings,
      target
    );

    if (inningsEnded) {
      const updated = await tx.match.update({
        where: { id: matchId },
        data:
          delivery.innings === 1
            ? { currentInnings: 2, status: "innings_break" }
            : { status: "completed" },
      });
      match = mapMatch(updated);
    }

    const scorecard = computeMatchScorecard(match, cycleBalls);

    return {
      match,
      ball,
      scorecard,
      scoredOverInfo,
      inningsEnded,
      endedInningsCard: inningsEnded ? activeCard : null,
    };
  });

  await publishMatchEvent(matchId, {
    type: "ball",
    seq: txResult.ball.seq,
    matchId,
    ball: txResult.ball,
    scorecard: txResult.scorecard,
  });

  if (txResult.scoredOverInfo) {
    const leaderboard = await getLeaderboard(matchId);
    await publishMatchEvent(matchId, {
      type: "prediction_scored",
      matchId,
      innings: txResult.scoredOverInfo.innings,
      over: txResult.scoredOverInfo.over,
      actualRuns: txResult.scoredOverInfo.actualRuns,
      actualBucket: txResult.scoredOverInfo.actualBucket,
      leaderboard,
    });
  }

  void (async () => {
    try {
      const commentary = await generateBallCommentary(txResult.ball);
      await prisma.ball.update({
        where: { matchId_seq: { matchId, seq: txResult.ball.seq } },
        data: { commentary },
      });
      await publishMatchEvent(matchId, {
        type: "commentary",
        matchId,
        seq: txResult.ball.seq,
        commentary,
      });
    } catch {
      // ignore background AI errors
    }
  })();

  if (txResult.ball.isWicket) {
    void sendWicketPushNotifications(txResult.match, txResult.ball);
  }

  if (txResult.inningsEnded && txResult.endedInningsCard) {
    const card = txResult.endedInningsCard;
    const cycle = txResult.match.cycleNumber;
    void (async () => {
      try {
        const highlights = await generateInningsSummary(
          txResult.scorecard,
          card
        );
        const scoreLine = `${card.runs}/${card.wickets} (${card.overs} ov)`;
        const saved = await prisma.inningsSummary.upsert({
          where: {
            matchId_cycleNumber_innings: {
              matchId,
              cycleNumber: cycle,
              innings: card.innings,
            },
          },
          update: {
            highlights,
            scoreLine,
          },
          create: {
            matchId,
            cycleNumber: cycle,
            innings: card.innings,
            battingTeam: card.battingTeam,
            scoreLine,
            highlights,
          },
        });
        const summary: InningsSummaryRecord = {
          id: saved.id,
          matchId,
          cycleNumber: cycle,
          innings: card.innings,
          battingTeam: card.battingTeam,
          scoreLine,
          highlights,
          createdAt: saved.createdAt.toISOString(),
        };
        await publishMatchEvent(matchId, {
          type: "innings_summary",
          matchId,
          summary,
        });
      } catch {
        // ignore background summary error
      }
    })();
  }

  return {
    ball: txResult.ball,
    scorecard: txResult.scorecard,
    match: txResult.match,
  };
}

export async function getScorecardForMatch(
  match: MatchRecord
): Promise<MatchScorecard> {
  const cycleBalls = await getCurrentCycleBalls(match.id, match.cycleNumber);
  return computeMatchScorecard(match, cycleBalls);
}
