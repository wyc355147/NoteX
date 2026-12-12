/*
* @file       js/features/backup/backupSettings.js
* @description 备份子页：导出预览、自动备份、上限与范围
* @version     1.1.4
*/
'use strict';
/* 云记 𝗫 (Yunji) · 白云工作室-BaiyunStudio */
/* @region 模块说明 */
/* 本模块接管设置面板的「备份」子页(js/shell/settingsSkeleton.js 里的 #spPageBackupSet),
   负责五件事:
   1) 导出/导入入口:整行按钮绑定到既有导出流程与备份文件选择子页;
   2) 导出预览确认:点「导出备份」先弹预览弹窗,列出本次将写入的记录数量,
      并允许只为这一份备份临时调整范围(不回写设置),确认后才真正写盘;
   3) 自动备份:开关 + 间隔 + 启动时静默补一份(写在 _auto_ 前缀的独立文件里,
      与手动导出同格式,会出现在导入候选列表里供直接恢复);
   4) 备份文件上限:默认 20,超出时只删最旧的自动备份;
   5) 备份范围:主数据 / 隐私数据的勾选清单,未勾选的类别不写进备份文件。

   与既有模块的分工:
   - backupIO.js  负责磁盘读写、枚举与删除(本模块只调 API);
   - backupFormat.js 负责 NDJSON 序列化、加密与恢复;
   - 本模块只做"设置/编排",不重复实现上面两层的能力。
   依赖:backupIO/backupFormat/backupUI(先加载)、state.js 的 settings/saveSettings。

   v1.1:
   - 新增导出预览弹窗:范围默认沿用设置、默认折叠,调整只作用于当前这一份备份;
   - 预览数字来自真实数据源(笔记/邮件/附件/设置/标签/头像/隐私/应用锁),
     勾选变化即时重算,范围内没有内容时禁用「导出」;
   v1.1.1:
   - 「最近的备份」界面按需求下线,渲染函数与列表事件一并删除;
     备份清单统一走备份子页的「选择备份文件」入口(来源 extListBackups)。 */
/* @endregion */

/* @region 备份范围定义 */
/* 类别 key 与备份记录类型的映射:
   - notes/mails/assets 对应 note/mail/asset 行;
   - settings/tags/avatar 是 cfg 行的细分组(settings=settings/ui/noteColors/history/mailsDeleted,
     tags=tagMeta, avatar=profile),拆开勾选才能真正做到"未勾选就不写";
   - privateNotes/privateCfg 走 privacy 行,与主数据彻底隔离——隐私项默认不勾,
     即便用户全选也不会让隐私笔记以主系统身份出现(它只会写回隐私库)。 */
const BK_SCOPE_ITEMS=[
{key:'notes',name:'笔记',desc:'主系统全部笔记与正文'},
{key:'mails',name:'邮件',desc:'收件箱与已删除邮件'},
{key:'assets',name:'图片附件',desc:'正文引用的图片与头像图'},
{key:'settings',name:'设置',desc:'外观、回收站与偏好设置'},
{key:'tags',name:'标签',desc:'标签清单与标签元数据'},
{key:'avatar',name:'头像',desc:'昵称与头像选择'},
{key:'privateNotes',name:'隐私笔记',desc:'隐私系统里的笔记（默认不包含）'},
{key:'privateCfg',name:'隐私系统设置',desc:'隐私标签与隐私筛选条件（默认不包含）'}
];
const BK_SCOPE_DEFAULTS={notes:true,mails:true,assets:true,settings:true,tags:true,avatar:true,privateNotes:false,privateCfg:false};
/* cfg 白名单键到范围分组的映射:
   与 backupFormat.js 的 BACKUP_CONFIG_KEYS 一一对应,两边增删必须同步 */
const BK_CFG_GROUPS={
'settings':'settings','ui':'settings','noteColors':'settings','history':'settings','mailsDeleted':'settings',
'tagMeta':'tags',
'profile':'avatar'
};
/* 读取范围:与默认值合并,老版本设置里缺字段时按默认补齐,不做一次性迁移写入 */
function bkScope(){
var raw=(typeof settings==='object'&&settings)?settings.backupScope:null;
var out={};
for(var k in BK_SCOPE_DEFAULTS){
if(Object.prototype.hasOwnProperty.call(BK_SCOPE_DEFAULTS,k))out[k]=BK_SCOPE_DEFAULTS[k];
}
if(raw&&typeof raw==='object'){
for(var k2 in out){
if(Object.prototype.hasOwnProperty.call(out,k2)&&typeof raw[k2]==='boolean')out[k2]=raw[k2];
}
}
return out;
}
/* 写入范围:只落白名单字段,避免外部对象把无关键写进 settings */
function bkSetScope(next){
var cur=bkScope();
for(var k in cur){
if(Object.prototype.hasOwnProperty.call(cur,k)&&next&&typeof next[k]==='boolean')cur[k]=next[k];
}
settings.backupScope=cur;
saveSettings();
return cur;
}
/* @endregion */

/* @region 备份范围对外接口 */
/* 本次导出的临时范围(仅预览弹窗确认后、导出进行中存在):
   null=沿用设置里保存的范围;非 null=一次性覆盖,导出结束立即清空。
   刻意不写 settings:预览里的勾选是"这份文件怎么导",不是"以后怎么导" */
var _bkScopeOverride=null;
/* 生效范围:格式层与隐私收集都读这里,而不是直接读设置 */
function bkEffectiveScope(){
if(_bkScopeOverride)return bkCopyScope(_bkScopeOverride);
return bkScope();
}
/* backupFormat.js 的 buildNDJSON/_applyParsedBackup 通过本对象读取范围,
   避免把设置面板的 UI 状态直接耦合进格式层;
   返回 null 表示"未定义范围"= 全量(仅用于格式层被单独加载的兜底场景) */
