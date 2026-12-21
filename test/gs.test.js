const fs=require('fs');const assert=require('assert');
function Sheet(name){this.name=name;this.rows=[];this.maxRows=1000;this.maxCols=26;}
Sheet.prototype.getLastRow=function(){return this.rows.length};
Sheet.prototype.getMaxRows=function(){return this.maxRows};
Sheet.prototype.getMaxColumns=function(){return this.maxCols};
Sheet.prototype.insertRowsAfter=function(a,n){this.maxRows+=n};
Sheet.prototype.insertColumnsAfter=function(a,n){this.maxCols+=n};
Sheet.prototype.setFrozenRows=function(){};
Sheet.prototype.getRange=function(r,c,nr,nc){const sh=this;return{
 setNumberFormat(){return this},setFontWeight(){return this},setBackground(){return this},
 getValues(){const out=[];for(let i=0;i<nr;i++){const row=sh.rows[r-1+i]||[];out.push(Array.from({length:nc},(_,j)=>row[c-1+j]??''))}return out},
 setValues(v){v.forEach((row,i)=>{const idx=r-1+i;sh.rows[idx]=sh.rows[idx]||[];row.forEach((x,j)=>{sh.rows[idx][c-1+j]=typeof x==='string'&&x[0]==="'"?x.slice(1):x})});return this}}};
const book={sheets:{Sheet1:new Sheet('Sheet1')}};
global.SpreadsheetApp={getActiveSpreadsheet:()=>({setSpreadsheetTimeZone(){},getSheetByName:n=>book.sheets[n]||null,insertSheet:n=>(book.sheets[n]=new Sheet(n)),getSheets:()=>Object.values(book.sheets),deleteSheet:s=>delete book.sheets[s.name]}),flush(){}};
global.LockService={getScriptLock:()=>({tryLock:()=>true,releaseLock(){}})};
global.ContentService={MimeType:{JSON:1},createTextOutput:t=>({setMimeType(){return JSON.parse(t)}})};
const trig=[];global.ScriptApp={getProjectTriggers:()=>trig,deleteTrigger(){},newTrigger:f=>({timeBased:()=>({everyMinutes:()=>({create:()=>trig.push(f)})})})};
global.Logger={log(){}};
eval(fs.readFileSync('dist/Code.gs','utf8')+';global.setup=setup;global.doPost=doPost;global.sweepJob=sweepJob;global.doGet=doGet;');
setup();
assert(!book.sheets.Sheet1);assert.equal(trig[0],'sweepJob');
const post=b=>doPost({postData:{contents:JSON.stringify(b)}});
const A={employee_id:'007',full_name:'Ana =Silva'};
let r=post({action:'login',...A});assert(r.ok,r.error);
assert.equal(post({action:'login',employee_id:'007',full_name:'Ana =Silva'}).ok,true);
const B={employee_id:'B2',full_name:'Ben'};post({action:'login',...B});
r=post({action:'createOffer',actor:A,type:'giveaway',shift_date:'2027-01-20',start_time:'17:30',end_time:'22:00',period:'Dinner'});assert(r.ok,r.error);
const id=r.data.offer.id;
assert(post({action:'expressInterest',actor:B,offer_id:id}).ok);
r=post({action:'selectCandidate',actor:A,offer_id:id,employee_id:'B2'});assert(r.ok,r.error);
r=post({action:'sync',actor:A});assert(r.ok);
const o=r.data.offers[0];assert.equal(o.status,'selected');assert.equal(o.creator_id,'007');assert.equal(o.creator_name,'Ana =Silva');
assert.equal(r.data.history.length,4);
sweepJob();doGet();
console.log('Apps Script mock test passed; rows in offers:',book.sheets.offers.rows.length);
