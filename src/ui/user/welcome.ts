/**
 * Welcome: the text of the first screen. It says what the page is and that the visitor meets an AI. There are two sets
 * of words, because every sentence must be true in the build that shows it: a page without an agent id offers no
 * conversation. It holds the only `h1` of the page, so it stays there for screen readers when it is not visible.
 * A build can add two links: a privacy page behind the notice, and a next step after the demo was heard.
 */
import { PanelContext, PanelDefinition, PanelHandle } from '../studio/panel-registry';
import { el } from '../shared/dom';
import { t } from '../../app/copy';

/** The notice that this is an AI. The buttons that begin something point at it (`aria-describedby`). */
export const AI_NOTICE_ID = 'ai-notice';

/** A link out of the page, from a value of the build. Only https, so a typing error cannot put a script behind it. */
function outsideLink(address: unknown, text: string, className: string): HTMLAnchorElement | null {
  if (typeof address !== 'string' || !/^https:\/\/[^/]/i.test(address)) return null;
  return el('a', { className, text, attrs: { href: address, target: '_blank', rel: 'noopener' } });
}

export function createWelcome(): PanelDefinition {
  return {
    id: 'welcome',
    title: t('panel.title.welcome'),
    icon: '',
    visibleIn: 'user',
    mount(ctx: PanelContext): PanelHandle {
      const { events, services, store, container } = ctx;
      const title = el('h1');
      const body = el('p', { className: 'hero-body hero-more' });
      const notice = el('p', { className: 'hero-notice', id: AI_NOTICE_ID });
      const privacy = outsideLink(import.meta.env.VITE_PRIVACY_URL, t('hero.privacy'), 'hero-privacy');
      const nextLabel: unknown = import.meta.env.VITE_NEXT_LABEL;
      const next =
        typeof nextLabel === 'string' && nextLabel !== ''
          ? outsideLink(import.meta.env.VITE_NEXT_URL, nextLabel, 'hero-next hidden')
          : null;
      const root = el('div', { className: 'user-hero' }, [title, body, notice]);
      if (next) root.append(next);
      container.append(root);

      /** The first `demo:state` says that a clip exists. */
      let hasClip = false;
      let isDemoOff = true;
      let isCallOff = true;
      let hasAvatar = false;

      const render = (): void => {
        const hasAgent = services.conversation.hasAgent();
        if (hasAgent) {
          title.textContent = t('hero.title');
          body.textContent = t('hero.body');
        } else {
          title.textContent = t('hero.titleDemo');
          const hints = hasClip ? [t('hero.demoHint')] : [];
          // In a frame the visitor cannot bring an agent.
          if (!services.isFramed) hints.push(t('hero.ownAgent'));
          else if (!hasClip) hints.push(t('hero.noAgent'));
          body.textContent = hints.join(' ');
        }
        notice.textContent = hasAgent || !hasClip ? t('hero.notice') : t('hero.noticeDemo');
        if (privacy) notice.append(' ', privacy);

        const isAtRest = isCallOff && isDemoOff && services.uiMode.getMode() === 'user';
        root.classList.toggle('sr-only', !isAtRest);
        root.classList.toggle('hero-alone', hasAvatar && !hasAgent && !hasClip);
      };
      render();

      const unsubs = [
        events.on('voice:session', ({ phase }) => {
          isCallOff = phase === 'off';
          render();
        }),
        events.on('demo:state', (state) => {
          hasClip = true;
          isDemoOff = state === 'off';
          render();
        }),
        events.on('demo:finished', () => next?.classList.remove('hidden')),
        events.on('avatar:loaded', () => {
          hasAvatar = true;
          render();
        }),
        store.subscribe(render), // the agent id can come and go in the settings
        services.uiMode.onChange(render),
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
