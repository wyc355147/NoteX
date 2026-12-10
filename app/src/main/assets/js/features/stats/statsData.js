/*
* @file       js/features/stats/statsData.js
* @description 统计口径与增量账本：范围、分桶与聚合计算
* @version     1.7.0
*/
'use strict';
/* @region 模块说明 */
/* 统计层只做一件事:把"我写了什么、写得怎么样"算准,不做任何绘制。
   为什么单独成文件:范围、账本、分桶是统计的唯一真相来源;
   渲染层可以随时改写,口径不该跟着改;纯数据也便于用最小 DOM 桩做测试。

   两个关键设计:
   1) 范围无上限:任何范围都只由"起止时间 + 分桶步长"描述,
      不再出现"最近 20 周""6 个月内"这类硬上限;
      步长随跨度在 日/周/月 之间自动切换,保证再长的跨度也只有几十个点可读。
   2) 增量账本:笔记只存当前字数,没有逐次修订记录,无法直接还原"删了多少、加了多少"。
      因此维护一份轻账本(每篇上次字数 + 每日增量/删减/写作分钟),
      只在字数真的变化时记账;首次纳入的笔记只记基线不记增量,
      避免把"导入历史笔记"那一刻算成一次暴涨。 */
/* @endregion */

/* @region 常量与偏好 */
/* 可选统计范围:从近 7 天到全部;全部是默认值,回答"我一直怎么用"这件事 */
const ST_RANGES=[
{id:'7d',label:'近 7 天',days:7},
{id:'30d',label:'近 30 天',days:30},
{id:'90d',label:'近 90 天',days:90},
{id:'1y',label:'近 1 年',days:365},
{id:'all',label:'全部',days:0}
];
/* 趋势可切换的口径;change 是唯一需要两条曲线的(删减/增量) */
const ST_METRICS=[
{id:'created',label:'创建',unit:'篇'},
{id:'change',label:'变更',unit:'字',dual:true},
{id:'words',label:'字数',unit:'字'},
{id:'minutes',label:'时长',unit:'分钟'},
{id:'active',label:'活跃',unit:'天'}
];
/* 统计偏好与增量账本按运行环境分区:
   隐私系统(privacy.html)与主系统共用 localStorage,若不分区,
   隐私库的第一次对账会把主系统全部笔记算成"被删除",净增直接变成负数。
   判据必须惰性求值——data-privacy 由 privacy.js 在 boot 时才写入,
   而本文件早于它加载,加载期快照会永远判成主系统。
   document/location 在 Node 单测里可能不存在,统一做存在性判断。 */
function _stScope(){
try{
if(typeof document!=='undefined'&&document.documentElement&&
document.documentElement.getAttribute('data-privacy')==='1')return '.privacy';
if(typeof location!=='undefined'&&/privacy\.html$/i.test(location.pathname||''))return '.privacy';
}catch(e){}
return '';
}
function _stPrefsKey(){return 'statsPrefs'+_stScope();}
/* 账本只有一份:主系统与隐私系统共用同一个键,靠每条记录的 space 标记归属。
   分两套账本时,一篇笔记搬过界就成了"这边删了一篇、那边新建了一篇",
   两边的数字都错;统一成一份之后,搬移只是改一个归属标记,
   任何一侧的统计都不会漏记,也不会凭空多记。 */
function _stLedgerKey(){return 'statsLedger';}
/* 旧版本按空间分键,留着这个键只为迁移时把它并回主账本 */
function _stOldPrivacyKey(){return 'statsLedger.privacy';}
const ST_LEDGER_VER=2;
/* 当前页面属于哪个空间:隐私页(或主系统页开了隐私模式)是 privacy,其余是 main */
function _stSpaceNow(){return _stScope()==='.privacy'?'privacy':'main';}
/* 时长口径:按"有输入操作的分钟"累计,同一分钟只记一次。
   不做精确键鼠计时——那需要常驻心跳,反而更耗电且无法解释口径 */
/* 单次滚动/输入触发的账本落盘合并窗口 */
const ST_FLUSH_DELAY=600;

function _stRangeById(id){
for(var i=0;i<ST_RANGES.length;i++){if(ST_RANGES[i].id===id)return ST_RANGES[i];}
return ST_RANGES[ST_RANGES.length-1];
}
function _stMetricById(id){
for(var i=0;i<ST_METRICS.length;i++){if(ST_METRICS[i].id===id)return ST_METRICS[i];}
return ST_METRICS[0];
}
/* 用户选择要跨会话保留:范围与趋势口径都算"个人看数据的习惯" */
function stPrefs(){
var p=store.get(_stPrefsKey(),{})||{};
var range=_stRangeById(p.range).id;
var metric=_stMetricById(p.metric).id;
/* bannerOff:隐私空间那条"统计与主系统彼此独立"的提示被用户关掉过,
   属于个人偏好,同样要跨会话记住 */
return {range:range,metric:metric,bannerOff:p.bannerOff===true};
}
function stSavePrefs(patch){
var p=stPrefs();
if(patch&&patch.range)p.range=_stRangeById(patch.range).id;
if(patch&&patch.metric)p.metric=_stMetricById(patch.metric).id;
if(patch&&typeof patch.bannerOff==='boolean')p.bannerOff=patch.bannerOff;
store.set(_stPrefsKey(),p);
return p;
}
/* @endregion */

/* @region 时间工具 */
/* 本地日零点时间戳:所有"按天"的口径都以它为锚,避免逐处 new Date 出错 */
function _stDayFloor(ts){
var d=new Date(ts);
return new Date(d.getFullYear(),d.getMonth(),d.getDate()).getTime();
}
function _stToday(){
return _stDayFloor(Date.now());
}
/* 日期键:YYYY-MM-DD,同时也是账本 days 的键 */
function _stDayKey(ts){
var d=new Date(ts);
return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
}
function _stMd(ts){
var d=new Date(ts);
return (d.getMonth()+1)+'/'+d.getDate();
}
function _stFullDate(ts){
var d=new Date(ts);
return d.getFullYear()+'/'+pad(d.getMonth()+1)+'/'+pad(d.getDate());
}
/* @endregion */

/* @region 数据口径 */
/* 有效笔记:排除回收站 */
function _stLive(){
return notes.filter(function(n){return !n.trashed;});
}
/* 单篇字数:标题 + 正文去空白后的字符数,与"我的"页头部总字数同一口径 */
function _stWords(n){
return ((n.title||'')+(n.body||'')).replace(/\s+/g,'').length;
}
/* 累计字数:以 dataRevision + 笔记条数 + 最近更新时间作缓存键;
   只在 dataRevision 上做键时,IndexedDB 异步装载完成不会改变它,
   会导致"字数一直是启动瞬间的 0" */