const BackupScope={
current:function(){return bkEffectiveScope();},
defaults:function(){return BK_SCOPE_DEFAULTS;},
items:function(){return BK_SCOPE_ITEMS;},
groupOf:function(cfgKey){return BK_CFG_GROUPS[cfgKey]||'settings';}
};
var _bkScopePanelOpen=false;
/* @endregion */

/* @region 自动备份参数 */
const BK_EVERY_OPTS=[
{val:6,label:'每 6 小时'},
{val:12,label:'每 12 小时'},
{val:24,label:'每天'},
{val:72,label:'每 3 天'},
{val:168,label:'每周'}
];
const BK_LIMIT_OPTS=[
{val:10,label:'10 个'},
{val:20,label:'20 个'},
{val:30,label:'30 个'},
{val:50,label:'50 个'},
{val:0,label:'不限'}
];
const BK_DEFAULT_EVERY=24;
const BK_DEFAULT_LIMIT=20;
/* 开关默认启用:备份是保命能力,静默开着比让用户自己发现更不容易丢数据 */
function bkAutoEnabled(){
return settings.autoBackup!==false;
}
function bkEveryHours(){
var v=parseInt(settings.autoBackupEvery,10);
if(v===6||v===12||v===24||v===72||v===168)return v;
return BK_DEFAULT_EVERY;
}
function bkLimit(){
var v=parseInt(settings.backupLimit,10);
if(v===10||v===20||v===30||v===50||v===0)return v;
return BK_DEFAULT_LIMIT;
}
function bkEveryLabel(h){
for(var i=0;i<BK_EVERY_OPTS.length;i++){
if(BK_EVERY_OPTS[i].val===h)return BK_EVERY_OPTS[i].label;
}
return (typeof t==='function'?t('每 {n} 小时',{n:h}):('每 '+h+' 小时'));
}
function bkLimitLabel(n){
for(var i=0;i<BK_LIMIT_OPTS.length;i++){
if(BK_LIMIT_OPTS[i].val===n)return BK_LIMIT_OPTS[i].label;
}
return (typeof t==='function'?t('{n} 个',{n:n}):(n+' 个'));
}
/* @endregion */

/* @region 隐私数据收集 */
/* 导出侧只搬运密文,不解密:
   - 隐私笔记在 kvDB 里是字符串密文(方案C 之后是 'ZK1.' 前缀、用隐私系统 DEK 封装),
     原样带走即可;恢复时由隐私密码解锁同一把 DEK 才能解开,导出过程本身不接触明文;
   - 隐私标签元数据(tagMeta.privacy)与隐私筛选条件(notex.filter.privacy)
     前者在 store,后者在 sessionStorage,分别读取。
   未勾选对应类别时直接返回空对象,格式层据此不写 privacy 行。
   入参 scopeIn 供导出预览统计使用(只读,不落盘);省略时读生效范围,
   这样导出期间的临时覆盖(_bkScopeOverride)对隐私数据同样生效 */
async function bkCollectPrivacy(scopeIn){
var scope=scopeIn||bkEffectiveScope();
var out={privateNotes:null,tagMeta:null,filter:null};
if(!scope.privateNotes&&!scope.privateCfg)return out;
if(scope.privateNotes){
try{
if(typeof kvDB==='object'&&kvDB&&typeof kvDB.loadEx==='function'){
var r=await kvDB.loadEx('privateNotes');
if(r&&typeof r.value==='string'&&r.value)out.privateNotes=r.value;
}
}catch(e){}
}
if(scope.privateCfg){
try{
var tm=store.get('tagMeta.privacy',null);
if(tm!==undefined&&tm!==null)out.tagMeta=tm;
}catch(e){}
try{
var f=sessionStorage.getItem('notex.filter.privacy');
if(f)out.filter=f;
}catch(e){}
}
return out;
}
/* @endregion */

/* @region 自动备份执行 */
var _bkAutoBusy=false;
var _bkBootDone=false;
/* 自动备份与手动导出的差异:
   - 文件名带 _auto_ 前缀,枚举时被手动备份列表排除;
   - 不弹权限申请(启动时静默):没有存储权限就直接放弃,等用户下次手动导出时再引导;
   - 不弹密码框:无人值守时拿不到 DEK,能写 v6 就写 v6,否则降级 v5 旧加密;
   - 隐私数据按「备份范围」勾选照常收集——此前固定不收集,导致自动备份比手动导出
     少一块内容,用户按勾选项恢复就会丢数据。 */
async function bkRunAuto(){
if(_bkAutoBusy)return false;
/* 导出流程进行中时跳过本次自动备份:两者共用 BackupScope.current(),
   若此刻重叠,一次性范围覆盖会被写进自动备份。
   跳过不丢数据:下一次启动检查会补上这一份 */
if(_bkExporting||_bkScopeOverride)return false;
_bkAutoBusy=true;
try{
if(!bkAutoEnabled())return false;
if(typeof extAvailable!=='function'||!extAvailable())return false;
if(typeof hasStoragePerm==='function'&&!hasStoragePerm())return false;
if(typeof extEnsureRoot!=='function'||!extEnsureRoot())return false;
try{if(typeof prepareBackupAssets==='function')await prepareBackupAssets();}catch(e){}
/* 自动备份同样遵循用户在「备份范围」里的勾选:
   此前固定传 null,导致勾了隐私数据也备份不到隐私系统,
   自动备份出来的文件比手动导出少一块内容——用户按勾选项预期恢复就会丢数据。
   这里与手动导出走同一个收集器,隐私密文原样带出(本模块不解密)。 */
var extra=null;
try{if(typeof bkCollectPrivacy==='function')extra=await bkCollectPrivacy();}catch(e){extra=null;}
/* 定时自动备份无人值守:不弹密码框。有缓存 DEK 写 v6 零知识格式,
   否则降级 v5 旧加密,绝不因解锁失败中断自动备份 */
var text=null;
if(typeof ZKBackup==='object'&&ZKBackup&&typeof ZKBackup.buildText==='function'){
try{text=await ZKBackup.buildText(extra,false);}catch(e){text=null;}
}
if(!text)text=buildEncryptedBackupText(extra);
var name=_autoFileName();
if(await _writeChunked(EXT_BACKUP_DIR+name,text)){
settings.autoBackupLastAt=Date.now();
saveSettings();
bkPrune();
return true;
}
return false;
}catch(e){return false;}
finally{_bkAutoBusy=false;}
}
/* 启动检查:距上次自动备份超过设定间隔才补一份;
   挂载在 notesReady 之后并再延迟几秒,避免与首屏渲染/更新检查抢主线程;
   只跑一次(_bkBootDone),切后台回来重复触发不会叠加备份 */
