import { Hono } from "hono";
import { addFavorite, listFavorites, removeFavorite } from "../lib/favorites";
import { readJson } from "../lib/http";
import { requireClientId } from "../lib/session";
import { favoriteSchema, parseBody, parseId } from "../schemas";

export const myFavorites = new Hono<{ Bindings: Env }>();

myFavorites.post("/favorites", async (c) => {
  const clientId = await requireClientId(c);
  const { product_id: productId } = parseBody(favoriteSchema, await readJson(c));
  return c.json(await addFavorite(c.env.DB, clientId, productId), 201);
});

myFavorites.get("/favorites", async (c) => {
  const clientId = await requireClientId(c);
  return c.json(await listFavorites(c.env.DB, clientId));
});

myFavorites.delete("/favorites/:productId", async (c) => {
  const clientId = await requireClientId(c);
  const productId = parseId(c.req.param("productId"), "productId");
  await removeFavorite(c.env.DB, clientId, productId);
  return c.body(null, 204);
});
