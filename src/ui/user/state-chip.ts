/**
 * StateChip: the one place that tells the visitor whose turn it is. It stands above the dock and follows
 * `voice:session` and `demo:state`. While the visitor can speak, a bar shows that the microphone hears something.
 */
import { PanelContext, PanelDefinition, PanelHandle } from '../studio/panel-registry';
import { el } from '../shared/dom';
import { t } from '../../app/copy';
import type { AppEvents } from '../../app/app-types';

/** How long "Conversation ended" stays. */
const ENDED_MS = 3000;

export interface ChipView {
  /** Value of `data-state`: the style sheet picks the colour of the dot by it. */
  state: string;
  label: string;
  hint: string;
  /** The level bar of the microphone is shown. */
  meter: boolean;
}

export function chipView({ phase, turn, muted }: AppEvents['voice:session'], demoActive = false): ChipView {
  const view = (state: string, label = '', hint = '', meter = false): ChipView => ({ state, label, hint, meter });
  switch (phase) {
    case 'off':
      return demoActive ? view('demo', t('status.demo')) : view('off');
    case 'mic-prompt':
      return view('mic-prompt', t('status.micPrompt'));
    case 'connecting':
      return view('connecting', t('status.connecting'));
    case 'reconnecting': // whatever the turn is: the end of the old answer may still be heard
      return view('reconnecting', t('status.reconnecting'), t('status.reconnectingHint'));
    case 'live':
      if (turn === 'thinking') return view('thinking', t('status.thinking'), muted ? t('status.muted') : '');
      if (turn === 'agent') return view('speaking', t('status.speaking'), muted ? t('status.muted') : t('status.speakingHint'));
      if (muted) return view('muted', t('status.muted'), t('status.mutedHint'));
      return view('your-turn', t('status.listening'), t('status.listeningHint'), true);
  }
}

export function createStateChip(): PanelDefinition {
  return {
    id: 'state-chip',
    title: t('panel.title.status'),
    icon: '',
    visibleIn: 'user',
    mount(ctx: PanelContext): PanelHandle {
      const { events, container } = ctx;
      const label = el('span', { className: 'chip-label', role: 'status', attrs: { 'aria-live': 'polite' } });
      const hint = el('span', { className: 'chip-hint' });
      const level = el('span');
      const meter = el('span', { className: 'chip-meter hidden', attrs: { 'aria-hidden': 'true' } }, [level]);
      // Always in the page: a screen reader has to know the region before its text arrives.
      const root = el('div', { className: 'state-chip', attrs: { 'data-state': 'off' } }, [
        el('span', { className: 'chip-dot', attrs: { 'aria-hidden': 'true' } }),
        label,
        hint,
        meter,
      ]);
      container.append(root);

      const write = (node: HTMLElement, text: string): void => {
        if (node.textContent !== text) node.textContent = text; // screen readers read every change
      };
      const show = (view: ChipView): void => {
        if (root.dataset.state !== view.state) root.dataset.state = view.state;
        write(label, view.label);
        write(hint, view.hint);
        meter.classList.toggle('hidden', !view.meter);
      };

      let session: AppEvents['voice:session'] = { phase: 'off', turn: 'user', muted: false };
      let demoActive = false;
      let endedTimer: number | undefined;
      const render = (): void => {
        window.clearTimeout(endedTimer);
        show(chipView(session, demoActive));
      };

      const unsubs = [
        events.on('voice:session', (next) => {
          const hasEnded = next.phase === 'off' && (session.phase === 'live' || session.phase === 'reconnecting');
          session = next;
          render();
          if (!hasEnded) return;
          show({ state: 'ended', label: t('status.ended'), hint: '', meter: false });
          endedTimer = window.setTimeout(render, ENDED_MS);
        }),
        events.on('demo:state', (state) => {
          if (demoActive === (state !== 'off')) return; // nothing to show, and "Conversation ended" may be up
          demoActive = state !== 'off';
          render();
        }),
        events.on('voice:error', render), // the banner says why, so "ended" would be one message too many
        events.on('mic:level', (value) => {
          level.style.transform = `scaleX(${value})`;
        }),
      ];

      return {
        destroy(): void {
          window.clearTimeout(endedTimer);
          for (const unsub of unsubs) unsub();
          root.remove();
        },
      };
    },
  };
}
