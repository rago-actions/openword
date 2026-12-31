import { useState, useCallback, useEffect, useRef } from 'react';
import {
  View,
  Text,
  Pressable,
  TextInput,
  StyleSheet,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  AppState,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';
import { supabase } from '../../lib/supabase';
import {
  enqueueProgressMutation,
  flushOfflineQueue,
  getQueuedMutations,
} from '../../lib/offlineQueue';
import { getPlanForYear, calculateStreak } from '../../data/readingPlan';

// Only replace the clock when the calendar day changes; a new Date every time
// would re-create loadDay and re-trigger the focus effect in an endless loop.
function nextClock(prev: Date): Date {
  const now = new Date();
  return now.toDateString() === prev.toDateString() ? prev : now;
}

export default function TodayScreen() {
  const [clock, setClock] = useState(() => new Date());
  const [useYesterday, setUseYesterday] = useState(false);

  // Refresh clock whenever app comes back to foreground (handles overnight backgrounding)
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        setClock(nextClock);
      }
    });
    return () => sub.remove();
  }, []);

  const targetDate = new Date(
    clock.getFullYear(),
    clock.getMonth(),
    clock.getDate() - (useYesterday ? 1 : 0)
  );
  const year = targetDate.getFullYear();
  const month = targetDate.getMonth() + 1;
  const day = targetDate.getDate();

  const plan = getPlanForYear(year);
  const entry = plan.find((r) => r.month === month && r.day === day);
  const reference = entry?.reference ?? 'Gen. 1-3';

  const [completed, setCompleted] = useState(false);
  const [note, setNote] = useState('');
  const [totalDone, setTotalDone] = useState(0);
  const [streak, setStreak] = useState(0);
  const [pendingOffline, setPendingOffline] = useState(false);
  const [loading, setLoading] = useState(true);

  const loadDay = useCallback(async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;

    await flushOfflineQueue().catch(() => {});

    const [{ data: allProg }, queued] = await Promise.all([
      supabase
        .from('reading_progress')
        .select('year, month, day, note')
        .eq('user_id', user.id)
        .in('year', [year - 1, year]),
      getQueuedMutations(),
    ]);

    // Merge server rows with any unsynced offline mutations
    const map = new Map<string, { year: number; month: number; day: number; note: string | null }>();
    for (const r of allProg ?? []) {
      map.set(`${r.year}-${r.month}-${r.day}`, r);
    }
    for (const q of queued.filter((m) => m.user_id === user.id)) {
      const k = `${q.year}-${q.month}-${q.day}`;
      if (q.action === 'upsert') {
        map.set(k, { year: q.year, month: q.month, day: q.day, note: q.note ?? null });
      } else {
        map.delete(k);
      }
    }

    const mergedRows = Array.from(map.values());
    const thisYearRows = mergedRows.filter((r) => r.year === year);
    const activeRow = thisYearRows.find((r) => r.month === month && r.day === day);

    const keySet = new Set(mergedRows.map((r) => `${r.year}-${r.month}-${r.day}`));
    const computedStreak = calculateStreak(keySet, clock);

    setCompleted(!!activeRow);
    setNote(activeRow?.note ?? '');
    setTotalDone(thisYearRows.length);
    setStreak(computedStreak);
    setPendingOffline(queued.some((m) => m.user_id === user.id));
    setLoading(false);
  }, [year, month, day, clock]);

  useFocusEffect(
    useCallback(() => {
      setClock(nextClock);
      loadDay();
    }, [loadDay])
  );

  const toggling = useRef(false);

  const toggleComplete = async () => {
    if (toggling.current) return;
    toggling.current = true;
    try {
      await doToggle();
    } finally {
      toggling.current = false;
    }
  };

  const doToggle = async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;

    const nextCompleted = !completed;
    // Optimistic UI update immediately
    setCompleted(nextCompleted);
    setTotalDone((prev) => Math.max(0, prev + (nextCompleted ? 1 : -1)));

    if (!nextCompleted) {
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
        setPendingOffline(true);
      }
    } else {
      const trimmedNote = note.trim() || null;
      const { error } = await supabase.from('reading_progress').upsert(
        {
          user_id: user.id,
          year,
          month,
          day,
          note: trimmedNote,
        },
        { onConflict: 'user_id,year,month,day' }
      );

      if (error) {
        await enqueueProgressMutation({
          action: 'upsert',
          user_id: user.id,
          year,
          month,
          day,
          note: trimmedNote,
          queued_at: new Date().toISOString(),
        });
        setPendingOffline(true);
      }
    }

    await loadDay();
  };

  const saveNoteIfCompleted = async () => {
    if (!completed) return;
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    const trimmedNote = note.trim() || null;

    const { error } = await supabase
      .from('reading_progress')
      .update({ note: trimmedNote })
      .eq('user_id', user.id)
      .eq('year', year)
      .eq('month', month)
      .eq('day', day);

    if (error) {
      await enqueueProgressMutation({
        action: 'upsert',
        user_id: user.id,
        year,
        month,
        day,
        note: trimmedNote,
        queued_at: new Date().toISOString(),
      });
      setPendingOffline(true);
    }
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.center}>
        <ActivityIndicator color="#2E2A25" />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView
        style={styles.container}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.daySwitchRow}>
          <Pressable
            style={[styles.switchPill, !useYesterday && styles.switchPillActive]}
            onPress={() => setUseYesterday(false)}
          >
            <Text style={[styles.switchText, !useYesterday && styles.switchTextActive]}>
              Today
            </Text>
          </Pressable>
          <Pressable
            style={[styles.switchPill, useYesterday && styles.switchPillActive]}
            onPress={() => setUseYesterday(true)}
          >
            <Text style={[styles.switchText, useYesterday && styles.switchTextActive]}>
              Yesterday
            </Text>
          </Pressable>
        </View>

        <Text style={styles.dateLabel}>
          {entry?.label ?? `${month}/${day}`} • {year}
        </Text>
        <Text style={styles.heading}>Open your Bible to</Text>

        <View style={styles.card}>
          <Text style={styles.reference}>{reference}</Text>
          <Text style={styles.hint}>
            Read from your physical Bible, then check in below.
          </Text>
        </View>

        <TextInput
          style={styles.noteInput}
          placeholder="Optional 1-sentence reflection for your Carecell..."
          placeholderTextColor="#9A948A"
          value={note}
          onChangeText={setNote}
          onBlur={saveNoteIfCompleted}
          maxLength={140}
        />

        <Pressable
          style={[styles.cta, completed && styles.ctaDone]}
          onPress={toggleComplete}
        >
          <Text style={[styles.ctaText, completed && styles.ctaTextDone]}>
            {completed
              ? useYesterday
                ? '✓ Completed Yesterday'
                : '✓ Completed Today'
              : useYesterday
              ? 'Mark Yesterday as Read'
              : 'Mark as Read'}
          </Text>
        </Pressable>

        <Text style={styles.streak}>
          {totalDone} of {plan.length} days completed • {streak}-day streak
        </Text>
        {pendingOffline && (
          <Text style={styles.offlineBadge}>
            Saved offline • will sync automatically when online
          </Text>
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#FAF8F5' },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#FAF8F5' },
  container: { flex: 1, padding: 24, justifyContent: 'center' },
  daySwitchRow: {
    flexDirection: 'row',
    alignSelf: 'center',
    backgroundColor: '#EFECE6',
    borderRadius: 999,
    padding: 3,
    marginBottom: 16,
  },
  switchPill: {
    paddingVertical: 5,
    paddingHorizontal: 14,
    borderRadius: 999,
  },
  switchPillActive: {
    backgroundColor: '#FFF',
  },
  switchText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#7A746B',
  },
  switchTextActive: {
    color: '#1F1E1C',
  },
  dateLabel: {
    fontSize: 13,
    fontWeight: '600',
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    color: '#8A8379',
    textAlign: 'center',
  },
  heading: { fontSize: 18, color: '#4A463F', textAlign: 'center', marginTop: 6, marginBottom: 22 },
  card: {
    backgroundColor: '#FFF',
    borderRadius: 20,
    paddingVertical: 42,
    paddingHorizontal: 24,
    borderWidth: 1,
    borderColor: '#E5E0D8',
    alignItems: 'center',
    marginBottom: 20,
  },
  reference: { fontSize: 38, fontWeight: '700', color: '#1F1E1C', textAlign: 'center' },
  hint: { fontSize: 13, color: '#8A8379', marginTop: 12, textAlign: 'center' },
  noteInput: {
    backgroundColor: '#FFF',
    borderWidth: 1,
    borderColor: '#E5E0D8',
    borderRadius: 12,
    padding: 14,
    fontSize: 14,
    color: '#1F1E1C',
    marginBottom: 16,
  },
  cta: { backgroundColor: '#2E2A25', paddingVertical: 18, borderRadius: 14, alignItems: 'center' },
  ctaDone: { backgroundColor: '#E6EFE7', borderWidth: 1, borderColor: '#4E7A56' },
  ctaText: { color: '#FFF', fontSize: 17, fontWeight: '600' },
  ctaTextDone: { color: '#2F5A37' },
  streak: { textAlign: 'center', marginTop: 20, fontSize: 14, color: '#6E6A63' },
  offlineBadge: { textAlign: 'center', marginTop: 8, fontSize: 12, color: '#8A6D3B' },
});
