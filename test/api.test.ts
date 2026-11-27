import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import app from "../src/index";
import { verifyPassword } from "../src/lib/password";
import { PRODUCTS, call, createClient, external, mockFakeStore, resetDatabase } from "./helpers";

beforeEach(async () => {
  external.reset();
  mockFakeStore();
  await resetDatabase();
});

afterEach(() => {
  external.reset();
});

describe("clientes", () => {
  it("1. cadastra um cliente sem expor a senha", async () => {
    const response = await call("POST", "/clients", {
      name: "Ana Souza",
      email: "ANA@example.com",
      password: "segredo123",
    });
    expect(response.status).toBe(201);
    const body = (await response.json()) as Record<string, unknown>;
    expect(body).toMatchObject({ name: "Ana Souza", email: "ana@example.com" });
    expect(body.id).toBeTypeOf("number");
    expect(body).not.toHaveProperty("password");
    expect(body).not.toHaveProperty("password_hash");
  });

  it("2. consulta cliente por id, lista clientes e responde 404 quando não existe", async () => {
    const client = await createClient();

    const found = await call("GET", `/clients/${client.id}`);
    expect(found.status).toBe(200);
    expect(await found.json()).toMatchObject({ id: client.id, email: "ana@example.com" });

    const list = await call("GET", "/clients");
    expect(list.status).toBe(200);
    const rows = (await list.json()) as Array<Record<string, unknown>>;
    expect(rows).toHaveLength(1);
    expect(rows[0]).not.toHaveProperty("password_hash");

    expect((await call("GET", "/clients/9999")).status).toBe(404);
  });

  it("3. atualiza nome, e-mail e senha com novo hash", async () => {
    const client = await createClient();
    const before = await env.DB.prepare("SELECT password_hash FROM clients WHERE id = ?")
      .bind(client.id)
      .first<{ password_hash: string }>();

    const response = await call("PUT", `/clients/${client.id}`, {
      name: "Ana Souza Lima",
      email: "ana.lima@example.com",
      password: "novasenha456",
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ name: "Ana Souza Lima", email: "ana.lima@example.com" });

    const after = await env.DB.prepare("SELECT password_hash FROM clients WHERE id = ?")
      .bind(client.id)
      .first<{ password_hash: string }>();
    expect(after!.password_hash).not.toBe(before!.password_hash);
    expect(await verifyPassword("novasenha456", after!.password_hash)).toBe(true);
    expect(await verifyPassword("segredo123", after!.password_hash)).toBe(false);

    expect((await call("PUT", "/clients/9999", { name: "Fulano" })).status).toBe(404);
  });

  it("4. exclui cliente e remove os favoritos em cascata", async () => {
    const client = await createClient();
    await call("POST", `/clients/${client.id}/favorites`, { product_id: 1 });

    const response = await call("DELETE", `/clients/${client.id}`);
    expect(response.status).toBe(204);
    expect((await call("GET", `/clients/${client.id}`)).status).toBe(404);

    const orphans = await env.DB.prepare("SELECT COUNT(*) AS total FROM favorites").first<{ total: number }>();
    expect(orphans!.total).toBe(0);
    expect((await call("DELETE", `/clients/${client.id}`)).status).toBe(404);
  });

  it("responde 409 para e-mail já cadastrado", async () => {
    await createClient();
    const response = await call("POST", "/clients", {
      name: "Outra Ana",
      email: "ana@example.com",
      password: "outrasenha1",
    });
    expect(response.status).toBe(409);

    const second = await createClient({ email: "bia@example.com", name: "Bia" });
    const conflict = await call("PUT", `/clients/${second.id}`, { email: "ana@example.com" });
    expect(conflict.status).toBe(409);
  });

  it("responde 400 para dados inválidos e JSON malformado", async () => {
    const invalidEmail = await call("POST", "/clients", { name: "Ana", email: "nao-e-email", password: "segredo123" });
    expect(invalidEmail.status).toBe(400);
    const body = (await invalidEmail.json()) as { error: { details: Array<{ field: string }> } };
    expect(body.error.details.map((detail) => detail.field)).toContain("email");

    expect((await call("POST", "/clients", {})).status).toBe(400);
    expect((await call("POST", "/clients", { name: "Ana", email: "a@b.com", password: "curta" })).status).toBe(400);
    expect((await call("PUT", "/clients/1", {})).status).toBe(400);
    expect((await call("GET", "/clients/abc")).status).toBe(400);

    const malformed = await call("POST", "/clients", undefined, { "Content-Type": "application/json" });
    expect(malformed.status).toBe(400);
  });

  it("persiste no D1 com a senha protegida por hash PBKDF2", async () => {
    const client = await createClient();
    const row = await env.DB.prepare("SELECT * FROM clients WHERE id = ?")
      .bind(client.id)
      .first<{ name: string; email: string; password_hash: string; created_at: string }>();

    expect(row).toMatchObject({ name: "Ana Souza", email: "ana@example.com" });
    expect(row!.created_at).toBeTruthy();
    expect(row!.password_hash).toMatch(/^pbkdf2_sha256\$100000\$/);
    expect(row!.password_hash).not.toContain("segredo123");
    expect(await verifyPassword("segredo123", row!.password_hash)).toBe(true);
  });
});

