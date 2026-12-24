import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { getMatchById } from "@/lib/db";
import { ingestDelivery, type SimulateInput } from "@/lib/match-engine";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdmin(request);
  if ("error" in auth) return auth.error;

  const { id } = await context.params;
  const match = await getMatchById(id);
  if (!match) {
    return NextResponse.json({ error: "Match not found" }, { status: 404 });
  }

  let body: SimulateInput = {};
  try {
    const raw = await request.text();
    if (raw.trim()) {
      body = JSON.parse(raw) as SimulateInput;
    }
  } catch {
    return NextResponse.json(
      { error: "Invalid simulation payload" },
      { status: 400 }
    );
  }

  const result = await ingestDelivery(id, body);
  return NextResponse.json(result, { status: 201 });
}
