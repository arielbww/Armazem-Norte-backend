import type { Context } from "hono";
import { AppError } from "./errors";

export async function readJson(c: Context): Promise<unknown> {
  try {
    return await c.req.json();
  } catch {
    throw new AppError(400, "O corpo da requisição deve ser um JSON válido.");
  }
}
