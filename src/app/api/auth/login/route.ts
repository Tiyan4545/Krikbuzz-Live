import { NextResponse } from "next/server";
import { findUserByEmail } from "@/lib/db";
import { signAuthToken, verifyPassword } from "@/lib/auth";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      email?: unknown;
      password?: unknown;
    };

    const email = typeof body.email === "string" ? body.email.trim() : "";
    const password = typeof body.password === "string" ? body.password : "";

    if (!email || !password) {
      return NextResponse.json(
        { error: "Email and password are required" },
        { status: 400 }
      );
    }

    const found = await findUserByEmail(email);
    if (!found || !verifyPassword(password, found.passwordHash)) {
      return NextResponse.json(
        { error: "Invalid email or password" },
        { status: 401 }
      );
    }

    const user = {
      id: found.id,
      email: found.email,
      name: found.name,
      role: found.role,
    };
    const token = await signAuthToken(user);

    return NextResponse.json({ token, user }, { status: 200 });
  } catch {
    return NextResponse.json(
      { error: "Invalid login request" },
      { status: 400 }
    );
  }
}
