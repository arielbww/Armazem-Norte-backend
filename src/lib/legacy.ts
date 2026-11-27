import type { Context } from "hono";
import { AppError } from "./errors";

/**
 * Rotas /clients existem para atender ao enunciado e aos testes. Em produção,
 * ALLOW_LEGACY_ROUTES=false desliga o acesso público sem autenticação.
 */
export async function requireLegacyRoutes(c: Context, next: () => Promise<void>): Promise<void> {
  const enabled = (c.env as { ALLOW_LEGACY_ROUTES?: string }).ALLOW_LEGACY_ROUTES;
  if (enabled === "false") throw new AppError(404, "Rota não encontrada.");
  await next();
}
