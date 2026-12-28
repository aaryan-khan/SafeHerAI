import type { OwnIncident } from '@/api/incidents';
import { isModerator, stillNeedsReview } from '@/api/moderation';

const base: OwnIncident = {
  id: 'r1',
  category: 'OTHER',
  description: 'Text',
  descriptionApproved: false,
  latitude: 19,
  longitude: 72,
  occurredAt: '2026-12-01T00:00:00Z',
  verificationStatus: 'VERIFIED',
  moderationStatus: 'VISIBLE',
  createdAt: '2026-12-01T00:00:00Z',
};

describe('stillNeedsReview (same rule as the server queue)', () => {
  it('keeps reports with unapproved text or that are unverified', () => {
    expect(stillNeedsReview(base)).toBe(true);
    expect(stillNeedsReview({ ...base, descriptionApproved: true, verificationStatus: 'UNVERIFIED' })).toBe(true);
  });
  it('drops reviewed, text-free-and-verified, or hidden reports', () => {
    expect(stillNeedsReview({ ...base, descriptionApproved: true })).toBe(false);
    expect(stillNeedsReview({ ...base, description: null })).toBe(false);
    expect(stillNeedsReview({ ...base, moderationStatus: 'HIDDEN' })).toBe(false);
  });
});

describe('isModerator', () => {
  it('is true for moderators and admins only', () => {
    expect(isModerator('MODERATOR')).toBe(true);
    expect(isModerator('ADMIN')).toBe(true);
    expect(isModerator('USER')).toBe(false);
    expect(isModerator(undefined)).toBe(false);
  });
});
