// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PanelRegistry } from '../src/ui/studio/panel-registry';
import { createStudioShell } from '../src/ui/studio/studio-shell';
import { createComparePanel } from '../src/ui/studio/panels/compare-panel';
import { CompareResultEvent } from '../src/app/app-types';
import { CompareController } from '../src/features/compare-controller';
import { LastTurnBuffer } from '../src/features/last-turn-buffer';
import { createUiFixture, UiFixture } from './helpers/ui-fixtures';
import { CLIP, speechFixture } from './helpers/speech-fixture';
import { defined } from './helpers/defined';

function result(overrides: Partial<CompareResultEvent> = {}): CompareResultEvent {
  return {
    order: ['a2f', 'live'],
    blind: false,
    live: {},
    a2f: { predictMs: 120, frames: 300 },
    ...overrides,
  };
}

function mount(options: Parameters<typeof createUiFixture>[0] = {}): UiFixture {
  const fixture = createUiFixture(options);
  createComparePanel().mount(fixture.ctx);
  return fixture;
}

const q = <T extends HTMLElement>(fixture: UiFixture, selector: string): T => fixture.host.querySelector(selector) as T;

describe('compare UI (15-05)', () => {
  afterEach(() => void vi.useRealTimers());

  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({}))
    );
  });

  it('compare is disabled with the empty-state copy when there is no turn to compare', () => {
    const fixture = mount({ canCompare: false });
    expect(q<HTMLButtonElement>(fixture, '.panel-compare .btn-small:not(.compare-cancel):not(.compare-reveal)').disabled).toBe(true);
    expect(q(fixture, '.algo-status').textContent).toContain('Nothing to compare');
  });

  // R08
  it('choosing the open Compare tab again leaves its run alone', () => {
    const fixture = createUiFixture();
    const registry = new PanelRegistry();
    registry.register(createComparePanel());
    const shell = createStudioShell({ registry, contextFactory: (container) => ({ ...fixture.ctx, container }), host: fixture.host });
    shell.open();
    const tab = q<HTMLButtonElement>(fixture, '[role="tab"]');
    tab.focus();
    tab.click();
    tab.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true }));
    expect(fixture.spies.compareCancel).not.toHaveBeenCalled();
    shell.destroy();
  });

  // R09
  it('the focus follows from Compare to Cancel and back, and from Show order to Compare', () => {
    vi.useFakeTimers();
    const fixture = createUiFixture();
    let can = true;
    fixture.ctx.services.compare.canCompare = () => can;
    createComparePanel().mount(fixture.ctx);
    const compare = q<HTMLButtonElement>(fixture, '.panel-compare .btn-small');
    const cancel = q<HTMLButtonElement>(fixture, '.compare-cancel');

    compare.focus();
    can = false;
    fixture.events.emit('compare:state', 'ready');
    expect(document.activeElement).toBe(cancel);

    fixture.events.emit('compare:state', 'done'); // the mouth is still coming to rest
    expect(document.activeElement).not.toBe(cancel);
    expect(document.activeElement).not.toBe(document.body);
    can = true;
    vi.advanceTimersByTime(500);
    expect(document.activeElement).toBe(compare);

    fixture.events.emit('compare:result', result({ blind: true }));
    const reveal = q<HTMLButtonElement>(fixture, '.compare-reveal');
    reveal.focus();
    reveal.click();
    expect(document.activeElement).toBe(compare);
  });

  it('a run that ends does not pull the focus from another control', () => {
    const fixture = mount();
    const blind = q<HTMLInputElement>(fixture, 'input[type="checkbox"]');
    fixture.events.emit('compare:state', 'ready');
    blind.focus();
    fixture.events.emit('compare:state', 'done');
    expect(document.activeElement).toBe(blind);
  });

  it('clicking Compare runs the service with the blind flag', () => {
    const fixture = mount();
    q<HTMLInputElement>(fixture, 'input[type="checkbox"]').checked = true;
    q<HTMLButtonElement>(fixture, '.panel-compare .btn-small').click();
    expect(fixture.spies.compareRun).toHaveBeenCalledWith({ blind: true });
  });

  it('playing-a highlights chip A (aria-current) and shows cancel; playing-b moves the highlight', () => {
    const fixture = mount();
    const cancel = q<HTMLButtonElement>(fixture, '.compare-cancel');
    expect(cancel.classList.contains('hidden')).toBe(true);

    fixture.events.emit('compare:state', 'playing-a');
    const chips = [...fixture.host.querySelectorAll<HTMLElement>('.compare-chip')];
    const chipA = defined(chips[0]);
    const chipB = defined(chips[1]);
    expect(chipA.getAttribute('aria-current')).toBe('true');
    expect(chipB.hasAttribute('aria-current')).toBe(false);
    expect(cancel.classList.contains('hidden')).toBe(false);

    fixture.events.emit('compare:state', 'playing-b');
    expect(chipA.hasAttribute('aria-current')).toBe(false);
    expect(chipB.getAttribute('aria-current')).toBe('true');

    cancel.click();
    expect(fixture.spies.compareCancel).toHaveBeenCalledTimes(1);
  });

  it('cancel affordance disappears when the run is cancelled or done', () => {
    const fixture = mount();
    const cancel = q<HTMLButtonElement>(fixture, '.compare-cancel');
    fixture.events.emit('compare:state', 'predicting');
    expect(cancel.classList.contains('hidden')).toBe(false);
    fixture.events.emit('compare:cancelled', 'user_interrupted');
    expect(cancel.classList.contains('hidden')).toBe(true);
    expect(q(fixture, '.algo-status').textContent).toContain('interrupted');
  });

  it('blind result hides the order until the reveal button is pressed', () => {
    const fixture = mount();
    fixture.events.emit('compare:state', 'ready');
    fixture.events.emit('compare:result', result({ blind: true }));
    const status = q(fixture, '.algo-status');
    expect(status.textContent).not.toContain('order');
    expect(status.textContent).not.toContain('LIVE');
    expect([...fixture.host.querySelectorAll('.compare-chip')].map((c) => c.textContent)).toEqual(['A', 'B']);
    const reveal = q<HTMLButtonElement>(fixture, '.compare-reveal');
    expect(reveal.classList.contains('hidden')).toBe(false);

    reveal.click();
    expect(status.textContent).toContain('order: A2F');
    expect([...fixture.host.querySelectorAll('.compare-chip')].map((c) => c.textContent)).toEqual(['A: A2F', 'B: LIVE']);
    expect(reveal.classList.contains('hidden')).toBe(true);
  });

  it('non-blind result shows the order immediately and no reveal button', () => {
    const fixture = mount();
    fixture.events.emit('compare:result', result({ order: ['live', 'a2f'] }));
    expect(q(fixture, '.algo-status').textContent).toContain('order: LIVE');
    expect(q(fixture, '.compare-reveal').classList.contains('hidden')).toBe(true);
  });

  it('a new run clears the previous reveal state', () => {
    const fixture = mount();
    fixture.events.emit('compare:result', result({ blind: true }));
    fixture.events.emit('compare:state', 'ready');
    expect(q(fixture, '.compare-reveal').classList.contains('hidden')).toBe(true);
  });

  it('A2F segment option is disabled with a reason tooltip when the service is unreachable, but stays usable otherwise', async () => {
    const segment = (fixture: UiFixture, name: string): HTMLButtonElement =>
      [...fixture.host.querySelectorAll<HTMLButtonElement>('.segment-btn')].find((b) => b.textContent === name)!;
    const fixture = mount();
    const a2f = segment(fixture, 'A2F');
    expect(a2f.disabled).toBe(false);

    // A failed comparison is the first sign that the service does not answer.
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('network');
      })
    );
    fixture.events.emit('compare:state', 'error');
    await vi.waitFor(() => {
      expect(a2f.disabled).toBe(true);
      expect(a2f.title).toContain('not reachable');
    });
    expect(segment(fixture, 'LIVE').disabled).toBe(false);

    // The service is back: a finished comparison proves it.
    fixture.events.emit('compare:state', 'done');
    expect(a2f.disabled).toBe(false);
    expect(a2f.classList.contains('unavailable')).toBe(false);
    expect(a2f.title).toBe('A2F frames');
  });

  it('asks no server when it is mounted', () => {
    mount();
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    { random: 0.1, heard: ['LIVE', 'A2F'] },
    { random: 0.9, heard: ['A2F', 'LIVE'] },
  ])('the lit chip is the track that is heard, and "Show order" names it ($heard)', async ({ random, heard }) => {
    const fixture = createUiFixture();
    const { events } = fixture;
    const buffer = new LastTurnBuffer({ events });
    events.emit('audio:chunk', {
      bytes: new Uint8Array(4),
      alignment: { chars: ['a'], char_start_times_ms: [0], char_durations_ms: [50] },
      epoch: 0,
      startTime: 0,
      sampleRate: 16000,
      owner: 'live',
    });
    const litChip = (): string => fixture.host.querySelector('.compare-chip[aria-current="true"]')?.textContent ?? 'none';
    const seen: string[] = [];
    vi.useFakeTimers();
    const { output, face } = speechFixture({ events });
    face.onAudioChunk.mockImplementation(() => seen.push(`${litChip()}: LIVE`));
    face.feedFrames.mockImplementation(() => seen.push(`${litChip()}: A2F`));
    fixture.ctx.services.compare = new CompareController({
      buffer,
      events,
      output,
      getFaceController: () => face as never,
      getA2fUrl: () => 'http://127.0.0.1:8000',
      random: () => random,
      predict: async () => ({ parsed: { clip: CLIP } as never, predictMs: 5 }),
    });
    createComparePanel().mount(fixture.ctx);

    const running = fixture.ctx.services.compare.run({ blind: true });
    await vi.advanceTimersByTimeAsync(1000);
    expect(await running).toBe(true);
    expect(seen).toEqual([`A: ${heard[0]}`, `B: ${heard[1]}`]);

    q<HTMLButtonElement>(fixture, '.compare-reveal').click();
    expect([...fixture.host.querySelectorAll('.compare-chip')].map((chip) => chip.textContent)).toEqual(seen);
  });
});

