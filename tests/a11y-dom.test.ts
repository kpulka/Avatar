// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { PanelDefinition, PanelRegistry } from '../src/ui/studio/panel-registry';
import { createLoader } from '../src/ui/shared/loader';
import { t } from '../src/app/copy';
import { createStudioShell } from '../src/ui/studio/studio-shell';
import { createCaptions } from '../src/ui/user/captions';
import { createStateChip } from '../src/ui/user/state-chip';
import { createConversationDock } from '../src/ui/user/conversation-dock';
import { createWelcome } from '../src/ui/user/welcome';
import { createUserSettings } from '../src/ui/user/user-settings';
import { createComparePanel } from '../src/ui/studio/panels/compare-panel';
import { createScenePanel } from '../src/ui/studio/panels/scene-panel';
import { createSessionPanel } from '../src/ui/studio/panels/session-panel';
import { createA2fPanel } from '../src/ui/studio/panels/a2f-panel';
import { createAnimationPanel } from '../src/ui/studio/panels/animation-panel';
import { ICON_NAMES, icon } from '../src/ui/shared/icons';
import { avatarLoaded, createUiFixture, UiFixture, session } from './helpers/ui-fixtures';
import { defined } from './helpers/defined';

function dummyPanel(id: string): PanelDefinition {
  return {
    id,
    title: `Panel ${id}`,
    icon: 'settings',
    visibleIn: 'studio',
    region: 'right',
    mount: ({ container }) => {
      const node = document.createElement('div');
      node.dataset.panelBody = id;
      container.append(node);
      return { destroy: () => node.remove() };
    },
  };
}

function mountShell(): { fixture: UiFixture; tabs: HTMLButtonElement[]; panel: HTMLElement } {
  const fixture = createUiFixture();
  const registry = new PanelRegistry();
  for (const id of ['one', 'two', 'three']) registry.register(dummyPanel(id));
  const shell = createStudioShell({
    registry,
    contextFactory: (container) => ({ ...fixture.ctx, container }),
    host: fixture.host,
  });
  shell.open();
  const tabs = [...fixture.host.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
  const panel = fixture.host.querySelector('[role="tabpanel"]') as HTMLElement;
  return { fixture, tabs, panel };
}

function key(target: HTMLElement, name: string): void {
  target.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));
}

describe('studio tablist (WAI-ARIA Tabs)', () => {
  it('syncs aria-selected and roving tabindex with the active tab; panel is labelled by it', () => {
    const { tabs, panel } = mountShell();
    expect(tabs.map((tab) => tab.getAttribute('aria-selected'))).toEqual(['true', 'false', 'false']);
    expect(tabs.map((tab) => tab.tabIndex)).toEqual([0, -1, -1]);
    expect(panel.getAttribute('aria-labelledby')).toBe(defined(tabs[0]).id);

    defined(tabs[2]).click();
    expect(tabs.map((tab) => tab.getAttribute('aria-selected'))).toEqual(['false', 'false', 'true']);
    expect(tabs.map((tab) => tab.tabIndex)).toEqual([-1, -1, 0]);
    expect(panel.getAttribute('aria-labelledby')).toBe(defined(tabs[2]).id);
  });

  it('every tab aria-controls points at an existing role=tabpanel', () => {
    const { tabs, panel } = mountShell();
    for (const tab of tabs) {
      expect(tab.getAttribute('aria-controls')).toBe(panel.id);
      expect(document.getElementById(tab.getAttribute('aria-controls') as string)?.getAttribute('role')).toBe('tabpanel');
    }
  });

  it('ArrowRight/ArrowLeft move focus and select, wrapping around; Home/End jump', () => {
    const { tabs } = mountShell();
    defined(tabs[0]).focus();
    key(defined(tabs[0]), 'ArrowRight');
    expect(document.activeElement).toBe(tabs[1]);
    expect(defined(tabs[1]).getAttribute('aria-selected')).toBe('true');

    key(defined(tabs[1]), 'End');
    expect(document.activeElement).toBe(tabs[2]);
    key(defined(tabs[2]), 'ArrowRight');
    expect(document.activeElement).toBe(tabs[0]);
    key(defined(tabs[0]), 'ArrowLeft');
    expect(document.activeElement).toBe(tabs[2]);
    key(defined(tabs[2]), 'Home');
    expect(document.activeElement).toBe(tabs[0]);
    expect(defined(tabs[0]).getAttribute('aria-selected')).toBe('true');
  });

  it('the X leaves the Studio mode and does not only hide the drawers', () => {
    const { fixture } = mountShell();
    const shell = fixture.host.querySelector('.studio-shell') as HTMLElement;
    expect(shell.classList.contains('hidden')).toBe(false);

    (fixture.host.querySelector('.right-drawer .btn-drawer-close') as HTMLButtonElement).click();
    expect(fixture.spies.uiModeSet).toHaveBeenCalledTimes(1);
    expect(fixture.spies.uiModeSet).toHaveBeenCalledWith('user');
    expect(shell.classList.contains('hidden')).toBe(true);
  });
});

