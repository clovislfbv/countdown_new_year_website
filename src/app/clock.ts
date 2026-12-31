// Time of the party: Paris midnight, on a clock corrected against a time server.

let correction = 0;

/** Milliseconds to add to the computer's clock to get the exact time. */
export function setCorrection(milliseconds: number) {
  correction = milliseconds;
}

/** Paris is at UTC+1 on New Year's Eve, whatever the computer's time zone. */
const PARIS = 60 * 60 * 1000;

/** The instant the given year starts in Paris. */
export function parisNewYear(year: number): number {
  return Date.UTC(year, 0, 1) - PARIS;
}

export function parisYear(date: Date): number {
  return new Date(date.getTime() + PARIS).getUTCFullYear();
}

// "?demo=30" pretends that midnight is 30 seconds away, to rehearse the show.
const demo = new URLSearchParams(window.location.search).get('demo');
const offset =
  demo === null ? 0 : parisNewYear(parisYear(new Date()) + 1) - Number(demo) * 1000 - Date.now();

export function now(): Date {
  return new Date(Date.now() + correction + offset);
}

export type Phase = 'world' | 'french' | 'party';

const FIVE_MINUTES = 5 * 60 * 1000;

/** French live from 23:55 to 00:05 in Paris, with the party on top from midnight. */
export function phaseAt(date: Date): Phase {
  const year = parisYear(date);
  if (date.getTime() - parisNewYear(year) < FIVE_MINUTES) {
    return 'party';
  }
  return parisNewYear(year + 1) - date.getTime() <= FIVE_MINUTES ? 'french' : 'world';
}
