import type {
  BallRecord,
  BatsmanStat,
  BowlerStat,
  ExtraType,
  InningsScorecard,
  InningsSummaryRecord,
  MatchRecord,
  MatchScorecard,
  PredictionBucket,
} from "./types";

export const TEAM_ROSTERS: Record<string, { batsmen: string[]; bowlers: string[] }> = {
  India: {
    batsmen: [
      "Yashasvi Jaiswal",
      "Rohit Sharma",
      "Virat Kohli",
      "Suryakumar Yadav",
      "Rishabh Pant",
      "Hardik Pandya",
      "Ravindra Jadeja",
      "Axar Patel",
      "Kuldeep Yadav",
      "Jasprit Bumrah",
      "Arshdeep Singh",
    ],
    bowlers: [
      "Jasprit Bumrah",
      "Arshdeep Singh",
      "Hardik Pandya",
      "Kuldeep Yadav",
      "Axar Patel",
    ],
  },
  Australia: {
    batsmen: [
      "Travis Head",
      "David Warner",
      "Mitchell Marsh",
      "Glenn Maxwell",
      "Marcus Stoinis",
      "Tim David",
      "Matthew Wade",
      "Pat Cummins",
      "Mitchell Starc",
      "Adam Zampa",
      "Josh Hazlewood",
    ],
    bowlers: [
      "Mitchell Starc",
      "Josh Hazlewood",
      "Pat Cummins",
      "Adam Zampa",
      "Glenn Maxwell",
    ],
  },
  "Royal Challengers": {
    batsmen: [
      "Virat Kohli",
      "Phil Salt",
      "Rajat Patidar",
      "Liam Livingstone",
      "Jitesh Sharma",
      "Tim David",
      "Krunal Pandya",
      "Bhuvneshwar Kumar",
      "Josh Hazlewood",
      "Yash Dayal",
      "Suyash Sharma",
    ],
    bowlers: [
      "Bhuvneshwar Kumar",
      "Josh Hazlewood",
      "Yash Dayal",
      "Krunal Pandya",
      "Suyash Sharma",
    ],
  },
  "Mumbai Indians": {
    batsmen: [
      "Rohit Sharma",
      "Ryan Rickelton",
      "Tilak Varma",
      "Suryakumar Yadav",
      "Hardik Pandya",
      "Naman Dhir",
      "Mitchell Santner",
      "Deepak Chahar",
      "Trent Boult",
      "Jasprit Bumrah",
      "Mujeeb Ur Rahman",
    ],
    bowlers: [
      "Trent Boult",
      "Jasprit Bumrah",
      "Deepak Chahar",
      "Hardik Pandya",
      "Mitchell Santner",
    ],
  },
};

export function formatOvers(legalBalls: number): string {
  const completed = Math.floor(legalBalls / 6);
  const rem = legalBalls % 6;
  return `${completed}.${rem}`;
}

export function formatRunRate(runs: number, legalBalls: number): string {
  if (legalBalls <= 0) return "0.00";
  return ((runs * 6) / legalBalls).toFixed(2);
}

export function bucketForRuns(runs: number): PredictionBucket {
  if (runs <= 5) return "0-5";
  if (runs <= 10) return "6-10";
  return "11+";
}

export function scorePredictionBucket(
  predicted: PredictionBucket,
  actualRuns: number
): { points: number; actualBucket: PredictionBucket } {
  const actualBucket = bucketForRuns(actualRuns);
  const order: PredictionBucket[] = ["0-5", "6-10", "11+"];
  const diff = Math.abs(order.indexOf(predicted) - order.indexOf(actualBucket));
  if (diff === 0) return { points: 10, actualBucket };
  if (diff === 1) return { points: 3, actualBucket };
  return { points: 0, actualBucket };
}

function getTeamsForInnings(match: MatchRecord, innings: number) {
  if (innings === 1) {
    return { battingTeam: match.teamA, bowlingTeam: match.teamB };
  }
  return { battingTeam: match.teamB, bowlingTeam: match.teamA };
}

