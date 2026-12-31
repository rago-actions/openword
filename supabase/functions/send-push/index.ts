import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

serve(async (req) => {
  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;

    const adminClient = createClient(supabaseUrl, serviceRoleKey);
    const payload = await req.json().catch(() => ({}));
    const { type = 'encouragement', targetUserId, carecellId } = payload;

    // Daily reminders are scheduled on-device; this function only sends encouragements.
    if (type !== 'encouragement') {
      return new Response(JSON.stringify({ error: 'Unsupported type' }), { status: 400 });
    }

    // 1. Verify caller JWT
    const authHeader = req.headers.get('Authorization');
    if (!authHeader || !targetUserId || !carecellId) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 });
    }

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });

    const { data: { user }, error: authErr } = await userClient.auth.getUser();
    if (authErr || !user) {
      return new Response(JSON.stringify({ error: 'Invalid user token' }), { status: 401 });
    }

    // 2. Verify sender and target are both members of this Carecell
    const { data: memberRows } = await adminClient
      .from('carecell_members')
      .select('user_id')
      .eq('carecell_id', carecellId)
      .in('user_id', [user.id, targetUserId]);
    if (targetUserId === user.id || (memberRows ?? []).length !== 2) {
      return new Response(JSON.stringify({ error: 'Not in same Carecell' }), { status: 403 });
    }

    // 3. Names come from the database, never from the request body
    const [{ data: senderProfile }, { data: cell }] = await Promise.all([
      adminClient.from('profiles').select('display_name').eq('id', user.id).maybeSingle(),
      adminClient.from('carecells').select('name').eq('id', carecellId).maybeSingle(),
    ]);

    const senderName = senderProfile?.display_name ?? 'Someone';
    const carecellName = cell?.name ?? 'your Carecell';
    const title = 'Carecell Encouragement';
    const body = `${senderName} in ${carecellName} prayed for & encouraged you today.`;

    const { data } = await adminClient
      .from('push_tokens')
      .select('expo_push_token')
      .eq('user_id', targetUserId);
    const tokens: { expo_push_token: string }[] = data ?? [];

    if (!tokens.length) {
      return new Response(JSON.stringify({ sent: 0 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const messages = tokens.map((t) => ({
      to: t.expo_push_token,
      sound: 'default',
      title,
      body,
    }));

    const expoRes = await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(messages),
    });
    const expoJson = await expoRes.json();

    // Clean up uninstalled / expired tokens flagged DeviceNotRegistered
    const deadTokens: string[] = [];
    const tickets = Array.isArray(expoJson?.data) ? expoJson.data : [];
    tickets.forEach((ticket: any, idx: number) => {
      if (ticket?.details?.error === 'DeviceNotRegistered' && tokens[idx]) {
        deadTokens.push(tokens[idx].expo_push_token);
      }
    });

    if (deadTokens.length > 0) {
      await adminClient.from('push_tokens').delete().in('expo_push_token', deadTokens);
    }

    return new Response(
      JSON.stringify({ sent: messages.length, pruned: deadTokens.length }),
      {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }
    );
  } catch (err) {
    return new Response(JSON.stringify({ error: String(err) }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }
});