let _stWordKey='';
let _stWordVal=0;
function _stWordStamp(){
var last=0;
for(var i=0;i<notes.length;i++){
var t=notes[i]&&(notes[i].updatedAt||notes[i].createdAt)||0;
if(t>last)last=t;
}
return dataRevision+'|'+notes.length+'|'+last;
}
function stTotalWords(){
var key=_stWordStamp();
if(_stWordKey===key)return _stWordVal;
var total=0;
notes.forEach(function(n){
if(n.trashed)return;
total+=_stWords(n);
});
_stWordKey=key;
_stWordVal=total;
return total;
}
/* 记录日集合:编辑过或创建过的自然日,键为当日零点时间戳 */
/* 账本的日键是本地日期字符串('YYYY-MM-DD')，不能直接 Number()：
   Number('2026-11-01') 是 NaN，而 NaN 与窗口边界的比较全部为 false，
   于是过滤条件形同虚设、按桶落位时又取不到下标——"变更"口径的删减因此永远是 0。
   这里按本地时间还原成当日零点，与 _stDayKey 互为反向操作 */
function _stKeyFloor(k){
var p=String(k).split('-');
if(p.length!==3)return NaN;
var y=Number(p[0]),mo=Number(p[1]),d=Number(p[2]);
if(!y||!mo||!d)return NaN;
return new Date(y,mo-1,d).getTime();
}
/* 活跃日集合:走账本事件口径,不再读当前 notes 库存。
   原因:笔记搬进隐私系统后会从主系统 notes 里消失,若还按库存算,
   "活跃天数"和热力图会跟着变少,用户会读成"我的记录被删了";
   账本记的是"这一天发生过什么",与笔记现在存在哪里无关。 */
function _stDaySet(){
return _stLedgerDaySet(_stLedger());
}
/* 窗口上界:win.to 是"今天 0 点"。凡是拿笔记的真实时间戳(updatedAt/createdAt)
   跟窗口比较的地方,上界都要放到当天结束,否则"今天新建/今天写的字数"
   会被整段漏掉——表现就是当天怎么写,净增都不动 */
function _stWinEnd(win){
return win.to+864e5-1;
}
/* @endregion */

/* @region 账本结构与迁移 */
let _stFlushTimer=0;
let _stPending=null;
/* 迁移完成后要删的旧键延后到"新账本确实落盘之后":
   store 是同步写,但账本是 600ms 节流的,先删旧键再关页就把隐私侧历史弄丢了 */
let _stOldKeyDrop=false;
function _stBlankLedger(){
/* spaces  每篇笔记当前归属哪个空间(main / privacy)
   plus    每篇累计写入(明细,搬移时跟着笔记走)
   minus   每篇累计删减
   gonePlus/goneMinus  已彻底删除的笔记在各空间留下的累计写入与累计删减
   plusCarry/minusCarry  旧账本里无法按篇拆开的历史增量,迁移时原样兜住,
                        否则升级当天"字数净增"会突然跳变 */
return {v:ST_LEDGER_VER,ts:0,last:{},days:{},base:{},created:{},
spaces:{},plus:{},minus:{},
gonePlus:{main:0,privacy:0},goneMinus:{main:0,privacy:0},
plusCarry:{main:0,privacy:0},minusCarry:{main:0,privacy:0},
minKey:'',seg:0,floor:0};
}
/* 把一份旧结构账本并进新账本(space 指定它属于哪个空间)。
   旧的 plus/minus 是全局日聚合,拆不到单篇,因此记进 carry;
   per-id 的明细以"首见字数"打底,让 Σ明细 + carry 尽量贴近原值 */
function _stAbsorbOld(dst,src,space){
if(!src||typeof src!=='object')return;
if(!dst||typeof dst!=='object')return;
/* 旧账本可能是任何年代、任何残缺形态写下来的:
   缺字段、字段不是对象、值为字符串都见过(file:// 真机上就有一份
   只有 last 没有 base 的账本,直接下标就抛 Cannot read properties of undefined)。
   这里逐个字段取"能用的那个",取不到就当空对象,绝不裸下标。 */
function obj(v){return (v&&typeof v==='object')?v:{};}
function num(v){return (typeof v==='number'&&isFinite(v))?v:0;}
var days=obj(src.days),sl=obj(src.last),sb=obj(src.base),sc=obj(src.created);
var p=0,m=0;
_stEnsureShape(dst);
Object.keys(days).forEach(function(k){
var b=obj(days[k]);
p+=num(b.p);m+=num(b.m);
if(!dst.days[k])dst.days[k]={p:0,m:0,min:0};
dst.days[k].p=num(dst.days[k].p)+num(b.p);
dst.days[k].m=num(dst.days[k].m)+num(b.m);
dst.days[k].min=num(dst.days[k].min)+num(b.min);
});
Object.keys(sl).forEach(function(id){
if(!id||dst.spaces[id])return;
var w=num(sl[id])||0;
dst.last[id]=w;
dst.base[id]=(typeof sb[id]==='number')?num(sb[id]):w;
dst.created[id]=(typeof sc[id]==='number')?num(sc[id]):0;
dst.spaces[id]=space;
dst.plus[id]=dst.base[id]||0;
dst.minus[id]=0;
});
dst.plusCarry[space]=num(dst.plusCarry[space])+p;
dst.minusCarry[space]=num(dst.minusCarry[space])+m;
if(typeof src.floor==='number'&&!dst.floor)dst.floor=num(src.floor);
if(typeof src.minKey==='string'&&!dst.minKey)dst.minKey=src.minKey;
}
/* 账本形状兜底:任何入口拿到的账本都先过一遍这里,
   保证后续代码可以放心 l.xxx[id] 而不用到处判空 */
