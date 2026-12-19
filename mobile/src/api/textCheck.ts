import type { IncidentCategory } from './incidents';

/**
 * Hints about report text while someone types (Milestone 10).
 * The backend asks SafeHerAI's own AI service; the text is not stored. Hints never block sending.
 */
export type TextHints = {
  /** false = no hints right now (AI service off or busy). Show nothing then. */
  available: boolean;
  /** Kinds of personal details the text seems to contain, e.g. ["PHONE", "VEHICLE"]. */
  personalInfoKinds: string[];
  /** A suggested category, or null if the AI isn't sure enough. The person always chooses. */
  suggestedCategory: IncidentCategory | null;
};

/** Wait this long after the last key press before checking, so we don't check every letter. */
export const TEXT_CHECK_DELAY_MS = 1_200;
/** Shorter texts are not checked (the AI makes no suggestion for them either). */
export const TEXT_CHECK_MIN_CHARS = 12;

const KIND_LABEL: Record<string, string> = {
  PHONE: 'a phone number',
  EMAIL: 'an email address',
  AADHAAR: 'an Aadhaar number',
  PAN: 'a PAN number',
  VEHICLE: 'a vehicle number',
  ADDRESS: 'an address',
};

/**
 * "This looks like a phone number and a vehicle number." or null if nothing was found.
 * Unknown kinds are ignored.
 */
export function personalInfoSentence(kinds: string[]): string | null {
  const labels = kinds.map((k) => KIND_LABEL[k]).filter((l): l is string => Boolean(l));
  if (labels.length === 0) return null;
  const list = labels.length === 1 ? labels[0] : `${labels.slice(0, -1).join(', ')} and ${labels[labels.length - 1]}`;
  return `This looks like it includes ${list}.`;
}
