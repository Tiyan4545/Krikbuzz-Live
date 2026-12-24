import crypto from "node:crypto";
import { SignJWT, jwtVerify } from "jose";
import { NextResponse } from "next/server";
import { env } from "./env";
import type { AuthUser, UserRole } from "./types";

const secretKey = new TextEncoder().encode(env.jwtSecret);

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(":");
  if (parts.length !== 2) return false;
  const [salt, originalHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const original = Buffer.from(originalHex, "hex");
  if (derived.length !== original.length) return false;
  return crypto.timingSafeEqual(derived, original);
}

export async function signAuthToken(user: AuthUser): Promise<string> {
  return new SignJWT({
    email: user.email,
    name: user.name,
    role: user.role,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(user.id)
    .setIssuedAt()
    .setExpirationTime("7d")
    .sign(secretKey);
}

export async function verifyAuthToken(token: string): Promise<AuthUser | null> {
  try {
    const { payload } = await jwtVerify(token, secretKey);
    if (!payload.sub || !payload.email || !payload.name) return null;
    const role = (payload.role === "admin" ? "admin" : "fan") as UserRole;
    return {
      id: payload.sub,
      email: String(payload.email),
      name: String(payload.name),
      role,
    };
  } catch {
    return null;
  }
}

export function extractBearerToken(request: Request): string | null {
  const header =
    request.headers.get("authorization") ||
    request.headers.get("Authorization");
  if (!header) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match ? match[1].trim() : null;
}

export async function authenticateRequest(
  request: Request
): Promise<AuthUser | null> {
  const token = extractBearerToken(request);
  if (!token) return null;
  return verifyAuthToken(token);
}

export async function requireAuth(
  request: Request
): Promise<{ user: AuthUser } | { error: NextResponse }> {
  const user = await authenticateRequest(request);
  if (!user) {
    return {
      error: NextResponse.json(
        { error: "Authentication required" },
        { status: 401 }
      ),
    };
  }
  return { user };
}

export async function requireAdmin(
  request: Request
): Promise<{ user: AuthUser } | { error: NextResponse }> {
  const auth = await requireAuth(request);
  if ("error" in auth) return auth;
  if (auth.user.role !== "admin") {
    return {
      error: NextResponse.json(
        { error: "Admin role required" },
        { status: 403 }
      ),
    };
  }
  return auth;
}
