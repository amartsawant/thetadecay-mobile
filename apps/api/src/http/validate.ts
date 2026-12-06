// Zod validation at the edge. A failed parse is a 400 with the field names, never a 500.
import type { FastifyReply } from 'fastify';
import type { z } from 'zod';

export async function parseOr400<S extends z.ZodType>(
  schema: S,
  value: unknown,
  reply: FastifyReply,
): Promise<z.infer<S> | undefined> {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  const fields = result.error.issues.map((i) => i.path.join('.') || '(body)').join(', ');
  await reply.code(400).send({ error: 'invalid_input', message: `Check these fields: ${fields}` });
  return undefined;
}
