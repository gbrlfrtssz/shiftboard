/* ==========================================================================
   SHIFTBOARD core logic
   Shared by the Google Apps Script backend and the in-browser demo mode.
   Pure rule-based logic. No AI. Times use Australia/Brisbane (UTC+10, no DST).
   ========================================================================== */
var SB = (function () {
  'use strict';

  var TABLES = {
    employees: ['employee_id', 'full_name', 'created_at', 'last_seen_at'],
    offers: ['id', 'type', 'creator_id', 'creator_name', 'shift_date', 'start_time', 'end_time', 'period',
      'pref_date', 'pref_start', 'pref_end', 'pref_period', 'status', 'round',
      'selected_employee_id', 'selected_employee_name', 'selected_proposal_id', 'selected_at',
      'sms_generated_at', 'expires_at', 'last_outcome', 'created_at', 'updated_at', 'client_req_id'],
    interests: ['id', 'offer_id', 'round', 'employee_id', 'employee_name', 'created_at', 'client_req_id'],
    proposals: ['id', 'offer_id', 'round', 'employee_id', 'employee_name', 'shift_date', 'start_time',
      'end_time', 'period', 'is_match', 'created_at', 'client_req_id'],
    notifications: ['id', 'employee_id', 'offer_id', 'type', 'message', 'read', 'created_at'],
    history: ['id', 'offer_id', 'round', 'action', 'actor_id', 'actor_name', 'details', 'created_at']
  };
  var KEYS = { employees: 'employee_id' }; // everything else uses "id"

  var ACTIVE = ['available', 'interest_received', 'selected'];
  var OPEN = ['available', 'interest_received'];
  var TYPES = ['giveaway', 'pickup', 'swap'];
  var PERIODS_WEEKDAY = ['Breakfast', 'Dinner'];
  var PERIODS_WEEKEND = ['Breakfast', 'Lunch', 'Dinner'];
  var TZ_OFFSET_MS = 10 * 3600000; // Australia/Brisbane
  var EXPIRY_MS = 4 * 3600000;     // offers expire 4 hours before shift start

  var TYPE_LABEL = { giveaway: 'Giveaway', pickup: 'Pick Up', swap: 'Swap' };
  var STATUS_LABEL = {
    available: 'Available',
    interest_received: 'Interest Received',
    selected: 'Selected / Awaiting Supervisor Approval',
    completed: 'Completed',
    not_completed: 'Not Completed',
    expired: 'Expired',
    cancelled: 'Cancelled'
  };
  var DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var DAYS_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  /* ---------- small helpers ---------- */
  function err(code, message, extra) {
    var e = new Error(message);
    e.code = code;
    e.extra = extra || null;
    return e;
  }
  function newId(prefix) {
    return prefix + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }
  function iso(ms) { return new Date(ms).toISOString(); }
  function str(v) { return v == null ? '' : String(v).trim(); }
  function cleanName(v) { return str(v).replace(/\s+/g, ' ').slice(0, 60); }
  function cleanId(v) { return str(v).replace(/\s+/g, '').toUpperCase().slice(0, 30); }
  function int(v) { var n = parseInt(v, 10); return isNaN(n) ? 0 : n; }
  function inArr(a, v) { return a.indexOf(v) !== -1; }

  function validDate(d) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
    var p = d.split('-');
    var dt = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2]));
    return dt.getUTCFullYear() === +p[0] && dt.getUTCMonth() === +p[1] - 1 && dt.getUTCDate() === +p[2];
  }
  function validTime(t) { return /^([01]\d|2[0-3]):[0-5]\d$/.test(t); }
  function dayOfWeek(d) { var p = d.split('-'); return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])).getUTCDay(); }
  function isWeekend(d) { var w = dayOfWeek(d); return w === 0 || w === 6; }
  function periodsFor(d) { return validDate(d) && isWeekend(d) ? PERIODS_WEEKEND : PERIODS_WEEKDAY; }

  /** UTC milliseconds for a Brisbane local date + time */
  function shiftStartMs(date, time) {
    var d = date.split('-'), t = time.split(':');
    return Date.UTC(+d[0], +d[1] - 1, +d[2], +t[0], +t[1]) - TZ_OFFSET_MS;
  }
  /** 4 hours before the shift. A pick up request with no time closes at the start of that day. */
  function expiresAtIso(date, time) { return time ? iso(shiftStartMs(date, time) - EXPIRY_MS) : iso(shiftStartMs(date, '00:00')); }
  function usesProposals(o) { return o.type === 'swap' || o.type === 'pickup'; }
  /** Brisbane local "YYYY-MM-DD" for a UTC ms timestamp */
  function brisbaneDate(ms) { return new Date(ms + TZ_OFFSET_MS).toISOString().slice(0, 10); }
  function addDays(date, n) {
    var p = date.split('-');
    return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2] + n)).toISOString().slice(0, 10);
  }

  function fmtDate(d, long) {
    if (!validDate(d)) return d || '';
    var p = d.split('-');
    var w = dayOfWeek(d);
    return (long ? DAYS_LONG[w] : DAYS[w]) + ' ' + (+p[2]) + ' ' + MONTHS[+p[1] - 1];
  }
  function fmtTime(t) {
    if (!validTime(t)) return t || '';
    var h = +t.slice(0, 2), m = t.slice(3);
    var ap = h >= 12 ? 'PM' : 'AM';
    var h12 = h % 12 === 0 ? 12 : h % 12;
    return h12 + ':' + m + ' ' + ap;
  }
  /** Format a Brisbane date-time from an ISO string, e.g. "1:30 PM, Wed 24 Dec" */
  function fmtDateTime(isoStr) {
    if (!isoStr) return '';
    var local = new Date(new Date(isoStr).getTime() + TZ_OFFSET_MS).toISOString();
    return fmtTime(local.slice(11, 16)) + ', ' + fmtDate(local.slice(0, 10));
  }
  function fmtShift(date, start, end, period, long) {
    // only the start time is used; long form reads naturally in SMS ("Sunday 3 Jan starting at 6:30 AM")
    var s = fmtDate(date, long) + (start ? (long ? ' starting at ' : ', ') + fmtTime(start) : (long ? ', any time' : ', any time'));
    if (period) s += ' (' + period + ')';
    return s;
  }
  function offerShift(o, long) { return fmtShift(o.shift_date, o.start_time, o.end_time, o.period, long); }
  function proposalShift(p, long) { return fmtShift(p.shift_date, p.start_time, p.end_time, p.period, long); }
  function hasPreference(o) { return !!(o.pref_date || o.pref_start || o.pref_period); }
  function preferenceText(o) {
    if (!hasPreference(o)) return 'Open to any shift';
    var parts = [];
    if (o.pref_date) parts.push(fmtDate(o.pref_date));
    if (o.pref_start) parts.push(fmtTime(o.pref_start));
    if (o.pref_period) parts.push(parts.length ? '(' + o.pref_period + ')' : o.pref_period + ' shift');
    return parts.join(', ').replace(', (', ' (');
  }

  /** Does a proposed shift match the creator's preferred shift? */
  function isMatch(offer, p) {
    if (offer.type === 'pickup') { // the shift offered must fit the requested day/time
      if (p.shift_date !== offer.shift_date) return false;
      if (offer.start_time && offer.start_time !== p.start_time) return false;
      if (offer.period && offer.period !== p.period) return false;
      return true;
    }
    if (!hasPreference(offer)) return true; // no preference = any shift is fine
    if (offer.pref_date && offer.pref_date !== p.shift_date) return false;
    if (offer.pref_start && offer.pref_start !== p.start_time) return false;
    if (offer.pref_period && offer.pref_period !== p.period) return false;
    return true;
  }

  /* ---------- SMS drafts (rule-based templates) ---------- */
  function smsDrafts(offer, proposal) {
    var A = offer.creator_name, Aid = offer.creator_id;
    var B = offer.selected_employee_name, Bid = offer.selected_employee_id;
    var shiftA = offerShift(offer, true);
    var sign = function (n, id) { return '\n\n' + n + ' (ID ' + id + ')'; };
    var creatorMsg, otherMsg;
    if (offer.type === 'giveaway') {
      creatorMsg = 'Hi team,\n\nI would like to give away my shift on ' + shiftA + ' to ' + B + ' (ID ' + Bid + ').\n\n' +
        B + ' will also message about this request shortly. Could you please let us know if this can be approved?\n\nThank you!' + sign(A, Aid);
      otherMsg = 'Hi team,\n\nI would like to pick up ' + A + '\'s shift on ' + shiftA + '.\n\n' +
        A + ' will also message about this request shortly. Could you please let us know if this can be approved?\n\nThank you!' + sign(B, Bid);
    } else if (offer.type === 'pickup') {
      // A asked to pick up a shift; B gives their shift to A
      var shiftP = proposal ? proposalShift(proposal, true) : shiftA;
      creatorMsg = 'Hi team,\n\nI would like to pick up ' + B + '\'s shift on ' + shiftP + '.\n\n' +
        B + ' will also message about this request shortly. Could you please let us know if this can be approved?\n\nThank you!' + sign(A, Aid);
      otherMsg = 'Hi team,\n\nI would like to give away my shift on ' + shiftP + ' to ' + A + ' (ID ' + Aid + ').\n\n' +
        A + ' will also message about this request shortly. Could you please let us know if this can be approved?\n\nThank you!' + sign(B, Bid);
    } else {
      var shiftB = proposal ? proposalShift(proposal, true) : '[shift]';
      creatorMsg = 'Hi team,\n\nI would like to request a shift swap with ' + B + ' (ID ' + Bid + ').\n\n' +
        '- I would work ' + B + '\'s shift on ' + shiftB + '\n- ' + B + ' would work my shift on ' + shiftA + '\n\n' +
        B + ' will also message about this request shortly. Could you please let us know if this swap can be approved?\n\nThank you!' + sign(A, Aid);
      otherMsg = 'Hi team,\n\nI would like to request a shift swap with ' + A + ' (ID ' + Aid + ').\n\n' +
        '- I would work ' + A + '\'s shift on ' + shiftA + '\n- ' + A + ' would work my shift on ' + shiftB + '\n\n' +
        A + ' will also message about this request shortly. Could you please let us know if this swap can be approved?\n\nThank you!' + sign(B, Bid);
    }
    return {
      creator: { name: A, id: Aid, text: creatorMsg },
      other: { name: B, id: Bid, text: otherMsg }
    };
  }

  /* ---------- engine bound to a store ----------
     store API: all(table) -> array of row objects (strings)
                insert(table, obj)
                update(table, key, patch) */
  function Engine(store, nowMs) {
    this.s = store;
    this.now = nowMs;
  }
  Engine.prototype.find = function (table, key) {
    var k = KEYS[table] || 'id';
    var rows = this.s.all(table);
    for (var i = 0; i < rows.length; i++) if (rows[i][k] === key) return rows[i];
    return null;
  };
  Engine.prototype.where = function (table, fn) { return this.s.all(table).filter(fn); };
  Engine.prototype.log = function (offer, action, actor, details) {
    this.s.insert('history', {
      id: newId('h'), offer_id: offer.id, round: offer.round, action: action,
      actor_id: actor ? actor.employee_id : 'system', actor_name: actor ? actor.full_name : 'SHIFTBOARD',
      details: details || '', created_at: iso(this.now)
    });
  };
  Engine.prototype.notify = function (employeeId, offer, type, message) {
    if (!employeeId) return;
    this.s.insert('notifications', {
      id: newId('n'), employee_id: employeeId, offer_id: offer ? offer.id : '', type: type,
      message: message, read: '0', created_at: iso(this.now)
    });
  };
  Engine.prototype.touch = function (offer, patch) {
    patch.updated_at = iso(this.now);
    this.s.update('offers', offer.id, patch);
    for (var k in patch) offer[k] = patch[k];
  };
  /** Employees involved in the current round (interests or proposals) */
  Engine.prototype.candidates = function (offer, round) {
    var r = String(round == null ? offer.round : round);
    var table = usesProposals(offer) ? 'proposals' : 'interests';
    var seen = {}, out = [];
    this.where(table, function (x) { return x.offer_id === offer.id && String(x.round) === r; })
      .forEach(function (x) { if (!seen[x.employee_id]) { seen[x.employee_id] = 1; out.push(x.employee_id); } });
    return out;
  };
  Engine.prototype.actor = function (req) {
    var id = cleanId(req.actor && req.actor.employee_id);
    if (!id) throw err('NO_ACTOR', 'Please sign in again.');
    var emp = this.find('employees', id);
    if (!emp) throw err('NO_ACTOR', 'Employee not found. Please sign in again.');
    return emp;
  };
  Engine.prototype.offer = function (id) {
    var o = this.find('offers', str(id));
    if (!o) throw err('NOT_FOUND', 'This offer could not be found.');
    return o;
  };
  Engine.prototype.byReq = function (table, reqId) {
    if (!reqId) return null;
    var rows = this.where(table, function (r) { return r.client_req_id === reqId; });
    return rows[0] || null;
  };

  /** Expire open offers whose expiry time has passed. Returns number expired. */
  Engine.prototype.sweep = function () {
    var self = this, count = 0;
    this.where('offers', function (o) {
      return inArr(OPEN, o.status) && o.expires_at && new Date(o.expires_at).getTime() <= self.now;
    }).forEach(function (o) {
      var cands = self.candidates(o);
      self.touch(o, { status: 'expired' });
      self.log(o, 'expired', null, 'Expired automatically 4 hours before the shift start.');
      self.notify(o.creator_id, o, 'expired', 'Your ' + TYPE_LABEL[o.type] + ' offer for ' + offerShift(o) + ' has expired.');
      cands.forEach(function (c) {
        self.notify(c, o, 'expired', 'An offer you responded to has expired: ' + TYPE_LABEL[o.type] + ', ' + offerShift(o) + '.');
      });
      count++;
    });
    return count;
  };
  Engine.prototype.needsSweep = function () {
    var self = this;
    return this.s.all('offers').some(function (o) {
      return inArr(OPEN, o.status) && o.expires_at && new Date(o.expires_at).getTime() <= self.now;
    });
  };

  /** Active shifts this employee is already involved in (for conflict warnings) */
  Engine.prototype.conflicts = function (employeeId, date, start) {
    var self = this, out = [];
    var same = function (d, s) { return d === date && s === start; };
    this.s.all('offers').forEach(function (o) {
      if (!inArr(ACTIVE, o.status)) return;
      if (o.creator_id === employeeId && o.type !== 'pickup' && same(o.shift_date, o.start_time)) {
        out.push({ offer_id: o.id, text: 'Your ' + TYPE_LABEL[o.type] + ' offer for ' + offerShift(o) + ' (' + STATUS_LABEL[o.status] + ')' });
      }
      if (usesProposals(o)) {
        self.where('proposals', function (p) {
          return p.offer_id === o.id && String(p.round) === String(o.round) && p.employee_id === employeeId &&
            same(p.shift_date, p.start_time) && (o.status !== 'selected' || o.selected_proposal_id === p.id);
        }).forEach(function () {
          out.push({ offer_id: o.id, text: (o.type === 'swap' ? 'Your swap proposal to ' : 'Your shift offered to ') + o.creator_name + ' (' + STATUS_LABEL[o.status] + ')' });
        });
      }
    });
    return out;
  };

  /* ---------- actions ---------- */
  Engine.prototype.login = function (req) {
    var name = cleanName(req.full_name), id = cleanId(req.employee_id);
    if (name.length < 2) throw err('VALIDATION', 'Please enter your full name.');
    if (!id) throw err('VALIDATION', 'Please enter your Employee ID.');
    var emp = this.find('employees', id);
    if (!emp) {
      emp = { employee_id: id, full_name: name, created_at: iso(this.now), last_seen_at: iso(this.now) };
      this.s.insert('employees', emp);
      return { employee: { employee_id: id, full_name: name }, created: true };
    }
    if (emp.full_name.toLowerCase() !== name.toLowerCase() && !req.confirm) {
      throw err('NAME_MISMATCH', 'This Employee ID is already registered under a different name.', { registered_name: emp.full_name });
    }
    this.s.update('employees', id, { last_seen_at: iso(this.now) });
    return { employee: { employee_id: id, full_name: emp.full_name }, created: false };
  };

  Engine.prototype.sync = function (req) {
    var id = cleanId(req.actor && req.actor.employee_id);
    var cutoff = addDays(brisbaneDate(this.now), -45);
    var mine = {};
    var self = this;
    this.s.all('interests').forEach(function (x) { if (x.employee_id === id) mine[x.offer_id] = 1; });
    this.s.all('proposals').forEach(function (x) { if (x.employee_id === id) mine[x.offer_id] = 1; });
    var offers = this.s.all('offers').filter(function (o) {
      return o.shift_date >= cutoff || o.creator_id === id || o.selected_employee_id === id || mine[o.id];
    });
    var ids = {};
    offers.forEach(function (o) { ids[o.id] = 1; });
    var pick = function (t) { return self.s.all(t).filter(function (x) { return ids[x.offer_id]; }); };
    var notes = this.s.all('notifications').filter(function (n) { return n.employee_id === id && n.read !== '2'; }); // '2' = cleared
    notes = notes.slice(-150);
    return {
      server_time: iso(this.now),
      offers: offers, interests: pick('interests'), proposals: pick('proposals'),
      history: pick('history'), notifications: notes
    };
  };

  Engine.prototype.createOffer = function (req) {
    var me = this.actor(req);
    var dup = this.byReq('offers', req.client_req_id);
    if (dup) return { offer: dup, duplicate: true };
    var type = str(req.type);
    if (!inArr(TYPES, type)) throw err('VALIDATION', 'Please choose an offer type.');
    var o = {
      shift_date: str(req.shift_date), start_time: str(req.start_time), end_time: '', period: str(req.period),
      pref_date: '', pref_start: '', pref_end: '', pref_period: ''
    };
    if (!validDate(o.shift_date)) throw err('VALIDATION', 'Please enter a valid shift date.');
    var anyTime = type === 'pickup' && !o.start_time;
    if (!anyTime && !validTime(o.start_time)) throw err('VALIDATION', 'Please enter a valid start time.');
    if (o.period && !inArr(PERIODS_WEEKEND, o.period)) throw err('VALIDATION', 'Invalid shift period.');
    if (type === 'swap') {
      o.pref_date = str(req.pref_date); o.pref_start = str(req.pref_start);
      o.pref_period = str(req.pref_period);
      if (o.pref_date && !validDate(o.pref_date)) throw err('VALIDATION', 'Please enter a valid preferred date.');
      if (o.pref_start && !validTime(o.pref_start)) throw err('VALIDATION', 'Please enter a valid preferred start time.');
      if (o.pref_period && !inArr(PERIODS_WEEKEND, o.pref_period)) throw err('VALIDATION', 'Invalid preferred period.');
    }
    var expires = expiresAtIso(o.shift_date, o.start_time);
    if (new Date(expires).getTime() <= this.now) {
      throw err('TOO_LATE', anyTime ? 'That day has already started, so this request can no longer be published.'
        : 'This shift starts in less than 4 hours (or has already started), so it can no longer be published.');
    }
    if (!req.force && type !== 'pickup') {
      var c = this.conflicts(me.employee_id, o.shift_date, o.start_time);
      if (c.length) throw err('CONFLICT', 'This shift is already involved in another active negotiation.', { conflicts: c });
    }
    var offer = {
      id: newId('of'), type: type, creator_id: me.employee_id, creator_name: me.full_name,
      shift_date: o.shift_date, start_time: o.start_time, end_time: o.end_time, period: o.period,
      pref_date: o.pref_date, pref_start: o.pref_start, pref_end: o.pref_end, pref_period: o.pref_period,
      status: 'available', round: '1', selected_employee_id: '', selected_employee_name: '', selected_proposal_id: '',
      selected_at: '', sms_generated_at: '', expires_at: expires, last_outcome: '',
      created_at: iso(this.now), updated_at: iso(this.now), client_req_id: str(req.client_req_id)
    };
    this.s.insert('offers', offer);
    this.log(offer, 'created', me, TYPE_LABEL[type] + ' offer published' + (req.force ? ' (conflict warning acknowledged)' : '') + '.');
    return { offer: offer };
  };

  Engine.prototype.assertOpen = function (o) {
    if (!inArr(OPEN, o.status)) {
      throw err('NOT_OPEN', 'This offer is no longer open (' + STATUS_LABEL[o.status] + ').');
    }
    if (new Date(o.expires_at).getTime() <= this.now) throw err('NOT_OPEN', 'This offer has expired.');
  };

  Engine.prototype.expressInterest = function (req) {
    var me = this.actor(req);
    var o = this.offer(req.offer_id);
    if (o.type !== 'giveaway') throw err('VALIDATION', o.type === 'swap' ? 'Use "Propose a Swap" for swap offers.' : 'Use "Offer My Shift" for pick up requests.');
    var dup = this.byReq('interests', req.client_req_id);
    if (dup) return { interest: dup, duplicate: true };
    this.assertOpen(o);
    if (o.creator_id === me.employee_id) throw err('VALIDATION', 'You cannot express interest in your own offer.');
    var existing = this.where('interests', function (x) {
      return x.offer_id === o.id && String(x.round) === String(o.round) && x.employee_id === me.employee_id;
    });
    if (existing.length) return { interest: existing[0], duplicate: true };
    var it = {
      id: newId('in'), offer_id: o.id, round: o.round, employee_id: me.employee_id, employee_name: me.full_name,
      created_at: iso(this.now), client_req_id: str(req.client_req_id)
    };
    this.s.insert('interests', it);
    if (o.status === 'available') this.touch(o, { status: 'interest_received' });
    this.log(o, 'interest', me, me.full_name + ' (ID ' + me.employee_id + ') expressed interest.');
    this.notify(o.creator_id, o, 'interest', me.full_name + ' is interested in your ' + TYPE_LABEL[o.type] + ' offer for ' + offerShift(o) + '.');
    return { interest: it };
  };

  Engine.prototype.submitProposal = function (req) {
    var me = this.actor(req);
    var o = this.offer(req.offer_id);
    if (!usesProposals(o)) throw err('VALIDATION', 'Use "I\'m Interested" for giveaways.');
    var dup = this.byReq('proposals', req.client_req_id);
    if (dup) return { proposal: dup, duplicate: true };
    this.assertOpen(o);
    if (o.creator_id === me.employee_id) throw err('VALIDATION', 'You cannot respond to your own offer.');
    var p = { shift_date: str(req.shift_date), start_time: str(req.start_time), end_time: '', period: str(req.period) };
    if (!validDate(p.shift_date)) throw err('VALIDATION', 'Please enter a valid date for your shift.');
    if (!validTime(p.start_time)) throw err('VALIDATION', 'Please enter a valid start time.');
    if (p.period && !inArr(PERIODS_WEEKEND, p.period)) throw err('VALIDATION', 'Invalid shift period.');
    if (shiftStartMs(p.shift_date, p.start_time) <= this.now) throw err('VALIDATION', 'Your shift has already started or passed.');
    if (o.type === 'swap' && p.shift_date === o.shift_date && p.start_time === o.start_time) throw err('VALIDATION', 'That is the same shift as the one offered.');
    if (o.type === 'pickup' && p.shift_date !== o.shift_date) throw err('VALIDATION', 'Your shift must be on ' + fmtDate(o.shift_date) + ', the day requested.');
    if (shiftStartMs(p.shift_date, p.start_time) - EXPIRY_MS <= this.now) throw err('VALIDATION', 'Your shift starts in less than 4 hours, so it is too late to arrange.');
    var same = this.where('proposals', function (x) {
      return x.offer_id === o.id && String(x.round) === String(o.round) && x.employee_id === me.employee_id &&
        x.shift_date === p.shift_date && x.start_time === p.start_time;
    });
    if (same.length) return { proposal: same[0], duplicate: true };
    if (!req.force) {
      var c = this.conflicts(me.employee_id, p.shift_date, p.start_time);
      if (c.length) throw err('CONFLICT', 'This shift is already involved in another active negotiation.', { conflicts: c });
    }
    var pr = {
      id: newId('pr'), offer_id: o.id, round: o.round, employee_id: me.employee_id, employee_name: me.full_name,
      shift_date: p.shift_date, start_time: p.start_time, end_time: p.end_time, period: p.period,
      is_match: isMatch(o, p) ? '1' : '0', created_at: iso(this.now), client_req_id: str(req.client_req_id)
    };
    this.s.insert('proposals', pr);
    if (o.status === 'available') this.touch(o, { status: 'interest_received' });
    if (o.type === 'swap') {
      this.log(o, 'proposal', me, me.full_name + ' (ID ' + me.employee_id + ') proposed ' + proposalShift(pr) +
        (pr.is_match === '1' ? ' (matches preference).' : ' (alternative offer).'));
      this.notify(o.creator_id, o, 'proposal', me.full_name + ' proposed a swap for your shift on ' + offerShift(o) + ': ' + proposalShift(pr) + '.');
    } else {
      this.log(o, 'shift_offered', me, me.full_name + ' (ID ' + me.employee_id + ') offered their shift: ' + proposalShift(pr) + '.');
      this.notify(o.creator_id, o, 'proposal', me.full_name + ' can give you a shift for your pick up request: ' + proposalShift(pr) + '.');
    }
    return { proposal: pr };
  };

  Engine.prototype.creatorOnly = function (me, o) {
    if (o.creator_id !== me.employee_id) throw err('FORBIDDEN', 'Only the person who created this offer can do this.');
  };

  Engine.prototype.selectCandidate = function (req) {
    var me = this.actor(req);
    var o = this.offer(req.offer_id);
    this.creatorOnly(me, o);
    if (o.status === 'selected' && (o.selected_proposal_id ? o.selected_proposal_id === str(req.proposal_id)
      : o.selected_employee_id === cleanId(req.employee_id))) {
      return { offer: o, duplicate: true }; // same selection sent twice (double click / retry)
    }
    this.assertOpen(o);
    var chosenId, chosenName, proposalId = '';
    if (usesProposals(o)) {
      var p = this.find('proposals', str(req.proposal_id));
      if (!p || p.offer_id !== o.id || String(p.round) !== String(o.round)) throw err('VALIDATION', 'Please choose a valid option from the list.');
      if (shiftStartMs(p.shift_date, p.start_time) - EXPIRY_MS <= this.now) throw err('VALIDATION', 'That shift starts in less than 4 hours, so it is too late to arrange.');
      chosenId = p.employee_id; chosenName = p.employee_name; proposalId = p.id;
    } else {
      var target = cleanId(req.employee_id);
      var it = this.where('interests', function (x) {
        return x.offer_id === o.id && String(x.round) === String(o.round) && x.employee_id === target;
      })[0];
      if (!it) throw err('VALIDATION', 'Please choose an employee from the interested list.');
      chosenId = it.employee_id; chosenName = it.employee_name;
    }
    var others = this.candidates(o).filter(function (c) { return c !== chosenId; });
    var t = iso(this.now);
    this.touch(o, {
      status: 'selected', selected_employee_id: chosenId, selected_employee_name: chosenName,
      selected_proposal_id: proposalId, selected_at: t, sms_generated_at: t
    });
    var detail = chosenName + ' (ID ' + chosenId + ') was selected';
    if (proposalId) detail += (o.type === 'swap' ? ' with the proposed shift ' : ' to give their shift ') + proposalShift(this.find('proposals', proposalId));
    this.log(o, 'selected', me, detail + '.');
    this.log(o, 'sms_generated', me, 'SMS drafts generated for both employees. Awaiting supervisor approval.');
    this.notify(chosenId, o, 'selected', me.full_name + ' selected you for their ' + TYPE_LABEL[o.type] + ' offer (' + offerShift(o) +
      '). Open the offer to copy your SMS draft. This is not official until your supervisor approves.');
    this.notify(me.employee_id, o, 'selected', 'You selected ' + chosenName + '. Your SMS draft is ready to copy and send to your supervisor.');
    var self = this;
    others.forEach(function (c) {
      self.notify(c, o, 'status', o.creator_name + ' selected another employee for ' + TYPE_LABEL[o.type] + ' ' + offerShift(o) +
        '. If it does not go ahead, the offer may become available again.');
    });
    return { offer: o };
  };

  Engine.prototype.markCompleted = function (req) {
    var me = this.actor(req);
    var o = this.offer(req.offer_id);
    this.creatorOnly(me, o);
    if (o.status === 'completed') return { offer: o, duplicate: true };
    if (o.status !== 'selected') throw err('NOT_SELECTED', 'Only a selected arrangement can be marked as completed.');
    this.touch(o, { status: 'completed', last_outcome: 'completed' });
    this.log(o, 'completed', me, 'Marked as Completed by the creator (reported supervisor approval). Not verified by the company.');
    this.notify(o.selected_employee_id, o, 'completed', o.creator_name + ' reported that the supervisor approved the arrangement for ' +
      offerShift(o) + '. Always check your official roster.');
    return { offer: o };
  };

  Engine.prototype.markNotCompleted = function (req) {
    var me = this.actor(req);
    var o = this.offer(req.offer_id);
    this.creatorOnly(me, o);
    if (o.status !== 'selected') throw err('NOT_SELECTED', 'Only a selected arrangement can be marked as not completed.');
    var prevSel = o.selected_employee_id, prevName = o.selected_employee_name;
    var prevCands = this.candidates(o);
    var expired = new Date(o.expires_at).getTime() <= this.now;
    this.log(o, 'not_completed', me, 'Marked as Not Completed by the creator. Previous selection: ' + prevName + ' (ID ' + prevSel + ').');
    this.touch(o, {
      status: expired ? 'expired' : 'available', round: String(int(o.round) + 1),
      selected_employee_id: '', selected_employee_name: '', selected_proposal_id: '', selected_at: '', sms_generated_at: '',
      last_outcome: 'not_completed'
    });
    if (expired) this.log(o, 'expired', null, 'Could not reopen because the offer passed its expiry time.');
    else this.log(o, 'reopened', null, 'Offer returned to Available. Employees can express interest again.');
    this.notify(prevSel, o, 'not_completed', o.creator_name + ' marked the arrangement for ' + offerShift(o) + ' as Not Completed.');
    var self = this;
    if (!expired) {
      prevCands.filter(function (c) { return c !== prevSel; }).forEach(function (c) {
        self.notify(c, o, 'reopened', 'An offer you responded to is available again: ' + TYPE_LABEL[o.type] + ', ' + offerShift(o) + '. You can express interest again.');
      });
    }
    return { offer: o };
  };

  Engine.prototype.cancelOffer = function (req) {
    var me = this.actor(req);
    var o = this.offer(req.offer_id);
    this.creatorOnly(me, o);
    if (o.status === 'cancelled') return { offer: o, duplicate: true };
    if (!inArr(ACTIVE, o.status)) throw err('NOT_OPEN', 'This offer can no longer be cancelled.');
    var cands = this.candidates(o);
    this.touch(o, { status: 'cancelled' });
    this.log(o, 'cancelled', me, 'Offer withdrawn by the creator.');
    var self = this;
    cands.forEach(function (c) {
      self.notify(c, o, 'cancelled', o.creator_name + ' cancelled their ' + TYPE_LABEL[o.type] + ' offer for ' + offerShift(o) + '.');
    });
    return { offer: o };
  };

  Engine.prototype.markRead = function (req) {
    var me = this.actor(req);
    var ids = req.ids || null, self = this, n = 0;
    this.where('notifications', function (x) {
      return x.employee_id === me.employee_id && x.read !== '1' && x.read !== '2' && (!ids || ids.indexOf(x.id) !== -1);
    }).forEach(function (x) { self.s.update('notifications', x.id, { read: '1' }); x.read = '1'; n++; });
    return { updated: n };
  };

  /** Hides the employee's notifications from their list (kept in the sheet with read = '2'). */
  Engine.prototype.clearNotifications = function (req) {
    var me = this.actor(req);
    var self = this, n = 0;
    this.where('notifications', function (x) { return x.employee_id === me.employee_id && x.read !== '2'; })
      .forEach(function (x) { self.s.update('notifications', x.id, { read: '2' }); x.read = '2'; n++; });
    return { cleared: n };
  };

  var MUTATING = ['clearNotifications', 'login', 'createOffer', 'expressInterest', 'submitProposal', 'selectCandidate',
    'markCompleted', 'markNotCompleted', 'cancelOffer', 'markRead', 'sweep'];

  /** Single entry point. Returns {ok:true, data} or {ok:false, code, error, extra} */
  function handle(store, req, nowMs) {
    var e = new Engine(store, nowMs);
    try {
      var action = req && req.action;
      if (!action || typeof e[action] !== 'function' || ['find', 'where', 'log', 'notify', 'touch', 'candidates',
        'actor', 'offer', 'byReq', 'assertOpen', 'creatorOnly', 'conflicts', 'needsSweep'].indexOf(action) !== -1) {
        throw err('BAD_ACTION', 'Unknown action.');
      }
      if (action !== 'sweep' && action !== 'login') e.sweep();
      var data = action === 'sweep' ? { expired: e.sweep() } : e[action](req);
      return { ok: true, data: data };
    } catch (ex) {
      return { ok: false, code: ex.code || 'ERROR', error: ex.code ? ex.message : 'Something went wrong: ' + ex.message, extra: ex.extra || null };
    }
  }

  return {
    TABLES: TABLES, KEYS: KEYS, ACTIVE: ACTIVE, OPEN: OPEN, MUTATING: MUTATING,
    TYPE_LABEL: TYPE_LABEL, STATUS_LABEL: STATUS_LABEL, PERIODS_WEEKDAY: PERIODS_WEEKDAY, PERIODS_WEEKEND: PERIODS_WEEKEND,
    handle: handle, Engine: Engine, usesProposals: usesProposals, smsDrafts: smsDrafts, isMatch: isMatch, hasPreference: hasPreference,
    preferenceText: preferenceText, periodsFor: periodsFor, isWeekend: isWeekend, validDate: validDate, validTime: validTime,
    shiftStartMs: shiftStartMs, expiresAtIso: expiresAtIso, brisbaneDate: brisbaneDate, addDays: addDays, dayOfWeek: dayOfWeek,
    fmtDate: fmtDate, fmtTime: fmtTime, fmtDateTime: fmtDateTime, fmtShift: fmtShift, offerShift: offerShift,
    proposalShift: proposalShift, newId: newId, MONTHS: MONTHS, DAYS: DAYS
  };
})();


