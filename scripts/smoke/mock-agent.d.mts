// Type declarations for the scripted agent (mock-agent.mjs), for the tests that use its messages.
type Message = Record<string, unknown> & { type: string };
export const message: {
  metadata(): Message;
  userTranscript(text: string, eventId?: number): Message;
  agentResponse(text: string, eventId?: number): Message;
  audio(eventId: number, ms: number, options?: { text?: string; isLast?: boolean | null }): Message;
};
