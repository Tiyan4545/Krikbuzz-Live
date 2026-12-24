import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { ingestDelivery, type SimulateInput } from "@/lib/match-engine";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdmin(request);
  if ("error" in auth) return auth.error;

  const { id } = await context.params;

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

  try {
    const result = await ingestDelivery(id, body);
    return NextResponse.json(result, { status: 201 });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Simulation failed";
    if (msg.includes("not found")) {
      return NextResponse.json({ error: msg }, { status: 404 });
    }
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
