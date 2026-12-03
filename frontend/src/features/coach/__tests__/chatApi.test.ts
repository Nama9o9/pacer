import { sendMessage } from '@/features/coach/chatApi';
import { supabase } from '@/utils/supabase';

/**
 * Senden an den Coach (Edge Function coach-chat). Supabase ist gemockt:
 * keine echten Aufrufe, kein Gemini.
 */
jest.mock('@/utils/supabase', () => ({
  supabase: { from: jest.fn(), rpc: jest.fn(), functions: { invoke: jest.fn() } },
}));

const CONVERSATION_ID = '20000000-0000-4000-8000-000000000001';
const PLAN_REVIEW_ID = '30000000-0000-4000-8000-000000000001';

function makeChatResponse() {
  return {
    conversation: { coach_conversation_id: CONVERSATION_ID, title: 'Warum soll ich ruhig anlaufen?' },
    messages: [
      { coach_message_id: 'm1', role: 'assistant', content: 'Lauf am Samstag ruhig an.', created_at: '2026-12-03T17:45:00Z' },
      { coach_message_id: 'm2', role: 'user', content: 'Warum soll ich ruhig anlaufen?', created_at: '2026-12-03T18:10:00Z' },
      { coach_message_id: 'm3', role: 'assistant', content: 'Dein Tempolauf war sehr hart.', created_at: '2026-12-03T18:10:03Z' },
    ],
  };
}

beforeEach(() => {
  jest.mocked(supabase.functions.invoke).mockReset();
  jest.mocked(supabase.functions.invoke).mockResolvedValue({ data: makeChatResponse(), error: null } as never);
});

describe('sendMessage', () => {
  it('schickt eine Frage zu einem Tipp mit plan_review_id, damit der neue Chat mit dem Tipp beginnt', async () => {
    const result = await sendMessage('Warum soll ich ruhig anlaufen?', null, PLAN_REVIEW_ID);

    expect(supabase.functions.invoke).toHaveBeenCalledWith('coach-chat', {
      body: { message: 'Warum soll ich ruhig anlaufen?', plan_review_id: PLAN_REVIEW_ID },
    });
    expect(result.ok && result.messages[0].content).toBe('Lauf am Samstag ruhig an.');
  });

  it('schickt im bestehenden Chat nur die conversation_id, auch wenn eine Rückmeldung übergeben wird', async () => {
    await sendMessage('Und am Sonntag?', CONVERSATION_ID, PLAN_REVIEW_ID);

    expect(supabase.functions.invoke).toHaveBeenCalledWith('coach-chat', {
      body: { message: 'Und am Sonntag?', conversation_id: CONVERSATION_ID },
    });
  });

  it('schickt ohne Chat und ohne Rückmeldung nur die Nachricht', async () => {
    await sendMessage('Was steht heute an?', null);

    expect(supabase.functions.invoke).toHaveBeenCalledWith('coach-chat', { body: { message: 'Was steht heute an?' } });
  });
});
