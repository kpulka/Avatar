// @vitest-environment jsdom
/**
 * Session panel (20-05): a valid profile takes effect at once, because the page reloads; any other file changes nothing.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createSessionPanel } from '../src/ui/studio/panels/session-panel';
import { SettingsStore } from '../src/app/store/settings-store';
import { createMemoryStorage } from './helpers/memory-storage';
import { createUiFixture, FixtureOptions, UiFixture } from './helpers/ui-fixtures';

describe('session panel: agent and locks', () => {
  const agentRow = (options: FixtureOptions) => {
    const fixture = createUiFixture(options);
    const handle = createSessionPanel().mount(fixture.ctx);
    const input = fixture.host.querySelector('input.text-input') as HTMLInputElement;
    const save = [...fixture.host.querySelectorAll('button')].find((button) => button.textContent === 'Save agent') as HTMLButtonElement;
    return { fixture, handle, input, save, says: fixture.host.textContent.includes('The address of this page chooses the agent.') };
  };

  it('the saved agent can be changed', () => {
    const { input, save, says, fixture } = agentRow({ savedAgent: 'agent_own' });
    expect([input.value, input.readOnly, save.disabled, says]).toEqual(['agent_own', false, false, false]);
    input.value = 'agent_other';
    save.click();
    expect(fixture.store.getEffective('agentId')).toBe('agent_other');
  });

  it.each<[string, FixtureOptions, string]>([
    ['the address names one', { agent: { id: 'agent_of_the_address', source: 'url' } }, 'agent_of_the_address'],
    ['a frame without one', { framed: true, agent: { id: '', source: 'none' } }, ''],
  ])('%s: the field is read-only and says why', (_name, options, value) => {
    const { input, save, says } = agentRow({ savedAgent: 'agent_own', ...options });
    expect([input.value, input.readOnly, save.disabled, says]).toEqual([value, true, true, true]);
  });

  it('locking the volume closes its slider here too', () => {
    const { fixture, handle } = agentRow({});
    const slider = fixture.host.querySelector('input[type="range"]') as HTMLInputElement;
    const lock = fixture.host.querySelector('.locks-list input') as HTMLInputElement;
    lock.click();
    expect([slider.disabled, slider.title]).toEqual([true, 'Locked by studio (volume)']);
    lock.click();
    expect([slider.disabled, slider.title]).toEqual([false, '']);
    handle.destroy();
  });
});

describe('session panel: import of a profile', () => {
  let fixture: UiFixture;

  beforeEach(() => {
    fixture = createUiFixture();
  });

  /** Mounts the panel, chooses a file with this text and waits for the answer. */
  async function importFile(text: string): Promise<{ reload: ReturnType<typeof vi.fn> }> {
    const reload = vi.fn();
    const handle = createSessionPanel({ reload }).mount(fixture.ctx);
    const input = fixture.host.querySelector('input[type="file"]');
    if (!input) throw new Error('the panel has no file input');
    Object.defineProperty(input, 'files', { configurable: true, value: [{ text: async () => text }] });
    input.dispatchEvent(new Event('change'));
    await vi.waitFor(() => expect(fixture.spies.toast).toHaveBeenCalled());
    handle.destroy();
    return { reload };
  }

  it('an exported profile is stored and the page reloads', async () => {
    const author = new SettingsStore(createMemoryStorage());
    author.setUser('volume', 0.42);

    const { reload } = await importFile(author.exportProfile());

    expect(reload).toHaveBeenCalledTimes(1);
    expect(fixture.store.getEffective('volume')).toBe(0.42);
    expect(fixture.spies.toast).toHaveBeenCalledTimes(1);
    expect(fixture.spies.toast).toHaveBeenCalledWith(expect.any(String), 'success');
  });

  it('an unrelated file is refused: no reload, the settings stay', async () => {
    fixture.store.setUser('volume', 0.7);
    const before = fixture.store.getState();

    const { reload } = await importFile('{"name":"my-app","version":"1.0.0"}');

    expect(reload).not.toHaveBeenCalled();
    expect(fixture.store.getState()).toEqual(before);
    expect(fixture.spies.toast).toHaveBeenCalledTimes(1);
    expect(fixture.spies.toast).toHaveBeenCalledWith('Import rejected: this file is not an avatar profile.', 'error');
  });
});