describe("produtos e categorias", () => {
  it("5. consulta produtos, filtra por categoria e busca um produto", async () => {
    const list = await call("GET", "/products");
    expect(list.status).toBe(200);
    expect(await list.json()).toHaveLength(PRODUCTS.length);

    const filtered = await call("GET", "/products?category=men's%20clothing");
    expect(filtered.status).toBe(200);
    expect(await filtered.json()).toMatchObject([{ id: 1 }]);

    const single = await call("GET", "/products/2");
    expect(single.status).toBe(200);
    expect(await single.json()).toMatchObject({ id: 2, title: "Anel de prata" });

    expect((await call("GET", "/products/999")).status).toBe(404);
  });

  it("6. consulta as categorias", async () => {
    const response = await call("GET", "/categories");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(["electronics", "jewelery", "men's clothing"]);
  });

  it("responde 502 quando a Fake Store API falha", async () => {
    external.failAll = true;
    expect((await call("GET", "/products")).status).toBe(502);
    expect((await call("GET", "/products/1")).status).toBe(502);
    expect((await call("GET", "/categories")).status).toBe(502);

    const client = await createClient();
    expect((await call("POST", `/clients/${client.id}/favorites`, { product_id: 1 })).status).toBe(502);
  });
});

describe("favoritos", () => {
  it("7. adiciona um produto aos favoritos", async () => {
    const client = await createClient();
    const response = await call("POST", `/clients/${client.id}/favorites`, { product_id: 2 });
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({
      client_id: client.id,
      product_id: 2,
      product: { id: 2, title: "Anel de prata" },
    });

    const row = await env.DB.prepare("SELECT * FROM favorites WHERE client_id = ? AND product_id = ?")
      .bind(client.id, 2)
      .first();
    expect(row).not.toBeNull();
  });

  it("valida cliente, produto e payload ao favoritar", async () => {
    const client = await createClient();
    expect((await call("POST", "/clients/9999/favorites", { product_id: 1 })).status).toBe(404);
    expect((await call("POST", `/clients/${client.id}/favorites`, { product_id: 999 })).status).toBe(404);
    expect((await call("POST", `/clients/${client.id}/favorites`, { product_id: "abc" })).status).toBe(400);
    expect((await call("POST", `/clients/${client.id}/favorites`, {})).status).toBe(400);
  });

  it("8. lista favoritos enriquecidos com os dados do produto", async () => {
    const client = await createClient();
    await call("POST", `/clients/${client.id}/favorites`, { product_id: 1 });
    await call("POST", `/clients/${client.id}/favorites`, { product_id: 3 });

    const response = await call("GET", `/clients/${client.id}/favorites`);
    expect(response.status).toBe(200);
    const items = (await response.json()) as Array<{ product_id: number; product: { title: string } }>;
    expect(items).toHaveLength(2);
    expect(items.map((item) => item.product_id).sort()).toEqual([1, 3]);
    expect(items.find((item) => item.product_id === 3)!.product.title).toBe("SSD portátil");

    expect((await call("GET", "/clients/9999/favorites")).status).toBe(404);
  });

  it("lista favoritos mesmo quando um produto falha na API externa", async () => {
    const client = await createClient();
    await call("POST", `/clients/${client.id}/favorites`, { product_id: 1 });
    await call("POST", `/clients/${client.id}/favorites`, { product_id: 2 });

    external.failProductIds.add(2);
    const response = await call("GET", `/clients/${client.id}/favorites`);
    expect(response.status).toBe(200);
    const items = (await response.json()) as Array<{ product_id: number; product: unknown; unavailable?: boolean }>;
    expect(items.find((item) => item.product_id === 1)!.product).not.toBeNull();
    expect(items.find((item) => item.product_id === 2)).toMatchObject({ product: null, unavailable: true });
  });

  it("9. remove um favorito e responde 404 quando o vínculo não existe", async () => {
    const client = await createClient();
    await call("POST", `/clients/${client.id}/favorites`, { product_id: 1 });

    const removed = await call("DELETE", `/clients/${client.id}/favorites/1`);
    expect(removed.status).toBe(204);

    const list = (await (await call("GET", `/clients/${client.id}/favorites`)).json()) as unknown[];
    expect(list).toHaveLength(0);
    expect((await call("DELETE", `/clients/${client.id}/favorites/1`)).status).toBe(404);
  });

  it("10. bloqueia favorito duplicado com 409", async () => {
    const client = await createClient();
    expect((await call("POST", `/clients/${client.id}/favorites`, { product_id: 1 })).status).toBe(201);
    expect((await call("POST", `/clients/${client.id}/favorites`, { product_id: 1 })).status).toBe(409);

    const other = await createClient({ email: "bia@example.com", name: "Bia" });
    expect((await call("POST", `/clients/${other.id}/favorites`, { product_id: 1 })).status).toBe(201);

    const total = await env.DB.prepare("SELECT COUNT(*) AS total FROM favorites WHERE product_id = 1").first<{
      total: number;
    }>();
    expect(total!.total).toBe(2);
  });
});

