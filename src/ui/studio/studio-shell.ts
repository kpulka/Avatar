/**
 * StudioShell (Phase 11, 11-03): right drawer with tabs from the panel registry + left drawers
 * for panels with `region: 'left'` (Visemes, Inspector). Lazy mount of active panels,
 * per-panel error boundary via PanelRegistry.
 */
import { PanelContext, PanelRegistry } from './panel-registry';
import { createRecordingSign } from './recording-sign';
import { el, uid } from '../shared/dom';
import { icon, IconName } from '../shared/icons';
import { t } from '../../app/copy';

export interface StudioShellOptions {
  registry: PanelRegistry;
  contextFactory: (container: HTMLElement) => PanelContext;
  host: HTMLElement;
}

export interface StudioShell {
  el: HTMLElement;
  open(): void;
  close(): void;
  isOpen(): boolean;
  openTab(id: string): void;
  destroy(): void;
}

const panelIcon = (name: IconName | '', size?: number): SVGSVGElement[] => (name ? [icon(name, size)] : []);

export function createStudioShell(options: StudioShellOptions): StudioShell {
  const { registry, contextFactory, host } = options;
  const rightPanels = registry.list('studio').filter((panel) => (panel.region ?? 'right') === 'right');
  const leftPanels = registry.list('studio').filter((panel) => panel.region === 'left');

  // ---- right drawer with tabs
  const closeButton = el(
    'button',
    {
      className: 'btn-drawer-close',
      type: 'button',
      ariaLabel: t('studio.closeAria'),
    },
    [icon('close')]
  );
  const drawer = el('section', { className: 'side-drawer right-drawer hidden', ariaLabel: t('studio.title') });
  const tablist = el('div', { className: 'studio-tabs', attrs: { role: 'tablist', 'aria-label': t('studio.tabsAria') } });
  // One shared tabpanel: WAI-ARIA Tabs allow a single panel element whose labelling follows the active tab.
  const body = el('div', { id: uid('studio-tabpanel'), className: 'drawer-body studio-tab-body', role: 'tabpanel' });
  const header = el('div', { className: 'drawer-header' }, [
    el('div', { className: 'drawer-title-group' }, [
      el('span', { className: 'drawer-header-icon' }, [icon('settings', 20)]),
      el('div', {}, [el('h2', { text: t('studio.title') }), el('p', { className: 'drawer-subtitle', text: t('studio.subtitle') })]),
    ]),
  ]);
  const recording = createRecordingSign(contextFactory(header).services.recorder);
  if (recording) header.append(recording.root);
  header.append(closeButton);
  drawer.append(header, tablist, body);

  const tabButtons = new Map<string, HTMLButtonElement>();
  let activeId: string | null = null;

  const openTab = (id: string): void => {
    const definition = registry.get(id);
    if (!definition || definition.visibleIn !== 'studio' || definition.region === 'left') return;
    // Mounting the open panel again would end what it is doing. One that failed to mount gets a new try.
    if (id === activeId && registry.isMounted(id)) return;
    if (activeId && activeId !== id) {
      registry.destroy(activeId);
    }
    activeId = id;
    body.replaceChildren();
    registry.mount(id, contextFactory(body));
    for (const [key, button] of tabButtons) {
      button.classList.toggle('active', key === id);
      button.setAttribute('aria-selected', key === id ? 'true' : 'false');
      // Roving tabindex: only the active tab sits in the Tab order.
      button.tabIndex = key === id ? 0 : -1;
    }
    const activeButton = tabButtons.get(id);
    if (activeButton) body.setAttribute('aria-labelledby', activeButton.id);
  };

  for (const panel of rightPanels) {
    const button = el(
      'button',
      {
        id: uid(`tab-${panel.id}`),
        className: 'studio-tab',
        type: 'button',
        attrs: { role: 'tab', 'aria-selected': 'false', 'aria-controls': body.id, 'data-panel': panel.id, tabindex: '-1' },
      },
      [el('span', { className: 'btn-icon' }, panelIcon(panel.icon)), el('span', { className: 'btn-label', text: panel.title })]
    );
    button.addEventListener('click', () => openTab(panel.id));
    tabButtons.set(panel.id, button);
    tablist.append(button);
  }
  // Before the first selection the first tab must be reachable by keyboard.
  const firstPanel = rightPanels[0];
  const firstTab = firstPanel ? tabButtons.get(firstPanel.id) : undefined;
  if (firstTab) firstTab.tabIndex = 0;

  // WAI-ARIA Tabs keyboard model: arrows move + select (selection follows focus), Home/End jump.
  tablist.addEventListener('keydown', (event) => {
    const ids = rightPanels.map((panel) => panel.id);
    const currentIndex = ids.findIndex((panelId) => tabButtons.get(panelId) === document.activeElement);
    if (currentIndex === -1) return;
    let nextIndex: number;
    switch (event.key) {
      case 'ArrowRight':
        nextIndex = (currentIndex + 1) % ids.length;
        break;
      case 'ArrowLeft':
        nextIndex = (currentIndex - 1 + ids.length) % ids.length;
        break;
      case 'Home':
        nextIndex = 0;
        break;
      case 'End':
        nextIndex = ids.length - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    const nextId = ids[nextIndex];
    if (nextId === undefined) return;
    openTab(nextId);
    tabButtons.get(nextId)?.focus();
  });

  // ---- left drawers (Visemes, Inspector)
  const root = el('div', { className: 'studio-shell hidden' });
  const leftColumn = el('div', { className: 'studio-left-toggles' });

  /** The two left drawers stand in the same place: at most one is open. */
  let closeLeft: (() => void) | null = null;

  for (const panel of leftPanels) {
    const drawerEl = el('section', { className: 'side-drawer left-drawer hidden', ariaLabel: panel.title });
    const panelBody = el('div', { className: 'drawer-body' });
    const panelClose = el(
      'button',
      {
        className: 'btn-drawer-close',
        type: 'button',
        ariaLabel: t('studio.leftCloseAria', { panel: panel.title }),
      },
      [icon('close')]
    );
    const panelHeader = el('div', { className: 'drawer-header' }, [
      el('div', { className: 'drawer-title-group' }, [
        el('span', { className: 'drawer-header-icon' }, panelIcon(panel.icon, 20)),
        el('div', {}, [el('h2', { text: panel.title })]),
      ]),
    ]);
    panelHeader.append(panelClose);
    drawerEl.append(panelHeader, panelBody);

    const toggleButton = el(
      'button',
      {
        className: 'dock-icon-btn studio-left-toggle',
        type: 'button',
        attrs: { 'aria-expanded': 'false' },
      },
      [el('span', { className: 'btn-icon' }, panelIcon(panel.icon)), el('span', { className: 'icon-label', text: panel.title })]
    );

    let mounted = false;

    const setOpen = (open: boolean): void => {
      drawerEl.classList.toggle('hidden', !open);
      toggleButton.classList.toggle('active', open);
      toggleButton.setAttribute('aria-expanded', String(open));
      root.classList.toggle('left-open', open); // the buttons move out of the way of the drawer
    };
    const close = (): void => {
      setOpen(false);
      closeLeft = null;
    };

    toggleButton.addEventListener('click', () => {
      if (!drawerEl.classList.contains('hidden')) {
        close();
        return;
      }
      closeLeft?.();
      setOpen(true);
      closeLeft = close;
      if (!mounted) {
        registry.mount(panel.id, contextFactory(panelBody));
        mounted = true;
      }
    });
    panelClose.addEventListener('click', () => {
      close();
      toggleButton.focus();
    });

    leftColumn.append(toggleButton);
    root.append(drawerEl);
  }

  root.append(drawer, leftColumn);
  host.append(root);

  const close = (): void => {
    drawer.classList.add('hidden');
    root.classList.add('hidden');
  };
  closeButton.addEventListener('click', () => {
    contextFactory(body).services.uiMode.set('user');
    close(); // A locked uiMode is not written to the store, so nobody else would close the shell.
  });

  return {
    el: root,
    open(): void {
      root.classList.remove('hidden');
      drawer.classList.remove('hidden');
      const firstPanel = rightPanels[0];
      if (!activeId && firstPanel) {
        openTab(firstPanel.id);
      }
    },
    close,
    isOpen(): boolean {
      return !root.classList.contains('hidden');
    },
    openTab,
    destroy(): void {
      recording?.destroy();
      registry.destroyAll();
      root.remove();
    },
  };
}
