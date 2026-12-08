import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, { FadeInDown, FadeOutDown } from 'react-native-reanimated';
import {
  RADII,
  TIME_OF_DAY,
  dataLevelText,
  radiusLabel,
  reportsLabel,
  trendText,
  type AreaSummary,
  type Radius,
} from '@/api/areas';
import { Icon, Skeleton, StatusPill, Text, theme } from '@/ui';
import { CATEGORY, CATEGORY_ORDER } from './categories';

export type SummaryState =
  | { kind: 'loading' }
  | { kind: 'ready'; summary: AreaSummary }
  | { kind: 'error'; message: string };

type Props = {
  state: SummaryState;
  radius: Radius;
  onRadius: (radius: Radius) => void;
  onRetry: () => void;
  onClose: () => void;
};

/**
 * "What's reported here?": plain counts for the circle in the middle of the map.
 * Never a score, never "safe" or "unsafe".
 */
export function AreaSummaryPanel({ state, radius, onRadius, onRetry, onClose }: Props) {
  // Compact by default, so the circle on the map stays visible. The bars open on request.
  const [showBreakdown, setShowBreakdown] = useState(false);
  // The bars may use at most about a third of the screen, whatever the phone or text size.
  const { height } = useWindowDimensions();
  const breakdownHeight = Math.max(160, Math.round(height * 0.3));

  return (
    <Animated.View
      entering={FadeInDown.duration(theme.motion.normal)}
      exiting={FadeOutDown.duration(theme.motion.fast)}
      style={styles.panel}
      testID="area-summary">
      <View style={styles.header}>
        <View style={styles.flex}>
          <Text variant="bodyStrong" accessibilityRole="header">
            Reported within about {radiusLabel(radius)}
          </Text>
          <Text variant="caption" color="textSubtle">
            Around the middle of the map · last 90 days
          </Text>
        </View>
        <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close summary" hitSlop={10} style={styles.close}>
          <Icon name="close" size={20} color={theme.colors.textMuted} />
        </Pressable>
      </View>

      <View style={styles.radii} accessibilityRole="radiogroup">
        {RADII.map((r) => {
          const selected = r === radius;
          return (
            <Pressable
              key={r}
              onPress={() => onRadius(r)}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected }}
              accessibilityLabel={radiusLabel(r)}
              style={[styles.radius, selected && styles.radiusSelected]}>
              <Text variant="label" color={selected ? 'text' : 'textMuted'}>
                {radiusLabel(r)}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <View style={styles.bodyContent}>
        {state.kind === 'loading' ? (
          <View style={styles.loading} accessibilityLabel="Loading summary">
            <Skeleton height={28} width="60%" />
            <Skeleton height={14} />
            <Skeleton height={14} width="80%" />
          </View>
        ) : state.kind === 'error' ? (
          <Pressable onPress={onRetry} accessibilityRole="button" accessibilityLabel={`${state.message} Tap to retry`} style={styles.errorRow}>
            <Icon name="error" size={18} color={theme.colors.danger} />
            <Text variant="label" color="danger" style={styles.flex}>
              {state.message}
            </Text>
            <Text variant="label" color="primary">
              Retry
            </Text>
          </Pressable>
        ) : (
          <>
            <Headline summary={state.summary} />
            {state.summary.total > 0 ? (
              <Pressable
                onPress={() => setShowBreakdown((value) => !value)}
                accessibilityRole="button"
                accessibilityState={{ expanded: showBreakdown }}
                accessibilityLabel={showBreakdown ? 'Hide breakdown' : 'Show breakdown'}
                hitSlop={6}
                style={styles.toggle}>
                <Text variant="label" color="primary">
                  {showBreakdown ? 'Hide breakdown' : 'Show breakdown'}
                </Text>
                <Icon name={showBreakdown ? 'expand_less' : 'expand_more'} size={20} color={theme.colors.primary} />
              </Pressable>
            ) : null}
            {showBreakdown && state.summary.total > 0 ? (
              <ScrollView style={{ maxHeight: breakdownHeight }} contentContainerStyle={styles.bodyContent} showsVerticalScrollIndicator>
                <Breakdown summary={state.summary} />
              </ScrollView>
            ) : null}
          </>
        )}
      </View>

      <Text variant="caption" color="textSubtle">
        Fewer reports doesn't mean an area is safe. Many incidents are never reported.
      </Text>
    </Animated.View>
  );
}

/** Always visible: how many reports, how many verified, and how much the numbers can tell you. */
function Headline({ summary }: { summary: AreaSummary }) {
  return (
    <>
      <View style={styles.headline} accessible accessibilityLabel={`${reportsLabel(summary.total)}, ${summary.verified} verified`}>
        <Text variant="title">{reportsLabel(summary.total)}</Text>
        <Text variant="label" color="textMuted">
          {summary.verified} verified
        </Text>
        {summary.includesDemo ? <StatusPill label="Includes demo data" tone="warning" /> : null}
      </View>
      <Text variant="caption" color="textMuted">
        {dataLevelText(summary)}
      </Text>
      <Text variant="caption" color="textSubtle">
        {trendText(summary)}
      </Text>
    </>
  );
}

/** Opened on request: what was reported, and when. */
function Breakdown({ summary }: { summary: AreaSummary }) {
  return (
    <>
      <Text variant="overline" color="textSubtle" style={styles.sectionTitle}>
        WHAT WAS REPORTED
      </Text>
      {CATEGORY_ORDER.filter((key) => summary.byCategory[key] > 0).map((key) => (
        <Bar
          key={key}
          label={CATEGORY[key].label}
          count={summary.byCategory[key]}
          total={summary.total}
          color={CATEGORY[key].color}
        />
      ))}

      <Text variant="overline" color="textSubtle" style={styles.sectionTitle}>
        WHEN IT HAPPENED (INDIA TIME)
      </Text>
      {TIME_OF_DAY.map((part) => (
        <Bar
          key={part.key}
          label={`${part.label} · ${part.hours}`}
          count={summary.byTimeOfDay[part.key]}
          total={summary.total}
          color={theme.palette.violetLight}
        />
      ))}
    </>
  );
}

/** One labelled bar. The width is this row's share of all reports in the circle. */
function Bar({ label, count, total, color }: { label: string; count: number; total: number; color: string }) {
  const share = total > 0 ? count / total : 0;
  return (
    <View style={styles.bar} accessible accessibilityLabel={`${label}: ${count}`}>
      <View style={styles.barLabels}>
        <Text variant="caption" color="textMuted" style={styles.flex}>
          {label}
        </Text>
        <Text variant="caption" color="text">
          {count}
        </Text>
      </View>
      <View style={styles.track}>
        <View style={[styles.fill, { width: `${Math.round(share * 100)}%`, backgroundColor: color }]} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: {
    backgroundColor: theme.colors.surfaceOverlay,
    borderColor: theme.colors.border,
    borderWidth: 1,
    borderRadius: theme.radii.lg,
    padding: theme.spacing.md,
    gap: theme.spacing.xs,
    ...theme.shadows.card,
  },
  flex: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'flex-start', gap: theme.spacing.sm },
  close: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  radii: { flexDirection: 'row', gap: theme.spacing.xs },
  radius: {
    minHeight: 40,
    paddingHorizontal: theme.spacing.md,
    justifyContent: 'center',
    borderRadius: theme.radii.pill,
    borderWidth: 1.5,
    borderColor: theme.colors.border,
  },
  radiusSelected: { borderColor: theme.colors.primary, backgroundColor: theme.colors.primarySoft },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: 2, alignSelf: 'flex-start', minHeight: 32 },
  bodyContent: { gap: theme.spacing.xs, paddingVertical: theme.spacing.xs },
  loading: { gap: theme.spacing.xs },
  errorRow: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.xs, minHeight: 40 },
  headline: { flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', gap: theme.spacing.sm },
  sectionTitle: { marginTop: theme.spacing.xs },
  bar: { gap: 4 },
  barLabels: { flexDirection: 'row', gap: theme.spacing.xs },
  track: { height: 6, borderRadius: 3, backgroundColor: theme.colors.surfaceGlass, overflow: 'hidden' },
  fill: { height: 6, borderRadius: 3 },
});
