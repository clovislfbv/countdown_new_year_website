import { parisNewYear, phaseAt } from './clock';

describe('phaseAt', () => {
  it('follows the schedule around midnight in Paris', () => {
    const midnight = Date.UTC(2026, 11, 31, 23);
    const at = (seconds: number) => phaseAt(new Date(midnight + seconds * 1000));

    expect(parisNewYear(2027)).toBe(midnight);
    expect(at(-301)).toBe('world');
    expect(at(-300)).toBe('french');
    expect(at(0)).toBe('party');
    expect(at(300)).toBe('world');
  });
});