function _stEnsureShape(l){
if(!l||typeof l!=='object')return _stBlankLedger();
['last','days','base','created','spaces','plus','minus'].forEach(function(k){
if(!l[k]||typeof l[k]!=='object'||Array.isArray(l[k]))l[k]={};
});
['gonePlus','goneMinus','plusCarry','minusCarry'].forEach(function(k){
if(!l[k]||typeof l[k]!=='object'||Array.isArray(l[k]))l[k]={main:0,privacy:0};
if(typeof l[k].main!=='number')l[k].main=0;
if(typeof l[k].privacy!=='number')l[k].privacy=0;
});
/* days 的子桶也一并清洗:读取侧虽然都做了 ||0,写入侧不修就会反复抛错 */
Object.keys(l.days).forEach(function(k){
var b=l.days[k];
if(!b||typeof b!=='object'||Array.isArray(b))b={};
if(typeof b.p!=='number'||!isFinite(b.p))b.p=0;
if(typeof b.m!=='number'||!isFinite(b.m))b.m=0;
if(typeof b.min!=='number'||!isFinite(b.min))b.min=0;
l.days[k]=b;
});
if(typeof l.minKey!=='string')l.minKey='';
if(typeof l.seg!=='number')l.seg=0;
if(typeof l.floor!=='number')l.floor=0;
if(typeof l.v!=='number')l.v=ST_LEDGER_VER;
if(typeof l.ts!=='number'||!isFinite(l.ts))l.ts=0;
return l;
}
/* 账本读取:结构不符(旧版本/被清空)时重建,不让统计因为一个坏键整页空白。
   有待落盘对象时直接返回它:否则两次 touch 之间会读到旧值,互相覆盖。 */
function _stLedger(){
if(_stPending)return _stPending;
var raw=store.get(_stLedgerKey(),null);
/* 旧账本(按空间分键、没有 v=2 结构)整体并进新账本:
   先把它当作 main 空间的历史,再把 statsLedger.privacy 当作 privacy 空间的历史,
   两侧无法按篇拆开的部分记进 plusCarry/minusCarry,保证升级当天数字不跳变 */
if(!raw||typeof raw!=='object'||raw.v!==ST_LEDGER_VER||!raw.last||!raw.days||!raw.spaces){
var old=raw&&typeof raw==='object'&&raw.last&&raw.days?raw:null;
var oldP=store.get(_stOldPrivacyKey(),null);
var l2=_stBlankLedger();
try{
_stAbsorbOld(l2,old,'main');
if(oldP&&typeof oldP==='object')_stAbsorbOld(l2,oldP,'privacy');
/* 旧账本里没标空间的篇目:停放表里有的是隐私,其余是主系统 */
var g0=_stGhosts();
Object.keys(l2.last).forEach(function(id){
if(l2.spaces[id])return;
l2.spaces[id]=g0[id]?'privacy':'main';
});
}catch(e){
/* 迁移本身出错时不能让统计整块瘫掉:
   退化成一份空账本并立刻落盘,下一次进到这里就不会再走迁移分支。
   宁可让历史增量从今天重新开始,也不能让"打开我的页"直接抛异常。 */
l2=_stBlankLedger();
try{store.set(_stLedgerKey(),l2);}catch(e2){}
return l2;
}
if(old||oldP)_stOldKeyDrop=true;
_stFlushLedger(l2);
return l2;
}
var l=_stEnsureShape(raw);
/* 老账本升级:缺失的基线按迁移时刻的字数补齐。
   此后同一篇笔记的增写只由账本按日累加,不再与"新建笔记当前全量字数"
   重复计入;迁移之前已经重复计入的历史窗口无法回溯,会随时间自然滚出 */
if(!l.baseMigrated){
Object.keys(l.last).forEach(function(id){
if(typeof l.base[id]!=='number')l.base[id]=l.last[id];
});
l.baseMigrated=1;
}
if(!l.created||typeof l.created!=='object')l.created={};
/* 老账本升级:把现存笔记的创建时间与编辑日补进账本,作为事件口径的起点。
   此后"新建篇数""活跃天数""热力图""全部范围起点"都读账本,
   不再读当前 notes 库存——否则笔记搬进隐私系统后这些数字会变少 */
if(!l.createdMigrated){
notes.forEach(function(n){
if(!n.id)return;
var c=n.createdAt||n.updatedAt||0;
if(c&&typeof l.created[n.id]!=='number')l.created[n.id]=c;
var u=n.updatedAt||n.createdAt||0;
if(u){
var t=_stDayFloor(u);
if(!l.days[t])l.days[t]={p:0,m:0,min:0};
}
});
l.createdMigrated=1;
}
return l;
}
/* 落盘节流:连续触发(输入、滚动、切后台)合并成一次加密写入 */
/* 重建统计基线:清空数据或"覆盖式"恢复备份之后必须调用。
   账本的 last/base 记的是"上次见到的字数",若笔记集合被整体换掉而不清账本,
   下一次对账会把新集合里每一篇都当成"首见"(只登记基线、不记增量),
   同时把旧集合里每一篇都当成"被彻底删除"记一次删减 —— 第二天打开
   我的页就会看到一条巨额负数。清账本等于"从此刻重新开始记"。 */
/* @endregion */
/* @region 账本落盘与重置 */
function stResetLedger(){
try{store.set(_stLedgerKey(),_stBlankLedger());}catch(e){}
try{store.set(_stOldPrivacyKey(),null);}catch(e){}
/* 停放表不在这里清:它描述的是"本机两套库谁在隐私系统里",
   与账本无关。清空主系统数据或覆盖式恢复备份时笔记只是被换掉,
   隐私库原封不动,此时把停放表清掉会让下次恢复备份时
   _filterParked 失效——隐私笔记会以主系统笔记的身份复活 */

_stPending=null;
_stOldKeyDrop=false;
if(_stFlushTimer){clearTimeout(_stFlushTimer);_stFlushTimer=0;}
}
function _stFlushLedger(l){
_stPending=l;
if(_stFlushTimer)return;
_stFlushTimer=setTimeout(_stFlushNow,ST_FLUSH_DELAY);
}
/* 立即落盘:页面隐藏/关闭前调用,避免最后一次记账丢失 */
function _stFlushNow(){
if(_stFlushTimer){clearTimeout(_stFlushTimer);_stFlushTimer=0;}
if(!_stPending)return;
var p=_stPending;
_stPending=null;
try{
var cur=store.get(_stLedgerKey(),null);
/* 主系统页与隐私页同源(localStorage),各有一份 pending,账本却只有一个键:
   后落盘的那份会把先落盘的增量整份盖掉。用修订号(ts)判先后,
   发现自己这份已经过时就放弃落盘并让下次重新载入——
   丢的只是一次对账,下一次 touch 会按字数差重新算出来,不会丢内容 */
if(cur&&typeof cur==='object'&&typeof cur.ts==='number'&&
typeof p.ts==='number'&&cur.ts>p.ts)return;
p.ts=Math.max(Date.now(),(cur&&typeof cur.ts==='number'?cur.ts:0)+1);
store.set(_stLedgerKey(),p);
if(_stOldKeyDrop){_stOldKeyDrop=false;try{store.set(_stOldPrivacyKey(),null);}catch(e){}}
}catch(e){}
}
/* 账本活动日:键=日期桶,值=当日强度(增写与删减的字数,写过就算至少 1)。
   热力图的深浅、活跃天数、全部范围的起点都用它,避免受"笔记现在在哪"影响 */
