import { PrismaClient, type Ball as PrismaBall, type Match as PrismaMatch } from "@prisma/client";
import { env } from "./env";
import { hashPassword } from "./auth";
import type {
  BallRecord,
  ChatMessage,
  ExtraType,
  InningsSummaryRecord,
  LeaderboardEntry,
  MatchRecord,
  PredictionBucket,
  PredictionRecord,
  UserRole,
} from "./types";

interface PrismaGlobal {
  client: PrismaClient | null;
  seedPromise: Promise<void> | null;
}

const g = globalThis as unknown as { __krikbuzzPrisma?: PrismaGlobal };
if (!g.__krikbuzzPrisma) {
  g.__krikbuzzPrisma = { client: null, seedPromise: null };
}
const state = g.__krikbuzzPrisma;

export function getPrisma(): PrismaClient {
  if (!state.client) {
    state.client = new PrismaClient({
      datasources: {
        db: { url: env.databaseUrl },
      },
    });
  }
  return state.client;
}

export async function ensureDb(): Promise<PrismaClient> {
  const prisma = getPrisma();
  if (!state.seedPromise) {
    state.seedPromise = seedInitialData(prisma);
  }
  await state.seedPromise;
  return prisma;
}

async function seedInitialData(prisma: PrismaClient): Promise<void> {
  const adminEmail = env.adminEmail.toLowerCase();
  await prisma.user.upsert({
    where: { email: adminEmail },
    update: {},
    create: {
      email: adminEmail,
      name: "Match Control Admin",
      passwordHash: hashPassword(env.adminPassword),
      role: "admin",
    },
  });

  await prisma.match.upsert({
    where: { id: "demo" },
    update: {},
    create: {
      id: "demo",
      title: "India vs Australia · Live T5 Exhibition",
      teamA: "India",
      teamB: "Australia",
      teamAShort: "IND",
      teamBShort: "AUS",
      oversPerInnings: 5,
      status: "live",
      currentInnings: 1,
      cycleNumber: 1,
      venue: "Wankhede Stadium, Mumbai",
    },
  });

  await prisma.match.upsert({
    where: { id: "ipl-rcb-mi" },
    update: {},
    create: {
      id: "ipl-rcb-mi",
      title: "Royal Challengers vs Mumbai Indians · T20",
      teamA: "Royal Challengers",
      teamB: "Mumbai Indians",
      teamAShort: "RCB",
      teamBShort: "MI",
      oversPerInnings: 20,
      status: "live",
      currentInnings: 1,
      cycleNumber: 1,
      venue: "M. Chinnaswamy Stadium, Bengaluru",
    },
  });
}

export function mapMatch(row: PrismaMatch): MatchRecord {
  return {
    id: row.id,
    title: row.title,
    teamA: row.teamA,
    teamB: row.teamB,
    teamAShort: row.teamAShort,
    teamBShort: row.teamBShort,
    oversPerInnings: row.oversPerInnings,
    status: row.status,
    currentInnings: row.currentInnings,
    cycleNumber: row.cycleNumber,
    venue: row.venue,
  };
}

