import React, { useEffect, useRef, useState } from 'react';
import { View, Text, Pressable, ScrollView, Switch, Linking, Platform, Alert, Image } from 'react-native';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { colors, themed, radius, space, type as t } from '../../theme/colors';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { EmptyState, ErrorBanner, Row, Segmented, SkeletonRows, StatusPill, SuccessBanner, dateTime, money } from '@/components/ui/Screen';
import { useAsync, useAction } from '@/hooks/useAsync';
import { useInterval, useDebounce } from '@/hooks';
import { useAuth } from '@/context/AuthContext';
import { Sheet } from '@/components/ui/Sheet';
import { AdminFilterButton, AdminFilterSheet } from './AdminFilterSheet';
import { labelFor } from '@/screens/transactionText';
import api from '@/services/api';

/**
 * The web admin's Overview, Visitors and Server pages (frontend/src/components/admin/
 * AdminOverview.tsx, SiteAnalytics.tsx, ServerConsole.tsx) for the app, on the same
 * /api/admin/console and /api/admin/system endpoints.
 */

const RANGES = [
  { key: '7', label: '7 days' },
  { key: '30', label: '30 days' },
  { key: '90', label: '90 days' },
];

const num = (n: number) => (Number(n) || 0).toLocaleString('en-IN');
const inr = (n: number) =>
  `₹${(Number(n) || 0).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
/** ₹1.2L / ₹3.4Cr, as the web's inrShort. */
const inrShort = (n: number) => {
  const v = Number(n) || 0;
  if (Math.abs(v) >= 1e7) return `₹${(v / 1e7).toFixed(2)}Cr`;
  if (Math.abs(v) >= 1e5) return `₹${(v / 1e5).toFixed(2)}L`;
  if (Math.abs(v) >= 1e3) return `₹${(v / 1e3).toFixed(1)}K`;
  return inr(v);
};
/** Percent change against the previous period; null when there is nothing to compare. */
const delta = (cur: number, prev: number) => (prev > 0 ? Math.round(((cur - prev) / prev) * 100) : null);
const dayLabel = (date: string) =>
  new Date(`${date}T00:00:00+05:30`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
const failure = (err: any, fallback: string) => err?.response?.data?.message || err?.message || fallback;

/** GET that throws the server's message, so useAsync shows it. */
const fetchData = async (url: string, params?: Record<string, any>) => {
  try {
    const res = await api.get(url, params);
    if (res && res.success === false) throw new Error(res.message);
    return res?.data;
  } catch (err) {
    throw new Error(failure(err, 'Could not load this.'));
  }
};

// ---------------------------------------------------------------- shared bits

const Delta: React.FC<{ value: number | null }> = ({ value }) =>
  value === null ? null : (
    <Text style={[styles.delta, { color: value >= 0 ? colors.success : colors.destructive }]}>
      {value >= 0 ? '▲' : '▼'} {Math.abs(value)}%
    </Text>
  );

const Tiles: React.FC<{ items: { label: string; value: string; hint?: string; change?: number | null; dot?: boolean | null; meter?: [number, number] }[] }> = ({ items }) => (
  <View style={styles.tiles}>
    {items.map((it) => (
      <View key={it.label} style={styles.tile}>
        <View style={styles.tileHead}>
          {it.dot !== undefined && it.dot !== null && (
            <View style={[styles.dot, { backgroundColor: it.dot ? colors.success : colors.destructive }]} />
          )}
          <Text style={styles.tileLabel} numberOfLines={1}>{it.label}</Text>
        </View>
        <Text style={styles.tileValue} numberOfLines={1} adjustsFontSizeToFit>{it.value}</Text>
        <View style={styles.tileFoot}>
          {it.change !== undefined && <Delta value={it.change} />}
          {!!it.hint && <Text style={styles.hint} numberOfLines={1}>{it.hint}</Text>}
        </View>
        {it.meter && <Meter used={it.meter[0]} total={it.meter[1]} />}
      </View>
    ))}
  </View>
);

const Meter: React.FC<{ used: number; total: number }> = ({ used, total }) => {
  const pct = total > 0 ? Math.min(100, (used / total) * 100) : 0;
  const tone = pct > 85 ? colors.destructive : pct > 70 ? colors.warning : colors.success;
  return (
    <View style={styles.meterTrack}>
      <View style={[styles.meterFill, { width: `${pct}%`, backgroundColor: tone }]} />
    </View>
  );
};

const ShareBar: React.FC<{ value: number; max: number }> = ({ value, max }) => (
  <View style={styles.meterTrack}>
    <View style={[styles.meterFill, { width: `${max > 0 ? Math.max(2, (value / max) * 100) : 0}%`, backgroundColor: colors.foreground }]} />
  </View>
);

/** Daily bars; tap one to read its day. */
const Bars: React.FC<{ points: { date: string; value: number; caption: string }[] }> = ({ points }) => {
  const [picked, setPicked] = useState<number | null>(null);
  if (!points.length) return <Text style={styles.hint}>No data in this range.</Text>;
  const max = Math.max(...points.map((p) => p.value), 1);
  const shown = picked ?? points.length - 1;
  return (
    <View>
      <Text style={styles.barCaption}>
        {dayLabel(points[shown].date)} · {points[shown].caption}
      </Text>
      <View style={styles.bars}>
        {points.map((p, i) => (
          <Pressable key={p.date} style={styles.barSlot} onPress={() => setPicked(i)} hitSlop={4}>
            <View
              style={[
                styles.bar,
                { height: `${Math.max(2, (p.value / max) * 100)}%`, opacity: i === shown ? 1 : 0.3 },
              ]}
            />
          </Pressable>
        ))}
      </View>
      <View style={styles.barAxis}>
        <Text style={styles.hint}>{dayLabel(points[0].date)}</Text>
        <Text style={styles.hint}>{dayLabel(points[points.length - 1].date)}</Text>
      </View>
    </View>
  );
};

const Section: React.FC<{ title: string; note?: string; right?: React.ReactNode; children: React.ReactNode }> = ({ title, note, right, children }) => (
  <View style={styles.card}>
    <View style={styles.sectionHead}>
      <View style={{ flex: 1 }}>
        <Text style={styles.sectionTitle}>{title}</Text>
        {!!note && <Text style={styles.hint}>{note}</Text>}
      </View>
      {right}
    </View>
    {children}
  </View>
);

const TopList: React.FC<{ title: string; rows: { key: string; label: string; sub?: string; value: number; display: string }[]; empty: string }> = ({ title, rows, empty }) => {
  const max = Math.max(...rows.map((r) => r.value), 0);
  return (
    <Section title={title}>
      {rows.length === 0 ? (
        <Text style={styles.hint}>{empty}</Text>
      ) : (
        rows.map((r) => (
          <View key={r.key} style={styles.listRow}>
            <View style={styles.listHead}>
              <Text style={styles.listLabel} numberOfLines={1}>{r.label}</Text>
              <Text style={styles.listValue}>{r.display}</Text>
            </View>
            {!!r.sub && <Text style={styles.hint} numberOfLines={1}>{r.sub}</Text>}
            <ShareBar value={r.value} max={max} />
          </View>
        ))
      )}
    </Section>
  );
};

/** Pick a reason; the backend emails the matching template (web: UserDetail NoticeEmail). */
const NoticeSheet: React.FC<{ role: string; user: any; onClose: () => void }> = ({ role, user, onClose }) => {
  const reasons = useAsync<any[]>(() => fetchData('/api/admin/console/notice-reasons'), []);
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const picked = reasons.data?.find((r) => r.key === reason);
  const [sent, setSent] = useState('');
  const send = useAction(async () => {
    let res: any;
    try {
      res = await api.post(`/api/admin/console/users/${role}/${user._id}/notice`, { reason, note });
    } catch (err) {
      throw new Error(failure(err, 'Could not send the email'));
    }
    if (!res?.success) throw new Error(res?.message || 'Could not send the email');
    setSent(res.message || 'Email sent');
    return true;
  });

  return (
    <Sheet visible onClose={onClose} title={`Email ${user.name}`} subtitle={user.email}>
      <View style={{ gap: space.md }}>
        {sent ? (
          <>
            <SuccessBanner message={sent} />
            <Button onPress={onClose} fullWidth>Done</Button>
          </>
        ) : (
          <>
            {reasons.loading ? <SkeletonRows count={3} /> : (
              <View style={usersStyles.chips}>
                {(reasons.data ?? []).map((r) => (
                  <Pressable key={r.key} onPress={() => setReason(r.key)} accessibilityRole="button" style={[usersStyles.chip, reason === r.key && usersStyles.chipOn]}>
                    <Text style={[usersStyles.chipText, reason === r.key && usersStyles.chipTextOn]}>{r.label}</Text>
                  </Pressable>
                ))}
              </View>
            )}
            {!!picked && (
              <View style={usersStyles.preview}>
                <Text style={usersStyles.name}>{picked.subject}</Text>
                <Text style={usersStyles.meta}>{picked.body}</Text>
              </View>
            )}
            <Input label="Note (optional)" value={note} onChangeText={setNote} maxLength={500} multiline placeholder="e.g. which document is missing" />
            {!!send.error && <ErrorBanner message={send.error} />}
            <Button icon="email-send-outline" onPress={() => send.run()} loading={send.pending} disabled={!reason} fullWidth>
              Send email
            </Button>
          </>
        )}
      </View>
    </Sheet>
  );
};

// ---------------------------------------------------------------- Overview

type Money = { volume: number; count: number; adminEarned: number; distributorEarned: number; retailerEarned: number };

/** The web admin Overview: KPIs, what needs attention, trend, wallets, service mix and leaders. */
export const OverviewPanel: React.FC = () => {
  const [days, setDays] = useState('30');
  const [rangeOpen, setRangeOpen] = useState(false);
  const [draftDays, setDraftDays] = useState(days);
  const [metric, setMetric] = useState<'volume' | 'count' | 'adminEarned'>('volume');
  const overview = useAsync<any>(() => fetchData('/api/admin/console/overview', { days }), [days]);
  const d = overview.data;
  const failed = d?.statuses?.FAILED?.count || 0;

  const services: (Money & { type: string })[] = d?.byService ?? [];
  const serviceMax = Math.max(...services.map((s) => s.volume), 0);

  return (
    <>
      <View style={{ alignItems: 'flex-end' }}><AdminFilterButton label={`${days} days`} onPress={() => { setDraftDays(days); setRangeOpen(true); }} count={days === '30' ? 0 : 1} /></View>
      {!!overview.error && <ErrorBanner message={overview.error} onRetry={overview.reload} />}
      {overview.loading && !d ? (
        <SkeletonRows count={6} />
      ) : d ? (
        <>
          <Tiles
            items={[
              { label: 'Transaction volume', value: inrShort(d.totals.volume), change: delta(d.totals.volume, d.previous.volume), hint: `${num(d.totals.count)} successful` },
              { label: 'Platform earnings', value: inr(d.totals.adminEarned), change: delta(d.totals.adminEarned, d.previous.adminEarned), hint: 'Admin commission' },
              { label: 'Success rate', value: d.successRate === null ? '—' : `${d.successRate}%`, hint: `${num(failed)} failed` },
              { label: 'Active retailers', value: `${d.totals.activeRetailers}/${d.users.retailers}`, hint: 'Transacted in range' },
            ]}
          />

          <Section title="Daily trend">
            <Segmented
              options={[
                { key: 'volume', label: 'Volume' },
                { key: 'count', label: 'Txns' },
                { key: 'adminEarned', label: 'Earnings' },
              ]}
              value={metric}
              onChange={(k) => setMetric(k as typeof metric)}
            />
            <Bars
              points={(d.trend ?? []).map((p: any) => ({
                date: p.date,
                value: p[metric],
                caption: metric === 'count' ? `${num(p.count)} txns` : inr(p[metric]),
              }))}
            />
          </Section>

          <Tiles
            items={[
              { label: 'Retailers', value: num(d.users.retailers), hint: `+${d.users.newRetailers} new` },
              { label: 'Distributors', value: num(d.users.distributors), hint: `+${d.users.newDistributors} new` },
              { label: 'Admin wallet', value: inrShort(d.wallets.adminBalance), hint: 'Your balance' },
              { label: 'Utility float', value: inrShort(d.wallets.mainFloat), hint: 'All users' },
              { label: 'Trade float', value: inrShort(d.wallets.aepsFloat), hint: 'All users' },
              { label: 'Paid to network', value: inrShort(d.totals.distributorEarned + d.totals.retailerEarned), hint: `Last ${days} days` },
            ]}
          />

          <Section title="Service mix">
            {services.length === 0 ? (
              <Text style={styles.hint}>No transactions in this range.</Text>
            ) : (
              services.slice(0, 8).map((s) => (
                <View key={s.type} style={styles.listRow}>
                  <View style={styles.listHead}>
                    <Text style={styles.listLabel} numberOfLines={1}>{labelFor(s.type)}</Text>
                    <Text style={styles.listValue}>{inrShort(s.volume)}</Text>
                  </View>
                  <ShareBar value={s.volume} max={serviceMax} />
                  <Text style={styles.hint}>{num(s.count)} txns · {inr(s.adminEarned)} earned</Text>
                </View>
              ))
            )}
          </Section>

          <TopList
            title="Top distributors"
            empty="No activity in this range."
            rows={(d.topDistributors ?? []).map((r: any) => ({ key: r._id, label: r.name, sub: `${r.distributorId} · ${r.activeRetailers} active retailers`, value: r.volume, display: inrShort(r.volume) }))}
          />
          <TopList
            title="Top retailers"
            empty="No activity in this range."
            rows={(d.topRetailers ?? []).map((r: any) => ({ key: r._id, label: r.name, sub: `${r.retailerId} · ${r.count} txns`, value: r.volume, display: inrShort(r.volume) }))}
          />
        </>
      ) : null}
      <AdminFilterSheet visible={rangeOpen} onClose={() => setRangeOpen(false)} title="Overview period" onReset={() => { setDays('30'); setDraftDays('30'); setRangeOpen(false); }} onApply={() => { setDays(draftDays); setRangeOpen(false); }}>
        <View style={{ gap: space.sm }}><Text style={{ color: colors.foreground, fontWeight: '700' }}>Show data for</Text><Segmented options={RANGES} value={draftDays} onChange={setDraftDays} /></View>
      </AdminFilterSheet>
    </>
  );
};

// ---------------------------------------------------------------- Visitors

const COUNTRY = typeof Intl !== 'undefined' && typeof (Intl as any).DisplayNames === 'function'
  ? new (Intl as any).DisplayNames(['en'], { type: 'region' })
  : null;
const countryName = (code: string) => {
  try {
    return COUNTRY?.of(code) || code;
  } catch {
    return code;
  }
};

/** Who visits shahparpay.in and the portal. Bots and admin pages are left out. */
export const VisitorsPanel: React.FC = () => {
  const [days, setDays] = useState('30');
  const [rangeOpen, setRangeOpen] = useState(false);
  const [draftDays, setDraftDays] = useState(days);
  const analytics = useAsync<any>(() => fetchData('/api/admin/system/analytics', { days }), [days]);
  const d = analytics.data;
  const list = (rows: { key: string; count: number }[] = [], label = (k: string) => k) =>
    rows.map((r) => ({ key: r.key, label: label(r.key), value: r.count, display: num(r.count) }));

  return (
    <>
      <View style={{ alignItems: 'flex-end' }}><AdminFilterButton label={`${days} days`} onPress={() => { setDraftDays(days); setRangeOpen(true); }} count={days === '30' ? 0 : 1} /></View>
      <Text style={styles.hint}>Who visits shahparpay.in and the portal. Bots and admin pages are left out.</Text>
      {!!analytics.error && <ErrorBanner message={analytics.error} onRetry={analytics.reload} />}
      {analytics.loading && !d ? (
        <SkeletonRows count={6} />
      ) : d ? (
        <>
          <Tiles
            items={[
              { label: 'Unique visitors', value: num(d.totals.visitors), change: delta(d.totals.visitors, d.previous.visitors) },
              { label: 'Page views', value: num(d.totals.views), change: delta(d.totals.views, d.previous.views) },
              { label: 'Visitors today', value: num(d.today.visitors) },
              { label: 'On the site now', value: num(d.liveNow), dot: true },
            ]}
          />
          <Section title="Daily visitors">
            <Bars points={(d.trend ?? []).map((p: any) => ({ date: p.date, value: p.visitors, caption: `${num(p.visitors)} visitors · ${num(p.views)} views` }))} />
          </Section>
          <TopList title="Top pages" rows={list(d.pages)} empty="No page views yet." />
          <TopList title="Where they come from" rows={list(d.referrers)} empty="Everyone came directly so far." />
          <TopList title="Devices" rows={list(d.devices, (k) => k[0].toUpperCase() + k.slice(1))} empty="No data yet." />
          <TopList title="Countries" rows={list(d.countries, countryName)} empty="No data yet." />
        </>
      ) : null}
      <AdminFilterSheet visible={rangeOpen} onClose={() => setRangeOpen(false)} title="Visitor period" onReset={() => { setDays('30'); setDraftDays('30'); setRangeOpen(false); }} onApply={() => { setDays(draftDays); setRangeOpen(false); }}>
        <View style={{ gap: space.sm }}><Text style={{ color: colors.foreground, fontWeight: '700' }}>Show data for</Text><Segmented options={RANGES} value={draftDays} onChange={setDraftDays} /></View>
      </AdminFilterSheet>
    </>
  );
};

// ---------------------------------------------------------------- Server

const gb = (b: number) => `${(b / 1024 ** 3).toFixed(1)} GB`;
const mb = (b: number) => `${Math.round(b / 1024 ** 2)} MB`;
const duration = (sec: number) => {
  const dd = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return dd ? `${dd}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`;
};
const ago = (iso: string) => {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
};

/** Restart and deploy ask for an emailed code first: a stolen session alone cannot take the server down. */
const ConfirmAction: React.FC<{ action: 'restart' | 'deploy'; onDone: (message: string) => void; onCancel: () => void }> = ({ action, onDone, onCancel }) => {
  const [sent, setSent] = useState(false);
  const [otp, setOtp] = useState('');
  const send = useAction(async () => {
    try {
      const res = await api.post('/api/admin/system/otp');
      if (!res?.success) throw new Error(res?.message);
      setSent(true);
      return res;
    } catch (err) {
      throw new Error(failure(err, 'Could not send the code.'));
    }
  });
  const confirm = useAction(async () => {
    try {
      const res = await api.post(`/api/admin/system/${action}`, { otp });
      if (!res?.success) throw new Error(res?.message);
      onDone(res.message || 'Done.');
      return res;
    } catch (err) {
      throw new Error(failure(err, 'Failed.'));
    }
  });
  return (
    <View style={styles.confirm}>
      <Text style={styles.sectionTitle}>{action === 'restart' ? 'Restart the backend server?' : 'Deploy the latest code on main?'}</Text>
      <Text style={styles.hint}>
        {action === 'restart'
          ? 'The portal and app stop answering for about 10 seconds. Transactions in progress may fail.'
          : 'Takes 2–3 minutes. The server restarts once at the end.'}
      </Text>
      {!!(send.error || confirm.error) && <ErrorBanner message={(send.error || confirm.error)!} />}
      {sent ? (
        <>
          <Input label="6-digit code" value={otp} onChangeText={(v) => setOtp(v.replace(/\D/g, '').slice(0, 6))} keyboardType="number-pad" maxLength={6} placeholder="Code from your email" />
          <Button onPress={() => confirm.run()} loading={confirm.pending} disabled={otp.length !== 6} fullWidth>Confirm</Button>
        </>
      ) : (
        <Button onPress={() => send.run()} loading={send.pending} fullWidth>Email me a code</Button>
      )}
      <Button variant="ghost" onPress={onCancel} fullWidth>Cancel</Button>
    </View>
  );
};

type LogLine = { seq: number; at: number; level: 'log' | 'warn' | 'error'; line: string };

const LiveLogs: React.FC = () => {
  const [lines, setLines] = useState<LogLine[]>([]);
  const [paused, setPaused] = useState(false);
  const [errorsOnly, setErrorsOnly] = useState(false);
  const since = useRef(0);
  const box = useRef<ScrollView>(null);
  const busy = useRef(false);

  const poll = async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      const res = await api.get('/api/admin/system/logs', { since: since.current });
      const fresh: LogLine[] = res?.data?.lines || [];
      if (fresh.length) {
        // A restart starts the counter again: lines below what we have mean a fresh process.
        const restarted = fresh[0].seq <= since.current;
        since.current = fresh[fresh.length - 1].seq;
        setLines((prev) => (restarted ? fresh : [...prev, ...fresh]).slice(-500));
      }
    } catch {
      // The next poll tries again.
    } finally {
      busy.current = false;
    }
  };
  useEffect(() => {
    poll();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useInterval(poll, paused ? null : 3000);

  const shown = errorsOnly ? lines.filter((l) => l.level !== 'log') : lines;
  return (
    <Section
      title="Live logs"
      note="Server console since the last restart. Refreshes every 3 seconds."
      right={
        <View style={styles.logActions}>
          <Pressable onPress={() => setErrorsOnly(!errorsOnly)} hitSlop={6}>
            <Text style={[styles.link, errorsOnly && { color: colors.destructive }]}>Errors</Text>
          </Pressable>
          <Pressable onPress={() => setPaused(!paused)} hitSlop={6}>
            <Text style={styles.link}>{paused ? 'Resume' : 'Pause'}</Text>
          </Pressable>
        </View>
      }
    >
      <ScrollView
        ref={box}
        style={styles.logBox}
        nestedScrollEnabled
        onContentSizeChange={() => box.current?.scrollToEnd({ animated: false })}
      >
        {shown.length === 0 ? (
          <Text style={styles.logLine}>{lines.length ? 'No error lines.' : 'Waiting for logs…'}</Text>
        ) : (
          shown.map((l) => (
            <Text key={l.seq} style={[styles.logLine, l.level === 'error' && { color: '#F87171' }, l.level === 'warn' && { color: '#FCD34D' }]}>
              <Text style={{ color: '#71717A' }}>{new Date(l.at).toLocaleTimeString('en-IN', { hour12: false })}  </Text>
              {l.line}
            </Text>
          ))
        )}
      </ScrollView>
    </Section>
  );
};

/** Health, deploys, platform-wide service switches and live logs for the backend. */
export const ServerPanel: React.FC = () => {
  const health = useAsync<any>(() => fetchData('/api/admin/system/health'), []);
  const deploys = useAsync<any>(() => fetchData('/api/admin/system/deploys'), []);
  const services = useAsync<any[]>(() => fetchData('/api/admin/system/services'), []);
  const [confirming, setConfirming] = useState<'restart' | 'deploy' | null>(null);
  const [notice, setNotice] = useState('');

  const running = (deploys.data?.runs ?? []).some((r: any) => r.status !== 'completed');
  useInterval(() => health.refresh(), 15000);
  useInterval(() => deploys.refresh(), running ? 20000 : null);

  const toggle = useAction(async (s: { key: string; label: string; enabled: boolean }) => {
    try {
      const res = await api.put(`/api/admin/system/services/${s.key}`, { enabled: !s.enabled });
      if (!res?.success) throw new Error(res?.message);
      setNotice(`${s.label} ${s.enabled ? 'paused for all retailers' : 'is live again'}`);
      services.refresh();
      return res;
    } catch (err) {
      throw new Error(failure(err, 'Could not change it.'));
    }
  });

  const h = health.data;
  const up = !!h && !health.error;
  const tiles = h
    ? [
        { label: 'Server', value: up ? 'Online' : 'Not answering', hint: `Up ${duration(h.uptimeSec)} · Node ${String(h.node).replace('v', '')}`, dot: up },
        { label: 'Database', value: h.db.state === 'connected' ? `${h.db.pingMs ?? '—'} ms` : h.db.state, hint: h.db.stats ? `${num(h.db.stats.objects)} records · ${mb(h.db.stats.dataSize)}` : 'No stats', dot: h.db.state === 'connected' },
        { label: 'CPU load', value: Number(h.machine.load[0]).toFixed(2), hint: `${h.machine.cpus} cores · 1-min average`, dot: h.machine.load[0] < h.machine.cpus, meter: [h.machine.load[0], h.machine.cpus] as [number, number] },
        { label: 'Memory', value: gb(h.machine.totalMem - h.machine.freeMem), hint: `of ${gb(h.machine.totalMem)} · app ${mb(h.process.rss)}`, dot: h.machine.freeMem / h.machine.totalMem > 0.1, meter: [h.machine.totalMem - h.machine.freeMem, h.machine.totalMem] as [number, number] },
        ...(h.disk ? [{ label: 'Disk', value: gb(h.disk.total - h.disk.free), hint: `of ${gb(h.disk.total)} · ${gb(h.disk.free)} free`, dot: h.disk.free / h.disk.total > 0.1, meter: [h.disk.total - h.disk.free, h.disk.total] as [number, number] }] : []),
      ]
    : [];

  return (
    <>
      {!!h && <Text style={styles.hint}>{h.machine.hostname} · {h.env}</Text>}
      {!!notice && <SuccessBanner message={notice} />}
      {!!health.error && <ErrorBanner message={health.error} onRetry={health.reload} />}
      {health.loading && !h ? <SkeletonRows count={4} /> : <Tiles items={tiles} />}

      <Section title="Deploys" note="Every push to main ships the backend automatically.">
        <View style={styles.actions}>
          <View style={{ flex: 1 }}>
            <Button variant="outline" icon="restart" onPress={() => setConfirming('restart')} fullWidth>Restart</Button>
          </View>
          <View style={{ flex: 1 }}>
            <Button icon="rocket-launch-outline" onPress={() => setConfirming('deploy')} disabled={!deploys.data?.configured} fullWidth>Deploy now</Button>
          </View>
        </View>
        {confirming && (
          <ConfirmAction
            key={confirming}
            action={confirming}
            onCancel={() => setConfirming(null)}
            onDone={(message) => {
              const what = confirming;
              setConfirming(null);
              setNotice(message);
              setTimeout(() => (what === 'deploy' ? deploys.refresh() : health.refresh()), 4000);
            }}
          />
        )}
        {deploys.data && !deploys.data.configured ? (
          <Text style={styles.hint}>To deploy and see deploy history from here, add GITHUB_TOKEN to the server's backend/.env.</Text>
        ) : deploys.loading && !deploys.data ? (
          <SkeletonRows count={3} />
        ) : !!deploys.error ? (
          <ErrorBanner message={deploys.error} onRetry={deploys.reload} />
        ) : (deploys.data?.runs ?? []).length === 0 ? (
          <EmptyState title="No deploys yet" />
        ) : (
          (deploys.data?.runs ?? []).map((r: any) => {
            const state = r.status !== 'completed' ? 'Running' : r.conclusion === 'success' ? 'Live' : r.conclusion === 'cancelled' ? 'Cancelled' : 'Failed';
            const tone = state === 'Live' ? colors.success : state === 'Running' ? colors.warning : state === 'Cancelled' ? colors.mutedForeground : colors.destructive;
            return (
              <Pressable key={r.id} onPress={() => r.url && Linking.openURL(r.url).catch(() => {})} style={styles.deployRow}>
                <View style={[styles.dot, { backgroundColor: tone }]} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.listLabel} numberOfLines={1}>{r.commit || 'Manual deploy'}</Text>
                  <Text style={styles.hint} numberOfLines={1}>{state} · {r.sha} · {r.author} · {ago(r.createdAt)}</Text>
                </View>
              </Pressable>
            );
          })
        )}
      </Section>

      <Section title="Services" note="Pause one for every retailer, e.g. when a provider is down.">
        {!!toggle.error && <ErrorBanner message={toggle.error} />}
        {services.loading && !services.data ? (
          <SkeletonRows count={5} />
        ) : (
          (services.data ?? []).map((s: any) => (
            <View key={s.key} style={styles.switchRow}>
              <Text style={[styles.listLabel, !s.enabled && { color: colors.mutedForeground }]}>
                {s.label}{!s.enabled ? ' · paused' : ''}
              </Text>
              <Switch
                value={!!s.enabled}
                onValueChange={() => toggle.run(s)}
                disabled={toggle.pending}
                accessibilityLabel={`${s.label} for all retailers`}
              />
            </View>
          ))
        )}
      </Section>

      <LiveLogs />
    </>
  );
};

const styles = themed((c) => ({
  card: { backgroundColor: c.card, borderRadius: radius.lg, padding: space.lg, borderWidth: 1, borderColor: c.border, gap: space.md },
  sectionHead: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md },
  sectionTitle: { fontSize: t.body, fontWeight: '600', color: c.foreground },
  hint: { fontSize: t.caption, color: c.mutedForeground },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  tile: { flexBasis: '48%', flexGrow: 1, backgroundColor: c.card, borderRadius: radius.md, padding: space.md, borderWidth: 1, borderColor: c.border, gap: 2 },
  tileHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  tileLabel: { fontSize: t.caption, color: c.mutedForeground, flexShrink: 1 },
  tileValue: { fontSize: t.title, fontWeight: '600', color: c.foreground, fontVariant: ['tabular-nums'] },
  tileFoot: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  delta: { fontSize: t.caption, fontWeight: '600' },
  dot: { width: 8, height: 8, borderRadius: 4 },
  meterTrack: { height: 4, borderRadius: 2, backgroundColor: c.surfaceAlt, overflow: 'hidden', marginTop: 4 },
  meterFill: { height: '100%', borderRadius: 2 },
  bars: { flexDirection: 'row', alignItems: 'flex-end', height: 140, gap: 2, marginTop: space.sm },
  barSlot: { flex: 1, height: '100%', justifyContent: 'flex-end' },
  bar: { width: '100%', borderTopLeftRadius: 2, borderTopRightRadius: 2, backgroundColor: c.foreground },
  barCaption: { fontSize: t.small, fontWeight: '500', color: c.foreground },
  barAxis: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 },
  listRow: { gap: 2 },
  listHead: { flexDirection: 'row', justifyContent: 'space-between', gap: space.md },
  listLabel: { flex: 1, fontSize: t.small, color: c.foreground },
  listValue: { fontSize: t.small, fontWeight: '600', color: c.foreground, fontVariant: ['tabular-nums'] },
  actions: { flexDirection: 'row', gap: space.sm },
  confirm: { gap: space.sm, padding: space.md, borderRadius: radius.md, borderWidth: 1, borderColor: c.border },
  deployRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.xs },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md },
  logActions: { flexDirection: 'row', gap: space.md },
  link: { fontSize: t.small, fontWeight: '600', color: c.foreground },
  logBox: { height: 360, borderRadius: radius.md, backgroundColor: '#0E0D18', padding: space.md },
  logLine: { fontSize: 11, lineHeight: 16, color: '#D4D4D8', fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }) },
}));

// ---------------------------------------------------------------- users

const ROLES = [
  { key: 'retailer', label: 'Retailers' },
  { key: 'distributor', label: 'Distributors' },
];

/** A malformed row must not take down the whole native admin app. */
export class AdminUsersBoundary extends React.Component<React.PropsWithChildren, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('[admin-users] render failed', error, info.componentStack);
  }

  render() {
    if (this.state.error) {
      return (
        <Section title="Users" note="The users list could not be displayed.">
          <ErrorBanner message={`Users screen error: ${this.state.error.message || 'Unknown render error'}`} />
          <Button variant="outline" icon="refresh" onPress={() => this.setState({ error: null })}>Try again</Button>
        </Section>
      );
    }
    return this.props.children;
  }
}

/**
 * Find a retailer or distributor and sign in as them to fix a problem from
 * their own portal (web: UserDetail "Login as"). Ends after an hour or on
 * "Back to admin"; the backend logs it against the admin.
 */
export const UsersPanel: React.FC = () => {
  const { startImpersonation } = useAuth();
  const [role, setRole] = useState('retailer');
  const [q, setQ] = useState('');
  const term = useDebounce(q.trim(), 1000);
  const [verification, setVerification] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [kycFilter, setKycFilter] = useState('');
  const [sort, setSort] = useState('newest');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [filterDraft, setFilterDraft] = useState({ verification, status: statusFilter, kyc: kycFilter, sort });
  const [page, setPage] = useState(1);
  // Rich native cards are heavier than the web table; keep each page small so
  // Android never has to mount dozens of nested views at once.
  const pageSize = 12;
  const [selectedUser, setSelectedUser] = useState<any | null>(null);
  const users = useAsync<any>(() => fetchData('/api/admin/console/users', { role, q: term, verification, status: statusFilter, kyc: role === 'retailer' ? kycFilter : '', sort, page, limit: pageSize }), [role, term, verification, statusFilter, kycFilter, sort, page]);
  const rows: any[] = Array.isArray(users.data?.rows) ? users.data.rows.filter(Boolean) : [];
  const [mailTo, setMailTo] = useState<any | null>(null);
  const activeFilterCount = [verification, statusFilter, role === 'retailer' ? kycFilter : '', sort !== 'newest' ? sort : ''].filter(Boolean).length;

  const loginAs = useAction(async (id: string) => {
    let res: any;
    try {
      res = await api.post(`/api/admin/console/users/${role}/${id}/impersonate`);
    } catch (err) {
      throw new Error(failure(err, 'Could not sign in as this user'));
    }
    if (!res?.success) throw new Error(res?.message || 'Could not sign in as this user');
    await startImpersonation(res.token, res.user);
    return true;
  });

  return (
    <Section title="Users" note="Open any account to review its wallets, activity and services.">
      <Segmented options={ROLES} value={role} onChange={(value) => { setRole(value); setPage(1); }} />
      <View style={usersStyles.searchRow}>
        <View style={{ flex: 1 }}><Input value={q} onChangeText={(value) => { setQ(value); setPage(1); }} placeholder="Search name, ID, mobile or email" leftIcon="magnify" autoCapitalize="none" /></View>
        <AdminFilterButton onPress={() => { setFilterDraft({ verification, status: statusFilter, kyc: kycFilter, sort }); setFiltersOpen(true); }} count={activeFilterCount} />
      </View>
      {!!loginAs.error && <ErrorBanner message={loginAs.error} />}
      {!!users.error && <ErrorBanner message={users.error} />}
      {users.loading ? (
        <SkeletonRows count={4} />
      ) : !rows.length ? (
        <EmptyState title="No one found" />
      ) : (
        rows.map((u) => (
          <View key={u._id} style={usersStyles.userCard}>
            <Pressable onPress={() => setSelectedUser(u)} accessibilityRole="button" accessibilityLabel={`Open ${role} ${u.name}`} style={({ pressed }) => [usersStyles.userCardMain, pressed && { opacity: 0.75 }]}>
              <View style={usersStyles.userHeading}>
                <View style={usersStyles.avatar}>{u.profilePicture ? <Image source={{ uri: u.profilePicture }} style={usersStyles.avatarImage} /> : <Text style={usersStyles.avatarText}>{String(u.name || '?').trim().charAt(0).toUpperCase()}</Text>}</View>
                <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                  <Text style={usersStyles.name} numberOfLines={1}>{u.name || 'Unnamed account'}</Text>
                  <Text style={usersStyles.meta} numberOfLines={1}>{u.retailerId || u.distributorId?.distributorId || (typeof u.distributorId === 'string' ? u.distributorId : '') || role.toUpperCase()}</Text>
                </View>
                <StatusPill status={u.isActive === false ? 'INACTIVE' : 'ACTIVE'} />
              </View>
              <View style={usersStyles.details}>
                {!!u.email && <View style={usersStyles.detailLine}><MaterialCommunityIcons name="email-outline" size={15} color={colors.mutedForeground} /><Text style={usersStyles.detailText} numberOfLines={1}>{u.email}</Text></View>}
                {!!u.contactNumber && <View style={usersStyles.detailLine}><MaterialCommunityIcons name="phone-outline" size={15} color={colors.mutedForeground} /><Text style={usersStyles.detailText}>{u.contactNumber}</Text></View>}
                {!!u.businessName && <View style={usersStyles.detailLine}><MaterialCommunityIcons name="store-outline" size={15} color={colors.mutedForeground} /><Text style={usersStyles.detailText} numberOfLines={1}>{u.businessName}</Text></View>}
              </View>
              <View style={usersStyles.statsGrid}>
                <View style={usersStyles.statCell}><Text style={usersStyles.statLabel}>Utility</Text><Text style={usersStyles.statValue}>{money(u.mainBalance ?? u.mainWalletBalance)}</Text></View>
                <View style={usersStyles.statCell}><Text style={usersStyles.statLabel}>{role === 'retailer' ? 'AEPS wallet' : 'Retailers'}</Text><Text style={usersStyles.statValue}>{role === 'retailer' ? money(u.aepsBalance ?? u.aepsWalletBalance) : String(u.retailerCount ?? u.retailers?.length ?? 0)}</Text></View>
                <View style={usersStyles.statCell}><Text style={usersStyles.statLabel}>{role === 'retailer' ? 'Lifetime volume' : 'Last sign-in'}</Text><Text style={usersStyles.statValue} numberOfLines={1}>{role === 'retailer' ? money(u.lifetimeVolume ?? u.transactionVolume) : (u.lastLoginAt ? dateTime(u.lastLoginAt) : 'Not recorded')}</Text></View>
              </View>
              <View style={usersStyles.userFooter}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={usersStyles.meta} numberOfLines={1}>{role === 'retailer' ? `Distributor · ${u.distributorId?.name || 'Direct'}` : `Joined · ${u.createdAt ? dateTime(u.createdAt) : '—'}`}</Text>
                  {role === 'retailer' && <Text style={usersStyles.meta} numberOfLines={1}>KYC · {(u.aepsProvider === 'paysprint' ? !!u.activeAepsPipes?.length : ['twofa', 'ready'].includes((u.aepsProvider === 'fingpay' ? u.fingpayAeps?.step : u.icchhamatiAeps?.step))) ? 'Verified' : u.verificationStatus === 'pending' ? 'Awaiting approval' : 'Pending'} · {u.lifetimeCount ?? 0} txns · Last txn {u.lastTxnAt ? dateTime(u.lastTxnAt) : 'Never'}</Text>}
                  <Text style={usersStyles.meta} numberOfLines={1}>Last sign-in · {u.lastLoginAt ? dateTime(u.lastLoginAt) : 'Not recorded'}</Text>
                </View>
                <MaterialCommunityIcons name="chevron-right" size={20} color={colors.mutedForeground} />
              </View>
            </Pressable>
            <View style={usersStyles.userActions}>
              {!!u.email && <Button size="sm" variant="outline" icon="email-outline" onPress={() => setMailTo(u)} style={{ flex: 1 }}>Email</Button>}
              {u.isActive !== false && <Button size="sm" variant="secondary" icon="login" loading={loginAs.pending} onPress={() => loginAs.run(u._id)} style={{ flex: 1 }}>Login as</Button>}
            </View>
          </View>
        ))
      )}
      {!!users.data && <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingTop: space.md }}>
        <Button size="sm" variant="outline" disabled={page <= 1} onPress={() => setPage(page - 1)} style={{ flex: 1 }}>Previous</Button>
        <Text style={usersStyles.meta}>Page {page} · {users.data.total} total</Text>
        <Button size="sm" variant="outline" disabled={page * pageSize >= users.data.total} onPress={() => setPage(page + 1)} style={{ flex: 1 }}>Next</Button>
      </View>}
      {!!mailTo && <NoticeSheet role={role} user={mailTo} onClose={() => setMailTo(null)} />}
      {!!selectedUser && <UserManagementSheet role={role as 'retailer' | 'distributor'} user={selectedUser} onClose={() => setSelectedUser(null)} onChanged={() => users.reload()} onDeleted={() => { setSelectedUser(null); users.reload(); }} onLoginAs={() => loginAs.run(selectedUser._id)} loginPending={loginAs.pending} />}
      {filtersOpen && <AdminFilterSheet visible={filtersOpen} onClose={() => setFiltersOpen(false)} title="Filter users" onReset={() => { setFilterDraft({ verification: '', status: '', kyc: '', sort: 'newest' }); setVerification(''); setStatusFilter(''); setKycFilter(''); setSort('newest'); setPage(1); setFiltersOpen(false); }} onApply={() => { setVerification(filterDraft.verification); setStatusFilter(filterDraft.status); setKycFilter(filterDraft.kyc); setSort(filterDraft.sort); setPage(1); setFiltersOpen(false); }}>
        {role === 'retailer' && <View style={usersStyles.filterGroup}><Text style={usersStyles.filterTitle}>Approval</Text><Segmented options={[{ key: '', label: 'All' }, { key: 'pending', label: 'Pending approval' }, { key: 'rejected', label: 'Rejected' }]} value={filterDraft.verification} onChange={(verification) => setFilterDraft((v) => ({ ...v, verification }))} /></View>}
        <View style={usersStyles.filterGroup}><Text style={usersStyles.filterTitle}>Account status</Text><Segmented options={[{ key: '', label: 'All accounts' }, { key: 'active', label: 'Active' }, { key: 'inactive', label: 'Inactive' }]} value={filterDraft.status} onChange={(status) => setFilterDraft((v) => ({ ...v, status }))} /></View>
        {role === 'retailer' && <View style={usersStyles.filterGroup}><Text style={usersStyles.filterTitle}>AEPS KYC</Text><Segmented options={[{ key: '', label: 'Any KYC' }, { key: 'pending', label: 'KYC pending' }, { key: 'done', label: 'KYC complete' }]} value={filterDraft.kyc} onChange={(kyc) => setFilterDraft((v) => ({ ...v, kyc }))} /></View>}
        <View style={usersStyles.filterGroup}><Text style={usersStyles.filterTitle}>Sort by</Text><Segmented options={[{ key: 'newest', label: 'Newest' }, { key: 'oldest', label: 'Oldest' }, { key: 'name', label: 'Name A–Z' }]} value={filterDraft.sort} onChange={(sort) => setFilterDraft((v) => ({ ...v, sort }))} /></View>
      </AdminFilterSheet>}
    </Section>
  );
};

const ADMIN_SERVICES: [string, string][] = [['aeps','AEPS'],['matm','Micro ATM'],['dmt','DMT'],['payout','Direct Payout'],['recharge','Recharge'],['bbps','BBPS'],['pan','PAN Card'],['itr','TaxSuite Filing'],['lead','Lead Generation']];

const UserManagementSheet: React.FC<{ role: 'retailer' | 'distributor'; user: any; onClose: () => void; onChanged: () => void; onDeleted: () => void; onLoginAs: () => void; loginPending: boolean }> = ({ role, user, onClose, onChanged, onDeleted, onLoginAs, loginPending }) => {
  const [detail, setDetail] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [provider, setProvider] = useState('icchhamati');
  const [distributorId, setDistributorId] = useState('');
  const [address, setAddress] = useState({ shop_address: '', shop_city: '', shop_district: '', shop_pin_code: '' });
  const [aepsStatus, setAepsStatus] = useState<any>(null);
  const [checkingAeps, setCheckingAeps] = useState(false);
  const [deleteConfirmation, setDeleteConfirmation] = useState('');
  const distributors = useAsync<any[]>(() => fetchData('/api/admin/distributors'), []);
  const fetchDetail = async () => {
    setLoading(true);
    try { const res = await api.get(`/api/admin/console/users/${role}/${user._id}`); setDetail(res?.data); }
    catch (err) { setDetail({ error: failure(err, 'Could not load user details') }); }
    finally { setLoading(false); }
  };
  useEffect(() => { fetchDetail(); }, [role, user._id]);
  const mutate = async (url: string, method: 'patch' | 'put', body: any) => {
    setBusy(true);
    try { const res = method === 'patch' ? await api.patch(url, body) : await api.put(url, body); if (!res?.success) throw new Error(res?.message || 'Update failed'); await fetchDetail(); onChanged(); }
    catch (err) { Alert.alert('Could not update', failure(err, 'Please try again.')); }
    finally { setBusy(false); }
  };
  const current = detail?.user || user;
  useEffect(() => {
    if (detail?.user) {
      setProvider(detail.user.aepsProvider || 'icchhamati');
      setDistributorId(detail.user.distributorId?._id || '');
      setAddress({ shop_address: detail.user.businessAddress || '', shop_city: detail.user.address?.city || '', shop_district: detail.user.address?.district || '', shop_pin_code: detail.user.address?.pincode || '' });
    }
  }, [detail?.user?._id]);
  const toggleService = (key: string, enabled: boolean) => {
    const disabledServices = (current.disabledServices || []).filter((s: string) => s !== key);
    if (!enabled) disabledServices.push(key);
    mutate(`/api/admin/console/retailers/${user._id}/services`, 'put', { disabledServices });
  };
  const refreshAeps = async () => {
    setCheckingAeps(true);
    try { const res = await api.get(`/api/admin/console/retailers/${user._id}/aeps-status`); setAepsStatus(res?.data); await fetchDetail(); }
    catch (err) { Alert.alert('AEPS status check failed', failure(err, 'Could not check provider status')); }
    finally { setCheckingAeps(false); }
  };
  const deletePending = async () => {
    if (deleteConfirmation !== current.retailerId) return;
    setBusy(true);
    try { const res = await api.delete(`/api/admin/console/retailers/${user._id}`); if (!res?.success) throw new Error(res?.message || 'Could not delete retailer'); Alert.alert('Retailer deleted', res.message || 'Retailer and their data were deleted.'); onDeleted(); }
    catch (err) { Alert.alert('Could not delete retailer', failure(err, 'Please try again')); }
    finally { setBusy(false); }
  };
  return <Sheet visible onClose={onClose} title={current.name || 'User details'} subtitle={current.retailerId || current.distributorId || current.email} icon="account-cog-outline">
    {loading ? <SkeletonRows count={5} /> : detail?.error ? <ErrorBanner message={detail.error} /> : <View style={{ gap: space.md }}>
      {(current.profilePicture || (role === 'retailer' && (current.aadhaarPicture || current.panPicture))) && <View style={usersStyles.preview}>
        <Text style={usersStyles.name}>Photos and KYC documents</Text>
        <View style={usersStyles.photoGrid}>
          {current.profilePicture && <Pressable onPress={() => Linking.openURL(current.profilePicture)} style={usersStyles.photoTile}><Image source={{ uri: current.profilePicture }} style={usersStyles.documentImage} resizeMode="cover" /><Text style={usersStyles.meta}>Profile photo</Text></Pressable>}
          {role === 'retailer' && current.aadhaarPicture && <Pressable onPress={() => Linking.openURL(current.aadhaarPicture)} style={usersStyles.photoTile}><Image source={{ uri: current.aadhaarPicture }} style={usersStyles.documentImage} resizeMode="cover" /><Text style={usersStyles.meta}>Aadhaar</Text></Pressable>}
          {role === 'retailer' && current.panPicture && <Pressable onPress={() => Linking.openURL(current.panPicture)} style={usersStyles.photoTile}><Image source={{ uri: current.panPicture }} style={usersStyles.documentImage} resizeMode="cover" /><Text style={usersStyles.meta}>PAN</Text></Pressable>}
        </View>
      </View>}
      <View style={usersStyles.preview}>
        <Row label="Role / status" value={`${role} · ${current.isActive === false ? 'Inactive' : 'Active'}`} />
        <Row label="Mobile" value={current.contactNumber || '—'} mono />
        <Row label="Email" value={current.email || '—'} />
        <Row label="Verification" value={current.verificationStatus || 'Approved'} />
        <Row label="Distributor" value={current.distributorId?.name || current.distributorId?.distributorId || 'Direct'} />
        <Row label="Main / AEPS wallet" value={`${money(detail.wallets?.main)} / ${money(detail.wallets?.aeps)}`} last />
      </View>
      <View style={usersStyles.preview}>
        <Row label="Transaction volume" value={money(detail.stats?.volume)} />
        <Row label="Successful / failed" value={`${detail.stats?.success || 0} / ${detail.stats?.failed || 0}`} />
        <Row label="Commission earned" value={money(detail.stats?.earned)} />
        <Row label="Last transaction" value={detail.stats?.lastTxnAt ? dateTime(detail.stats.lastTxnAt) : 'Never'} last />
      </View>
      <View style={{ flexDirection: 'row', gap: space.sm }}>
        <Button size="sm" variant="outline" icon={current.isActive === false ? 'account-check-outline' : 'account-cancel-outline'} loading={busy} onPress={() => mutate(`/api/admin/console/users/${role}/${user._id}/status`, 'patch', { isActive: current.isActive === false })} style={{ flex: 1 }}>{current.isActive === false ? 'Activate' : 'Deactivate'}</Button>
        {current.isActive !== false && <Button size="sm" icon="login" loading={loginPending} onPress={onLoginAs} style={{ flex: 1 }}>Login as</Button>}
      </View>
      {role === 'retailer' && <>
        <Text style={usersStyles.name}>AEPS provider</Text>
        <Segmented options={[{ key: 'icchhamati', label: 'Icchhamati' }, { key: 'paysprint', label: 'PaySprint' }, { key: 'fingpay', label: 'Fingpay' }]} value={provider} onChange={(aepsProvider) => { setProvider(aepsProvider); if (current.verificationStatus !== 'pending') mutate(`/api/admin/console/retailers/${user._id}/services`, 'put', { disabledServices: current.disabledServices || [], aepsProvider }); }} />
        <Text style={usersStyles.name}>Retailer services</Text>
        {ADMIN_SERVICES.map(([key, label]) => <View key={key} style={usersStyles.row}><Text style={[usersStyles.name, { flex: 1 }]}>{label}</Text><Switch value={!(current.disabledServices || []).includes(key)} onValueChange={(enabled) => toggleService(key, enabled)} disabled={busy} /></View>)}
        {current.verificationStatus === 'pending' && <>
          {current.signupSource === 'self' && <>
            <Text style={usersStyles.name}>Place retailer under</Text>
            <Segmented options={[...(current.signupSource === 'self' ? [{ key: '', label: 'Admin' }] : []), ...(distributors.data || []).map((d: any) => ({ key: d._id, label: d.name || d.distributorId }))]} value={distributorId} onChange={setDistributorId} />
          </>}
          <Input label="Rejection reason (required to reject)" value={note} onChangeText={setNote} multiline />
          <View style={{ flexDirection: 'row', gap: space.sm }}>
            <Button size="sm" icon="check" loading={busy} disabled={current.signupSource === 'self' && !current.signupFeePaidAt} onPress={() => mutate(`/api/admin/console/retailers/${user._id}/verification`, 'patch', { status: 'approved', aepsProvider: provider, distributorId: distributorId || null })} style={{ flex: 1 }}>Approve</Button>
            <Button size="sm" variant="destructive" icon="close" loading={busy} disabled={!note.trim()} onPress={() => mutate(`/api/admin/console/retailers/${user._id}/verification`, 'patch', { status: 'rejected', note })} style={{ flex: 1 }}>Reject</Button>
          </View>
          {current.signupSource === 'self' && !current.signupFeePaidAt && <Text style={usersStyles.meta}>Cannot approve until the ₹99 signup charge is paid.</Text>}
        </>}
        {!!current.icchhamatiAeps?.outletId && !current.isMerchantKycComplete && <View style={{ gap: space.sm, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: space.sm }}>
          <Text style={usersStyles.name}>Icchhamati AEPS shop address</Text>
          <Input label="Shop address" value={address.shop_address} onChangeText={(shop_address) => setAddress((v) => ({ ...v, shop_address }))} />
          <Input label="City" value={address.shop_city} onChangeText={(shop_city) => setAddress((v) => ({ ...v, shop_city }))} />
          <Input label="District" value={address.shop_district} onChangeText={(shop_district) => setAddress((v) => ({ ...v, shop_district }))} />
          <Input label="Pincode" value={address.shop_pin_code} onChangeText={(shop_pin_code) => setAddress((v) => ({ ...v, shop_pin_code: shop_pin_code.replace(/\D/g, '').slice(0, 6) }))} keyboardType="number-pad" maxLength={6} />
          <Button size="sm" variant="outline" loading={busy} onPress={() => mutate(`/api/admin/console/retailers/${user._id}/aeps-address`, 'put', address)}>Update shop address</Button>
          <Button size="sm" variant="outline" icon="refresh" loading={checkingAeps} onPress={refreshAeps}>Check live AEPS status</Button>
          {!!aepsStatus && <Text style={usersStyles.meta}>{JSON.stringify(aepsStatus)}</Text>}
        </View>}
        {!!detail.recentTransactions?.length && <><Text style={usersStyles.name}>Recent transactions</Text>{detail.recentTransactions.slice(0, 8).map((tx: any) => <Row key={tx._id} label={String(tx.type || 'TXN').replace(/_/g, ' ')} value={`${money(tx.amount)} · ${tx.status}`} />)}</>}
      </>}
      {role === 'retailer' && current.verificationStatus !== 'pending' && <>
        <Text style={usersStyles.name}>Distributor</Text>
        <Segmented options={[...(current.signupSource === 'self' ? [{ key: '', label: 'Admin' }] : []), ...(distributors.data || []).map((d: any) => ({ key: d._id, label: d.name || d.distributorId }))]} value={distributorId} onChange={setDistributorId} />
        <Button size="sm" variant="outline" disabled={busy || distributorId === (current.distributorId?._id || '')} loading={busy} onPress={() => mutate(`/api/admin/console/retailers/${user._id}/distributor`, 'patch', { distributorId: distributorId || null })}>Save distributor</Button>
      </>}
      {role === 'retailer' && ['pending', 'rejected'].includes(current.verificationStatus) && <>
        <Input label={`Type ${current.retailerId} to permanently delete this pending retailer`} value={deleteConfirmation} onChangeText={setDeleteConfirmation} autoCapitalize="characters" />
        <Button size="sm" variant="destructive" icon="delete-outline" disabled={busy || deleteConfirmation !== current.retailerId} loading={busy} onPress={deletePending}>Delete retailer and stored data</Button>
      </>}
      {!!detail.fundRequests?.length && <><Text style={usersStyles.name}>Fund requests</Text>{detail.fundRequests.map((item: any) => <Row key={item._id} label={`${money(item.amount)} · ${item.transactionMode || ''}`} value={item.status} />)}</>}
      {!!detail.activity?.length && <><Text style={usersStyles.name}>Recent activity</Text>{detail.activity.slice(0, 10).map((item: any) => <Row key={item._id} label={item.summary || item.action} value={dateTime(item.createdAt)} />)}</>}
      {role === 'distributor' && !!detail.retailers?.length && <><Text style={usersStyles.name}>Retailers · {detail.retailers.length}</Text>{detail.retailers.map((retailer: any) => <Row key={retailer._id} label={retailer.name} value={`${retailer.retailerId} · ${money(retailer.volume)} · ${retailer.count} txns`} />)}</>}
    </View>}
  </Sheet>;
};

const usersStyles = themed((c) => ({
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  userCard: { borderWidth: 1, borderColor: c.border, borderRadius: radius.lg, backgroundColor: c.card, marginTop: space.sm, overflow: 'hidden' },
  userCardMain: { padding: space.md, gap: space.md },
  userHeading: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  avatar: { width: 42, height: 42, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: c.surfaceAlt },
  avatarImage: { width: 42, height: 42, borderRadius: radius.pill },
  photoGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  photoTile: { width: 92, gap: 4 },
  documentImage: { width: 92, height: 92, borderRadius: radius.md, backgroundColor: c.surfaceAlt },
  avatarText: { color: c.foreground, fontSize: t.bodyLg, fontWeight: '700' },
  details: { gap: space.xs },
  detailLine: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  detailText: { flex: 1, color: c.mutedForeground, fontSize: t.small },
  statsGrid: { flexDirection: 'row', borderWidth: 1, borderColor: c.border, borderRadius: radius.md, backgroundColor: c.surface, overflow: 'hidden' },
  statCell: { flex: 1, minWidth: 0, padding: space.sm, gap: 3, borderRightWidth: 1, borderColor: c.border },
  statLabel: { color: c.mutedForeground, fontSize: 10, fontWeight: '600' },
  statValue: { color: c.foreground, fontSize: t.caption, fontWeight: '700' },
  userFooter: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  userActions: { flexDirection: 'row', gap: space.sm, padding: space.md, paddingTop: 0 },
  filterGroup: { gap: space.sm },
  filterTitle: { color: c.foreground, fontSize: t.body, fontWeight: '700' },
  name: { fontSize: t.body, fontWeight: '600', color: c.foreground },
  meta: { fontSize: t.small, color: c.mutedForeground },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  chip: { borderWidth: 1, borderColor: c.border, borderRadius: 999, paddingVertical: 6, paddingHorizontal: 12 },
  chipOn: { backgroundColor: c.foreground, borderColor: c.foreground },
  chipText: { fontSize: t.small, fontWeight: '600', color: c.foreground },
  chipTextOn: { color: c.background },
  preview: { gap: 4, borderRadius: radius.md, borderWidth: 1, borderColor: c.border, padding: space.md },
}));
