import { env } from "cloudflare:workers";
import { vi } from "vitest";
import app from "../src/index";

export const PRODUCTS = [
  {
    id: 1,
    title: "Mochila de lona",
    price: 109.95,
    description: "Mochila para o dia a dia.",
    category: "men's clothing",
    image: "https://fakestoreapi.com/img/1.jpg",
    rating: { rate: 3.9, count: 120 },
  },
  {
    id: 2,
    title: "Anel de prata",
    price: 168,
    description: "Anel fino.",
    category: "jewelery",
    image: "https://fakestoreapi.com/img/2.jpg",
    rating: { rate: 4.4, count: 70 },
  },
  {
    id: 3,
    title: "SSD portátil",
    price: 64,
    description: "Armazenamento externo.",
    category: "electronics",
    image: "https://fakestoreapi.com/img/3.jpg",
    rating: { rate: 4.2, count: 203 },
  },
];

export const external = {
  failAll: false,
  failProductIds: new Set<number>(),
  reset() {
    this.failAll = false;
    this.failProductIds.clear();
  },
};

function json(data: unknown): Response {
  return new Response(JSON.stringify(data), { headers: { "Content-Type": "application/json" } });
}

export function mockFakeStore() {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const request = new Request(input as RequestInfo);
    const url = new URL(request.url);
    if (url.hostname !== "fakestoreapi.com") throw new Error(`Chamada inesperada: ${request.url}`);
    if (external.failAll) return new Response("erro", { status: 500 });

    const path = url.pathname;
    if (path === "/products") return json(PRODUCTS);
    if (path === "/products/categories") return json(["electronics", "jewelery", "men's clothing"]);

    const byCategory = path.match(/^\/products\/category\/(.+)$/);
    if (byCategory) {
      const category = decodeURIComponent(byCategory[1]!);
      return json(PRODUCTS.filter((product) => product.category === category));
    }

    const single = path.match(/^\/products\/(\d+)$/);
    if (single) {
      const id = Number(single[1]);
      if (external.failProductIds.has(id)) return new Response("erro", { status: 500 });
      const product = PRODUCTS.find((item) => item.id === id);
      return product ? json(product) : new Response("", { status: 200 });
    }
    return new Response("", { status: 404 });
  });
}

export async function resetDatabase() {
  await env.DB.batch([env.DB.prepare("DELETE FROM favorites"), env.DB.prepare("DELETE FROM clients")]);
}

export function call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  const init: RequestInit = { method, headers: { ...headers } };
  if (body !== undefined) {
    init.body = JSON.stringify(body);
    (init.headers as Record<string, string>)["Content-Type"] = "application/json";
  }
  return app.request(path, init, env);
}

export async function createClient(overrides: Partial<{ name: string; email: string; password: string }> = {}) {
  const response = await call("POST", "/clients", {
    name: "Ana Souza",
    email: "ana@example.com",
    password: "segredo123",
    ...overrides,
  });
  return (await response.json()) as { id: number; name: string; email: string; created_at: string };
}
