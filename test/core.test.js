const fs = require('fs');
const path = require('path');
const assert = require('assert');
eval(fs.readFileSync(path.join(__dirname, '../src/core.js'), 'utf8') + '\nglobal.SB = SB;');

function MemStore() {
  this.t = {};
  for (const k in SB.TABLES) this.t[k] = [];
}
MemStore.prototype.all = function (t) { return this.t[t]; };
MemStore.prototype.insert = function (t, o) { const r = {}; SB.TABLES[t].forEach(c => r[c] = o[c] == null ? '' : String(o[c])); this.t[t].push(r); };
MemStore.prototype.update = function (t, key, patch) {
  const k = SB.KEYS[t] || 'id';
  const r = this.t[t].find(x => x[k] === key);
  for (const p in patch) r[p] = String(patch[p]);
};

const s = new MemStore();
let now = Date.UTC(2026, 11, 22, 0, 0) - 10 * 3600000; // 22 Dec 2026 00:00 Brisbane
const call = (req) => SB.handle(s, req, now);
const ok = (r) => { if (!r.ok) throw new Error(r.code + ': ' + r.error); return r.data; };

const A = { employee_id: 'A100', full_name: 'Ana Silva' };
const B = { employee_id: 'B200', full_name: 'Ben Lee' };
const C = { employee_id: 'C300', full_name: 'Cara Jones' };
[A, B, C].forEach(e => ok(call({ action: 'login', ...e })));

// name mismatch
let r = call({ action: 'login', employee_id: 'a100', full_name: 'Someone Else' });
assert.equal(r.code, 'NAME_MISMATCH');
assert.equal(ok(call({ action: 'login', employee_id: 'a100', full_name: 'Someone Else', confirm: true })).employee.full_name, 'Ana Silva');

// expiry calc: 5:30 PM shift -> 1:30 PM
assert.equal(SB.fmtDateTime(SB.expiresAtIso('2026-12-24', '17:30')), '1:30 PM, Thu 24 Dec');

// giveaway flow
const g = ok(call({ action: 'createOffer', actor: A, type: 'giveaway', shift_date: '2026-12-24', start_time: '17:30', end_time: '22:00', period: 'Dinner', client_req_id: 'r1' })).offer;
// duplicate submit
assert.equal(ok(call({ action: 'createOffer', actor: A, type: 'giveaway', shift_date: '2026-12-24', start_time: '17:30', end_time: '22:00', client_req_id: 'r1' })).duplicate, true);
// conflict warning
r = call({ action: 'createOffer', actor: A, type: 'swap', shift_date: '2026-12-24', start_time: '17:30', end_time: '22:00', client_req_id: 'r2' });
assert.equal(r.code, 'CONFLICT');
assert.ok(r.extra.conflicts.length === 1);
// own interest blocked
assert.equal(call({ action: 'expressInterest', actor: A, offer_id: g.id }).ok, false);
now += 60000; ok(call({ action: 'expressInterest', actor: C, offer_id: g.id, client_req_id: 'i1' }));
now += 60000; ok(call({ action: 'expressInterest', actor: B, offer_id: g.id, client_req_id: 'i2' }));
ok(call({ action: 'expressInterest', actor: B, offer_id: g.id, client_req_id: 'i3' })); // dup
let data = ok(call({ action: 'sync', actor: A }));
let ints = data.interests.filter(i => i.offer_id === g.id);
assert.deepEqual(ints.map(i => i.employee_id), ['C300', 'B200']); // chronological
assert.equal(data.offers.find(o => o.id === g.id).status, 'interest_received');
// B cannot select
assert.equal(call({ action: 'selectCandidate', actor: B, offer_id: g.id, employee_id: 'B200' }).code, 'FORBIDDEN');
// A selects B (not the first)
ok(call({ action: 'selectCandidate', actor: A, offer_id: g.id, employee_id: 'B200' }));
ok(call({ action: 'selectCandidate', actor: A, offer_id: g.id, employee_id: 'B200' })); // double click
data = ok(call({ action: 'sync', actor: B }));
let og = data.offers.find(o => o.id === g.id);
assert.equal(og.status, 'selected');
assert.ok(data.notifications.some(n => n.type === 'selected'));
const sms = SB.smsDrafts(og);
assert.ok(sms.other.text.includes("pick up Ana Silva's shift on Thursday 24 Dec starting at 5:30 PM (Dinner)"));
assert.ok(!/approved\b(?! \?)/.test('') );
// new interest blocked while selected
assert.equal(call({ action: 'expressInterest', actor: C, offer_id: g.id }).code, 'NOT_OPEN');
// not completed -> reopened, history kept
ok(call({ action: 'markNotCompleted', actor: A, offer_id: g.id }));
data = ok(call({ action: 'sync', actor: C }));
og = data.offers.find(o => o.id === g.id);
assert.equal(og.status, 'available'); assert.equal(og.round, '2'); assert.equal(og.last_outcome, 'not_completed');
assert.equal(data.interests.filter(i => i.offer_id === g.id).length, 2); // old interests kept
assert.ok(data.notifications.some(n => n.type === 'reopened'));
ok(call({ action: 'expressInterest', actor: C, offer_id: g.id }));
ok(call({ action: 'selectCandidate', actor: A, offer_id: g.id, employee_id: 'C300' }));
ok(call({ action: 'markCompleted', actor: A, offer_id: g.id }));
data = ok(call({ action: 'sync', actor: A }));
const hist = data.history.filter(h => h.offer_id === g.id).map(h => h.action);
assert.deepEqual(hist, ['created', 'interest', 'interest', 'selected', 'sms_generated', 'not_completed', 'reopened', 'interest', 'selected', 'sms_generated', 'completed']);

