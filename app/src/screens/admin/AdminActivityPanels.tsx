import React, { useState } from 'react';
import { Alert, Switch, Text, View } from 'react-native';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { EmptyState, ErrorBanner, Row, Segmented, SkeletonRows, StatusPill, money, dateTime } from '@/components/ui/Screen';
import { useAsync } from '@/hooks/useAsync';
import api from '@/services/api';
import { colors, space } from '@/theme/colors';
import { Sheet } from '@/components/ui/Sheet';
import { Image, Pressable } from 'react-native';
import { pickImage, type PickedFile } from '@/services/imagePicker';
import { AdminFilterButton, AdminFilterSheet } from './AdminFilterSheet';

const useAdminData = <T,>(url: string, params: Record<string, any>) => useAsync<T>(async () => {
  const res = await api.get(url, params);
  if (res?.success === false) throw new Error(res.message || 'Could not load data');
  return res?.data;
}, [url, JSON.stringify(params)], !!url);

const Pager: React.FC<{ page: number; lastPage: number; onPage: (page: number) => void }> = ({ page, lastPage, onPage }) => <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
  <Button size="sm" variant="outline" disabled={page <= 1} onPress={() => onPage(page - 1)} style={{ flex: 1 }}>Previous</Button>
  <Text style={{ color: colors.mutedForeground }}>{page} / {Math.max(1, lastPage)}</Text>
  <Button size="sm" variant="outline" disabled={page >= lastPage} onPress={() => onPage(page + 1)} style={{ flex: 1 }}>Next</Button>
</View>;