describe("autenticação do comprador", () => {
  function cookieOf(response: Response): string {
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    expect(cookie).toContain("armazem_session=");
    return cookie!;
  }

  it("em HTTPS usa cookie Secure e SameSite=None para o front no Pages", async () => {
    const response = await app.request(
      "https://armazem-norte-api.example.com/auth/register",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Ana", email: "ana@example.com", password: "segredo123" }),
      },
      env,
    );
    expect(response.status).toBe(201);
    const cookie = response.headers.get("set-cookie") ?? "";
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("Secure");
    expect(cookie).toContain("SameSite=None");
  });

  it("registra uma conta, mantém a sessão e faz logout", async () => {
    const registered = await call("POST", "/auth/register", {
      name: "Ana Souza",
      email: "ANA@example.com",
      password: "segredo123",
    });
    expect(registered.status).toBe(201);
    expect(await registered.json()).toMatchObject({ name: "Ana Souza", email: "ana@example.com" });
    const cookie = cookieOf(registered);

    const anon = await call("GET", "/auth/me");
    expect(anon.status).toBe(200);
    expect(await anon.json()).toBeNull();

    const me = await call("GET", "/auth/me", undefined, { Cookie: cookie });
    expect(me.status).toBe(200);
    expect(await me.json()).not.toHaveProperty("password_hash");

    const logout = await call("POST", "/auth/logout", undefined, { Cookie: cookie });
    expect(logout.status).toBe(204);
    expect(logout.headers.get("set-cookie")).toContain("armazem_session=;");
  });

  it("faz login com senha correta e bloqueia credenciais erradas", async () => {
    await createClient();
    expect((await call("POST", "/auth/login", { email: "ana@example.com", password: "errada123" })).status).toBe(401);

    const login = await call("POST", "/auth/login", {
      email: "ANA@example.com",
      password: "segredo123",
    });
    expect(login.status).toBe(200);
    expect(await login.json()).toMatchObject({ name: "Ana Souza", email: "ana@example.com" });
    expect((await call("POST", "/auth/login", { email: "ana@example.com" })).status).toBe(400);
  });

  it("usa a sessão para a lista de desejos, sem id na URL", async () => {
    const ana = await call("POST", "/auth/register", {
      name: "Ana",
      email: "ana@example.com",
      password: "segredo123",
    });
    const bia = await call("POST", "/auth/register", {
      name: "Bia",
      email: "bia@example.com",
      password: "segredo123",
    });
    const cookieAna = cookieOf(ana);
    const cookieBia = cookieOf(bia);

    expect((await call("GET", "/favorites")).status).toBe(401);
    expect((await call("POST", "/favorites", { product_id: 1 })).status).toBe(401);
    expect((await call("POST", "/favorites", { product_id: 1 }, { Cookie: cookieAna })).status).toBe(201);

    const listAna = (await (await call("GET", "/favorites", undefined, { Cookie: cookieAna })).json()) as unknown[];
    const listBia = (await (await call("GET", "/favorites", undefined, { Cookie: cookieBia })).json()) as unknown[];
    expect(listAna).toHaveLength(1);
    expect(listBia).toHaveLength(0);
    expect((await call("DELETE", "/favorites/1", undefined, { Cookie: cookieBia })).status).toBe(404);
    expect((await call("DELETE", "/favorites/1", undefined, { Cookie: cookieAna })).status).toBe(204);
  });

  it("atualiza e exclui a própria conta pela sessão", async () => {
    const registered = await call("POST", "/auth/register", {
      name: "Ana Souza",
      email: "ana@example.com",
      password: "segredo123",
    });
    const cookie = cookieOf(registered);

    const updated = await call(
      "PUT",
      "/auth/me",
      { name: "Ana Souza Lima", password: "novasenha456" },
      { Cookie: cookie },
    );
    expect(updated.status).toBe(200);
    expect(await updated.json()).toMatchObject({ name: "Ana Souza Lima", email: "ana@example.com" });
    expect((await call("POST", "/auth/login", { email: "ana@example.com", password: "novasenha456" })).status).toBe(200);

    expect((await call("DELETE", "/auth/me", undefined, { Cookie: cookie })).status).toBe(204);
    expect(await (await call("GET", "/auth/me", undefined, { Cookie: cookie })).json()).toBeNull();
  });
});

