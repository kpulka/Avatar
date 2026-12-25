/**
 * The scripted voice agent of the browser smoke check (run.mjs).
 *
 * It answers the WebSocket of the app with the messages that the ElevenLabs Agents protocol documents
 * (docs/2-elevenlabs-wss-integration.md), so this file also shows what a call looks like from the other side.
 * Playwright replaces the WebSocket inside the browser: nothing reaches the real service.
 */

const SAMPLE_RATE = 16_000;

/** A 180 Hz tone as base64 PCM: 16 bit, one channel. The mouth follows the letter times, so no voice is needed. */
function tone(ms) {
  const samples = Math.round((ms / 1000) * SAMPLE_RATE);
  const pcm = Buffer.alloc(samples * 2);
  for (let i = 0; i < samples; i++) {
    pcm.writeInt16LE(Math.round(6000 * Math.sin((2 * Math.PI * 180 * i) / SAMPLE_RATE)), i * 2);
  }
  return pcm.toString('base64');
}

/** The messages that the agent can send. */
export const message = {
  /** The first message of every call. It names the audio formats. */
  metadata: () => ({
    type: 'conversation_initiation_metadata',
    conversation_initiation_metadata_event: {
      conversation_id: 'smoke',
      agent_output_audio_format: `pcm_${SAMPLE_RATE}`,
      user_input_audio_format: `pcm_${SAMPLE_RATE}`,
    },
  }),

  /** What the visitor has said. It starts a new answer. */
  userTranscript: (text, eventId) => ({
    type: 'user_transcript',
    user_transcription_event: { user_transcript: text, event_id: eventId },
  }),

  /** The text of an answer. */
  agentResponse: (text, eventId) => ({
    type: 'agent_response',
    agent_response_event: { agent_response: text, event_id: eventId },
  }),

  /** One chunk of the voice with the time of each letter. Here the letters are spread evenly over the chunk. */
  audio: (eventId, ms, { text = 'Hello there', isLast = false } = {}) => {
    const letters = [...text];
    const letterMs = ms / letters.length;
    return {
      type: 'audio',
      audio_event: {
        audio_base_64: tone(ms),
        event_id: eventId,
        is_final: isLast,
        alignment: {
          chars: letters,
          char_start_times_ms: letters.map((_, i) => i * letterMs),
          char_durations_ms: letters.map(() => letterMs),
        },
      },
    };
  },
};

/** Lets the scripted agent answer every call of `page`. Returns the list of connections, the oldest first. */
export async function mockAgent(page) {
  const connections = [];
  await page.routeWebSocket(/elevenlabs\.io/, (socket) => {
    const connection = {
      /** Everything the app has sent. */
      received: [],
      send: (body) => socket.send(JSON.stringify(body)),
      hangUp: () => socket.close({ code: 1000, reason: 'The agent ended the call' }),
    };
    socket.onMessage((text) => connection.received.push(JSON.parse(text)));
    connections.push(connection);
    connection.send(message.metadata());
  });
  return connections;
}