export const AdminTransactionsPanel: React.FC = () => {
  const [draft, setDraft] = useState({ q: '', type: '', status: '', from: '', to: '' });
  const [filters, setFilters] = useState(draft);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [page, setPage] = useState(1);
  const result = useAdminData<any>('/api/admin/console/transactions', { ...filters, page, limit: 25 });
  const types = ['AEPS', 'AADHAAR_PAY', 'MATM', 'DMT', 'RECHARGE', 'BBPS', 'PAN', 'TAX_FILING', 'FUND_REQUEST'];
  const activeCount = [filters.type, filters.status, filters.from, filters.to].filter(Boolean).length;
  return <Card>
    <CardHeader><CardTitle icon="swap-horizontal">Transactions</CardTitle></CardHeader>
    <CardContent style={{ gap: space.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}><View style={{ flex: 1 }}><Input value={draft.q} onChangeText={(q) => setDraft({ ...draft, q })} onSubmitEditing={() => { setFilters(draft); setPage(1); }} placeholder="Transaction ID, UTR, retailer name or ID" leftIcon="magnify" autoCapitalize="none" /></View><AdminFilterButton onPress={() => setFiltersOpen(true)} count={activeCount} /></View>
      {!!result.error && <ErrorBanner message={result.error} onRetry={result.reload} />}
      {result.loading ? <SkeletonRows count={4} /> : result.data ? <>
        <Row label="Matching" value={String(result.data.total ?? 0)} />
        <Row label="Volume" value={money(result.data.summary?.volume)} />
        <Row label="Success / failed" value={`${result.data.summary?.success ?? 0} / ${result.data.summary?.failed ?? 0}`} />
        <Row label="Admin earned" value={money(result.data.summary?.adminEarned)} last />
        {(result.data.rows ?? []).map((tx: any) => <View key={tx._id} style={{ paddingVertical: space.sm, borderBottomWidth: 1, borderBottomColor: colors.border }}>
          <Row label={String(tx.type || 'TXN').replace(/_/g, ' ')} value={money(tx.amount)} />
          <Row label={tx.userId?.businessName || tx.userId?.name || tx.userId?.retailerId || 'Retailer'} value={<StatusPill status={tx.status} />} />
          <Row label={tx.transactionId || tx.referenceId || 'Transaction'} value={dateTime(tx.createdAt)} last />
        </View>)}
        <View style={{ flexDirection: 'row', gap: space.sm }}>
          <Button variant="outline" disabled={page <= 1} onPress={() => setPage(page - 1)} style={{ flex: 1 }}>Previous</Button>
          <Button variant="outline" disabled={page * (result.data.limit || 25) >= result.data.total} onPress={() => setPage(page + 1)} style={{ flex: 1 }}>Next</Button>
        </View>
      </> : <EmptyState title="No transactions found" />}
    </CardContent>
    <AdminFilterSheet visible={filtersOpen} onClose={() => setFiltersOpen(false)} title="Filter transactions" onReset={() => { const cleared = { q: draft.q, type: '', status: '', from: '', to: '' }; setDraft(cleared); setFilters(cleared); setPage(1); setFiltersOpen(false); }} onApply={() => { setFilters(draft); setPage(1); setFiltersOpen(false); }}>
      <View style={{ gap: space.sm }}><Text style={{ color: colors.foreground, fontWeight: '700' }}>Service type</Text><Segmented options={[{ key: '', label: 'All types' }, ...types.map((key) => ({ key, label: key.replace(/_/g, ' ') }))]} value={draft.type} onChange={(type) => setDraft({ ...draft, type })} /></View>
      <View style={{ gap: space.sm }}><Text style={{ color: colors.foreground, fontWeight: '700' }}>Status</Text><Segmented options={[{ key: '', label: 'All' }, ...['SUCCESS', 'FAILED', 'PENDING'].map((key) => ({ key, label: key }))]} value={draft.status} onChange={(status) => setDraft({ ...draft, status })} /></View>
      <View style={{ flexDirection: 'row', gap: space.sm }}><Input label="From date" value={draft.from} onChangeText={(from) => setDraft({ ...draft, from })} placeholder="YYYY-MM-DD" style={{ flex: 1 }} /><Input label="To date" value={draft.to} onChangeText={(to) => setDraft({ ...draft, to })} placeholder="YYYY-MM-DD" style={{ flex: 1 }} /></View>
    </AdminFilterSheet>
  </Card>;
};

export const AdminSignupsPanel: React.FC = () => {
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('unpaid');
  const [filterStatus, setFilterStatus] = useState('unpaid');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [selected, setSelected] = useState<any>(null);
  const [confirmId, setConfirmId] = useState('');
  const [deleting, setDeleting] = useState(false);
  const signups = useAdminData<any>('/api/admin/console/users', { role: 'retailer', verification: status, q: query, sort: 'oldest', limit: 100 });
  return <Card>
    <CardHeader><CardTitle icon="account-clock-outline">Retailer signups</CardTitle></CardHeader>
    <CardContent style={{ gap: space.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}><View style={{ flex: 1 }}><Input value={q} onChangeText={setQ} onSubmitEditing={() => setQuery(q.trim())} placeholder="Search name, mobile or email" leftIcon="magnify" /></View><AdminFilterButton onPress={() => { setFilterStatus(status); setFiltersOpen(true); }} count={Number(status === 'rejected') + Number(!!query)} /></View>
      {!!signups.error && <ErrorBanner message={signups.error} onRetry={signups.reload} />}
      {signups.loading ? <SkeletonRows count={4} /> : signups.data?.rows?.length ? signups.data.rows.map((u: any) => <Pressable key={u._id} onPress={() => { setSelected(u); setConfirmId(''); }} style={{ paddingVertical: space.sm, borderBottomWidth: 1, borderBottomColor: colors.border }}>
        <Row label={u.name} value={<StatusPill status={u.signupFeePaidAt ? 'PENDING' : 'UNPAID'} />} />
        <Row label="Retailer ID" value={u.retailerId || 'Not assigned'} mono />
        <Row label="Mobile / email" value={[u.contactNumber, u.email].filter(Boolean).join(' · ')} />
        {status === 'rejected' && <Row label="Rejection reason" value={u.verificationNote || '—'} />}
        <Row label="Signup date" value={dateTime(u.createdAt)} last />
      </Pressable>) : <EmptyState icon="account-clock-outline" title={`No ${status} signups`} subtitle="Paid signups waiting for approval are listed in Users." />}
    </CardContent>
    <Sheet visible={!!selected} onClose={() => setSelected(null)} title={selected?.name || 'Retailer signup'} subtitle={selected?.retailerId} icon="account-clock-outline">
      {!!selected && <View style={{ gap: space.sm }}>
        <Row label="Business" value={selected.businessName || '—'} /><Row label="Mobile / email" value={`${selected.contactNumber || '—'} · ${selected.email || '—'}`} /><Row label="Signup fee" value={selected.signupFeePaidAt ? 'Paid' : 'Unpaid'} /><Row label="Status / reason" value={`${selected.verificationStatus || ''} · ${selected.verificationNote || '—'}`} /><Row label="Signed up" value={dateTime(selected.createdAt)} last />
        <Text style={{ color: colors.mutedForeground }}>Unpaid signups cannot be approved. To permanently delete this pending signup and let the user register again, type their retailer ID below.</Text>
        <Input label={`Type ${selected.retailerId} to confirm deletion`} value={confirmId} onChangeText={setConfirmId} autoCapitalize="characters" />
        <Button variant="destructive" icon="delete-outline" disabled={confirmId !== selected.retailerId || deleting} loading={deleting} onPress={async () => {
          setDeleting(true);
          try { const res = await api.delete(`/api/admin/console/retailers/${selected._id}`); if (res?.success === false) throw new Error(res.message || 'Could not delete signup'); setSelected(null); await signups.reload(); Alert.alert('Signup deleted', res.message || 'Signup and stored data deleted.'); }
          catch (err: any) { Alert.alert('Could not delete signup', err?.response?.data?.message || err?.message || 'Please try again.'); }
          finally { setDeleting(false); }
        }}>Delete pending signup</Button>
      </View>}
    </Sheet>
    <AdminFilterSheet visible={filtersOpen} onClose={() => setFiltersOpen(false)} title="Filter signups" onReset={() => { setQ(''); setQuery(''); setStatus('unpaid'); setFilterStatus('unpaid'); setFiltersOpen(false); }} onApply={() => { setStatus(filterStatus); setQuery(q.trim()); setFiltersOpen(false); }}>
      <View style={{ gap: space.sm }}><Text style={{ color: colors.foreground, fontWeight: '700' }}>Signup status</Text><Segmented options={[{ key: 'unpaid', label: 'Unpaid' }, { key: 'rejected', label: 'Rejected' }]} value={filterStatus} onChange={setFilterStatus} /></View>
    </AdminFilterSheet>
  </Card>;
};

export const AdminProfilePanel: React.FC = () => {
  const profile = useAdminData<any>('/api/admin/profile', {});
  const [form, setForm] = useState<any>(null);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [files, setFiles] = useState<{ profilePicture?: PickedFile; aadhaarPicture?: PickedFile; panPicture?: PickedFile }>({});
  React.useEffect(() => { if (profile.data && !form) setForm({ ...profile.data, address: { ...(profile.data.address || {}) } }); }, [profile.data]);
  const set = (key: string, value: any) => setForm((prev: any) => ({ ...prev, [key]: value }));
  const choose = (key: 'profilePicture' | 'aadhaarPicture' | 'panPicture') => Alert.alert('Choose an image', 'Select the source for this profile document.', [
    { text: 'Camera', onPress: async () => { const file = await pickImage('camera', key); if (file) setFiles((prev) => ({ ...prev, [key]: file })); } },
    { text: 'Photo library', onPress: async () => { const file = await pickImage('library', key); if (file) setFiles((prev) => ({ ...prev, [key]: file })); } },
    { text: 'Cancel', style: 'cancel' },
  ]);
  const save = async () => {
    setSaving(true);
    try {
      const res = await api.putForm('/api/admin/profile', { name: form.name, contactNumber: form.contactNumber, businessName: form.businessName, businessAddress: form.businessAddress, address: JSON.stringify(form.address || {}), aadhaarNumber: form.aadhaarNumber, panNumber: form.panNumber, hasGst: form.hasGst, gstNumber: form.gstNumber }, files);
      if (res?.success === false) throw new Error(res.message || 'Could not update admin profile');
      profile.setData(res.data || { ...form }); setEditing(false); setFiles({}); Alert.alert('Profile updated', res.message || 'Admin profile updated.');
    } catch (err: any) { Alert.alert('Could not update profile', err?.response?.data?.message || err?.message || 'Please try again.'); }
    finally { setSaving(false); }
  };
  if (profile.loading && !form) return <SkeletonRows count={5} />;
  if (!form) return <ErrorBanner message={profile.error || 'Could not load admin profile'} onRetry={profile.reload} />;
  return <Card><CardHeader><CardTitle icon="account-cog-outline">Admin profile</CardTitle></CardHeader><CardContent style={{ gap: space.md }}>
    {!!profile.error && <ErrorBanner message={profile.error} onRetry={profile.reload} />}
    <View style={{ alignItems: 'center', gap: space.sm }}>
      {form.profilePicture ? <Image source={{ uri: form.profilePicture }} style={{ width: 84, height: 84, borderRadius: 42 }} /> : <Text style={{ color: colors.foreground, fontSize: 28 }}>{form.name?.[0] || 'A'}</Text>}
      {editing && <Button size="sm" variant="outline" icon="camera-outline" onPress={() => choose('profilePicture')}>{files.profilePicture?.name || 'Change profile photo'}</Button>}
    </View>
    {editing ? <>
      <Input label="Full name" value={form.name || ''} onChangeText={(v) => set('name', v)} />
      <Input label="Contact number" value={form.contactNumber || ''} onChangeText={(v) => set('contactNumber', v.replace(/\D/g, '').slice(0, 10))} keyboardType="number-pad" maxLength={10} />
      <Input label="Business name" value={form.businessName || ''} onChangeText={(v) => set('businessName', v)} />
      <Input label="Business address" value={form.businessAddress || ''} onChangeText={(v) => set('businessAddress', v)} />
      <Input label="City" value={form.address?.city || ''} onChangeText={(v) => setForm((p: any) => ({ ...p, address: { ...p.address, city: v } }))} />
      <Input label="District" value={form.address?.district || ''} onChangeText={(v) => setForm((p: any) => ({ ...p, address: { ...p.address, district: v } }))} />
      <Input label="State" value={form.address?.state || ''} onChangeText={(v) => setForm((p: any) => ({ ...p, address: { ...p.address, state: v } }))} />
      <Input label="Aadhaar number" value={form.aadhaarNumber || ''} onChangeText={(v) => set('aadhaarNumber', v.replace(/\D/g, '').slice(0, 12))} keyboardType="number-pad" maxLength={12} />
      <Button size="sm" variant="outline" icon="file-image-outline" onPress={() => choose('aadhaarPicture')}>{files.aadhaarPicture?.name || 'Upload Aadhaar image'}</Button>
      <Input label="PAN number" value={form.panNumber || ''} onChangeText={(v) => set('panNumber', v.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10))} autoCapitalize="characters" maxLength={10} />
      <Button size="sm" variant="outline" icon="file-image-outline" onPress={() => choose('panPicture')}>{files.panPicture?.name || 'Upload PAN image'}</Button>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}><Text style={{ color: colors.foreground, flex: 1 }}>Business has GST registration</Text><Switch value={!!form.hasGst} onValueChange={(v) => set('hasGst', v)} /></View>
      {form.hasGst && <Input label="GST number" value={form.gstNumber || ''} onChangeText={(v) => set('gstNumber', v.toUpperCase())} autoCapitalize="characters" />}
      <Button icon="content-save-outline" loading={saving} onPress={save}>Save profile</Button>
      <Button variant="ghost" onPress={() => { setEditing(false); setForm({ ...profile.data, address: { ...(profile.data?.address || {}) } }); setFiles({}); }}>Cancel</Button>
    </> : <>
      <Row label="Admin ID" value={form.adminId || '—'} mono /><Row label="Email" value={form.email || '—'} /><Row label="Contact" value={form.contactNumber || '—'} mono /><Row label="Business" value={form.businessName || '—'} /><Row label="Business address" value={form.businessAddress || [form.address?.city, form.address?.district, form.address?.state].filter(Boolean).join(', ') || '—'} /><Row label="Aadhaar / PAN" value={`${form.aadhaarNumber || '—'} · ${form.panNumber || '—'}`} mono /><Row label="GST" value={form.hasGst ? form.gstNumber || 'Registered' : 'Not registered'} last />
      <Button variant="outline" icon="pencil-outline" onPress={() => setEditing(true)}>Edit admin profile</Button>
    </>}
  </CardContent></Card>;
};