/* @endregion */
/* @region 历史数据校正 */
/* 隐私搬移在早期版本有两处缺陷:搬入时没登记归属(主系统把它当删除、隐私侧当新建)、
   换 id 之后仍按旧 id 登记。逻辑已修,但已经写进账本的错账不会自己消失:
   净增会翻成负数、字数与篇数对不上。这里做一次性校正,两个空间各做一次。
   原则是"以当前实际存在的东西为准",不猜历史:
   1) 当前可见的笔记按实际字数重建明细,缺失字段补齐;
   2) 停放表里的篇目统一标成 privacy,不再参与主系统统计;
   3) 既不在当前列表、也不在停放表的条目是历史残留,清掉;
   4) 无法精确归属的历史聚合(gone/carry)清零;
   5) 净增不允许为负:minus 最多记到 plus 为止。 */
const ST_CALIB_VER=1;
function _stCalibState(l){
if(!l.calib||typeof l.calib!=='object'||Array.isArray(l.calib))l.calib={};
return l.calib;
}
function stCalibrate(force){
var l=_stLedger();
var space=_stSpaceNow();
var calib=_stCalibState(l);
if(!force&&typeof calib[space]==='number'&&calib[space]>=ST_CALIB_VER)return null;
var keep={};
try{
var g=_stGhosts();
if(g&&typeof g==='object')Object.keys(g).forEach(function(id){keep[id]=1;});
}catch(e){}
notes.forEach(function(n){if(n&&n.id)keep[n.id]=1;});
/* 1) 当前列表按实际字数重建 */
var relive=0;
notes.forEach(function(n){
if(!n||!n.id)return;
var w=_stWords(n);
if(typeof l.created[n.id]!=='number'||!(l.created[n.id]>0))l.created[n.id]=n.createdAt||n.updatedAt||Date.now();
l.last[n.id]=w;
l.base[n.id]=w;
l.spaces[n.id]=space;
if(typeof l.plus[n.id]!=='number'||!(l.plus[n.id]>=0))l.plus[n.id]=w;
if(typeof l.minus[n.id]!=='number'||!(l.minus[n.id]>=0))l.minus[n.id]=0;
relive++;
});
/* 2) 停放表里的篇目一律归隐私空间(主系统不再统计它们) */
try{
var gg=_stGhosts();
if(gg&&typeof gg==='object')Object.keys(gg).forEach(function(id){l.spaces[id]='privacy';});
}catch(e){}
/* 3) 历史残留条目 */
var dropped=0;
Object.keys(l.last).forEach(function(id){
if(keep[id])return;
if(l.spaces[id]!==space)return;
delete l.last[id];delete l.base[id];delete l.created[id];
delete l.spaces[id];delete l.plus[id];delete l.minus[id];
dropped++;
});
/* 4) 历史聚合清零 */
l.gonePlus[space]=0;
l.goneMinus[space]=0;
l.plusCarry[space]=0;
l.minusCarry[space]=0;
/* 5) 净增以当前字数为准:历史写入与删减的净差已无法还原,
      重建后"净增"等于本空间当前的字数总量,不会再出现负数,
      也不会与"总字数"自相矛盾 */
var rebuilt=0;
Object.keys(l.last).forEach(function(id){
if(l.spaces[id]!==space)return;
var b=(typeof l.base[id]==='number'&&l.base[id]>=0)?l.base[id]:0;
if(l.plus[id]!==b||l.minus[id]!==0)rebuilt++;
l.plus[id]=b;
l.minus[id]=0;
});
calib[space]=ST_CALIB_VER;
_stFlushLedger(l);
if(relive||dropped||rebuilt){
setTimeout(function(){
try{if(typeof toast==='function')toast('已校正历史统计异常数据');}catch(e){}
},2600);
}
return {space:space,live:relive,dropped:dropped,rebuilt:rebuilt};
}
/* @endregion */
/* @region 日桶与活跃日 */
function _stLedgerDaySet(l){
var set={};
var keys=Object.keys((l&&l.days)||{});
var i,t;
for(i=0;i<keys.length;i++){
var b=l.days[keys[i]]||{};
if(!b||typeof b!=='object')b={};
var v=Math.abs(b.p||0)+Math.abs(b.m||0)+((b.min||0)>0?1:0);
/* 账本里的日键有两种历史形态:日常记账写 'YYYY-MM-DD',从旧账本迁移来的
   是"当日零点毫秒"的字符串。这里统一归一成毫秒,否则下游 Number(k) 会把
   日期串变成 NaN 后整批丢弃——热力图、活跃天数、连续记录自升级起就不再更新 */
t=_stKeyFloor(keys[i]);
if(!t)continue;
/* 同一天可能同时存在两种形态的桶,合并而不是覆盖 */
set[t]=(set[t]||0)+v;
}
Object.keys(set).forEach(function(k){if(!(set[k]>0))set[k]=1;});
/* 只在当前空间里补"新建那天"的日期:
   另一空间的笔记不该点亮这一侧的活跃天 —— 那会让人以为自己在没写过字的日子动过笔 */
var space=_stSpaceNow();
var cids=Object.keys((l&&l.created)||{});
for(i=0;i<cids.length;i++){
if(l.spaces&&l.spaces[cids[i]]&&l.spaces[cids[i]]!==space)continue;
var c=l.created[cids[i]];
/* created[id] 可能是旧账本迁移时写下的 0(缺失占位),也可能这个键根本不存在。
   先判断"是不是一个正的时间戳"再落日:直接拿缺失当 0 去 _stDayFloor,
   东八区会得到 -28800000(1970-01-01 本地零点,非 0 所以逃得过下面的 !t 兜底),
   活跃日集合里就凭空多出一天 1970,把"全部"范围的横轴起点拖到纪元 0 */
if(typeof c!=='number'||!(c>0))continue;
t=_stDayFloor(c);
if(!t)continue;
if(!set[t])set[t]=1;
}
return set;
}
/* @endregion */
/* @region 隐私停放表 */
/* 停放表记录"哪些 id 现在住在隐私系统里"。
   统计账本已经统一成一份、并按 space 标明归属,所以搬移不再需要摘记录:
   这里只保留 id 清单,供两处使用:
     1) 备份恢复时过滤掉隐私笔记,避免它们以主系统笔记的身份复活;
     2) 主系统页在 notes 里看不到这些 id 时,知道它们只是搬走了。
   清单里没有任何正文,只有 id。 */
