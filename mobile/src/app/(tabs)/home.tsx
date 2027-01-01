import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { checkHealth, type HealthResult } from '@/api/health';
import { clockTime, type Walk } from '@/api/walks';
import { useAuth } from '@/auth/AuthContext';
import { API_URL } from '@/config/env';
import { greetingFor, tipForDate } from '@/content/safetyTips';
import { SosHoldButton } from '@/sos/SosHoldButton';
import { Avatar, Card, Icon, Screen, Skeleton, StatusPill, Text, theme, type IconName } from '@/ui';

/** Features that are planned but not built yet. Shown clearly as "Coming soon" and not tappable. */
const UPCOMING: { icon: IconName; title: string }[] = [
  { icon: 'notifications_active', title: 'Real SOS alerts' },
];

const enter = (index: number) => FadeInDown.duration(theme.motion.slow).delay(70 * index);

export default function HomeScreen() {
  const { state, activeSos, activeWalk } = useAuth();
  const [server, setServer] = useState<HealthResult | null>(null);
  const [sosActive, setSosActive] = useState(false);
  const [walk, setWalk] = useState<Walk | null>(null);

  const checkServer = useCallback(async () => {
    setServer(null);
    setServer(await checkHealth(API_URL));
  }, []);

  useEffect(() => {
    checkServer();
  }, [checkServer]);

  // Each time Home is shown: is an SOS still active? (It stays active until "I'm safe".)
  useFocusEffect(
    useCallback(() => {
      let live = true;
      activeSos()
        .then((event) => live && setSosActive(event !== null))
        .catch(() => {}); // offline: the hold button below still works
      activeWalk()
        .then((w) => live && setWalk(w))
        .catch(() => {});
      return () => {
        live = false;
      };
    }, [activeSos, activeWalk]),
  );

  if (state.status !== 'signedIn') {
    return null; // the navigator is about to switch away
  }
  const { user } = state;
  const now = new Date();

  return (
    <Screen edges={['top']}>
      <Animated.View entering={enter(0)} style={styles.header}>
        <View style={styles.flex}>
          <Text variant="label" color="textMuted">
            {greetingFor(now)}
          </Text>
          <Text variant="title" accessibilityRole="header" numberOfLines={1}>
            {user.displayName}
          </Text>
        </View>
        <Pressable
          onPress={() => router.push('/profile')}
          accessibilityRole="button"
          accessibilityLabel="Open your profile">
          <Avatar name={user.displayName} size={48} />
        </Pressable>
      </Animated.View>

      <Animated.View entering={enter(1)} style={styles.section}>
        {sosActive ? (
          <Pressable
            onPress={() => router.push({ pathname: '/sos', params: { view: '1' } })}
            accessibilityRole="button"
            accessibilityLabel="SOS is active. Open it"
            style={({ pressed }) => [styles.sosActive, pressed && styles.pressed]}>
            <Icon name="sos" size={24} color={theme.colors.danger} />
            <View style={styles.flex}>
              <Text variant="bodyStrong">SOS is active</Text>
              <Text variant="caption" color="textMuted">
                Tap to open it, or to tell us you're safe
              </Text>
            </View>
            <Icon name="chevron_right" size={24} color={theme.colors.textSubtle} />
          </Pressable>
        ) : (
          <SosHoldButton onActivate={() => router.push('/sos')} />
        )}
      </Animated.View>

      <Animated.View entering={enter(1)}>
        <Card variant="glass">
          <Text variant="overline" color="textSubtle">
            STATUS
          </Text>
          <View style={styles.statusRow}>
            <Icon name="verified_user" size={20} color={theme.colors.success} />
            <Text variant="body" style={styles.flex}>
              Account
            </Text>
            <StatusPill label="Signed in" tone="success" />
          </View>
          <View style={styles.statusRow}>
            <Icon name="dns" size={20} color={theme.colors.textMuted} />
            <Text variant="body" style={styles.flex}>
              SafeHerAI server
            </Text>
            {server === null ? (
              <Skeleton width={96} height={24} radius={theme.radii.pill} />
            ) : server.kind === 'up' ? (
              <StatusPill label="Connected" tone="success" />
            ) : (
              <Pressable onPress={checkServer} accessibilityRole="button" accessibilityLabel="Server unreachable. Tap to retry">
                <StatusPill label="Unreachable · retry" tone="danger" />
              </Pressable>
            )}
          </View>
        </Card>
      </Animated.View>

      <Animated.View entering={enter(2)} style={styles.actions}>
        {walk ? (
          <Pressable
            onPress={() => router.push('/walk')}
            accessibilityRole="button"
            accessibilityLabel={`Safe Journey in progress. Arrive by ${clockTime(walk.expectedArrivalAt)}. Open`}
            style={({ pressed }) => [styles.mapCard, styles.walkActive, pressed && styles.pressed]}>
            <View style={styles.mapIcon}>
              <Icon name="directions_walk" size={26} color={theme.colors.primary} />
            </View>
            <View style={styles.flex}>
              <Text variant="bodyStrong">Safe Journey in progress</Text>
              <Text variant="label" color="textMuted">
                Arrive by {clockTime(walk.expectedArrivalAt)} · tap to check in
              </Text>
            </View>
            <Icon name="chevron_right" size={24} color={theme.colors.textSubtle} />
          </Pressable>
        ) : (
          <ActionCard
            icon="route"
            title="Safe Journey"
            subtitle="On foot, by cab, cycle, bus or train. An SOS starts if you don't check in"
            onPress={() => router.push('/walk')}
          />
        )}
        <ActionCard
          icon="map"
          title="Safety map"
          subtitle="See community reports around you"
          onPress={() => router.push('/map')}
        />
        <ActionCard
          icon="group"
          title="Trusted contacts"
          subtitle="Choose who your SOS is for"
          onPress={() => router.push('/contacts')}
        />
        <ActionCard
          icon="add_location_alt"
          title="Report an incident"
          subtitle="Help others know what to watch out for"
          onPress={() => router.push('/report')}
        />
      </Animated.View>

      <Animated.View entering={enter(3)} style={styles.section}>
        <View style={styles.sectionHeader}>
          <Text variant="subheading">Coming to SafeHerAI</Text>
          <StatusPill label="In development" tone="ai" />
        </View>
        <View style={styles.grid}>
          {UPCOMING.map((item) => (
            <View key={item.title} style={styles.tile} accessible accessibilityLabel={`${item.title}, coming soon`}>
              <View style={styles.tileIcon}>
                <Icon name={item.icon} size={24} color={theme.palette.violetLight} />
              </View>
              <Text variant="bodyStrong">{item.title}</Text>
              <Text variant="caption" color="textSubtle">
                Coming soon
              </Text>
            </View>
          ))}
        </View>
      </Animated.View>

      <Animated.View entering={enter(4)}>
        <Card>
          <View style={styles.statusRow}>
            <Icon name="lightbulb" size={20} color={theme.colors.warning} />
            <Text variant="overline" color="textSubtle">
              SAFETY TIP OF THE DAY
            </Text>
          </View>
          <Text variant="body">{tipForDate(now)}</Text>
        </Card>
      </Animated.View>

      <Animated.View entering={enter(5)} style={styles.emergency} accessible>
        <Icon name="call" size={20} color={theme.colors.emergencyOrange} />
        <Text variant="label" color="textMuted" style={styles.flex}>
          SafeHerAI is not an emergency service. In an emergency in India, call{' '}
          <Text variant="label" color="text" style={styles.bold}>
            112
          </Text>
          .
        </Text>
      </Animated.View>
    </Screen>
  );
}