function bkBootCheck(){
if(_bkBootDone)return;
_bkBootDone=true;
if(!bkAutoEnabled())return;
/* 无任何数据时不建"空备份":此前首次启动(无笔记/邮件)也会静默建一份 _auto_,
   备份列表里就多出一条看起来像"虚假备份"的空文件;有真实内容后才开始自动备份 */
if(!_bkHasData())return;
var last=parseInt(settings.autoBackupLastAt,10);
if(last>0&&Date.now()-last<bkEveryHours()*3600000)return;
bkRunAuto();
}
/* 是否已有可备份的内容:笔记或邮件至少一条 */
function _bkHasData(){
try{
if(typeof notes!=='undefined'&&notes&&notes.length)return true;
}catch(e){}
try{
if(typeof mail!=='undefined'&&mail&&mail.length)return true;
}catch(e){}
try{
if(typeof NotesDataSource==='object'&&NotesDataSource&&typeof NotesDataSource.count==='function'&&NotesDataSource.count()>0)return true;
}catch(e){}
return false;
}
function bkScheduleBootCheck(){
var run=function(){
setTimeout(function(){try{bkBootCheck();}catch(e){}},4000);
};
try{
if(typeof notesReady!=='undefined'&&notesReady&&typeof notesReady.then==='function'){
notesReady.then(run,run);
}else if(document.readyState==='complete'){
run();
}else{
window.addEventListener('load',run);
}
}catch(e){
window.addEventListener('load',run);
}
}
/* @endregion */

/* @region 备份文件上限清理 */
/* 上限口径(实现取舍,写进交付说明):
   - 计数包含手动导出与自动备份(它们都占备份目录的空间);
   - 但只删自动备份:手动导出是用户显式点的"导出",自动删除等于未经确认销毁用户产物;
   - 从最旧的自动备份开始删,直到总数回到上限;
   - 若手动备份本身就超过上限(用户自己导出了 30 份),不再删任何东西,保留全部手动备份。
   v1.1:导入候选列表已包含自动备份,手动份数改用IO层的 extListManualBackups() 计数,
   否则自动备份会被算两次,上限一改就多删文件 */
function bkPrune(){
var limit=bkLimit();
if(limit<=0)return 0;
if(typeof extListAutoBackups!=='function')return 0;
var autos=extListAutoBackups().slice();
var manual=[];
if(typeof extListManualBackups==='function'){
manual=extListManualBackups();
}else if(typeof extListBackups==='function'){
/* IO 层未升级时的兜底:从导入列表里刨掉自动备份,保证互斥 */
manual=extListBackups();
for(var j=0;j<autos.length;j++){
var at=manual.indexOf(autos[j]);
if(at>=0)manual.splice(at,1);
}
}
var total=autos.length+manual.length;
if(total<=limit)return 0;
/* 排序交给本函数,不依赖枚举顺序:
   文件名是 _auto_CloudNoteX-YYYYMMDD-HHMMSS.nox,同前缀下字典序即时间序,
   升序后从头删就是"从最旧删";枚举层将来改排序方向也不会删错文件 */
autos.sort();
var removed=0;
for(var i=0;i<autos.length&&total>limit;i++){
if(extDelete(EXT_BACKUP_DIR+autos[i])){
total--;
removed++;
}
}
return removed;
}
/* @endregion */

/* @region 导出预览计算 */
/* 预览用的纯函数层:不碰 DOM、不读写 settings,
   便于在 Node 里直接断言(dev_work/temp/export_preview_test.js 覆盖的正是这一层)。
   sources 是"当前库里真实有多少东西"的只读快照;
   scope 是"这份备份打算带哪些类别"(可能是设置值,也可能是弹窗里的临时值)。 */
const BK_PREV_UNITS={notes:'篇',mails:'封',assets:'个',settings:'项',tags:'项',avatar:'项',privateNotes:'条',privateCfg:'项'};
/* 按范围白名单复制一份(缺键按 false 补齐),用于临时范围,永不与设置共享引用 */
function bkCopyScope(src){
var out={};
for(var k in BK_SCOPE_DEFAULTS){
if(!Object.prototype.hasOwnProperty.call(BK_SCOPE_DEFAULTS,k))continue;
out[k]=!!(src&&src[k]===true);
}
return out;
}
/* 范围摘要文案:设置页的范围按钮与预览弹窗共用同一口径 */
function bkScopeSummary(scope){
var cur=scope||{};
var n=0,same=true,privacy=false;
for(var k in BK_SCOPE_DEFAULTS){
if(!Object.prototype.hasOwnProperty.call(BK_SCOPE_DEFAULTS,k))continue;
if(cur[k])n++;
if(!!cur[k]!==BK_SCOPE_DEFAULTS[k])same=false;
if((k==='privateNotes'||k==='privateCfg')&&cur[k])privacy=true;
}
if(same)return typeof t==='function'?t('默认项'):'默认项';
return (typeof t==='function'?t('已选'):'已选')+' '+n+' '+(typeof t==='function'?t('项'):'项')+(privacy?' · '+(typeof t==='function'?t('含隐私'):'含隐私'):'');
}
/* 勾选切换(纯函数):至少保留一项,否则导出会得到空备份;
   返回 empty 时 scope 原样,调用方据 empty 给提示 */