function _stGhosts(){
var g=store.get('privacyGhosts',null);
if(!g||typeof g!=='object')return {};
return g;
}
function _stGhostsSave(g){
try{store.set('privacyGhosts',g);}catch(e){}
}
/* 搬入隐私:记进清单,并把账本里这一篇的归属改成 privacy。
   记录本身不摘除 —— 它的字数、首见时间、累计增删都跟着笔记走,
   隐私系统的统计因此一进来就是完整的,不会当成"新建" */
/* 搬进另一套库时若因 id 冲突换了新 id,账本里那一篇的记录要跟着换键。
   不换的话隐私侧看到的是一篇"刚新建"的笔记:字数、首见时间、累计增删全丢 */
function _stRekey(l,oldId,newId){
if(!oldId||!newId||oldId===newId)return false;
var changed=false;
['last','base','created','plus','minus','spaces'].forEach(function(k){
if(l[k]&&typeof l[k][oldId]!=='undefined'){
l[k][newId]=l[k][oldId];
delete l[k][oldId];
changed=true;
}
});
return changed;
}
/* newIds 与 ids 等长,给出"搬过去之后实际用的 id";缺省表示 id 没变 */
function stGhostAdd(ids,newIds){
if(!Array.isArray(ids)||!ids.length)return;
var g=_stGhosts();var l=_stLedger();var changed=false,ledgerChanged=false;var i;
for(i=0;i<ids.length;i++){
var id=ids[i];
if(!id)continue;
var to=(Array.isArray(newIds)&&newIds[i])?newIds[i]:id;
if(_stRekey(l,id,to))ledgerChanged=true;
/* 旧 id 也要留在清单里:主系统那份备份文件里用的还是搬走前的名字,
   恢复备份时要靠它把这批笔记过滤掉 */
if(g[id]!==1){g[id]=1;changed=true;}
if(to!==id&&g[to]!==1){g[to]=1;changed=true;}
if(l.spaces[to]&&l.spaces[to]!=='privacy'){l.spaces[to]='privacy';ledgerChanged=true;}
}
if(changed)_stGhostsSave(g);
if(ledgerChanged)_stFlushLedger(l);
}
/* 搬出隐私:从清单里移除,归属改回 main。
   last 以当前字数为准 —— 笔记在隐私系统期间可能被改过,
   沿用旧字数会让下一次对账凭空多出一次增删 */
function stGhostDel(ids,newIds){
if(!Array.isArray(ids)||!ids.length)return;
var g=_stGhosts();var l=_stLedger();var changed=false,ledgerChanged=false;var i;
for(i=0;i<ids.length;i++){
var id=ids[i];
if(!id)continue;
/* 搬回来时也可能换 id:ids 是"隐私库里的名字",newIds 是"回到主系统后的名字" */
var to=(Array.isArray(newIds)&&newIds[i])?newIds[i]:id;
if(_stRekey(l,id,to))ledgerChanged=true;
var n=null;
for(var k=0;k<notes.length;k++){if(notes[k]&&notes[k].id===to){n=notes[k];break;}}
if(g[id]){delete g[id];changed=true;}
if(to!==id&&g[to]){delete g[to];changed=true;}
if(l.spaces[to]==='privacy'){l.spaces[to]='main';ledgerChanged=true;}
if(n&&typeof l.last[to]!=='number'){l.last[to]=_stWords(n);ledgerChanged=true;}
if(n&&typeof l.base[to]!=='number'){l.base[to]=_stWords(n);ledgerChanged=true;}
}
if(changed)_stGhostsSave(g);
if(ledgerChanged)_stFlushLedger(l);
}
/* @endregion */

/* @region 日桶写入与对账 */
function _stDayBucket(l,key){
/* 桶可能是任何年代写下的残缺形状(字符串、数组、缺字段)。
   不归一就直接 bucket.p+=x,一个坏桶就能把整张统计页打成空白 */
var b=l.days[key];
if(!b||typeof b!=='object'||Array.isArray(b))b={};
if(typeof b.p!=='number'||!isFinite(b.p))b.p=0;
if(typeof b.m!=='number'||!isFinite(b.m))b.m=0;
if(typeof b.min!=='number'||!isFinite(b.min))b.min=0;
l.days[key]=b;
return b;
}
/* 对账:把"当前字数"与"上次字数"的差记到今天的桶里。
   这是增量/删减唯一可信的来源,因为笔记本身不保留历史版本。
   首次出现的笔记只登记基线:否则首次启用统计时会把全部历史算成一次暴涨。 */
