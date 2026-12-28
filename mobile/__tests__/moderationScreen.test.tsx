import { fireEvent, render, screen } from '@testing-library/react-native';
import { Alert } from 'react-native';
import { ApiError } from '@/api/client';
import type { ModerationItem } from '@/api/moderation';
import { useAuth } from '@/auth/AuthContext';
import ModerationScreen from '@/app/moderation';

jest.mock('expo-router', () => ({
  router: { back: jest.fn(), replace: jest.fn(), push: jest.fn(), canGoBack: jest.fn(() => true) },
}));
jest.mock('@/auth/AuthContext', () => ({ useAuth: jest.fn() }));

function item(overrides: Partial<ModerationItem> = {}): ModerationItem {
  return {
    id: 'r1',
    category: 'HARASSMENT',
    description: 'His number is 98765 43210',
    descriptionApproved: false,
    latitude: 19.076543,
    longitude: 72.877777,
    occurredAt: new Date(Date.now() - 3_600_000).toISOString(),
    verificationStatus: 'UNVERIFIED',
    moderationStatus: 'VISIBLE',
    createdAt: new Date(Date.now() - 1_800_000).toISOString(),
    textCheck: {
      personalInfoKinds: ['PHONE'],
      suggestedCategory: 'STALKING',
      confidence: 0.56,
      modelVersion: 'synthetic-v1',
      checkedAt: new Date().toISOString(),
    },
    ...overrides,
  };
}

function withServer(queue: ModerationItem[], moderate = jest.fn()) {
  const moderationQueue = jest.fn().mockResolvedValue(queue);
  (useAuth as jest.Mock).mockReturnValue({ moderationQueue, moderate });
  return { moderationQueue, moderate };
}

async function answerDialog(choice: string) {
  const [, , buttons] = (Alert.alert as jest.Mock).mock.calls.at(-1);
  await buttons.find((b: { text: string }) => b.text === choice).onPress?.();
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});

describe('ModerationScreen', () => {
  it('shows the full text, exact location and AI hints marked as possibly wrong', async () => {
    withServer([item()]);
    await render(<ModerationScreen />);
    expect(await screen.findByText('His number is 98765 43210')).toBeOnTheScreen();
    expect(screen.getByText('Exact location: 19.07654, 72.87778')).toBeOnTheScreen();
    expect(screen.getByText('AI hints (can be wrong)')).toBeOnTheScreen();
    expect(screen.getByText('This looks like it includes a phone number.')).toBeOnTheScreen();
    expect(screen.getByText(/Might be "Followed or stalked" \(56%\)/)).toBeOnTheScreen();
    expect(screen.getByText(/trained on made-up examples/)).toBeOnTheScreen();
  });

  it('approving text keeps an unverified report in the queue, verifying it too removes it', async () => {
    const after1 = { ...item(), descriptionApproved: true };
    const after2 = { ...after1, verificationStatus: 'VERIFIED' as const };
    const { moderate } = withServer([item()], jest.fn().mockResolvedValueOnce(after1).mockResolvedValueOnce(after2));
    await render(<ModerationScreen />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Approve text' }));
    expect(moderate).toHaveBeenCalledWith('r1', { descriptionApproved: true });
    expect(screen.queryByRole('button', { name: 'Approve text' })).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Mark verified' }));
    expect(moderate).toHaveBeenLastCalledWith('r1', { verificationStatus: 'VERIFIED' });
    expect(await screen.findByText('Nothing to review')).toBeOnTheScreen();
  });

  it('asks before removing text or hiding a report', async () => {
    const { moderate } = withServer([item()], jest.fn().mockResolvedValue({ ...item(), moderationStatus: 'HIDDEN' }));
    await render(<ModerationScreen />);

    await fireEvent.press(await screen.findByRole('button', { name: 'Hide report' }));
    await answerDialog('Cancel');
    expect(moderate).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByRole('button', { name: 'Remove text' }));
    await answerDialog('Cancel');
    expect(moderate).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByRole('button', { name: 'Hide report' }));
    await answerDialog('Hide report');
    expect(moderate).toHaveBeenCalledWith('r1', { moderationStatus: 'HIDDEN' });
    expect(await screen.findByText('Nothing to review')).toBeOnTheScreen();
  });

  it('shows an error and keeps the report when a decision fails', async () => {
    withServer([item()], jest.fn().mockRejectedValue(new ApiError('network')));
    await render(<ModerationScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Approve text' }));
    expect(await screen.findByText(/Can't reach the SafeHerAI server/)).toBeOnTheScreen();
    expect(screen.getByText('His number is 98765 43210')).toBeOnTheScreen();
  });

  it('says when there is nothing to review', async () => {
    withServer([]);
    await render(<ModerationScreen />);
    expect(await screen.findByText('Nothing to review')).toBeOnTheScreen();
  });
});
