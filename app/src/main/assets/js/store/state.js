/*
* @file       js/store/state.js
* @description 全局状态与 DOM 元素引用
* @version     3.1.0
*/
'use strict';
/* @region 全局 DOM 元素引用 */
/* 本区域声明应用启动后长期存活的 DOM 引用:
   - 元素由 shell/skeleton.js 与 shell/editorSkeleton.js 在启动期注入,
     本文件加载时这些节点均已存在,顶层 $ 调用安全;
   - 引用一旦建立不再变更,供全业务模块直接消费,免去重复查询;
   - mailOverlay 例外:由 mail.js 运行时注入,须以 let 声明并允许后续回填。 */
const board=$('#board'),tagList=$('#tagList'),overlay=$('#overlay'),toasts=$('#toasts');
const sortDrop=$('#sortDrop'),fmtMenu=$('#fmtMenu');
const editor=$('#editor'),edSplit=$('#edSplit'),edDivider=$('#edDivider'),edBody=$('#edBody');
const edTitle=$('#edTitle'),edContent=$('#edContent'),edTags=$('#edTags'),tagInput=$('#tagInput'),tagSuggest=$('#tagSuggest');
const edMeta=$('#edMeta'),mdView=$('#mdView'),swatches=$('#swatches');
const pinBtn=$('#pinBtn'),trashBtn=$('#trashBtn');
const countAll=$('#countAll'),countPin=$('#countPin'),countFav=$('#countFav'),countTrash=$('#countTrash'),h1Count=$('#h1Count');
const setOverlay=$('#setOverlay'),dlgWrap=$('#dlgWrap');
const ctx=$('#ctx'),selCount=$('#selCount');
const spPage=$('#spPage'),spInput=$('#spInput'),spBody=$('#spBody');
const detailWrap=$('#detailWrap');
const quickScrollBtn=$('#quickScrollBtn');
/* 邮件阅读器浮层:由 mail.js 注入后回填 */
let mailOverlay=null;
/* @endregion */
/* @region 笔记数据初始化 */
/* 隐私模式(window.__PRIVACY_MODE__)下笔记源切换为 privacyDB:
   - privacyDB 读写独立键 privateNotes 并以隐私主密钥加密,主系统不可见;
   - 隐私模式不注入种子笔记,用户首次进入即为空列表;
   - 隐私模式也不执行主系统的回收站 30 天清理,回收站保留于隐私范围内由用户自行管理 */
let notes=[];
var _notesReadyPromise;
/* @region 启动数据闸门 */
/* 应用锁未通过时,数据一律不加载 —— 这是"绕过锁页仍可用"缺陷的根治点。
   此前应用锁只在 index.html/privacy.html 头部做一次 location.replace 跳转,
   数据在脚本加载期就全部解密进内存,bootApp 再照常渲染:
   只要绕过那次跳转(直接进 index.html、浏览器前进后退、手动写会话标记),
   笔记就原样躺在内存里可用,应用锁形同虚设。
   门禁判据只读 localStorage/sessionStorage(早于一切业务模块,无依赖),
   未通过时把 __BOOT_GATE_LOCKED__ 抛给 app.js,由它强制回锁页/只放找回向导,
   本层直接把 notesReady 解析成空数组,onboarding/渲染/统计都拿不到真实数据。 */