export const AdminActivityPanel: React.FC = () => {
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [role, setRole] = useState('');
  const [action, setAction] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [draft, setDraft] = useState({ role, action, from, to });
  const activity = useAdminData<any>('/api/admin/console/activity', { q, role, action, from, to, page, limit: 30 });
  const activeCount = [role, action, from, to].filter(Boolean).length;
  return <Card>
    <CardHeader><CardTitle icon="history">Activity log</CardTitle></CardHeader>
    <CardContent style={{ gap: space.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}><View style={{ flex: 1 }}><Input value={q} onChangeText={(value) => { setQ(value); setPage(1); }} onSubmitEditing={() => setPage(1)} placeholder="Search actor, target or action" leftIcon="magnify" /></View><AdminFilterButton onPress={() => { setDraft({ role, action, from, to }); setFiltersOpen(true); }} count={activeCount} /></View>
      {!!activity.error && <ErrorBanner message={activity.error} onRetry={activity.reload} />}
      {activity.loading ? <SkeletonRows count={5} /> : activity.data?.rows?.length ? activity.data.rows.map((entry: any, i: number) => <View key={entry._id || i} style={{ paddingVertical: space.sm, borderBottomWidth: 1, borderBottomColor: colors.border }}>
        <Text style={{ color: colors.foreground, fontWeight: '600' }}>{entry.summary || entry.action || 'Activity'}</Text>
        <Text style={{ color: colors.mutedForeground, marginTop: 4 }}>{entry.actorName || entry.actor?.name || 'System'} · {dateTime(entry.createdAt)}</Text>
      </View>) : <EmptyState title="No activity found" />}
      {!!activity.data && <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}><Button size="sm" variant="outline" disabled={page <= 1} onPress={() => setPage(page - 1)} style={{ flex: 1 }}>Previous</Button><Text style={{ color: colors.mutedForeground }}>Page {page} · {activity.data.total} total</Text><Button size="sm" variant="outline" disabled={(page * (activity.data.limit || 30)) >= activity.data.total} onPress={() => setPage(page + 1)} style={{ flex: 1 }}>Next</Button></View>}
    </CardContent>
    <AdminFilterSheet visible={filtersOpen} onClose={() => setFiltersOpen(false)} title="Filter activity" onReset={() => { const cleared = { role: '', action: '', from: '', to: '' }; setDraft(cleared); setRole(''); setAction(''); setFrom(''); setTo(''); setPage(1); setFiltersOpen(false); }} onApply={() => { setRole(draft.role); setAction(draft.action); setFrom(draft.from); setTo(draft.to); setPage(1); setFiltersOpen(false); }}>
      <View style={{ gap: space.sm }}><Text style={{ color: colors.foreground, fontWeight: '700' }}>Event type</Text><Segmented options={[{ key: '', label: 'All events' }, { key: 'auth.login', label: 'Sign-ins' }, { key: 'user.*', label: 'Account status' }, { key: 'retailer.services', label: 'Service changes' }, { key: 'fund_request*', label: 'Fund requests' }]} value={draft.action} onChange={(action) => setDraft({ ...draft, action })} /></View>
      <View style={{ gap: space.sm }}><Text style={{ color: colors.foreground, fontWeight: '700' }}>Who</Text><Segmented options={[{ key: '', label: 'Anyone' }, { key: 'admin', label: 'Admins' }, { key: 'distributor', label: 'Distributors' }, { key: 'retailer', label: 'Retailers' }]} value={draft.role} onChange={(role) => setDraft({ ...draft, role })} /></View>
      <View style={{ flexDirection: 'row', gap: space.sm }}><Input label="From date" value={draft.from} onChangeText={(from) => setDraft({ ...draft, from })} placeholder="YYYY-MM-DD" style={{ flex: 1 }} /><Input label="To date" value={draft.to} onChangeText={(to) => setDraft({ ...draft, to })} placeholder="YYYY-MM-DD" style={{ flex: 1 }} /></View>
    </AdminFilterSheet>
  </Card>;
};

