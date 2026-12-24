import { NextResponse } from "next/server";
import { getRealCurrentMatches } from "@/lib/cricapi";

export async function GET() {
  const result = await getRealCurrentMatches();
  return NextResponse.json(result);
}
