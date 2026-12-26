// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createUserSettings } from '../src/ui/user/user-settings';
import { createScenePanel } from '../src/ui/studio/panels/scene-panel';
import { DEFAULT_SETTINGS } from '../src/app/store/settings-schema';
import { SettingsStore } from '../src/app/store/settings-store';
import { createMemoryStorage } from './helpers/memory-storage';
import { createUiFixture, FixtureOptions, UiFixture } from './helpers/ui-fixtures';
import type { AppServices, UiModeService } from '../src/app/app-types';
import { defined } from './helpers/defined';

async function clickGear(fixture: UiFixture): Promise<HTMLElement> {
  (fixture.host.querySelector('.user-settings-btn') as HTMLButtonElement).click();
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(fixture.modalCalls).toHaveLength(1);
  const form = defined(fixture.modalCalls[0]).content;
  document.body.append(form);
  return form;
}

async function openSettings(options: FixtureOptions = {}) {
  const fixture = createUiFixture(options);
  createUserSettings().mount(fixture.ctx);
  return { fixture, form: await clickGear(fixture) };
}

describe('studio discoverability (15-06)', () => {
  it('AppServices exposes the uiMode seam (compile-time shape)', () => {
    const probe: Pick<AppServices, 'uiMode'> = {
      uiMode: {
        getMode: () => 'user',
        set: () => undefined,
        canOpenStudio: () => true,
        toggle: () => undefined,
        onChange: () => () => undefined,
      } satisfies UiModeService,
    };
    expect(probe.uiMode.getMode()).toBe('user');
  });

  it('settings form ends with a labelled Studio row; checkbox reflects the current mode', async () => {
    const { form } = await openSettings({ uiMode: 'studio' });
    const row = form.querySelector('.settings-studio-row') as HTMLElement;
    expect(row).not.toBeNull();
    expect(form.lastElementChild).toBe(row);
    const checkbox = row.querySelector('input[type="checkbox"]') as HTMLInputElement;
    expect(checkbox.checked).toBe(true);
    expect(row.querySelector(`label[for="${checkbox.id}"]`)?.textContent).toContain('Studio');
    expect(row.textContent).toContain('Ctrl+Shift+D');
  });

  it('toggling routes through services.uiMode.set and closes the dialog when entering studio', async () => {
    const { fixture, form } = await openSettings();
    const checkbox = form.querySelector('.settings-studio-row input') as HTMLInputElement;
    expect(checkbox.checked).toBe(false);
    checkbox.checked = true;
    checkbox.dispatchEvent(new Event('change'));
    expect(fixture.spies.uiModeSet).toHaveBeenCalledWith('studio');
    expect(fixture.spies.modalClose).toHaveBeenCalledTimes(1);

    checkbox.checked = false;
    checkbox.dispatchEvent(new Event('change'));
    expect(fixture.spies.uiModeSet).toHaveBeenLastCalledWith('user');
    expect(fixture.spies.modalClose).toHaveBeenCalledTimes(1);
  });

  it('the dialog shows the values and locks of this moment and reads the microphones only when it opens', async () => {
    const fixture = createUiFixture();
    const listInputDevices = vi.fn(async () => [{ id: 'mic-1', label: 'Mic 1' }]);
    fixture.ctx.services.conversation.listInputDevices = listInputDevices;
    createUserSettings().mount(fixture.ctx);
    expect(listInputDevices).not.toHaveBeenCalled();

    // All of this can happen in the Studio, after the page has loaded.
    fixture.store.setUser('volume', 0.3);
    fixture.store.setUser('theme', 'light');
    fixture.store.setUser('micDeviceId', 'mic-1');
    fixture.store.setLock('volume', true);

    const form = await clickGear(fixture);
    expect(listInputDevices).toHaveBeenCalledTimes(1);
    const volume = form.querySelector('input[type="range"]') as HTMLInputElement;
    expect(volume.value).toBe('0.3');
    expect(volume.disabled).toBe(true);
    expect(volume.title).toContain('volume');
    expect(form.textContent).toContain('30%');
    expect((form.querySelector('select[id^="a15-theme"]') as HTMLSelectElement).value).toBe('light');
    expect((form.querySelector('select[id^="a15-mic"]') as HTMLSelectElement).value).toBe('mic-1');
  });

  it('a locked uiMode disables the switch and explains why', async () => {
    const { form } = await openSettings({ locks: ['uiMode'] });
    const checkbox = form.querySelector('.settings-studio-row input') as HTMLInputElement;
    expect(checkbox.disabled).toBe(true);
    expect(checkbox.title).toContain('uiMode');
  });
});

