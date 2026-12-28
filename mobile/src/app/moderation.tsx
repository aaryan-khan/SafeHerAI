import { useCallback, useEffect, useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import Animated, { FadeInDown, FadeOut } from 'react-native-reanimated';
import { describeApiError } from '@/api/client';
import type { ModerationChange, ModerationItem } from '@/api/moderation';
import { stillNeedsReview } from '@/api/moderation';
import { personalInfoSentence } from '@/api/textCheck';
import { useAuth } from '@/auth/AuthContext';
import { CATEGORY } from '@/map/categories';
import { timeAgo } from '@/map/mapData';
import { BackButton, Banner, Button, Card, EmptyState, Icon, Screen, Skeleton, StatusPill, Text, theme } from '@/ui';

type Load = { kind: 'loading' } | { kind: 'ready'; items: ModerationItem[] } | { kind: 'error'; message: string };

/**
 * Review reports (moderators only, Milestone 11). The server checks the role on every request;
 * this screen is also hidden from everyone else. AI hints are shown, but a person always decides.
 */
export default function ModerationScreen() {
  const { moderationQueue, moderate } = useAuth();
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoad({ kind: 'loading' });
    try {
      setLoad({ kind: 'ready', items: await moderationQueue() });
    } catch (error) {
      setLoad({ kind: 'error', message: describeApiError(error) });
    }
  }, [moderationQueue]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  async function apply(item: ModerationItem, change: ModerationChange, key: string) {
    setBusy(`${item.id}:${key}`);
    setActionError(null);
    try {
      const updated = await moderate(item.id, change);
      setLoad((current) => {
        if (current.kind !== 'ready') return current;
        const items = stillNeedsReview(updated)
          ? current.items.map((i) => (i.id === item.id ? { ...updated, textCheck: change.removeDescription ? null : i.textCheck } : i))
          : current.items.filter((i) => i.id !== item.id);
        return { kind: 'ready', items };
      });
    } catch (error) {
      setActionError(describeApiError(error));
    } finally {
      setBusy(null);
    }
  }

  function confirm(title: string, message: string, action: string, run: () => void) {
    Alert.alert(title, message, [
      { text: 'Cancel', style: 'cancel' },
      { text: action, style: 'destructive', onPress: run },
    ]);
  }

  return (
    <Screen>
      <BackButton />
      <View style={styles.header}>
        <Text variant="title" accessibilityRole="header">
          Review reports
        </Text>
        <Text variant="body" color="textMuted">
          Oldest first. You see the exact location and the full text; other users don't.
        </Text>
      </View>

      {actionError ? <Banner tone="error" message={actionError} /> : null}

      {load.kind === 'loading' ? (
        <View style={styles.list} accessibilityLabel="Loading reports to review">
          <Skeleton height={160} radius={theme.radii.lg} />
          <Skeleton height={160} radius={theme.radii.lg} />
        </View>
      ) : load.kind === 'error' ? (
        <EmptyState icon="cloud_off" tone="error" title="Couldn't load the queue" message={load.message} actionLabel="Try again" onAction={refresh} />
      ) : load.items.length === 0 ? (
        <EmptyState icon="task_alt" title="Nothing to review" message="New reports appear here oldest first." actionLabel="Refresh" onAction={refresh} />
      ) : (
        <View style={styles.list}>
          {load.items.map((item, index) => (
            <Animated.View key={item.id} entering={FadeInDown.duration(theme.motion.normal).delay(40 * Math.min(index, 5))} exiting={FadeOut}>
              <ReviewCard
                item={item}
                busy={busy}
                onVerify={() => apply(item, { verificationStatus: 'VERIFIED' }, 'verify')}
                onApproveText={() => apply(item, { descriptionApproved: true }, 'approve')}
                onRemoveText={() =>
                  confirm('Remove this text?', 'The text is erased for good. The report stays on the map.', 'Remove text', () =>
                    apply(item, { removeDescription: true }, 'remove'),
                  )
                }
                onHide={() =>
                  confirm('Hide this report?', 'It disappears from the map for everyone.', 'Hide report', () =>
                    apply(item, { moderationStatus: 'HIDDEN' }, 'hide'),
                  )
                }
              />
            </Animated.View>
          ))}
          <Text variant="caption" color="textSubtle" align="center">
            {load.items.length === 1 ? '1 report' : `${load.items.length} reports`} waiting (up to 100 are shown).
          </Text>
        </View>
      )}
    </Screen>
  );
}

