import {
  alertStatusLabel,
  formatPhone,
  mapLink,
  newRequestId,
  normalizeIndianMobile,
  smsUrl,
  sosMessage,
} from '@/api/safety';

describe('normalizeIndianMobile (same rules as the server)', () => {
  it.each(['9876543210', '98765 43210', '+91 98765 43210', '+91-98765-43210', '919876543210', '09876543210', '(98765) 43210'])(
    'accepts %s',
    (input) => expect(normalizeIndianMobile(input)).toBe('+919876543210'),
  );
  it.each(['', '12345', '5876543210', '98765432101', '+44 7911 123456', '98765abc10', '0222 345 6789'])('rejects %s', (input) =>
    expect(normalizeIndianMobile(input)).toBeNull(),
  );
});

describe('safety helpers', () => {
  it('formats numbers for display', () => {
    expect(formatPhone('+919876543210')).toBe('+91 98765 43210');
  });

  it('makes a different, valid id for every SOS', () => {
    const a = newRequestId();
    const b = newRequestId();
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(a).not.toBe(b);
  });

  it('never calls a test-mode alert "sent"', () => {
    expect(alertStatusLabel('NOT_SENT_DRY_RUN')).toBe('Not sent (test mode)');
    expect(alertStatusLabel('NOT_SENT_DRY_RUN').toLowerCase()).toContain('not sent');
    expect(alertStatusLabel('FAILED')).toBe('Failed to send');
  });

  it('writes an SOS text with a map link, or says the location is unknown', () => {
    const withLocation = sosMessage('Priya', { latitude: 19.0180123, longitude: 72.8430456, accuracyMeters: 12.4 });
    expect(withLocation).toContain('SOS from Priya');
    expect(withLocation).toContain('about 12 m');
    expect(withLocation).toContain(mapLink(19.0180123, 72.8430456));
    expect(mapLink(19.0180123, 72.8430456)).toBe('https://www.openstreetmap.org/?mlat=19.01801&mlon=72.84305#map=18/19.01801/72.84305');
    expect(sosMessage('Priya', null)).toContain('My location is not available.');
  });

  it('opens the SMS app with the numbers and the text filled in', () => {
    expect(smsUrl(['+919876543210', '+919123456789'], 'Help & more')).toBe('sms:+919876543210,+919123456789?body=Help%20%26%20more');
  });
});
