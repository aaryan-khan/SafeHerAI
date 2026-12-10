import { useCallback, useEffect, useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import Animated, { FadeInDown, FadeOut } from 'react-native-reanimated';
import { ApiError, describeApiError } from '@/api/client';
import { formatPhone, normalizeIndianMobile, type Contact } from '@/api/safety';
import { useAuth } from '@/auth/AuthContext';
import { validateDisplayName } from '@/validation/authForms';
import { BackButton, Banner, Button, Card, EmptyState, Icon, Screen, Skeleton, Text, TextField, theme } from '@/ui';

type Load = { kind: 'loading' } | { kind: 'ready'; contacts: Contact[]; max: number } | { kind: 'error'; message: string };

/** The form is either closed, adding a new contact, or editing one. */
type Form = { mode: 'closed' } | { mode: 'add' } | { mode: 'edit'; contact: Contact };

export default function ContactsScreen() {
  const { contacts: loadContacts, addContact, updateContact, deleteContact } = useAuth();
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [form, setForm] = useState<Form>({ mode: 'closed' });
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [errors, setErrors] = useState<{ name?: string; phone?: string; form?: string }>({});
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);

  const refresh = useCallback(async () => {
    setLoad({ kind: 'loading' });
    try {
      const list = await loadContacts();
      setLoad({ kind: 'ready', contacts: list.items, max: list.max });
    } catch (error) {
      setLoad({ kind: 'error', message: describeApiError(error) });
    }
  }, [loadContacts]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  function openForm(next: Form) {
    setForm(next);
    setName(next.mode === 'edit' ? next.contact.name : '');
    setPhone(next.mode === 'edit' ? formatPhone(next.contact.phone) : '');
    setErrors({});
    setNotice(null);
  }

  async function save() {
    const nameError = name.trim() ? validateDisplayName(name) : 'Please enter a name.';
    const normalized = normalizeIndianMobile(phone);
    const phoneError = normalized
      ? undefined
      : 'Enter an Indian mobile number: 10 digits starting with 6, 7, 8 or 9, with or without +91.';
    if (nameError || phoneError) {
      setErrors({ name: nameError, phone: phoneError });
      return;
    }
    setSaving(true);
    setErrors({});
    try {
      const input = { name: name.trim(), phone: normalized! };
      if (form.mode === 'edit') {
        await updateContact(form.contact.id, input);
      } else {
        await addContact(input);
      }
      setNotice({ tone: 'success', text: form.mode === 'edit' ? 'Contact updated.' : 'Contact added.' });
      setForm({ mode: 'closed' });
      await refresh();
    } catch (error) {
      if (error instanceof ApiError && error.fieldErrors.name) {
        setErrors({ name: error.fieldErrors.name });
      } else {
        setErrors({ form: describeApiError(error) });
      }
    } finally {
      setSaving(false);
    }
  }

  function confirmDelete(contact: Contact) {
    Alert.alert(`Remove ${contact.name}?`, 'They will no longer be part of your SOS.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => remove(contact) },
    ]);
  }

  async function remove(contact: Contact) {
    setNotice(null);
    try {
      await deleteContact(contact.id);
      setLoad((current) =>
        current.kind === 'ready' ? { ...current, contacts: current.contacts.filter((c) => c.id !== contact.id) } : current,
      );
      setNotice({ tone: 'success', text: `${contact.name} was removed.` });
    } catch (error) {
      setNotice({ tone: 'error', text: describeApiError(error) });
    }
  }

  const atLimit = load.kind === 'ready' && load.contacts.length >= load.max;

  return (
    <Screen>
      <BackButton />
      <View style={styles.header}>
        <Text variant="title" accessibilityRole="header">
          Trusted contacts
        </Text>
        <Text variant="body" color="textMuted">
          People to alert when you use SOS. Only you can see this list. They don't need the app.
        </Text>
      </View>

      <Banner
        tone="warning"
        title="Test mode"
        message="SafeHerAI can't send alerts yet: nobody on this list gets a message when you use SOS. While testing, add only your own number."
      />

      {notice ? <Banner tone={notice.tone} message={notice.text} /> : null}

      {form.mode !== 'closed' ? (
        <Animated.View entering={FadeInDown.duration(theme.motion.normal)}>
          <Card style={styles.form}>
            <Text variant="subheading">{form.mode === 'edit' ? 'Edit contact' : 'Add a contact'}</Text>
            {errors.form ? <Banner tone="error" message={errors.form} /> : null}
            <TextField
              label="Name"
              icon="person"
              value={name}
              onChangeText={setName}
              error={errors.name}
              maxLength={50}
              autoCapitalize="words"
              autoComplete="name"
            />
            <TextField
              label="Mobile number"
              icon="call"
              value={phone}
              onChangeText={setPhone}
              error={errors.phone}
              hint="Indian mobile number, e.g. 98765 43210"
              keyboardType="phone-pad"
              autoComplete="tel"
              maxLength={20}
            />
            <Button title={form.mode === 'edit' ? 'Save changes' : 'Add contact'} onPress={save} loading={saving} />
            <Button title="Cancel" variant="ghost" onPress={() => setForm({ mode: 'closed' })} />
          </Card>
        </Animated.View>
      ) : null}

      {load.kind === 'loading' ? (
        <View style={styles.list} accessibilityLabel="Loading your contacts">
          <Skeleton height={72} radius={theme.radii.lg} />
          <Skeleton height={72} radius={theme.radii.lg} />
        </View>
      ) : load.kind === 'error' ? (
        <EmptyState icon="cloud_off" tone="error" title="Couldn't load your contacts" message={load.message} actionLabel="Try again" onAction={refresh} />
      ) : (
        <>
          {load.contacts.length === 0 && form.mode === 'closed' ? (
            <EmptyState
              icon="group_add"
              title="No trusted contacts yet"
              message="Add someone you trust, like a family member or close friend. While testing, use your own number."
              actionLabel="Add a contact"
              onAction={() => openForm({ mode: 'add' })}
            />
          ) : (
            <View style={styles.list}>
              {load.contacts.map((contact, index) => (
                <Animated.View key={contact.id} entering={FadeInDown.duration(theme.motion.normal).delay(40 * index)} exiting={FadeOut}>
                  <Card style={styles.row}>
                    <View style={styles.avatar}>
                      <Icon name="person" size={22} color={theme.colors.primary} />
                    </View>
                    <View style={styles.flex}>
                      <Text variant="bodyStrong">{contact.name}</Text>
                      <Text variant="caption" color="textMuted">
                        {formatPhone(contact.phone)}
                      </Text>
                    </View>
                    <Button title="Edit" variant="ghost" onPress={() => openForm({ mode: 'edit', contact })} />
                    <Button title="Remove" variant="ghost" onPress={() => confirmDelete(contact)} />
                  </Card>
                </Animated.View>
              ))}
            </View>
          )}

          {load.contacts.length > 0 && form.mode === 'closed' ? (
            atLimit ? (
              <Text variant="caption" color="textSubtle" align="center">
                You have the maximum of {load.max} contacts. Remove one to add another.
              </Text>
            ) : (
              <Button title="Add a contact" variant="secondary" icon="person_add" onPress={() => openForm({ mode: 'add' })} />
            )
          ) : null}
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { gap: theme.spacing.xs, marginTop: theme.spacing.md },
  list: { gap: theme.spacing.sm },
  form: { gap: theme.spacing.sm, padding: theme.spacing.md },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: theme.spacing.xs, padding: theme.spacing.sm },
  avatar: { width: 44, height: 44, borderRadius: theme.radii.md, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.colors.primarySoft },
  flex: { flex: 1, minWidth: 140 },
});
