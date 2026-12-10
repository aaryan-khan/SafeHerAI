import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { describeApiError } from '@/api/client';
import { alertStatusLabel, type SosEvent } from '@/api/safety';
import { useAuth } from '@/auth/AuthContext';
import { BackButton, Card, EmptyState, Screen, Skeleton, StatusPill, Text, theme } from '@/ui';

type Load = { kind: 'loading' } | { kind: 'ready'; events: SosEvent[] } | { kind: 'error'; message: string };

function formatWhen(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? 'Unknown time'
    : date.toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

/** Your last 20 SOS events. Only you can see them. Contacts appear by name and last 4 digits only. */
export default function SosHistoryScreen() {
  const { sosHistory } = useAuth();
  const [load, setLoad] = useState<Load>({ kind: 'loading' });

  const refresh = useCallback(async () => {
    setLoad({ kind: 'loading' });
    try {
      setLoad({ kind: 'ready', events: await sosHistory() });
    } catch (error) {
      setLoad({ kind: 'error', message: describeApiError(error) });
    }
  }, [sosHistory]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  return (
    <Screen>
      <BackButton />
      <View style={styles.header}>
        <Text variant="title" accessibilityRole="header">
          SOS history
        </Text>
        <Text variant="body" color="textMuted">
          Your last 20 SOS events. Only you can see them.
        </Text>
      </View>

      {load.kind === 'loading' ? (
        <View style={styles.list} accessibilityLabel="Loading your SOS history">
          <Skeleton height={96} radius={theme.radii.lg} />
          <Skeleton height={96} radius={theme.radii.lg} />
        </View>
      ) : load.kind === 'error' ? (
        <EmptyState icon="cloud_off" tone="error" title="Couldn't load your history" message={load.message} actionLabel="Try again" onAction={refresh} />
      ) : load.events.length === 0 ? (
        <EmptyState icon="history" title="No SOS yet" message="When you use SOS, it appears here." />
      ) : (
        <View style={styles.list}>
          {load.events.map((event) => (
            <Card key={event.id} style={styles.card}>
              <View style={styles.row}>
                <Text variant="bodyStrong" style={styles.flex}>
                  {formatWhen(event.startedAt)}
                </Text>
                <StatusPill label={event.status === 'ACTIVE' ? 'Active' : 'Ended'} tone={event.status === 'ACTIVE' ? 'danger' : 'neutral'} />
              </View>
              <Text variant="caption" color="textSubtle">
                {event.latitude != null ? 'With location' : 'Without location'}
                {event.resolvedAt ? ` · ended ${formatWhen(event.resolvedAt)}` : ''}
              </Text>
              {event.alerts.length === 0 ? (
                <Text variant="caption" color="textMuted">
                  No trusted contacts at the time.
                </Text>
              ) : (
                event.alerts.map((alert, index) => (
                  <Text key={`${event.id}-${index}`} variant="caption" color="textMuted">
                    {alert.contactName} (…{alert.phoneLast4}): {alertStatusLabel(alert.status)}
                  </Text>
                ))
              )}
            </Card>
          ))}
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { gap: theme.spacing.xs, marginTop: theme.spacing.md },
  list: { gap: theme.spacing.sm },
  card: { gap: 4, padding: theme.spacing.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.xs },
  flex: { flex: 1 },
});