function _bootGateLocked(){
try{
if(typeof window.__PRIVACY_MODE__!=='undefined'&&window.__PRIVACY_MODE__)return false;
var raw=localStorage.getItem('yunji.applock');
if(!raw)return false;
var lk=JSON.parse(raw);
if(!lk||!lk.enabled||!lk.hash)return false;
var unlocked=false;
try{unlocked=sessionStorage.getItem('yunji.applock.session')==='1';}catch(e){}
return !unlocked;
}catch(e){return false;}
}
window.__BOOT_GATE_LOCKED__=_bootGateLocked();
/* @endregion */
if(window.__BOOT_GATE_LOCKED__){
/* 闸门关闭:不发任何数据请求,内存里连一条笔记都没有 */
_notesReadyPromise=Promise.resolve(notes);
}else if(typeof window.__PRIVACY_MODE__!=='undefined'&&window.__PRIVACY_MODE__&&typeof privacyDB==='object'){
/* 隐私系统的数据闸门:隐私笔记必须等隐私密码门禁通过后才加载。
   此前 privacyDB.load() 在脚本加载期就执行,隐私门禁(privacyGateCheck)
   只是之后盖一层遮罩——绕过遮罩或直接读内存就能拿到全部隐私笔记,
   与"隐私系统独立加密"的设计意图不符。
   现在把加载挂到 __PRIVACY_GATE_PASS__ 上:门禁通过(privacy.js 的 finish(true))
   才真正读库;门禁失败/取消则由 app.js 直接离开本页,数据始终没有进入内存。 */
_notesReadyPromise=new Promise(function(resolve){
function _load(){
privacyDB.load().then(function(arr){
var src=Array.isArray(arr)?arr:[];
notes.length=0;
src.forEach(function(n){notes.push(n);});
resolve(notes);
}).catch(function(e){
if(typeof console!=='undefined'&&console.warn){
console.warn('[state] 隐私笔记加载异常:',e);
}
resolve(notes);
});
}
if(window.__PRIVACY_GATE_PASS__===true){
_load();
}else{
window.__PRIVACY_GATE_LOAD__=_load;
}
});
}else{
_notesReadyPromise=notesDB.loadEx().then(function(r){
/* 库里有笔记却解不开(损坏/密钥不符)时:既不能用示例笔记占位,
   也不能落盘 —— 否则一次瞬时解密失败就会把真实笔记永久覆盖。
   此时以当前内存状态启动,并把标记暴露给上层用于提示。 */
if(!r||r.corrupt){
window.__notesLoadCorrupt=true;
if(typeof console!=='undefined'&&console.warn){
console.warn('[state] 笔记数据无法解密或解析,已跳过种子补全与保存,避免覆盖原始数据');
}
return notes;
}
const src=Array.isArray(r.notes)?r.notes:seed();
const have=new Set(notes.map(n=>n.id));
src.forEach(n=>{if(!have.has(n.id))notes.push(n);});
/* 回收站保留期由设置项 settings.trashDays 决定,默认 30 天
   (与系统"最近删除"的通行做法一致),取 'off' 时永不自动清空;
   判定时刻缺 trashedAt 时退回 updatedAt:早期版本与部分旧备份只有
   trashed 标记而没记删除时刻,用 0 兜底会把它们整批当成"早已过期"
   在下次启动时永久删掉,而这正是用户最没心理准备的丢数据路径;
   被清理的篇数与对象本体一并暴露给 app.js:
   - __trashExpiredN 用于首帧后明确告知"已清空 N 篇",不再静默消失;
   - __trashExpiredNotes 暂存被删对象(app.js 的"清空提醒"撤回要用),
     用户没点撤回时由 app.js 定时释放,不在本层长期持有 */
const _trashKeepDays=trashRetentionDays();
if(_trashKeepDays>0){
const _trashKeepMs=_trashKeepDays*864e5;
const _expired=notes.filter(n=>n.trashed&&(Date.now()-((n.trashedAt||n.updatedAt||Date.now())))>=_trashKeepMs);
if(_expired.length){
window.__trashExpiredN=_expired.length;
window.__trashExpiredNotes=_expired;
}
notes=notes.filter(n=>!n.trashed||(Date.now()-((n.trashedAt||n.updatedAt||Date.now())))<_trashKeepMs);
}
notesDB.save(notes);
return notes;
}).catch(function(e){
if(typeof console!=='undefined'&&console.warn){
console.warn('[state] 笔记加载异常,已以当前内存状态启动:',e);
}
return notes;
});
}
const notesReady=_notesReadyPromise;
/* @endregion */
/* @region 设置迁移与初始化 */
/* 旧版此处有一段"settings.theme==='light' → 'auto'"的迁移,
   直接 JSON.parse(localStorage 上的密文):base64 字母表不含 '{',
   解析必然抛错并被吞掉,该迁移自写完起从未执行过一次 —— 属于死代码。
   且主题偏好已由 js/core/themeBoot.js 统一裁决(pref 键独立存储),
   'light' 现在是合法的显式选择,再改写为 'auto' 会篡改用户意图,
   因此直接移除,不再保留。 */