function bkToggleScopeValue(scope,key){
var next=bkCopyScope(scope);
var res={scope:next,empty:false,changed:false};
if(!Object.prototype.hasOwnProperty.call(next,key))return res;
next[key]=!next[key];
var any=false;
for(var k in next){
if(Object.prototype.hasOwnProperty.call(next,k)&&next[k]){any=true;break;}
}
if(!any){
res.scope=bkCopyScope(scope);
res.empty=true;
return res;
}
res.changed=true;
return res;
}
/* 统计"这份备份会写入多少记录":口径与 buildNDJSON 的写入逻辑一一对应,不做估算——
   notes/mails 是当前库条数,assets 是资源层已备好 base64 的张数,
   settings/tags/avatar 是 cfg 白名单键按分组计数,
   privateNotes/privateCfg 是隐私密文/隐私配置是否存在(每类最多一条),
   applock 只是校验位(不占记录数,单独展示) */
function bkCountExport(scope,sources){
var sc=scope||{};
var src=sources||{};
var cfg=src.cfg||{};
var prv=src.privacy||{};
var counts={notes:0,mails:0,assets:0,settings:0,tags:0,avatar:0,privateNotes:0,privateCfg:0,applock:0};
if(sc.notes)counts.notes=src.notes|0;
if(sc.mails)counts.mails=src.mails|0;
if(sc.assets)counts.assets=src.assets|0;
if(sc.settings)counts.settings=cfg.settings|0;
if(sc.tags)counts.tags=cfg.tags|0;
if(sc.avatar)counts.avatar=cfg.avatar|0;
if(sc.privateNotes&&prv.notes)counts.privateNotes=1;
if(sc.privateCfg){
if(prv.tagMeta)counts.privateCfg++;
if(prv.filter)counts.privateCfg++;
}
if(src.applock)counts.applock=1;
var total=0;
for(var k in counts){
if(k==='applock')continue;
total+=counts[k];
}
return {counts:counts,total:total};
}
/* @endregion */

/* @region 导出预览数据源 */
/* 采集"库里真实有多少东西"的只读快照;任何一项失败都退化为 0,
   绝不让预览弹窗因为某个子模块异常而打不开 */
async function bkCollectSources(){
var src={notes:0,mails:0,assets:0,cfg:{settings:0,tags:0,avatar:0},privacy:{notes:false,tagMeta:false,filter:false},applock:false};
/* 图片张数必须真实:先让资源层读一次 IDB 并转好 base64,
   之后 backupRecords() 能同步给出张数;已准备好时不重复读盘 */
try{
if(typeof AssetDB==='object'&&AssetDB&&typeof AssetDB.backupRecords==='function'){
src.assets=AssetDB.backupRecords().length;
if(!src.assets&&typeof prepareBackupAssets==='function')await prepareBackupAssets();
src.assets=AssetDB.backupRecords().length;
}
}catch(e){}
try{src.notes=(typeof notes!=='undefined'&&notes)?notes.length:0;}catch(e){}
try{src.mails=(typeof mails!=='undefined'&&mails)?mails.length:0;}catch(e){}
/* cfg 分组计数:与 backupFormat 的 _cfgScopeKey 同一套分组规则 */
try{
if(typeof BACKUP_CONFIG_KEYS!=='undefined'&&BACKUP_CONFIG_KEYS&&typeof _readConfigKey==='function'){
for(var i=0;i<BACKUP_CONFIG_KEYS.length;i++){
var key=BACKUP_CONFIG_KEYS[i];
if(_readConfigKey(key)===undefined)continue;
var grp='settings';
if(typeof BackupScope==='object'&&BackupScope&&typeof BackupScope.groupOf==='function')grp=BackupScope.groupOf(key);
if(src.cfg[grp]===undefined)src.cfg[grp]=0;
src.cfg[grp]++;
}
}
}catch(e){}
/* 隐私:只探测"有没有",不解密、不留副本 */
try{
var pv=await bkCollectPrivacy({privateNotes:true,privateCfg:true});
if(pv){
src.privacy.notes=!!(typeof pv.privateNotes==='string'&&pv.privateNotes);
src.privacy.tagMeta=pv.tagMeta!==undefined&&pv.tagMeta!==null;
src.privacy.filter=!!(typeof pv.filter==='string'&&pv.filter);
}
}catch(e){}
try{src.applock=!!(typeof appLockExportState==='function'&&appLockExportState());}catch(e){}
return src;
}
/* @endregion */

/* @region 导出预览样式 */
/* 内联注入而不写进 css/settings/*:预览弹窗是备份子页私有组件,
   单独成文件会为了一个弹窗引入新的样式文件加载时序;
   类名统一 bkprev- 前缀,避免与 data.css 里既有的备份类冲突。
   结构复用 overlay.css 的 .dlg-wrap/.dlg/.dlg-acts 范式,
   返回键与遮罩由 interaction/cascade.js 自动接管 */
