/**
 * ConversationDock: the buttons of the visitor. It shows only what belongs to the present state of the conversation,
 * and at most one button is the main one (`is-primary`).
 */
import { PanelContext, PanelDefinition, PanelHandle } from '../studio/panel-registry';
import { el } from '../shared/dom';
import { placeFocus } from '../shared/focus';
import { icon, IconName } from '../shared/icons';
import { t } from '../../app/copy';
import type { AppEvents } from '../../app/app-types';

interface ButtonView {
  icon: IconName;
  label: string;
  /** Accessible name and tooltip. It begins with the label, so that a visitor can say what is written there. */
  name: string;
}

function dockButton(className: string, onClick: (event: MouseEvent) => void): HTMLButtonElement {
  const button = el('button', { className: `dock-btn ${className}`, type: 'button' }, [
    el('span', { className: 'btn-icon' }),
    el('span', { className: 'btn-label' }),
  ]);
  button.addEventListener('click', onClick);
  return button;
}

function show(button: HTMLButtonElement, view: ButtonView): void {
  button.querySelector('.btn-icon')!.replaceChildren(icon(view.icon));
  button.querySelector('.btn-label')!.textContent = view.label;
  button.setAttribute('aria-label', view.name);
  button.title = view.name;
}

export function createConversationDock(): PanelDefinition {
  return {
    id: 'conversation-dock',
    title: t('panel.title.dock'),
    icon: '',
    visibleIn: 'user',
    mount(ctx: PanelContext): PanelHandle {
      const { events, services, store, container } = ctx;
      const { conversation } = services;
      let session: AppEvents['voice:session'] = { phase: 'off', turn: 'user', muted: false };

      const call = dockButton('btn-call', (event) => {
        if (event.detail > 1) return; // the second click of a double click must not end what the first one has started
        if (session.phase === 'off') void conversation.start();
        else void conversation.stop();
      });
      const mute = dockButton('btn-mute btn-subtle', () => conversation.toggleMute());
      const skip = dockButton('btn-skip btn-subtle', () => {
        if (skip.getAttribute('aria-disabled') !== 'true') conversation.skip();
      });
      show(skip, { icon: 'stop', label: t('dock.skip'), name: t('dock.skipAria') });

      const buttons = [call, mute, skip];
      const root = el(
        'div',
        { className: 'user-dock', role: 'group', ariaLabel: t('dock.regionAria'), attrs: { tabindex: '-1' } },
        buttons
      );
      container.append(root);

      const render = (): void => {
        const { phase, turn, muted } = session;
        const isOff = phase === 'off';
        const isRunning = phase === 'live' || phase === 'reconnecting';
        const focused = document.activeElement; // before anything is hidden: the browser moves the focus later

        call.classList.toggle('active', !isOff);
        call.classList.toggle('is-primary', isOff);
        call.classList.toggle('hidden', isOff && !conversation.hasAgent());
        show(
          call,
          isOff
            ? { icon: 'phone', label: t('dock.start'), name: t('dock.start') }
            : { icon: 'phoneOff', label: t('dock.end'), name: t('dock.endAria') }
        );

        mute.classList.toggle('hidden', !isRunning);
        show(
          mute,
          muted
            ? { icon: 'micOff', label: t('dock.unmute'), name: t('dock.unmuteAria') }
            : { icon: 'mic', label: t('dock.mute'), name: t('dock.muteAria') }
        );

        // Without an answer the button keeps its place, otherwise its neighbours would jump at every turn.
        skip.classList.toggle('hidden', !isRunning);
        if (phase === 'live' && turn === 'agent') skip.removeAttribute('aria-disabled');
        else skip.setAttribute('aria-disabled', 'true');

        root.classList.toggle(
          'hidden',
          buttons.every((button) => button.classList.contains('hidden'))
        );
        if (root.contains(focused) && focused?.closest('.hidden')) placeFocus();
      };
      render();

      const unsubs = [
        events.on('voice:session', (next) => {
          session = next;
          render();
        }),
        store.subscribe(render), // the agent id can come and go in the settings
      ];

      return {
        destroy(): void {
          for (const unsub of unsubs) unsub();
          root.remove();
        },
      };
    },
  };
}