function stTouch(){
var l=_stLedger();
/* 一次性校正:早期版本搬移缺陷留下的错账在这里抹平(两空间各做一次) */
try{stCalibrate();}catch(e){}
var todayKey=_stDayKey(Date.now());
var space=_stSpaceNow();
var changed=false;
var seen={};
notes.forEach(function(n){
if(!n.id)return;
var w=_stWords(n);
seen[n.id]=1;
var prevSpace=l.spaces[n.id];
/* 第一次见到,或者刚从另一个空间搬过来:只登记归属,不产生任何增删。
   搬移的语义是"记录跟着笔记走",它在这一侧的字数与首见字数原样保留 */
if(prevSpace!==space){
l.spaces[n.id]=space;
if(typeof l.last[n.id]!=='number')l.last[n.id]=w;
if(typeof l.base[n.id]!=='number')l.base[n.id]=w;
if(typeof l.plus[n.id]!=='number')l.plus[n.id]=l.base[n.id];
if(typeof l.minus[n.id]!=='number')l.minus[n.id]=0;
if(typeof l.created[n.id]!=='number')l.created[n.id]=n.createdAt||n.updatedAt||Date.now();
changed=true;
return;
}
if(typeof l.created[n.id]!=='number'){l.created[n.id]=n.createdAt||n.updatedAt||Date.now();changed=true;}
if(typeof l.base[n.id]!=='number'){l.base[n.id]=w;changed=true;}
if(typeof l.plus[n.id]!=='number'){l.plus[n.id]=l.base[n.id];changed=true;}
if(typeof l.minus[n.id]!=='number'){l.minus[n.id]=0;changed=true;}
var prev=l.last[n.id];
if(typeof prev!=='number'){l.last[n.id]=w;changed=true;return;}
if(w===prev)return;
/* 明细与日聚合同时记:明细负责"按空间精确归属",日聚合负责热力图与曲线 */
if(w>prev){l.plus[n.id]=(l.plus[n.id]||0)+(w-prev);_stDayBucket(l,todayKey).p+=w-prev;}
else{l.minus[n.id]=(l.minus[n.id]||0)+(prev-w);_stDayBucket(l,todayKey).m+=prev-w;}
l.last[n.id]=w;
changed=true;
});
/* 彻底删除:只对"当前空间"里的篇目做差分。
   另一个空间的篇目在本页面根本看不到,不能当成被删除 ——
   这正是把两个独立账本合成一份之后仍然安全的关键 */
Object.keys(l.last).forEach(function(id){
if(seen[id])return;
if(l.spaces[id]!==space)return;
var prev=l.last[id]||0;
/* 这篇笔记的历史写入(plus)与历史删减(minus)不能随条目一起丢掉,
   否则 plus 少了它的贡献、minus 又记了一笔它的删除,净增会翻成负数。
   正确做法是:它这一生的累计量转进 gone,只有"当前字数"作为这次删除的减量 */
l.gonePlus[space]=(l.gonePlus[space]||0)+(l.plus[id]||0);
l.goneMinus[space]=(l.goneMinus[space]||0)+(l.minus[id]||0)+prev;
if(prev>0)_stDayBucket(l,todayKey).m+=prev;
delete l.last[id];delete l.base[id];delete l.created[id];
delete l.spaces[id];delete l.plus[id];delete l.minus[id];
changed=true;
});
/* 兜底:账本首次建立时,把今日之前的既有历史写成"floor",
   表示"这一天之前的历史增量无法还原",渲染层据此在首桶给出说明 */
if(!l.floor){l.floor=_stToday();changed=true;}
if(changed)_stFlushLedger(l);
return l;
}
/* 记录写作分钟:同一分钟只记一次。
   这样"时长"是可用且可解释的数据,而不是需要常驻心跳的伪精确指标 */
function stTick(){
var now=Date.now();
var l=_stLedger();
var key=_stDayKey(now);
var min=_stMinKey(now);
if(l.minKey===min)return;
l.minKey=min;
l.seg=now;
/* 中断再久,回来的第一分钟也算一分钟:写作本来就是断续的 */
_stDayBucket(l,key).min+=1;
if(!l.floor)l.floor=_stToday();
_stFlushLedger();
}
function _stMinKey(ts){
var d=new Date(ts);
return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate())+'T'+pad(d.getHours())+':'+pad(d.getMinutes());
}
/* @endregion */

/* @region 范围与分桶 */
/* 时间范围:指定天数按"含今天往前 N 天"算;全部则从最早一条记录算到今天 */
function stWindow(rangeId){
var today=_stToday();
var r=_stRangeById(rangeId);
if(r.days>0)return {from:today-(r.days-1)*864e5,to:today,days:r.days};
var earliest=Infinity;
notes.forEach(function(n){
var t=n.createdAt||n.updatedAt||0;
if(t&&t<earliest)earliest=t;
});
/* 活跃日集合的键是归一后的当日零点毫秒,只有 >0 才是真实记录:
   旧账本迁移可能留下 created[id]=0,东八区 _stDayFloor(0) 得 -28800000,
   一旦被当成"最早记录",全部范围的起点就是 1970-01-01。
   这里必须带有效性判断,否则缺失值的 0 会直接把横轴拉到史前 */
var days=_stDaySet();
Object.keys(days).forEach(function(k){
var t=Number(k);
if(!(t>0)||t>=earliest)return;
earliest=t;
});
if(earliest===Infinity){
/* 一条记录都没有时,起点退化为"账本首次建立那天"——也就是用户第一次
   使用本应用的日子,而不是写死的最近几天:装了半年却一直没写字的人,
   "全部"应该从装上的那天画起。连账本都还没有 floor(全新安装)时,
   才回落到最近 7 天,保证既不是纪元 0,也不会出现 0 或负的跨度 */
var led=_stLedger();
earliest=(led&&typeof led.floor==='number'&&led.floor>0&&led.floor<=today)?
led.floor:today-6*864e5;
}
var from=_stDayFloor(earliest);
return {from:from,to:today,days:Math.round((today-from)/864e5)+1};
}
/* 步长:先按跨度定基础粒度(45 天以内按日、一年半以内按周、再长按月),
   再按 maxPoints(渲染层给出的"最多画几个点")向上升级 ——
   同一个"全部"范围,手机 390px 宽画 13 个月点、桌面 1400px 宽画 57 个周点,
   点距不会被压到互相粘连 */
var _stSpanOf={day:1,week:7,month:30.4375};
function _stStep(spanDays,maxPoints){
var step=spanDays<=45?'day':(spanDays<=560?'week':'month');
if(!(maxPoints>0))return step;
var count=function(id){return Math.ceil(spanDays/_stSpanOf[id]);};
if(count(step)<=maxPoints)return step;
if(step==='day'&&count('week')<=maxPoints)return 'week';
if(step!=='month')return 'month';
return step;
}
/* 生成桶:每个桶有 [t0,t1] 闭区间、横轴短标签 label、详情用全称 full */
function _stBuckets(win,maxPoints){
var step=_stStep(win.days,maxPoints);
var out=[];
var cur;
if(step==='day'){
cur=win.from;
while(cur<=win.to&&out.length<5000){
out.push({t0:cur,t1:cur+864e5-1,label:_stMd(cur),full:_stFullDate(cur)});
cur+=864e5;
}
return out;
}
if(step==='week'){
var din=new Date(win.from);
cur=win.from-((din.getDay()+6)%7)*864e5;
while(cur<=win.to&&out.length<5000){
var end=cur+6*864e5;
out.push({t0:cur,t1:Math.min(end,win.to+864e5-1),label:_stMd(cur),full:_stMd(cur)+'–'+_stMd(end)+' 周'});
cur+=7*864e5;
}
return out;
}
var d0=new Date(win.from);
cur=new Date(d0.getFullYear(),d0.getMonth(),1).getTime();
while(cur<=win.to&&out.length<5000){
var nd=new Date(cur);
var next=new Date(nd.getFullYear(),nd.getMonth()+1,1).getTime();
var m=nd.getMonth()+1;
/* 首桶与每年 1 月带上年份:跨年时若只写"10 月",首尾会各出现一次同样的标签,
   看图的人无法区分是今年还是去年 */
var lab=(out.length===0||m===1)?String(nd.getFullYear()).slice(2)+'/'+m:m+'月';
out.push({t0:cur,t1:Math.min(next-1,win.to+864e5-1),label:lab,full:nd.getFullYear()+' 年 '+m+' 月'});
cur=next;
}
return out;
}
/* 时间戳 → 桶下标;命中不到返回 -1(窗口外的数据不参与统计) */
function _stBucketIndex(buckets,ts){
if(!ts)return -1;
for(var i=0;i<buckets.length;i++){
if(ts>=buckets[i].t0&&ts<=buckets[i].t1)return i;
}
return -1;
}
/* @endregion */

