import { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { ApiError, describeApiError } from '@/api/client';
import { useAuth } from '@/auth/AuthContext';
import { BackButton, Banner, Button, Card, Icon, Screen, Text, TextField, theme, type IconName } from '@/ui';

const DELETED: { icon: IconName; text: string }[] = [
  { icon: 'person_off', text: 'Your account, name and email' },
  { icon: 'group', text: 'Your trusted contacts' },
  { icon: 'history', text: 'Your SOS history and Safe Journeys' },
  { icon: 'devices', text: 'Your login on every phone' },
];

/**
 * "Delete my account" (Milestone 11, required by Google Play).
 * Needs the password and a second confirmation. Reports stay on the map, anonymised.
 */
export default function DeleteAccountScreen() {
  const { deleteAccount } = useAuth();
  const [password, setPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string | undefined>();
  const [formError, setFormError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  function onDelete() {
    setFormError(null);
    if (!password) {
      setPasswordError('Enter your password to confirm.');
      return;
    }
    Alert.alert('Delete your account for good?', "This can't be undone.", [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete account', style: 'destructive', onPress: confirmDelete },
    ]);
  }

  async function confirmDelete() {
    setDeleting(true);
    try {
      // On success the app switches to the welcome screen with a short notice.
      await deleteAccount(password);
    } catch (error) {
      setDeleting(false);
      if (error instanceof ApiError && error.status === 400 && error.title === 'Wrong password') {
        setPasswordError("That password isn't right.");
      } else {
        setFormError(describeApiError(error));
      }
    }
  }

  return (
    <Screen>
      <BackButton />
      <View style={styles.header}>
        <Text variant="title" accessibilityRole="header">
          Delete account
        </Text>
        <Text variant="body" color="textMuted">
          This permanently deletes your SafeHerAI account. It can't be undone.
        </Text>
      </View>

      <Card style={styles.card}>
        <Text variant="overline" color="textSubtle">
          DELETED
        </Text>
        {DELETED.map((item) => (
          <View key={item.text} style={styles.row}>
            <Icon name={item.icon} size={20} color={theme.colors.danger} />
            <Text variant="body" style={styles.flex}>
              {item.text}
            </Text>
          </View>
        ))}
        <Text variant="overline" color="textSubtle" style={styles.kept}>
          KEPT WITHOUT YOUR NAME
        </Text>
        <View style={styles.row}>
          <Icon name="location_on" size={20} color={theme.colors.textMuted} />
          <Text variant="body" style={styles.flex}>
            Reports you sent stay on the map, so others stay informed. Nothing links them to you any more. If you want a
            report removed, delete it in My reports first.
          </Text>
        </View>
      </Card>

      {formError ? <Banner tone="error" message={formError} /> : null}

      <TextField
        label="Your password"
        icon="lock"
        value={password}
        onChangeText={(value) => {
          setPassword(value);
          if (passwordError) setPasswordError(undefined);
        }}
        error={passwordError}
        secureTextEntry
        autoComplete="current-password"
        returnKeyType="done"
        onSubmitEditing={onDelete}
      />

      <Button title="Delete my account" variant="secondary" icon="delete_forever" onPress={onDelete} loading={deleting} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { gap: theme.spacing.xs, marginTop: theme.spacing.md },
  card: { gap: theme.spacing.sm, padding: theme.spacing.md },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: theme.spacing.sm },
  flex: { flex: 1 },
  kept: { marginTop: theme.spacing.xs },
});