export function mapBall(row: PrismaBall): BallRecord {
  return {
    id: row.id,
    matchId: row.matchId,
    seq: row.seq,
    cycleNumber: row.cycleNumber,
    innings: row.innings,
    overNum: row.overNum,
    ballInOver: row.ballInOver,
    displayOver: row.displayOver,
    batsman: row.batsman,
    nonStriker: row.nonStriker,
    bowler: row.bowler,
    runsOffBat: row.runsOffBat,
    extras: row.extras,
    totalRunsThisBall: row.totalRunsThisBall,
    extraType: (row.extraType as ExtraType) ?? null,
    isLegal: row.isLegal,
    isWicket: row.isWicket,
    wicketType: row.wicketType,
    dismissedPlayer: row.dismissedPlayer,
    commentary: row.commentary,
    teamScore: row.teamScore,
    teamWickets: row.teamWickets,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function getAllMatches(): Promise<MatchRecord[]> {
  const prisma = await ensureDb();
  const rows = await prisma.match.findMany({
    orderBy: { createdAt: "asc" },
  });
  rows.sort((a, b) => (a.id === "demo" ? -1 : b.id === "demo" ? 1 : 0));
  return rows.map(mapMatch);
}

export async function getMatchById(
  matchId: string
): Promise<MatchRecord | null> {
  const prisma = await ensureDb();
  const row = await prisma.match.findUnique({ where: { id: matchId } });
  return row ? mapMatch(row) : null;
}

export async function getBallsSince(
  matchId: string,
  sinceSeq: number
): Promise<BallRecord[]> {
  const prisma = await ensureDb();
  const rows = await prisma.ball.findMany({
    where: {
      matchId,
      seq: { gt: sinceSeq },
    },
    orderBy: { seq: "asc" },
  });
  return rows.map(mapBall);
}

export async function getCurrentCycleBalls(
  matchId: string,
  cycleNumber: number
): Promise<BallRecord[]> {
  const prisma = await ensureDb();
  const rows = await prisma.ball.findMany({
    where: { matchId, cycleNumber },
    orderBy: { seq: "asc" },
  });
  return rows.map(mapBall);
}

export async function getLeaderboard(
  matchId: string
): Promise<LeaderboardEntry[]> {
  const prisma = await ensureDb();
  const rows = await prisma.$queryRaw<
    Array<{
      user_id: string;
      name: string;
      points: number;
      correct_predictions: number;
      total_predictions: number;
    }>
  >`
    SELECT
      u.id AS user_id,
      u.name,
      COALESCE(SUM(p.points), 0)::int AS points,
      COUNT(CASE WHEN p.points = 10 THEN 1 END)::int AS correct_predictions,
      COUNT(p.id)::int AS total_predictions
    FROM predictions p
    JOIN users u ON u.id = p.user_id
    WHERE p.match_id = ${matchId}
    GROUP BY u.id, u.name
    ORDER BY points DESC, correct_predictions DESC, u.name ASC
    LIMIT 50
  `;
  return rows.map((r, idx) => ({
    rank: idx + 1,
    userId: r.user_id,
    name: r.name,
    points: Number(r.points),
    correctPredictions: Number(r.correct_predictions),
    totalPredictions: Number(r.total_predictions),
  }));
}

export async function getUserPredictions(
  matchId: string,
  cycleNumber: number,
  userId: string
): Promise<PredictionRecord[]> {
  const prisma = await ensureDb();
  const rows = await prisma.prediction.findMany({
    where: { matchId, cycleNumber, userId },
    orderBy: [{ innings: "asc" }, { overNum: "asc" }],
  });
  return rows.map((r) => ({
    id: r.id,
    matchId: r.matchId,
    userId: r.userId,
    innings: r.innings,
    overNum: r.overNum,
    bucket: r.bucket as PredictionBucket,
    points: r.points,
    createdAt: r.createdAt.toISOString(),
  }));
}

export async function getRecentChat(
  matchId: string,
  limit = 40
): Promise<ChatMessage[]> {
  const prisma = await ensureDb();
  const rows = await prisma.chatMessage.findMany({
    where: { matchId },
    orderBy: { createdAt: "desc" },
    take: limit,
  });
  return rows
    .map((r) => ({
      id: r.id,
      matchId: r.matchId,
      userId: r.userId,
      userName: r.userName,
      text: r.text,
      createdAt: r.createdAt.toISOString(),
    }))
    .reverse();
}

export async function getInningsSummaries(
  matchId: string,
  cycleNumber?: number
): Promise<InningsSummaryRecord[]> {
  const prisma = await ensureDb();
  const rows = await prisma.inningsSummary.findMany({
    where: cycleNumber ? { matchId, cycleNumber } : { matchId },
    orderBy: cycleNumber
      ? [{ innings: "asc" }]
      : [{ cycleNumber: "desc" }, { innings: "asc" }],
    take: cycleNumber ? 10 : 6,
  });
  return rows.map((r) => ({
    id: r.id,
    matchId: r.matchId,
    cycleNumber: r.cycleNumber,
    innings: r.innings,
    battingTeam: r.battingTeam,
    scoreLine: r.scoreLine,
    highlights: Array.isArray(r.highlights) ? (r.highlights as string[]) : [],
    createdAt: r.createdAt.toISOString(),
  }));
}

export async function createUser(params: {
  email: string;
  name: string;
  password: string;
  role?: UserRole;
}): Promise<{ id: string; email: string; name: string; role: UserRole }> {
  const prisma = await ensureDb();
  const role: UserRole = params.role === "admin" ? "admin" : "fan";
  return prisma.user.create({
    data: {
      email: params.email.trim().toLowerCase(),
      name: params.name.trim(),
      passwordHash: hashPassword(params.password),
      role,
    },
    select: { id: true, email: true, name: true, role: true },
  });
}

export async function findUserByEmail(email: string): Promise<{
  id: string;
  email: string;
  name: string;
  passwordHash: string;
  role: UserRole;
} | null> {
  const prisma = await ensureDb();
  return prisma.user.findUnique({
    where: { email: email.trim().toLowerCase() },
    select: {
      id: true,
      email: true,
      name: true,
      passwordHash: true,
      role: true,
    },
  });
}
