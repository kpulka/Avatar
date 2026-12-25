import { describe, it, expect, vi } from 'vitest';
import { AnimationSourceRegistry, createDefaultAnimationSources } from '../src/lipsync/animation-sources';

describe('AnimationSourceRegistry (open ids)', () => {
  it('built-in source labels are English (the language gate matches diacritics only, so check the words)', () => {
    const labels = createDefaultAnimationSources()
      .list()
      .map((s) => s.label);
    expect(labels).toEqual(['LIVE visemes', 'A2F (local)']);
  });

  it('registers a third source with its own short badge, no union edit needed', () => {
    const registry = createDefaultAnimationSources();
    const apply = vi.fn();
    registry.register({ id: 'synth', label: 'Synthetic', short: 'SYNTH', available: () => true, apply });
    expect(registry.list().map((s) => s.short)).toEqual(['LIVE', 'A2F', 'SYNTH']);
    // eslint-disable-next-line @typescript-eslint/no-unsafe-return -- test double / mock typing: the value comes from an untyped mock or JSON fixture
    registry.get('synth')!.apply({ setSource: (mode) => apply(mode) });
    expect(apply).toHaveBeenCalled();
  });

  it('warns and overwrites on a duplicate id', () => {
    const registry = new AnimationSourceRegistry();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const spec = { id: 'x', label: 'X', short: 'X', available: () => true, apply: () => {} };
    registry.register(spec);
    registry.register({ ...spec, label: 'X2' });
    expect(registry.get('x')?.label).toBe('X2');
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});