export function computeInningsScorecard(
  match: MatchRecord,
  innings: number,
  balls: BallRecord[]
): InningsScorecard {
  const { battingTeam, bowlingTeam } = getTeamsForInnings(match, innings);
  const inningsBalls = balls
    .filter((b) => b.innings === innings)
    .sort((a, b) => a.seq - b.seq);

  let runs = 0;
  let wickets = 0;
  let legalBalls = 0;
  const extras = { total: 0, wides: 0, noballs: 0, byes: 0, legbyes: 0 };

  const batsmenMap = new Map<string, BatsmanStat>();
  const bowlersMap = new Map<string, BowlerStat>();
  const fallOfWickets: InningsScorecard["fallOfWickets"] = [];

  const ensureBatsman = (name: string): BatsmanStat => {
    let entry = batsmenMap.get(name);
    if (!entry) {
      entry = {
        name,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        strikeRate: 0,
        isOut: false,
        dismissal: null,
        onStrike: false,
      };
      batsmenMap.set(name, entry);
    }
    return entry;
  };

  const ensureBowler = (name: string): BowlerStat => {
    let entry = bowlersMap.get(name);
    if (!entry) {
      entry = {
        name,
        legalBalls: 0,
        overs: "0.0",
        runs: 0,
        wickets: 0,
        economy: 0,
      };
      bowlersMap.set(name, entry);
    }
    return entry;
  };

  let lastBatsman: string | null = null;
  let lastNonStriker: string | null = null;

  for (const ball of inningsBalls) {
    const ballRuns = ball.runsOffBat + ball.extras;
    runs += ballRuns;
    extras.total += ball.extras;
    if (ball.extraType === "wide") extras.wides += ball.extras;
    if (ball.extraType === "noball") extras.noballs += ball.extras;
    if (ball.extraType === "bye") extras.byes += ball.extras;
    if (ball.extraType === "legbye") extras.legbyes += ball.extras;

    if (ball.isLegal) {
      legalBalls += 1;
    }

    const batter = ensureBatsman(ball.batsman);
    ensureBatsman(ball.nonStriker);
    lastBatsman = ball.batsman;
    lastNonStriker = ball.nonStriker;

    if (ball.extraType !== "wide") {
      batter.balls += 1;
    }
    batter.runs += ball.runsOffBat;
    if (ball.runsOffBat === 4) batter.fours += 1;
    if (ball.runsOffBat === 6) batter.sixes += 1;
    batter.strikeRate =
      batter.balls > 0
        ? Number(((batter.runs / batter.balls) * 100).toFixed(1))
        : 0;

    const bowler = ensureBowler(ball.bowler);
    if (ball.isLegal) {
      bowler.legalBalls += 1;
    }
    if (ball.extraType !== "bye" && ball.extraType !== "legbye") {
      bowler.runs += ballRuns;
    }
    bowler.overs = formatOvers(bowler.legalBalls);
    bowler.economy =
      bowler.legalBalls > 0
        ? Number(((bowler.runs * 6) / bowler.legalBalls).toFixed(2))
        : 0;

    if (ball.isWicket) {
      wickets += 1;
      const victimName = ball.dismissedPlayer || ball.batsman;
      const victim = ensureBatsman(victimName);
      victim.isOut = true;
      victim.dismissal = ball.wicketType || `b ${ball.bowler}`;
      if (ball.wicketType !== "run out") {
        bowler.wickets += 1;
      }
      fallOfWickets.push({
        wicketNumber: wickets,
        score: runs,
        over: formatOvers(legalBalls),
        player: victimName,
      });
    }
  }

  if (lastBatsman && batsmenMap.has(lastBatsman)) {
    const b = batsmenMap.get(lastBatsman)!;
    if (!b.isOut) b.onStrike = true;
  }
  if (lastNonStriker && batsmenMap.has(lastNonStriker)) {
    const b = batsmenMap.get(lastNonStriker)!;
    if (!b.isOut && !lastBatsman) b.onStrike = true;
  }

  return {
    innings,
    battingTeam,
    bowlingTeam,
    runs,
    wickets,
    legalBalls,
    overs: formatOvers(legalBalls),
    runRate: formatRunRate(runs, legalBalls),
    extras,
    batsmen: Array.from(batsmenMap.values()),
    bowlers: Array.from(bowlersMap.values()),
    fallOfWickets,
  };
}

export function isInningsComplete(
  card: InningsScorecard,
  oversPerInnings: number,
  target: number | null
): boolean {
  if (card.wickets >= 10) return true;
  if (card.legalBalls >= oversPerInnings * 6) return true;
  if (target !== null && card.runs >= target) return true;
  return false;
}

