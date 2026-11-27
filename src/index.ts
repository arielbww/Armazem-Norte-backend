import { Hono } from "hono";
import { cors } from "hono/cors";
import { ZodError } from "zod";
import { AppError } from "./lib/errors";
import { zodToAppError } from "./schemas";
import { auth } from "./routes/auth";
import { clients } from "./routes/clients";
import { favorites } from "./routes/favorites";
import { myFavorites } from "./routes/myFavorites";
import { categories, products } from "./routes/products";

const app = new Hono<{ Bindings: Env }>();

function isAllowedOrigin(origin: string, env: Env): boolean {
  const allowed = (env.ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  if (allowed.includes(origin)) return true;
  const project = (env.PAGES_PROJECT ?? "").replace(/[^a-z0-9-]/gi, "");
  if (!project) return false;
  return new RegExp(`^https://([a-z0-9-]+\\.)?${project}\\.pages\\.dev$`, "i").test(origin);
}

app.use(
  "*",
  cors({
    origin: (origin, c) => (isAllowedOrigin(origin, c.env) ? origin : null),
    allowMethods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allowHeaders: ["Content-Type"],
    credentials: true,
    maxAge: 86400,
  }),
);

app.get("/", (c) => c.json({ name: "Armazém Norte API", status: "ok" }));

app.route("/auth", auth);
app.route("/", myFavorites);
app.route("/clients", clients);
app.route("/clients", favorites);
app.route("/products", products);
app.route("/categories", categories);

app.notFound((c) => c.json({ error: { status: 404, message: "Rota não encontrada." } }, 404));

app.onError((error, c) => {
  const appError = error instanceof ZodError ? zodToAppError(error) : error;

  if (appError instanceof AppError) {
    if (appError.status >= 500) {
      console.error(JSON.stringify({ message: appError.message, path: c.req.path, status: appError.status }));
    }
    return c.json(
      { error: { status: appError.status, message: appError.message, details: appError.details } },
      appError.status,
    );
  }

  console.error(
    JSON.stringify({
      message: "unhandled error",
      path: c.req.path,
      error: error instanceof Error ? error.message : String(error),
    }),
  );
  return c.json({ error: { status: 500, message: "Erro interno do servidor." } }, 500);
});

export default app;
