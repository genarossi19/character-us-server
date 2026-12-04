import { z } from "zod";

export const emailSchema = z
  .string({ error: "Ingresa tu correo electrónico." })
  .trim()
  .max(254, { error: "El correo electrónico puede tener hasta 254 caracteres." })
  .email({ error: "Ingresa un correo electrónico válido." })
  .transform((value) => value.toLowerCase());

const passwordSchema = z
  .string({ error: "Ingresa una contraseña." })
  .refine((value) => Array.from(value).length >= 8, {
    error: "La contraseña debe tener al menos 8 caracteres.",
  })
  .refine((value) => Buffer.byteLength(value, "utf8") <= 72, {
    error: "La contraseña puede ocupar hasta 72 bytes en UTF-8.",
  })
  .refine((value) => !/[\x00-\x1f\x7f]/.test(value) && Buffer.from(value).toString("utf8") === value, {
    error: "La contraseña contiene caracteres no válidos.",
  });

export const newPasswordFields = {
  password: passwordSchema,
  confirmPassword: z.string({ error: "Confirma tu contraseña." }),
};

export function passwordsMatch({ password, confirmPassword }: { password: string; confirmPassword: string }): boolean {
  return password === confirmPassword;
}

export const passwordMismatch = {
  error: "Las contraseñas no coinciden.",
  path: ["confirmPassword"],
};

export function validationErrors(error: z.ZodError): Record<string, string[]> {
  return z.flattenError(error).fieldErrors;
}