/* indentFirst:段首缩进开关,默认启用;老数据无此字段时自动补 true,
   保证升级用户无感获得中文排版增强体验;
   indentOptimize:换行优化总开关,默认启用;老数据无此字段时自动补 true,
   关闭后 Enter 只做原生换行、Backspace 不删除行首缩进串;
   newFocus:新建笔记聚焦目标,值 'title' 或 'body',默认 'title',
   保持与旧版一致的聚焦行为,升级用户无感;
   smartPunctuation:成对标点补全开关,默认启用;老数据无此字段时自动补 true,
   升级用户无感获得补全能力;
   shareMode:分享方式,'text'=直接分享文本,'file'=打包为文件分享,
   'threshold'=依据字数动态决定,默认 'text';
   shareFormat:文件分享格式,'txt'=纯文本,'md'=Markdown,'auto'=按内容智能判断,
   默认 'auto';仅在 shareMode 为 'file' 或 'threshold' 时生效;
   shareThreshold:依据字数模式的判定阈值,分享文本字符数达到该值时分享文件,
   默认 200;
   privacyQuickIn:长按菜单是否显示"移入隐私系统",默认 false,
   且仅在隐私系统已启用时生效(两条件由 body 上的两个类共同决定);
   trashDays:回收站自动清空保留期,'7'|'14'|'30'|'60'|'90' 为天数,
   'off' 表示永不自动清空,默认 '30'(与历史硬编码行为一致);
   trashExpireWarn:回收站临期提醒开关,默认 false;
   trashClearNotice:自动清空后的"已清空 N 篇"提醒(含撤回)开关,默认 false;
   autoCheckUpdate:每次启动应用时静默检查一次新版本(发现更新才提示),默认 true;
   humanCare:人性化关注总开关,默认关闭;启用后在进入应用时按当下时段问候,
   并按记录状况给一句贴合当下的提示(实现见 js/features/care/care.js)。
   关闭后所有子项一并失效,子项不再单独生效——避免"总开关关了子项还在跑"的困惑。
   老用户已显式打开过的保持原值;新装用户默认不打扰,需要时自己去设置里打开。
   呈现渠道统一走应用内通知(notify.js 的 notice),不再有浮窗卡片、
   也不再提供"应用内通知"独立开关;careToast/careInbox 均为已废弃字段,
   仅在下方的 careVer 迁移中清理,不参与新默认值与运行时判断;
   启动问候、状态洞察、继续上次入口与问候频率(v3 前为独立开关/分段)现已恒开,
   不再有对应设置字段;careGreeting/careInsight/careResume/careFreq 仅在迁移中
   被删除,不参与新默认值与运行时判断;
   careNight:深夜轻语,默认 true;23:00–04:59 换成更轻的语气,不催促用户在深夜写长文;
   careNightEdit:深夜连续编辑提醒,默认 true;是 careNight 的二级子项,
   深夜连续编辑达到阈值时提示休息,每晚至多一次
   (实现见 js/features/care/care.js 的编辑监测) */
let settings=Object.assign({theme:'auto',font:'md',side:'left',mode:'write',vibrate:true,split:320,nav:'gesture',
scrollMemory:false,scrollMemoryTrash:false,scrollMemoryMail:false,scrollMemoryMode:'ask',ctxFocus:true,doubleBack:true,
quickScroll:true,quickScrollReverse:false,smartScroll:true,indentFirst:true,indentOptimize:true,newFocus:'title',smartPunctuation:true,
shareMode:'text',shareFormat:'auto',shareThreshold:200,privacyQuickIn:false,
trashDays:'30',trashExpireWarn:false,trashClearNotice:false,
autoCheckUpdate:true,
/* updateChannel:发行渠道。'alpha'=测试版(含 -alpha/_Beta 等预发布标签),'stable'=只认无后缀正式版。
   默认 alpha:开发期需要能收到内测包;缺省字段一律按 alpha 处理,与设置页默认一致 */
updateChannel:'alpha',
/* language:'auto' 表示跟随系统语言(navigator.language);
   显式取值为 'zh-CN' 或 'en'。'auto' 是合法状态而非缺失值,
   用户从未进过设置面板时也应为 auto,这样系统切成英文即自动跟随 */
language:'auto',
humanCare:false,careInbox:true,careNight:true,careNightEdit:true},store.get('settings',{}));
/* careVer 迁移到 3:旧的 careInbox 语义是"使用内部通知",旧 true 表示
   只收进关注入口、不弹浮窗——新版本渠道统一为应用内通知(固定渠道),
   careToast 不再存在,历史值直接删除;
   新的 careInbox 表示"关注中心留档",默认常开,所以无条件置 true;
   已删除的四个旧字段从持久化对象里清掉,避免备份/导出继续携带死设置 */
if(settings.careVer!==3){
/* careToast 已废弃(统一应用内通知),历史值不继承,直接删除 */
delete settings.careToast;
settings.careInbox=true;
delete settings.careGreeting;
delete settings.careInsight;
delete settings.careResume;
delete settings.careFreq;
if(settings.careNightEdit==null)settings.careNightEdit=true;
settings.careVer=3;
try{store.set('settings',settings);}catch(e){}
}
/* @endregion */
/* @region 界面与编辑状态 */
let ui=Object.assign({sort:'updated',view:'grid'},store.get('ui',{}));
/* 搜索历史按空间隔离:主系统读 yunji.history,隐私系统读 yunji.history.privacy,
   两侧搜过的词互不串用(隐私系统里搜的往往是敏感词,不能在主系统历史里出现)。
   _historyKey() 在 storage.js 定义,判据惰性求值,加载期调用安全。 */
