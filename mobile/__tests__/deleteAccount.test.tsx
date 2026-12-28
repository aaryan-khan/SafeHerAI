import { fireEvent, render, screen } from '@testing-library/react-native';
import { Alert } from 'react-native';
import { ApiError } from '@/api/client';
import { useAuth } from '@/auth/AuthContext';
import DeleteAccountScreen from '@/app/delete-account';

jest.mock('expo-router', () => ({
  router: { back: jest.fn(), replace: jest.fn(), push: jest.fn(), canGoBack: jest.fn(() => true) },
}));
jest.mock('@/auth/AuthContext', () => ({ useAuth: jest.fn() }));

function withServer(deleteAccount: jest.Mock) {
  (useAuth as jest.Mock).mockReturnValue({ deleteAccount });
  return deleteAccount;
}

async function answerDialog(choice: 'Delete account' | 'Cancel') {
  const [, , buttons] = (Alert.alert as jest.Mock).mock.calls.at(-1);
  await buttons.find((b: { text: string }) => b.text === choice).onPress?.();
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});

describe('DeleteAccountScreen', () => {
  it('explains what is deleted and that reports are kept without a name', async () => {
    withServer(jest.fn());
    await render(<DeleteAccountScreen />);
    expect(screen.getByText('Your trusted contacts')).toBeOnTheScreen();
    expect(screen.getByText(/Nothing links them to you any more/)).toBeOnTheScreen();
  });

  it('needs the password, then a second confirmation, before deleting', async () => {
    const deleteAccount = withServer(jest.fn().mockResolvedValue(undefined));
    await render(<DeleteAccountScreen />);

    await fireEvent.press(screen.getByRole('button', { name: 'Delete my account' }));
    expect(screen.getByText('Enter your password to confirm.')).toBeOnTheScreen();
    expect(Alert.alert).not.toHaveBeenCalled();

    await fireEvent.changeText(screen.getByLabelText('Your password'), 'correct-horse');
    await fireEvent.press(screen.getByRole('button', { name: 'Delete my account' }));
    await answerDialog('Cancel');
    expect(deleteAccount).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByRole('button', { name: 'Delete my account' }));
    await answerDialog('Delete account');
    expect(deleteAccount).toHaveBeenCalledWith('correct-horse');
  });

  it('shows a wrong password next to the field', async () => {
    withServer(jest.fn().mockRejectedValue(new ApiError('http', 400, 'Wrong password', "That password isn't right.")));
    await render(<DeleteAccountScreen />);
    await fireEvent.changeText(screen.getByLabelText('Your password'), 'nope');
    await fireEvent.press(screen.getByRole('button', { name: 'Delete my account' }));
    await answerDialog('Delete account');
    expect(await screen.findByText("That password isn't right.")).toBeOnTheScreen();
  });

  it('explains when an SOS is still active', async () => {
    withServer(
      jest.fn().mockRejectedValue(
        new ApiError('http', 409, 'SOS is active', "End your SOS (I'm safe) before deleting your account."),
      ),
    );
    await render(<DeleteAccountScreen />);
    await fireEvent.changeText(screen.getByLabelText('Your password'), 'correct-horse');
    await fireEvent.press(screen.getByRole('button', { name: 'Delete my account' }));
    await answerDialog('Delete account');
    expect(await screen.findByText(/End your SOS/)).toBeOnTheScreen();
  });
});
