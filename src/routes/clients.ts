import { Hono } from "hono";
import { AppError, isUniqueViolation } from "../lib/errors";
import { requireLegacyRoutes } from "../lib/legacy";
import { readJson } from "../lib/http";
import { hashPassword } from "../lib/password";
import { createClientSchema, parseBody, parseId, updateClientSchema } from "../schemas";

interface ClientRow {
  id: number;
  name: string;
  email: string;
  password_hash: string;
  created_at: string;
}

type PublicClient = Omit<ClientRow, "password_hash">;

const PUBLIC_COLUMNS = "id, name, email, created_at";
const EMAIL_TAKEN = "Já existe um cliente cadastrado com este e-mail.";

export const clients = new Hono<{ Bindings: Env }>();

clients.use("*", requireLegacyRoutes);

clients.post("/", async (c) => {
  const input = parseBody(createClientSchema, await readJson(c));
  const passwordHash = await hashPassword(input.password);

  try {
    const created = await c.env.DB.prepare(
      `INSERT INTO clients (name, email, password_hash) VALUES (?, ?, ?) RETURNING ${PUBLIC_COLUMNS}`,
    )
      .bind(input.name, input.email, passwordHash)
      .first<PublicClient>();
    return c.json(created, 201);
  } catch (error) {
    if (isUniqueViolation(error)) throw new AppError(409, EMAIL_TAKEN);
    throw error;
  }
});

clients.get("/", async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT ${PUBLIC_COLUMNS} FROM clients ORDER BY id`,
  ).all<PublicClient>();
  return c.json(results);
});

clients.get("/:id", async (c) => {
  const id = parseId(c.req.param("id"));
  const client = await c.env.DB.prepare(`SELECT ${PUBLIC_COLUMNS} FROM clients WHERE id = ?`)
    .bind(id)
    .first<PublicClient>();
  if (!client) throw new AppError(404, "Cliente não encontrado.");
  return c.json(client);
});

clients.put("/:id", async (c) => {
  const id = parseId(c.req.param("id"));
  const input = parseBody(updateClientSchema, await readJson(c));

  const current = await c.env.DB.prepare("SELECT * FROM clients WHERE id = ?")
    .bind(id)
    .first<ClientRow>();
  if (!current) throw new AppError(404, "Cliente não encontrado.");

  const passwordHash = input.password ? await hashPassword(input.password) : current.password_hash;

  try {
    const updated = await c.env.DB.prepare(
      `UPDATE clients SET name = ?, email = ?, password_hash = ? WHERE id = ? RETURNING ${PUBLIC_COLUMNS}`,
    )
      .bind(input.name ?? current.name, input.email ?? current.email, passwordHash, id)
      .first<PublicClient>();
    return c.json(updated);
  } catch (error) {
    if (isUniqueViolation(error)) throw new AppError(409, EMAIL_TAKEN);
    throw error;
  }
});

clients.delete("/:id", async (c) => {
  const id = parseId(c.req.param("id"));
  const removed = await c.env.DB.prepare("DELETE FROM clients WHERE id = ? RETURNING id")
    .bind(id)
    .first<{ id: number }>();
  if (!removed) throw new AppError(404, "Cliente não encontrado.");
  return c.body(null, 204);
});