const _BK_PREV_CSS=[
'.bkprev-dlg{width:min(430px,100%);max-height:min(84vh,720px);display:flex;flex-direction:column;padding:20px 20px 16px}',
'.bkprev-dlg h3{margin-bottom:8px}',
'.bkprev-lead{font-size:12px;color:var(--ink2);line-height:1.7;margin:0 0 14px}',
/* 弹窗内只留一层滚动,且不画滚动条(与侧栏标签列表同一做法):
   原来外层+范围清单各有一条,嵌套滚动在触屏上很难受 */
'.bkprev-scroll{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;scrollbar-width:none;-ms-overflow-style:none}',
'.bkprev-scroll::-webkit-scrollbar{width:0;height:0}',
'.bkprev-sec{border:1px solid var(--line);border-radius:14px;margin-bottom:12px;overflow:hidden}',
'.bkprev-head{width:100%;display:flex;align-items:center;gap:10px;padding:11px 12px;background:none;border:0;text-align:left;cursor:pointer;color:inherit;-webkit-tap-highlight-color:transparent}',
'.bkprev-head:active{opacity:.72}',
'.bkprev-head-t{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}',
'.bkprev-head-t b{font-weight:600;font-size:12.5px;color:var(--ink)}',
'.bkprev-head-t i{font-style:normal;font-size:11px;color:var(--ink2)}',
'.bkprev-head .chev{flex:none;width:14px;height:14px;color:var(--ink2);transition:transform .25s var(--ease)}',
'.bkprev-head .chev svg{width:100%;height:100%}',
'.bkprev-head.is-open .chev{transform:rotate(180deg)}',
'.bkprev-body{max-height:0;overflow:hidden;transition:max-height .28s var(--ease)}',
/* 展开后由外层统一滚动,内层不再自成滚动区 */
'.bkprev-body.is-open{max-height:1200px}',
'.bkprev-inner{padding:4px 12px 10px;border-top:1px solid var(--line)}',
'.bkprev-row{display:flex;align-items:center;gap:10px;padding:8px 0;cursor:pointer;-webkit-tap-highlight-color:transparent}',
'.bkprev-row:active{opacity:.75}',
'.bkprev-ck{flex:none;width:19px;height:19px;border-radius:6px;border:1.5px solid var(--line2);background:var(--surface);display:grid;place-items:center;transition:background .2s,border-color .2s}',
'.bkprev-ck [data-ico]{width:11px;height:11px;color:#fff;opacity:0;transform:scale(.4);transition:.2s}',
'.bkprev-ck svg{width:100%;height:100%}',
'.bkprev-row.is-on .bkprev-ck{background:var(--accent);border-color:var(--accent)}',
'.bkprev-row.is-on .bkprev-ck [data-ico]{opacity:1;transform:none}',
'.bkprev-main{flex:1;min-width:0;display:flex;flex-direction:column;gap:1px}',
'.bkprev-main b{font-weight:500;font-size:12.5px;color:var(--ink)}',
'.bkprev-main i{font-style:normal;font-size:11px;color:var(--ink2)}',
'.bkprev-title{padding:11px 12px 0;font-weight:600;font-size:12.5px;color:var(--ink)}',
'.bkprev-stats{padding:2px 12px 10px}',
'.bkprev-stat{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:6px 0;font-size:12.5px;color:var(--ink)}',
'.bkprev-stat em{font-style:normal;font-weight:600;font-size:12px;color:var(--ink2);font-variant-numeric:tabular-nums}',
'.bkprev-stat.total{border-top:1px dashed var(--line2);margin-top:4px;padding-top:8px}',
'.bkprev-empty{padding:6px 2px 10px;font-size:12px;color:var(--ink2);line-height:1.65}',
'.bkprev-note{margin:0 2px 12px;font-size:11px;color:var(--ink2);line-height:1.6}',
'.bkprev-dlg .btn[disabled]{opacity:.45;pointer-events:none}'
].join('');
/* @endregion */

/* @region 导出预览弹窗骨架 */
/* 单例弹窗:v1 一次性注入,之后复用同一节点(与 _bkInjectMenu 同一套路);
   状态只放在 _bkPrevState,节点上不存业务状态,重开时整体重置 */
var _bkPrevState={open:false,sources:null,scope:null,resolve:null};
var _bkPrevWrap=null;
var _BK_PREV_HTML=
'<div class="dlg bkprev-dlg" role="dialog" aria-modal="true" aria-label="导出备份">'+
'<h3>导出备份</h3>'+
'<p class="bkprev-lead">下面是本次会写进备份文件的内容。范围默认沿用「备份列表」里的设置，展开可以只为这一份备份调整，不会改动设置。</p>'+
'<div class="bkprev-scroll">'+
'<div class="bkprev-sec">'+
'<button class="bkprev-head" id="bkprevScopeHead" aria-expanded="false" aria-controls="bkprevScopeBody">'+
'<span class="bkprev-head-t"><b>本次备份范围</b><i id="bkprevScopeTxt">默认项</i></span>'+
'<span class="chev" data-ico="chev"></span>'+
'</button>'+
'<div class="bkprev-body" id="bkprevScopeBody"><div class="bkprev-inner" id="bkprevScopeList"></div></div>'+
'</div>'+
'<div class="bkprev-sec">'+
'<div class="bkprev-title">内容预览</div>'+
'<div class="bkprev-stats" id="bkprevStats"></div>'+
'</div>'+
'</div>'+
'<p class="bkprev-note" id="bkprevNote"></p>'+
'<div class="dlg-acts">'+
'<button class="btn ripple" id="bkprevCancel">取消</button>'+
'<button class="btn btn-accent ripple" id="bkprevOk">导出</button>'+
'</div>'+
'</div>';
/* 样式只注入一次;用 data 属性做标记而不是 id,
   避免在自检里多出一条"引用了未定义的 id" */
function _bkInjectPreviewStyle(){
if(document.querySelector('style[data-bkprev-style]'))return;
var st=document.createElement('style');
st.setAttribute('data-bkprev-style','1');
st.textContent=_BK_PREV_CSS;
(document.head||document.documentElement).appendChild(st);
}
function _bkInjectPreviewDlg(){
if(_bkPrevWrap)return _bkPrevWrap;
_bkInjectPreviewStyle();
var wrap=document.createElement('div');
wrap.className='dlg-wrap';
wrap.id='bkprevWrap';
wrap.setAttribute('role','presentation');
wrap.innerHTML=_BK_PREV_HTML;
document.body.appendChild(wrap);
if(typeof fillIcons==='function')fillIcons(wrap);
_bkPrevWrap=wrap;
return wrap;
}
/* @endregion */

/* @region 导出预览弹窗渲染 */
/* 范围清单:与设置页的 bkRenderScopeList 同构,但读写的是临时 scope,
   勾选只改 _bkPrevState.scope,直到点「导出」才被复制成一次性覆盖 */
