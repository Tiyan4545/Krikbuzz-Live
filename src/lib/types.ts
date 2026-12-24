export type UserRole = "fan" | "admin";

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
}

export type ExtraType = "wide" | "noball" | "bye" | "legbye" | null;
export type PredictionBucket = "0-5" | "6-10" | "11+";

export interface MatchRecord {
  id: string;
  title: string;
  teamA: string;
  teamB: string;
  teamAShort: string;
  teamBShort: string;
  oversPerInnings: number;
  status: "live" | "innings_break" | "completed";
  currentInnings: number;
  cycleNumber: number;
  venue: string;
}

export interface BallRecord {
  id?: number;
  matchId: string;
  seq: number;
  cycleNumber: number;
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
  commentary: string | null;
  teamScore: number;
  teamWickets: number;
  createdAt: string;
}

export interface BatsmanStat {
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  strikeRate: number;
  isOut: boolean;
  dismissal: string | null;
  onStrike: boolean;
}

export interface BowlerStat {
  name: string;
  legalBalls: number;
  overs: string;
  runs: number;
  wickets: number;
  economy: number;
}

export interface InningsScorecard {
  innings: number;
  battingTeam: string;
  bowlingTeam: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: string;
  extras: {
    total: number;
    wides: number;
    noballs: number;
    byes: number;
    legbyes: number;
  };
  batsmen: BatsmanStat[];
  bowlers: BowlerStat[];
  fallOfWickets: Array<{
    wicketNumber: number;
    score: number;
    over: string;
    player: string;
  }>;
}

export interface MatchScorecard {
  match: MatchRecord;
  currentInnings: number;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: string;
  target: number | null;
  requiredRunRate: string | null;
  statusText: string;
  thisOver: BallRecord[];
  currentStriker: string | null;
  currentNonStriker: string | null;
  currentBowler: string | null;
  nextOverToPredict: {
    innings: number;
    over: number;
    locked: boolean;
  } | null;
  inningsCards: InningsScorecard[];
  lastSeq: number;
}

export interface PredictionRecord {
  id: string;
  matchId: string;
  userId: string;
  innings: number;
  overNum: number;
  bucket: PredictionBucket;
  points: number | null;
  createdAt: string;
}

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  name: string;
  points: number;
  correctPredictions: number;
  totalPredictions: number;
}

export interface ChatMessage {
  id: string;
  matchId: string;
  userId: string;
  userName: string;
  text: string;
  createdAt: string;
}

export interface InningsSummaryRecord {
  id: string;
  matchId: string;
  cycleNumber: number;
  innings: number;
  battingTeam: string;
  scoreLine: string;
  highlights: string[];
  createdAt: string;
}

export type WsOutboundEvent =
  | {
      type: "ball";
      seq: number;
      matchId: string;
      ball: BallRecord;
      scorecard: MatchScorecard;
      replayed?: boolean;
    }
  | {
      type: "commentary";
      matchId: string;
      seq: number;
      commentary: string;
    }
  | {
      type: "chat";
      matchId: string;
      message: ChatMessage;
    }
  | {
      type: "prediction_scored";
      matchId: string;
      innings: number;
      over: number;
      actualRuns: number;
      actualBucket: PredictionBucket;
      leaderboard: LeaderboardEntry[];
    }
  | {
      type: "innings_summary";
      matchId: string;
      summary: InningsSummaryRecord;
    }
  | {
      type: "match_reset";
      matchId: string;
      cycleNumber: number;
      scorecard: MatchScorecard;
    };