/* ==========================================================================
   SHIFTBOARD — Google Sheets backend (Apps Script)
   1. Paste this whole file into Apps Script (replace Code.gs).
   2. Run the "setup" function once and authorise it.
   3. Deploy > New deployment > Web app (Execute as: Me, Who has access: Anyone).
   ========================================================================== */

/** The SHIFTBOARD Data spreadsheet. Leave empty if this script is inside the spreadsheet (Extensions > Apps Script). */
var SHEET_ID = '__SHEET_ID__';
function sbBook_() {
  return SHEET_ID && SHEET_ID.indexOf('__') !== 0 ? SpreadsheetApp.openById(SHEET_ID) : SpreadsheetApp.getActiveSpreadsheet();
}

/** Reads and writes rows on the sheets. Everything is stored as plain text. */
function SheetStore(ss) {
  this.ss = ss;
  this.cache = {};
  this.sheets = {};
}
SheetStore.prototype.sheet = function (t) {
  if (!this.sheets[t]) {
    var sh = this.ss.getSheetByName(t);
    if (!sh) throw new Error('Missing sheet "' + t + '". Run the setup function first.');
    this.sheets[t] = sh;
  }
  return this.sheets[t];
};
SheetStore.prototype.all = function (t) {
  if (this.cache[t]) return this.cache[t];
  var cols = SB.TABLES[t], sh = this.sheet(t), last = sh.getLastRow(), rows = [];
  if (last > 1) {
    var values = sh.getRange(2, 1, last - 1, cols.length).getValues();
    for (var i = 0; i < values.length; i++) {
      var r = { _row: i + 2 };
      for (var j = 0; j < cols.length; j++) r[cols[j]] = values[i][j] == null ? '' : String(values[i][j]);
      rows.push(r);
    }
  }
  this.cache[t] = rows;
  return rows;
};
function sbCell_(v) {
  var s = v == null ? '' : String(v);
  return /^[=+\-@]/.test(s) ? "'" + s : s; // stop text being read as a formula
}
SheetStore.prototype.insert = function (t, obj) {
  var cols = SB.TABLES[t], sh = this.sheet(t);
  var rows = this.all(t);
  var at = sh.getLastRow() + 1;
  if (at > sh.getMaxRows()) sh.insertRowsAfter(sh.getMaxRows(), 500);
  sh.getRange(at, 1, 1, cols.length).setNumberFormat('@')
    .setValues([cols.map(function (c) { return sbCell_(obj[c]); })]);
  var r = { _row: at };
  cols.forEach(function (c) { r[c] = obj[c] == null ? '' : String(obj[c]); });
  rows.push(r);
};
SheetStore.prototype.update = function (t, key, patch) {
  var k = SB.KEYS[t] || 'id', rows = this.all(t), row = null;
  for (var i = 0; i < rows.length; i++) if (rows[i][k] === key) { row = rows[i]; break; }
  if (!row) throw new Error('Row not found in ' + t);
  for (var p in patch) row[p] = patch[p] == null ? '' : String(patch[p]);
  var cols = SB.TABLES[t];
  this.sheet(t).getRange(row._row, 1, 1, cols.length).setValues([cols.map(function (c) { return sbCell_(row[c]); })]);
};