export function computeMatchScorecard(
  match: MatchRecord,
  cycleBalls: BallRecord[]
): MatchScorecard {
  const sorted = [...cycleBalls].sort((a, b) => a.seq - b.seq);
  const inn1 = computeInningsScorecard(match, 1, sorted);
  const hasInn2 = sorted.some((b) => b.innings === 2);
  const inn1Done = isInningsComplete(inn1, match.oversPerInnings, null);
  const activeInnings =
    match.currentInnings === 2 || hasInn2 || inn1Done ? 2 : 1;

  const inningsCards: InningsScorecard[] = [inn1];
  const target = inn1Done || activeInnings === 2 ? inn1.runs + 1 : null;

  let activeCard = inn1;
  if (activeInnings === 2) {
    const inn2 = computeInningsScorecard(match, 2, sorted);
    inningsCards.push(inn2);
    activeCard = inn2;
  }

  const maxLegalBalls = match.oversPerInnings * 6;
  const remainingBalls = Math.max(0, maxLegalBalls - activeCard.legalBalls);
  let requiredRunRate: string | null = null;
  let statusText = `${activeCard.battingTeam} batting`;

  if (activeInnings === 2 && target !== null) {
    const runsNeeded = Math.max(0, target - activeCard.runs);
    if (activeCard.runs >= target) {
      statusText = `${activeCard.battingTeam} won by ${10 - activeCard.wickets} wickets`;
    } else if (isInningsComplete(activeCard, match.oversPerInnings, target)) {
      if (activeCard.runs === target - 1) {
        statusText = "Match tied";
      } else {
        statusText = `${inn1.battingTeam} won by ${target - 1 - activeCard.runs} runs`;
      }
    } else {
      requiredRunRate =
        remainingBalls > 0
          ? ((runsNeeded * 6) / remainingBalls).toFixed(2)
          : "0.00";
      statusText = `${activeCard.battingTeam} need ${runsNeeded} runs in ${remainingBalls} balls (Target ${target})`;
    }
  } else if (inn1Done) {
    statusText = `Innings Break · ${inn1.battingTeam} ${inn1.runs}/${inn1.wickets} (${inn1.overs})`;
  }

  // Determine current over balls for "This Over" strip
  const activeBalls = sorted.filter((b) => b.innings === activeInnings);
  const currentOverNum = Math.min(
    match.oversPerInnings,
    Math.floor(activeCard.legalBalls / 6) + 1
  );
  const thisOver = activeBalls.filter((b) => b.overNum === currentOverNum);

  const lastBall = activeBalls[activeBalls.length - 1] || null;
  const lastSeq = sorted[sorted.length - 1]?.seq || 0;

  // Determine next predictable over:
  // If no ball has been bowled in currentOverNum yet, currentOverNum is open.
  // Once any ball is bowled in currentOverNum, it's locked, so next is currentOverNum + 1 (if <= oversPerInnings).
  const currentOverStarted = activeBalls.some((b) => b.overNum === currentOverNum);
  const openOver = currentOverStarted ? currentOverNum + 1 : currentOverNum;
  const matchFinished =
    activeInnings === 2 &&
    isInningsComplete(activeCard, match.oversPerInnings, target);

  let nextOverToPredict: MatchScorecard["nextOverToPredict"] = null;
  if (!matchFinished && openOver <= match.oversPerInnings) {
    nextOverToPredict = {
      innings: activeInnings,
      over: openOver,
      locked: false,
    };
  } else if (!matchFinished) {
    nextOverToPredict = {
      innings: activeInnings,
      over: currentOverNum,
      locked: true,
    };
  }

  const battingRoster =
    TEAM_ROSTERS[activeCard.battingTeam]?.batsmen || [
      `${activeCard.battingTeam} Batter 1`,
      `${activeCard.battingTeam} Batter 2`,
    ];
  const bowlingRoster =
    TEAM_ROSTERS[activeCard.bowlingTeam]?.bowlers || [
      `${activeCard.bowlingTeam} Bowler 1`,
    ];

  const state = deriveCreaseState(
    activeBalls,
    battingRoster,
    bowlingRoster
  );

  return {
    match,
    currentInnings: activeInnings,
    runs: activeCard.runs,
    wickets: activeCard.wickets,
    legalBalls: activeCard.legalBalls,
    overs: activeCard.overs,
    runRate: activeCard.runRate,
    target,
    requiredRunRate,
    statusText,
    thisOver,
    currentStriker: lastBall ? state.striker : battingRoster[0],
    currentNonStriker: lastBall ? state.nonStriker : battingRoster[1],
    currentBowler: state.bowler,
    nextOverToPredict,
    inningsCards,
    lastSeq,
  };
}