describe('the background in Settings', () => {
  const list = (form: HTMLElement): HTMLSelectElement => form.querySelector('select[id^="a15-preset"]') as HTMLSelectElement;
  const choose = (select: HTMLSelectElement, value: string): void => {
    select.value = value;
    select.dispatchEvent(new Event('change'));
  };

  it('offers "Follow the theme", which is chosen until the visitor takes a scene', async () => {
    const { fixture, form } = await openSettings();
    const select = list(form);
    expect(select.selectedOptions[0]?.textContent).toBe('Follow the theme');

    choose(select, 'cinema');
    expect([fixture.store.getEffective('scenePreset'), fixture.store.getEffective('scenePresetManual')]).toEqual(['cinema', true]);
    choose(select, '');
    expect([fixture.store.getEffective('scenePreset'), fixture.store.getEffective('scenePresetManual')]).toEqual(['studio-dark', false]);
  });

  it('a locked background names the scene that stays', async () => {
    const { form } = await openSettings({ locks: ['scenePreset'] });
    expect([list(form).disabled, list(form).selectedOptions[0]?.textContent]).toEqual([true, 'Studio Dark']);
  });

  it('the Studio has the same choice, and a lock closes it at once', () => {
    const fixture = createUiFixture();
    const handle = createScenePanel().mount(fixture.ctx);
    const radios = [...fixture.host.querySelectorAll<HTMLInputElement>('input[name="scene-preset"]')];
    const checked = (): string | null | undefined => radios.find((radio) => radio.checked)?.parentElement?.textContent;
    expect(checked()).toBe('Follow the theme');
    defined(radios[3]).click();
    expect([checked(), fixture.store.getEffective('scenePreset')]).toEqual(['Cinema', 'cinema']);

    fixture.store.setLock('scenePreset', true);
    expect(radios.every((radio) => radio.disabled && radio.title.includes('Locked'))).toBe(true);
    fixture.store.setLock('scenePreset', false);
    expect(radios.some((radio) => radio.disabled || radio.title)).toBe(false);
    handle.destroy();
  });
});

describe('an own agent in Settings (a build without one)', () => {
  const builtIn = DEFAULT_SETTINGS.studio.agentId;
  afterEach(() => {
    DEFAULT_SETTINGS.studio.agentId = builtIn;
  });

  const field = (form: HTMLElement): HTMLInputElement | null => form.querySelector<HTMLInputElement>('input.text-input');
  const enter = (input: HTMLInputElement, value: string): void => {
    input.value = value;
    input.dispatchEvent(new Event('change'));
  };

  it('has a labelled field with a hint before the Studio row, and stores the trimmed ID', async () => {
    DEFAULT_SETTINGS.studio.agentId = '';
    const { fixture, form } = await openSettings();
    const input = field(form) as HTMLInputElement;
    expect(form.querySelector(`label[for="${input.id}"]`)?.textContent).toContain('agent ID');
    expect(document.getElementById(input.getAttribute('aria-describedby') ?? '')?.textContent).toContain('Your account pays');
    expect(input.closest('.form-group')?.nextElementSibling?.classList.contains('settings-studio-row')).toBe(true);
    expect([input.autocomplete, input.getAttribute('spellcheck'), input.value]).toEqual(['off', 'false', '']);

    enter(input, '  agent_own  ');
    expect(fixture.store.getEffective('agentId')).toBe('agent_own');

    form.remove();
    fixture.modalCalls.length = 0;
    expect(field(await clickGear(fixture))?.value).toBe('agent_own');
  });

  it('an empty field removes the agent, also after a reload', async () => {
    DEFAULT_SETTINGS.studio.agentId = '';
    const storage = createMemoryStorage();
    const fixture = createUiFixture();
    fixture.ctx.store = new SettingsStore(storage);
    createUserSettings().mount(fixture.ctx);
    const input = field(await clickGear(fixture)) as HTMLInputElement;
    enter(input, 'agent_own');
    enter(input, '   ');
    expect(new SettingsStore(storage).getEffective('agentId')).toBe('');
  });

  it('in a frame there is neither the field nor the switch of the Studio', async () => {
    DEFAULT_SETTINGS.studio.agentId = '';
    const outside = createUiFixture();
    createUserSettings().mount(outside.ctx);
    expect((await clickGear(outside)).querySelector('.settings-studio-row')).not.toBeNull();
    const framed = createUiFixture({ framed: true });
    createUserSettings().mount(framed.ctx);
    const form = await clickGear(framed);
    expect([field(form), form.querySelector('.settings-studio-row')]).toEqual([null, null]);
  });

  it('an agent of the address: the field shows it, explains it and cannot be changed (A-8)', async () => {
    DEFAULT_SETTINGS.studio.agentId = '';
    const { fixture, form } = await openSettings({ agent: { id: 'agent_of_the_address', source: 'url' }, savedAgent: 'agent_own' });
    const input = field(form) as HTMLInputElement;
    expect([input.value, input.readOnly]).toEqual(['agent_of_the_address', true]);
    const hint = document.getElementById(input.getAttribute('aria-describedby') ?? '')?.textContent;
    expect(hint).toBe('The address of this page chooses the agent.');
    enter(input, 'agent_other');
    expect(fixture.store.getEffective('agentId')).toBe('agent_own'); // the saved one is not lost
  });

  it('there is no such field when the build has an agent', async () => {
    DEFAULT_SETTINGS.studio.agentId = 'agent_of_the_build';
    const { form } = await openSettings();
    expect(field(form)).toBeNull();
  });
});
