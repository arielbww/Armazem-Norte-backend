import { AppError } from "./errors";

const BASE_URL = "https://fakestoreapi.com";
const TIMEOUT_MS = 8000;

export interface Product {
  id: number;
  title: string;
  price: number;
  description: string;
  category: string;
  image: string;
  rating: { rate: number; count: number };
}

async function request<T>(path: string): Promise<T | null> {
  let response: Response;
  try {
    response = await fetch(`${BASE_URL}${path}`, {
      headers: { Accept: "application/json", "User-Agent": "armazem-norte-api/1.0" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cf: { cacheTtl: 300, cacheEverything: true },
    });
  } catch {
    throw new AppError(502, "Não foi possível consultar a Fake Store API.");
  }

  if (response.status === 404) return null;
  if (!response.ok) {
    throw new AppError(502, `A Fake Store API respondeu com status ${response.status}.`);
  }

  const text = await response.text();
  if (text.trim() === "" || text.trim() === "null") return null;

  try {
    return JSON.parse(text) as T;
  } catch {
    throw new AppError(502, "A Fake Store API retornou uma resposta inválida.");
  }
}

export async function listProducts(category?: string): Promise<Product[]> {
  const path = category ? `/products/category/${encodeURIComponent(category)}` : "/products";
  return (await request<Product[]>(path)) ?? [];
}

export function getProduct(id: number): Promise<Product | null> {
  return request<Product>(`/products/${id}`);
}

export async function listCategories(): Promise<string[]> {
  return (await request<string[]>("/products/categories")) ?? [];
}