/* @region 聚合:概览 */
/* 范围概览:新建篇数、字数净增、日均字数、活跃天数
   净增 = 账本累计增量 + 窗口内新建笔记的字数 - 账本累计删减
   (新建笔记的字数计一次增量,后续修改再按账本累加,两者不重复) */
function stSummary(rangeId){
var win=stWindow(rangeId);
var led=_stLedger();
var space=_stSpaceNow();
var created=0;
/* 统计只看"当前空间里的篇目":
   主系统页不把隐私系统的笔记算进来,隐私页也不把主系统的算进来,
   但每一篇的历史(首见时间、首见字数、累计增删)都完整保留在它自己的记录里,
   所以搬进来不会变成"新建",搬出去也不会变成"删除" */
var _thrash={};
notes.forEach(function(n){if(n.trashed)_thrash[n.id]=1;});
var _end=_stWinEnd(win);
Object.keys(led.created||{}).forEach(function(id){
if(led.spaces[id]!==space)return;
if(_thrash[id])return;
var t=led.created[id]||0;
if(t>=win.from&&t<=_end)created++;
});
/* 增删的口径必须和同屏的"新建篇数""活跃天数"一致:都只看窗口内的日子。
   原先直接汇总每篇的终身合计,切到"近 7 天"看到的仍是全部历史,
   与旁边那两格自相矛盾(净增一动不动、日均却跟着除以 7)。
   日桶是按天记的,窗口可以精确到天;而"迁移兜住的历史量"与"已彻底删除
   那些篇的合计"没有日刻度,拆不进任何窗口,只在"全部"范围计入。 */
var plus=0,minus=0;
var _rid=_stRangeById(rangeId).id;
if(_rid==='all'){
plus=(led.plusCarry[space]||0)+(led.gonePlus[space]||0);
minus=(led.minusCarry[space]||0)+(led.goneMinus[space]||0);
Object.keys(led.plus||{}).forEach(function(id){
if(led.spaces[id]!==space)return;
plus+=led.plus[id]||0;
minus+=led.minus[id]||0;
});
}else{
Object.keys(led.days||{}).forEach(function(k){
var t=_stKeyFloor(k);
if(!t||t<win.from||t>_end)return;
var b=led.days[k];
if(!b||typeof b!=='object')return;
plus+=Number(b.p)||0;
minus+=Number(b.m)||0;
});
}
/* 新建字数同样按空间:取该空间里首见落在窗口内的篇目 */
var createdWords=0;
Object.keys(led.created||{}).forEach(function(id){
if(led.spaces[id]!==space)return;
if(_thrash[id])return;
var t=led.created[id]||0;
if(t<win.from||t>_end)return;
if(typeof led.base[id]==='number')createdWords+=led.base[id];
});
var days=_stDaySet();
var activeDays=0;
for(var i=0;i<win.days;i++){
var t=win.from+i*864e5;
if(days[t])activeDays++;
}
var lastEdit=0;
var firstAt=0;
notes.forEach(function(n){
if(n.trashed)return;
var t=n.updatedAt||n.createdAt||0;
if(t>lastEdit)lastEdit=t;
var c=n.createdAt||0;
if(c&&(!firstAt||c<firstAt))firstAt=c;
});
/* hasData:窗口内到底有没有任何记录(新建、增删字数、活跃日都不算空)。
   "全部"范围在一条记录都没有时会把跨度退化成 1 天(起点取账本建立日),
   面板若照读 days 就会显示"共 1 天",让刚清空数据的用户以为还有残留 */
var hasData=created>0||plus>0||minus>0||activeDays>0;
return {
rangeId:_stRangeById(rangeId).id,
from:win.from,
to:win.to,
days:win.days,
hasData:hasData,
created:created,
plus:plus,
minus:minus,
net:plus-minus,
createdWords:createdWords,
perDay:win.days>0?Math.round((plus-minus)/win.days):0,
activeDays:activeDays,
lastEdit:lastEdit,
firstAt:firstAt
};
}
/* @endregion */

/* @region 聚合:习惯 */
/* 连续记录以"全局"口径计算(不随范围变化):它是关于人状态的,不是关于窗口的 */
function stHabit(rangeId){
var ds=_stDaySet();
var cur=_stToday();
if(!ds[cur])cur-=864e5;
var streak=0;
while(ds[cur]){streak++;cur-=864e5;}
var keys=Object.keys(ds).map(Number).sort(function(a,b){return a-b;});
var longest=0;
var run=0;
var prev=0;
keys.forEach(function(t,i){
if(i>0&&t-prev===864e5)run++;else run=1;
if(run>longest)longest=run;
prev=t;
});
var sum=stSummary(rangeId);
var live=_stLive().length;
return {
streak:streak,
longest:longest,
rate:sum.days>0?Math.round(sum.activeDays/sum.days*100):0,
avgWords:live?Math.round(stTotalWords()/live):0,
todayDone:!!ds[_stToday()],
totalDays:keys.length,
activeDays:sum.activeDays,
days:sum.days
};
}
/* @endregion */

