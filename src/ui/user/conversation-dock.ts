/**
 * ConversationDock: the buttons of the visitor. It shows only what belongs to the present state of the conversation,
 * and at most one button is the main one (`is-primary`).
 */
import { PanelContext, PanelDefinition, PanelHandle } from '../studio/panel-registry';
import { el } from '../shared/dom';
import { placeFocus } from '../shared/focus';
import { icon, IconName } from '../shared/icons';
import { AI_NOTICE_ID } from './welcome';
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

/** Tells a screen reader, before the click, that the visitor meets an AI. Only for a button that begins something. */
function describeByNotice(button: HTMLButtonElement, begins: boolean): void {
  if (begins) button.setAttribute('aria-describedby', AI_NOTICE_ID);
  else button.removeAttribute('aria-describedby');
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

      /** Unknown until the first `demo:state`: only a page with a clip offers the demo. */
      let demoState: AppEvents['demo:state'] | null = null;
      /** The demo was started once: from then on the conversation is the next step. */
      let demoTried = false;
      /** Before that nobody is there who could speak. */
      let hasAvatar = false;
      const isDemoActive = (): boolean => demoState === 'loading' || demoState === 'playing';

      const demo = dockButton('btn-demo', (event) => {
        if (event.detail > 1) return; // see below
        if (isDemoActive()) {
          conversation.stopDemo();
          return;
        }
        demoTried = true;
        void conversation.playDemo();
      });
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

      const buttons = [demo, call, mute, skip];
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

        const hasAgent = conversation.hasAgent();
        const isDemoMain = demoState === 'off' && (!demoTried || !hasAgent);

        demo.classList.toggle('hidden', !isOff || demoState === null);
        demo.classList.toggle('is-primary', isDemoMain);
        demo.classList.toggle('btn-subtle', !isDemoMain);
        show(
          demo,
          isDemoActive()
            ? { icon: 'stop', label: t('dock.demoStop'), name: t('dock.demoStop') }
            : { icon: 'play', label: t('dock.demo'), name: t('dock.demoAria') }
        );

        describeByNotice(demo, !isDemoActive());
        demo.disabled = !hasAvatar;

        call.classList.toggle('active', !isOff);
        call.classList.toggle('is-primary', isOff && !isDemoMain);
        call.classList.toggle('btn-subtle', isOff && isDemoMain);
        call.classList.toggle('hidden', isOff && !hasAgent);
        show(
          call,
          isOff
            ? { icon: 'phone', label: t('dock.start'), name: t('dock.start') }
            : { icon: 'phoneOff', label: t('dock.end'), name: t('dock.endAria') }
        );
        describeByNotice(call, isOff);
        call.disabled = !hasAvatar;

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
        events.on('demo:state', (state) => {
          demoState = state;
          render();
        }),
        events.on('avatar:loaded', () => {
          hasAvatar = true;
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
