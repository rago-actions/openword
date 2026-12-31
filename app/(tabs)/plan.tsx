import { useState, useCallback } from 'react';
import {
  View,
  Text,
  FlatList,
  Pressable,
  StyleSheet,
  ScrollView,
  Alert,
  Linking,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';
import { supabase } from '../../lib/supabase';
import { isAppleUser, revokeAppleSignIn, signOutEverywhere } from '../../lib/socialAuth';
import {
  enqueueProgressMutation,
  flushOfflineQueue,
  getQueuedMutations,
} from '../../lib/offlineQueue';
import {
  getPlanForYear,
  calculateStreak,
  isFutureDate,
} from '../../data/readingPlan';
import {
  scheduleLocalDailyReminder,
  unregisterDevicePushToken,
} from '../../hooks/usePushNotifications';

const MONTHS = [
  'All',
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

const REMINDER_PRESETS = [
  { label: 'Off', time: null },
  { label: '6:00 AM', time: '06:00:00', hour: 6, minute: 0 },
  { label: '7:00 AM', time: '07:00:00', hour: 7, minute: 0 },
  { label: '8:30 AM', time: '08:30:00', hour: 8, minute: 30 },
  { label: '8:00 PM', time: '20:00:00', hour: 20, minute: 0 },
  { label: '9:30 PM', time: '21:30:00', hour: 21, minute: 30 },
];

export default function PlanScreen() {
  const now = new Date();
  const year = now.getFullYear();
  const currentMonth = now.getMonth() + 1;
  const plan = getPlanForYear(year);

  const [doneSet, setDoneSet] = useState<Set<string>>(new Set());
  const [streak, setStreak] = useState(0);
  // Default to current month so mid-year joiners land right on today's schedule
  const [selectedMonth, setSelectedMonth] = useState<number>(currentMonth);
  const [reminderLabel, setReminderLabel] = useState<string>('7:00 AM');
  const [showSettings, setShowSettings] = useState(false);

  const load = useCallback(async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;

    await flushOfflineQueue().catch(() => {});

    const [{ data: prog }, { data: profile }, queued] = await Promise.all([
      supabase
        .from('reading_progress')
        .select('year, month, day')
        .eq('user_id', user.id)
        .in('year', [year - 1, year]),
      supabase
        .from('profiles')
        .select('reminder_time, reminders_enabled')
        .eq('id', user.id)
        .maybeSingle(),
      getQueuedMutations(),
    ]);

    const keySet = new Set(
      (prog ?? []).map((r) => `${r.year}-${r.month}-${r.day}`)
    );
    for (const q of queued.filter((m) => m.user_id === user.id)) {
      const k = `${q.year}-${q.month}-${q.day}`;
      if (q.action === 'upsert') keySet.add(k);
      else keySet.delete(k);
    }

    const thisYearSet = new Set<string>();
    keySet.forEach((k) => {
      const [y, m, d] = k.split('-');
      if (Number(y) === year) thisYearSet.add(`${m}-${d}`);
    });

    setDoneSet(thisYearSet);
    setStreak(calculateStreak(keySet, new Date()));

    if (profile) {
      if (!profile.reminders_enabled) {
        setReminderLabel('Off');
      } else {
        const match = REMINDER_PRESETS.find(
          (p) => p.time === profile.reminder_time
        );
        if (match) setReminderLabel(match.label);
      }
    }
  }, [year]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  const toggleDay = async (month: number, day: number) => {
    if (isFutureDate(year, month, day, new Date())) {
      Alert.alert(
        'Future Reading',
        'You can check off readings on or after their scheduled date.'
      );
      return;
    }

    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    const key = `${month}-${day}`;
    const alreadyDone = doneSet.has(key);

    // Optimistic toggle
    const next = new Set(doneSet);
    if (alreadyDone) next.delete(key);
    else next.add(key);
    setDoneSet(next);

    if (alreadyDone) {
      const { error } = await supabase
        .from('reading_progress')
        .delete()
        .eq('user_id', user.id)
        .eq('year', year)
        .eq('month', month)
        .eq('day', day);

      if (error) {
        await enqueueProgressMutation({
          action: 'delete',
          user_id: user.id,
          year,
          month,
          day,
          queued_at: new Date().toISOString(),
        });
      }
    } else {
      const { error } = await supabase
        .from('reading_progress')
        .upsert(
          { user_id: user.id, year, month, day },
          { onConflict: 'user_id,year,month,day' }
        );

      if (error) {
        await enqueueProgressMutation({
          action: 'upsert',
          user_id: user.id,
          year,
          month,
          day,
          queued_at: new Date().toISOString(),
        });
      }
    }
    await load();
  };

  const selectReminder = async (preset: (typeof REMINDER_PRESETS)[number]) => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;

    const enabled = preset.time !== null;
    await supabase
      .from('profiles')
      .update({
        reminders_enabled: enabled,
        ...(preset.time ? { reminder_time: preset.time } : {}),
      })
      .eq('id', user.id);

    await scheduleLocalDailyReminder(
      preset.hour ?? 7,
      preset.minute ?? 0,
      enabled
    );
    setReminderLabel(preset.label);
    Alert.alert(
      'Reminder Updated',
      enabled
        ? `Daily reminder set for ${preset.label}.`
        : 'Daily reminders turned off.'
    );
  };

  const handleSignOut = async () => {
    await unregisterDevicePushToken();
    await signOutEverywhere();
  };

  const handleDeleteAccount = () => {
    Alert.alert(
      'Delete Account Permanently?',
      'This removes your profile, reading progress, Carecell memberships, and push notifications. This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete Account',
          style: 'destructive',
          onPress: async () => {
            // Apple requires revoking Sign in with Apple tokens on account deletion
            if (Platform.OS === 'ios' && (await isAppleUser())) {
              try {
                if (!(await revokeAppleSignIn())) return; // user cancelled Apple prompt
              } catch (e: any) {
                Alert.alert('Could not delete account', e?.message ?? 'Apple revocation failed.');
                return;
              }
            }
            await unregisterDevicePushToken();
            const { error } = await supabase.rpc('delete_own_account');
            if (error) {
              Alert.alert('Could not delete account', error.message);
              return;
            }
            await signOutEverywhere();
          },
        },
      ]
    );
  };

  const filteredPlan =
    selectedMonth === 0
      ? plan
      : plan.filter((item) => item.month === selectedMonth);

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.container}>
        <View style={styles.header}>
          <Text style={styles.title}>{year} Reading Plan</Text>
          <Pressable onPress={() => setShowSettings(!showSettings)}>
            <Text style={styles.signOut}>
              {showSettings ? 'Close' : 'Settings'}
            </Text>
          </Pressable>
        </View>

        <View style={styles.metaRow}>
          <View style={styles.summaryPill}>
            <Text style={styles.summaryText}>
              {doneSet.size} of {plan.length} completed • {streak}-day streak
            </Text>
          </View>

          <Pressable
            style={styles.reminderPill}
            onPress={() => setShowSettings(!showSettings)}
          >
            <Text style={styles.reminderText}>Reminder: {reminderLabel}</Text>
          </Pressable>
        </View>

        {showSettings && (
          <View style={styles.settingsBox}>
            <Text style={styles.settingsLabel}>Daily Reading Reminder</Text>
            <View style={styles.presetWrap}>
              {REMINDER_PRESETS.map((p) => (
                <Pressable
                  key={p.label}
                  style={[
                    styles.presetChip,
                    reminderLabel === p.label && styles.presetChipActive,
                  ]}
                  onPress={() => selectReminder(p)}
                >
                  <Text
                    style={[
                      styles.presetText,
                      reminderLabel === p.label && styles.presetTextActive,
                    ]}
                  >
                    {p.label}
                  </Text>
                </Pressable>
              ))}
            </View>

            <View style={styles.accountActions}>
              <Pressable style={styles.signOutBtn} onPress={handleSignOut}>
                <Text style={styles.signOutBtnText}>Sign Out</Text>
              </Pressable>
              <Pressable
                style={styles.signOutBtn}
                onPress={() =>
                  Linking.openURL(
                    process.env.EXPO_PUBLIC_PRIVACY_POLICY_URL ??
                      'https://www.newlifeag.in/openword-privacy'
                  )
                }
              >
                <Text style={styles.signOutBtnText}>Privacy Policy</Text>
              </Pressable>
              <Pressable style={styles.deleteBtn} onPress={handleDeleteAccount}>
                <Text style={styles.deleteBtnText}>Delete Account</Text>
              </Pressable>
            </View>
          </View>
        )}

        <View style={{ height: 42, marginBottom: 10 }}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 6, alignItems: 'center' }}
          >
            {MONTHS.map((m, idx) => (
              <Pressable
                key={m}
                style={[
                  styles.monthChip,
                  selectedMonth === idx && styles.monthChipActive,
                ]}
                onPress={() => setSelectedMonth(idx)}
              >
                <Text
                  style={[
                    styles.monthChipText,
                    selectedMonth === idx && styles.monthChipTextActive,
                  ]}
                >
                  {m}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>

        <FlatList
          data={filteredPlan}
          keyExtractor={(item) => `${item.month}-${item.day}`}
          renderItem={({ item }) => {
            const checked = doneSet.has(`${item.month}-${item.day}`);
            const future = isFutureDate(year, item.month, item.day, now);
            return (
              <Pressable
                style={[styles.row, future && styles.rowFuture]}
                onPress={() => toggleDay(item.month, item.day)}
              >
                <View style={[styles.badge, checked && styles.badgeChecked]}>
                  <Text
                    style={[
                      styles.badgeText,
                      checked && styles.badgeTextChecked,
                    ]}
                  >
                    {checked ? '✓' : ''}
                  </Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.date}>{item.label}</Text>
                  <Text style={[styles.ref, future && styles.refFuture]}>
                    {item.reference}
                  </Text>
                </View>
              </Pressable>
            );
          }}
        />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#FAF8F5' },
  container: { flex: 1, paddingTop: 16, paddingHorizontal: 20 },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    marginBottom: 12,
  },
  title: { fontSize: 26, fontWeight: '700', color: '#1F1E1C' },
  signOut: { fontSize: 14, fontWeight: '600', color: '#5A554E' },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 12,
  },
  summaryPill: {
    backgroundColor: '#EFECE6',
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 999,
  },
  summaryText: { fontSize: 12, color: '#4A463F', fontWeight: '500' },
  reminderPill: {
    backgroundColor: '#FFF',
    borderWidth: 1,
    borderColor: '#E5E0D8',
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 999,
  },
  reminderText: { fontSize: 12, color: '#2E2A25', fontWeight: '600' },
  settingsBox: {
    backgroundColor: '#FFF',
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E5E0D8',
    marginBottom: 12,
  },
  settingsLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: '#6E6A63',
    marginBottom: 8,
  },
  presetWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 14,
  },
  presetChip: {
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 999,
    backgroundColor: '#F4F1EC',
  },
  presetChipActive: { backgroundColor: '#2E2A25' },
  presetText: { fontSize: 12, color: '#4A463F', fontWeight: '600' },
  presetTextActive: { color: '#FFF' },
  accountActions: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: '#EFECE6',
    paddingTop: 12,
  },
  signOutBtn: {
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 10,
    backgroundColor: '#F4F1EC',
  },
  signOutBtnText: { fontSize: 13, fontWeight: '600', color: '#2E2A25' },
  deleteBtn: {
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 10,
    backgroundColor: '#FCECEC',
  },
  deleteBtnText: { fontSize: 13, fontWeight: '600', color: '#A62B2B' },
  monthChip: {
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 999,
    backgroundColor: '#EFECE6',
  },
  monthChipActive: { backgroundColor: '#2E2A25' },
  monthChipText: { fontSize: 13, color: '#5A554E', fontWeight: '500' },
  monthChipTextActive: { color: '#FFF', fontWeight: '600' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFF',
    paddingVertical: 14,
    paddingHorizontal: 14,
    borderRadius: 14,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: '#E5E0D8',
  },
  rowFuture: {
    opacity: 0.55,
  },
  badge: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: '#C5BEB3',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 14,
  },
  badgeChecked: {
    backgroundColor: '#2F7A47',
    borderColor: '#2F7A47',
  },
  badgeText: { fontSize: 13, color: 'transparent' },
  badgeTextChecked: { color: '#FFF', fontWeight: '700' },
  date: { fontSize: 12, color: '#8A8379', marginBottom: 2 },
  ref: { fontSize: 16, fontWeight: '700', color: '#1F1E1C' },
  refFuture: { color: '#6E6A63' },
});
