/**
 * StatusPill: the name in the upper left corner and the hint "Simplified lip-sync". The state of the conversation
 * stands above the dock (state-chip.ts).
 */
import { PanelContext, PanelDefinition, PanelHandle } from '../studio/panel-registry';
import { el } from '../shared/dom';
import { t } from '../../app/copy';
import { INITIAL_DEGRADATION, nextDegradationState, DegradationState } from './lipsync-degradation';

export function createStatusPill(): PanelDefinition {
  return {
    id: 'status-pill',
    title: t('brand.title'),
    icon: '',
    visibleIn: 'user',
    mount(ctx: PanelContext): PanelHandle {
      const { events, container } = ctx;
      // Degradation chip (17-06): visible while the lip-sync runs on the acoustic fallback (no real alignment).
      // Studio keeps its detailed ALIGN badge; this is the subtle user-mode signal.
      const degraded = el('span', {
        className: 'status-pill lipsync-chip',
        text: t('chip.simplifiedLipsync'),
        role: 'status',
        attrs: { 'aria-live': 'polite' },
        hidden: true,
      });
      const root = el('div', { className: 'user-status' }, [el('span', { className: 'brand-title', text: t('brand.title') }), degraded]);
      container.append(root);

      const unsub = events.on('voice:session', ({ phase }) => {
        // A finished session must not leave a stale chip behind.
        if (phase === 'off') {
          degradation = INITIAL_DEGRADATION;
          degraded.hidden = true;
        }
      });

      let degradation: DegradationState = INITIAL_DEGRADATION;
      const unsubChunk = events.on('audio:chunk', (chunk) => {
        degradation = nextDegradationState(degradation, chunk.alignment.source);
        degraded.hidden = !degradation.visible;
      });

      return {
        destroy(): void {
          unsub();
          unsubChunk();
          root.remove();
        },
      };
    },
  };
}