export const AdminSupportPanel: React.FC = () => {
  const [selected, setSelected] = useState<any>(null);
  const [message, setMessage] = useState('');
  const [refresh, setRefresh] = useState(0);
  const tickets = useAsync<any[]>(async () => {
    const res = await api.get('/api/support');
    if (res?.success === false) throw new Error(res.message || 'Could not load tickets');
    return res?.data ?? [];
  }, [refresh]);
  const reply = async () => {
    if (!selected || !message.trim()) return;
    try {
      const res = await api.post(`/api/support/${selected._id}/messages`, { message: message.trim() });
      if (res?.success === false) throw new Error(res.message || 'Could not send reply');
      setMessage(''); setSelected(res?.data || selected); setRefresh((n) => n + 1);
    } catch (err: any) { Alert.alert('Could not send reply', err?.response?.data?.message || err?.message || 'Please try again.'); }
  };
  const setStatus = async (status: string) => {
    try {
      const res = await api.patch(`/api/support/${selected._id}`, { status });
      if (res?.success === false) throw new Error(res.message || 'Could not update ticket');
      setSelected(res?.data || { ...selected, status }); setRefresh((n) => n + 1);
    } catch (err: any) { Alert.alert('Could not update ticket', err?.response?.data?.message || err?.message || 'Please try again.'); }
  };
  return <>
    <Card><CardHeader><CardTitle icon="headset">Customer support</CardTitle></CardHeader><CardContent style={{ gap: space.md }}>
      {!!tickets.error && <ErrorBanner message={tickets.error} onRetry={tickets.reload} />}
      {tickets.loading ? <SkeletonRows count={5} /> : tickets.data?.length ? tickets.data.map((ticket: any) => <View key={ticket._id} style={{ paddingVertical: space.sm, borderBottomWidth: 1, borderBottomColor: colors.border }}>
        <Button variant="ghost" onPress={() => setSelected(ticket)} fullWidth>
          {ticket.subject || 'Support request'} · {ticket.userId?.name || ticket.userId?.contactNumber || 'Customer'} · {ticket.status}
        </Button>
      </View>) : <EmptyState icon="headset" title="No support tickets" />}
    </CardContent></Card>
    <Sheet visible={!!selected} onClose={() => setSelected(null)} title={selected?.subject || 'Support ticket'} subtitle={`${selected?.userId?.name || 'Customer'} · ${selected?.status || ''}`} icon="headset">
      {!!selected && <View style={{ gap: space.md }}>
        {(selected.messages || []).map((m: any, i: number) => <View key={m._id || i} style={{ padding: space.md, borderRadius: 12, backgroundColor: colors.secondary }}>
          <Text style={{ color: colors.foreground, fontWeight: '600' }}>{m.senderName || m.senderRole || 'Customer'}</Text>
          <Text style={{ color: colors.foreground, marginTop: 4 }}>{m.message}</Text>
          <Text style={{ color: colors.mutedForeground, marginTop: 4 }}>{dateTime(m.createdAt)}</Text>
        </View>)}
        {['OPEN', 'IN_PROGRESS'].includes(String(selected.status).toUpperCase()) && <>
          <Input label="Reply" value={message} onChangeText={setMessage} multiline placeholder="Write a response" />
          <Button icon="send" disabled={!message.trim()} onPress={reply}>Send reply</Button>
        </>}
        <Segmented options={['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'].map((key) => ({ key, label: key.replace('_', ' ') }))} value={selected.status || 'OPEN'} onChange={setStatus} />
      </View>}
    </Sheet>
  </>;
};