// swap flow with match / alternative
const sw = ok(call({ action: 'createOffer', actor: A, type: 'swap', shift_date: '2026-12-23', start_time: '06:30', end_time: '11:00', period: 'Breakfast', pref_date: '2026-12-24', pref_period: 'Dinner' })).offer;
const p1 = ok(call({ action: 'submitProposal', actor: B, offer_id: sw.id, shift_date: '2026-12-24', start_time: '17:00', end_time: '22:00', period: 'Dinner' })).proposal;
const p2 = ok(call({ action: 'submitProposal', actor: C, offer_id: sw.id, shift_date: '2026-12-26', start_time: '11:00', end_time: '15:00', period: 'Lunch' })).proposal;
assert.equal(p1.is_match, '1'); assert.equal(p2.is_match, '0');
ok(call({ action: 'selectCandidate', actor: A, offer_id: sw.id, proposal_id: p2.id }));
data = ok(call({ action: 'sync', actor: A }));
const osw = data.offers.find(o => o.id === sw.id);
const smsS = SB.smsDrafts(osw, data.proposals.find(p => p.id === osw.selected_proposal_id));
assert.ok(smsS.creator.text.includes("I would work Cara Jones's shift on Saturday 26 Dec starting at 11:00 AM (Lunch)"));
assert.ok(smsS.other.text.includes("I would work Ana Silva's shift on Wednesday 23 Dec starting at 6:30 AM (Breakfast)"));
// conflict for C: their proposed shift now in active selected swap
r = call({ action: 'createOffer', actor: C, type: 'giveaway', shift_date: '2026-12-26', start_time: '11:00', end_time: '15:00' });
assert.equal(r.code, 'CONFLICT');
ok(call({ action: 'createOffer', actor: C, type: 'giveaway', shift_date: '2026-12-26', start_time: '11:00', end_time: '15:00', force: true }));

