import { useEffect } from 'react';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import Constants from 'expo-constants';
import { supabase } from '../lib/supabase';

const PUSH_TOKEN_STORAGE_KEY = 'openword_device_expo_push_token';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

export async function scheduleLocalDailyReminder(
  hour: number,
  minute: number,
  enabled: boolean
) {
  await Notifications.cancelAllScheduledNotificationsAsync();
  if (!enabled) return;

  const { status } = await Notifications.getPermissionsAsync();
  if (status !== 'granted') {
    const req = await Notifications.requestPermissionsAsync();
    if (req.status !== 'granted') return;
  }

  await Notifications.scheduleNotificationAsync({
    content: {
      title: 'OpenWord • Daily Reading',
      body: "Open your Bible for today's reading and check in with your Carecell.",
      sound: 'default',
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DAILY,
      hour,
      minute,
    },
  });
}

export async function unregisterDevicePushToken() {
  // Stop this account's daily reminder after sign-out / account deletion
  await Notifications.cancelAllScheduledNotificationsAsync().catch(() => {});
  try {
    const token = await AsyncStorage.getItem(PUSH_TOKEN_STORAGE_KEY);
    if (token) {
      await supabase.from('push_tokens').delete().eq('expo_push_token', token);
      await AsyncStorage.removeItem(PUSH_TOKEN_STORAGE_KEY);
    }
  } catch {
    // Ignore network failures during sign-out cleanup
  }
}

export function usePushNotifications(userId: string | undefined) {
  useEffect(() => {
    if (!userId) return;

    const register = async () => {
      if (!Device.isDevice) return;

      if (Platform.OS === 'android') {
        await Notifications.setNotificationChannelAsync('default', {
          name: 'Daily Reminders & Carecell',
          importance: Notifications.AndroidImportance.MAX,
        });
      }

      const { status: existing } = await Notifications.getPermissionsAsync();
      let finalStatus = existing;
      if (existing !== 'granted') {
        const { status } = await Notifications.requestPermissionsAsync();
        finalStatus = status;
      }
      if (finalStatus !== 'granted') return;

      // Re-create the on-device daily reminder from the saved profile, so new users,
      // reinstalls and new phones get reminders without visiting the Plan tab.
      const { data: profile } = await supabase
        .from('profiles')
        .select('reminder_time, reminders_enabled')
        .eq('id', userId)
        .maybeSingle();
      if (profile) {
        const [hour, minute] = String(profile.reminder_time ?? '07:00').split(':').map(Number);
        await scheduleLocalDailyReminder(hour || 0, minute || 0, !!profile.reminders_enabled);
      }

      const projectId =
        Constants.expoConfig?.extra?.eas?.projectId ??
        Constants.easConfig?.projectId;

      const tokenData = await Notifications.getExpoPushTokenAsync(
        projectId ? { projectId } : undefined
      );

      await AsyncStorage.setItem(PUSH_TOKEN_STORAGE_KEY, tokenData.data);

      await supabase.from('push_tokens').upsert(
        {
          user_id: userId,
          expo_push_token: tokenData.data,
          platform: Platform.OS === 'ios' ? 'ios' : 'android',
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'expo_push_token' }
      );
    };

    register().catch(() => {});
  }, [userId]);
}