function _bkPrevRenderScope(){
var cur=_bkPrevState.scope||{};
var html='';
for(var i=0;i<BK_SCOPE_ITEMS.length;i++){
var it=BK_SCOPE_ITEMS[i];
var on=!!cur[it.key];
html+='<div class="bkprev-row'+(on?' is-on':'')+'" data-bkprev-scope="'+it.key+'" role="checkbox" aria-checked="'+(on?'true':'false')+'">'+
'<span class="bkprev-ck"><span data-ico="check"></span></span>'+
'<span class="bkprev-main"><b>'+esc(it.name)+'</b><i>'+esc(it.desc)+'</i></span>'+
'</div>';
}
var box=document.getElementById('bkprevScopeList');
if(box){
box.innerHTML=html;
if(typeof fillIcons==='function')fillIcons(box);
}
var txt=document.getElementById('bkprevScopeTxt');
if(txt)txt.textContent=bkScopeSummary(cur);
}
/* 内容预览:按真实统计结果逐行列出;范围内没有任何记录时禁用「导出」,
   避免用户导出一个只有 meta 行的空文件 */
function _bkPrevRenderStats(){
var res=bkCountExport(_bkPrevState.scope,_bkPrevState.sources);
var c=res.counts;
var html='';
var shown=0;
for(var i=0;i<BK_SCOPE_ITEMS.length;i++){
var it=BK_SCOPE_ITEMS[i];
var n=c[it.key]|0;
if(!n)continue;
shown++;
html+='<div class="bkprev-stat"><span>'+esc(it.name)+'</span><em>'+n+esc(BK_PREV_UNITS[it.key]||'项')+'</em></div>';
}
if(c.applock)html+='<div class="bkprev-stat"><span>应用锁校验</span><em>已包含</em></div>';
if(!shown&&!c.applock){
html+='<div class="bkprev-empty">当前范围内没有可导出的内容。展开「本次备份范围」，至少勾选一项有数据的类别。</div>';
}else{
html+='<div class="bkprev-stat total"><span>合计</span><em>'+res.total+' 条记录</em></div>';
}
var box=document.getElementById('bkprevStats');
if(box)box.innerHTML=html;
/* 应用锁校验位不占记录数,但它本身也算"这份备份带了一点东西":
   只有应用锁可导时不该把按钮禁掉,否则用户点了导出却永远点不动 */
var hasAny=res.total>0||c.applock>0;
var note=document.getElementById('bkprevNote');
if(note){
if(res.total>0)note.textContent=(typeof t==='function'?t('共 {n} 条记录会加密写入备份文件。',{n:res.total}):('共 '+res.total+' 条记录会加密写入备份文件。'));
else if(c.applock)note.textContent='本次只包含应用锁校验信息，不含任何笔记或设置数据。';
else note.textContent='没有可导出的内容，无法生成备份文件。';
}
var ok=document.getElementById('bkprevOk');
if(ok)ok.disabled=!hasAny;
}
/* 展开/收缩:默认收缩由 CSS 的 max-height:0 完成,
   这里只切换 is-open 类,过渡由 CSS 负责,数字不重算 */
function _bkPrevToggleScope(){
var head=document.getElementById('bkprevScopeHead');
var body=document.getElementById('bkprevScopeBody');
if(!head||!body)return;
var open=!body.classList.contains('is-open');
body.classList.toggle('is-open',open);
head.classList.toggle('is-open',open);
head.setAttribute('aria-expanded',open?'true':'false');
}
/* 勾选变化 → 重算预览数字;至少保留一项(与设置页同一约束) */
function _bkPrevOnListClick(e){
var t=e&&e.target?e.target:null;
var row=(t&&typeof t.closest==='function')?t.closest('[data-bkprev-scope]'):null;
if(!row)return;
var r=bkToggleScopeValue(_bkPrevState.scope,row.getAttribute('data-bkprev-scope'));
if(r.empty){toast('至少要保留一项');return;}
if(!r.changed)return;
_bkPrevState.scope=r.scope;
_bkPrevRenderScope();
_bkPrevRenderStats();
}
/* @endregion */

/* @region 导出预览弹窗打开 */
/* 打开预览并等待用户决定:resolve(scope) = 确认导出这一份;resolve(null) = 取消。
   每次打开都从"设置里的范围 + 折叠状态"开始,不残留上一次的临时勾选。 */
function _bkOpenPreview(sources){
var wrap=_bkInjectPreviewDlg();
if(!wrap)return Promise.resolve(null);
return new Promise(function(resolve){
_bkPrevState.open=true;
_bkPrevState.sources=sources||{};
_bkPrevState.scope=bkScope();
_bkPrevState.resolve=resolve;
var head=document.getElementById('bkprevScopeHead');
var body=document.getElementById('bkprevScopeBody');
var okBtn=document.getElementById('bkprevOk');
var cancelBtn=document.getElementById('bkprevCancel');
var listBox=document.getElementById('bkprevScopeList');
var done=function(scope){
if(!_bkPrevState.open)return;
_bkPrevState.open=false;
wrap.classList.remove('open');
wrap._done=null;
wrap.onclick=null;
if(head)head.onclick=null;
if(listBox)listBox.onclick=null;
if(okBtn)okBtn.onclick=null;
if(cancelBtn)cancelBtn.onclick=null;
var r=_bkPrevState.resolve;
_bkPrevState.resolve=null;
if(r)r(scope||null);
};
/* cascade.js 找 .dlg-wrap.open 后会优先调 _done,这里与遮罩点击走同一出口 */
wrap._done=function(){done(null);};
wrap.onclick=function(e){if(e&&e.target===wrap)done(null);};
if(cancelBtn)cancelBtn.onclick=function(){done(null);};
if(okBtn)okBtn.onclick=function(){done(bkCopyScope(_bkPrevState.scope));};
if(head)head.onclick=_bkPrevToggleScope;
if(listBox)listBox.onclick=_bkPrevOnListClick;
/* 默认收缩:重置类而不是依赖上次状态 */
if(body)body.classList.remove('is-open');
if(head){
head.classList.remove('is-open');
head.setAttribute('aria-expanded','false');
}
_bkPrevRenderScope();
_bkPrevRenderStats();
wrap.classList.add('open');
});
}
/* @endregion */

