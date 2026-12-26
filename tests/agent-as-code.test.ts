/**
 * The settings in agent_configs/ are what the avatar needs from its agent. Only the owner sends them to the service,
 * so nothing else would notice that code and file have drifted apart.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_AGENT_CONFIG } from '../src/audio/agent-config';
import { parseAudioFormat } from '../src/audio/elevenlabs-backend';
import { MIC_RATE } from '../src/audio/pcm-resampler';
import { setEmotionTool } from '../src/features/client-tools';
import { EMOTIONS } from '../src/realism/emotion-layer';

const text = (path: string): string => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
interface AgentFile {
  conversation_config: {
    agent: { max_conversation_duration_message: string };
    asr: { user_input_audio_format: string };
    tts: { voice_id: string; agent_output_audio_format: string };
    turn: { silence_end_call_timeout: number; soft_timeout_config: { timeout_seconds: number; message: string } };
    conversation: { max_duration_seconds: number; client_events: string[] };
  };
  platform_settings: { call_limits: Record<string, number | boolean>; privacy: { retention_days: number | string } };
}
interface ToolFile {
  type: string;
  name: string;
  expects_response: boolean;
  parameters: { required: string[]; properties: { emotion: { enum: string[] } } };
}
const agent = (): AgentFile => JSON.parse(text('agent_configs/avatar.json')) as AgentFile;
const tool = (): ToolFile => JSON.parse(text('agent_configs/set_emotion.tool.json')) as ToolFile;

describe('agent settings in the repository', () => {
  it('offers the tool that the page runs, with the same emotions, and waits for its answer', () => {
    const { type, name, expects_response, parameters } = tool();
    expect({ type, name, expects_response }).toEqual({ type: 'client', name: setEmotionTool(vi.fn()).name, expects_response: true });
    expect(parameters.required).toEqual(['emotion']);
    expect(parameters.properties.emotion.enum).toEqual([...EMOTIONS]);
  });

  it('sends exactly the events that the socket client handles', () => {
    const handled = [...text('src/audio/raw-wss-client.ts').matchAll(/^\s*case '(\w+)':/gm)].map((match) => match[1]);
    expect([...agent().conversation_config.conversation.client_events].sort()).toEqual(handled.sort());
  });

  it('uses sound formats that the client records and plays', () => {
    const { asr, tts } = agent().conversation_config;
    expect(asr.user_input_audio_format).toBe(`pcm_${MIC_RATE}`);
    expect(parseAudioFormat(tts.agent_output_audio_format)).not.toBeNull();
  });

  it('has a voice that stays: not the one that the service gives by itself, which ends with 2026', () => {
    const { voice_id } = agent().conversation_config.tts;
    expect(voice_id).toMatch(/^[A-Za-z0-9]{20}$/);
    expect(voice_id).not.toBe('cjVigY5qzO86Huf0OWal');
  });

  it('limits what a stranger can spend, so that the free plan lasts for more than one day', () => {
    const { conversation_config, platform_settings } = agent();
    expect(platform_settings.call_limits).toEqual({ daily_limit: 5, agent_concurrency_limit: 1, bursting_enabled: false });
    expect(conversation_config.conversation.max_duration_seconds).toBe(120);
    expect(conversation_config.turn.silence_end_call_timeout).toBe(30);
  });

  it('says something while the answer is late and when the time is over', () => {
    const { turn, agent: spoken } = agent().conversation_config;
    expect(turn.soft_timeout_config.timeout_seconds).toBe(2);
    expect(turn.soft_timeout_config.message).toBeTruthy();
    expect(spoken.max_conversation_duration_message).toBeTruthy();
  });

  it('leaves the storage time to the owner', () => {
    // The placeholder is no number on purpose: nobody gets a storage time that he has not chosen.
    const days = agent().platform_settings.privacy.retention_days;
    expect(days === 'OWNER_CHOOSES_DAYS' || (typeof days === 'number' && Number.isInteger(days) && days > 0)).toBe(true);
  });

  it('holds nothing that belongs to one owner: no agent, tool or key id and no host', () => {
    for (const file of ['agent_configs/avatar.json', 'agent_configs/set_emotion.tool.json', 'agent_configs/README.md']) {
      // Booleans, so that a failure never prints what it found into a log.
      expect(/(agent|tool)_[a-z0-9]{20,}|sk_[a-z0-9]{10,}/i.test(text(file)), file).toBe(false);
    }
    expect(/agent_id|tool_ids|allowlist|hostname|https?:/.test(text('agent_configs/avatar.json'))).toBe(false);
  });

  it('is the only place that looks like the settings of the agent', () => {
    expect(Object.keys(DEFAULT_AGENT_CONFIG).sort()).toEqual(['agentId', 'wssBaseUrl']);
  });
});
