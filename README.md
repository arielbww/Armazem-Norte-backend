# Armazém Norte API

API REST da atividade prática **Cadastro de Clientes e Gerenciamento de Produtos Favoritos**. Produtos vêm da [Fake Store API](https://fakestoreapi.com); clientes e favoritos ficam no Cloudflare D1. Publicação em Cloudflare Workers.

O front-end da loja é um projeto separado (`frontend/`) e consome somente esta API.

## Stack

- TypeScript, Hono e Zod
- Cloudflare Workers + Cloudflare D1 + Wrangler
- Web Crypto API: PBKDF2-SHA-256 para senhas e HMAC-SHA-256 para cookie de sessão
- Vitest com `@cloudflare/vitest-plugin` (D1 em memória, Fake Store API simulada)

## Estrutura

```
backend/
├── src/
│   ├── index.ts              app Hono, CORS, erros globais
│   ├── schemas.ts            validação com Zod
│   ├── routes/               auth, clients, products, favorites, myFavorites
│   └── lib/                  errors, fakestore, favorites, legacy, password, session
├── migrations/
│   ├── 0001_create_clients.sql
│   └── 0002_create_favorites.sql
├── test/                     24 testes no runtime do Workers
├── docs/                     coleções Postman/Insomnia e REST Client
├── .dev.vars.example         modelo da chave local da sessão
├── wrangler.jsonc            config do Worker
└── worker-configuration.d.ts tipos gerados por `wrangler types`
```

## Banco

```sql
CREATE TABLE clients (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  name          TEXT NOT NULL,
  email         TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE favorites (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id  INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (client_id, product_id)
);
```

Hash no formato `pbkdf2_sha256$100000$<salt>$<hash>`, com salt aleatório de 16 bytes. A senha em texto nunca é persistida nem devolvida.

## Rodando localmente

Pré-requisito: Node.js 20+.

```bash
cd backend
npm install
cp .dev.vars.example .dev.vars
npm run db:migrate:local
npm run dev
```

API em `http://localhost:8787`. O D1 local fica em `.wrangler/`; para zerar, apague a pasta e rode as migrations de novo.

`.dev.vars` está no `.gitignore`. `SESSION_SECRET` não existe em `wrangler.jsonc`: local vem de `.dev.vars`, nos testes de `vitest.config.ts`, e em produção de `wrangler secret put SESSION_SECRET`.

## Testes

```bash
npm test
npm run typecheck
npm run types   # regenera worker-configuration.d.ts após mudar wrangler.jsonc
```

Os 24 testes cobrem os 10 requisitos funcionais da atividade, autenticação do comprador, isolamento da lista de desejos, validação Zod, hash PBKDF2 no D1, CORS, `502` da Fake Store API e desativação das rotas legadas.

## Endpoints

Erros seguem sempre:

```json
{
  "error": {
    "status": 400,
    "message": "Dados inválidos.",
    "details": [{ "field": "email", "message": "Informe um e-mail válido." }]
  }
}
```

`details` aparece só em erro de validação.

### Conta do comprador

| Método | Rota | Descrição |
|---|---|---|
| `POST` | `/auth/register` | Cria conta e já define a sessão. `201`, `400`, `409` |
| `POST` | `/auth/login` | Entra com e-mail/senha. `200`, `400`, `401` |
| `POST` | `/auth/logout` | Limpa o cookie. `204` |
| `GET` | `/auth/me` | Dados públicos da sessão ou `null`. `200` |
| `PUT` | `/auth/me` | Atualiza nome, e-mail e/ou senha. `200`, `400`, `401`, `409` |
| `DELETE` | `/auth/me` | Exclui conta e favoritos em cascata. `204`, `401` |

Sessão em cookie `armazem_session`, assinado com HMAC, `HttpOnly`, válido por 7 dias. Em HTTPS usa `Secure; SameSite=None`, necessário porque o Pages e o Worker são sites diferentes; em HTTP local usa `SameSite=Lax`.

### Lista de desejos da sessão

| Método | Rota | Descrição |
|---|---|---|
| `POST` | `/favorites` | Favorita produto. `201`, `400`, `401`, `404`, `409`, `502` |
| `GET` | `/favorites` | Lista favoritos com dados do produto. `200`, `401` |
| `DELETE` | `/favorites/:productId` | Remove favorito. `204`, `400`, `401`, `404` |

Produto indisponível na Fake Store API continua na lista com `product: null` e `unavailable: true`.

### Catálogo

| Método | Rota | Descrição |
|---|---|---|
| `GET` | `/products` | Lista produtos; aceita `?category=...` |
| `GET` | `/products/:id` | Detalhe do produto. `404` se inexistente |
| `GET` | `/categories` | Lista categorias |

### Rotas legadas `/clients`

Exigidas pelo enunciado e mantidas para compatibilidade com a coleção de testes antiga. O front-end não as usa.

| Método | Rota | Descrição |
|---|---|---|
| `POST` | `/clients` | Cadastra cliente |
| `GET` | `/clients` | Lista clientes |
| `GET` | `/clients/:id` | Busca cliente |
| `PUT` | `/clients/:id` | Atualiza cliente |
| `DELETE` | `/clients/:id` | Exclui cliente |
| `POST` | `/clients/:id/favorites` | Favorita produto |
| `GET` | `/clients/:id/favorites` | Lista favoritos |
| `DELETE` | `/clients/:id/favorites/:productId` | Remove favorito |

Essas rotas são públicas por definição. `ALLOW_LEGACY_ROUTES=true` (padrão) mantém compatibilidade com avaliação/Postman. Em uma API pública sem essas rotas, use `ALLOW_LEGACY_ROUTES=false`: elas passam a responder `404`, enquanto `/auth`, `/favorites`, `/products` e `/categories` continuam normais.

## CORS

Origens aceitas:

- `http://localhost:5173` e `http://127.0.0.1:5173`;
- lista em `ALLOWED_ORIGINS` (separada por vírgula);
- `https://<PAGES_PROJECT>.pages.dev` e previews `https://<hash>.<PAGES_PROJECT>.pages.dev`.

Deploy atual do front: `https://armazem-norte-frontend.arielnunes124.workers.dev`, incluído em `ALLOWED_ORIGINS`.

Respostas incluem `Access-Control-Allow-Credentials: true`, necessário para o cookie.

## Publicando

```bash
cd backend
npx wrangler login
npx wrangler d1 create armazem-norte-db
```

Copie o `database_id` retornado para `d1_databases[0].database_id` em `wrangler.jsonc` (o valor de exemplo não funciona).

Depois:

```bash
npx wrangler secret put SESSION_SECRET
# opcional em produção: troque ALLOW_LEGACY_ROUTES para "false" em wrangler.jsonc
npm run db:migrate:remote
npm run deploy
npm run types
```

Wrangler mostra a URL `https://armazem-norte-api.<conta>.workers.dev`. Ajuste `ALLOWED_ORIGINS`/`PAGES_PROJECT` se o projeto Pages receber outro domínio e rode `npm run deploy` de novo.

## Coleções de teste manual

`docs/armazem-norte.postman_collection.json` (Postman/Insomnia) e `docs/armazem-norte.http` (REST Client). `baseUrl` já vem apontando para o Worker publicado; ajuste só `clientId` (retorno do cadastro) e `productId`. Para o fluxo do comprador, chame `/auth/register` ou `/auth/login` e mantenha o cookie `armazem_session` (`curl -c cookies.txt` / `-b cookies.txt`).
