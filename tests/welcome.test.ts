// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { t } from '../src/app/copy';
import { AI_NOTICE_ID, createWelcome } from '../src/ui/user/welcome';
import { avatarLoaded, createUiFixture, session, type FixtureOptions } from './helpers/ui-fixtures';

function welcome(options: FixtureOptions = {}) {
  const fixture = createUiFixture(options);
  const panel = createWelcome().mount(fixture.ctx);
  const root = fixture.host.querySelector('.user-hero') as HTMLElement;
  const text = (selector: string): string => root.querySelector(selector)?.textContent ?? '';
  return { ...fixture, panel, root, texts: () => [text('h1'), text('.hero-body'), text('.hero-notice')] };
}

const WITH_AGENT = [t('hero.title'), t('hero.body'), t('hero.notice')];

describe('welcome: the first screen says what this is (22-03)', () => {
  it('with an agent the words are the same with and without a clip', () => {
    const { events, texts } = welcome();
    expect(texts()).toEqual(WITH_AGENT);
    events.emit('demo:state', 'off');
    expect(texts()).toEqual(WITH_AGENT);
  });

  it('without an agent it never promises a conversation, and speaks of the recording only when there is one', () => {
    const { events, texts } = welcome({ hasAgent: false });
    expect(texts()).toEqual([t('hero.titleDemo'), t('hero.ownAgent'), t('hero.notice')]);
    expect([t('hero.titleDemo'), t('hero.ownAgent')].join(' ')).not.toMatch(/conversation|recording/i);
    expect(texts()[2]).not.toMatch(/recording/i);
    events.emit('demo:state', 'off');
    expect(texts()).toEqual([t('hero.titleDemo'), `${t('hero.demoHint')} ${t('hero.ownAgent')}`, t('hero.noticeDemo')]);
    expect(texts().join(' ')).not.toMatch(/conversation/i);
  });

  it.each(['hero.notice', 'hero.noticeDemo'] as const)('%s says that it is an AI', (slot) => {
    expect(t(slot)).toMatch(/\bAI\b/);
  });

  it('has the only h1 and a notice that the buttons can point at', () => {
    const { host } = welcome();
    expect(host.querySelectorAll('h1')).toHaveLength(1);
    expect(host.querySelector(`#${AI_NOTICE_ID}`)?.className).toBe('hero-notice');
  });

  it('is visible at rest; during a conversation, the demo and in the Studio only screen readers find it', () => {
    const { ctx, events, root } = welcome();
    const isVisible = (): boolean => !root.classList.contains('sr-only');
    expect(isVisible()).toBe(true);
    for (const phase of ['mic-prompt', 'connecting', 'live', 'reconnecting'] as const) {
      events.emit('voice:session', session({ phase }));
      expect(isVisible(), phase).toBe(false);
    }
    events.emit('voice:session', session({ phase: 'off' }));
    expect(isVisible()).toBe(true);
    for (const state of ['loading', 'playing'] as const) {
      events.emit('demo:state', state);
      expect(isVisible(), state).toBe(false);
    }
    events.emit('demo:state', 'off');
    expect(isVisible()).toBe(true);
    ctx.services.uiMode.set('studio');
    expect(isVisible()).toBe(false);
    ctx.services.uiMode.set('user');
    expect(isVisible()).toBe(true);
  });

  it('a page that opens in the Studio does not show it', () => {
    expect(welcome({ uiMode: 'studio' }).root.classList.contains('sr-only')).toBe(true);
  });

  it('stands alone only when the avatar is there and neither button is', () => {
    const { events, root } = welcome({ hasAgent: false });
    const isAlone = (): boolean => root.classList.contains('hero-alone');
    expect(isAlone()).toBe(false); // the clip may still come
    events.emit('avatar:loaded', avatarLoaded());
    expect(isAlone()).toBe(true);
    events.emit('demo:state', 'off');
    expect(isAlone()).toBe(false);

    const withAgent = welcome();
    withAgent.events.emit('avatar:loaded', avatarLoaded());
    expect(withAgent.root.classList.contains('hero-alone')).toBe(false);
  });

  it('an agent id in the settings changes the words', () => {
    const options = { hasAgent: false };
    const { store, texts } = welcome(options);
    options.hasAgent = true;
    store.setStudio('agentId', 'agent_test');
    expect(texts()).toEqual(WITH_AGENT);
  });

  it('destroy() takes it away', () => {
    const { panel, host, events, store } = welcome();
    panel.destroy();
    expect(host.childElementCount).toBe(0);
    events.emit('demo:state', 'off');
    store.setStudio('agentId', 'agent_test');
    expect(events.handlerCount()).toBe(0);
  });
});
