import { useEffect, useState } from 'react';
import { View, Text, Pressable, StyleSheet, Alert, Platform, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as AppleAuthentication from 'expo-apple-authentication';
import { isErrorWithCode, statusCodes } from '@react-native-google-signin/google-signin';
import { signInWithApple, signInWithGoogle } from '../lib/socialAuth';

export default function AuthScreen() {
  const [loading, setLoading] = useState(false);
  const [appleAvailable, setAppleAvailable] = useState(false);
  const [isAdult, setIsAdult] = useState(false);

  useEffect(() => {
    if (Platform.OS === 'ios') {
      AppleAuthentication.isAvailableAsync().then(setAppleAvailable);
    }
  }, []);

  const run = async (provider: 'apple' | 'google') => {
    if (!isAdult) {
      Alert.alert('Age confirmation needed', 'OpenWord is for adults 18 and older.');
      return;
    }
    setLoading(true);
    try {
      // Navigation happens in _layout.tsx once the Supabase session appears
      await (provider === 'apple' ? signInWithApple() : signInWithGoogle());
    } catch (e: any) {
      if (isErrorWithCode(e) && e.code === statusCodes.IN_PROGRESS) return;
      if (isErrorWithCode(e) && e.code === statusCodes.PLAY_SERVICES_NOT_AVAILABLE) {
        Alert.alert('Google Play services needed', 'Please update Google Play services and try again.');
        return;
      }
      Alert.alert('Sign-in failed', e?.message ?? 'Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.container}>
        <Text style={styles.title}>OpenWord</Text>
        <Text style={styles.subtitle}>Read your physical Bible. Together.</Text>

        {loading ? (
          <ActivityIndicator size="large" color="#2E2A25" style={styles.loader} />
        ) : (
          <>
            <Pressable
              style={styles.ageRow}
              onPress={() => setIsAdult((v) => !v)}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: isAdult }}
            >
              <Ionicons
                name={isAdult ? 'checkbox' : 'square-outline'}
                size={22}
                color="#2E2A25"
              />
              <Text style={styles.ageText}>I confirm I am 18 years or older</Text>
            </Pressable>

            {appleAvailable && (
              <AppleAuthentication.AppleAuthenticationButton
                buttonType={AppleAuthentication.AppleAuthenticationButtonType.CONTINUE}
                buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.BLACK}
                cornerRadius={12}
                style={styles.appleButton}
                onPress={() => run('apple')}
              />
            )}

            <Pressable style={styles.googleButton} onPress={() => run('google')}>
              <Ionicons name="logo-google" size={18} color="#1F1E1C" />
              <Text style={styles.googleText}>Continue with Google</Text>
            </Pressable>
          </>
        )}

        <Text style={styles.footnote}>
          We only use your name and email to set up your account and show your name to your
          Carecell.
        </Text>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#FAF8F5' },
  container: { flex: 1, justifyContent: 'center', padding: 24 },
  title: { fontSize: 36, fontWeight: '700', color: '#1F1E1C', textAlign: 'center' },
  subtitle: {
    fontSize: 15,
    color: '#6E6A63',
    textAlign: 'center',
    marginBottom: 40,
    marginTop: 6,
  },
  loader: { marginVertical: 40 },
  ageRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 20,
    paddingVertical: 6,
  },
  ageText: { fontSize: 15, color: '#1F1E1C' },
  appleButton: { height: 52, width: '100%', marginBottom: 12 },
  googleButton: {
    height: 52,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E5E0D8',
    backgroundColor: '#FFF',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  googleText: { fontSize: 16, fontWeight: '600', color: '#1F1E1C' },
  footnote: {
    fontSize: 12,
    color: '#9A948A',
    textAlign: 'center',
    marginTop: 28,
    lineHeight: 18,
  },
});
