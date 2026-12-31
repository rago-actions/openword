import { useState, useCallback } from 'react';
import {
  View,
  Text,
  TextInput,
  Pressable,
  FlatList,
  StyleSheet,
  Alert,
  Share,
  RefreshControl,
  ScrollView,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';
import { supabase } from '../../lib/supabase';

type CarecellGroup = {
  id: string;
  name: string;
  join_code: string;
  role: 'leader' | 'member';
};

type MemberRow = {
  user_id: string;
  display_name: string;
  role: 'leader' | 'member';
  done_today: boolean;
  note: string | null;
};

export default function CarecellScreen() {
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [groups, setGroups] = useState<CarecellGroup[]>([]);
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [showJoinOrCreate, setShowJoinOrCreate] = useState(false);

  const [manageMode, setManageMode] = useState(false);
  const [renameText, setRenameText] = useState('');

  const [members, setMembers] = useState<MemberRow[]>([]);
  const [encouragedToday, setEncouragedToday] = useState<Set<string>>(new Set());
  const [groupName, setGroupName] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  const day = now.getDate();

  const loadCarecells = useCallback(async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    setCurrentUserId(user.id);

    const { data: memberships } = await supabase
      .from('carecell_members')
      .select('role, carecells ( id, name, join_code )')
      .eq('user_id', user.id);

    const myGroups: CarecellGroup[] = (memberships ?? [])
      .filter((m: any) => m.carecells)
      .map((m: any) => ({
        id: m.carecells.id,
        name: m.carecells.name,
        join_code: m.carecells.join_code,
        role: m.role,
      }));

    setGroups(myGroups);

    if (!myGroups.length) {
      setSelectedGroupId(null);
      setMembers([]);
      setManageMode(false);
      return;
    }

    const activeGroupObj =
      (selectedGroupId && myGroups.find((g) => g.id === selectedGroupId)) ||
      myGroups[0];

    setSelectedGroupId(activeGroupObj.id);
    setRenameText(activeGroupObj.name);

    const [{ data: roster }, { data: sentEnc }] = await Promise.all([
      supabase
        .from('carecell_members')
        .select('user_id, role, profiles ( display_name )')
        .eq('carecell_id', activeGroupObj.id),
      supabase
        .from('encouragements')
        .select('receiver_id')
        .eq('carecell_id', activeGroupObj.id)
        .eq('sender_id', user.id)
        .eq('year', year)
        .eq('month', month)
        .eq('day', day),
    ]);

    setEncouragedToday(new Set((sentEnc ?? []).map((e) => e.receiver_id)));

    const ids = (roster ?? []).map((r) => r.user_id);
    const { data: todayProg } = ids.length
      ? await supabase
          .from('reading_progress')
          .select('user_id, note')
          .in('user_id', ids)
          .eq('year', year)
          .eq('month', month)
          .eq('day', day)
      : { data: [] };

    const progMap = new Map((todayProg ?? []).map((p) => [p.user_id, p.note]));

    setMembers(
      (roster ?? []).map((r: any) => ({
        user_id: r.user_id,
        display_name: r.profiles?.display_name ?? 'Member',
        role: r.role,
        done_today: progMap.has(r.user_id),
        note: progMap.get(r.user_id) ?? null,
      }))
    );
  }, [selectedGroupId, year, month, day]);

  useFocusEffect(
    useCallback(() => {
      loadCarecells();
    }, [loadCarecells])
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await loadCarecells();
    setRefreshing(false);
  };

  const createGroup = async () => {
    if (!groupName.trim()) return;
    const { data: createdCell, error } = await supabase.rpc('create_carecell', {
      p_name: groupName.trim(),
    });

    if (error || !createdCell) {
      return Alert.alert('Error', error?.message ?? 'Could not create Carecell.');
    }

    setGroupName('');
    setShowJoinOrCreate(false);
    setSelectedGroupId(createdCell.id);
    loadCarecells();
  };

  const joinGroup = async () => {
    if (!joinCode.trim()) return;

    const { data: cellId, error } = await supabase.rpc('join_carecell', {
      p_code: joinCode.trim(),
    });

    if (error) return Alert.alert('Could not join', error.message);
    if (!cellId) {
      return Alert.alert('Not found', 'No Carecell matched that join code.');
    }

    setJoinCode('');
    setShowJoinOrCreate(false);
    setSelectedGroupId(cellId);
    loadCarecells();
  };

  const activeGroup = groups.find((g) => g.id === selectedGroupId) ?? null;
  const isLeader = activeGroup?.role === 'leader';

  const saveRename = async () => {
    if (!activeGroup || !renameText.trim()) return;
    const { error } = await supabase
      .from('carecells')
      .update({ name: renameText.trim() })
      .eq('id', activeGroup.id);

    if (error) {
      return Alert.alert('Could not rename', error.message);
    }
    setManageMode(false);
    loadCarecells();
  };

  const removeMember = (memberId: string, name: string) => {
    if (!activeGroup) return;
    Alert.alert(
      'Remove Member?',
      `Remove ${name} from ${activeGroup.name}?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: async () => {
            const { error } = await supabase
              .from('carecell_members')
              .delete()
              .eq('carecell_id', activeGroup.id)
              .eq('user_id', memberId);
            if (error) {
              Alert.alert('Could not remove member', error.message);
              return;
            }
            loadCarecells();
          },
        },
      ]
    );
  };

  const shareInvite = async () => {
    if (!activeGroup) return;
    await Share.share({
      message: `Join our "${activeGroup.name}" Bible in a Year Carecell on OpenWord! Use join code: ${activeGroup.join_code}`,
    });
  };

  const leaveGroup = () => {
    if (!activeGroup || !currentUserId) return;
    const extraNote = isLeader
      ? ' If other members remain, leadership transfers automatically to the next member.'
      : '';
    Alert.alert(
      'Leave Carecell?',
      `Leave ${activeGroup.name}? You can rejoin anytime with code ${activeGroup.join_code}.${extraNote}`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Leave',
          style: 'destructive',
          onPress: async () => {
            const { error } = await supabase.rpc('leave_carecell_safely', {
              target_carecell_id: activeGroup.id,
            });
            if (error) {
              Alert.alert('Could not leave group', error.message);
              return;
            }
            setManageMode(false);
            setSelectedGroupId(null);
            loadCarecells();
          },
        },
      ]
    );
  };

  const encourage = async (receiverId: string, name: string) => {
    if (!activeGroup || !currentUserId || encouragedToday.has(receiverId)) return;

    setEncouragedToday((prev) => new Set(prev).add(receiverId));

    const { error } = await supabase.from('encouragements').insert({
      carecell_id: activeGroup.id,
      sender_id: currentUserId,
      receiver_id: receiverId,
      year,
      month,
      day,
    });

    if (error && error.code !== '23505') {
      Alert.alert('Could not send', error.message);
      return;
    }

    await supabase.functions.invoke('send-push', {
      body: {
        type: 'encouragement',
        targetUserId: receiverId,
        carecellId: activeGroup.id,
      },
    });

    Alert.alert('Encouragement sent', `You encouraged ${name}.`);
  };

  if (!activeGroup || showJoinOrCreate) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.container}>
          <View style={styles.headerRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.kicker}>CARECELL GROUP</Text>
              <Text style={styles.title}>Read Together</Text>
            </View>
            {groups.length > 0 && (
              <Pressable onPress={() => setShowJoinOrCreate(false)}>
                <Text style={styles.leaveLink}>Back</Text>
              </Pressable>
            )}
          </View>
          <Text style={styles.subtitle}>
            Enter your Carecell leader's 6-character code or start a group for your Carecell.
          </Text>

          <TextInput
            style={styles.input}
            placeholder="Enter 6-character code (e.g. K7P2QX)"
            placeholderTextColor="#9A948A"
            autoCapitalize="characters"
            value={joinCode}
            onChangeText={setJoinCode}
          />
          <Pressable style={styles.button} onPress={joinGroup}>
            <Text style={styles.buttonText}>Join Carecell</Text>
          </Pressable>

          <Text style={styles.divider}>— or start a new one —</Text>

          <TextInput
            style={styles.input}
            placeholder="Carecell Name (e.g. Youth Group)"
            placeholderTextColor="#9A948A"
            value={groupName}
            onChangeText={setGroupName}
          />
          <Pressable style={styles.buttonSecondary} onPress={createGroup}>
            <Text style={styles.buttonSecondaryText}>Create Carecell</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  const doneCount = members.filter((m) => m.done_today).length;

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.container}>
        {groups.length > 1 && (
          <View style={{ height: 38, marginBottom: 10 }}>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 8, alignItems: 'center' }}
            >
              {groups.map((g) => (
                <Pressable
                  key={g.id}
                  style={[
                    styles.groupTab,
                    g.id === activeGroup.id && styles.groupTabActive,
                  ]}
                  onPress={() => {
                    setManageMode(false);
                    setSelectedGroupId(g.id);
                  }}
                >
                  <Text
                    style={[
                      styles.groupTabText,
                      g.id === activeGroup.id && styles.groupTabTextActive,
                    ]}
                  >
                    {g.name}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        )}

        <View style={styles.headerRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.kicker}>
              CARECELL GROUP {isLeader ? '• LEADER' : ''}
            </Text>
            <Text style={styles.title}>{activeGroup.name}</Text>
          </View>
          <View style={{ flexDirection: 'row', gap: 14 }}>
            {isLeader && (
              <Pressable onPress={() => setManageMode(!manageMode)}>
                <Text style={styles.manageLink}>
                  {manageMode ? 'Done' : 'Manage'}
                </Text>
              </Pressable>
            )}
            <Pressable onPress={leaveGroup}>
              <Text style={styles.leaveLink}>Leave</Text>
            </Pressable>
          </View>
        </View>

        <Text style={styles.subtitle}>
          Join Code: <Text style={styles.code}>{activeGroup.join_code}</Text> •{' '}
          {doneCount}/{members.length} read today
        </Text>

        {isLeader && manageMode && (
          <View style={styles.manageBox}>
            <Text style={styles.manageLabel}>Rename Carecell</Text>
            <View style={styles.renameRow}>
              <TextInput
                style={styles.renameInput}
                value={renameText}
                onChangeText={setRenameText}
                placeholder="Carecell Name"
                placeholderTextColor="#9A948A"
              />
              <Pressable style={styles.renameSaveBtn} onPress={saveRename}>
                <Text style={styles.renameSaveText}>Save</Text>
              </Pressable>
            </View>
            <Text style={styles.manageHint}>
              Tap "Remove" next to any member below to remove accidental joiners.
            </Text>
          </View>
        )}

        <FlatList
          data={members}
          keyExtractor={(item) => item.user_id}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
          }
          contentContainerStyle={{ gap: 10, paddingBottom: 24 }}
          ListFooterComponent={
            <View style={styles.footerRow}>
              <Pressable style={styles.inviteChip} onPress={shareInvite}>
                <Text style={styles.inviteChipText}>+ Invite Member</Text>
              </Pressable>
              <Pressable
                style={styles.inviteChip}
                onPress={() => setShowJoinOrCreate(true)}
              >
                <Text style={styles.inviteChipText}>+ Join / New Group</Text>
              </Pressable>
            </View>
          }
          renderItem={({ item }) => {
            const isMe = item.user_id === currentUserId;
            const alreadyEncouraged = encouragedToday.has(item.user_id);
            return (
              <View style={styles.memberCard}>
                <View style={{ flex: 1, paddingRight: 10 }}>
                  <Text style={styles.memberName}>
                    <Text
                      style={
                        item.done_today ? styles.checkGreen : styles.checkPending
                      }
                    >
                      {item.done_today ? '✓ ' : '○ '}
                    </Text>
                    {item.display_name}
                    {isMe ? ' (You)' : ''}
                    {item.role === 'leader' ? ' • Leader' : ''}
                  </Text>
                  {item.note ? (
                    <Text style={styles.memberNote}>“{item.note}”</Text>
                  ) : !item.done_today ? (
                    <Text style={styles.pendingSub}>Not checked in yet</Text>
                  ) : null}
                </View>

                {!isMe && isLeader && manageMode ? (
                  <Pressable
                    style={styles.removeBtn}
                    onPress={() => removeMember(item.user_id, item.display_name)}
                  >
                    <Text style={styles.removeBtnText}>Remove</Text>
                  </Pressable>
                ) : !isMe ? (
                  <Pressable
                    style={[
                      styles.encourageBtn,
                      alreadyEncouraged && styles.encourageBtnDone,
                    ]}
                    disabled={alreadyEncouraged}
                    onPress={() => encourage(item.user_id, item.display_name)}
                  >
                    <Text
                      style={[
                        styles.encourageText,
                        alreadyEncouraged && styles.encourageTextDone,
                      ]}
                    >
                      {alreadyEncouraged ? 'Encouraged ✓' : 'Encourage'}
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            );
          }}
        />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#FAF8F5' },
  container: { flex: 1, paddingHorizontal: 20, paddingTop: 16 },
  groupTab: {
    paddingVertical: 6,
    paddingHorizontal: 14,
    borderRadius: 999,
    backgroundColor: '#EFECE6',
  },
  groupTabActive: { backgroundColor: '#2E2A25' },
  groupTabText: { fontSize: 12, fontWeight: '600', color: '#5A554E' },
  groupTabTextActive: { color: '#FFF' },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  kicker: {
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 1.1,
    color: '#8A8379',
    marginBottom: 4,
  },
  title: { fontSize: 28, fontWeight: '700', color: '#1F1E1C', marginBottom: 4 },
  subtitle: { fontSize: 14, color: '#6E6A63', marginBottom: 18 },
  code: { fontWeight: '700', color: '#1F1E1C', letterSpacing: 1 },
  manageLink: { fontSize: 13, fontWeight: '600', color: '#2E2A25', paddingTop: 4 },
  leaveLink: { fontSize: 13, color: '#8A8379', paddingTop: 4 },
  manageBox: {
    backgroundColor: '#FFF',
    borderWidth: 1,
    borderColor: '#E5E0D8',
    borderRadius: 14,
    padding: 14,
    marginBottom: 14,
  },
  manageLabel: { fontSize: 12, fontWeight: '600', color: '#6E6A63', marginBottom: 8 },
  renameRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  renameInput: {
    flex: 1,
    backgroundColor: '#FAF8F5',
    borderWidth: 1,
    borderColor: '#E5E0D8',
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 12,
    fontSize: 14,
    color: '#1F1E1C',
  },
  renameSaveBtn: {
    backgroundColor: '#2E2A25',
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 10,
  },
  renameSaveText: { color: '#FFF', fontSize: 13, fontWeight: '600' },
  manageHint: { fontSize: 12, color: '#8A8379', marginTop: 8 },
  input: {
    backgroundColor: '#FFF',
    borderWidth: 1,
    borderColor: '#E5E0D8',
    borderRadius: 12,
    padding: 14,
    marginBottom: 12,
    fontSize: 15,
    color: '#1F1E1C',
  },
  button: {
    backgroundColor: '#2E2A25',
    padding: 15,
    borderRadius: 12,
    alignItems: 'center',
  },
  buttonText: { color: '#FFF', fontWeight: '600', fontSize: 15 },
  buttonSecondary: {
    borderWidth: 1,
    borderColor: '#2E2A25',
    padding: 15,
    borderRadius: 12,
    alignItems: 'center',
  },
  buttonSecondaryText: { color: '#2E2A25', fontWeight: '600', fontSize: 15 },
  divider: { textAlign: 'center', color: '#8A8379', marginVertical: 20 },
  memberCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFF',
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    borderColor: '#E5E0D8',
  },
  checkGreen: { color: '#2F5A37', fontWeight: '700' },
  checkPending: { color: '#A59E94' },
  memberName: { fontSize: 16, fontWeight: '600', color: '#1F1E1C' },
  memberNote: { fontSize: 13, color: '#6E6A63', marginTop: 4, fontStyle: 'italic' },
  pendingSub: { fontSize: 12, color: '#9A948A', marginTop: 3 },
  encourageBtn: {
    backgroundColor: '#F2ECE3',
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 999,
  },
  encourageBtnDone: {
    backgroundColor: '#E6EFE7',
  },
  encourageText: { fontSize: 13, fontWeight: '600', color: '#2E2A25' },
  encourageTextDone: { color: '#2F5A37' },
  removeBtn: {
    backgroundColor: '#FCECEC',
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 999,
  },
  removeBtnText: { fontSize: 13, fontWeight: '600', color: '#A62B2B' },
  footerRow: { flexDirection: 'row', gap: 10, marginTop: 6 },
  inviteChip: {
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#D8D1C7',
    backgroundColor: '#FAF8F5',
  },
  inviteChipText: { fontSize: 13, fontWeight: '600', color: '#4A463F' },
});