/* @region 导出入口 */
/* 导出按钮的统一入口(v1.1 起两段式):
   1) 采集数据源快照 → 弹预览确认,拿到"本次范围";
   2) 拿到范围后才真正走 exportBackup(加密写入/权限降级都由它处理);
   取消时直接返回,不调用任何写盘 API,也不动 settings。
   导出期间的范围覆盖在 finally 里清空,异常路径同样不留残留。 */
var _bkExporting=false;
async function bkExportNow(){
if(_bkExporting)return;
if(_bkPrevState.open)return;
_bkExporting=true;
var scope=null;
try{
var sources=await bkCollectSources();
scope=await _bkOpenPreview(sources);
if(!scope)return;
toast('正在生成备份，请稍候…');
_bkScopeOverride=scope;
try{
if(typeof exportBackup==='function')await exportBackup();
}finally{
_bkScopeOverride=null;
}
}catch(e){
_bkScopeOverride=null;
}finally{
_bkExporting=false;
}
if(!scope)return;
try{bkPrune();}catch(e){}
}
/* @endregion */

/* @region 自动备份开关与下拉菜单 */
const BK_EVERY_MENU_ID='bkEveryMenu';
const BK_LIMIT_MENU_ID='bkLimitMenu';
var _bkMenuBound={};
/* 通用下拉:照抄 settingsSwitches.js openTrashDaysMenu 的做法(share-menu + 定位 + 浮层栈),
   关键点是先 add('open') 再定位——定位函数里的 open 守卫会在未打开时直接 return。 */
function _bkInjectMenu(id,opts){
var m=document.getElementById(id);
if(!m){
m=document.createElement('div');
m.className='share-menu';
m.id=id;
m.setAttribute('role','menu');
m.innerHTML=opts.map(function(o){
return '<button class="mo ripple" data-bk-val="'+o.val+'" role="menuitem"><span class="mo-check" data-ico="check"></span>'+o.label+'</button>';
}).join('');
document.body.appendChild(m);
if(typeof fillIcons==='function')fillIcons(m);
}
return m;
}
function _bkMenuPosition(id,btn){
var m=document.getElementById(id);
if(!m||!btn||!m.classList.contains('open'))return;
if(typeof positionMenuAtAnchor==='function'){
var so=document.getElementById('setOverlay');
var boundEl=so?so.querySelector('.sheet-panel'):null;
positionMenuAtAnchor(m,btn,boundEl);
}else{
var r=btn.getBoundingClientRect();
m.style.left=r.left+'px';
m.style.top=(r.bottom+8)+'px';
}
}
function _bkCloseMenu(id,btn){
var m=document.getElementById(id);
if(m)m.classList.remove('open');
if(m&&typeof popoverUnregister==='function')popoverUnregister(m);
if(btn){
btn.classList.remove('open');
btn.setAttribute('aria-expanded','false');
}
}
function _bkOpenMenu(id,opts,btn,syncFn,onPick){
var m=_bkInjectMenu(id,opts);
if(!m||!btn)return;
if(m.classList.contains('open')){_bkCloseMenu(id,btn);return;}
if(syncFn)syncFn();
m.classList.add('open');
_bkMenuPosition(id,btn);
btn.classList.add('open');
btn.setAttribute('aria-expanded','true');
if(!_bkMenuBound[id]){
_bkMenuBound[id]=true;
_on(m,'click',function(e){
var b=e.target.closest('[data-bk-val]');
if(!b)return;
onPick(parseInt(b.dataset.bkVal,10));
});
window.addEventListener('resize',function(){_bkMenuPosition(id,btn);});
}
if(typeof popoverRegister==='function'){
popoverRegister(m,function(){_bkCloseMenu(id,btn);},{anchor:btn});
}
}
function _bkSyncEveryMenu(){
var m=document.getElementById(BK_EVERY_MENU_ID);
if(!m)return;
var cur=bkEveryHours();
m.querySelectorAll('[data-bk-val]').forEach(function(b){
b.classList.toggle('is-on',parseInt(b.dataset.bkVal,10)===cur);
});
}
function _bkSyncLimitMenu(){
var m=document.getElementById(BK_LIMIT_MENU_ID);
if(!m)return;
var cur=bkLimit();
m.querySelectorAll('[data-bk-val]').forEach(function(b){
b.classList.toggle('is-on',parseInt(b.dataset.bkVal,10)===cur);
});
}
function bkSetEvery(v){
settings.autoBackupEvery=v;
saveSettings();
_bkSyncEveryMenu();
_bkSyncAutoUI();
_bkCloseMenu(BK_EVERY_MENU_ID,document.getElementById('autoBackupEveryBtn'));
toast((typeof t==='function'?t('自动备份间隔已改为{every}',{every:bkEveryLabel(v)}):('自动备份间隔已改为'+bkEveryLabel(v))));
}
function bkSetLimit(v){
settings.backupLimit=v;
saveSettings();
_bkSyncLimitMenu();
_bkSyncAutoUI();
_bkCloseMenu(BK_LIMIT_MENU_ID,document.getElementById('backupLimitBtn'));
var removed=bkPrune();
toast(removed>0?(typeof t==='function'?t('上限已改为{limit}，清理了 {n} 份旧备份',{limit:bkLimitLabel(v),n:removed}):('上限已改为'+bkLimitLabel(v)+'，清理了 '+removed+' 份旧备份')):(typeof t==='function'?t('上限已改为{limit}',{limit:bkLimitLabel(v)}):('上限已改为'+bkLimitLabel(v))));
}
function _bkOpenEveryMenu(){
_bkOpenMenu(BK_EVERY_MENU_ID,BK_EVERY_OPTS,document.getElementById('autoBackupEveryBtn'),_bkSyncEveryMenu,bkSetEvery);
}
function _bkOpenLimitMenu(){
_bkOpenMenu(BK_LIMIT_MENU_ID,BK_LIMIT_OPTS,document.getElementById('backupLimitBtn'),_bkSyncLimitMenu,bkSetLimit);
}
/* 同步自动备份相关的全部界面状态:开关、子项展开、两个下拉文案、范围文案 */
function _bkSyncAutoUI(){
var sw=document.getElementById('autoBackupSwitch');
if(sw)sw.setAttribute('aria-checked',bkAutoEnabled()?'true':'false');
var detail=document.getElementById('autoBackupDetail');
if(detail)detail.classList.toggle('is-open',bkAutoEnabled());
var everyTxt=document.getElementById('autoBackupEveryTxt');
if(everyTxt)everyTxt.textContent=bkEveryLabel(bkEveryHours());
var limitTxt=document.getElementById('backupLimitTxt');
if(limitTxt)limitTxt.textContent=bkLimitLabel(bkLimit());
var scopeTxt=document.getElementById('backupScopeTxt');
if(scopeTxt)scopeTxt.textContent=bkScopeText();
}
/* @endregion */