function sbJson_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function doGet() {
  return sbJson_({ ok: true, data: { app: 'SHIFTBOARD', status: 'running', time: new Date().toISOString() } });
}

function doPost(e) {
  var req;
  try { req = JSON.parse(e.postData.contents); } catch (x) { return sbJson_({ ok: false, code: 'BAD_REQUEST', error: 'Invalid request.' }); }
  var ss = sbBook_();
  var mutating = SB.MUTATING.indexOf(req.action) !== -1;
  var lock = null, store = null;
  try {
    if (!mutating) {
      // Read-only sync: only take the lock if something needs to expire.
      store = new SheetStore(ss);
      if (new SB.Engine(store, Date.now()).needsSweep()) { mutating = true; store = null; }
    }
    if (mutating) {
      lock = LockService.getScriptLock();
      if (!lock.tryLock(25000)) return sbJson_({ ok: false, code: 'BUSY', error: 'SHIFTBOARD is busy. Please try again in a moment.' });
    }
    var result = SB.handle(store || new SheetStore(ss), req, Date.now());
    if (mutating) SpreadsheetApp.flush();
    return sbJson_(result);
  } catch (x) {
    return sbJson_({ ok: false, code: 'ERROR', error: 'Server error: ' + x.message });
  } finally {
    if (lock) lock.releaseLock();
  }
}

