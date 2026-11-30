import { FunctionsFetchError, FunctionsHttpError, FunctionsRelayError } from '@supabase/supabase-js';

import { FUNCTION_ERROR_FALLBACK, FUNCTION_NETWORK_ERROR, functionErrorMessage } from '@/utils/plan';
import { supabase } from '@/utils/supabase';

export type ApiFailure = { ok: false; code: string | null; message: string };

/**
 * Ruft eine Supabase Edge Function auf (mit dem Login-Token der App).
 * Statt einer Exception gibt es bei Fehlern Code und verständliche Meldung:
 * die deutsche Meldung der Function oder einen allgemeinen Text.
 */
export async function invokeFunction<T>(name: string, body: Record<string, unknown>): Promise<{ ok: true; data: T } | ApiFailure> {
  try {
    const { data, error } = await supabase.functions.invoke<T>(name, { body });
    if (!error && data) return { ok: true, data };
    return { ok: false, ...(await describeFunctionError(error)) };
  } catch (cause) {
    return { ok: false, ...(await describeFunctionError(cause)) };
  }
}

/** Fehler eines Function-Aufrufs → Code und deutsche Meldung */
async function describeFunctionError(error: unknown): Promise<{ code: string | null; message: string }> {
  if (error instanceof FunctionsHttpError) {
    // context ist die Response der Function mit { error: { code, message } }
    try {
      return functionErrorMessage(await (error.context as Response).json());
    } catch {
      return { code: null, message: FUNCTION_ERROR_FALLBACK };
    }
  }
  if (error instanceof FunctionsFetchError || error instanceof FunctionsRelayError) {
    return { code: null, message: FUNCTION_NETWORK_ERROR };
  }
  return { code: null, message: FUNCTION_ERROR_FALLBACK };
}
