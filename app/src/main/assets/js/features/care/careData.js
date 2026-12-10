/*
* @file       js/features/care/careData.js
* @description 使用数据采集与只读 API：分类独立加密存储，供人性化关注与后续 AI 调用
* @version     1.1.1
*/
'use strict';
/* @region 设计说明 */
/* 采集边界(固定,不随需求放宽):
   只记录"发生了什么"的计数与时间,不记录"写了什么":
     - 不读笔记标题、正文、标签,不读搜索词,不读剪贴板;
     - 不读应用锁密码、隐私空间密码,也不读任何凭据;
     - 隐私空间(privacy.html)整页不采集。
   存储:
     每个数据集一个独立 key,写入即加密(store.set 内部 encryptString),
     读取由 store.get 解密;数据形状统一为
       {v:版本, days:{'YYYY-MM-DD':{...}}, total:{...}}
     只保留最近 30 天,超出按日期裁剪。
   访问:
     外部只能通过 CareData.api.* 取聚合结果,不直接读写 store——
     这样脱敏规则只有一处实现,后续接 AI 时也只需暴露 api 层。
   口径:
     launch  启动次数、首次/末次启动时间点、按小时分布
     edit    编辑分钟、编辑会话数、深夜编辑分钟
     feature 功能使用计数(设置、搜索、导出、关注等)
     prefs   设置项快照(白名单,不含任何密码类字段) */
const CARE_DATA_VER=1;
const CARE_DATA_DAYS=30;
const CARE_DATA_KEYS={
launch:'cd.launch',
edit:'cd.edit',
feature:'cd.feature',
prefs:'cd.prefs'
};
const CARE_FEATURE_NAMES=['settings','search','export','care','inbox','nightWarn'];
/* @endregion */

/* @region 基础读写 */
function cdOff(){
return !!(typeof window!=='undefined'&&window.__PRIVACY_MODE__);
}
function cdDayKey(ts){
var d=new Date(ts);
function p(n){return n<10?'0'+n:''+n;}
return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate());
}
function cdHHMM(ts){
var d=new Date(ts);
function p(n){return n<10?'0'+n:''+n;}
return p(d.getHours())+':'+p(d.getMinutes());
}
function cdZeroHours(){
var a=[];
for(var i=0;i<24;i++)a.push(0);
return a;
}
function cdBlankDays(){
return {v:CARE_DATA_VER,days:{},total:{}};
}
function cdRead(key,blank){
var raw=null;
try{raw=store.get(key,null);}catch(e){raw=null;}
if(!raw||typeof raw!=='object'||raw.v!==CARE_DATA_VER)return blank();
if(!raw.days||typeof raw.days!=='object')raw.days={};
if(!raw.total||typeof raw.total!=='object')raw.total={};
return raw;
}
function cdWrite(key,obj){
obj.v=CARE_DATA_VER;
try{store.set(key,obj);}catch(e){}
}
function cdTrim(obj){
var keys=Object.keys(obj.days).sort();
while(keys.length>CARE_DATA_DAYS){delete obj.days[keys.shift()];}
return obj;
}
function cdDay(obj,day,seed){
if(!obj.days[day])obj.days[day]=seed;
return obj.days[day];
}
/* @endregion */

/* @region 采集 */
function cdTrackLaunch(src){
if(cdOff())return;
var now=Date.now(),h=new Date(now).getHours(),day=cdDayKey(now);
var o=cdRead(CARE_DATA_KEYS.launch,cdBlankDays);
var d=cdDay(o,day,{n:0,first:'',last:'',hours:cdZeroHours(),src:{}});
if(!d.hours)d.hours=cdZeroHours();
d.n=(d.n||0)+1;
var hm=cdHHMM(now);
if(!d.first)d.first=hm;
d.last=hm;
d.hours[h]=(d.hours[h]||0)+1;
if(src){d.src[src]=(d.src[src]||0)+1;}
var t=o.total;
t.n=(t.n||0)+1;
if(!t.hours)t.hours=cdZeroHours();
t.hours[h]=(t.hours[h]||0)+1;
cdTrim(o);
cdWrite(CARE_DATA_KEYS.launch,o);
}
function cdTrackEdit(minutes,opts){
if(cdOff())return;
var m=Math.max(1,Math.round(minutes||1)),now=Date.now(),day=cdDayKey(now);
var o=cdRead(CARE_DATA_KEYS.edit,cdBlankDays);
var d=cdDay(o,day,{min:0,sessions:0,night:0,lastAt:0});
d.min=(d.min||0)+m;
if(opts&&opts.night)d.night=(d.night||0)+m;
if(opts&&opts.session)d.sessions=(d.sessions||0)+1;
d.lastAt=now;
var t=o.total;
t.min=(t.min||0)+m;
if(opts&&opts.night)t.night=(t.night||0)+m;
if(opts&&opts.session)t.sessions=(t.sessions||0)+1;
cdTrim(o);
cdWrite(CARE_DATA_KEYS.edit,o);
}
/* 功能计数:高频,先进内存,15 秒或页面隐藏时落盘,避免每次点击都写存储 */
var _cdFeat=null,_cdFeatTimer=0;
function cdFlushFeature(){
if(!_cdFeat)return;
var o=cdRead(CARE_DATA_KEYS.feature,cdBlankDays);
var day=cdDayKey(Date.now());
var d=cdDay(o,day,{n:0});
for(var k in _cdFeat){
if(!Object.prototype.hasOwnProperty.call(_cdFeat,k))continue;
d[k]=(d[k]||0)+_cdFeat[k];
o.total[k]=(o.total[k]||0)+_cdFeat[k];
d.n=(d.n||0)+_cdFeat[k];
}
_cdFeat=null;
if(_cdFeatTimer){clearTimeout(_cdFeatTimer);_cdFeatTimer=0;}
cdTrim(o);
cdWrite(CARE_DATA_KEYS.feature,o);
}
function cdTrackFeature(name){
if(cdOff())return;
if(!name)return;
if(!_cdFeat)_cdFeat={};
_cdFeat[name]=(_cdFeat[name]||0)+1;
if(!_cdFeatTimer){
_cdFeatTimer=setTimeout(function(){_cdFeatTimer=0;cdFlushFeature();},15000);
}
}
/* 设置快照:每天最多写一次;白名单刻意不含密码、隐私空间、锁屏等字段 */
var CARE_PREFS_WHITELIST=['humanCare','careNight','careNightEdit','careToast',
'theme','font','side','nav','indentFirst','indentOptimize','smartPunctuation','doubleBack','quickScroll','smartScroll',
'newFocus','shareMode','shareFormat','trashDays','autoCheckUpdate','scrollMemory','ctxFocus'];
function cdSnapshotPrefs(){
if(cdOff())return;
if(typeof settings!=='object'||!settings)return;
var o=cdRead(CARE_DATA_KEYS.prefs,function(){return {v:CARE_DATA_VER,ts:0,snap:null};});
var now=Date.now();
if(o.ts&&cdDayKey(o.ts)===cdDayKey(now)&&o.snap)return;
var snap={};
for(var i=0;i<CARE_PREFS_WHITELIST.length;i++){
var k=CARE_PREFS_WHITELIST[i];
snap[k]=settings[k];
}
o.ts=now;
o.snap=snap;
cdWrite(CARE_DATA_KEYS.prefs,o);
}
/* @endregion */