function ReviewCard({
  item,
  busy,
  onVerify,
  onApproveText,
  onRemoveText,
  onHide,
}: {
  item: ModerationItem;
  busy: string | null;
  onVerify: () => void;
  onApproveText: () => void;
  onRemoveText: () => void;
  onHide: () => void;
}) {
  const meta = CATEGORY[item.category];
  const verified = item.verificationStatus === 'VERIFIED';
  const textPending = item.description !== null && !item.descriptionApproved;
  const hint = item.textCheck;
  const privateNote = hint ? personalInfoSentence(hint.personalInfoKinds) : null;
  const suggestion = hint?.suggestedCategory && hint.suggestedCategory !== item.category ? hint.suggestedCategory : null;
  const isBusy = (key: string) => busy === `${item.id}:${key}`;

  return (
    <Card style={styles.card}>
      <View style={styles.cardHeader}>
        <View style={[styles.cardIcon, { backgroundColor: `${meta.color}26` }]}>
          <Icon name={meta.icon} size={22} color={meta.color} />
        </View>
        <View style={styles.flex}>
          <Text variant="bodyStrong">{meta.label}</Text>
          <Text variant="caption" color="textSubtle">
            Happened {timeAgo(item.occurredAt)} · sent {timeAgo(item.createdAt)}
          </Text>
        </View>
      </View>

      <View style={styles.pills}>
        <StatusPill label={verified ? 'Verified' : 'Unverified'} tone={verified ? 'success' : 'neutral'} />
        {textPending ? <StatusPill label="Text waiting" tone="warning" /> : null}
      </View>

      <Text variant="caption" color="textMuted" selectable>
        Exact location: {item.latitude.toFixed(5)}, {item.longitude.toFixed(5)}
      </Text>

      {item.description ? (
        <View style={styles.description}>
          <Text variant="body">{item.description}</Text>
        </View>
      ) : (
        <Text variant="caption" color="textSubtle">
          No text.
        </Text>
      )}

      {privateNote || suggestion ? (
        <View style={styles.hints} accessible>
          <View style={styles.row}>
            <Icon name="auto_awesome" size={18} color={theme.palette.violetLight} />
            <Text variant="label" color="textMuted">
              AI hints (can be wrong)
            </Text>
          </View>
          {privateNote ? <Text variant="caption">{privateNote}</Text> : null}
          {suggestion ? (
            <Text variant="caption">
              Might be "{CATEGORY[suggestion].label}"
              {hint?.confidence != null ? ` (${Math.round(hint.confidence * 100)}%)` : ''}.
            </Text>
          ) : null}
          <Text variant="caption" color="textSubtle">
            Model: {hint?.modelVersion}, trained on made-up examples.
          </Text>
        </View>
      ) : null}

      <View style={styles.actions}>
        {textPending ? (
          <>
            <Button title="Approve text" variant="secondary" icon="check" onPress={onApproveText} loading={isBusy('approve')} />
            <Button title="Remove text" variant="ghost" icon="backspace" onPress={onRemoveText} loading={isBusy('remove')} />
          </>
        ) : null}
        {!verified ? <Button title="Mark verified" variant="secondary" icon="verified" onPress={onVerify} loading={isBusy('verify')} /> : null}
        <Button title="Hide report" variant="ghost" icon="visibility_off" onPress={onHide} loading={isBusy('hide')} />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  header: { gap: theme.spacing.xs, marginTop: theme.spacing.md },
  list: { gap: theme.spacing.md },
  flex: { flex: 1 },
  card: { gap: theme.spacing.sm, padding: theme.spacing.md },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm },
  cardIcon: { width: 44, height: 44, borderRadius: theme.radii.md, alignItems: 'center', justifyContent: 'center' },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.xs },
  description: { padding: theme.spacing.sm, borderRadius: theme.radii.md, backgroundColor: theme.colors.surfaceGlass },
  hints: { gap: 4, padding: theme.spacing.sm, borderRadius: theme.radii.md, borderWidth: 1, borderColor: theme.colors.border },
  row: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.xs },
  actions: { gap: theme.spacing.xs },
});