export const AdminIcchhamatiPanel: React.FC = () => {
  const wallets = useAdminData<any[]>('/api/admin/icchhamati/wallets', {});
  const alerts = useAdminData<any>('/api/admin/icchhamati/alerts', {});
  const [values, setValues] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState<string | null>(null);
  const [view, setView] = useState('ledger');
  const [nonce, setNonce] = useState(0);
  const [transfer, setTransfer] = useState({ targetAccountId: '', amount: '', mpin: '', details: '' });
  const saveAlert = async (walletId: string) => {
    const threshold = Number(values[walletId] ?? alerts.data?.thresholds?.[walletId] ?? 0);
    setSaving(walletId);
    try {
      const res = await api.put('/api/admin/icchhamati/alerts', { walletId, threshold });
      if (res?.success === false) throw new Error(res.message || 'Could not save alert');
      alerts.setData(res.data);
    } catch (err: any) { Alert.alert('Could not save alert', err?.response?.data?.message || err?.message || 'Try again.'); }
    finally { setSaving(null); }
  };
  const primary = wallets.data?.find((w: any) => w.isPrimary);
  const targets = wallets.data?.filter((w: any) => !w.isPrimary && w.active) || [];
  const moveMoney = async () => {
    const targetAccountId = transfer.targetAccountId || String(targets[0]?.id || '');
    if (!primary || !targetAccountId || !(Number(transfer.amount) > 0) || !/^\d{4}$/.test(transfer.mpin)) return Alert.alert('Check transfer details', 'Choose a wallet, enter an amount and the 4-digit Icchhamati MPIN.');
    const target = targets.find((w: any) => String(w.id) === targetAccountId);
    Alert.alert('Confirm transfer', `Move ${money(Number(transfer.amount))} from ${primary.name} to ${target?.name}?`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Transfer', onPress: async () => {
        setSaving('transfer');
        try {
          const res = await api.post('/api/admin/icchhamati/self-transfer', { ...transfer, targetAccountId, amount: Number(transfer.amount) });
          if (res?.success === false) throw new Error(res.message || 'Transfer failed');
          Alert.alert('Transfer completed', res.message || 'Wallet transfer completed.');
          setTransfer({ targetAccountId: '', amount: '', mpin: '', details: '' });
          wallets.refresh(); setNonce((n) => n + 1);
        } catch (err: any) { Alert.alert('Transfer failed', err?.response?.data?.message || err?.message || 'Try again.'); }
        finally { setSaving(null); setTransfer((t) => ({ ...t, mpin: '' })); }
      } },
    ]);
  };
  return <Card>
    <CardHeader><CardTitle icon="wallet-outline">Icchhamati account</CardTitle></CardHeader>
    <CardContent style={{ gap: space.md }}>
      <Text style={{ color: colors.mutedForeground }}>Company float and low-balance alerts for the account retailers use for AEPS transactions.</Text>
      {!!wallets.error && <ErrorBanner message={wallets.error} onRetry={wallets.reload} />}
      {!!alerts.error && <ErrorBanner message={alerts.error} onRetry={alerts.reload} />}
      {wallets.loading ? <SkeletonRows count={3} /> : wallets.data?.length ? wallets.data.map((wallet: any) => {
        const id = String(wallet.id);
        const existing = alerts.data?.thresholds?.[id];
        return <View key={id} style={{ paddingVertical: space.sm, borderBottomWidth: 1, borderBottomColor: colors.border, gap: space.sm }}>
          <Row label={wallet.name} value={money(wallet.available)} />
          <Row label="Account / hold" value={`${wallet.number || '—'} · ${money(wallet.hold)}`} />
          <Input label="Alert below (₹)" value={values[id] ?? String(existing ?? '')} onChangeText={(value) => setValues((current) => ({ ...current, [id]: value.replace(/[^\d.]/g, '') }))} keyboardType="decimal-pad" placeholder="0 disables the alert" />
          <Button size="sm" icon="content-save-outline" loading={saving === id} onPress={() => saveAlert(id)}>Save balance alert</Button>
        </View>;
      }) : !wallets.loading ? <EmptyState title="No Icchhamati wallets" /> : null}
      {primary && targets.length > 0 && <View style={{ gap: space.sm, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: space.md }}>
        <Text style={{ color: colors.foreground, fontWeight: '700' }}>Move money between company wallets</Text>
        <Segmented options={targets.map((w: any) => ({ key: String(w.id), label: w.name }))} value={transfer.targetAccountId || String(targets[0]?.id || '')} onChange={(targetAccountId) => setTransfer((t) => ({ ...t, targetAccountId }))} />
        <Input label="Amount" value={transfer.amount} onChangeText={(amount) => setTransfer((t) => ({ ...t, amount: amount.replace(/[^\d.]/g, '') }))} keyboardType="decimal-pad" placeholder={`Available ${money(primary.available)}`} />
        <Input label="Icchhamati MPIN" value={transfer.mpin} onChangeText={(mpin) => setTransfer((t) => ({ ...t, mpin: mpin.replace(/\D/g, '').slice(0, 4) }))} keyboardType="number-pad" secureTextEntry maxLength={4} />
        <Input label="Note (optional)" value={transfer.details} onChangeText={(details) => setTransfer((t) => ({ ...t, details }))} />
        <Button icon="swap-horizontal" loading={saving === 'transfer'} onPress={moveMoney}>Transfer from primary wallet</Button>
      </View>}
      <Button variant="outline" icon="refresh" onPress={() => { wallets.refresh(); alerts.refresh(); }}>Refresh account</Button>
    </CardContent>
    <CardContent style={{ gap: space.md }}>
      <Segmented options={[
        { key: 'ledger', label: 'Ledger' }, { key: 'payouts', label: 'Payouts' }, { key: 'reconcile', label: 'Reconcile' },
        { key: 'status', label: 'Status check' }, { key: 'beneficiaries', label: 'Beneficiaries' }, { key: 'aeps', label: 'AEPS onboarding' }, { key: 'side', label: 'Side by side' },
      ]} value={view} onChange={setView} />
      {view === 'ledger' && <IcchLedger wallets={wallets.data || []} nonce={nonce} />}
      {view === 'payouts' && <IcchPayouts nonce={nonce} />}
      {view === 'reconcile' && <IcchReconcile nonce={nonce} />}
      {view === 'status' && <IcchStatus nonce={nonce} />}
      {view === 'beneficiaries' && <IcchBeneficiaries nonce={nonce} />}
      {view === 'aeps' && <IcchAepsOnboarding nonce={nonce} />}
      {view === 'side' && <IcchSideBySide nonce={nonce} />}
    </CardContent>
  </Card>;
};

