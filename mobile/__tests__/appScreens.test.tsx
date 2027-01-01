import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import { ApiError } from '@/api/client';
import { checkHealth } from '@/api/health';
import { useAuth } from '@/auth/AuthContext';
import HomeScreen from '@/app/(tabs)/home';
import ProfileScreen from '@/app/(tabs)/profile';
import EditProfileScreen from '@/app/edit-profile';
import { SAFETY_TIPS, greetingFor, tipForDate } from '@/content/safetyTips';
import { validateDisplayName } from '@/validation/authForms';

jest.mock('@/auth/AuthContext', () => ({ useAuth: jest.fn() }));
jest.mock('@/api/health', () => ({ checkHealth: jest.fn() }));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: jest.fn(() => true) },
  // Runs the callback once, like a screen coming into focus.
  useFocusEffect: (callback: () => void) => require('react').useEffect(callback, [callback]),
}));

const USER = {
  id: 'u1',
  email: 'priya@example.com',
  displayName: 'Priya Sharma',
  role: 'USER',
  createdAt: '2026-10-28T10:00:00Z',
};

function fakeAuth(overrides: Record<string, unknown> = {}) {
  const auth = {
    state: { status: 'signedIn', user: USER },
    logout: jest.fn().mockResolvedValue(undefined),
    reloadProfile: jest.fn().mockResolvedValue(undefined),
    updateDisplayName: jest.fn().mockResolvedValue(undefined),
    activeSos: jest.fn().mockResolvedValue(null),
    activeWalk: jest.fn().mockResolvedValue(null),
    ...overrides,
  };
  (useAuth as jest.Mock).mockReturnValue(auth);
  return auth;
}

beforeEach(() => {
  jest.clearAllMocks();
  (checkHealth as jest.Mock).mockResolvedValue({ kind: 'up' });
});

describe('HomeScreen', () => {
  it('greets the user and shows the real server status', async () => {
    fakeAuth();
    await render(<HomeScreen />);

    expect(screen.getByText('Priya Sharma')).toBeOnTheScreen();
    expect(await screen.findByLabelText('Connected')).toBeOnTheScreen();
    expect(screen.getByLabelText('Signed in')).toBeOnTheScreen();
  });

  it('says honestly when the server cannot be reached, and can retry', async () => {
    (checkHealth as jest.Mock).mockResolvedValue({ kind: 'unreachable' });
    fakeAuth();
    await render(<HomeScreen />);

    const retry = await screen.findByRole('button', { name: 'Server unreachable. Tap to retry' });
    (checkHealth as jest.Mock).mockResolvedValue({ kind: 'up' });
    await fireEvent.press(retry);
    expect(await screen.findByLabelText('Connected')).toBeOnTheScreen();
  });

  it('marks unbuilt features as coming soon, and they cannot be tapped', async () => {
    fakeAuth();
    await render(<HomeScreen />);
    await screen.findByLabelText('Connected');

    expect(screen.getByLabelText('Real SOS alerts, coming soon')).toBeOnTheScreen();
    expect(screen.queryByLabelText('Safe Walk, coming soon')).toBeNull(); // built in M9
    expect(screen.queryByRole('button', { name: /Real SOS alerts/ })).toBeNull();
    expect(screen.getByText(/In an emergency in India, call/)).toHaveTextContent(/112/);
  });

  it('starts SOS only after holding the button, and goes to the countdown', async () => {
    fakeAuth();
    await render(<HomeScreen />);
    await screen.findByLabelText('Connected');

    await fireEvent.press(screen.getByRole('button', { name: 'SOS' }));
    expect(router.push).not.toHaveBeenCalledWith('/sos');
    await fireEvent(screen.getByTestId('sos-hold-button'), 'longPress');
    expect(router.push).toHaveBeenCalledWith('/sos');
  });

  it('shows an active SOS instead of the hold button, and opens it without a new countdown', async () => {
    fakeAuth({ activeSos: jest.fn().mockResolvedValue({ id: 'sos-1', status: 'ACTIVE' }) });
    await render(<HomeScreen />);

    await fireEvent.press(await screen.findByRole('button', { name: 'SOS is active. Open it' }));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/sos', params: { view: '1' } });
    expect(screen.queryByTestId('sos-hold-button')).toBeNull();
  });

  it('opens the report form', async () => {
    fakeAuth();
    await render(<HomeScreen />);
    await screen.findByLabelText('Connected');

    await fireEvent.press(screen.getByRole('button', { name: /Report an incident/ }));
    expect(router.push).toHaveBeenCalledWith('/report');
  });

  it('opens the safety map', async () => {
    fakeAuth();
    await render(<HomeScreen />);
    await screen.findByLabelText('Connected');

    expect(screen.queryByLabelText('Safety map, coming soon')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: /Safety map/ }));
    expect(router.push).toHaveBeenCalledWith('/map');
  });
});

