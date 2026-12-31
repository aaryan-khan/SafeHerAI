import type { LatLon } from './routes';

/**
 * Place search (Milestone 13). The app asks our server, and the server asks HeiGIT's place search.
 * It only moves the map: it never says anything about how safe a place is. The text is not stored.
 */
export type Place = {
  name: string;
  /** The area, e.g. "Andheri West, Mumbai, Maharashtra". May be empty. */
  detail: string;
  latitude: number;
  longitude: number;
  /** OpenStreetMap's word for what it is, e.g. "bus_stop". Not shown as-is. */
  kind: string | null;
};

export type PlaceSearchResult = { places: Place[]; attribution: string };

export type PlaceSearchRequest = { query: string; near?: LatLon };

/** Wait this long after the last key press, so we search once per pause, not once per letter. */
export const SEARCH_DELAY_MS = 700;
/** Letters and digits needed before searching (spaces don't count). The server checks this too. */
export const SEARCH_MIN_CHARS = 3;
/** The server refuses longer text. */
export const SEARCH_MAX_CHARS = 100;

/** "  andheri   station " -> "andheri station". */
export function cleanQuery(text: string): string {
  return text.trim().replace(/\s+/g, ' ');
}

/** True when there's enough to search for. */
export function isSearchable(text: string): boolean {
  return cleanQuery(text).replace(/ /g, '').length >= SEARCH_MIN_CHARS;
}
