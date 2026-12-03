import { assertEquals } from '@std/assert';
import { z } from 'zod';

import { buildRequestBody, toGeminiJsonSchema } from '../request.ts';

Deno.test('toGeminiJsonSchema: entfernt $schema, pattern, Längen, Array-Grenzen und sichere Ganzzahl-Grenzen', () => {
  const schema = z.object({
    datum: z.iso.date().describe('Ein Datum'),
    distanzM: z.number().int().positive().max(100_000),
    text: z.string().min(1).max(200),
    typ: z.enum(['easy', 'race']),
    liste: z.array(z.object({ n: z.number().int() })).min(1).max(3),
  });

  const result = toGeminiJsonSchema(schema);

  assertEquals(result.$schema, undefined);
  const properties = result.properties as Record<string, Record<string, unknown>>;
  assertEquals(properties.datum, { type: 'string', format: 'date', description: 'Ein Datum' });
  assertEquals(properties.distanzM, { type: 'integer', maximum: 100_000 });
  assertEquals(properties.text, { type: 'string' });
  assertEquals(properties.typ, { type: 'string', enum: ['easy', 'race'] });
  // Array-Grenzen sprengen bei größeren Schemas das Zustandsbudget von Gemini
  assertEquals(properties.liste.minItems, undefined);
  assertEquals(properties.liste.maxItems, undefined);
  assertEquals(properties.liste.items, {
    type: 'object',
    properties: { n: { type: 'integer' } },
    required: ['n'],
    additionalProperties: false,
  });
  assertEquals(result.required, ['datum', 'distanzM', 'text', 'typ', 'liste']);
});

Deno.test('toGeminiJsonSchema: Eigenschaften mit reservierten Namen bleiben erhalten', () => {
  // "pattern" ist hier ein Feldname, kein Schlüsselwort, und muss bleiben
  const result = toGeminiJsonSchema(z.object({ pattern: z.string(), type: z.string() }));

  assertEquals(Object.keys(result.properties as object), ['pattern', 'type']);
});

Deno.test('buildRequestBody: functionCallingMode setzt toolConfig, ohne Angabe fehlt es', () => {
  const base = {
    label: 'test',
    systemInstruction: 'System',
    messages: [{ role: 'user' as const, content: 'Hallo' }],
    functionDeclarations: [{ name: 'no_action', description: 'Nichts tun', parameters: z.object({ text: z.string() }) }],
  };

  assertEquals(buildRequestBody({ ...base, functionCallingMode: 'ANY' }).toolConfig, {
    functionCallingConfig: { mode: 'ANY' },
  });
  assertEquals(buildRequestBody(base).toolConfig, undefined);
});