describe('left drawers', () => {
  function mountLeft(): { host: HTMLElement; toggles: HTMLButtonElement[]; drawers: HTMLElement[]; shell: HTMLElement } {
    const fixture = createUiFixture();
    const registry = new PanelRegistry();
    registry.register(dummyPanel('tab'));
    for (const id of ['first', 'second']) registry.register({ ...dummyPanel(id), region: 'left' });
    createStudioShell({ registry, contextFactory: (container) => ({ ...fixture.ctx, container }), host: fixture.host }).open();
    return {
      host: fixture.host,
      toggles: [...fixture.host.querySelectorAll<HTMLButtonElement>('.studio-left-toggle')],
      drawers: [...fixture.host.querySelectorAll<HTMLElement>('.left-drawer')],
      shell: fixture.host.querySelector('.studio-shell') as HTMLElement,
    };
  }
  const state = (drawers: HTMLElement[], toggles: HTMLButtonElement[], shell: HTMLElement) => ({
    open: drawers.map((drawer) => !drawer.classList.contains('hidden')),
    expanded: toggles.map((toggle) => toggle.getAttribute('aria-expanded')),
    leftOpen: shell.classList.contains('left-open'),
  });

  it('only one is open at a time; aria-expanded and the place of the buttons follow', () => {
    const { toggles, drawers, shell } = mountLeft();
    expect(state(drawers, toggles, shell)).toEqual({ open: [false, false], expanded: ['false', 'false'], leftOpen: false });
    defined(toggles[0]).click();
    expect(state(drawers, toggles, shell)).toEqual({ open: [true, false], expanded: ['true', 'false'], leftOpen: true });
    defined(toggles[1]).click();
    expect(state(drawers, toggles, shell)).toEqual({ open: [false, true], expanded: ['false', 'true'], leftOpen: true });
    defined(toggles[1]).click();
    expect(state(drawers, toggles, shell)).toEqual({ open: [false, false], expanded: ['false', 'false'], leftOpen: false });
  });

  it('the X closes the drawer and puts the focus on its button, whose name is its visible title', () => {
    const { toggles, drawers, shell } = mountLeft();
    defined(toggles[1]).click();
    (drawers[1]?.querySelector('.btn-drawer-close') as HTMLButtonElement).click();
    expect(state(drawers, toggles, shell)).toEqual({ open: [false, false], expanded: ['false', 'false'], leftOpen: false });
    expect(document.activeElement).toBe(toggles[1]);
    expect(toggles[1]?.hasAttribute('aria-label')).toBe(false);
    expect(toggles[1]?.textContent).toBe('Panel second');
  });

  it('the three drawers are sections with names of their own, and their titles are h2', () => {
    const { host } = mountLeft();
    const drawers = [...host.querySelectorAll('.side-drawer')];
    expect(drawers.map((drawer) => drawer.tagName)).toEqual(['SECTION', 'SECTION', 'SECTION']);
    expect(drawers.map((drawer) => drawer.getAttribute('aria-label')).sort()).toEqual(['Panel first', 'Panel second', 'Studio']);
    expect(drawers.map((drawer) => drawer.querySelector('h2') !== null)).toEqual([true, true, true]);
  });
});

