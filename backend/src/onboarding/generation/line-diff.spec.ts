import { unifiedDiff } from './line-diff';

describe('unifiedDiff', () => {
  it('returns an empty string for identical text', () => {
    expect(unifiedDiff('a\nb', 'a\nb', 'old', 'new')).toBe('');
  });

  it('marks removed and added lines and keeps nearby context', () => {
    const before = ['one', 'two', 'three', 'four', 'five', 'six', 'seven'].join('\n');
    const after = ['one', 'two', 'THREE', 'four', 'five', 'six', 'seven'].join('\n');
    const diff = unifiedDiff(before, after, 'Dockerfile', 'Dockerfile.opsintel');
    expect(diff.split('\n')).toEqual([
      '--- Dockerfile',
      '+++ Dockerfile.opsintel',
      ' one',
      ' two',
      '-three',
      '+THREE',
      ' four',
      ' five',
      ' six',
    ]);
  });

  it('collapses unchanged stretches between separate changes', () => {
    const lines = Array.from({ length: 20 }, (_, i) => `line ${i}`);
    const changed = [...lines];
    changed[0] = 'first';
    changed[19] = 'last';
    const diff = unifiedDiff(lines.join('\n'), changed.join('\n'), 'a', 'b');
    expect(diff).toContain('...');
    expect(diff).toContain('-line 0');
    expect(diff).toContain('+last');
  });
});
