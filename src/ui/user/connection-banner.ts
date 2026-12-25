/**
 * ConnectionBanner: the only place that shows why a conversation could not start or has stopped (`voice:error`).
 *
 * The event carries a code, the sentence comes from `copy.ts`. It offers a new try and hides itself as soon as one begins, or a demo: its captions need the place.
 */
import { PanelContext, PanelDefinition, PanelHandle } from '../studio/panel-registry';
import { el } from '../shared/dom';
import { t, type CopySlot } from '../../app/copy';
import { placeFocus } from '../shared/focus';
import type { SessionPhase, VoiceErrorCode } from '../../types/voice';

const REASON: Record<VoiceErrorCode, CopySlot> = {
  'mic-denied': 'errors.mic.denied',
  'mic-missing': 'errors.mic.missing',
  unreachable: 'errors.agent.unreachable',
  rejected: 'errors.agent.rejected',
  'sound-lost': 'errors.sound.lost',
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
      const title = el('strong', { className: 'conn-error-title' });
      const retry = el('button', { className: 'btn btn-small btn-primary', type: 'button' });
      const root = el('div', { className: 'conn-error hidden', role: 'alert' }, [
        el('div', { className: 'conn-error-text' }, [title, message]),
        retry,
      ]);
      container.append(root);

      const hide = (): void => {
        const hadFocus = root.contains(document.activeElement); // the browser moves the focus later
        root.classList.add('hidden');
        if (hadFocus) placeFocus();
      };

      retry.addEventListener('click', () => {
        hide();
        void services.conversation.start();
      });

      /** The last phase of the call that this error ends. */
      let lastPhase: SessionPhase = 'off';
      const unsubError = events.on('voice:error', (code) => {
        const wasRunning = lastPhase === 'live' || lastPhase === 'reconnecting';
        lastPhase = 'off';
        title.textContent = wasRunning ? t('errors.connection.stoppedTitle') : t('errors.connection.title');
        retry.textContent = wasRunning ? t('errors.connection.startAgain') : t('panel.retry');
        message.textContent = t(REASON[code], { button: retry.textContent ?? '' });
        root.classList.remove('hidden');
      });
      const unsubState = events.on('voice:session', ({ phase }) => {
        if (phase === 'off') return; // it comes before the error, in the same task
        lastPhase = phase;
        hide();
      });
      const unsubDemo = events.on('demo:state', (state) => {
        if (state !== 'off') hide();
      });

      return {
        destroy(): void {
          unsubError();
          unsubState();
          unsubDemo();
          root.remove();
        },
      };
    },
  };
}