let searchHistory=store.get(_historyKey(),[]);
/* 筛选状态的字段:
   type     视图类型(all/pinned/fav/trash/inbox/tag)
   tag      单选标签,保留为兼容字段(=tags[0])
   tags     多选标签集合,空数组表示不用标签筛选
   tagsMode 多选时的组合方式,'and'=同时具备(默认),'or'=具备任一
   标签视图只在本次会话内保持(sessionStorage)。
   两个空间各用一个键:隐私页也记得筛选条件,但不会写到主系统那个键上。 */
const FILTER_SKEY='notex.filter';
const FILTER_SKEY_PRV='notex.filter.privacy';
function _filterKey(){
return (typeof window!=='undefined'&&window.__PRIVACY_MODE__)?FILTER_SKEY_PRV:FILTER_SKEY;
}
function _loadFilter(){
try{
const raw=sessionStorage.getItem(_filterKey());
if(!raw)return null;
const o=JSON.parse(raw);
if(!o||o.type!=='tag')return null;
const tags=Array.isArray(o.tags)?o.tags.filter(t=>typeof t==='string'&&t.trim()).slice(0,12):[];
if(!tags.length)return null;
return {type:'tag',tag:tags.length===1?tags[0]:null,tags:tags,tagsMode:o.tagsMode==='or'?'or':'and'};
}catch(e){return null;}
}
function saveFilter(){
try{
var key=_filterKey();
if(filter&&filter.type==='tag'&&Array.isArray(filter.tags)&&filter.tags.length){
sessionStorage.setItem(key,JSON.stringify({type:'tag',tags:filter.tags,tagsMode:filter.tagsMode==='or'?'or':'and'}));
}else sessionStorage.removeItem(key);
}catch(e){}
}
let filter=_loadFilter()||{type:'all',tag:null,tags:[],tagsMode:'and'};
let sort=ui.sort, view=ui.view;
let editing=null, isNew=false, saveTimer=null, snapTimer=null, focusTimer=null;
let selecting=false, lastDeleted=null, trashBackup=null, ctxId=null, spQuery='';
const selected=new Set();
const saveSettings=()=>{store.set('settings',settings);};
const saveUi=()=>store.set('ui',{sort,view});
/* @endregion */
/* @region 回收站保留期配置 */
/* 保留期统一由设置项 settings.trashDays 驱动:
   取值 '7'|'14'|'30'|'60'|'90' 为保留天数,'off' 表示永不自动清空;
   默认 '30'(与改造前的硬编码行为完全一致,升级用户无感);
   存字符串而非数字:设置下行菜单的 data-value 可直接回写,无需来回转换,
   也避免 0 在多处被读成"立刻清空"的歧义;
   读取统一走本函数:启动清理、卡片"剩余 N 天"、临期提醒共用同一口径。
   结果缓存:回收站列表每张卡片都要算剩余天数,逐张读 settings 会反复
   解密 localStorage;设置项改动处(trashSettings.js)调用本函数并传 true
   强制刷新,备份恢复等外部替换 settings 的场景以重启为准 */
var _trashDaysCache=null;
function trashRetentionDays(force){
if(!force&&_trashDaysCache!==null)return _trashDaysCache;
var days=30;
try{
var s=store.get('settings',{})||{};
var v=s.trashDays;
if(v==='off')days=0;
else{
var d=parseInt(v,10);
if(d===7||d===14||d===30||d===60||d===90)days=d;
}
}catch(e){days=30;}
_trashDaysCache=days;
return days;
}
/* 某篇回收站笔记的剩余保留天数:
   - 返回 -1:未开启自动清空(保留期 0),渲染层据此不显示剩余天数;
   - 返回 0:已到临界(下次启动即清理),提醒文案据此用"今天";
   - 其余为正数天数,起点取 trashedAt,缺失时退回 updatedAt,
     与启动清理的判定口径保持一致 */
function trashDaysLeft(n){
if(!n||!n.trashed)return -1;
var days=trashRetentionDays();
if(days<=0)return -1;
var ts=n.trashedAt||n.updatedAt||Date.now();
var left=days-Math.floor((Date.now()-ts)/864e5);
return left>0?left:0;
}
/* @endregion */