const IcchLedger: React.FC<{ wallets: any[]; nonce: number }> = ({ wallets, nonce }) => {
  const [wallet, setWallet] = useState(''); const [page, setPage] = useState(1); const [from, setFrom] = useState(''); const [to, setTo] = useState(''); const [applied, setApplied] = useState({ from: '', to: '' }); const [selected, setSelected] = useState<any>(null); const [filtersOpen, setFiltersOpen] = useState(false); const [draftWallet, setDraftWallet] = useState(''); const [draftDates, setDraftDates] = useState({ from: '', to: '' });
  const walletId = wallet || String(wallets.find((w) => w.isPrimary)?.id || wallets[0]?.id || '');
  const ledger = useAdminData<any>(walletId ? `/api/admin/icchhamati/wallets/${walletId}/ledger` : '', { page, per_page: 25, date_from: applied.from, date_to: applied.to, nonce });
  const match = useAdminData<any>(selected?.ref ? '/api/admin/icchhamati/ledger-match' : '', selected?.ref ? { ref: selected.ref, label: selected.label, date: selected.date || '', amount: selected.amount, role: selected.role } : {});
  return <Card>
    <CardHeader action={<AdminFilterButton label="Filter" onPress={() => { setDraftWallet(walletId); setDraftDates({ from, to }); setFiltersOpen(true); }} count={Number(!!applied.from) + Number(!!applied.to) + Number(!!wallet && wallet !== String(wallets.find((w) => w.isPrimary)?.id || wallets[0]?.id || ''))} />}><CardTitle icon="book-open-outline">Wallet ledger · {ledger.data?.total ?? 0} entries</CardTitle></CardHeader><CardContent style={{ gap: space.sm }}>
      {!!ledger.error && <ErrorBanner message={ledger.error} onRetry={ledger.reload} />}
      {ledger.loading ? <SkeletonRows count={5} /> : ledger.data?.rows?.length ? ledger.data.rows.map((row: any) => <Button key={row.id} variant="ghost" onPress={() => setSelected(row)} fullWidth>
        {row.label} · {row.type === 'CR' ? '+' : '−'}{money(row.amount)} · Bal {money(row.balance)} · {row.date || ''}
      </Button>) : <EmptyState title="No ledger entries" />}
      <Pager page={page} lastPage={ledger.data?.lastPage || 1} onPage={setPage} />
    </CardContent>
    <AdminFilterSheet visible={filtersOpen} onClose={() => setFiltersOpen(false)} title="Filter wallet ledger" onReset={() => { setWallet(''); setFrom(''); setTo(''); setApplied({ from: '', to: '' }); setPage(1); setFiltersOpen(false); }} onApply={() => { setWallet(draftWallet); setFrom(draftDates.from); setTo(draftDates.to); setApplied(draftDates); setPage(1); setFiltersOpen(false); }}>
      {wallets.length > 1 && <View style={{ gap: space.sm }}><Text style={{ color: colors.foreground, fontWeight: '700' }}>Wallet</Text><Segmented options={wallets.map((w) => ({ key: String(w.id), label: w.name }))} value={draftWallet || walletId} onChange={setDraftWallet} /></View>}
      <View style={{ flexDirection: 'row', gap: space.sm }}><Input label="From date" value={draftDates.from} onChangeText={(from) => setDraftDates((d) => ({ ...d, from }))} placeholder="YYYY-MM-DD" style={{ flex: 1 }} /><Input label="To date" value={draftDates.to} onChangeText={(to) => setDraftDates((d) => ({ ...d, to }))} placeholder="YYYY-MM-DD" style={{ flex: 1 }} /></View>
    </AdminFilterSheet>
    <Sheet visible={!!selected} onClose={() => setSelected(null)} title={selected?.label || 'Ledger entry'} subtitle={selected?.ref || `Entry ${selected?.id}`} icon="receipt-text-outline">
      {!!selected && <View style={{ gap: space.sm }}>
        <Row label="Role / type" value={`${selected.role} · ${selected.type}`} /><Row label="Amount" value={money(selected.amount)} /><Row label="Balance before / after" value={`${money(selected.preBalance)} / ${money(selected.balance)}`} /><Row label="Date" value={selected.date || '—'} /><Row label="Details" value={selected.details || '—'} last />
        {selected.ref && (match.loading ? <SkeletonRows count={2} /> : match.error ? <ErrorBanner message={match.error} /> : match.data ? <><Text style={{ fontWeight: '700', color: colors.foreground }}>Matched Shahparpay transaction</Text><Row label="Retailer" value={match.data.retailer?.name || '—'} /><Row label="Service / status" value={`${match.data.type} · ${match.data.status}`} /><Row label="Transaction ID" value={match.data.transactionId} mono /><Row label="Amount" value={money(match.data.amount)} /></> : <Text style={{ color: colors.mutedForeground }}>No Shahparpay transaction matched this statement entry.</Text>)}
      </View>}
    </Sheet>
  </Card>;
};

