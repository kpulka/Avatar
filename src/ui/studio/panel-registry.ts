/**
 * PanelRegistry (Phase 11, 11-03, Pattern 4).
 *
 * Contract: a panel declares which layer it lives in (`visibleIn`) and how it mounts
 * (`mount(ctx) → PanelHandle`). Moving a feature between personas = changing `visibleIn`.
 * Mount is idempotent (the previous handle gets `destroy()`), and a mount failure in one
 * panel does not take everything down (per-panel error boundary): every panel stands in a slot of its own.
 */
import { SettingsStore } from '../../app/store/settings-store';
import { TypedEventBus } from '../../app/events';
import { AppEvents, AppServices } from '../../app/app-types';
import { el } from '../shared/dom';
import { ToastHandle } from '../shared/toast';
import { LoaderHandle } from '../shared/loader';
import { ModalHandle } from '../shared/modal';
import type { IconName } from '../shared/icons';
import { t } from '../../app/copy';

export type PanelLayer = 'user' | 'studio';

/** UI ports shared by panels (toast/loader/modal). */
export interface PanelUi {
  toast: ToastHandle;
  loader: LoaderHandle;
  modal: ModalHandle;
}

export interface PanelContext {
  store: SettingsStore;
  events: TypedEventBus<AppEvents>;
  services: AppServices;
  ui: PanelUi;
  container: HTMLElement;
}

export interface PanelHandle {
  destroy(): void;
}

export interface PanelDefinition {
  id: string;
  title: string;
  /** Shown in the Studio; '' for a panel of the user layer, which has no tab. */
  icon: IconName | '';
  visibleIn: PanelLayer;
  /** Region in the studio layer: right drawer with tabs ('right') or left drawer ('left'). */
  region?: 'right' | 'left';
  lazy?: boolean;
  mount(ctx: PanelContext): PanelHandle;
}

export interface PanelRegistryOptions {
  /** Panel error rendering port (injected in tests). */
  renderError?: (container: HTMLElement, definition: PanelDefinition, retry: () => void) => void;
}

export function renderPanelError(container: HTMLElement, definition: PanelDefinition, retry: () => void): void {
  const button = el('button', {
    className: 'btn btn-tiny btn-secondary',
    text: t('panel.retry'),
    type: 'button',
  });
  button.addEventListener('click', () => retry());
  container.replaceChildren(
    el('div', { className: 'panel-error' }, [el('p', { text: t('panel.errorTitle', { title: definition.title }) }), button])
  );
}

export class PanelRegistry {
  private readonly definitions = new Map<string, PanelDefinition>();
  private readonly handles = new Map<string, PanelHandle>();
  /** Several panels share one container, so each one gets an element that its error box can fill. */
  private readonly slots = new Map<string, HTMLElement>();
  private readonly renderError: NonNullable<PanelRegistryOptions['renderError']>;

  constructor(options: PanelRegistryOptions = {}) {
    this.renderError = options.renderError ?? renderPanelError;
  }

  public register(definition: PanelDefinition): void {
    if (this.definitions.has(definition.id)) {
      console.warn(`[PanelRegistry] Panel '${definition.id}' already registered — overwriting the definition.`);
      this.destroy(definition.id);
    }
    this.definitions.set(definition.id, definition);
  }

  public get(id: string): PanelDefinition | undefined {
    return this.definitions.get(id);
  }

  public list(layer: PanelLayer): PanelDefinition[] {
    return [...this.definitions.values()].filter((definition) => definition.visibleIn === layer);
  }

  public isMounted(id: string): boolean {
    return this.handles.has(id);
  }

  public mount(id: string, ctx: PanelContext): PanelHandle | null {
    const definition = this.definitions.get(id);
    if (!definition) {
      console.warn(`[PanelRegistry] Unknown panel '${id}' — mount skipped.`);
      return null;
    }
    this.destroyHandle(id);
    const slot = this.prepareSlot(id, ctx.container);
    try {
      const handle = definition.mount({ ...ctx, container: slot });
      this.handles.set(id, handle);
      return handle;
    } catch (error) {
      console.warn(`[PanelRegistry] Error mounting panel '${id}':`, error);
      this.renderError(slot, definition, () => {
        this.mount(id, ctx);
      });
      return null;
    }
  }

  public destroy(id: string): void {
    this.destroyHandle(id);
    this.slots.get(id)?.remove();
    this.slots.delete(id);
  }

  public destroyAll(): void {
    for (const id of [...this.slots.keys()]) {
      this.destroy(id);
    }
  }

  private destroyHandle(id: string): void {
    const handle = this.handles.get(id);
    if (!handle) return;
    this.handles.delete(id);
    try {
      handle.destroy();
    } catch (error) {
      console.warn(`[PanelRegistry] Error destroying panel '${id}':`, error);
    }
  }

  /** An empty slot in this container. A slot that already stands there is used again, so a retry keeps the place of the panel. */
  private prepareSlot(id: string, container: HTMLElement): HTMLElement {
    const present = this.slots.get(id);
    if (present?.parentElement === container) {
      present.replaceChildren();
      return present;
    }
    present?.remove();
    const slot = el('div');
    slot.style.display = 'contents'; // no box of its own: the layout stays that of the container
    container.append(slot);
    this.slots.set(id, slot);
    return slot;
  }
}
