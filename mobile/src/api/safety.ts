/**
 * Trusted contacts and SOS: types and small helpers shared by the screens.
 *
 * IMPORTANT: in this version the server only has ALERTS_MODE=dry_run. It records SOS alerts
 * but sends NOTHING to anyone. Screens must never say an alert was sent unless its status is SENT.
 */

export type Contact = { id: string; name: string; phone: string; createdAt: string };
export type ContactList = { items: Contact[]; max: number };
export type ContactInput = { name: string; phone: string };

export type AlertStatus = 'NOT_SENT_DRY_RUN' | 'SENT' | 'FAILED';
export type SosAlert = { contactName: string; phoneLast4: string; channel: 'SMS'; status: AlertStatus };

export type SosEvent = {
  id: string;
  status: 'ACTIVE' | 'RESOLVED';
  startedAt: string;
  resolvedAt: string | null;
  latitude: number | null;
  longitude: number | null;
  accuracyMeters: number | null;
  /** True while the server is in dry-run mode: nothing was sent to anyone. */
  testMode: boolean;
  alerts: SosAlert[];
};

export type StartSos = {
  clientRequestId: string;
  latitude?: number;
  longitude?: number;
  accuracyMeters?: number;
};

/** How long to hold the SOS button, and the countdown after it (decision 1A, with 3 seconds). */
export const SOS_HOLD_MS = 2_000;
export const SOS_COUNTDOWN_SECONDS = 3;

/**
 * A random id the phone makes once per SOS. Sending it again (a retry after a timeout) can never
 * create a second SOS on the server. It doesn't need to be secret, only unique.
 */
export function newRequestId(random: () => number = Math.random): string {
  const hex = Array.from({ length: 32 }, () => Math.floor(random() * 16).toString(16));
  hex[12] = '4'; // version 4
  hex[16] = ((parseInt(hex[16], 16) & 0x3) | 0x8).toString(16); // variant 10xx
  const s = hex.join('');
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20)}`;
}

/**
 * The same check the server does, so the form can say what's wrong before sending.
 * Returns +91XXXXXXXXXX, or null if it isn't an Indian mobile number.
 */
export function normalizeIndianMobile(input: string): string | null {
  const trimmed = input.trim();
  if (!/^\+?[0-9 ()\-.]{10,20}$/.test(trimmed)) return null;
  let digits = trimmed.replace(/[^0-9]/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    digits = digits.slice(2);
  } else if (digits.length === 11 && digits.startsWith('0')) {
    digits = digits.slice(1);
  } else if (trimmed.startsWith('+')) {
    return null; // a "+" number that isn't +91
  }
  return /^[6-9][0-9]{9}$/.test(digits) ? `+91${digits}` : null;
}

/** "+91 98765 43210" for display. */
export function formatPhone(phone: string): string {
  const m = /^\+91(\d{5})(\d{5})$/.exec(phone);
  return m ? `+91 ${m[1]} ${m[2]}` : phone;
}

/** What each alert status means, in plain words. Never says "sent" unless it really was. */
export function alertStatusLabel(status: AlertStatus): string {
  switch (status) {
    case 'NOT_SENT_DRY_RUN':
      return 'Not sent (test mode)';
    case 'SENT':
      return 'Sent';
    case 'FAILED':
      return 'Failed to send';
  }
}

/** A link anyone can open to see a point on a map. */
export function mapLink(latitude: number, longitude: number): string {
  const lat = latitude.toFixed(5);
  const lon = longitude.toFixed(5);
  return `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=18/${lat}/${lon}`;
}

/** The text the user can send to contacts from their own SMS app. */
export function sosMessage(
  name: string,
  location: { latitude: number; longitude: number; accuracyMeters?: number | null } | null,
): string {
  const where = location
    ? `My location${location.accuracyMeters ? ` (accurate to about ${Math.round(location.accuracyMeters)} m)` : ''}: ${mapLink(location.latitude, location.longitude)}`
    : 'My location is not available.';
  return `SOS from ${name}. I may need help. ${where} Sent from SafeHerAI.`;
}

/**
 * Opens the phone's SMS app with the numbers and text filled in. The user still has to press Send:
 * the app never sends a message by itself.
 */
export function smsUrl(phones: string[], body: string): string {
  return `sms:${phones.join(',')}?body=${encodeURIComponent(body)}`;
}

/** The emergency number in India. Opening this only shows the dialer; it never calls by itself. */
export const EMERGENCY_DIAL_URL = 'tel:112';
