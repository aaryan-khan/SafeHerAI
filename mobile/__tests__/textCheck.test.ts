import { personalInfoSentence } from '@/api/textCheck';

describe('personalInfoSentence', () => {
  it('names one, two or more kinds in plain words', () => {
    expect(personalInfoSentence(['PHONE'])).toBe('This looks like it includes a phone number.');
    expect(personalInfoSentence(['PHONE', 'VEHICLE'])).toBe('This looks like it includes a phone number and a vehicle number.');
    expect(personalInfoSentence(['EMAIL', 'AADHAAR', 'ADDRESS'])).toBe(
      'This looks like it includes an email address, an Aadhaar number and an address.',
    );
  });

  it('says nothing when nothing (known) was found', () => {
    expect(personalInfoSentence([])).toBeNull();
    expect(personalInfoSentence(['SOMETHING_NEW'])).toBeNull();
  });
});