describe('ProfileScreen', () => {
  it('shows the account details', async () => {
    fakeAuth();
    await render(<ProfileScreen />);

    expect(screen.getByText('priya@example.com')).toBeOnTheScreen();
    expect(screen.getByLabelText('Standard account')).toBeOnTheScreen();
  });

  it('opens Edit display name', async () => {
    fakeAuth();
    await render(<ProfileScreen />);
    await fireEvent.press(screen.getByRole('button', { name: /Edit display name/ }));
    expect(router.push).toHaveBeenCalledWith('/edit-profile');
  });
  
    it('opens My reports', async () => {
    fakeAuth();
    await render(<ProfileScreen />);
    await fireEvent.press(screen.getByRole('button', { name: /My reports/ }));
    expect(router.push).toHaveBeenCalledWith('/my-reports');
  });


  it('opens Delete account', async () => {
    fakeAuth();
    await render(<ProfileScreen />);
    await fireEvent.press(screen.getByRole('button', { name: /Delete account/ }));
    expect(router.push).toHaveBeenCalledWith('/delete-account');
  });

  it('shows Review reports only to moderators', async () => {
    fakeAuth();
    await render(<ProfileScreen />);
    expect(screen.queryByText('Review reports')).toBeNull();

    fakeAuth({ state: { status: 'signedIn', user: { ...USER, role: 'MODERATOR' } } });
    await render(<ProfileScreen />);
    await fireEvent.press(screen.getByRole('button', { name: /Review reports/ }));
    expect(router.push).toHaveBeenCalledWith('/moderation');
  });

  it('logs out', async () => {
    const auth = fakeAuth();
    await render(<ProfileScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Log out' }));
    expect(auth.logout).toHaveBeenCalled();
  });

  it('shows an error if refreshing fails', async () => {
    fakeAuth({ reloadProfile: jest.fn().mockRejectedValue(new ApiError('network')) });
    await render(<ProfileScreen />);
    await fireEvent.press(screen.getByRole('button', { name: /Refresh profile/ }));
    expect(await screen.findByText(/Can't reach the SafeHerAI server/)).toBeOnTheScreen();
  });
});

describe('EditProfileScreen', () => {
  it('starts with the current name and Save disabled until it changes', async () => {
    fakeAuth();
    await render(<EditProfileScreen />);

    expect(screen.getByLabelText('Display name').props.value).toBe('Priya Sharma');
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('saves a valid new name and goes back', async () => {
    const auth = fakeAuth();
    await render(<EditProfileScreen />);
    await fireEvent.changeText(screen.getByLabelText('Display name'), 'Priya S.');
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));

    expect(auth.updateDisplayName).toHaveBeenCalledWith('Priya S.');
    expect(router.back).toHaveBeenCalled();
  });

  it('blocks names with HTML characters without calling the server', async () => {
    const auth = fakeAuth();
    await render(<EditProfileScreen />);
    await fireEvent.changeText(screen.getByLabelText('Display name'), '<b>Priya</b>');
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));

    expect(screen.getByText("Use only letters, numbers, spaces and . ' _ -")).toBeOnTheScreen();
    expect(auth.updateDisplayName).not.toHaveBeenCalled();
  });

  it('stays on the screen and explains when saving fails', async () => {
    fakeAuth({ updateDisplayName: jest.fn().mockRejectedValue(new ApiError('timeout')) });
    await render(<EditProfileScreen />);
    await fireEvent.changeText(screen.getByLabelText('Display name'), 'Priya S.');
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText(/took too long/)).toBeOnTheScreen();
    expect(router.back).not.toHaveBeenCalled();
  });
});

describe('home content helpers', () => {
  it('greets by time of day', () => {
    expect(greetingFor(new Date(2026, 0, 1, 8))).toBe('Good morning');
    expect(greetingFor(new Date(2026, 0, 1, 14))).toBe('Good afternoon');
    expect(greetingFor(new Date(2026, 0, 1, 21))).toBe('Good evening');
    expect(greetingFor(new Date(2026, 0, 1, 2))).toBe('Good evening');
  });

  it('shows the same tip all day and a different one the next day', () => {
    const morning = tipForDate(new Date(2026, 5, 10, 7));
    expect(tipForDate(new Date(2026, 5, 10, 22))).toBe(morning);
    expect(tipForDate(new Date(2026, 5, 11, 7))).not.toBe(morning);
    expect(SAFETY_TIPS).toContain(morning);
  });

  it('validateDisplayName uses the same rules as registration', () => {
    expect(validateDisplayName('Priya S.')).toBeUndefined();
    expect(validateDisplayName('   ')).toBe('Please enter a display name.');
    expect(validateDisplayName('x'.repeat(51))).toContain('at most 50');
  });
});

describe('HomeScreen: Safe Journey', () => {
  it('opens Safe Journey when no journey is running', async () => {
    fakeAuth();
    await render(<HomeScreen />);
    await screen.findByLabelText('Connected');
    await fireEvent.press(screen.getByRole('button', { name: /^Safe Journey\. On foot, by cab, cycle, bus or train/ }));
    expect(router.push).toHaveBeenCalledWith('/walk');
  });

  it('shows a running journey with its arrival time instead', async () => {
    fakeAuth({
      activeWalk: jest.fn().mockResolvedValue({ id: 'w1', status: 'ACTIVE', expectedArrivalAt: '2026-12-10T14:30:00Z' }),
    });
    await render(<HomeScreen />);
    const card = await screen.findByRole('button', { name: /Safe Journey in progress\. Arrive by/ });
    expect(screen.queryByRole('button', { name: /^Safe Journey\. On foot, by cab, cycle, bus or train/ })).toBeNull();
    await fireEvent.press(card);
    expect(router.push).toHaveBeenCalledWith('/walk');
  });
});