/** Runs every 10 minutes (time trigger) so offers expire even when nobody has the app open. */
function sweepJob() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return;
  try {
    SB.handle(new SheetStore(sbBook_()), { action: 'sweep' }, Date.now());
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
}

/** Run once from the editor: creates the tabs, headers and the expiry trigger. */
function setup() {
  var ss = sbBook_();
  ss.setSpreadsheetTimeZone('Australia/Brisbane');
  Object.keys(SB.TABLES).forEach(function (t) {
    var cols = SB.TABLES[t];
    var sh = ss.getSheetByName(t) || ss.insertSheet(t);
    if (sh.getMaxColumns() < cols.length) sh.insertColumnsAfter(sh.getMaxColumns(), cols.length - sh.getMaxColumns());
    sh.getRange(1, 1, sh.getMaxRows(), cols.length).setNumberFormat('@'); // plain text: keeps dates/IDs as typed
    sh.getRange(1, 1, 1, cols.length).setValues([cols]).setFontWeight('bold').setBackground('#eef2f6');
    sh.setFrozenRows(1);
  });
  var def = ss.getSheetByName('Sheet1') || ss.getSheetByName('Página1') || ss.getSheetByName('Sheet 1');
  if (def && ss.getSheets().length > Object.keys(SB.TABLES).length) ss.deleteSheet(def);

  ScriptApp.getProjectTriggers().forEach(function (tr) {
    if (tr.getHandlerFunction() === 'sweepJob') ScriptApp.deleteTrigger(tr);
  });
  ScriptApp.newTrigger('sweepJob').timeBased().everyMinutes(10).create();
  Logger.log('SHIFTBOARD setup complete. Now deploy as a Web app.');
}
