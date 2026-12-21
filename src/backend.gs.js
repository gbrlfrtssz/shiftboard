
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
