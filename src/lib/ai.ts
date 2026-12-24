import { env } from "./env";
import type { BallRecord, InningsScorecard, MatchScorecard } from "./types";

interface ChatCompletionMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

const ABUSIVE_PATTERNS = [
  /\b(fuck|fucking|shit|bitch|asshole|bastard|dick|cunt|whore|slut|retard|faggot|nigger|chutiya|madarchod|bhenchod|bhosdike|randi|harami|kutta|kamina|stfu)\b/i,
  /\b(kill yourself|kys|go die|die in a fire|rape|terrorist)\b/i,
];

async function callNvidiaChat(
  model: string,
  messages: ChatCompletionMessage[],
  opts: { temperature?: number; maxTokens?: number; timeoutMs?: number } = {}
): Promise<string | null> {
  if (!env.nvidiaApiKey) return null;

  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(),
    opts.timeoutMs ?? 6000
  );

  try {
    const res = await fetch(`${env.llmBaseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${env.nvidiaApiKey}`,
      },
      body: JSON.stringify({
        model,
        messages,
        temperature: opts.temperature ?? 0.3,
        max_tokens: opts.maxTokens ?? 220,
        chat_template_kwargs: { enable_thinking: false },
      }),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const text = data.choices?.[0]?.message?.content?.trim();
    return text || null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export function fallbackBallCommentary(ball: BallRecord): string {
  if (ball.isWicket) {
    return `WICKET! ${ball.batsman} departs (${ball.wicketType || `b ${ball.bowler}`}) as the score moves to ${ball.teamScore}/${ball.teamWickets}.`;
  }
  if (ball.extraType === "wide") {
    return `Wide down the leg side from ${ball.bowler}, ${ball.extras} extra run added (${ball.teamScore}/${ball.teamWickets}).`;
  }
  if (ball.extraType === "noball") {
    return `No-ball by ${ball.bowler}! ${ball.batsman} takes ${ball.runsOffBat} off it, total ${ball.teamScore}/${ball.teamWickets}.`;
  }
  if (ball.runsOffBat === 6) {
    return `SIX! ${ball.batsman} launches ${ball.bowler} cleanly over the ropes (${ball.teamScore}/${ball.teamWickets}).`;
  }
  if (ball.runsOffBat === 4) {
    return `FOUR! Crisp boundary by ${ball.batsman} off ${ball.bowler}, pushing the score to ${ball.teamScore}/${ball.teamWickets}.`;
  }
  if (ball.runsOffBat === 0) {
    return `Dot ball! Tight line from ${ball.bowler} to ${ball.batsman}, score stays ${ball.teamScore}/${ball.teamWickets}.`;
  }
  return `${ball.batsman} works ${ball.bowler} for ${ball.runsOffBat} run${ball.runsOffBat === 1 ? "" : "s"} (${ball.teamScore}/${ball.teamWickets}).`;
}

export async function generateBallCommentary(
  ball: BallRecord
): Promise<string> {
  const payload = {
    over: ball.displayOver,
    batsman: ball.batsman,
    bowler: ball.bowler,
    runsOffBat: ball.runsOffBat,
    extras: ball.extras,
    extraType: ball.extraType,
    isWicket: ball.isWicket,
    wicketType: ball.wicketType,
    teamScore: ball.teamScore,
    teamWickets: ball.teamWickets,
  };

  const reply = await callNvidiaChat(
    env.llmModel,
    [
      {
        role: "system",
        content:
          "You are a crisp cricket TV commentator. Write EXACTLY ONE sentence (max 22 words) of live commentary using ONLY the fields in the JSON delivery object. Do NOT invent crowd size, ball speed, weather, fielding positions not given, or career stats.",
      },
      {
        role: "user",
        content: `Delivery JSON:\n${JSON.stringify(payload)}`,
      },
    ],
    { temperature: 0.4, maxTokens: 70, timeoutMs: 4500 }
  );

  if (!reply) return fallbackBallCommentary(ball);
  const singleLine = reply.replace(/\s+/g, " ").replace(/^["']|["']$/g, "").trim();
  if (!singleLine || singleLine.length > 220) return fallbackBallCommentary(ball);
  return singleLine;
}

export async function moderateChatMessage(
  text: string
): Promise<{ allowed: boolean; reason?: string }> {
  const trimmed = text.trim();
  if (!trimmed) {
    return { allowed: false, reason: "Message cannot be empty." };
  }
  if (trimmed.length > 500) {
    return { allowed: false, reason: "Message exceeds 500 characters." };
  }

  for (const pattern of ABUSIVE_PATTERNS) {
    if (pattern.test(trimmed)) {
      return {
        allowed: false,
        reason: "Message contains abusive or offensive language.",
      };
    }
  }

  // Query NVIDIA safety guard model first, fallback to main Nemotron model
  const guardPrompt: ChatCompletionMessage[] = [
    {
      role: "system",
      content:
        'You are a strict live sports chat moderator. Classify whether the fan message contains hate speech, slurs, harassment, threats, sexual abuse, or severe profanity. Normal sports banter ("come on India", "awful shot", "bowled him!") is ALLOWED. Reply ONLY with compact JSON: {"allowed":true} or {"allowed":false,"reason":"short reason"}.',
    },
    {
      role: "user",
      content: trimmed,
    },
  ];

  let raw = await callNvidiaChat(env.llmModerationModel, guardPrompt, {
    temperature: 0,
    maxTokens: 60,
    timeoutMs: 3000,
  });

  if (!raw) {
    raw = await callNvidiaChat(env.llmModel, guardPrompt, {
      temperature: 0,
      maxTokens: 60,
      timeoutMs: 3000,
    });
  }

  if (!raw) {
    return { allowed: true };
  }

  const lower = raw.toLowerCase();
  if (lower.startsWith("unsafe") || /"allowed"\s*:\s*false/.test(lower)) {
    try {
      const jsonMatch = raw.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]) as {
          allowed?: boolean;
          reason?: string;
        };
        if (parsed.allowed === false) {
          return {
            allowed: false,
            reason: parsed.reason || "Blocked by AI chat moderation.",
          };
        }
      }
    } catch {
      // fall through
    }
    return {
      allowed: false,
      reason: "Blocked by AI chat moderation.",
    };
  }

  return { allowed: true };
}