/* @region 只读 API */
function cdSum(arr){
var s=0;
for(var i=0;i<arr.length;i++)s+=arr[i]||0;
return s;
}
function cdPeakHour(hours){
var best=-1,bi=-1;
for(var i=0;i<(hours?hours.length:0);i++){
if((hours[i]||0)>best){best=hours[i]||0;bi=i;}
}
return bi;
}
function cdDaysActive(o){
return Object.keys(o.days||{}).length;
}
const CareData={
trackLaunch:cdTrackLaunch,
trackEdit:cdTrackEdit,
trackFeature:cdTrackFeature,
snapshotPrefs:cdSnapshotPrefs,
flush:cdFlushFeature,
api:{
launch(){
var o=cdRead(CARE_DATA_KEYS.launch,cdBlankDays);
var days=o.days||{},keys=Object.keys(days).sort();
var firstDay=keys.length?keys[0]:'';
var recent=keys.slice(-7).map(function(k){return days[k].n||0;});
var firsts=keys.slice(-7).map(function(k){return days[k].first||'';}).filter(Boolean);
return {
total:o.total.n||0,
days:keys.length,
lastAt:(keys.length?days[keys[keys.length-1]].last:'')||'',
peakHour:cdPeakHour(o.total.hours),
avgPerDay:keys.length?Math.round((o.total.n||0)/keys.length*10)/10:0,
avgLastWeek:recent.length?Math.round(cdSum(recent)/recent.length*10)/10:0,
firstLaunch:firsts.length?firsts[0]:'',
firstDay:firstDay,
recentDays:recent
};
},
edit(){
var o=cdRead(CARE_DATA_KEYS.edit,cdBlankDays);
var keys=Object.keys(o.days||{}).sort();
var last=keys.slice(-7).map(function(k){return o.days[k].min||0;});
return {
totalMin:o.total.min||0,
nightMin:o.total.night||0,
sessions:o.total.sessions||0,
days:keys.length,
recentMin:last,
avgMinPerDay:keys.length?Math.round((o.total.min||0)/keys.length*10)/10:0
};
},
feature(){
var o=cdRead(CARE_DATA_KEYS.feature,cdBlankDays);
var total={};
for(var i=0;i<CARE_FEATURE_NAMES.length;i++){
var k=CARE_FEATURE_NAMES[i];
total[k]=o.total[k]||0;
}
return {total:o.total,known:total};
},
prefs(){
var o=cdRead(CARE_DATA_KEYS.prefs,function(){return {v:CARE_DATA_VER,ts:0,snap:null};});
return {ts:o.ts||0,snap:o.snap||null};
},
/* 面向人性化关注的一组判断信号:只做聚合,不返回明细 */
signals(){
var L=this.launch(),E=this.edit();
return {
firstUseDay:L.firstDay,
activeDays:L.days,
avgLaunchPerDay:L.avgPerDay,
habitHour:L.peakHour,
editMinutes:E.totalMin,
nightMinutes:E.nightMin,
nightRatio:E.totalMin?Math.round(E.nightMin/E.totalMin*100)/100:0,
avgEditPerDay:E.avgMinPerDay
};
},
all(){
return {launch:this.launch(),edit:this.edit(),feature:this.feature(),prefs:this.prefs(),signals:this.signals()};
}
},
/* 导出给后续 AI 的整包:已是聚合结果,不含任何笔记内容与凭据 */
exportForAI(){
return Object.assign({v:CARE_DATA_VER,generatedAt:Date.now()},this.api.all());
},
reset(){
try{
store.set(CARE_DATA_KEYS.launch,null);
store.set(CARE_DATA_KEYS.edit,null);
store.set(CARE_DATA_KEYS.feature,null);
store.set(CARE_DATA_KEYS.prefs,null);
}catch(e){}
}
};
/* 页面隐藏时把内存里的功能计数落盘 */
if(typeof document!=='undefined'){
document.addEventListener('visibilitychange',function(){
if(document.hidden)cdFlushFeature();
});
}
/* @endregion */