export function deriveCreaseState(
  inningsBalls: BallRecord[],
  battingRoster: string[],
  bowlingRoster: string[]
) {
  let striker = battingRoster[0];
  let nonStriker = battingRoster[1];
  let nextBatterIdx = 2;
  let legalCount = 0;

  for (const ball of inningsBalls) {
    striker = ball.batsman;
    nonStriker = ball.nonStriker;

    if (ball.isWicket) {
      const incoming =
        battingRoster[nextBatterIdx] || `Batter ${nextBatterIdx + 1}`;
      nextBatterIdx += 1;
      if (ball.dismissedPlayer === nonStriker) {
        nonStriker = incoming;
      } else {
        striker = incoming;
      }
    } else if (ball.runsOffBat % 2 === 1) {
      [striker, nonStriker] = [nonStriker, striker];
    }

    if (ball.isLegal) {
      legalCount += 1;
      if (legalCount % 6 === 0) {
        [striker, nonStriker] = [nonStriker, striker];
      }
    }
  }

  const overIndex = Math.floor(legalCount / 6);
  const bowler = bowlingRoster[overIndex % bowlingRoster.length];

  return { striker, nonStriker, bowler, legalCount, overIndex };
}

export function generateNextSimulatedDelivery(
  match: MatchRecord,
  cycleBalls: BallRecord[],
  override?: Partial<{
    runs: number;
    isWicket: boolean;
    extraType: ExtraType;
    batsman: string;
    bowler: string;
  }>
): {
  innings: number;
  overNum: number;
  ballInOver: number;
  displayOver: string;
  batsman: string;
  nonStriker: string;
  bowler: string;
  runsOffBat: number;
  extras: number;
  totalRunsThisBall: number;
  extraType: ExtraType;
  isLegal: boolean;
  isWicket: boolean;
  wicketType: string | null;
  dismissedPlayer: string | null;
  teamScore: number;
  teamWickets: number;
} {
  const scorecard = computeMatchScorecard(match, cycleBalls);
  const activeInnings = scorecard.currentInnings;
  const activeCard =
    scorecard.inningsCards.find((c) => c.innings === activeInnings) ||
    scorecard.inningsCards[0];

  const battingRoster =
    TEAM_ROSTERS[activeCard.battingTeam]?.batsmen || [
      `${activeCard.battingTeam} Batter 1`,
      `${activeCard.battingTeam} Batter 2`,
    ];
  const bowlingRoster =
    TEAM_ROSTERS[activeCard.bowlingTeam]?.bowlers || [
      `${activeCard.bowlingTeam} Bowler 1`,
    ];

  const inningsBalls = cycleBalls
    .filter((b) => b.innings === activeInnings)
    .sort((a, b) => a.seq - b.seq);

  const crease = deriveCreaseState(inningsBalls, battingRoster, bowlingRoster);
  const batsman = override?.batsman || crease.striker;
  const nonStriker = crease.nonStriker;
  const bowler = override?.bowler || crease.bowler;

  let extraType: ExtraType = override?.extraType ?? null;
  let runsOffBat = 0;
  let extras = 0;
  let isWicket = Boolean(override?.isWicket);
  let wicketType: string | null = null;
  let dismissedPlayer: string | null = null;

  if (override?.runs !== undefined) {
    if (extraType === "wide" || extraType === "noball") {
      extras = 1;
      runsOffBat = extraType === "noball" ? Math.max(0, override.runs) : 0;
      if (extraType === "wide" && override.runs > 1) {
        extras = override.runs;
      }
    } else if (extraType === "bye" || extraType === "legbye") {
      extras = Math.max(1, override.runs);
    } else {
      runsOffBat = Math.max(0, override.runs);
    }
  } else if (!isWicket) {
    const r = Math.random();
    if (r < 0.05) {
      extraType = "wide";
      extras = 1;
    } else if (r < 0.07) {
      extraType = "noball";
      extras = 1;
      runsOffBat = Math.random() < 0.35 ? 4 : 1;
    } else if (r < 0.13) {
      isWicket = true;
    } else if (r < 0.34) {
      runsOffBat = 0;
    } else if (r < 0.68) {
      runsOffBat = 1;
    } else if (r < 0.78) {
      runsOffBat = 2;
    } else if (r < 0.91) {
      runsOffBat = 4;
    } else {
      runsOffBat = 6;
    }
  }

  if (isWicket) {
    const dismissals = [
      `c ${bowlingRoster[1 % bowlingRoster.length]} b ${bowler}`,
      `b ${bowler}`,
      `lbw b ${bowler}`,
    ];
    wicketType = dismissals[Math.floor(Math.random() * dismissals.length)];
    dismissedPlayer = batsman;
    runsOffBat = 0;
  }

  const isLegal = extraType !== "wide" && extraType !== "noball";
  const nextLegalBalls = activeCard.legalBalls + (isLegal ? 1 : 0);
  const overNum = Math.floor(activeCard.legalBalls / 6) + 1;
  const ballInOver = isLegal
    ? ((nextLegalBalls - 1) % 6) + 1
    : (activeCard.legalBalls % 6) + 1;
  const displayOver = `${overNum - 1}.${ballInOver}`;

  const totalRunsThisBall = runsOffBat + extras;
  const teamScore = activeCard.runs + totalRunsThisBall;
  const teamWickets = activeCard.wickets + (isWicket ? 1 : 0);

  return {
    innings: activeInnings,
    overNum,
    ballInOver,
    displayOver,
    batsman,
    nonStriker,
    bowler,
    runsOffBat,
    extras,
    totalRunsThisBall,
    extraType,
    isLegal,
    isWicket,
    wicketType,
    dismissedPlayer,
    teamScore,
    teamWickets,
  };
}

