// Revokes a user's Sign in with Apple tokens (required by Apple on account deletion).
// Flow: fresh authorization code from the app -> exchange for refresh token -> revoke.
import { SignJWT, importPKCS8 } from 'npm:jose@5';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

Deno.serve(async (req) => {
  try {
    const { authorizationCode } = await req.json().catch(() => ({}));
    if (!authorizationCode) return json({ error: 'Missing authorizationCode' }, 400);

    const teamId = Deno.env.get('APPLE_TEAM_ID');
    const keyId = Deno.env.get('APPLE_KEY_ID');
    const clientId = Deno.env.get('APPLE_BUNDLE_ID');
    const privateKeyPem = Deno.env.get('APPLE_PRIVATE_KEY');
    if (!teamId || !keyId || !clientId || !privateKeyPem) {
      return json({ error: 'Apple revocation is not configured on the server' }, 500);
    }

    // Short-lived client secret: ES256 JWT signed with the Sign in with Apple .p8 key
    const key = await importPKCS8(privateKeyPem.replace(/\\n/g, '\n'), 'ES256');
    const clientSecret = await new SignJWT({})
      .setProtectedHeader({ alg: 'ES256', kid: keyId })
      .setIssuer(teamId)
      .setSubject(clientId)
      .setAudience('https://appleid.apple.com')
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(key);

    const form = { 'Content-Type': 'application/x-www-form-urlencoded' };

    const tokenRes = await fetch('https://appleid.apple.com/auth/token', {
      method: 'POST',
      headers: form,
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        code: authorizationCode,
        grant_type: 'authorization_code',
      }),
    });
    const tokenJson = await tokenRes.json().catch(() => ({}));
    if (!tokenRes.ok || !tokenJson.refresh_token) {
      return json({ error: `Apple token exchange failed: ${tokenJson.error ?? tokenRes.status}` }, 400);
    }

    const revokeRes = await fetch('https://appleid.apple.com/auth/revoke', {
      method: 'POST',
      headers: form,
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        token: tokenJson.refresh_token,
        token_type_hint: 'refresh_token',
      }),
    });
    if (!revokeRes.ok) return json({ error: `Apple revoke failed: ${revokeRes.status}` }, 502);

    return json({ revoked: true });
  } catch (err) {
    return json({ error: String(err) }, 500);
  }
});
