import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { AppError } from "./errors";

export const SESSION_COOKIE = "armazem_session";
const MAX_AGE = 60 * 60 * 24 * 7;

function secret(c: Context): string {
  const value = (c.env as { SESSION_SECRET?: string }).SESSION_SECRET;
  if (!value) throw new AppError(500, "Sessão não configurada no servidor.");
  return value;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(value: string): Uint8Array {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(padded), (char) => char.charCodeAt(0));
}

async function signature(payload: string, key: string): Promise<Uint8Array> {
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(key),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const bytes = await crypto.subtle.sign("HMAC", cryptoKey, new TextEncoder().encode(payload));
  return new Uint8Array(bytes);
}

function sameSignature(left: Uint8Array, right: Uint8Array): boolean {
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let index = 0; index < left.length; index++) diff |= left[index]! ^ right[index]!;
  return diff === 0;
}

export async function createSession(c: Context, clientId: number): Promise<void> {
  const expires = Date.now() + MAX_AGE * 1000;
  const payload = `${clientId}.${expires}`;
  const token = `${payload}.${toBase64Url(await signature(payload, secret(c)))}`;
  const secure = c.req.url.startsWith("https://");

  // Pages -> Worker é cross-site: em HTTPS o cookie precisa de SameSite=None.
  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: secure ? "None" : "Lax",
    secure,
    path: "/",
    maxAge: MAX_AGE,
  });
}

export function clearSession(c: Context): void {
  deleteCookie(c, SESSION_COOKIE, { path: "/" });
}

export async function sessionClientId(c: Context): Promise<number | null> {
  const token = getCookie(c, SESSION_COOKIE);
  if (!token) return null;

  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [rawId, rawExpires, rawSignature] = parts as [string, string, string];

  const expires = Number(rawExpires);
  if (!Number.isFinite(expires) || expires <= Date.now()) return null;

  const payload = `${rawId}.${rawExpires}`;
  const expected = await signature(payload, secret(c));
  let provided: Uint8Array;
  try {
    provided = fromBase64Url(rawSignature);
  } catch {
    return null;
  }
  if (!sameSignature(provided, expected)) return null;

  const id = Number(rawId);
  return Number.isInteger(id) && id > 0 ? id : null;
}

export async function requireClientId(c: Context): Promise<number> {
  const clientId = await sessionClientId(c);
  if (clientId === null) throw new AppError(401, "Entre na sua conta para continuar.");
  return clientId;
}
