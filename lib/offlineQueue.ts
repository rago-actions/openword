import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from './supabase';

const QUEUE_KEY = 'openword_offline_reading_queue_v1';

export type QueuedProgressMutation = {
  action: 'upsert' | 'delete';
  user_id: string;
  year: number;
  month: number;
  day: number;
  note?: string | null;
  queued_at: string;
};

export async function getQueuedMutations(): Promise<QueuedProgressMutation[]> {
  try {
    const raw = await AsyncStorage.getItem(QUEUE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export async function enqueueProgressMutation(mutation: QueuedProgressMutation): Promise<void> {
  const existing = await getQueuedMutations();
  // Deduplicate by user + year + month + day (latest action wins)
  const filtered = existing.filter(
    (m) =>
      !(
        m.user_id === mutation.user_id &&
        m.year === mutation.year &&
        m.month === mutation.month &&
        m.day === mutation.day
      )
  );
  filtered.push(mutation);
  await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(filtered));
}

let flushInFlight: Promise<number> | null = null;

// Only one flush runs at a time; concurrent callers share the same result.
export function flushOfflineQueue(): Promise<number> {
  if (!flushInFlight) {
    flushInFlight = doFlush().finally(() => {
      flushInFlight = null;
    });
  }
  return flushInFlight;
}

async function doFlush(): Promise<number> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return 0;
  const uid = session.user.id;

  // Items from another account stay queued until that account signs in again.
  const queue = (await getQueuedMutations()).filter((m) => m.user_id === uid);
  if (!queue.length) return 0;

  const synced: QueuedProgressMutation[] = [];

  for (const item of queue) {
    const { error } =
      item.action === 'upsert'
        ? await supabase.from('reading_progress').upsert(
            {
              user_id: item.user_id,
              year: item.year,
              month: item.month,
              day: item.day,
              note: item.note ?? null,
            },
            { onConflict: 'user_id,year,month,day' }
          )
        : await supabase
            .from('reading_progress')
            .delete()
            .eq('user_id', item.user_id)
            .eq('year', item.year)
            .eq('month', item.month)
            .eq('day', item.day);
    if (!error) synced.push(item);
  }

  // Re-read so mutations queued while we were syncing are not overwritten.
  const current = await getQueuedMutations();
  const remaining = current.filter(
    (m) =>
      !synced.some(
        (s) =>
          s.user_id === m.user_id &&
          s.year === m.year &&
          s.month === m.month &&
          s.day === m.day &&
          s.queued_at === m.queued_at
      )
  );
  await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(remaining));
  return synced.length;
}