export function extractNumberTokens(text: string): string[] {
  const matches = text.match(/\b\d+(?:\.\d+)?\b/g);
  return matches ? matches : [];
}

export function verifyAnswerAgainstFactsheet(
  answer: string,
  factsheet: Record<string, unknown>,
  question: string
): boolean {
  const allowedNumbers = new Set<string>([
    ...extractNumberTokens(JSON.stringify(factsheet)),
    ...extractNumberTokens(question),
    "0",
    "1",
    "2",
    "3",
    "4",
    "6",
  ]);
  const answerNumbers = extractNumberTokens(answer);
  for (const num of answerNumbers) {
    if (!allowedNumbers.has(num)) {
      return false;
    }
  }
  return true;
}

export function deterministicAnswerFromFactsheet(
  question: string,
  factsheet: ReturnType<typeof import("./cricket").buildMatchFactsheet>
): string {
  const q = question.toLowerCase();

  if (
    /\b(weather|rain|temperature|pitch|toss|crowd|attendance|salary|age|birthplace|tomorrow|next match|predict|who will win)\b/.test(
      q
    )
  ) {
    return "I cannot answer that because it is not in the stored match records. I can only answer from recorded balls, scores, batters, bowlers, and innings summaries.";
  }

  if (factsheet.totalBallsRecorded === 0) {
    return `No deliveries have been recorded yet for ${factsheet.title}.`;
  }

  if (/\b(top scorer|highest scorer|most runs|leading run)\b/.test(q)) {
    if (!factsheet.topScorer) {
      return "No batting records are available yet in the stored match data.";
    }
    const ts = factsheet.topScorer;
    return `The top scorer so far is ${ts.name} (${ts.team}) with ${ts.runs} runs off ${ts.balls} balls (${ts.fours} fours, ${ts.sixes} sixes, SR ${ts.strikeRate}).`;
  }

  if (/\b(top bowler|best bowler|most wickets|leading wicket)\b/.test(q)) {
    if (!factsheet.topBowler) {
      return "No bowling records are available yet in the stored match data.";
    }
    const tb = factsheet.topBowler;
    return `The leading bowler so far is ${tb.name} (${tb.team}) with ${tb.wickets} wicket(s) for ${tb.runs} runs in ${tb.overs} overs (economy ${tb.economy}).`;
  }

  if (/\b(score|overs|run rate|target|status)\b/.test(q)) {
    const targetBit = factsheet.target
      ? ` Target is ${factsheet.target} (RRR ${factsheet.requiredRunRate}).`
      : "";
    return `${factsheet.title}: ${factsheet.score} in ${factsheet.overs} overs (CRR ${factsheet.runRate}).${targetBit} ${factsheet.status}.`;
  }

  return `${factsheet.title} is at ${factsheet.score} in ${factsheet.overs} overs (CRR ${factsheet.runRate}). ${
    factsheet.topScorer
      ? `Top scorer: ${factsheet.topScorer.name} (${factsheet.topScorer.runs} off ${factsheet.topScorer.balls}).`
      : ""
  }`;
}

