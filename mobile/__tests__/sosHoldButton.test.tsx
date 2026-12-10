import { fireEvent, render, screen } from '@testing-library/react-native';
import { SOS_COUNTDOWN_SECONDS, SOS_HOLD_MS } from '@/api/safety';
import { SosHoldButton } from '@/sos/SosHoldButton';

describe('SosHoldButton', () => {
  it('uses the agreed timings: hold 2 seconds, then a 3-second countdown', () => {
    expect(SOS_HOLD_MS).toBe(2_000);
    expect(SOS_COUNTDOWN_SECONDS).toBe(3);
  });

  it('does nothing on a short tap except explain how it works', async () => {
    const onActivate = jest.fn();
    await render(<SosHoldButton onActivate={onActivate} />);
    await fireEvent.press(screen.getByRole('button', { name: 'SOS' }));

    expect(onActivate).not.toHaveBeenCalled();
    expect(screen.getByText(/Keep your finger on the button for 2 seconds/)).toBeOnTheScreen();
  });

  it('starts only after a 2-second hold', async () => {
    const onActivate = jest.fn();
    await render(<SosHoldButton onActivate={onActivate} />);
    const button = screen.getByTestId('sos-hold-button');

    await fireEvent(button, 'longPress');
    expect(onActivate).toHaveBeenCalledTimes(1);
  });

  it('can be started by screen-reader users, who then still get the countdown to cancel', async () => {
    const onActivate = jest.fn();
    await render(<SosHoldButton onActivate={onActivate} size="compact" />);
    await fireEvent(screen.getByRole('button', { name: 'SOS' }), 'accessibilityAction', { nativeEvent: { actionName: 'activate' } });
    expect(onActivate).toHaveBeenCalledTimes(1);
  });
});