export function buildMatchFactsheet(
  match: MatchRecord,
  cycleBalls: BallRecord[],
  summaries: InningsSummaryRecord[]
) {
  const scorecard = computeMatchScorecard(match, cycleBalls);
  const allBatsmen = scorecard.inningsCards.flatMap((c) =>
    c.batsmen.map((b) => ({ innings: c.innings, team: c.battingTeam, ...b }))
  );
  const topScorer = [...allBatsmen].sort((a, b) => b.runs - a.runs)[0] || null;
  const allBowlers = scorecard.inningsCards.flatMap((c) =>
    c.bowlers.map((bw) => ({ innings: c.innings, team: c.bowlingTeam, ...bw }))
  );
  const topBowler =
    [...allBowlers].sort(
      (a, b) => b.wickets - a.wickets || a.runs - b.runs
    )[0] || null;

  const recentBalls = [...cycleBalls]
    .sort((a, b) => b.seq - a.seq)
    .slice(0, 8)
    .reverse()
    .map((b) => ({
      seq: b.seq,
      innings: b.innings,
      over: b.displayOver,
      batsman: b.batsman,
      bowler: b.bowler,
      runsOffBat: b.runsOffBat,
      extras: b.extras,
      extraType: b.extraType,
      isWicket: b.isWicket,
      wicketType: b.wicketType,
    }));

  return {
    matchId: match.id,
    title: match.title,
    venue: match.venue,
    status: scorecard.statusText,
    currentInnings: scorecard.currentInnings,
    score: `${scorecard.runs}/${scorecard.wickets}`,
    runs: scorecard.runs,
    wickets: scorecard.wickets,
    overs: scorecard.overs,
    runRate: scorecard.runRate,
    target: scorecard.target,
    requiredRunRate: scorecard.requiredRunRate,
    totalBallsRecorded: cycleBalls.length,
    topScorer,
    topBowler,
    innings: scorecard.inningsCards.map((c) => ({
      innings: c.innings,
      battingTeam: c.battingTeam,
      bowlingTeam: c.bowlingTeam,
      runs: c.runs,
      wickets: c.wickets,
      overs: c.overs,
      runRate: c.runRate,
      extras: c.extras,
      batsmen: c.batsmen,
      bowlers: c.bowlers,
      fallOfWickets: c.fallOfWickets,
    })),
    recentBalls,
    inningsSummaries: summaries,
  };
}