/** A large tappable row for a feature that works today. */
function ActionCard({ icon, title, subtitle, onPress }: { icon: IconName; title: string; subtitle: string; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${subtitle}`}
      style={({ pressed }) => [styles.mapCard, pressed && styles.pressed]}>
      <View style={styles.mapIcon}>
        <Icon name={icon} size={26} color={theme.colors.primary} />
      </View>
      <View style={styles.flex}>
        <Text variant="bodyStrong">{title}</Text>
        <Text variant="label" color="textMuted">
          {subtitle}
        </Text>
      </View>
      <Icon name="chevron_right" size={24} color={theme.colors.textSubtle} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  actions: { gap: theme.spacing.sm },
  walkActive: { borderWidth: 1, borderColor: theme.colors.primary },
  header: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md, marginTop: theme.spacing.xs },
  flex: { flex: 1 },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm, minHeight: 32 },
  section: { gap: theme.spacing.sm },
  mapCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.md,
    padding: theme.spacing.md,
    borderRadius: theme.radii.lg,
    backgroundColor: theme.colors.surfaceRaised,
    borderWidth: 1,
    borderColor: 'rgba(124, 92, 255, 0.35)',
  },
  mapIcon: {
    width: 52,
    height: 52,
    borderRadius: theme.radii.md,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.colors.primarySoft,
  },
  pressed: { opacity: 0.85 },
  sosActive: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.md,
    padding: theme.spacing.md,
    borderRadius: theme.radii.lg,
    backgroundColor: theme.colors.dangerSoft,
    borderWidth: 1,
    borderColor: 'rgba(255, 77, 79, 0.5)',
  },
  // flexWrap: with large text sizes the pill moves to its own line instead of being cut off.
  sectionHeader: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: theme.spacing.xs },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm },
  tile: {
    flexGrow: 1,
    flexBasis: '45%',
    gap: 4,
    padding: theme.spacing.md,
    borderRadius: theme.radii.lg,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
    opacity: 0.85,
  },
  tileIcon: {
    width: 44,
    height: 44,
    borderRadius: theme.radii.md,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.colors.primarySoft,
    marginBottom: theme.spacing.xs,
  },
  emergency: {
    flexDirection: 'row',
    gap: theme.spacing.sm,
    alignItems: 'center',
    padding: theme.spacing.md,
    borderRadius: theme.radii.md,
    borderWidth: 1,
    borderColor: 'rgba(255, 138, 61, 0.35)',
    backgroundColor: 'rgba(255, 138, 61, 0.08)',
  },
  bold: { fontFamily: theme.fonts.bold },
});
