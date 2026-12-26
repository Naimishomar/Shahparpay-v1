import React, { useState } from 'react';
import { View, Text, Pressable, Modal, ScrollView, StyleSheet, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { colors, themed, radius, space, type as t } from '../../theme/colors';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import {
  Screen,
  EmptyState,
  ErrorBanner,
  Row,
  Segmented,
  StatusPill,
  SuccessBanner,
  money,
  dateTime,
  shortDate,
  SkeletonRows,
} from '@/components/ui/Screen';
import { Sheet } from '@/components/ui/Sheet';
import { OnboardMemberSheet } from '@/components/network/OnboardMemberSheet';
import { useAsync, useAction } from '@/hooks/useAsync';
import api from '@/services/api';
import { OverviewPanel, VisitorsPanel, ServerPanel, AdminUsersBoundary, UsersPanel } from './AdminConsole';
import { AdminActivityPanel, AdminIcchhamatiPanel, AdminProfilePanel, AdminSignupsPanel, AdminSupportPanel, AdminTransactionsPanel } from './AdminActivityPanels';

const TABS = [
  { key: 'overview', label: 'Overview', icon: 'view-dashboard-outline' },
  { key: 'requests', label: 'Fund requests', icon: 'hand-coin-outline' },
  { key: 'distributors', label: 'Distributors', icon: 'account-group-outline' },
  { key: 'users', label: 'Users', icon: 'account-multiple-outline' },
  { key: 'signups', label: 'Signups', icon: 'account-plus-outline' },
  { key: 'transactions', label: 'Transactions', icon: 'swap-horizontal' },
  { key: 'activity', label: 'Activity', icon: 'history' },
  { key: 'support', label: 'Support', icon: 'headset' },
  { key: 'icchhamati', label: 'Icchhamati', icon: 'bank-outline' },
  { key: 'profile', label: 'Profile', icon: 'account-circle-outline' },
  { key: 'notifications', label: 'Notifications', icon: 'bell-outline' },
  { key: 'visitors', label: 'Visitors', icon: 'chart-box-outline' },
  { key: 'server', label: 'Server', icon: 'server-outline' },
];

const NOTIFICATION_KINDS = [
  { key: 'info', label: 'Info' },
  { key: 'success', label: 'Success' },
  { key: 'warning', label: 'Warning' },
  { key: 'urgent', label: 'Urgent' },
];

export const AdminPortalScreen: React.FC = () => {
  const [tab, setTab] = useState('overview');
  const [menuOpen, setMenuOpen] = useState(false);
  const [remarks, setRemarks] = useState<Record<string, string>>({});
  const [announcement, setAnnouncement] = useState({ title: '', message: '', kind: 'info' });
  const [notice, setNotice] = useState('');
  const [onboarding, setOnboarding] = useState(false);
  const [selectedDistributor, setSelectedDistributor] = useState<any | null>(null);

  const distributors = useAsync<any[]>(async () => (await api.getAdminDistributors()).data ?? [], []);
  const fundRequests = useAsync<any[]>(async () => (await api.getAdminFundRequests()).data ?? [], []);
  const recent = useAsync<any[]>(
    async () => (await api.getAdminRecentTransactions({ limit: 15 })).data ?? [],
    []
  );
  const notifications = useAsync<any[]>(async () => (await api.getNotifications()).data ?? [], []);
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const activeTab = TABS.find((item) => item.key === tab) || TABS[0];

  const decide = useAction(async (requestId: string, status: 'APPROVED' | 'REJECTED') => {
    const res = await api.updateAdminFundRequest({
      requestId,
      status,
      adminRemarks: remarks[requestId] || '',
    });
    if (!res.success) throw new Error(res.message);
    return res;
  });

  const publish = useAction(async () => {
    const res = await api.createNotification({
      title: announcement.title.trim(),
      message: announcement.message.trim(),
      kind: announcement.kind,
      showInTicker: true,
    });
    if (!res.success) throw new Error(res.message);
    return res;
  });

  const archive = useAction(async (id: string) => {
    const res = await api.archiveNotification(id);
    if (!res.success) throw new Error(res.message);
    return res;
  });

  const pending = (fundRequests.data ?? []).filter(
    (r: any) => String(r.status).toUpperCase() === 'PENDING'
  );

  const onDecide = async (requestId: string, status: 'APPROVED' | 'REJECTED') => {
    setNotice('');
    const res = await decide.run(requestId, status);
    if (res) {
      setNotice(res.message || `Request ${status.toLowerCase()}.`);
      fundRequests.reload();
    }
  };

  return (
    <Screen
      refreshing={fundRequests.refreshing}
      onRefresh={() => {
        distributors.refresh();
        fundRequests.refresh();
        recent.refresh();
        notifications.refresh();
      }}
    >
      <Pressable onPress={() => setMenuOpen(true)} accessibilityRole="button" accessibilityLabel={`Open admin sections. Current section: ${activeTab.label}`} style={({ pressed }) => [styles.menuTrigger, pressed && { opacity: 0.72 }]}>
        <View style={styles.menuTriggerIcon}><MaterialCommunityIcons name="menu" size={21} color={colors.foreground} /></View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.menuEyebrow}>ADMIN SECTIONS</Text>
          <Text style={styles.menuCurrent} numberOfLines={1}>{activeTab.label}</Text>
        </View>
        <MaterialCommunityIcons name="chevron-down" size={20} color={colors.mutedForeground} />
      </Pressable>
      <Modal visible={menuOpen} transparent animationType="fade" onRequestClose={() => setMenuOpen(false)}>
        <View style={styles.drawerRoot}>
          <Pressable style={styles.drawerBackdrop} onPress={() => setMenuOpen(false)} accessibilityRole="button" accessibilityLabel="Close admin menu" />
          <View style={[styles.drawer, { width: Math.min(width * 0.84, 340), paddingTop: Math.max(insets.top, space.lg), paddingBottom: Math.max(insets.bottom, space.lg) }]}>
            <View style={styles.drawerHeader}>
              <View style={styles.drawerBrandIcon}><MaterialCommunityIcons name="view-dashboard-outline" size={21} color={colors.primary} /></View>
              <View style={{ flex: 1 }}><Text style={styles.drawerTitle}>Admin portal</Text><Text style={styles.drawerSubtitle}>Manage Shahparpay</Text></View>
              <Pressable onPress={() => setMenuOpen(false)} accessibilityRole="button" accessibilityLabel="Close menu" hitSlop={8} style={styles.drawerClose}><MaterialCommunityIcons name="close" size={21} color={colors.mutedForeground} /></Pressable>
            </View>
            <ScrollView contentContainerStyle={styles.drawerItems} showsVerticalScrollIndicator={false}>
              {TABS.map((item) => {
                const active = item.key === tab;
                return <Pressable key={item.key} onPress={() => { setTab(item.key); setMenuOpen(false); }} accessibilityRole="button" accessibilityState={{ selected: active }} style={({ pressed }) => [styles.drawerItem, active && styles.drawerItemActive, pressed && { opacity: 0.7 }]}>
                  <MaterialCommunityIcons name={item.icon as React.ComponentProps<typeof MaterialCommunityIcons>['name']} size={20} color={active ? colors.primary : colors.mutedForeground} />
                  <Text style={[styles.drawerItemLabel, active && styles.drawerItemLabelActive]}>{item.label}</Text>
                  {active && <View style={styles.drawerActiveMark} />}
                </Pressable>;
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>
      {!!notice && <SuccessBanner message={notice} />}

      {tab === 'overview' && (
        <>
          <OverviewPanel />

          <Card>
            <CardHeader>
              <CardTitle icon="history">Recent transactions</CardTitle>
            </CardHeader>
            <CardContent>
              {recent.loading ? <SkeletonRows count={3} /> : recent.data?.length ? (
                recent.data.map((txn: any, i: number) => (
                  <View
                    key={txn._id || i}
                    style={[styles.listItem, i === recent.data!.length - 1 && styles.listItemLast]}
                  >
                    <View style={styles.listInfo}>
                      <Text style={styles.listName} numberOfLines={1}>
                        {String(txn.type || 'TXN').replace(/_/g, ' ')}
                      </Text>
                      <Text style={styles.listMeta} numberOfLines={1}>
                        {txn.userId?.businessName || txn.userId?.name || txn.userId?.retailerId || '—'}
                        {' · '}
                        {dateTime(txn.createdAt)}
                      </Text>
                    </View>
                    <View style={styles.listRight}>
                      <Text style={styles.listAmount}>{money(txn.amount)}</Text>
                      <StatusPill status={txn.status} />
                    </View>
                  </View>
                ))
              ) : (
                <EmptyState icon="text-box-outline" title="No transactions yet" />
              )}
            </CardContent>
          </Card>
        </>
      )}

      {tab === 'visitors' && <VisitorsPanel />}
      {tab === 'server' && <ServerPanel />}

      {tab === 'requests' && (
        <Card>
          <CardHeader>
            <CardTitle icon="clipboard-check-outline">
              {`Distributor fund requests (${pending.length} pending)`}
            </CardTitle>
          </CardHeader>
          <CardContent>
            {!!decide.error && <ErrorBanner message={decide.error} />}
            {fundRequests.loading ? <SkeletonRows count={3} /> : fundRequests.data?.length ? (
              fundRequests.data.map((req: any) => (
                <View key={req._id} style={styles.requestItem}>
                  <View style={styles.requestTop}>
                    <Text style={styles.requestAmount}>{money(req.amount)}</Text>
                    <StatusPill status={req.status} />
                  </View>
                  <Row
                    label="From"
                    value={
                      req.distributorId?.businessName ||
                      req.distributorId?.name ||
                      req.distributorId?.distributorId ||
                      '—'
                    }
                  />
                  <Row label="Mode" value={String(req.transactionMode || '').replace(/_/g, ' ')} />
                  <Row label="UTR" value={req.bankUtr} />
                  <Row label="Deposited" value={shortDate(req.depositDate)} />
                  <Row label="Requested" value={shortDate(req.createdAt)} last />

                  {String(req.status).toUpperCase() === 'PENDING' && (
                    <View style={styles.actions}>
                      <Input
                        placeholder="Remarks (optional)"
                        value={remarks[req._id] || ''}
                        onChangeText={(v) => setRemarks((r) => ({ ...r, [req._id]: v }))}
                        leftIcon="note-text-outline"
                      />
                      <View style={styles.actionRow}>
                        <Button
                          size="sm"
                          icon="check"
                          onPress={() => onDecide(req._id, 'APPROVED')}
                          loading={decide.pending}
                          style={styles.flex}
                        >
                          Approve
                        </Button>
                        <Button
                          size="sm"
                          variant="destructive"
                          icon="close"
                          onPress={() => onDecide(req._id, 'REJECTED')}
                          loading={decide.pending}
                          style={styles.flex}
                        >
                          Reject
                        </Button>
                      </View>
                    </View>
                  )}
                </View>
              ))
            ) : (
              <EmptyState icon="clipboard-check-outline" title="No fund requests" />
            )}
          </CardContent>
        </Card>
      )}

      {tab === 'distributors' && (
        <Card>
          <CardHeader>
            <CardTitle icon="account-group-outline">
              {`Distributors (${distributors.data?.length ?? 0})`}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <Button
              icon="account-plus-outline"
              onPress={() => setOnboarding(true)}
              style={{ marginBottom: space.md }}
              fullWidth
            >
              Onboard a distributor
            </Button>
            {distributors.loading ? <SkeletonRows count={3} /> : distributors.data?.length ? (
              distributors.data.map((dist: any, i: number) => (
                <Pressable
                  key={dist._id}
                  onPress={() => setSelectedDistributor(dist)}
                  accessibilityRole="button"
                  accessibilityLabel={`Open ${dist.businessName || dist.name}`}
                  style={({ pressed }) => [
                    styles.listItem,
                    i === distributors.data!.length - 1 && styles.listItemLast,
                    pressed && { opacity: 0.7 },
                  ]}
                >
                  <View style={styles.listInfo}>
                    <Text style={styles.listName} numberOfLines={1}>
                      {dist.businessName || dist.name}
                    </Text>
                    <Text style={styles.listMeta} numberOfLines={1}>
                      {dist.distributorId} · {dist.retailers?.length ?? 0} retailers
                    </Text>
                  </View>
                  <View style={styles.listRight}>
                    <Text style={styles.listAmount}>{money(dist.commissionsEarned)}</Text>
                    <StatusPill status={dist.isActive ? 'ACTIVE' : 'INACTIVE'} />
                  </View>
                  <MaterialCommunityIcons
                    name="chevron-right"
                    size={20}
                    color={colors.mutedForeground}
                  />
                </Pressable>
              ))
            ) : (
              <EmptyState
                icon="account-group-outline"
                title="No distributors yet"
                subtitle="Onboard a distributor to start building the network"
                action={{ label: 'Onboard a distributor', onPress: () => setOnboarding(true) }}
              />
            )}
          </CardContent>
        </Card>
      )}

      {tab === 'users' && <AdminUsersBoundary><UsersPanel /></AdminUsersBoundary>}
      {tab === 'signups' && <AdminSignupsPanel />}
      {tab === 'transactions' && <AdminTransactionsPanel />}
      {tab === 'activity' && <AdminActivityPanel />}
      {tab === 'support' && <AdminSupportPanel />}
      {tab === 'icchhamati' && <AdminIcchhamatiPanel />}
      {tab === 'profile' && <AdminProfilePanel />}

      {tab === 'notifications' && (
        <>
          <Card>
            <CardHeader>
              <CardTitle icon="bullhorn-outline">Publish an announcement</CardTitle>
            </CardHeader>
            <CardContent style={styles.form}>
              <Segmented
                options={NOTIFICATION_KINDS}
                value={announcement.kind}
                onChange={(kind) => setAnnouncement((prev) => ({ ...prev, kind }))}
              />
              <Input
                label="Title"
                value={announcement.title}
                onChangeText={(title) => setAnnouncement((prev) => ({ ...prev, title }))}
                maxLength={120}
                required
              />
              <Input
                label="Message"
                value={announcement.message}
                onChangeText={(message) => setAnnouncement((prev) => ({ ...prev, message }))}
                maxLength={1000}
                multiline
                numberOfLines={4}
                style={styles.textarea}
                required
              />
              {!!publish.error && <ErrorBanner message={publish.error} />}
              <Button
                onPress={async () => {
                  setNotice('');
                  const res = await publish.run();
                  if (res) {
                    setNotice(res.message || 'Announcement published.');
                    setAnnouncement({ title: '', message: '', kind: 'info' });
                    notifications.reload();
                  }
                }}
                loading={publish.pending}
                disabled={!announcement.title.trim() || !announcement.message.trim()}
                icon="send"
                fullWidth
              >
                Publish to everyone
              </Button>
              <Text style={styles.help}>
                Published announcements reach every retailer and distributor, in the header bell
                and the Home updates strip.
              </Text>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle icon="bell-outline">Active announcements</CardTitle>
            </CardHeader>
            <CardContent>
              {notifications.loading ? <SkeletonRows count={3} /> : notifications.data?.length ? (
                notifications.data.map((item: any) => (
                  <View key={item._id} style={styles.detailCard}>
                    <Row label="Title" value={item.title} />
                    <Row label="Message" value={item.message} />
                    <Row label="Published" value={dateTime(item.createdAt)} />
                    <Button
                      onPress={async () => {
                        const res = await archive.run(item._id);
                        if (res) notifications.reload();
                      }}
                      variant="outline"
                      size="sm"
                      icon="archive-outline"
                    >
                      Archive
                    </Button>
                  </View>
                ))
              ) : (
                <EmptyState
                  icon="bell-outline"
                  title="No active announcements"
                  subtitle="Anything you publish shows here until it is archived"
                />
              )}
              {!!archive.error && <ErrorBanner message={archive.error} />}
            </CardContent>
          </Card>
        </>
      )}

      <OnboardMemberSheet
        visible={onboarding}
        kind="distributor"
        onClose={() => setOnboarding(false)}
        onCreated={() => {
          distributors.reload();
        }}
      />

      <Sheet
        visible={!!selectedDistributor}
        onClose={() => setSelectedDistributor(null)}
        title={selectedDistributor?.businessName || selectedDistributor?.name || 'Distributor'}
        subtitle={selectedDistributor?.distributorId}
        icon="account-group-outline"
      >
        {!!selectedDistributor && (
          <View style={styles.detailCard}>
            <Row
              label="Status"
              value={<StatusPill status={selectedDistributor.isActive ? 'ACTIVE' : 'INACTIVE'} />}
            />
            <Row label="Distributor ID" value={selectedDistributor.distributorId} mono />
            <Row label="Owner" value={selectedDistributor.name} />
            <Row label="Email" value={selectedDistributor.email} />
            <Row label="Mobile" value={selectedDistributor.contactNumber} mono />
            <Row
              label="Address"
              value={
                [
                  selectedDistributor.address?.city,
                  selectedDistributor.address?.district,
                  selectedDistributor.address?.state,
                ]
                  .filter(Boolean)
                  .join(', ') || '—'
              }
            />
            <Row label="Aadhaar" value={selectedDistributor.aadhaarNumber || '—'} mono />
            <Row label="PAN" value={selectedDistributor.panNumber || '—'} mono />
            <Row label="Retailers" value={String(selectedDistributor.retailers?.length ?? 0)} />
            <Row label="Wallet" value={money(selectedDistributor.mainWalletBalance)} mono />
            <Row
              label="Commissions earned"
              value={money(selectedDistributor.commissionsEarned)}
              mono
            />
            <Row label="Joined" value={shortDate(selectedDistributor.createdAt)} last />
          </View>
        )}
      </Sheet>
    </Screen>
  );
};

const styles = themed((c) => ({
  menuTrigger: { minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.md, marginBottom: space.md, borderRadius: radius.lg, borderWidth: 1, borderColor: c.border, backgroundColor: c.card },
  menuTriggerIcon: { width: 40, height: 40, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', backgroundColor: c.surfaceAlt },
  menuEyebrow: { color: c.mutedForeground, fontSize: 10, fontWeight: '700', letterSpacing: 1 },
  menuCurrent: { marginTop: 2, color: c.foreground, fontSize: t.body, fontWeight: '700' },
  drawerRoot: { flex: 1, flexDirection: 'row' },
  drawerBackdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.58)' },
  drawer: { height: '100%', backgroundColor: c.popover, borderRightWidth: 1, borderColor: c.border, paddingHorizontal: space.md },
  drawerHeader: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingBottom: space.lg, borderBottomWidth: 1, borderBottomColor: c.border },
  drawerBrandIcon: { width: 42, height: 42, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', backgroundColor: c.accentSubtle },
  drawerTitle: { color: c.foreground, fontSize: t.bodyLg, fontWeight: '700' },
  drawerSubtitle: { color: c.mutedForeground, fontSize: t.caption, marginTop: 2 },
  drawerClose: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  drawerItems: { paddingTop: space.md, paddingBottom: space.lg, gap: 4 },
  drawerItem: { minHeight: 50, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.md, borderRadius: radius.md },
  drawerItemActive: { backgroundColor: c.accentSubtle },
  drawerItemLabel: { flex: 1, fontSize: t.body, fontWeight: '600', color: c.mutedForeground },
  drawerItemLabelActive: { color: c.primary },
  drawerActiveMark: { width: 7, height: 7, borderRadius: radius.pill, backgroundColor: c.primary },
  help: { fontSize: t.caption, color: c.mutedForeground, lineHeight: 18 },
  textarea: { minHeight: 90, textAlignVertical: 'top', paddingTop: space.sm },
  detailCard: {
    paddingHorizontal: space.lg,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.card,
  },
  form: { gap: space.lg },
  requestItem: { paddingVertical: space.md, borderBottomWidth: 1, borderBottomColor: c.border },
  requestTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: space.md,
    marginBottom: 2,
  },
  requestAmount: {
    fontSize: t.bodyLg,
    fontWeight: '700',
    color: c.foreground,
    fontVariant: ['tabular-nums'],
  },
  actions: { gap: space.md, marginTop: space.md },
  actionRow: { flexDirection: 'row', gap: space.sm },
  flex: { flex: 1 },
  listItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingVertical: space.md,
    borderBottomWidth: 1,
    borderBottomColor: c.border,
  },
  listItemLast: { borderBottomWidth: 0 },
  listInfo: { flex: 1, minWidth: 0, gap: 2 },
  listName: { fontSize: t.small, fontWeight: '600', color: c.foreground },
  listMeta: { fontSize: t.micro, color: c.mutedForeground },
  listRight: { alignItems: 'flex-end', gap: 4 },
  listAmount: {
    fontSize: t.small,
    fontWeight: '700',
    color: c.foreground,
    fontVariant: ['tabular-nums'],
  },
}));

export default AdminPortalScreen;
