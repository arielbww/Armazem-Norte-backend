import { Hono } from "hono";
import { AppError, isUniqueViolation } from "../lib/errors";
import { readJson } from "../lib/http";
import { hashPassword, verifyPassword } from "../lib/password";
import { clearSession, createSession, requireClientId, sessionClientId } from "../lib/session";
import { createClientSchema, loginSchema, parseBody, updateClientSchema } from "../schemas";

const PUBLIC_COLUMNS = "id, name, email, created_at";
const EMAIL_TAKEN = "Já existe uma conta com este e-mail.";

interface ClientRow {
  id: number;
  name: string;
  email: string;
  password_hash: string;
  created_at: string;
}

type PublicClient = Omit<ClientRow, "password_hash">;

export const auth = new Hono<{ Bindings: Env }>();

auth.post("/register", async (c) => {
  const input = parseBody(createClientSchema, await readJson(c));
  const passwordHash = await hashPassword(input.password);

  let created: PublicClient;
  try {
    const row = await c.env.DB.prepare(
      `INSERT INTO clients (name, email, password_hash) VALUES (?, ?, ?) RETURNING ${PUBLIC_COLUMNS}`,
    )
      .bind(input.name, input.email, passwordHash)
      .first<PublicClient>();
    if (!row) throw new AppError(500, "Não foi possível criar a conta.");
    created = row;
  } catch (error) {
    if (isUniqueViolation(error)) throw new AppError(409, EMAIL_TAKEN);
    throw error;
  }

  await createSession(c, created.id);
  return c.json(created, 201);
});

auth.post("/login", async (c) => {
  const input = parseBody(loginSchema, await readJson(c));
  const client = await c.env.DB.prepare(`SELECT * FROM clients WHERE email = ?`)
    .bind(input.email)
    .first<ClientRow>();

  if (!client || !(await verifyPassword(input.password, client.password_hash))) {
    throw new AppError(401, "E-mail ou senha incorretos.");
  }

  const { password_hash: _passwordHash, ...publicClient } = client;
  await createSession(c, client.id);
  return c.json(publicClient);
});

auth.post("/logout", (c) => {
  clearSession(c);
  return c.body(null, 204);
});

auth.get("/me", async (c) => {
  const clientId = await sessionClientId(c);
  if (clientId === null) return c.json(null);

  const client = await c.env.DB.prepare(`SELECT ${PUBLIC_COLUMNS} FROM clients WHERE id = ?`)
    .bind(clientId)
    .first<PublicClient>();
  return c.json(client ?? null);
});

auth.put("/me", async (c) => {
  const clientId = await requireClientId(c);
  const input = parseBody(updateClientSchema, await readJson(c));
  const current = await c.env.DB.prepare("SELECT * FROM clients WHERE id = ?")
    .bind(clientId)
    .first<ClientRow>();
  if (!current) throw new AppError(401, "Entre na sua conta para continuar.");

  const passwordHash = input.password ? await hashPassword(input.password) : current.password_hash;

  let updated: PublicClient;
  try {
    const row = await c.env.DB.prepare(
      `UPDATE clients SET name = ?, email = ?, password_hash = ? WHERE id = ? RETURNING ${PUBLIC_COLUMNS}`,
    )
      .bind(input.name ?? current.name, input.email ?? current.email, passwordHash, clientId)
      .first<PublicClient>();
    if (!row) throw new AppError(500, "Não foi possível atualizar a conta.");
    updated = row;
  } catch (error) {
    if (isUniqueViolation(error)) throw new AppError(409, EMAIL_TAKEN);
    throw error;
  }

  return c.json(updated);
});

auth.delete("/me", async (c) => {
  const clientId = await requireClientId(c);
  const removed = await c.env.DB.prepare("DELETE FROM clients WHERE id = ? RETURNING id")
    .bind(clientId)
    .first<{ id: number }>();
  if (!removed) throw new AppError(401, "Entre na sua conta para continuar.");
  clearSession(c);
  return c.body(null, 204);
});
