/**
 * ConnectionBanner (Phase 15-05, UIX-05): inline recovery surface for `voice:error`.
 *
 * Shown when a conversation cannot start or breaks off. The event carries a code, the sentence comes
 * from `copy.ts`. Offers "Try again" and hides itself as soon as a new attempt begins.
 */
import { PanelContext, PanelDefinition, PanelHandle } from '../studio/panel-registry';
import { el } from '../shared/dom';
import { t, type CopySlot } from '../../app/copy';
import type { VoiceErrorCode } from '../../types/voice';

const REASON: Record<VoiceErrorCode, CopySlot> = {
  'mic-denied': 'errors.mic.denied',
  'mic-missing': 'errors.mic.missing',
  unreachable: 'errors.agent.unreachable',
  rejected: 'errors.agent.rejected',
};

export function createConnectionBanner(): PanelDefinition {
  return {
    id: 'connection-banner',
    title: t('errors.connection.title'),
    icon: '',
    visibleIn: 'user',
    mount(ctx: PanelContext): PanelHandle {
      const { events, services, container } = ctx;
      const message = el('p', { className: 'conn-error-body' });
      const retry = el('button', { className: 'btn btn-small btn-primary', type: 'button', text: t('panel.retry') });
      const root = el('div', { className: 'conn-error hidden', role: 'alert' }, [
        el('div', { className: 'conn-error-text' }, [
          el('strong', { className: 'conn-error-title', text: t('errors.connection.title') }),
          message,
        ]),
        retry,
      ]);
      container.append(root);

      const hide = (): void => root.classList.add('hidden');

      retry.addEventListener('click', () => {
        hide();
        void services.conversation.start();
      });

      const unsubError = events.on('voice:error', (code) => {
        message.textContent = t(REASON[code]);
        root.classList.remove('hidden');
      });
      const unsubState = events.on('voice:session', ({ phase }) => {
        if (phase !== 'off') hide();
      });

      return {
        destroy(): void {
          unsubError();
          unsubState();
          root.remove();
        },
      };
    },
  };
}
