import { NextResponse } from "next/server";
import { authenticateRequest } from "@/lib/auth";
import { savePushSubscription } from "@/lib/push";

export async function POST(request: Request) {
  try {
    const user = await authenticateRequest(request);
    const body = (await request.json()) as {
      endpoint?: unknown;
      keys?: Record<string, string>;
    };

    const endpoint = typeof body.endpoint === "string" ? body.endpoint : "";
    const keys = body.keys;
    if (!endpoint || !keys || !keys.p256dh || !keys.auth) {
      return NextResponse.json(
        { error: "Valid push subscription is required" },
        { status: 400 }
      );
    }

    await savePushSubscription({
      userId: user?.id ?? null,
      endpoint,
      keys,
    });

    return NextResponse.json({ subscribed: true }, { status: 201 });
  } catch {
    return NextResponse.json(
      { error: "Failed to save push subscription" },
      { status: 400 }
    );
  }
}
