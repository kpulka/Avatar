/**
 * StatusPill (Phase 11, 11-06): brand + conversation status (closed set of states, UI-SPEC).
 */
import { PanelContext, PanelDefinition, PanelHandle } from '../studio/panel-registry';
import { el } from '../shared/dom';
import { t } from '../../app/copy';
import type { SessionState } from '../../types/voice';
import { INITIAL_DEGRADATION, nextDegradationState, DegradationState } from './lipsync-degradation';

/** What the visitor reads. `look` is the end of the CSS class, which knows four looks. */
function view({ phase, turn, muted }: Readonly<SessionState>): { look: string; label: string } {
  if (phase === 'off') return { look: 'idle', label: t('status.idle') };
  if (phase === 'mic-prompt') return { look: 'thinking', label: t('status.micPrompt') };
  if (phase === 'connecting') return { look: 'thinking', label: t('status.connecting') };
  if (phase === 'reconnecting') return { look: 'thinking', label: t('status.reconnecting') };
  if (turn === 'user') return muted ? { look: 'idle', label: t('status.muted') } : { look: 'listening', label: t('status.listening') };
  if (turn === 'thinking') return { look: 'thinking', label: t('status.thinking') };
  return { look: 'speaking', label: t('status.speaking') };
}

export function createStatusPill(): PanelDefinition {
  return {
    id: 'status-pill',
    title: t('panel.title.status'),
    icon: '',
    visibleIn: 'user',
    mount(ctx: PanelContext): PanelHandle {
      const { events, container } = ctx;
      // role=status makes the label flips (Listening / Speaking / ...) audible to screen readers.
      const state = el('span', {
        className: 'status-pill voice-idle',
        text: t('status.idle'),
        role: 'status',
        attrs: { 'aria-live': 'polite' },
      });
      // Degradation chip (17-06): visible while the lip-sync runs on the acoustic fallback (no real alignment).
      // Studio keeps its detailed ALIGN badge; this is the subtle user-mode signal.
      const degraded = el('span', {
        className: 'status-pill lipsync-chip',
        text: t('chip.simplifiedLipsync'),
        role: 'status',
        attrs: { 'aria-live': 'polite' },
        hidden: true,
      });
      const root = el('div', { className: 'user-status' }, [
        el('span', { className: 'pulse-dot', attrs: { 'aria-hidden': 'true' } }),
        el('span', { className: 'brand-title', text: t('brand.title') }),
        state,
        degraded,
      ]);
      container.append(root);

      const unsub = events.on('voice:session', (session) => {
        const { look, label } = view(session);
        if (state.textContent !== label) state.textContent = label; // screen readers read every change
        state.className = `status-pill voice-${look}`;
        // A finished session must not leave a stale chip behind.
        if (session.phase === 'off') {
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