const IcchPayouts: React.FC<{ nonce: number }> = ({ nonce }) => {
  const [page, setPage] = useState(1); const [search, setSearch] = useState(''); const [status, setStatus] = useState(''); const [from, setFrom] = useState(''); const [to, setTo] = useState(''); const [applied, setApplied] = useState({ search: '', status: '', from: '', to: '' }); const [filtersOpen, setFiltersOpen] = useState(false); const [draft, setDraft] = useState({ search: '', status: '', from: '', to: '' });
  const data = useAdminData<any>('/api/admin/icchhamati/payouts', { page, per_page: 25, search: applied.search, status: applied.status, date_from: applied.from, date_to: applied.to, nonce });
  return <Card><CardHeader action={<AdminFilterButton onPress={() => { setDraft({ search, status, from, to }); setFiltersOpen(true); }} count={[applied.status, applied.from, applied.to].filter(Boolean).length} />}><CardTitle icon="bank-transfer">Icchhamati payouts · {data.data?.total ?? 0}</CardTitle></CardHeader><CardContent style={{ gap: space.sm }}>
    {!!data.error && <ErrorBanner message={data.error} onRetry={data.reload} />}
    {data.loading ? <SkeletonRows count={4} /> : data.data?.rows?.length ? data.data.rows.map((p: any) => <View key={p.id} style={{ paddingVertical: space.sm, borderBottomWidth: 1, borderColor: colors.border }}><Row label={p.name || 'Beneficiary'} value={money(p.amount)} /><Row label="Bank account / IFSC" value={`${p.bankName || ''} · ${p.account || ''} · ${p.ifsc || ''}`} /><Row label="Mobile / UTR" value={`${p.mobile || ''} · ${p.utr || '—'}`} /><Row label="Status / reference" value={`${p.status} · ${p.transactionId}`} last /></View>) : <EmptyState title="No payouts match" />}
    <Pager page={page} lastPage={data.data?.lastPage || 1} onPage={setPage} />
  </CardContent>
  <AdminFilterSheet visible={filtersOpen} onClose={() => setFiltersOpen(false)} title="Filter payouts" onReset={() => { const cleared = { search: '', status: '', from: '', to: '' }; setDraft(cleared); setSearch(''); setStatus(''); setFrom(''); setTo(''); setApplied(cleared); setPage(1); setFiltersOpen(false); }} onApply={() => { setSearch(draft.search); setStatus(draft.status); setFrom(draft.from); setTo(draft.to); setApplied(draft); setPage(1); setFiltersOpen(false); }}>
    <Input value={draft.search} onChangeText={(search) => setDraft((v) => ({ ...v, search }))} placeholder="Name, account or UTR" leftIcon="magnify" />
    <View style={{ gap: space.sm }}><Text style={{ color: colors.foreground, fontWeight: '700' }}>Status</Text><Segmented options={[{ key: '', label: 'All' }, { key: 'success', label: 'Success' }, { key: 'pending', label: 'Pending' }, { key: 'failed', label: 'Failed' }]} value={draft.status} onChange={(status) => setDraft((v) => ({ ...v, status }))} /></View>
    <View style={{ flexDirection: 'row', gap: space.sm }}><Input label="From" value={draft.from} onChangeText={(from) => setDraft((v) => ({ ...v, from }))} placeholder="YYYY-MM-DD" style={{ flex: 1 }} /><Input label="To" value={draft.to} onChangeText={(to) => setDraft((v) => ({ ...v, to }))} placeholder="YYYY-MM-DD" style={{ flex: 1 }} /></View>
  </AdminFilterSheet>
  </Card>;
};

const IcchReconcile: React.FC<{ nonce: number }> = ({ nonce }) => {
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }); const [day, setDay] = useState(today); const [run, setRun] = useState('');
  const result = useAdminData<any>(run ? '/api/admin/icchhamati/reconcile' : '', run ? { date: run, nonce } : {});
  const d = result.data?.day === run ? result.data : null;
  return <Card><CardHeader><CardTitle icon="scale-balance">Reconcile Icchhamati with Shahparpay</CardTitle></CardHeader><CardContent style={{ gap: space.md }}>
    <Input label="IST date" value={day} onChangeText={setDay} placeholder="YYYY-MM-DD" /><Button icon="magnify" loading={result.loading} onPress={() => setRun(day)}>Run reconciliation</Button>
    {!!result.error && <ErrorBanner message={result.error} onRetry={result.reload} />}
    {d && <>
      <Row label="Provider entries / Shahparpay successful" value={`${d.principal} / ${d.ours}`} /><Row label="Matched / attention needed" value={`${d.matched} / ${d.issues?.length || 0}`} />
      <Text style={{ color: colors.foreground, fontWeight: '700' }}>Earnings split</Text>
      <Row label="Icchhamati commission / charges" value={`${money(d.earnings?.totals?.iccCommission)} / ${money(d.earnings?.totals?.iccCharges)}`} />
      <Row label="Retailer commission / admin kept" value={`${money(d.earnings?.totals?.retailerCommission)} / ${money(d.earnings?.kept)}`} />
      {d.issues?.map((issue: any, i: number) => <View key={i} style={{ paddingVertical: space.sm, borderBottomWidth: 1, borderColor: colors.border }}><Row label={issue.kind.replace(/_/g, ' ')} value={issue.entry?.label || issue.ours?.transactionId || 'Unmatched'} /><Row label="Provider / Shahparpay amount" value={`${issue.entry ? money(issue.entry.amount) : '—'} / ${issue.ours ? money(issue.ours.amount) : '—'}`} last /></View>)}
      <Text style={{ color: colors.foreground, fontWeight: '700' }}>Wallet movement</Text>
      {d.wallets?.map((w: any) => <Row key={w.id} label={w.name} value={`Opening ${w.opening === null ? '—' : money(w.opening)} · In ${money(w.credits)} · Out ${money(w.debits)} · Closing ${w.closing === null ? '—' : money(w.closing)}`} />)}
    </>}
  </CardContent></Card>;
};