describe("infraestrutura da API", () => {
  it("aceita CORS do front-end local e do Pages, e bloqueia outras origens", async () => {
    const local = await call("OPTIONS", "/clients", undefined, {
      Origin: "http://localhost:5173",
      "Access-Control-Request-Method": "POST",
    });
    expect(local.headers.get("Access-Control-Allow-Origin")).toBe("http://localhost:5173");
    expect(local.headers.get("Access-Control-Allow-Credentials")).toBe("true");

    const pages = await call("GET", "/", undefined, { Origin: "https://armazem-norte.pages.dev" });
    expect(pages.headers.get("Access-Control-Allow-Origin")).toBe("https://armazem-norte.pages.dev");

    const preview = await call("GET", "/", undefined, { Origin: "https://a1b2c3.armazem-norte.pages.dev" });
    expect(preview.headers.get("Access-Control-Allow-Origin")).toBe("https://a1b2c3.armazem-norte.pages.dev");

    const blocked = await call("GET", "/", undefined, { Origin: "https://malicioso.example.com" });
    expect(blocked.headers.get("Access-Control-Allow-Origin")).toBeNull();

    const lookalike = await call("GET", "/", undefined, { Origin: "https://armazem-norte.pages.dev.evil.com" });
    expect(lookalike.headers.get("Access-Control-Allow-Origin")).toBeNull();
  });

  it("responde 404 em JSON para rotas desconhecidas", async () => {
    const response = await call("GET", "/nao-existe");
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ error: { status: 404 } });
  });

  it("desliga as rotas legadas quando ALLOW_LEGACY_ROUTES=false", async () => {
    const envMutavel = env as unknown as { ALLOW_LEGACY_ROUTES: string };
    const original = envMutavel.ALLOW_LEGACY_ROUTES;
    try {
      envMutavel.ALLOW_LEGACY_ROUTES = "false";
      expect((await call("GET", "/clients")).status).toBe(404);
      expect((await call("GET", "/clients/1/favorites")).status).toBe(404);
      expect((await call("GET", "/favorites")).status).toBe(401);
    } finally {
      envMutavel.ALLOW_LEGACY_ROUTES = original;
    }
  });
});
