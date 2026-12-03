// Einstiegspunkt der Edge Function review-plan; die Logik steht in handler.ts (testbar ohne Server)
import { callGemini } from '../_shared/ai/mod.ts';
import {
  authenticate,
  createAdminClient,
  createAiWriter,
  createUserClient,
  readSupabaseEnv,
} from '../_shared/supabase/mod.ts';
import { createReviewReader } from './data.ts';
import { createReviewPlanHandler } from './handler.ts';

const getEnv = (name: string) => Deno.env.get(name);

const handler = createReviewPlanHandler({
  now: () => Date.now(),
  getEnv,
  authenticate: (req) => {
    const env = readSupabaseEnv(getEnv);
    return authenticate(req, (token) => createUserClient(env, token));
  },
  createReader: createReviewReader,
  // Secret Key nur hier und nur über den Writer (user_id aus dem geprüften Token)
  createWriter: (userId) => createAiWriter(createAdminClient(readSupabaseEnv(getEnv)), userId),
  callGemini: (options) => callGemini(options),
  log: (entry) => console.log(JSON.stringify(entry)),
});

Deno.serve(handler);
