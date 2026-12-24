import { NextResponse } from "next/server";
import { getRealMatchScorecard } from "@/lib/cricapi";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const result = await getRealMatchScorecard(id);
  if (!result) {
    return NextResponse.json(
      { error: "Real match scorecard unavailable" },
      { status: 404 }
    );
  }
  return NextResponse.json(result);
}
