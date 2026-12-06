// Run: node src/middlewares/service.test.mjs
// A switched-off service must be refused on the server, not just hidden in
// the UI — and only for the retailer it was switched off for.
import assert from 'node:assert';
import { requireService, setPlatformDisabled, requirePaysprintRetailer } from './service.middleware.js';
import { parseDisabledServices } from '../utils/services.js';

const run = (mw, { method = 'POST', role = 'retailer', disabled = [], path = '/', body = {} } = {}) => {
  let status = null, passed = false;
  const res = { status(c) { status = c; return this; }, json() { return this; } };
  mw({ method, path, body, user: { role, disabledServices: disabled } }, res, () => { passed = true; });
  return { status, passed };
};

assert.strictEqual(run(requireService('dmt'), { disabled: ['dmt'] }).status, 403, 'disabled service is refused');
assert.ok(run(requireService('dmt'), { disabled: ['aeps'] }).passed, 'other services unaffected');
assert.ok(run(requireService('dmt'), { disabled: ['dmt'], method: 'GET' }).passed, 'history reads still allowed');
assert.ok(run(requireService('dmt'), { disabled: ['dmt'], role: 'distributor' }).passed, 'only retailers are gated');

// Recharge router: bill payments are BBPS, everything else is recharge.
const pick = (req) => (req.path === '/fetch-bill' ? 'bbps' : req.path === '/do-recharge' ? (req.body.type === 'electricity' ? 'bbps' : 'recharge') : 'recharge');
assert.ok(run(requireService(pick), { disabled: ['bbps'], path: '/do-recharge', body: { type: 'prepaid' } }).passed);
assert.strictEqual(run(requireService(pick), { disabled: ['bbps'], path: '/fetch-bill' }).status, 403);

// Admin's platform-wide pause refuses every retailer, whatever their own list says.
setPlatformDisabled(['dmt']);
assert.strictEqual(run(requireService('dmt')).status, 503, 'paused service refused for all');
assert.ok(run(requireService('aeps')).passed, 'other services still run');
setPlatformDisabled([]);

assert.deepStrictEqual(parseDisabledServices('["dmt","bogus","dmt"]'), ['dmt'], 'unknown keys and duplicates dropped');
assert.strictEqual(parseDisabledServices('not json'), null);
assert.strictEqual(parseDisabledServices(undefined), null);

// PaySprint AEPS: retailers on PaySprint only, and always as themselves.
{
  const call = (user, body = {}) => {
    let status = null, passed = false;
    const res = { status(c) { status = c; return this; }, json() { return this; } };
    requirePaysprintRetailer({ user, body }, res, () => { passed = true; });
    return { status, passed, body };
  };
  const me = { role: 'retailer', retailerId: 'RT111111', aepsProvider: 'paysprint' };
  const forged = call(me, { merchantcode: 'RT999999' });
  assert.ok(forged.passed);
  assert.strictEqual(forged.body.merchantcode, 'RT111111', "another retailer's merchant code is replaced by the caller's");
  assert.strictEqual(call({ ...me, aepsProvider: 'both' }).status, 403, "retired 'both' reads as Icchhamati");
  assert.strictEqual(call({ ...me, aepsProvider: 'icchhamati' }).status, 403, 'Icchhamati-only retailer refused');
  assert.strictEqual(call({ ...me, aepsProvider: undefined }).status, 403, 'no provider stored means Icchhamati');
  assert.strictEqual(call({ role: 'distributor', distributorId: 'DT1', aepsProvider: 'paysprint' }).status, 403, 'distributors have no PaySprint AEPS');
  assert.strictEqual(call({ role: 'admin' }).status, 403, 'admins have no PaySprint AEPS');
}

// A PaySprint retailer gets only PaySprint's services; an Icchhamati one keeps all.
{
  const ps = (key) => {
    let status = null, passed = false;
    const res = { status(c) { status = c; return this; }, json() { return this; } };
    requireService(key)({ method: 'POST', user: { role: 'retailer', aepsProvider: 'paysprint' } }, res, () => { passed = true; });
    return { status, passed };
  };
  for (const key of ['dmt', 'recharge', 'bbps', 'collect', 'payout']) assert.strictEqual(ps(key).status, 403, `${key} refused on PaySprint`);
  for (const key of ['aeps', 'matm', 'pan', 'itr', 'lead']) assert.ok(ps(key).passed, `${key} allowed on PaySprint`);
}

console.log('requireService: switched-off services refused OK');