describe('live regions', () => {
  it('captions are a polite log region with an accessible name', () => {
    const fixture = createUiFixture();
    createCaptions().mount(fixture.ctx);
    const region = fixture.host.querySelector('[role="log"]') as HTMLElement;
    expect(region.getAttribute('role')).toBe('log');
    expect(region.getAttribute('aria-live')).toBe('polite');
    expect(region.getAttribute('aria-label')).toBeTruthy();
  });

  it('the state of the call is role=status and the decorative dot is aria-hidden', () => {
    const fixture = createUiFixture();
    createStateChip().mount(fixture.ctx);
    expect(fixture.host.querySelector('.chip-label')?.getAttribute('role')).toBe('status');
    expect(fixture.host.querySelector('.chip-dot')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('algorithm status line is a polite status region', () => {
    const fixture = createUiFixture();
    createComparePanel().mount(fixture.ctx);
    const line = fixture.host.querySelector('.algo-status') as HTMLElement;
    expect(line.getAttribute('role')).toBe('status');
    expect(line.getAttribute('aria-live')).toBe('polite');
  });
});

describe('loading, as a screen reader hears it (24-02)', () => {
  function loader() {
    const host = document.createElement('div');
    const handle = createLoader(host);
    /** What the live regions of the loader say: everything that is not hidden from screen readers. */
    const region = (): HTMLElement => host.querySelector('[role="status"]') as HTMLElement;
    const visible = (): HTMLElement => host.querySelector('.loader-text') as HTMLElement;
    return { handle, host, region, visible };
  }

  it('says once that the avatar loads and once that it is ready; percentages are for the eyes', () => {
    const { handle, host, region, visible } = loader();
    const heard: string[] = [];
    const listen = (): void => {
      const text = region().textContent ?? '';
      if (text !== '' && text !== heard.at(-1)) heard.push(text);
    };
    handle.show(t('loader.avatar'));
    listen();
    for (const percent of [10, 50, 90]) {
      handle.show(t('loader.avatarProgress', { percent }));
      listen();
    }
    handle.show(t('loader.avatarPreparing'));
    listen();
    expect(visible().textContent).toBe(t('loader.avatarPreparing'));
    expect(visible().getAttribute('aria-hidden')).toBe('true');
    handle.hide();
    listen();
    handle.hide();
    listen();
    expect(heard).toEqual([t('loader.avatar'), t('loader.ready')]);
    expect(host.querySelectorAll('[role="status"]')).toHaveLength(1);
    expect(region().closest('.loader-overlay')).toBeNull();
    expect(host.querySelector('.loader-overlay')?.hasAttribute('aria-live')).toBe(false);
  });

  it('an error is heard, and is not followed by "Ready"', () => {
    const { handle, region, visible } = loader();
    handle.show(t('loader.avatar'));
    handle.error('It failed');
    expect(region().textContent).toBe('It failed');
    // Said by the live region; a second reading of the same words next to the retry button does no good.
    expect(visible().getAttribute('aria-hidden')).toBe('true');
    handle.hide();
    expect(region().textContent).toBe('It failed');
  });
});

describe('reading the answers aloud can be switched off (24-02)', () => {
  function mount() {
    const fixture = createUiFixture();
    createCaptions().mount(fixture.ctx);
    const log = fixture.host.querySelector('[role="log"]') as HTMLElement;
    const answer = (text: string): void => {
      fixture.events.emit('caption:line', { text, spokenChars: text.length });
      fixture.events.emit('caption:line', null);
    };
    return { ...fixture, log, answer };
  }

  it('is on by default; off, the log gets nothing and announces nothing, and the captions stay visible', () => {
    const { store, events, log, answer, host } = mount();
    expect(store.getEffective<boolean>('readAnswers')).toBe(true);
    answer('One.');
    expect(log.childElementCount).toBe(1);
    store.setUser('readAnswers', false);
    expect(log.getAttribute('aria-live')).toBe('off');
    expect(log.childElementCount).toBe(0);
    events.emit('transcript:user', 'Why?');
    events.emit('caption:line', { text: 'Two.', spokenChars: 4 });
    expect(host.querySelector('.caption-spoken')?.textContent).toBe('Two.');
    events.emit('caption:line', null);
    expect(log.childElementCount).toBe(0);
    store.setUser('readAnswers', true);
    answer('Three.');
    expect([log.getAttribute('aria-live'), log.textContent]).toEqual(['polite', `${t('captions.agent')}: Three.`]);
  });

  it('the setting is a labelled checkbox in Settings', async () => {
    const fixture = createUiFixture();
    createUserSettings().mount(fixture.ctx);
    (fixture.host.querySelector('.user-settings-btn') as HTMLButtonElement).click();
    await vi.waitFor(() => expect(fixture.modalCalls).toHaveLength(1));
    const form = defined(fixture.modalCalls[0]).content;
    const label = [...form.querySelectorAll('label')].find((node) => node.textContent === t('settings.readAnswers'));
    const box = label?.querySelector('input[type="checkbox"]') as HTMLInputElement;
    expect(box.checked).toBe(true);
    document.body.append(form); // a checkbox outside of the page sends no `change`
    box.click();
    expect(fixture.store.getEffective<boolean>('readAnswers')).toBe(false);
  });
});

describe('form label association', () => {
  function assertLabelled(root: ParentNode): void {
    const controls = [...root.querySelectorAll<HTMLElement>('select, input[type="range"]')];
    expect(controls.length).toBeGreaterThan(0);
    for (const control of controls) {
      const labelled =
        control.getAttribute('aria-label') || (control.id && root.querySelector(`label[for="${control.id}"]`)) || control.closest('label');
      expect(labelled, `${control.tagName}#${control.id} has no label`).toBeTruthy();
    }
  }

  it('user settings: every select / slider has a label with matching for', () => {
    const fixture = createUiFixture();
    createUserSettings().mount(fixture.ctx);
    (fixture.host.querySelector('.user-settings-btn') as HTMLButtonElement).click();
    return vi
      .waitFor(() => expect(fixture.modalCalls).toHaveLength(1))
      .then(() => {
        const form = defined(fixture.modalCalls[0]).content;
        // Controls live in the form; labels too (ids are stable, same document).
        document.body.append(form);
        assertLabelled(form);
        expect(form.querySelectorAll('label[for]').length).toBe(6);
      });
  });

  it('a2f URL input has a visible label; session agent and volume are labelled; animation sliders too', () => {
    const fixture = createUiFixture();
    createA2fPanel().mount(fixture.ctx);
    const url = fixture.host.querySelector('input.text-input') as HTMLInputElement;
    expect(fixture.host.querySelector(`label[for="${url.id}"]`)?.textContent).toBeTruthy();

    const session = createUiFixture();
    createSessionPanel().mount(session.ctx);
    expect(session.host.querySelector('input.text-input')?.id).toBeTruthy();
    const sessionRoot = session.host.querySelector('.panel-session') as HTMLElement;
    const sessionInputs = [...sessionRoot.querySelectorAll<HTMLInputElement>('input.text-input, input[type="range"]')];
    for (const input of sessionInputs) {
      expect(sessionRoot.querySelector(`label[for="${input.id}"]`), input.id).not.toBeNull();
    }

    const animation = createUiFixture();
    createAnimationPanel().mount(animation.ctx);
    const sliders = [...animation.host.querySelectorAll<HTMLInputElement>('input[type="range"]')];
    expect(sliders.length).toBeGreaterThanOrEqual(9);
    for (const slider of sliders) {
      expect(animation.host.querySelector(`label[for="${slider.id}"]`), slider.id).not.toBeNull();
    }
  });
});

describe('keyboard-reachable file upload', () => {
  it('scene panel: GLB picker is a real button that triggers the hidden input; input is out of the tab order', () => {
    const fixture = createUiFixture();
    createScenePanel().mount(fixture.ctx);
    const fileInput = fixture.host.querySelector('input[type="file"]') as HTMLInputElement;
    expect(fileInput.tabIndex).toBe(-1);
    expect(fileInput.getAttribute('aria-hidden')).toBe('true');
    expect(fixture.host.querySelector('label.btn')).toBeNull();
    const click = vi.spyOn(fileInput, 'click');
    const button = fixture.host.querySelector('button.file-upload-btn') as HTMLButtonElement;
    expect(button.tagName).toBe('BUTTON');
    button.click();
    expect(click).toHaveBeenCalledTimes(1);
  });

  it('session panel: profile import is a button driving the hidden input', () => {
    const fixture = createUiFixture();
    createSessionPanel().mount(fixture.ctx);
    const fileInput = fixture.host.querySelector('input[type="file"]') as HTMLInputElement;
    expect(fileInput.tabIndex).toBe(-1);
    const click = vi.spyOn(fileInput, 'click');
    const buttons = [...fixture.host.querySelectorAll<HTMLButtonElement>('.panel-actions button')];
    defined(buttons[1]).click();
    expect(click).toHaveBeenCalledTimes(1);
  });
});

describe('SVG icons', () => {
  it('every icon is an aria-hidden, currentColor inline svg', () => {
    for (const name of ICON_NAMES) {
      const svg = icon(name);
      expect(svg.tagName.toLowerCase()).toBe('svg');
      expect(svg.getAttribute('aria-hidden')).toBe('true');
      expect(svg.getAttribute('stroke')).toBe('currentColor');
      expect(svg.childElementCount).toBeGreaterThan(0);
    }
  });

  it('dock buttons carry an svg icon plus a visible text label; icons swap with state', () => {
    const fixture = createUiFixture();
    createConversationDock().mount(fixture.ctx);
    const buttons = [...fixture.host.querySelectorAll<HTMLButtonElement>('.dock-btn')];
    expect(buttons).toHaveLength(4);
    for (const button of buttons) {
      expect(button.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
      expect(button.querySelector('.btn-label')?.textContent).toBeTruthy();
      expect(button.getAttribute('aria-label')).toBeTruthy();
    }
    const mute = defined(buttons.find((button) => button.classList.contains('btn-mute')));
    const before = mute.querySelector('svg')?.getAttribute('class');
    fixture.events.emit('voice:session', session({ muted: true }));
    expect(mute.querySelector('svg')?.getAttribute('class')).not.toBe(before);
  });

  it('every state of every dock button: the accessible name begins with the visible text', () => {
    const fixture = createUiFixture();
    createConversationDock().mount(fixture.ctx);
    for (const change of [
      () => fixture.events.emit('demo:state', 'off'),
      () => fixture.events.emit('demo:state', 'playing'),
      () => fixture.events.emit('voice:session', session()),
      () => fixture.events.emit('voice:session', session({ muted: true })),
    ]) {
      change();
      for (const button of fixture.host.querySelectorAll('.dock-btn')) {
        expect(button.getAttribute('aria-label')).toMatch(new RegExp(`^${button.querySelector('.btn-label')?.textContent}`));
      }
    }
  });

  it('both start buttons are described by the notice that this is an AI, which stands before them; "End" and "Stop demo" are not', () => {
    const { ctx, events, host } = createUiFixture();
    createWelcome().mount(ctx);
    createConversationDock().mount(ctx);
    events.emit('avatar:loaded', avatarLoaded());
    events.emit('demo:state', 'off');
    const dock = host.querySelector('.user-dock') as HTMLElement;
    const describedBy = (name: string): string | null => dock.querySelector(name)?.getAttribute('aria-describedby') ?? null;
    for (const name of ['.btn-call', '.btn-demo']) {
      const notice = document.getElementById(describedBy(name) ?? '');
      expect(notice?.textContent, name).toMatch(/\bAI\b/);
      expect(notice?.compareDocumentPosition(dock)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    }
    events.emit('demo:state', 'playing');
    expect([describedBy('.btn-call'), describedBy('.btn-demo')]).toEqual(['ai-notice', null]);
    events.emit('demo:state', 'off');
    events.emit('voice:session', session());
    expect(describedBy('.btn-call')).toBeNull();
  });

  it('settings gear is an svg icon button with an accessible name', () => {
    const fixture = createUiFixture();
    createUserSettings().mount(fixture.ctx);
    const gear = fixture.host.querySelector('.user-settings-btn') as HTMLButtonElement;
    expect(gear.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    expect(gear.getAttribute('aria-label')).toBeTruthy();
  });

  it('user layer sources contain no emoji', async () => {
    const { readFileSync, readdirSync } = await import('node:fs');
    // eslint-disable-next-line @typescript-eslint/unbound-method -- test double / mock typing: the value comes from an untyped mock or JSON fixture
    const { join } = await import('node:path');
    const dir = join(process.cwd(), 'src', 'ui', 'user');
    // eslint-disable-next-line no-misleading-character-class -- test double / mock typing: the value comes from an untyped mock or JSON fixture
    const emoji = /[\u{1F300}-\u{1FAFF}\u{2699}\u{FE0F}]/u;
    const offenders = readdirSync(dir)
      .filter((name) => name.endsWith('.ts'))
      .filter((name) => emoji.test(readFileSync(join(dir, name), 'utf8')));
    expect(offenders).toEqual([]);
  });
});
