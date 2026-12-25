// What the app sends to the voice server.
import { open, until } from '../harness.mjs';

export default {
  'init-message': [
    'protocol',
    'the first message to the voice server contains only fields of the documented protocol',
    async () => {
      const a = await open('');
      await a.live();
      const init = a.sockets[0]?.received.find((m) => m.type === 'conversation_initiation_client_data') ?? {};
      const allowed = [
        'type',
        'conversation_config_override',
        'custom_llm_extra_body',
        'user_id',
        'source_info',
        'branch_id',
        'environment',
        'dynamic_variables',
      ];
      const extra = Object.keys(init).filter((k) => !allowed.includes(k));
      return [init.type !== undefined && extra.length === 0, `unknown fields: ${extra.join(', ') || 'none'}`];
    },
  ],
  'pong-at-once': [
    'protocol',
    'a ping is answered at once',
    async () => {
      const a = await open('');
      await a.live();
      const t = Date.now();
      a.sockets[0].send({ type: 'ping', ping_event: { event_id: 77, ping_ms: 900 } });
      await until(() => a.sockets[0].received.some((m) => m.type === 'pong'), 2000);
      const p = a.sockets[0].received.find((m) => m.type === 'pong');
      return [p?.event_id === 77 && p.at - t < 300, `pong after ${p ? p.at - t : 'never'} ms`];
    },
  ],
  'unknown-tool-answered': [
    'protocol',
    'a tool call the app does not know gets an error answer instead of silence',
    async () => {
      const a = await open('');
      await a.live();
      a.sockets[0].send({
        type: 'client_tool_call',
        client_tool_call: { tool_name: 'no_such_tool', tool_call_id: 't1', parameters: {}, event_id: 3, expects_response: true },
      });
      await until(() => a.sockets[0].received.some((m) => m.type === 'client_tool_result'), 1500);
      const r = a.sockets[0].received.find((m) => m.type === 'client_tool_result');
      return [r?.tool_call_id === 't1' && r.is_error === true, `answer: ${r ? JSON.stringify(r).slice(0, 140) : 'none'}`];
    },
  ],
};
