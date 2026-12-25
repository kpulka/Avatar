/**
 * Welcome: the text of the first screen. It says what the page is and that the visitor meets an AI. There are two sets
 * of words, because every sentence must be true in the build that shows it: a page without an agent id offers no
 * conversation. It holds the only `h1` of the page, so it stays there for screen readers when it is not visible.
 */
import { PanelContext, PanelDefinition, PanelHandle } from '../studio/panel-registry';
import { el } from '../shared/dom';
import { t } from '../../app/copy';

/** The notice that this is an AI. The buttons that begin something point at it (`aria-describedby`). */
export const AI_NOTICE_ID = 'ai-notice';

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
      const root = el('div', { className: 'user-hero' }, [title, body, notice]);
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
          body.textContent = hasClip ? `${t('hero.demoHint')} ${t('hero.ownAgent')}` : t('hero.ownAgent');
        }
        notice.textContent = hasAgent || !hasClip ? t('hero.notice') : t('hero.noticeDemo');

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