describe('compare UI at rest (20-04)', () => {
  const compareButton = (fixture: UiFixture): HTMLButtonElement => q<HTMLButtonElement>(fixture, '.compare-actions .btn-small');
  const line = (fixture: UiFixture): string => q(fixture, '.algo-status').textContent;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({}))
    );
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('notices without an event that a comparison has become possible', () => {
    const options = { canCompare: false };
    const fixture = mount(options);
    expect(compareButton(fixture).disabled).toBe(true);
    expect(line(fixture)).toContain('Nothing to compare');

    // The face comes to rest shortly after the last sound, and nothing announces it.
    options.canCompare = true;
    vi.advanceTimersByTime(500);
    expect(compareButton(fixture).disabled).toBe(false);
    expect(line(fixture)).toBe('');
  });

  it('a failed comparison does not leave "processing" behind', () => {
    const fixture = mount();
    fixture.events.emit('compare:state', 'predicting');
    expect(line(fixture)).toContain('processing');
    fixture.events.emit('compare:state', 'error');
    expect(line(fixture)).toBe('');
  });

  it('a cancelled comparison keeps its explanation', () => {
    const fixture = mount({ canCompare: false });
    fixture.events.emit('compare:state', 'idle');
    fixture.events.emit('compare:cancelled', 'user_interrupted');
    expect(line(fixture)).toContain('interrupted');
    vi.advanceTimersByTime(1000);
    expect(line(fixture)).toContain('interrupted');
  });

  it.each([
    ['stopped', 'Comparison cancelled.'],
    ['client_interrupted', 'Comparison cancelled.'],
    ['user_interrupted', 'Comparison interrupted by a new conversation turn.'],
    ['replaced', 'Comparison interrupted: something else is speaking now.'],
  ] as const)('D-02: a run that has ended with "%s" says "%s"', (reason, text) => {
    const fixture = mount({ canCompare: false });
    fixture.events.emit('compare:cancelled', reason);
    expect(line(fixture)).toBe(text);
  });

  it('destroy leaves no timer behind', () => {
    const fixture = createUiFixture();
    const handle = createComparePanel().mount(fixture.ctx);
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    handle.destroy();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('destroy ends a comparison: nobody could cancel it any more', () => {
    const fixture = createUiFixture();
    const handle = createComparePanel().mount(fixture.ctx);
    expect(fixture.spies.compareCancel).not.toHaveBeenCalled();
    handle.destroy();
    expect(fixture.spies.compareCancel).toHaveBeenCalledTimes(1);
  });

  it('leaving the Studio ends a comparison: the panel is only hidden', () => {
    const fixture = createUiFixture({ uiMode: 'studio' });
    const handle = createComparePanel().mount(fixture.ctx);
    fixture.ctx.services.uiMode.set('user');
    expect(fixture.spies.compareCancel).toHaveBeenCalledTimes(1);
    fixture.ctx.services.uiMode.set('studio');
    expect(fixture.spies.compareCancel).toHaveBeenCalledTimes(1);
    handle.destroy();
    fixture.ctx.services.uiMode.set('user');
    expect(fixture.spies.compareCancel).toHaveBeenCalledTimes(2); // the one of destroy()
  });

  it.each(['predicting', 'done'])('a late answer of an old check does not switch A2F off after "%s"', async (state) => {
    let fail = (_error: Error): void => undefined;
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise((_resolve, reject) => (fail = reject)))
    );
    const fixture = mount();
    const a2f = defined([...fixture.host.querySelectorAll<HTMLButtonElement>('.segment-btn')].find((b) => b.textContent === 'A2F'));
    fixture.events.emit('compare:state', 'error');
    fixture.events.emit('compare:state', state);
    fail(new TypeError('network'));
    await vi.advanceTimersByTimeAsync(0);
    expect(a2f.disabled).toBe(false);
  });
});
