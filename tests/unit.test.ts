import { describe, expect, it } from "vitest";
import {
  buildMatchFactsheet,
  computeMatchScorecard,
  scorePredictionBucket,
} from "../src/lib/cricket";
import {
  deterministicAnswerFromFactsheet,
  verifyAnswerAgainstFactsheet,
} from "../src/lib/ai";
import type { BallRecord, MatchRecord } from "../src/lib/types";

const sampleMatch: MatchRecord = {
  id: "test-match",
  title: "India vs Australia",
  teamA: "India",
  teamB: "Australia",
  teamAShort: "IND",
  teamBShort: "AUS",
  oversPerInnings: 5,
  status: "live",
  currentInnings: 1,
  cycleNumber: 1,
  venue: "Wankhede",
};

function makeBall(overrides: Partial<BallRecord>): BallRecord {
  return {
    matchId: "test-match",
    seq: 1,
    cycleNumber: 1,
    innings: 1,
    overNum: 1,
    ballInOver: 1,
    displayOver: "0.1",
    batsman: "Rohit Sharma",
    nonStriker: "Virat Kohli",
    bowler: "Mitchell Starc",
    runsOffBat: 0,
    extras: 0,
    totalRunsThisBall: 0,
    extraType: null,
    isLegal: true,
    isWicket: false,
    wicketType: null,
    dismissedPlayer: null,
    commentary: null,
    teamScore: 0,
    teamWickets: 0,
    createdAt: new Date().toISOString(),
    ...overrides,
  };
}

describe("Cricket scorecard engine", () => {
  it("counts legal balls only for overs while adding extras to runs and RR", () => {
    const balls: BallRecord[] = [
      makeBall({ seq: 1, runsOffBat: 4, totalRunsThisBall: 4, teamScore: 4 }),
      makeBall({
        seq: 2,
        extraType: "wide",
        extras: 1,
        totalRunsThisBall: 1,
        isLegal: false,
        displayOver: "0.2",
        teamScore: 5,
      }),
      makeBall({
        seq: 3,
        extraType: "noball",
        extras: 1,
        runsOffBat: 6,
        totalRunsThisBall: 7,
        isLegal: false,
        displayOver: "0.2",
        teamScore: 12,
      }),
      makeBall({
        seq: 4,
        ballInOver: 2,
        displayOver: "0.2",
        runsOffBat: 1,
        totalRunsThisBall: 1,
        teamScore: 13,
      }),
      makeBall({
        seq: 5,
        ballInOver: 3,
        displayOver: "0.3",
        isWicket: true,
        wicketType: "b Mitchell Starc",
        dismissedPlayer: "Rohit Sharma",
        teamScore: 13,
        teamWickets: 1,
      }),
    ];

    const card = computeMatchScorecard(sampleMatch, balls);
    expect(card.runs).toBe(13);
    expect(card.wickets).toBe(1);
    expect(card.legalBalls).toBe(3);
    expect(card.overs).toBe("0.3");
    expect(card.runRate).toBe("26.00");
    expect(card.inningsCards[0].extras.total).toBe(2);
    expect(card.inningsCards[0].extras.wides).toBe(1);
    expect(card.inningsCards[0].extras.noballs).toBe(1);
    expect(card.nextOverToPredict).toEqual({
      innings: 1,
      over: 2,
      locked: false,
    });
  });

  it("scores prediction buckets accurately (10 exact, 3 adjacent, 0 far)", () => {
    expect(scorePredictionBucket("0-5", 0)).toEqual({
      points: 10,
      actualBucket: "0-5",
    });
    expect(scorePredictionBucket("0-5", 5)).toEqual({
      points: 10,
      actualBucket: "0-5",
    });
    expect(scorePredictionBucket("0-5", 6)).toEqual({
      points: 3,
      actualBucket: "6-10",
    });
    expect(scorePredictionBucket("0-5", 11)).toEqual({
      points: 0,
      actualBucket: "11+",
    });
    expect(scorePredictionBucket("6-10", 18)).toEqual({
      points: 3,
      actualBucket: "11+",
    });
    expect(scorePredictionBucket("11+", 14)).toEqual({
      points: 10,
      actualBucket: "11+",
    });
  });
});

describe("AI grounding guardrails", () => {
  it("blocks ungrounded hallucinated numbers and answers from factsheet", () => {
    const balls = [
      makeBall({
        seq: 1,
        batsman: "Virat Kohli",
        runsOffBat: 6,
        totalRunsThisBall: 6,
        teamScore: 6,
      }),
      makeBall({
        seq: 2,
        ballInOver: 2,
        displayOver: "0.2",
        batsman: "Virat Kohli",
        runsOffBat: 4,
        totalRunsThisBall: 4,
        teamScore: 10,
      }),
    ];
    const factsheet = buildMatchFactsheet(sampleMatch, balls, []);

    // Grounded response passes
    expect(
      verifyAnswerAgainstFactsheet(
        "Virat Kohli is top scorer with 10 runs off 2 balls.",
        factsheet,
        "who is top scorer?"
      )
    ).toBe(true);

    // Invented stat (e.g. 99 runs or 148 km/h) fails guardrail
    expect(
      verifyAnswerAgainstFactsheet(
        "Virat Kohli has 99 runs and hit a 148 km/h ball.",
        factsheet,
        "who is top scorer?"
      )
    ).toBe(false);

    // Out-of-scope refusal
    const refusal = deterministicAnswerFromFactsheet(
      "What is the weather forecast today?",
      factsheet
    );
    expect(refusal.toLowerCase()).toContain("cannot answer");
  });
});
