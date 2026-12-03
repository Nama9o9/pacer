import { z } from 'zod';

import type { ChatMessage, GeminiOptions } from './types.ts';

/**
 * Schlüsselwörter, die an Gemini gehen. Grundlage ist die Liste aus der Doku
 * (Structured output, Stand 22.11.2026), aber ohne minItems und maxItems:
 * Mit dem Plan-Schema ab plan-v2 lehnte Gemini Array-Längengrenzen mit
 * „schema produces a constraint that has too many states“ (HTTP 400) ab.
 * Alles andere wird entfernt; zod prüft die volle Definition danach trotzdem.
 */
const GEMINI_SCHEMA_KEYWORDS = new Set([
  'type',
  'title',
  'description',
  'properties',
  'required',
  'additionalProperties',
  'enum',
  'format',
  'minimum',
  'maximum',
  'items',
  'prefixItems',
  'anyOf',
  '$ref',
  '$defs',
]);

/** Schlüssel, deren Wert eine Map aus Name → Schema ist */
const SCHEMA_MAPS = new Set(['properties', '$defs']);

/**
 * Entfernt nicht unterstützte Angaben rekursiv. Laut Doku blähen z. B.
 * pattern-Regexe und riesige Zahlengrenzen den internen Zustandsautomaten
 * auf; zu komplexe Schemas lehnt Gemini mit 400 ab. Die vollständige
 * Prüfung macht danach ohnehin zod.
 */
function simplifySchema(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(simplifySchema);
  if (node === null || typeof node !== 'object') return node;

  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(node)) {
    if (!GEMINI_SCHEMA_KEYWORDS.has(key)) continue;
    // Von zod gesetzte Grenzen der sicheren Ganzzahlen bringen nichts
    if ((key === 'maximum' && value === Number.MAX_SAFE_INTEGER) || (key === 'minimum' && value === Number.MIN_SAFE_INTEGER)) {
      continue;
    }
    if (SCHEMA_MAPS.has(key) && value && typeof value === 'object') {
      result[key] = Object.fromEntries(Object.entries(value).map(([name, schema]) => [name, simplifySchema(schema)]));
    } else {
      result[key] = simplifySchema(value);
    }
  }
  return result;
}

/**
 * Wandelt ein zod-Schema in das JSON-Schema für Gemini um.
 * So gibt es nur eine Schema-Definition: Gemini bekommt das JSON-Schema,
 * die Antwort wird gegen dasselbe zod-Schema geprüft. Dabei setzt zod auch
 * die entfernten Angaben (z. B. maxLength, pattern) durch.
 */
export function toGeminiJsonSchema(schema: z.ZodType): Record<string, unknown> {
  return simplifySchema(z.toJSONSchema(schema)) as Record<string, unknown>;
}

/** Rollen der App auf Gemini abbilden: assistant heißt dort model */
function toGeminiContent(message: ChatMessage) {
  return {
    role: message.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: message.content }],
  };
}

/**
 * Baut den Request-Body für generateContent (REST, v1beta).
 * Felder laut https://aistudio.google.com/api-reference/generate-content (Stand 22.11.2026)
 */
export function buildRequestBody(options: GeminiOptions): Record<string, unknown> {
  if (options.responseSchema && options.functionDeclarations?.length) {
    throw new Error('responseSchema und functionDeclarations nicht gleichzeitig verwenden.');
  }

  const generationConfig: Record<string, unknown> = {};
  if (options.responseSchema) {
    generationConfig.responseMimeType = 'application/json';
    generationConfig.responseJsonSchema = toGeminiJsonSchema(options.responseSchema);
  }
  if (options.thinkingLevel) {
    generationConfig.thinkingConfig = { thinkingLevel: options.thinkingLevel };
  }

  const body: Record<string, unknown> = {
    systemInstruction: { parts: [{ text: options.systemInstruction }] },
    contents: options.messages.map(toGeminiContent),
  };

  if (Object.keys(generationConfig).length > 0) {
    body.generationConfig = generationConfig;
  }

  if (options.functionDeclarations?.length) {
    body.tools = [
      {
        functionDeclarations: options.functionDeclarations.map((declaration) => ({
          name: declaration.name,
          description: declaration.description,
          parametersJsonSchema: toGeminiJsonSchema(declaration.parameters),
        })),
      },
    ];
    if (options.functionCallingMode) {
      body.toolConfig = { functionCallingConfig: { mode: options.functionCallingMode } };
    }
  }

  return body;
}
