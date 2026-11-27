import { AppError, isUniqueViolation } from "./errors";
import { getProduct, type Product } from "./fakestore";

export interface FavoriteRow {
  id: number;
  client_id: number;
  product_id: number;
  created_at: string;
}

export interface FavoriteWithProduct extends FavoriteRow {
  product: Product | null;
  unavailable?: boolean;
}

export async function ensureClient(db: D1Database, id: number): Promise<void> {
  const client = await db.prepare("SELECT id FROM clients WHERE id = ?").bind(id).first();
  if (!client) throw new AppError(404, "Cliente não encontrado.");
}

export async function addFavorite(
  db: D1Database,
  clientId: number,
  productId: number,
): Promise<FavoriteRow & { product: Product }> {
  await ensureClient(db, clientId);

  const product = await getProduct(productId);
  if (!product) throw new AppError(404, "Produto não encontrado na Fake Store API.");

  try {
    const created = await db.prepare(
      "INSERT INTO favorites (client_id, product_id) VALUES (?, ?) RETURNING id, client_id, product_id, created_at",
    )
      .bind(clientId, productId)
      .first<FavoriteRow>();
    return { ...created!, product };
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new AppError(409, "Este produto já está nos favoritos do cliente.");
    }
    throw error;
  }
}

export async function listFavorites(db: D1Database, clientId: number): Promise<FavoriteWithProduct[]> {
  await ensureClient(db, clientId);

  const { results } = await db
    .prepare("SELECT id, client_id, product_id, created_at FROM favorites WHERE client_id = ? ORDER BY id DESC")
    .bind(clientId)
    .all<FavoriteRow>();

  const lookups = await Promise.allSettled(results.map((row) => getProduct(row.product_id)));

  return results.map((row, index) => {
    const lookup = lookups[index]!;
    const product: Product | null = lookup.status === "fulfilled" ? lookup.value : null;
    return product ? { ...row, product } : { ...row, product: null, unavailable: true };
  });
}

export async function removeFavorite(db: D1Database, clientId: number, productId: number): Promise<void> {
  const removed = await db
    .prepare("DELETE FROM favorites WHERE client_id = ? AND product_id = ? RETURNING id")
    .bind(clientId, productId)
    .first<{ id: number }>();
  if (!removed) throw new AppError(404, "Favorito não encontrado para este cliente.");
}
