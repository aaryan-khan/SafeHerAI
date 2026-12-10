import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Alert } from 'react-native';
import { ApiError } from '@/api/client';
import type { Contact } from '@/api/safety';
import { useAuth } from '@/auth/AuthContext';
import ContactsScreen from '@/app/contacts';

jest.mock('expo-router', () => ({
  router: { back: jest.fn(), replace: jest.fn(), push: jest.fn(), canGoBack: jest.fn(() => true) },
}));
jest.mock('@/auth/AuthContext', () => ({ useAuth: jest.fn() }));

const ASHA: Contact = { id: 'c1', name: 'Asha', phone: '+919876543210', createdAt: '2026-12-10T10:00:00Z' };

function withServer(items: Contact[], overrides: Record<string, unknown> = {}) {
  const auth = {
    contacts: jest.fn().mockResolvedValue({ items, max: 5 }),
    addContact: jest.fn().mockResolvedValue(ASHA),
    updateContact: jest.fn().mockResolvedValue(ASHA),
    deleteContact: jest.fn().mockResolvedValue(undefined),
    ...overrides,
  };
  (useAuth as jest.Mock).mockReturnValue(auth);
  return auth;
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});

describe('ContactsScreen', () => {
  it('says plainly that nobody is messaged yet, and suggests the own number for testing', async () => {
    withServer([]);
    await render(<ContactsScreen />);
    expect(screen.getByText(/nobody on this list gets a message/)).toBeOnTheScreen();
    expect(await screen.findByText('No trusted contacts yet')).toBeOnTheScreen();
  });

  it('lists contacts with readable numbers', async () => {
    withServer([ASHA]);
    await render(<ContactsScreen />);
    expect(await screen.findByText('+91 98765 43210')).toBeOnTheScreen();
  });

  it('checks the number before sending, then saves it in +91 form', async () => {
    const auth = withServer([]);
    await render(<ContactsScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Add a contact' }));

    await fireEvent.changeText(screen.getByLabelText('Name'), 'Asha');
    await fireEvent.changeText(screen.getByLabelText('Mobile number'), '12345');
    await fireEvent.press(screen.getByRole('button', { name: 'Add contact' }));
    expect(screen.getByText(/Enter an Indian mobile number/)).toBeOnTheScreen();
    expect(auth.addContact).not.toHaveBeenCalled();

    await fireEvent.changeText(screen.getByLabelText('Mobile number'), '098765 43210');
    await fireEvent.press(screen.getByRole('button', { name: 'Add contact' }));
    expect(auth.addContact).toHaveBeenCalledWith({ name: 'Asha', phone: '+919876543210' });
    expect(await screen.findByText('Contact added.')).toBeOnTheScreen();
  });

  it("shows the server's reason, e.g. a duplicate", async () => {
    withServer([], {
      addContact: jest.fn().mockRejectedValue(new ApiError('http', 409, 'Already a contact', 'This number is already one of your trusted contacts.')),
    });
    await render(<ContactsScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Add a contact' }));
    await fireEvent.changeText(screen.getByLabelText('Name'), 'Asha');
    await fireEvent.changeText(screen.getByLabelText('Mobile number'), '9876543210');
    await fireEvent.press(screen.getByRole('button', { name: 'Add contact' }));
    expect(await screen.findByText('This number is already one of your trusted contacts.')).toBeOnTheScreen();
  });

  it('removes a contact only after confirming', async () => {
    const auth = withServer([ASHA]);
    await render(<ContactsScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Remove' }));
    expect(auth.deleteContact).not.toHaveBeenCalled();

    const [, , buttons] = (Alert.alert as jest.Mock).mock.calls[0];
    await act(async () => buttons.find((b: { text: string }) => b.text === 'Remove').onPress());
    expect(auth.deleteContact).toHaveBeenCalledWith('c1');
    expect(await screen.findByText('Asha was removed.')).toBeOnTheScreen();
  });

  it('hides "Add" once the limit of 5 is reached', async () => {
    withServer([1, 2, 3, 4, 5].map((n) => ({ ...ASHA, id: `c${n}`, name: `Contact ${n}`, phone: `+91987654321${n}` })));
    await render(<ContactsScreen />);
    expect(await screen.findByText(/maximum of 5 contacts/)).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Add a contact' })).toBeNull();
  });
});