/* @region 聚合:活跃日历与标签 */
/* 每日记录篇数:范围无上限,最早一条记录那天就是左边界 */
function stDays(rangeId){
var win=stWindow(rangeId);
var map=new Map();
var raw={};
var led=_stLedger();
var set=_stLedgerDaySet(led);
Object.keys(set).forEach(function(k){
var t=Number(k);
if(!(t>=win.from))return;
map.set(t,set[k]);
});
/* 原始日桶跟着一起给出去:p=当天增写字数、m=删减字数、min=写作分钟。
   热力图格子的深浅用强度就够了,但悬停/点开的文案要说清
   "这天写了多少、删了多少"——只报一个强度值会被读成"记了几篇" */
Object.keys(led.days||{}).forEach(function(k){
var t=_stKeyFloor(k);
if(!t||t<win.from||t>win.to)return;
var b=led.days[k];
if(!b||typeof b!=='object')return;
var o=raw[t]||(raw[t]={p:0,m:0,min:0});
o.p+=Number(b.p)||0;
o.m+=Number(b.m)||0;
o.min+=Number(b.min)||0;
});
return {from:win.from,to:win.to,days:win.days,map:map,raw:raw};
}
/* 标签分布:全量,不截断;排序在渲染层之外完成,保证"按数量降序"是口径而非样式 */
function stTags(){
var m=new Map();
var total=0;
notes.forEach(function(n){
if(n.trashed)return;
(n.tags||[]).forEach(function(t){
if(!t)return;
m.set(t,(m.get(t)||0)+1);
total++;
});
});
var arr=[];
m.forEach(function(count,tag){arr.push({tag:tag,count:count});});
arr.sort(function(a,b){
if(b.count!==a.count)return b.count-a.count;
return a.tag.localeCompare(b.tag);
});
return {items:arr,total:total,kinds:arr.length};
}
/* @endregion */

/* @region 聚合:趋势序列 */
/* 按范围 + 口径生成曲线数据:
   labels  横轴短标签
   spots   每个点的完整详情(用于点击查看)
   series  一到两条曲线(变更口径为删减/增量两条)
   unit    单位,渲染层统一拼接 */
function stSeries(rangeId,metricId,opts){
var win=stWindow(rangeId);
var maxPoints=opts&&opts.maxPoints>0?opts.maxPoints:0;
var buckets=_stBuckets(win,maxPoints);
var led=_stLedger();
var metric=_stMetricById(metricId);
var acc=[];
buckets.forEach(function(){
acc.push({created:0,plus:0,minus:0,min:0,words:0,days:0});
});
/* 创建:按创建时间落桶 */
notes.forEach(function(n){
if(n.trashed)return;
var t=n.createdAt||n.updatedAt||0;
if(!t)return;
var i=_stBucketIndex(buckets,t);
if(i<0)return;
acc[i].created++;
/* 只加首见基线:账本会把同一篇之后的增写记进 p,
   这里若加当前全量字数就会与账本重复计入 */
acc[i].plus+=(led.base&&typeof led.base[n.id]==='number')?led.base[n.id]:_stWords(n);
});
/* 变更与时长:账本按日落桶 */
Object.keys(led.days).forEach(function(k){
var t=_stKeyFloor(k);
if(t<win.from||t>win.to)return;
var b=led.days[k]||{p:0,m:0,min:0};
var i=_stBucketIndex(buckets,t);
if(i<0)return;
acc[i].plus+=b.p||0;
acc[i].minus+=b.m||0;
acc[i].min+=b.min||0;
});
/* 活跃天数:每个桶内"有记录的自然日"数 */
var ds=_stDaySet();
Object.keys(ds).forEach(function(k){
var t=Number(k);
if(t<win.from||t>win.to)return;
var i=_stBucketIndex(buckets,t);
if(i>=0)acc[i].days++;
});
Object.keys(led.days).forEach(function(k){
var t=_stKeyFloor(k);
if(t<win.from||t>win.to)return;
var b=led.days[k]||{};
if(!(b.p||b.m||b.min))return;
if(ds[t])return;
var i=_stBucketIndex(buckets,t);
if(i>=0)acc[i].days++;
});
/* 累计字数:截至每个桶末的累计值,回答"总量怎么长大的" */
var created=[];
notes.forEach(function(n){
if(n.trashed)return;
var t=n.createdAt||n.updatedAt||0;
if(!t)return;
created.push({t:t,w:_stWords(n)});
});
created.sort(function(a,b){return a.t-b.t;});
var ci=0;
var cum=0;
acc.forEach(function(a,i){
while(ci<created.length&&created[ci].t<=buckets[i].t1){
cum+=created[ci].w;
ci++;
}
a.words=cum;
});
var spots=buckets.map(function(b,i){
return {
label:b.label,
full:b.full,
created:acc[i].created,
plus:acc[i].plus,
minus:acc[i].minus,
net:acc[i].plus-acc[i].minus,
words:acc[i].words,
minutes:acc[i].min,
active:acc[i].days
};
});
var series=[];
if(metric.id==='change'){
series.push({key:'plus',name:'增量',color:'var(--good)',values:spots.map(function(s){return s.plus;})});
series.push({key:'minus',name:'删减',color:'var(--danger)',dash:true,values:spots.map(function(s){return s.minus;})});
}else{
var field='created';
if(metric.id==='words')field='words';
else if(metric.id==='minutes')field='minutes';
else if(metric.id==='active')field='active';
series.push({key:metric.id,name:metric.label,color:'var(--accent)',values:spots.map(function(s){
var v=s[field];
return typeof v==='number'?v:0;
})});
}
/* empty:所有数据点都是 0。图上会显示"暂无数据",副标题就不该再说"共 1 个数据点" */
var _empty=spots.length===0||spots.every(function(s){
return !s.created&&!s.plus&&!s.minus&&!s.words&&!s.minutes&&!s.active;
});
return {
rangeId:_stRangeById(rangeId).id,
metric:metric,
empty:_empty,
from:win.from,
to:win.to,
days:win.days,
step:_stStep(win.days,maxPoints),
labels:spots.map(function(s){return s.label;}),
spots:spots,
series:series,
unit:metric.unit
};
}
/* @endregion */

/* @region 对外接口 */
window.StatsData={
calibrate:stCalibrate,
RANGES:ST_RANGES,
METRICS:ST_METRICS,
prefs:stPrefs,
savePrefs:stSavePrefs,
touch:stTouch,
ghostAdd:stGhostAdd,
ghostDel:stGhostDel,
ghosts:function(){return _stGhosts();},
resetLedger:stResetLedger,
flush:_stFlushNow,
tick:stTick,
rangeWin:stWindow,
summary:stSummary,
habit:stHabit,
days:stDays,
tags:stTags,
series:stSeries,
totalWords:stTotalWords,
words:_stWords,
dayKey:_stDayKey,
today:_stToday
};
/* @endregion */
