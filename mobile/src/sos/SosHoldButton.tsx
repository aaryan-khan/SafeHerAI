import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { Easing, cancelAnimation, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { SOS_HOLD_MS } from '@/api/safety';
import { Icon, Text, theme } from '@/ui';

type Props = {
  /** Called once the button has been held for 2 seconds (or activated by a screen reader). */
  onActivate: () => void;
  /** large: the Home card. compact: a small pill, e.g. on the map. */
  size?: 'large' | 'compact';
};

/**
 * The SOS button. It only starts SOS after being HELD for 2 seconds, so a pocket tap or a quick
 * touch can't trigger it. A bar fills while holding; letting go early cancels.
 * Screen-reader users activate it with the usual double tap (the countdown that follows still
 * gives them 3 seconds to cancel).
 */
export function SosHoldButton({ onActivate, size = 'large' }: Props) {
  const progress = useSharedValue(0);
  const [hint, setHint] = useState(false);
  const fill = useAnimatedStyle(() => ({ width: `${progress.value * 100}%` }));
  const compact = size === 'compact';

  function activate() {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
    progress.value = 0;
    setHint(false);
    onActivate();
  }

  return (
    <View style={compact ? undefined : styles.wrap}>
      <Pressable
        testID="sos-hold-button"
        delayLongPress={SOS_HOLD_MS}
        onPressIn={() => {
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
          progress.value = withTiming(1, { duration: SOS_HOLD_MS, easing: Easing.linear });
        }}
        onPressOut={() => {
          cancelAnimation(progress);
          progress.value = withTiming(0, { duration: theme.motion.fast });
        }}
        onLongPress={activate}
        // A short tap does nothing except explain how the button works.
        onPress={() => setHint(true)}
        accessibilityRole="button"
        accessibilityLabel="SOS"
        accessibilityHint="Press and hold for 2 seconds to start SOS. A 3 second countdown lets you cancel."
        accessibilityActions={[{ name: 'activate', label: 'Start SOS' }]}
        onAccessibilityAction={(event) => {
          if (event.nativeEvent.actionName === 'activate') activate();
        }}
        style={({ pressed }) => [compact ? styles.compact : styles.large, pressed && styles.pressed]}>
        <LinearGradient
          colors={theme.gradients.emergency}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
        {/* Fills from left to right while the button is held. */}
        <Animated.View style={[styles.fill, fill]} pointerEvents="none" />
        <Icon name="sos" size={compact ? 18 : 30} color={theme.colors.textOnPrimary} />
        {compact ? (
          <Text variant="label" style={styles.onRed}>
            Hold
          </Text>
        ) : (
          <View style={styles.texts}>
            <Text variant="subheading" style={styles.onRed}>
              Hold for SOS
            </Text>
            <Text variant="caption" style={styles.onRedMuted}>
              Press and hold 2 seconds
            </Text>
          </View>
        )}
      </Pressable>
      {hint && !compact ? (
        <Text variant="caption" color="warning" align="center" accessibilityLiveRegion="polite">
          Keep your finger on the button for 2 seconds to start SOS.
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: theme.spacing.xs },
  large: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.md,
    minHeight: 76,
    paddingHorizontal: theme.spacing.lg,
    borderRadius: theme.radii.lg,
    overflow: 'hidden',
    shadowColor: theme.palette.red,
    shadowOpacity: 0.45,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
  compact: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    height: 36,
    paddingHorizontal: theme.spacing.sm,
    borderRadius: theme.radii.pill,
    overflow: 'hidden',
  },
  fill: { position: 'absolute', left: 0, top: 0, bottom: 0, backgroundColor: 'rgba(255, 255, 255, 0.28)' },
  pressed: { opacity: 0.95 },
  texts: { flex: 1 },
  onRed: { color: theme.colors.textOnPrimary },
  onRedMuted: { color: 'rgba(255, 255, 255, 0.85)' },
});
