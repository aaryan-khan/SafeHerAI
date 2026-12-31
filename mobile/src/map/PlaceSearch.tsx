import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Keyboard, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { ApiError, describeApiError } from '@/api/client';
import { cleanQuery, isSearchable, SEARCH_DELAY_MS, SEARCH_MAX_CHARS, type Place } from '@/api/places';
import type { LatLon } from '@/api/routes';
import { useAuth } from '@/auth/AuthContext';
import { Icon, Text, theme } from '@/ui';

type Props = {
  /** Where to prefer results: usually the middle of the map. null = anywhere in India. */
  getNear: () => Promise<LatLon | null>;
  /** Called when the user taps a result. The screen moves its map there. */
  onPick: (place: Place) => void;
  placeholder?: string;
};

type Status =
  | { kind: 'idle' }
  | { kind: 'searching' }
  | { kind: 'results'; places: Place[]; attribution: string }
  | { kind: 'message'; text: string };

/**
 * A search box for finding a place by name. It searches once the user pauses typing, shows up to
 * 5 places, and hands the tapped one to the screen. It only moves the map; it says nothing about safety.
 * If search isn't working, the user can still move the map by hand, and the message says so.
 */
export function PlaceSearch({ getNear, onPick, placeholder = 'Search for a place' }: Props) {
  const { searchPlaces } = useAuth();
  const [text, setText] = useState('');
  const [status, setStatus] = useState<Status>({ kind: 'idle' });
  /** Each search gets a number; answers to older searches are ignored. */
  const latest = useRef(0);
  /** The name put in the box after picking a result, so picking doesn't start a new search. */
  const picked = useRef<string | null>(null);

  useEffect(() => {
    const query = cleanQuery(text);
    if (picked.current !== null && text === picked.current) return;
    picked.current = null;
    if (!isSearchable(query)) {
      latest.current += 1;
      setStatus({ kind: 'idle' });
      return;
    }
    const timer = setTimeout(async () => {
      const id = ++latest.current;
      setStatus({ kind: 'searching' });
      try {
        const near = await getNear().catch(() => null);
        const result = await searchPlaces(near ? { query, near } : { query });
        if (id !== latest.current) return;
        setStatus(
          result.places.length > 0
            ? { kind: 'results', places: result.places, attribution: result.attribution }
            : { kind: 'message', text: 'No places found in India. Try another spelling, or add the city name.' },
        );
      } catch (error) {
        if (id !== latest.current) return;
        setStatus({ kind: 'message', text: searchErrorMessage(error) });
      }
    }, SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
    // getNear and searchPlaces are read when the timer fires; only the text starts a search.
  }, [text]);

  function pick(place: Place) {
    latest.current += 1;
    picked.current = place.name;
    setText(place.name);
    setStatus({ kind: 'idle' });
    Keyboard.dismiss();
    onPick(place);
  }

  function clear() {
    latest.current += 1;
    picked.current = null;
    setText('');
    setStatus({ kind: 'idle' });
  }

  return (
    <View style={styles.root}>
      <View style={styles.box}>
        <Icon name="search" size={20} color={theme.colors.textSubtle} />
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder={placeholder}
          placeholderTextColor={theme.colors.textSubtle}
          selectionColor={theme.colors.primary}
          accessibilityLabel="Search for a place"
          accessibilityHint="Type at least 3 letters, then choose a place to move the map there."
          maxLength={SEARCH_MAX_CHARS}
          returnKeyType="search"
          autoCorrect={false}
          maxFontSizeMultiplier={1.6}
          style={styles.input}
          testID="place-search-input"
        />
        {status.kind === 'searching' ? (
          <ActivityIndicator size="small" color={theme.colors.primary} accessibilityLabel="Searching" />
        ) : null}
        {text.length > 0 ? (
          <Pressable onPress={clear} accessibilityRole="button" accessibilityLabel="Clear search" hitSlop={12} style={styles.clear}>
            <Icon name="close" size={20} color={theme.colors.textMuted} />
          </Pressable>
        ) : null}
      </View>

      {status.kind === 'results' ? (
        <View style={styles.results} accessibilityLiveRegion="polite">
          {status.places.map((place, index) => (
            <Pressable
              key={`${place.name}|${place.detail}|${index}`}
              onPress={() => pick(place)}
              accessibilityRole="button"
              accessibilityLabel={place.detail ? `${place.name}, ${place.detail}` : place.name}
              style={({ pressed }) => [styles.row, index > 0 && styles.rowDivider, pressed && styles.rowPressed]}>
              <Icon name="location_on" size={20} color={theme.colors.accent} />
              <View style={styles.rowText}>
                <Text variant="label" numberOfLines={2}>
                  {place.name}
                </Text>
                {place.detail ? (
                  <Text variant="caption" color="textMuted" numberOfLines={2}>
                    {place.detail}
                  </Text>
                ) : null}
              </View>
            </Pressable>
          ))}
          <Text variant="caption" color="textSubtle" style={styles.attribution}>
            {status.attribution}
          </Text>
        </View>
      ) : null}

      {status.kind === 'message' ? (
        <Text variant="caption" color="textMuted" accessibilityLiveRegion="polite" testID="place-search-message">
          {status.text}
        </Text>
      ) : null}
    </View>
  );
}

/** What to show when a search fails. Moving the map by hand always still works. */
export function searchErrorMessage(error: unknown): string {
  if (error instanceof ApiError && error.kind === 'http') {
    if (error.status === 429) {
      return error.detail ?? "You've searched a lot in a short time. Please wait a few minutes and try again.";
    }
    if (error.status === 503) {
      return error.detail ?? "Place search isn't working right now. You can still move the map by hand.";
    }
    if (error.status === 400 && error.detail) return error.detail;
  }
  return `${describeApiError(error)} You can still move the map by hand.`;
}

const styles = StyleSheet.create({
  root: { gap: theme.spacing.xs },
  box: {
    minHeight: theme.layout.minTouchTarget + 4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
    paddingHorizontal: theme.spacing.md,
    borderRadius: theme.radii.md,
    borderWidth: 1.5,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.surfaceGlass,
  },
  input: {
    flex: 1,
    minHeight: theme.layout.minTouchTarget,
    color: theme.colors.text,
    fontFamily: theme.fonts.regular,
    fontSize: 16,
    paddingVertical: theme.spacing.xs,
  },
  clear: { minWidth: 32, minHeight: 32, alignItems: 'center', justifyContent: 'center' },
  results: {
    borderRadius: theme.radii.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.surface,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
    minHeight: theme.layout.minTouchTarget,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.sm,
  },
  rowDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.colors.border },
  rowPressed: { backgroundColor: theme.colors.primarySoft },
  rowText: { flex: 1, gap: 2 },
  attribution: { paddingHorizontal: theme.spacing.md, paddingVertical: theme.spacing.xs },
});
