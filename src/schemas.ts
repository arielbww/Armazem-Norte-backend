import { z } from "zod";
import { AppError } from "./lib/errors";

const name = z
  .string({ error: "Informe o nome." })
  .trim()
  .min(1, "Informe o nome.")
  .max(120, "O nome deve ter no máximo 120 caracteres.");

const email = z
  .string({ error: "Informe o e-mail." })
  .trim()
  .toLowerCase()
  .pipe(z.email("Informe um e-mail válido."));

const password = z
  .string({ error: "Informe a senha." })
  .min(8, "A senha deve ter pelo menos 8 caracteres.")
  .max(128, "A senha deve ter no máximo 128 caracteres.");

export const createClientSchema = z.object({ name, email, password });

export const loginSchema = z.object({
  email,
  password: z.string({ error: "Informe a senha." }).min(1, "Informe a senha."),
});

export const updateClientSchema = z
  .object({ name: name.optional(), email: email.optional(), password: password.optional() })
  .refine((value) => Object.values(value).some((field) => field !== undefined), {
    message: "Informe ao menos um campo para atualizar: name, email ou password.",
  });

export const favoriteSchema = z.object({
  product_id: z.coerce
    .number({ error: "product_id deve ser um número inteiro positivo." })
    .int("product_id deve ser um número inteiro positivo.")
    .positive("product_id deve ser um número inteiro positivo."),
});

export function parseBody<T>(schema: z.ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body);
  if (!result.success) throw zodToAppError(result.error);
  return result.data;
}

export function parseId(value: string | undefined, label = "id"): number {
  const result = z.coerce.number().int().positive().safeParse(value);
  if (!result.success) throw new AppError(400, `O parâmetro ${label} deve ser um número inteiro positivo.`);
  return result.data;
}

export function zodToAppError(error: z.ZodError): AppError {
  const details = error.issues.map((issue) => ({
    field: issue.path.join("."),
    message: issue.message,
  }));
  return new AppError(400, "Dados inválidos.", details);
}