/* @region 备份范围清单 */
/* 文案口径统一由 bkScopeSummary 提供(预览弹窗复用同一份,避免两处口径漂移):
   - 与默认完全一致时显示「默认项」,不打扰用户;
   - 否则显示已选数量;含隐私项时额外标注「含隐私」,
     因为这项决定备份文件里有没有隐私密文,必须在按钮上就能看到。 */
function bkScopeText(){
return bkScopeSummary(bkScope());
}
function bkRenderScopeList(){
var box=document.getElementById('backupScopeList');
if(!box)return;
var cur=bkScope();
var html='';
for(var i=0;i<BK_SCOPE_ITEMS.length;i++){
var it=BK_SCOPE_ITEMS[i];
html+='<div class="bk-row'+(cur[it.key]?' is-on':'')+'" data-bk-scope="'+it.key+'">'+
'<span class="bk-check"><span data-ico="check"></span></span>'+
'<span class="bk-main"><b>'+esc(it.name)+'</b><i>'+esc(it.desc)+'</i></span>'+
'</div>';
}
box.innerHTML=html;
if(typeof fillIcons==='function')fillIcons(box);
}
function bkToggleScopePanel(){
var detail=document.getElementById('backupScopeDetail');
if(!detail)return;
_bkScopePanelOpen=!detail.classList.contains('is-open');
if(_bkScopePanelOpen)bkRenderScopeList();
detail.classList.toggle('is-open',_bkScopePanelOpen);
}
/* 勾选切换:至少保留一项,否则导出会得到空备份;
   切换本身交给纯函数 bkToggleScopeValue(预览弹窗与本页共用同一约束);
   隐私项取消勾选时无需额外清理——导出侧读同一份 scope。 */
function bkToggleScopeItem(key){
var r=bkToggleScopeValue(bkScope(),key);
if(!r.changed){
if(r.empty)toast('至少要保留一项');
return;
}
bkSetScope(r.scope);
bkRenderScopeList();
_bkSyncAutoUI();
}
/* @endregion */

/* @region 页面进入与事件绑定 */
/* settings.js 的 spGoTo('backupset') 会调用本函数(见 settings.js 的 BackupSettings.onEnter 判定) */
function bkOnEnter(){
try{_bkSyncAutoUI();}catch(e){}
try{
if(_bkScopePanelOpen){
var detail=document.getElementById('backupScopeDetail');
if(!detail||!detail.classList.contains('is-open'))_bkScopePanelOpen=false;
else bkRenderScopeList();
}
}catch(e){}
try{bkPrune();}catch(e){}
}
/* 开关:默认启用;关闭只停掉后续自动备份,已存在的自动备份不删除(交由上限或手动清理) */
function bkToggleAuto(){
settings.autoBackup=!bkAutoEnabled();
saveSettings();
_bkSyncAutoUI();
if(bkAutoEnabled()){
toast('已开启自动备份');
bkRunAuto();
}else{
toast('已关闭自动备份，已有备份保留');
}
}
/* @endregion */

/* @region 全局导出与事件绑定 */
/* 供 settings.js 调用(onEnter)与 backupUI 的导出按钮复用(exportNow) */
const BackupSettings={
onEnter:bkOnEnter,
syncUI:function(){_bkSyncAutoUI();},
exportNow:bkExportNow,
scope:function(){return bkScope();},
entries:function(){return BK_SCOPE_ITEMS;}
};
_on(document.getElementById('autoBackupSwitch'),'click',bkToggleAuto);
_on(document.getElementById('autoBackupEveryBtn'),'click',function(e){
e.stopPropagation();
_bkOpenEveryMenu();
});
_on(document.getElementById('backupLimitBtn'),'click',function(e){
e.stopPropagation();
_bkOpenLimitMenu();
});
_on(document.getElementById('backupScopeBtn'),'click',function(e){
e.stopPropagation();
bkToggleScopePanel();
});
_on(document.getElementById('backupScopeList'),'click',function(e){
var row=e.target.closest('[data-bk-scope]');
if(!row)return;
bkToggleScopeItem(row.dataset.bkScope);
});
/* 启动时补一份自动备份(应用启动路径见 js/app.js 的 bootApp,那里不便插入本模块,
   故在 notesReady 完成后自行延迟检查) */
bkScheduleBootCheck();
/* 脚本加载即按已存设置校正一次界面:
   骨架里的开关默认写成 aria-checked="true",用户上次关掉自动备份后
   若不在进入子页时同步,开关会先亮着、点一下才变,属于状态显示错误 */
_bkSyncAutoUI();
/* 显式挂 window:设置面板用的全局 const 已能跨脚本取到,
   这里再挂一份是为了对外暴露的稳定性(控制台调试、其它模块按名字取用) */
window.BackupSettings=BackupSettings;
window.BackupScope=BackupScope;
/* @endregion */
