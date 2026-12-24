import { NextResponse } from "next/server";
import { createUser, findUserByEmail } from "@/lib/db";
import { signAuthToken } from "@/lib/auth";
import { sendWelcomeEmail } from "@/lib/mailer";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      email?: unknown;
      password?: unknown;
      name?: unknown;
    };

    const email = typeof body.email === "string" ? body.email.trim() : "";
    const password = typeof body.password === "string" ? body.password : "";
    const name = typeof body.name === "string" ? body.name.trim() : "";

    if (!email || !email.includes("@")) {
      return NextResponse.json(
        { error: "Valid email is required" },
        { status: 400 }
      );
    }
    if (password.length < 6) {
      return NextResponse.json(
        { error: "Password must be at least 6 characters" },
        { status: 400 }
      );
    }
    if (!name) {
      return NextResponse.json({ error: "Name is required" }, { status: 400 });
    }

    const existing = await findUserByEmail(email);
    if (existing) {
      return NextResponse.json(
        { error: "An account with this email already exists" },
        { status: 409 }
      );
    }

    // Security (M1): public signup always assigns 'fan', never trusts client role
    const user = await createUser({
      email,
      name,
      password,
      role: "fan",
    });
    const token = await signAuthToken(user);
    void sendWelcomeEmail(user.email, user.name);

    return NextResponse.json({ token, user }, { status: 201 });
  } catch {
    return NextResponse.json(
      { error: "Invalid signup request" },
      { status: 400 }
    );
  }
}
