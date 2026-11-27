import { Hono } from "hono";
import { AppError } from "../lib/errors";
import { getProduct, listCategories, listProducts } from "../lib/fakestore";
import { parseId } from "../schemas";

export const products = new Hono<{ Bindings: Env }>();

products.get("/", async (c) => {
  const category = c.req.query("category")?.trim();
  return c.json(await listProducts(category || undefined));
});

products.get("/:id", async (c) => {
  const id = parseId(c.req.param("id"));
  const product = await getProduct(id);
  if (!product) throw new AppError(404, "Produto não encontrado.");
  return c.json(product);
});

export const categories = new Hono<{ Bindings: Env }>();

categories.get("/", async (c) => c.json(await listCategories()));