export async function answerMatchQuestion(
  question: string,
  factsheet: ReturnType<typeof import("./cricket").buildMatchFactsheet>
): Promise<string> {
  const q = question.trim();
  if (!q) {
    return "Please enter a question about the current match.";
  }

  // Fast check for obviously out-of-scope questions
  if (
    /\b(weather|rain|temperature|pitch report|crowd|attendance|salary|net worth|age|wife|birthday|who will win|predict the winner|betting odds)\b/i.test(
      q
    )
  ) {
    return "I cannot answer that from the stored match data. I only have recorded deliveries, scores, batting/bowling cards, and innings summaries for this match.";
  }

  // Enrich factsheet with explicit totals so valid sums never fail numeric verification
  const totals = {
    totalFours: factsheet.innings.reduce(
      (s, i) => s + i.batsmen.reduce((bs, b) => bs + b.fours, 0),
      0
    ),
    totalSixes: factsheet.innings.reduce(
      (s, i) => s + i.batsmen.reduce((bs, b) => bs + b.sixes, 0),
      0
    ),
    totalExtras: factsheet.innings.reduce((s, i) => s + i.extras.total, 0),
    totalWickets: factsheet.innings.reduce((s, i) => s + i.wickets, 0),
  };
  const enrichedFactsheet = { ...factsheet, totals };

  const reply = await callNvidiaChat(
    env.llmModel,
    [
      {
        role: "system",
        content:
          "You are Krikbuzz Match Analyst. Answer the user's cricket question using ONLY the verified JSON match factsheet below. Strict rules: (1) NEVER invent, estimate, or extrapolate any number, player, or event not explicitly present in the factsheet. (2) If the factsheet does not contain the data needed to answer (for example weather, future predictions, player biographies, other matches, or unrecorded stats), explicitly refuse in one sentence stating the stored match data does not have that information. (3) Keep answers concise (1-3 sentences).",
      },
      {
        role: "user",
        content: `Factsheet JSON:\n${JSON.stringify(enrichedFactsheet)}\n\nQuestion: ${q}`,
      },
    ],
    { temperature: 0.1, maxTokens: 180, timeoutMs: 5500 }
  );

  if (!reply) {
    return deterministicAnswerFromFactsheet(q, factsheet);
  }

  if (!verifyAnswerAgainstFactsheet(reply, enrichedFactsheet, q)) {
    return deterministicAnswerFromFactsheet(q, factsheet);
  }

  return reply;
}

export async function generateInningsSummary(
  scorecard: MatchScorecard,
  inningsCard: InningsScorecard
): Promise<string[]> {
  const topBatter = [...inningsCard.batsmen].sort((a, b) => b.runs - a.runs)[0];
  const bestBowler = [...inningsCard.bowlers].sort(
    (a, b) => b.wickets - a.wickets || a.runs - b.runs
  )[0];

  const fallback: string[] = [
    `${inningsCard.battingTeam} posted ${inningsCard.runs}/${inningsCard.wickets} in ${inningsCard.overs} overs (RR ${inningsCard.runRate}).`,
    topBatter
      ? `${topBatter.name} anchored the innings with ${topBatter.runs} runs off ${topBatter.balls} balls (${topBatter.fours} fours, ${topBatter.sixes} sixes).`
      : `Extras contributed ${inningsCard.extras.total} runs to the total.`,
    bestBowler
      ? `${bestBowler.name} led ${inningsCard.bowlingTeam}'s attack with ${bestBowler.wickets}/${bestBowler.runs} in ${bestBowler.overs} overs.`
      : `${inningsCard.bowlingTeam} conceded ${inningsCard.extras.total} extras.`,
  ];

  const payload = {
    matchTitle: scorecard.match.title,
    innings: inningsCard.innings,
    battingTeam: inningsCard.battingTeam,
    bowlingTeam: inningsCard.bowlingTeam,
    runs: inningsCard.runs,
    wickets: inningsCard.wickets,
    overs: inningsCard.overs,
    runRate: inningsCard.runRate,
    extras: inningsCard.extras,
    batsmen: inningsCard.batsmen,
    bowlers: inningsCard.bowlers,
    fallOfWickets: inningsCard.fallOfWickets,
  };

  const reply = await callNvidiaChat(
    env.llmSummaryModel,
    [
      {
        role: "system",
        content:
          'Summarize this completed cricket innings in EXACTLY 3 concise highlight bullets using ONLY numbers and players from the JSON. Return strictly JSON: {"highlights":["bullet 1","bullet 2","bullet 3"]}.',
      },
      {
        role: "user",
        content: JSON.stringify(payload),
      },
    ],
    { temperature: 0.2, maxTokens: 240, timeoutMs: 6500 }
  );

  if (!reply) return fallback;

  try {
    const matchJson = reply.match(/\{[\s\S]*\}/);
    if (!matchJson) return fallback;
    const parsed = JSON.parse(matchJson[0]) as { highlights?: unknown };
    if (
      Array.isArray(parsed.highlights) &&
      parsed.highlights.length === 3 &&
      parsed.highlights.every((h) => typeof h === "string" && h.trim().length > 0)
    ) {
      const cleaned = parsed.highlights.map((h) => String(h).trim());
      const valid = cleaned.every((line) =>
        verifyAnswerAgainstFactsheet(line, payload, "")
      );
      return valid ? cleaned : fallback;
    }
  } catch {
    return fallback;
  }

  return fallback;
}
