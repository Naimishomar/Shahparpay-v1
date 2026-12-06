// Run: node src/routes/matm.test.mjs
// Micro ATM goes to the retailer's own provider: an Icchhamati retailer (or one
// stored before a provider was picked, or on the retired 'both') always reaches
// Icchhamati's handler, a PaySprint retailer always PaySprint's.
import assert from 'node:assert';

const { onProvider } = await import('./matm.route.js');

const route = (user, paysprintHandler = () => 'paysprint', icchhamatiHandler = () => 'icchhamati') => {
  let status = null;
  const res = { status(c) { status = c; return this; }, json() { return 'refused'; } };
  const out = onProvider(paysprintHandler, icchhamatiHandler)({ user }, res, () => {});
  return { out, status };
};

assert.strictEqual(route({ role: 'retailer', aepsProvider: 'icchhamati' }).out, 'icchhamati');
assert.strictEqual(route({ role: 'retailer' }).out, 'icchhamati', 'no provider stored means Icchhamati');
assert.strictEqual(route({ role: 'retailer', aepsProvider: 'both' }).out, 'icchhamati', "retired 'both' means Icchhamati");
assert.strictEqual(route({ role: 'retailer', aepsProvider: 'paysprint' }).out, 'paysprint');
// A path one provider does not have is refused, never handed to the other.
assert.strictEqual(route({ role: 'retailer', aepsProvider: 'icchhamati' }, () => 'paysprint', null).status, 404, '/status is PaySprint-only');
assert.strictEqual(route({ role: 'retailer', aepsProvider: 'paysprint' }, null, () => 'icchhamati').status, 404, '/sdk is Icchhamati-only');

console.log('matm route: each retailer reaches only their provider OK');
process.exit(0);
