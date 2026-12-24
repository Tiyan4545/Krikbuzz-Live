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
    const stateRows = await tx.$queryRaw<
      Array<{
        id: string;
        title: string;
        team_a: string;
        team_b: string;
        team_a_short: string;
        team_b_short: string;
        overs_per_innings: number;
        status: MatchRecord["status"];
        current_innings: number;
        cycle_number: number;
        venue: string;
        max_seq: number;
        cycle_balls: Array<Record<string, unknown>>;
      }>
    >`
      SELECT
        m.id, m.title, m.team_a, m.team_b, m.team_a_short, m.team_b_short,
        m.overs_per_innings, m.status::text AS status, m.current_innings,
        m.cycle_number, m.venue,
        COALESCE((SELECT MAX(seq) FROM balls WHERE match_id = m.id), 0)::int AS max_seq,
        COALESCE(
          (
            SELECT json_agg(b ORDER BY b.seq ASC)
            FROM balls b
            WHERE b.match_id = m.id AND b.cycle_number = m.cycle_number
          ),
          '[]'::json
        ) AS cycle_balls
      FROM matches m
      WHERE m.id = ${matchId}
      FOR UPDATE
    `;
    if (stateRows.length === 0) {
      throw new Error(`Match '${matchId}' not found`);
    }

    const r = stateRows[0];
    let match: MatchRecord = {
      id: r.id,
      title: r.title,
      teamA: r.team_a,
      teamB: r.team_b,
      teamAShort: r.team_a_short,
      teamBShort: r.team_b_short,
      oversPerInnings: Number(r.overs_per_innings),
      status: r.status,
      currentInnings: Number(r.current_innings),
      cycleNumber: Number(r.cycle_number),
      venue: r.venue,
    };

    let cycleBalls: BallRecord[] = (r.cycle_balls || []).map((row) => ({
      id: Number(row.id),
      matchId: String(row.match_id),
      seq: Number(row.seq),
      cycleNumber: Number(row.cycle_number),
      innings: Number(row.innings),
      overNum: Number(row.over_num),
      ballInOver: Number(row.ball_in_over),
      displayOver: String(row.display_over),
      batsman: String(row.batsman),
      nonStriker: String(row.non_striker),
      bowler: String(row.bowler),
      runsOffBat: Number(row.runs_off_bat),
      extras: Number(row.extras),
      totalRunsThisBall: Number(row.total_runs_this_ball),
      extraType: (row.extra_type as ExtraType) ?? null,
      isLegal: Boolean(row.is_legal),
      isWicket: Boolean(row.is_wicket),
      wicketType: row.wicket_type ? String(row.wicket_type) : null,
      dismissedPlayer: row.dismissed_player ? String(row.dismissed_player) : null,
      commentary: row.commentary ? String(row.commentary) : null,
      teamScore: Number(row.team_score),
      teamWickets: Number(row.team_wickets),
      createdAt: new Date(String(row.created_at)).toISOString(),
    }));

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
      cycleBalls = [];
    }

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

    const nextSeq = Number(r.max_seq) + 1;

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
