import React, { useState } from 'react';
import { View, Text, Pressable } from 'react-native';
import { colors, themed, radius, space, type as t } from '../../theme/colors';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Screen, Banner, SectionTitle, Segmented, Row, money, dateTime, EmptyState } from '@/components/ui/Screen';
import { useAsync } from '@/hooks/useAsync';
import { pickImage } from '@/services/imagePicker';
import api from '@/services/api';

/**
 * The retailer's PaySprint AEPS / Main wallets, mirroring
 * frontend/src/pages/PaysprintWallet.tsx: move PaySprint AEPS -> PaySprint Main
 * (what pays PaySprint's charges) and settle PaySprint AEPS to the bank over
 * PaySprint payout. Never touches the Utility / Trade wallets.
 */

type Note = { tone: 'error' | 'success' | 'warning' | 'info'; message: string } | null;

const toneOf = (res: any): Note =>
  res?.success ? { tone: 'success', message: res.message } : { tone: res?.pending ? 'warning' : 'error', message: res?.message || 'Something went wrong.' };

export const PaysprintWalletScreen: React.FC = () => {
  const balance = useAsync<any>(async () => (await api.psWalletBalance())?.data ?? null, []);
  const banks = useAsync<any[]>(async () => (await api.psBanks())?.data ?? [], []);
  const config = useAsync<any>(async () => (await api.psSettleConfig())?.data ?? null, []);
  const [kind, setKind] = useState<'settlement' | 'transfer'>('settlement');
  const history = useAsync<any[]>(async () => (await api.psWalletHistory(kind))?.data ?? [], [kind]);

  const [note, setNote] = useState<Note>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [transfer, setTransfer] = useState({ amount: '', pin: '' });
  const [settle, setSettle] = useState({ bankId: '', amount: '', pin: '', mode: 'IMPS' });
  const [adding, setAdding] = useState(false);
  const [bankForm, setBankForm] = useState({ accountNumber: '', ifscCode: '', bankName: '', accountHolderName: '' });

  const refresh = () => {
    balance.refresh();
    banks.refresh();
    history.refresh();
  };
  const run = async (key: string, fn: () => Promise<any>) => {
    setBusy(key);
    setNote(null);
    try {
      setNote(toneOf(await fn()));
    } catch (error: any) {
      setNote({ tone: 'error', message: error?.message || 'Something went wrong.' });
    } finally {
      setBusy(null);
      refresh();
    }
  };

  const verified = (banks.data ?? []).filter((b) => b.status === 'VERIFIED');
  const fee = Number(config.data?.fee?.total) || 0;
  const hoursClosed = config.data?.hours?.open === false;

  return (
    <Screen
      loading={balance.loading}
      refreshing={balance.refreshing}
      onRefresh={refresh}
      error={balance.error}
      onRetry={balance.reload}
    >
      <Text style={styles.hint}>Only for PaySprint. Your Utility and Trade wallets are separate and are never used here.</Text>
      <View style={styles.tiles}>
        <View style={styles.tile}>
          <Text style={styles.tileLabel}>PaySprint AEPS</Text>
          <Text style={styles.tileValue}>{money(balance.data?.aepsBalance)}</Text>
        </View>
        <View style={styles.tile}>
          <Text style={styles.tileLabel}>PaySprint Main</Text>
          <Text style={styles.tileValue}>{money(balance.data?.mainBalance)}</Text>
        </View>
      </View>

      {!!note && <Banner tone={note.tone} message={note.message} />}

      <SectionTitle>PaySprint AEPS → Main</SectionTitle>
      <Text style={styles.hint}>The only way to fill PaySprint Main, which pays PaySprint's charges.</Text>
      <Input label="Amount" keyboardType="decimal-pad" value={transfer.amount} onChangeText={(v) => setTransfer({ ...transfer, amount: v })} />
      <Input label="Wallet PIN" keyboardType="number-pad" secureTextEntry maxLength={4} value={transfer.pin} onChangeText={(v) => setTransfer({ ...transfer, pin: v.replace(/\D/g, '') })} />
      <Button
        loading={busy === 'transfer'}
        disabled={busy !== null || !(Number(transfer.amount) > 0) || transfer.pin.length !== 4}
        onPress={() =>
          run('transfer', async () => {
            const res = await api.psWalletTransfer(Number(transfer.amount), transfer.pin);
            if (res?.success) setTransfer({ amount: '', pin: '' });
            return res;
          })
        }
      >
        Move to Main
      </Button>

      <SectionTitle>Settle to bank</SectionTitle>
      <Text style={styles.hint}>
        Through PaySprint payout
        {config.data ? ` · ${money(config.data.limits.min)}–${money(config.data.limits.max)} · charge ${money(fee)} · ${config.data.hours.start}–${config.data.hours.end} IST` : ''}
      </Text>
      {verified.length === 0 ? (
        <Text style={styles.hint}>Add and activate a settlement account below first.</Text>
      ) : (
        <Segmented
          options={verified.map((b) => ({ key: b._id, label: `${b.bankName} ••${String(b.accountNumber).slice(-4)}` }))}
          value={settle.bankId}
          onChange={(bankId) => setSettle({ ...settle, bankId })}
        />
      )}
      <Input label="Amount" keyboardType="decimal-pad" value={settle.amount} onChangeText={(v) => setSettle({ ...settle, amount: v })}
        helperText={Number(settle.amount) > 0 ? `${money(Number(settle.amount) + fee)} will leave your PaySprint AEPS wallet.` : undefined} />
      <Segmented scroll={false} options={[{ key: 'IMPS', label: 'IMPS' }, { key: 'NEFT', label: 'NEFT' }]} value={settle.mode} onChange={(mode) => setSettle({ ...settle, mode })} />
      <Input label="Wallet PIN" keyboardType="number-pad" secureTextEntry maxLength={4} value={settle.pin} onChangeText={(v) => setSettle({ ...settle, pin: v.replace(/\D/g, '') })} />
      <Button
        loading={busy === 'settle'}
        disabled={busy !== null || hoursClosed || !settle.bankId || !(Number(settle.amount) > 0) || settle.pin.length !== 4}
        onPress={() =>
          run('settle', async () => {
            const res = await api.psSettle({ ...settle, amount: Number(settle.amount) });
            if (res?.success) setSettle((s) => ({ ...s, amount: '', pin: '' }));
            return res;
          })
        }
      >
        Settle
      </Button>

      <SectionTitle
        action={
          <Pressable onPress={() => setAdding((v) => !v)} accessibilityRole="button">
            <Text style={styles.link}>{adding ? 'Close' : 'Add account'}</Text>
          </Pressable>
        }
      >
        Settlement accounts
      </SectionTitle>
      {adding && (
        <View>
          <Input label="Account number" keyboardType="number-pad" value={bankForm.accountNumber} onChangeText={(v) => setBankForm({ ...bankForm, accountNumber: v.replace(/\D/g, '') })} />
          <Input label="IFSC" autoCapitalize="characters" value={bankForm.ifscCode} onChangeText={(v) => setBankForm({ ...bankForm, ifscCode: v.toUpperCase() })} />
          <Input label="Bank name" value={bankForm.bankName} onChangeText={(v) => setBankForm({ ...bankForm, bankName: v })} />
          <Input label="Account holder" helperText="Blank uses your KYC name" value={bankForm.accountHolderName} onChangeText={(v) => setBankForm({ ...bankForm, accountHolderName: v })} />
          <Button
            loading={busy === 'add'}
            disabled={busy !== null || !bankForm.accountNumber || !bankForm.ifscCode || !bankForm.bankName}
            onPress={() =>
              run('add', async () => {
                const res = await api.psAddBank(bankForm);
                if (res?.success) {
                  setAdding(false);
                  setBankForm({ accountNumber: '', ifscCode: '', bankName: '', accountHolderName: '' });
                }
                return res;
              })
            }
          >
            Add at PaySprint
          </Button>
        </View>
      )}
      <Button variant="outline" size="sm" disabled={busy !== null} loading={busy === 'sync'} onPress={() => run('sync', () => api.psBanksSync())}>
        Refresh from PaySprint
      </Button>
      {(banks.data ?? []).length === 0 ? (
        <EmptyState icon="bank-outline" title="No settlement account yet" />
      ) : (
        (banks.data ?? []).map((b) => (
          <View key={b._id} style={styles.bank}>
            <Text style={styles.bankName}>{b.bankName} · {b.accountNumber}</Text>
            <Text style={styles.hint}>
              {b.accountHolderName} · {b.ifscCode} · {b.status === 'VERIFIED' ? 'Active' : b.status === 'REJECTED' ? 'Deactivated' : 'Not active yet'}
            </Text>
            <View style={styles.actions}>
              {b.status !== 'VERIFIED' && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy !== null}
                  onPress={() =>
                    run(`doc:${b._id}`, async () => {
                      const file = await pickImage('library', 'passbook');
                      return file ? api.psBankDocument(b._id, file) : { success: false, message: 'No photo chosen.' };
                    })
                  }
                >
                  Upload passbook
                </Button>
              )}
              <Button size="sm" variant="outline" disabled={busy !== null} onPress={() => run(`st:${b._id}`, () => api.psBankStatus(b._id))}>
                Status
              </Button>
              <Button size="sm" variant="destructive" disabled={busy !== null} onPress={() => run(`rm:${b._id}`, () => api.psRemoveBank(b._id))}>
                Remove
              </Button>
            </View>
          </View>
        ))
      )}

      <SectionTitle>History</SectionTitle>
      <Segmented scroll={false} options={[{ key: 'settlement', label: 'Settlements' }, { key: 'transfer', label: 'AEPS → Main' }]} value={kind} onChange={setKind} />
      {(history.data ?? []).length === 0 ? (
        <EmptyState icon="history" title="Nothing yet" />
      ) : (
        (history.data ?? []).map((txn, i, all) => {
          const open = txn.status === 'PENDING' || txn.status === 'PROCESSING';
          return (
            <View key={txn._id}>
              <Row label={dateTime(txn.createdAt)} value={`${money(txn.amount)} · ${txn.status}`} last={i === all.length - 1 && !open} />
              {open && kind === 'settlement' && (
                <Button size="sm" variant="outline" disabled={busy !== null} onPress={() => run(`chk:${txn._id}`, () => api.psSettleStatus(txn.transactionId))}>
                  Check status
                </Button>
              )}
            </View>
          );
        })
      )}
    </Screen>
  );
};

const styles = themed((c) => ({
  hint: { fontSize: t.small, color: c.mutedForeground, marginBottom: space.md },
  tiles: { flexDirection: 'row', gap: space.md, marginBottom: space.lg },
  tile: { flex: 1, padding: space.lg, borderRadius: radius.lg, borderWidth: 1, borderColor: c.border, backgroundColor: c.card },
  tileLabel: { fontSize: t.caption, color: c.mutedForeground, textTransform: 'uppercase', letterSpacing: 0.6 },
  tileValue: { fontSize: t.bodyLg, fontWeight: '700', color: c.foreground, marginTop: 4 },
  link: { fontSize: t.small, fontWeight: '600', color: colors.primary },
  bank: { paddingVertical: space.md, borderBottomWidth: 1, borderBottomColor: c.border },
  bankName: { fontSize: t.body, fontWeight: '500', color: c.foreground },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
}));

export default PaysprintWalletScreen;
