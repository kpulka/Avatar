// @vitest-environment jsdom
/**
 * Session panel (20-05): a valid profile takes effect at once, because the page reloads; any other file changes nothing.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createSessionPanel } from '../src/ui/studio/panels/session-panel';
import { SettingsStore } from '../src/app/store/settings-store';
import { createMemoryStorage } from './helpers/memory-storage';
import { createUiFixture, UiFixture } from './helpers/ui-fixtures';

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
