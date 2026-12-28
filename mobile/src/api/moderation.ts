import type { IncidentCategory, OwnIncident } from './incidents';

/**
 * The moderators' review queue (Milestone 11). Only accounts with the MODERATOR or ADMIN role can load it;
 * the server checks the role on every request.
 */

/** The AI service's hints about a report's text. They only help a moderator decide. */
export type ModerationTextCheck = {
  personalInfoKinds: string[];
  suggestedCategory: IncidentCategory | null;
  confidence: number | null;
  modelVersion: string;
  checkedAt: string;
};

/** A report waiting for review. Moderators see the exact location; other users only see it rounded. */
export type ModerationItem = OwnIncident & { textCheck: ModerationTextCheck | null };

/** A moderator's decision. Only the fields that are sent change. */
export type ModerationChange = {
  verificationStatus?: 'VERIFIED' | 'UNVERIFIED';
  moderationStatus?: 'VISIBLE' | 'HIDDEN';
  descriptionApproved?: boolean;
  /** Erases the text for good, e.g. because it names someone. */
  removeDescription?: boolean;
};

/** The same rule the server uses for its queue: still visible, and either unverified or with unapproved text. */
export function stillNeedsReview(report: OwnIncident): boolean {
  return (
    report.moderationStatus === 'VISIBLE' &&
    (report.verificationStatus === 'UNVERIFIED' || (report.description !== null && !report.descriptionApproved))
  );
}

export function isModerator(role: string | undefined): boolean {
  return role === 'MODERATOR' || role === 'ADMIN';
}