// pick up request: B wants any shift on 28 Dec
const pk = ok(call({ action: 'createOffer', actor: B, type: 'pickup', shift_date: '2026-12-28', start_time: '', end_time: '' })).offer;
assert.equal(SB.fmtDateTime(pk.expires_at), '12:00 AM, Mon 28 Dec');
assert.equal(call({ action: 'expressInterest', actor: A, offer_id: pk.id }).code, 'VALIDATION');
assert.equal(call({ action: 'submitProposal', actor: A, offer_id: pk.id, shift_date: '2026-12-29', start_time: '06:30', end_time: '11:00' }).code, 'VALIDATION'); // wrong day
const r1 = ok(call({ action: 'submitProposal', actor: A, offer_id: pk.id, shift_date: '2026-12-28', start_time: '06:30', end_time: '11:00', period: 'Breakfast' })).proposal;
assert.equal(r1.is_match, '1');
ok(call({ action: 'selectCandidate', actor: B, offer_id: pk.id, proposal_id: r1.id }));
data = ok(call({ action: 'sync', actor: B }));
const opk = data.offers.find(o => o.id === pk.id);
const smsP = SB.smsDrafts(opk, data.proposals.find(p => p.id === opk.selected_proposal_id));
assert.ok(smsP.creator.text.includes("I would like to pick up Ana Silva's shift on Monday 28 Dec starting at 6:30 AM (Breakfast)"));
assert.ok(smsP.other.text.includes("I would like to give away my shift on Monday 28 Dec starting at 6:30 AM (Breakfast) to Ben Lee (ID B200)"));
// A's shift now in a negotiation -> conflict if A tries to give it away again
assert.equal(call({ action: 'createOffer', actor: A, type: 'giveaway', shift_date: '2026-12-28', start_time: '06:30', end_time: '11:00' }).code, 'CONFLICT');
// pick up with a specific time: non-matching response is marked
const pk2 = ok(call({ action: 'createOffer', actor: C, type: 'pickup', shift_date: '2026-12-29', start_time: '17:00', end_time: '22:00', period: 'Dinner' })).offer;
const r2 = ok(call({ action: 'submitProposal', actor: B, offer_id: pk2.id, shift_date: '2026-12-29', start_time: '06:30', end_time: '11:00' })).proposal;
assert.equal(r2.is_match, '0');
// cancel
ok(call({ action: 'cancelOffer', actor: C, offer_id: pk2.id }));
assert.equal(call({ action: 'submitProposal', actor: A, offer_id: pk2.id, shift_date: '2026-12-29', start_time: '17:00', end_time: '22:00' }).code, 'NOT_OPEN');

// expiry: create offer for 27 Dec 17:30, move time to 13:30 that day
const ex = ok(call({ action: 'createOffer', actor: B, type: 'giveaway', shift_date: '2026-12-27', start_time: '17:30', end_time: '22:00' })).offer;
now = Date.UTC(2026, 11, 27, 13, 29) - 10 * 3600000;
ok(call({ action: 'expressInterest', actor: A, offer_id: ex.id }));
now = Date.UTC(2026, 11, 27, 13, 30) - 10 * 3600000;
assert.equal(call({ action: 'expressInterest', actor: C, offer_id: ex.id }).code, 'NOT_OPEN');
data = ok(call({ action: 'sync', actor: B }));
assert.equal(data.offers.find(o => o.id === ex.id).status, 'expired');
assert.ok(data.notifications.some(n => n.type === 'expired'));
// too late to publish
assert.equal(call({ action: 'createOffer', actor: B, type: 'giveaway', shift_date: '2026-12-27', start_time: '17:00', end_time: '22:00' }).code, 'TOO_LATE');
// mark read
assert.ok(ok(call({ action: 'markRead', actor: B })).updated > 0);

// clear notifications
assert.ok(ok(call({ action: 'clearNotifications', actor: B })).cleared > 0);
assert.equal(ok(call({ action: 'sync', actor: B })).notifications.length, 0);
assert.equal(ok(call({ action: 'markRead', actor: B })).updated, 0);
// past offers are no longer sent once their shift day has passed (but stay in the sheet)
now = Date.UTC(2026, 11, 29, 0, 5) - 10 * 3600000; // 29 Dec 00:05 Brisbane
data = ok(call({ action: 'sync', actor: A }));
assert.ok(data.offers.every(o => o.shift_date >= '2026-12-29'));
assert.ok(data.history.every(hh => data.offers.some(o => o.id === hh.offer_id)));
assert.ok(s.all('offers').some(o => o.shift_date < '2026-12-29')); // still stored
console.log('All core tests passed');
