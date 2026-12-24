import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { ensureDb, getMatchById, getRecentChat } from "@/lib/db";
import { checkChatRateLimit, publishMatchEvent } from "@/lib/redis";
import { moderateChatMessage } from "@/lib/ai";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const match = await getMatchById(id);
  if (!match) {
    return NextResponse.json({ error: "Match not found" }, { status: 404 });
  }

  const messages = await getRecentChat(id, 40);
  return NextResponse.json({ messages });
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
    const body = (await request.json()) as { text?: unknown };
    const text = typeof body.text === "string" ? body.text.trim() : "";

    if (!text) {
      return NextResponse.json(
        { error: "Message text is required" },
        { status: 400 }
      );
    }

    // M5: Rate limit 5 messages per 10 seconds per user
    const rate = await checkChatRateLimit(id, auth.user.id, 5, 10_000);
    if (!rate.allowed) {
      return NextResponse.json(
        {
          error: "Rate limit exceeded: max 5 messages per 10 seconds",
          retryAfterSeconds: rate.retryAfterSeconds,
        },
        { status: 429 }
      );
    }

    // M5: AI moderation blocks abuse with HTTP 422
    const mod = await moderateChatMessage(text);
    if (!mod.allowed) {
      return NextResponse.json(
        {
          error: "Message blocked by moderation",
          reason: mod.reason || "Abusive or disallowed content",
        },
        { status: 422 }
      );
    }

    const prisma = await ensureDb();
    const saved = await prisma.chatMessage.create({
      data: {
        matchId: id,
        userId: auth.user.id,
        userName: auth.user.name,
        text,
      },
    });

    const message = {
      id: saved.id,
      matchId: saved.matchId,
      userId: saved.userId,
      userName: saved.userName,
      text: saved.text,
      createdAt: saved.createdAt.toISOString(),
    };

    await publishMatchEvent(id, {
      type: "chat",
      matchId: id,
      message,
    });

    return NextResponse.json({ message }, { status: 201 });
  } catch {
    return NextResponse.json(
      { error: "Invalid chat message payload" },
      { status: 400 }
    );
  }
}