const IcchStatus: React.FC<{ nonce: number }> = ({ nonce }) => {
  const [query, setQuery] = useState(''); const [asked, setAsked] = useState('');
  const data = useAdminData<any>(asked ? '/api/admin/icchhamati/status' : '', asked ? { q: asked, nonce } : {});
  return <Card><CardHeader><CardTitle icon="magnify">Check transaction status at Icchhamati</CardTitle></CardHeader><CardContent style={{ gap: space.md }}>
    <Input value={query} onChangeText={setQuery} placeholder="Shahparpay transaction ID, RRN, UTR or provider order ID" /><Button icon="magnify" loading={data.loading} disabled={!query.trim()} onPress={() => setAsked(query.trim())}>Check status</Button>
    {!!data.error && <ErrorBanner message={data.error} onRetry={data.reload} />}
    {data.data && <><Row label="Verdict" value={data.data.verdict} /><Row label="Shahparpay" value={`${data.data.ours?.type} · ${data.data.ours?.status} · ${money(data.data.ours?.amount)}`} /><Row label="Provider" value={`${data.data.provider?.source} · ${data.data.provider?.status}`} /><Row label="Message / UTR" value={`${data.data.provider?.message || '—'} · ${data.data.provider?.utr || '—'}`} />{data.data.statement?.map((s: any) => <Row key={s.id} label={`${s.label} · ${s.role} · ${s.wallet}`} value={`${s.type === 'CR' ? '+' : '−'}${money(s.amount)} · ${s.date}`} />)}</>}
  </CardContent></Card>;
};

const IcchBeneficiaries: React.FC<{ nonce: number }> = ({ nonce }) => {
  const [page, setPage] = useState(1); const data = useAdminData<any>('/api/admin/icchhamati/beneficiaries', { page, nonce });
  return <Card><CardHeader><CardTitle icon="account-multiple-outline">Icchhamati beneficiaries · {data.data?.total ?? 0}</CardTitle></CardHeader><CardContent style={{ gap: space.sm }}>
    {!!data.error && <ErrorBanner message={data.error} onRetry={data.reload} />}
    {data.loading ? <SkeletonRows count={5} /> : data.data?.rows?.length ? data.data.rows.map((b: any) => <View key={b.id} style={{ paddingVertical: space.sm, borderBottomWidth: 1, borderColor: colors.border }}><Row label={b.name || 'Beneficiary'} value={b.bank || '—'} /><Row label="Mobile / account" value={`${b.mobile || '—'} · ${b.account || '—'} · ${b.ifsc || ''}`} /><Row label="Verified / payments" value={`${b.verified ? 'Yes' : 'No'} · ${b.payments}`} /><Row label="Last paid / added" value={`${b.lastPaidAt || '—'} · ${b.createdAt || '—'}`} last /></View>) : <EmptyState title="No beneficiaries" />}
    <Pager page={page} lastPage={data.data?.lastPage || 1} onPage={setPage} />
  </CardContent></Card>;
};

const IcchAepsOnboarding: React.FC<{ nonce: number }> = ({ nonce }) => {
  const data = useAdminData<any>('/api/admin/icchhamati/aeps-onboarding', { nonce });
  const [step, setStep] = useState('');
  return <Card><CardHeader><CardTitle icon="fingerprint">Retailer Icchhamati AEPS onboarding</CardTitle></CardHeader><CardContent style={{ gap: space.sm }}>
    {!!data.error && <ErrorBanner message={data.error} onRetry={data.reload} />}
    {data.loading ? <SkeletonRows count={5} /> : data.data && <><Row label="AEPS ready / total active" value={`${data.data.done} / ${data.data.total}`} />{data.data.steps?.filter((s: any) => !['twofa','ready'].includes(s.step)).map((s: any) => <Button key={s.step} variant={step === s.step ? 'default' : 'outline'} onPress={() => setStep(step === s.step ? '' : s.step)} fullWidth>{s.step.replace(/_/g, ' ')} · {s.count} retailers</Button>)}{data.data.retailers?.filter((r: any) => !step || r.step === step).map((r: any) => <View key={r.id} style={{ paddingVertical: space.sm, borderBottomWidth: 1, borderColor: colors.border }}><Row label={r.name} value={r.retailerId || r.businessName} /><Row label="Step / distributor" value={`${r.step} · ${r.distributor || 'Direct'}`} /><Row label="Step since" value={r.stepAt || r.joinedAt} last /></View>)}</>}
  </CardContent></Card>;
};

const IcchSideBySide: React.FC<{ nonce: number }> = ({ nonce }) => {
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }); const [day, setDay] = useState(today); const [run, setRun] = useState(today);
  const data = useAdminData<any>(run ? '/api/admin/icchhamati/side-by-side' : '', run ? { date: run, nonce } : {});
  return <Card><CardHeader><CardTitle icon="compare-horizontal">Icchhamati and Shahparpay side by side</CardTitle></CardHeader><CardContent style={{ gap: space.md }}>
    <Input label="IST date" value={day} onChangeText={setDay} placeholder="YYYY-MM-DD" /><Button icon="refresh" loading={data.loading} onPress={() => setRun(day)}>Load day</Button>
    {!!data.error && <ErrorBanner message={data.error} onRetry={data.reload} />}
    {data.data?.rows?.length ? data.data.rows.map((r: any, i: number) => <View key={r.entries?.[0]?.id || r.ours?.id || i} style={{ gap: 4, paddingVertical: space.sm, borderBottomWidth: 1, borderColor: colors.border }}>
      {r.entries?.map((entry: any) => <Row key={entry.id} label={`Icchhamati · ${entry.label} · ${entry.role}`} value={`${entry.type === 'CR' ? '+' : '−'}${money(entry.amount)} · ${entry.wallet}`} />)}
      {r.ours ? <Row label={`Shahparpay · ${r.ours.type} · ${r.ours.status} · ${r.ours.retailer?.name || ''}`} value={money(r.ours.amount)} last /> : <Text style={{ color: colors.warning }}>No matching Shahparpay transaction</Text>}
    </View>) : data.data ? <EmptyState title="No entries on either side for this date" /> : null}
  </CardContent></Card>;
};
