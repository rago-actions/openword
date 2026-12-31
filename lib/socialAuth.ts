import { Platform } from 'react-native';
import * as AppleAuthentication from 'expo-apple-authentication';
import * as Crypto from 'expo-crypto';
import { GoogleSignin, isSuccessResponse } from '@react-native-google-signin/google-signin';
import { supabase } from './supabase';

GoogleSignin.configure({
  webClientId: process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID,
  iosClientId: process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID,
});

/** Returns false if the user cancelled, throws on real errors. */
export async function signInWithGoogle(): Promise<boolean> {
  if (Platform.OS === 'android') {
    await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
  }
  const res = await GoogleSignin.signIn();
  if (!isSuccessResponse(res)) return false;

  const idToken = res.data.idToken;
  if (!idToken) {
    throw new Error('Google did not return an ID token. Check EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID.');
  }

  const { error } = await supabase.auth.signInWithIdToken({ provider: 'google', token: idToken });
  if (error) throw error;
  return true;
}

async function requestAppleCredential() {
  const rawNonce = Crypto.randomUUID();
  const hashedNonce = await Crypto.digestStringAsync(
    Crypto.CryptoDigestAlgorithm.SHA256,
    rawNonce
  );
  try {
    const credential = await AppleAuthentication.signInAsync({
      requestedScopes: [
        AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
        AppleAuthentication.AppleAuthenticationScope.EMAIL,
      ],
      nonce: hashedNonce,
    });
    return { credential, rawNonce };
  } catch (e: any) {
    if (e?.code === 'ERR_REQUEST_CANCELED') return null;
    throw e;
  }
}

/** Returns false if the user cancelled, throws on real errors. */
export async function signInWithApple(): Promise<boolean> {
  const result = await requestAppleCredential();
  if (!result) return false;
  const { credential, rawNonce } = result;

  if (!credential.identityToken) throw new Error('Apple did not return an identity token.');

  const { data, error } = await supabase.auth.signInWithIdToken({
    provider: 'apple',
    token: credential.identityToken,
    nonce: rawNonce,
  });
  if (error) throw error;

  // Apple sends the user's name only on the very first sign-in: save it now.
  const fullName = [credential.fullName?.givenName, credential.fullName?.familyName]
    .filter(Boolean)
    .join(' ');
  if (fullName && data.user) {
    await supabase.auth.updateUser({ data: { full_name: fullName } });
    await supabase.from('profiles').update({ display_name: fullName }).eq('id', data.user.id);
  }
  return true;
}

/**
 * Apple requires apps to revoke Sign in with Apple tokens when an account is deleted.
 * Re-prompts Apple for a fresh authorization code and revokes it server-side.
 * Returns false if the user cancelled the Apple prompt.
 */
export async function revokeAppleSignIn(): Promise<boolean> {
  const result = await requestAppleCredential();
  if (!result) return false;
  const code = result.credential.authorizationCode;
  if (!code) throw new Error('Apple did not return an authorization code.');

  const { error } = await supabase.functions.invoke('revoke-apple', {
    body: { authorizationCode: code },
  });
  if (error) throw error;
  return true;
}

export async function isAppleUser(): Promise<boolean> {
  const { data } = await supabase.auth.getUser();
  const providers: string[] = data.user?.app_metadata?.providers ?? [];
  return providers.includes('apple');
}

export async function signOutEverywhere() {
  // Clear Google's cached account so the account chooser shows next time
  await GoogleSignin.signOut().catch(() => {});
  await supabase.auth.signOut();
}
