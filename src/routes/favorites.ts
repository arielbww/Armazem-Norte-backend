import { Hono } from "hono";
import { addFavorite, listFavorites, removeFavorite } from "../lib/favorites";
import { requireLegacyRoutes } from "../lib/legacy";
import { readJson } from "../lib/http";
import { favoriteSchema, parseBody, parseId } from "../schemas";

/**
 * Rotas legadas, mantidas apenas para compatibilidade com a API antiga e os
 * testes existentes. O front-end usa /favorites com a sessão do cliente logado.
 */
export const favorites = new Hono<{ Bindings: Env }>();

favorites.use("*", requireLegacyRoutes);

favorites.post("/:id/favorites", async (c) => {
  const clientId = parseId(c.req.param("id"));
  const { product_id: productId } = parseBody(favoriteSchema, await readJson(c));
  return c.json(await addFavorite(c.env.DB, clientId, productId), 201);
});

favorites.get("/:id/favorites", async (c) => {
  const clientId = parseId(c.req.param("id"));
  return c.json(await listFavorites(c.env.DB, clientId));
});

favorites.delete("/:id/favorites/:productId", async (c) => {
  const clientId = parseId(c.req.param("id"));
  const productId = parseId(c.req.param("productId"), "productId");
  await removeFavorite(c.env.DB, clientId, productId);
  return c.body(null, 204);
});
