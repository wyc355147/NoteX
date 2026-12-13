/*
* @file       js/features/data/dataManage.js
* @description 数据管理：占用统计、深度清理、清空与设置重置
* @version     2.2.5
*/
'use strict';
/* 云记 𝗫 (Yunji) · 白云工作室-BaiyunStudio */
/* 本模块驱动设置面板"数据管理"子页(#spPageDataManage),四件事:
   1) 统计应用安装包/笔记正文/图片附件/备份文件/隐私系统/缓存与其他六类占用,
      以双层环形(设备存储空间 vs 本应用占用)+条形图呈现;设备与应用的原始占用
      经 runJava 探测(StatFs + 应用数据目录递归求和),探测不到则环形整块隐藏;
   2) 列出可清理项(备份分档/未引用图片/搜索历史/回收站),危险项一律二次确认;
   3) "清空全部数据":验应用锁密码 → 验隐私密码 → 二次确认(danger) → 物理删除;
   4) "重置所有设置":快照 → 二次确认 → 恢复默认,toast 内提供撤销。
   隐私空间内只统计与管理隐私内容,其余操作改为提示并给"前往主系统"入口。
   所有跨模块能力一律 typeof 探测后调用,缺失则降级并如实提示,不静默失败。 */
/* @region 常量与默认值 */
/* 外环周长:与 js/shell/settingsSkeleton.js 里的 <circle r="42"> 严格对应,
   两处若不同步,弧长会画出缺口或溢出;内环 r=29 由本模块动态注入 */
var DM_RING_CIRC=2*Math.PI*42;
var DM_RING_CIRC_INNER=2*Math.PI*29;
/* 用量极小时弧长按 0 渲染会看起来像"没有统计",给一个最小可见量;
   真实百分比始终由文字给出,不靠弧长表达精度 */
var DM_RING_MIN_VISIBLE=0.015;
/* 类别配色全部落到 css/settings/data.css 里 .sp-page-dm 的局部变量,
   由它们再引用 base.css 的主题变量,保证明/暗两套主题下都成立 */
var DM_COLORS={
notes:'var(--dm-c-notes)',
assets:'var(--dm-c-assets)',
backups:'var(--dm-c-backups)',
privacy:'var(--dm-c-privacy)',
other:'var(--dm-c-other)'
};
/* 原生探测超时:BeanShell 首次解释类定义有编译开销,给足时间又不能拖死页面 */
var DM_PROBE_TIMEOUT=9000;
/* 目录回退的遍历上限:避免极端目录结构把统计拖成分钟级,超限按"下限估计"标注 */
var DM_DIR_CAP={dirs:400,files:6000};
/* settings 默认值:必须与 js/store/state.js 的 Object.assign 字面量保持一致,
   本模块不修改 state.js(只读),故在此复刻一份;state.js 增字段时同步改这里 */
var DM_SETTINGS_DEFAULTS={
theme:'auto',font:'md',side:'left',mode:'write',vibrate:true,split:320,nav:'gesture',
scrollMemory:false,scrollMemoryTrash:false,scrollMemoryMail:false,scrollMemoryMode:'ask',
ctxFocus:true,doubleBack:true,quickScroll:true,quickScrollReverse:false,indentFirst:true,indentOptimize:true,
newFocus:'title',smartPunctuation:true,shareMode:'text',shareFormat:'auto',shareThreshold:200,
privacyQuickIn:false,trashDays:'30',trashExpireWarn:false,trashClearNotice:false,
autoCheckUpdate:true,language:'auto'
};
var DM_UI_DEFAULTS={sort:'updated',view:'grid'};
/* 笔记标记色板默认值,与 js/resources/colorStore.js 的 DEFAULT_NOTE_COLORS 一致 */
var DM_NOTE_COLORS=['#FFC53D','#58C08B','#5B9FE3','#EF7BAE','#A78BF0','#45BFCF'];
/* 标签注册表的空表结构,与 js/features/tags/tagStore.js 的 _tagMetaBlank 一致 */
var DM_TAG_META_BLANK={v:1,sort:'count',tags:{}};
/* localStorage 中属于本应用(主系统+隐私系统)的键前缀,清空数据时按前缀删除 */
var DM_LS_PREFIXES=['yunji.','notex.'];
/* 重置设置的快照范围:只回写这批键,笔记/邮件/图片/隐私密文一律不碰 */
var DM_SNAP_STORE_KEYS=['tagMeta','tagMeta.privacy','qsSide','qsBottom'];
var DM_SNAP_LS_KEYS=['yunji.theme','yunji.theme.pref'];
/* @endregion */
/* @region 字节与文本工具 */
/* 格式化字节:沿用 js/features/stats/stats.js 的 _fmtBytes 口径(该项目里跨模块引用不划算,
   这里独立实现一份,保证数据页在统计页缺席时也能独立工作) */
function _dmFmtBytes(bytes){
var b=Number(bytes);
if(!isFinite(b)||b<0)b=0;
/* 按 1000 进制显示:系统设置、厂商 UI 都用 KB/MB/GB=10^3/10^6/10^9,
   用 1024 会小 7% 左右,和系统"应用详情"对不上 */
if(b<1000)return Math.round(b)+' B';
if(b<1e6)return (b/1e3).toFixed(b<1e4?1:0)+' KB';
if(b<1e9)return (b/1e6).toFixed(b<1e7?1:0)+' MB';
return (b/1e9).toFixed(2)+' GB';
}
/* 百分比:小于 0.1% 不显示 0.0%,直接给"<0.1%",避免"0%"被误读成没有占用 */
function _dmFmtPct(a,b){
if(!(Number(b)>0))return '—';
var p=Number(a)/Number(b)*100;
if(!isFinite(p)||p<0)p=0;
if(p>0&&p<0.1)return '<0.1%';
return (p<10?p.toFixed(1):Math.round(p))+'%';
}
/* 真实 UTF-8 字节数:中文 3 字节、emoji 等增补平面字符 4 字节;
   用字符串长度乘系数会把 emoji 算成 2 字节,偏差可达一倍,故逐码点统计 */
function _dmUtf8Bytes(str){
var s=typeof str==='string'?str:String(str==null?'':str);
var n=0;
for(var i=0;i<s.length;i++){
var c=s.charCodeAt(i);
if(c<0x80){
n+=1;
}else if(c<0x800){
n+=2;
}else if(c>=0xD800&&c<=0xDBFF&&i+1<s.length){
var d=s.charCodeAt(i+1);
if(d>=0xDC00&&d<=0xDFFF){
n+=4;
i++;
}else{
n+=3;
}
}else{
n+=3;
}
}
return n;
}
/* HTML 文本转义:优先复用 utils.js 的 esc,缺失时本地兜底(模块要能单独成立) */
function _dmText(v){
try{
if(typeof esc==='function')return esc(v);
}catch(e){}
return String(v==null?'':v).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}
/* 模块级翻译包装。注意:此前它被定义在 _dmRenderClean 函数体里,
   而同函数里又有一个 var t=state.notes —— var 提升让局部 t 遮蔽了全局 t 函数,
   整个函数内的 T() 全部退化成"原样返回中文模板",数据管理页因此出现
   「共 {n} 个 · {size}」这类字面量。把它提到模块级并改掉遮蔽变量名。 */
var _dmT=function(s,vars){return typeof t==='function'?t(s,vars):s;};
/* 构造可识别的中止异常:验证失败用它与真实错误区分,避免把"用户取消"报成系统故障 */
function _dmAbort(msg){
var e=new Error(msg||'已取消');
e.aborted=true;
return e;
}
/* 配置快照用的深拷贝:settings/ui 都是纯字面量,JSON 足够;
   极端结构下退回浅拷贝,绝不让快照本身抛错中断重置 */
function _dmClone(v){
if(v==null||typeof v!=='object')return v;
try{
return JSON.parse(JSON.stringify(v));
}catch(e){}
var out=Array.isArray(v)?[]:{};
for(var k in v){
if(Object.prototype.hasOwnProperty.call(v,k))out[k]=v[k];
}
return out;
}
/* @endregion */
/* @region 隐私空间限制与回主系统 */
/* 回主系统:优先复用 js/features/privacy/privacy.js 的 _locationMain,
   未加载时按项目既有的"href 失败再 replace"顺序兜底,不另造跳转协议 */
function _dmGoMain(){
try{
if(typeof _locationMain==='function'){
_locationMain();
return true;
}
}catch(e){}
try{
location.href='index.html';
return true;
}catch(e2){}
try{
location.replace('index.html');
}catch(e3){}
return false;
}
/* 隐私空间做不到的动作:不静默拒绝,用 toastAct 给"前往主系统"按钮,
   让用户在通知里一键过去(需求:所有无法在隐私系统完成的功能都这样处理) */
function _dmAskMain(what){
var msg=String(what||(typeof t==='function'?t('此操作'):'此操作'))+(typeof t==='function'?t('需要在主系统中完成'):'需要在主系统中完成');
if(typeof toastAct==='function'){
toastAct(msg,(typeof t==='function'?t('前往主系统'):'前往主系统'),function(){
_dmGoMain();
});
return;
}
toast(msg);
}
/* @endregion */
/* @region 数据采集：笔记与图片资源 */
/* 读全局 notes:隐私模式下它就是隐私笔记数组,统计口径随当前空间自然切换。
   用 try 包裹是因为其它脚本未就绪时访问顶层 let 会抛 TDZ ReferenceError */
function _dmNotesList(){
try{
if(typeof notes!=='undefined'&&notes&&typeof notes.length==='number')return notes;
}catch(e){}
return [];
}
/* 笔记正文占用:标题+正文+标签,按真实 UTF-8 字节估算;
   回收站里的笔记仍占空间,单独计数以便图例说明"含回收站 N 篇" */
function _dmNotesInfo(){
var list=_dmNotesList();
var total=0,trashBytes=0,trashCount=0;
for(var i=0;i<list.length;i++){
var n=list[i]||{};
var b=_dmUtf8Bytes(n.title)+_dmUtf8Bytes(n.body);
var tags=n.tags;
if(tags&&typeof tags.length==='number'){
for(var j=0;j<tags.length;j++)b+=_dmUtf8Bytes(tags[j])+1;
}
total+=b;
if(n.trashed){
trashCount++;
trashBytes+=b;
}
}
return {bytes:total,count:list.length,trashCount:trashCount,trashBytes:trashBytes};
}
/* 资源库字节数:优先遍历记录求和(顺带拿到 owner,供"未引用"判断),失败再退回 usage() */
function _dmAssetUsage(){
if(typeof AssetDB==='undefined'||!AssetDB||typeof AssetDB.usage!=='function')return Promise.resolve(null);
return Promise.resolve(AssetDB.usage()).then(function(u){
u=u||{};
return {bytes:Number(u.bytes)||0,count:Number(u.count)||0};
}).catch(function(){return null;});
}
/* 枚举资源库全部记录:id/owner/bytes。
   AssetDB 没有"列出全部"的公开方法,但它公开了 open(),拿到库后只读游标即可;
   读不到时返回 null,由调用方把"未使用图片"整项标为不可用而不是当成 0 ——
   把"读不到"当成"没有"会诱导用户以为清理成功 */
function _dmAssetRecords(){
if(typeof AssetDB==='undefined'||!AssetDB||typeof AssetDB.open!=='function')return Promise.resolve(null);
return Promise.resolve(AssetDB.open()).then(function(db){
if(!db)return null;
var names=[];
try{
for(var i=0;i<db.objectStoreNames.length;i++)names.push(db.objectStoreNames[i]);
}catch(e){}
if(!names.length)return null;
return new Promise(function(res){
var out=[],finished=false;
function finish(v){
if(finished)return;
finished=true;
res(v);
}
var tx;
try{
tx=db.transaction(names[0],'readonly');
}catch(e){
finish(null);
return;
}
var rq;
try{
rq=tx.objectStore(names[0]).openCursor();
}catch(e){
finish(null);
return;
}
rq.onsuccess=function(){
var cur=rq.result;
if(!cur)return;
var v=cur.value||{};
out.push({
id:v.id!=null?v.id:cur.key,
owner:v.owner==null?'':String(v.owner),
bytes:Number(v.bytes)||0
});
cur.continue();
};
tx.oncomplete=function(){finish(out);};
tx.onerror=function(){finish(null);};
tx.onabort=function(){finish(null);};
});
}).catch(function(){return null;});
}
/* 正文里被引用的资源 id 集合:引用形式固定为 asset:<id>(见 assetDB.js / markdown.js) */
function _dmUsedAssetIds(){
var used={};
var list=_dmNotesList();
for(var i=0;i<list.length;i++){
var body=String((list[i]&&list[i].body)||'');
if(body.indexOf('asset:')<0)continue;
var re=/asset:([A-Za-z0-9_-]+)/g;
var m=re.exec(body);
while(m){
used[m[1]]=1;
m=re.exec(body);
}
}
return used;
}
/* 未被任何笔记引用、且不是头像(owner=profile)的图片。
   头像由 js/features/profile.js 写入,正文里没有 asset: 引用,
   若按"没被引用就删"处理会连用户头像一起清掉,必须显式豁免 */
function _dmUnusedAssets(records){
if(!records)return {unknown:true,ids:[],bytes:0,count:0};
var used=_dmUsedAssetIds();
var ids=[],bytes=0;
for(var i=0;i<records.length;i++){
var r=records[i];
if(!r||r.id==null)continue;
if(r.owner==='profile')continue;
var id=String(r.id);
if(used[id])continue;
ids.push(id);
bytes+=r.bytes;
}
return {unknown:false,ids:ids,bytes:bytes,count:ids.length};
}
/* @endregion */
/* @region 数据采集：备份、隐私与本地配置 */
/* 单文件字节数:项目未封装,直接用原生桥 webapp.gainsize(返回 -1 表示不存在) */
function _dmFileSize(path){
if(!path)return -1;
try{
if(typeof webapp!=='undefined'&&webapp&&typeof webapp.gainsize==='function'){
var n=webapp.gainsize(path);
if(typeof n==='number'&&n>=0)return n;
}
}catch(e){}
return -1;
}
/* 备份目录下全部 .nox 文件名(含 _auto_ 与 _autosave_ 两种自动备份)。
   extListBackups() 只排除 _autosave_,extListManualBackups() 只给手动导出,
   而"清空全部数据"必须连自动备份一起删,故这里自行解析 listfile 的返回
   (以反斜杠分隔、目录项以斜杠结尾),不做前缀过滤 */
function _dmListNox(){
var dir='';
try{
dir=typeof EXT_BACKUP_DIR==='string'?EXT_BACKUP_DIR:'';
}catch(e){
dir='';
}
if(!dir)return [];
var raw=null;
try{
if(typeof extList==='function')raw=extList(dir);
}catch(e){
raw=null;
}
var out=[];
if(raw==null)return out;
String(raw).split('\\').forEach(function(seg){
if(!seg)return;
if(seg.charAt(seg.length-1)==='/')return;
if(/\.nox$/i.test(seg))out.push(seg);
});
return out;
}
/* 备份占用:逐个文件取真实大小;取不到大小时 sizeKnown 置 false,
   图例显示"大小未知"而不是假装 0 B */
function _dmBackupInfo(){
var info={bytes:0,count:0,auto:0,manual:0,sizeKnown:true,available:false,names:[]};
var dir='';
try{
dir=typeof EXT_BACKUP_DIR==='string'?EXT_BACKUP_DIR:'';
}catch(e){
dir='';
}
if(!dir)return info;
info.available=true;
var names=_dmListNox();
info.names=names;
info.count=names.length;
for(var i=0;i<names.length;i++){
/* 自动备份有两种前缀:定时自动备份 _auto_ 与清空前自动备份 _autosave_ */
if(names[i].indexOf('_autosave_')===0||names[i].indexOf('_auto_')===0)info.auto++;
var sz=_dmFileSize(dir+names[i]);
if(sz>=0)info.bytes+=sz;
else info.sizeKnown=false;
}
/* 手动导出份数单独取:extListBackups() 自 backupIO 3.3.0 起已含 _auto_,
   拿它当"手动份数"会让分档清理选错对象(保留自动备份、删光手动备份) */
try{
if(typeof extListManualBackups==='function')info.manual=(extListManualBackups()||[]).length;
}catch(e){}
return info;
}
/* 隐私笔记占用:kvDB 里 privateNotes 存的是隐私层密文串,
   其长度即真实密文规模(不含 IDB 外层加密的固定开销,故标注估算);
   privateNotes.bak 是损坏抢救副本,同属隐私数据,一并计入 */
function _dmPrivacyInfo(){
var enabled=false;
try{
enabled=(typeof privacyIsEnabled==='function')&&!!privacyIsEnabled();
}catch(e){
enabled=false;
}
var mainP=Promise.resolve(null),bakP=Promise.resolve(null),listP=Promise.resolve([]);
try{
if(typeof kvDB!=='undefined'&&kvDB&&typeof kvDB.load==='function'){
mainP=Promise.resolve(kvDB.load('privateNotes')).catch(function(){return null;});
bakP=Promise.resolve(kvDB.load('privateNotes.bak')).catch(function(){return null;});
}
}catch(e){}
try{
if(typeof privacyDB!=='undefined'&&privacyDB&&typeof privacyDB.load==='function'){
listP=Promise.resolve(privacyDB.load()).catch(function(){return [];});
}
}catch(e){}
return Promise.all([mainP,bakP,listP]).then(function(r){
var main=r[0],bak=r[1],arr=r[2];
var count=Array.isArray(arr)?arr.length:0;
var bytes=0,exact=main!=null;
if(main!=null)bytes+=_dmUtf8Bytes(typeof main==='string'?main:JSON.stringify(main));
if(bak!=null)bytes+=_dmUtf8Bytes(typeof bak==='string'?bak:JSON.stringify(bak));
if(main==null&&count>0){
try{
bytes=_dmUtf8Bytes(JSON.stringify(arr));
}catch(e){
bytes=0;
}
exact=false;
}
return {enabled:enabled,bytes:bytes,count:count,exact:exact};
}).catch(function(){
return {enabled:enabled,bytes:0,count:0,exact:false};
});
}
/* localStorage 实际占用:遍历 keys 按 UTF-8 字节累加。
   注意 yunji.* 的值是加密后的 base64,所以这里量到的是落盘真实体积 */
function _dmLocalInfo(){
var bytes=0,keys=0,list=[];
try{
for(var i=0;i<localStorage.length;i++){
var k=localStorage.key(i);
if(k==null)continue;
var v='';
try{
v=localStorage.getItem(k)||'';
}catch(e){
v='';
}
keys++;
bytes+=_dmUtf8Bytes(k)+_dmUtf8Bytes(v);
list.push(k);
}
}catch(e){}
return {bytes:bytes,keys:keys,list:list};
}
/* 搜索历史条数:优先内存(各空间持有各自的 searchHistory),再退回持久化值;
   键按空间分区,隐私系统读 history.privacy,不碰主系统那份 */
function _dmHistoryCount(){
try{
if(typeof searchHistory!=='undefined'&&searchHistory&&typeof searchHistory.length==='number')return searchHistory.length;
}catch(e){}
var arr=null;
try{
if(typeof store!=='undefined'&&store&&typeof store.get==='function')arr=store.get(_historyKey(),[]);
}catch(e){}
return Array.isArray(arr)?arr.length:0;
}
/* 设备配额:usage 为本源实际占用,quota 为可用上限。
   该接口在部分 WebView 上缺省或返回无意义值,一律降级为 null 而不是报错 */
function _dmEstimate(){
try{
if(typeof navigator==='undefined'||!navigator.storage||typeof navigator.storage.estimate!=='function')return Promise.resolve(null);
return Promise.resolve(navigator.storage.estimate()).then(function(e){
if(!e)return null;
var usage=Number(e.usage);
var quota=Number(e.quota);
if(!isFinite(usage)||usage<0)usage=0;
if(!isFinite(quota)||quota<0)quota=0;
return {usage:usage,quota:quota};
}).catch(function(){return null;});
}catch(e){
return Promise.resolve(null);
}
}
/* 是否运行在隐私空间:隐私页与主系统共用同一份 IndexedDB 与 localStorage,
   在其中执行"清空全部数据/重置设置"会波及主系统,故一律拒绝 */
function _dmIsPrivacy(){
try{
return !!(typeof window!=='undefined'&&window.__PRIVACY_MODE__);
}catch(e){
return false;
}
}
/* @endregion */
/* @region 应用占用探测：原生接口 */
/* 能否拿到"整个应用占用"与"设备总容量",决定了环形图是否存在:
   原生桥(webapp.runJava)可用时用 StatFs + 目录递归求和;不可用时退回
   getdirc/getdirb 逐层遍历(只拿得到应用占用,拿不到设备总量)。
   探测结果在本次会话内缓存,避免每次刷新都跑一遍线程 */
var _dmJavaReady=false;
var _dmProbeCache=null;
/* Java 源码。BeanShell 限制:禁注解与 Lambda,匿名内部类只能引用 final 变量,
   故先把局部结果落成 final 再拼回传串;回调只传数字串,省掉 JSON 引号转义 */
function _dmJavaSource(){
return 'import java.io.File;'+
'long dmDirSize(File dir){'+
'if(dir==null)return 0;'+
'long sum=0;'+
'java.util.ArrayList st=new java.util.ArrayList();'+
'st.add(dir);'+
'int guard=0;'+
'while(st.size()>0&&guard<8000){'+
'guard++;'+
'File d=(File)st.remove(st.size()-1);'+
'File[] ch=d.listFiles();'+
'if(ch==null)continue;'+
'for(int i=0;i<ch.length;i++){'+
'File f=ch[i];'+
'try{'+
'if(f.isDirectory()){st.add(f);}else{sum+=f.length();}'+
'}catch(Throwable e){}'+
'}'+
'}'+
'return sum;'+
'}'+
'void dmScanSize(String cb){'+
'final String _cb=cb;'+
'new Thread(new Runnable(){'+
'public void run(){'+
'long t=0,f=0,a=0,d=0,x=0;'+
'try{'+
'android.os.StatFs sf=new android.os.StatFs(android.os.Environment.getDataDirectory().getPath());'+
't=sf.getTotalBytes();'+
'f=sf.getAvailableBytes();'+
'}catch(Throwable e){}'+
'long ad=0;'+
'try{'+
'File cp=new File(context.getPackageCodePath());'+
'a=cp.length();'+
/* 安装包只是"应用本体"的一部分:同一目录下还有 lib/ 与 oat/,
   系统"应用详情"里看到的大小把它们算在一起,这里也一起算 */
'File cd=cp.getParentFile();'+
'ad=cd!=null?dmDirSize(cd):0;'+
'if(ad<a)ad=a;'+
'}catch(Throwable e){ad=a;}'+
'try{d=dmDirSize(new File(context.getApplicationInfo().dataDir));}catch(Throwable e){}'+
'try{'+
'File ef=context.getExternalFilesDir(null);'+
'if(ef!=null){'+
'File p=ef.getParentFile();'+
'if(p!=null)p=p.getParentFile();'+
'if(p!=null)x=dmDirSize(p);'+
'}'+
'}catch(Throwable e){}'+
'final long _t=t;'+
'final long _f=f;'+
'final long _a=a;'+
'final long _d=d;'+
'final long _x=x;'+
'final long _ad=ad;'+
'final String _js="window."+_cb+"(\'"+_t+"\',\'"+_f+"\',\'"+_a+"\',\'"+_d+"\',\'"+_x+"\',\'"+_ad+"\')";'+
'webview.post(new Runnable(){'+
'public void run(){'+
'try{webview.evaluateJavascript(_js,null);}catch(Throwable e){}'+
'}'+
'});'+
'}'+
'}).start();'+
'}';
}
/* 调原生探测并等回调:任一环节失败都 resolve(null),由目录回退接管 */
function _dmProbeNative(){
if(_dmProbeCache)return Promise.resolve(_dmProbeCache);
if(typeof webapp==='undefined'||!webapp||typeof webapp.runJava!=='function')return Promise.resolve(null);
return new Promise(function(res){
var cb='__dmSize_'+Date.now()+'_'+Math.random().toString(36).slice(2,7);
var done=false;
var timer=setTimeout(function(){
if(done)return;
done=true;
try{delete window[cb];}catch(e){}
res(null);
},DM_PROBE_TIMEOUT);
window[cb]=function(total,free,apk,data,ext,body){
if(done)return;
done=true;
clearTimeout(timer);
try{delete window[cb];}catch(e){}
var out={
ok:false,src:'java',
totalBytes:Number(total)||0,
freeBytes:Number(free)||0,
apkBytes:Number(apk)||0,
bodyBytes:Number(body)||0,
dataBytes:Number(data)||0,
extBytes:Number(ext)||0,
partial:false
};
/* 设备总容量是环形图的前提:拿不到就当原生探测不可用 */
out.ok=out.totalBytes>0&&(out.dataBytes>0||out.apkBytes>0);
if(out.ok)_dmProbeCache=out;
res(out.ok?out:null);
};
try{
if(!_dmJavaReady){
webapp.runJava(_dmJavaSource());
_dmJavaReady=true;
}
webapp.runJava('dmScanSize("'+cb+'");');
}catch(e){
if(done)return;
done=true;
clearTimeout(timer);
try{delete window[cb];}catch(_){}
res(null);
}
});
}
/* @endregion */
/* @region 应用占用探测：目录回退 */
/* 逐层遍历一个目录并累加文件大小;listfile 返回"目录/\\文件"形式,
   目录项以斜杠结尾。超过上限立刻停手并标记 partial(只说"至少这么多") */
function _dmWalkSize(root,cap){
var out={bytes:0,dirs:0,files:0,partial:false};
if(!root)return out;
var stack=[root],i,segs,seg,path,raw,sz,dir;
while(stack.length){
if(out.dirs>=cap.dirs||out.files>=cap.files){
out.partial=true;
break;
}
dir=String(stack.pop()).replace(/\/+$/,'');
if(!dir)continue;
out.dirs++;
raw=null;
try{
if(typeof extList==='function')raw=extList(dir);
}catch(e){
raw=null;
}
if(raw==null)continue;
segs=String(raw).split('\\');
for(i=0;i<segs.length;i++){
seg=segs[i];
if(!seg)continue;
path=dir+'/'+seg.replace(/\/$/,'');
if(seg.charAt(seg.length-1)==='/'){
if(seg==='/'||seg==='./'||seg==='../')continue;
stack.push(path);
}else{
out.files++;
sz=_dmFileSize(path);
if(sz>0)out.bytes+=sz;
if(out.files>=cap.files){
out.partial=true;
break;
}
}
}
}
return out;
}
/* 内部数据目录的父级(/data/data/包名)与外部应用目录求和;
   getdirc 返回到 files,截掉末段才能把 databases/shared_prefs 算进去 */
function _dmProbeDirs(){
if(_dmProbeCache)return Promise.resolve(_dmProbeCache);
var base='',extRoot='';
try{
if(typeof webapp!=='undefined'&&webapp&&typeof webapp.getdirc==='function')base=String(webapp.getdirc()||'');
}catch(e){
base='';
}
if(!base)return Promise.resolve(null);
var out={ok:false,src:'dirs',totalBytes:0,freeBytes:0,apkBytes:0,dataBytes:0,extBytes:0,partial:false};
var r1=_dmWalkSize(base.replace(/\/files$/,''),DM_DIR_CAP);
out.dataBytes=r1.bytes;
if(r1.partial)out.partial=true;
try{
if(typeof webapp!=='undefined'&&webapp&&typeof webapp.getdirb==='function')extRoot=String(webapp.getdirb()||'');
}catch(e){
extRoot='';
}
if(extRoot){
var r2=_dmWalkSize(extRoot.replace(/\/files$/,''),DM_DIR_CAP);
out.extBytes=r2.bytes;
if(r2.partial)out.partial=true;
}
if(out.dataBytes>0||out.extBytes>0){
_dmProbeCache=out;
return Promise.resolve(out);
}
return Promise.resolve(null);
}
/* 统一入口:原生优先,回退目录遍历;两者都拿不到返回 null */
function _dmProbeStorage(){
return _dmProbeNative().then(function(nat){
if(nat)return nat;
return _dmProbeDirs();
}).catch(function(){
return null;
});
}
/* @endregion */
/* @region 数据采集：汇总口径 */
/* 汇总一次完整统计。口径(全部真实读取,仅"笔记正文"与"隐私系统"按字节估算):
    应用安装包 = getPackageCodePath() 的文件大小
    笔记正文   = 标题+正文+标签的真实 UTF-8 字节(含回收站)
    图片附件   = 资源库记录 bytes 之和(真实)
    备份文件   = 备份目录 .nox 的文件大小(真实;桥不可用时标"未知")
    隐私系统   = privateNotes 密文 + 抢救副本字节(准真实,与其它类型同级)
    缓存与其他 = 应用占用减去以上各类,含应用本体(安装包)、邮件、索引、页面缓存与本地配置
    应用占用   = APK + 内部数据目录 + 外部应用目录;探测失败退回 estimate().usage
    设备空间   = StatFs(/data) 的 totalBytes 与 availableBytes */
function _dmCollect(){
var hideMain=_dmIsPrivacy();
var recordsP=hideMain?Promise.resolve(null):_dmAssetRecords();
return Promise.all([_dmEstimate(),recordsP,_dmAssetUsage(),_dmPrivacyInfo(),_dmProbeStorage()]).then(function(r){
var est=r[0],records=r[1],usageInfo=r[2],priv=r[3],probe=r[4];
var notesInfo=_dmNotesInfo();
var backupInfo=_dmBackupInfo();
var localInfo=_dmLocalInfo();
var unused=hideMain?{unknown:true,ids:[],bytes:0,count:0}:_dmUnusedAssets(records);
var assets={bytes:0,count:0};
if(records){
for(var i=0;i<records.length;i++)assets.bytes+=records[i].bytes;
assets.count=records.length;
}else if(usageInfo){
assets.bytes=usageInfo.bytes;
assets.count=usageInfo.count;
}
/* 应用本体 = 安装包所在目录(含 lib/ 与 oat/),系统"应用详情"就是这么算的;
   应用数据 = 私有数据目录 + 外部数据目录。两者相加才是应用在设备上的总占用 */
var apkBytes=probe?((Number(probe.apkBytes)||0)):0;
var bodyBytes=probe?((Number(probe.bodyBytes)||0)):0;
if(bodyBytes<apkBytes)bodyBytes=apkBytes;
var dataSideBytes=probe?((Number(probe.dataBytes)||0)+(Number(probe.extBytes)||0)):0;
var deviceTotal=probe?((Number(probe.totalBytes)||0)):0;
var deviceFree=probe?((Number(probe.freeBytes)||0)):0;
var probeBytes=probe?(bodyBytes+dataSideBytes):0;
var appBytes=0;
var items=[];
if(hideMain){
/* 隐私空间:只报隐私内容,设备信息与主系统数据一概不读 */
items.push({
key:'privacy',label:'隐私系统',bytes:priv.bytes,color:DM_COLORS.privacy,est:!priv.exact,
tip:priv.exact?'隐私笔记占用空间（含异常保护副本）':'无法读取实际占用，按明文估算'
});
appBytes=priv.bytes;
deviceTotal=0;
deviceFree=0;
apkBytes=0;
}else{
items.push({
key:'notes',label:'笔记正文',bytes:notesInfo.bytes,color:DM_COLORS.notes,est:true,
tip:(typeof t==='function'?t('标题、正文与标签按 UTF-8 字节估算，含回收站 {n} 篇',{n:notesInfo.trashCount}):'标题、正文与标签按 UTF-8 字节估算，含回收站 '+notesInfo.trashCount+' 篇')
});
items.push({
key:'assets',label:'图片附件',bytes:assets.bytes,color:DM_COLORS.assets,est:false,
tip:records?'资源库实际字节，含头像':'资源库统计接口不可用'
});
if(backupInfo.available){
items.push({
key:'backups',label:'备份文件',bytes:backupInfo.bytes,color:DM_COLORS.backups,est:!backupInfo.sizeKnown,
tip:backupInfo.sizeKnown?'备份目录内 .nox 实际大小':'部分备份文件大小无法读取'
});
}
/* 有密文就统计:privacyIsEnabled() 在部分页面不可用，
   仅凭它判断会让"明明有隐私数据却看不到占用" */
if(priv.enabled||priv.bytes>0){
items.push({
key:'privacy',label:'隐私系统',bytes:priv.bytes,color:DM_COLORS.privacy,est:!priv.exact,
tip:priv.exact?'隐私笔记占用空间（需进入隐私系统清理）':'无法读取实际占用，按明文估算'
});
}
/* 安装包不单列:用户按"数据"看这张图,APK 本体不是他能清理的东西。
   它的字节自然落进下面的 otherBytes 差额(= appBytes - known),总数仍然对得上 */
if(probeBytes>0){
appBytes=probeBytes;
}else if(est&&est.usage>0){
appBytes=est.usage;
}
}
/* 差额归入"缓存与其他":拿不到应用总占用时退回本地配置体积,
   绝不把差额硬算成某一类,避免用户按假数字做删除决策 */
var known=0;
for(var j=0;j<items.length;j++)known+=items[j].bytes;
var otherBytes=0;
if(!hideMain){
/* "缓存与其他"只描述应用数据这一侧:应用本体不进来(它往往占大头,混进来会让这一项显得很夸张) */
if(probe&&dataSideBytes>0)otherBytes=Math.max(0,dataSideBytes-known);
else if(appBytes>0)otherBytes=Math.max(0,appBytes-known-bodyBytes);
if(!(otherBytes>0)&&!(appBytes>0)&&!(probe&&dataSideBytes>0))otherBytes=localInfo.bytes;
if(appBytes<=0)appBytes=known+otherBytes;
/* usage 有时小于实际文件体积(浏览器未计入目录),此时以已知类之和为准,
   避免"总占用"比它下面几项相加还小 */
if(appBytes<known)appBytes=known;
items.push({
key:'other',label:'缓存与其他',bytes:otherBytes,color:DM_COLORS.other,est:true,
tip:appBytes>known?'应用本体、邮件、索引与页面缓存等差额，卸载重装才会释放':'本地配置与应急副本'
});
}
/* 条形图按占用从大到小:排序放在采集侧,渲染侧只管画 */
items.sort(function(a,b){return b.bytes-a.bytes;});
var deviceUsed=deviceTotal>0?Math.max(0,deviceTotal-deviceFree):0;
return {
items:items,
total:appBytes,
appBytes:appBytes,
deviceTotal:deviceTotal,
deviceFree:deviceFree,
deviceUsed:deviceUsed,
ringOk:(!hideMain)&&deviceTotal>0&&appBytes>0,
probe:probe,
bodyBytes:bodyBytes,
apkBytes:apkBytes,
dataSideBytes:dataSideBytes,
usage:est?est.usage:0,
quota:est?est.quota:0,
quotaPct:(est&&est.quota>0)?Math.min(1,est.usage/est.quota):0,
notes:notesInfo,
assets:assets,
backups:backupInfo,
privacy:priv,
local:localInfo,
unused:unused,
historyCount:_dmHistoryCount(),
hideMain:hideMain,
at:Date.now()
};
}).catch(function(e){
try{
if(typeof console!=='undefined'&&console.warn)console.warn('[DataManage] 采集失败:',e);
}catch(_){}
return null;
});
}
/* @endregion */
/* @region 渲染：环形与设备摘要 */
/* 双层弧:外环=设备已用占总量,内环=本应用占设备比例。
   设备总量拿不到时整块隐藏并给一行说明,绝不用域名 quota 冒充设备容量 */
function _dmRingArc(el,circ,pct){
if(!el)return;
var shown=pct>0?pct:0;
if(shown<DM_RING_MIN_VISIBLE)shown=DM_RING_MIN_VISIBLE;
if(shown>1)shown=1;
var arc=circ*shown;
try{
el.style.strokeDasharray=arc.toFixed(2)+' '+(circ-arc).toFixed(2);
el.style.strokeDashoffset='0';
}catch(e){}
}
function _dmRenderRing(state){
var page=document.getElementById('spPageDataManage');
var head=page?page.querySelector('.dm-head'):null;
var note=document.getElementById('dmRingNote');
var sum=document.getElementById('dmSum');
if(!state.ringOk){
if(head)head.style.display='none';
if(note){
note.style.display='';
if(state.hideMain)note.textContent=_dmT('隐私空间只统计隐私内容，不读取设备存储信息');
else if(state.appBytes>0)note.textContent=(typeof t==='function'?t('已统计本应用占用 {size}；设备存储空间无法读取，环形占比已隐藏',{size:_dmFmtBytes(state.appBytes)}):'已统计本应用占用 '+_dmFmtBytes(state.appBytes)+'；设备存储空间无法读取，环形占比已隐藏');
else note.textContent=_dmT('设备存储空间无法读取，环形占比已隐藏');
}
return;
}
if(head)head.style.display='';
if(note)note.style.display='none';
_dmRingArc(document.getElementById('dmRingFg'),DM_RING_CIRC,state.deviceTotal>0?state.deviceUsed/state.deviceTotal:0);
_dmRingArc(document.getElementById('dmRingApp'),DM_RING_CIRC_INNER,state.deviceTotal>0?state.appBytes/state.deviceTotal:0);
var totalEl=document.getElementById('dmTotalTxt');
if(totalEl)totalEl.textContent=_dmFmtBytes(state.appBytes);
var sub=document.getElementById('dmTotalSub');
if(sub)sub.textContent=_dmT('应用占用');
if(sum){
sum.innerHTML=
'<div class="dm-sum-row"><span>'+_dmT('设备存储空间')+'</span><b>'+_dmFmtBytes(state.deviceTotal)+'</b></div>'+
'<div class="dm-sum-row"><span>'+_dmT('设备已用')+'</span><b>'+_dmFmtBytes(state.deviceUsed)+' · '+_dmFmtPct(state.deviceUsed,state.deviceTotal)+'</b></div>'+
'<div class="dm-sum-row"><span>'+_dmT('可用空间')+'</span><b>'+_dmFmtBytes(state.deviceFree)+'</b></div>'+
'<div class="dm-sum-row is-app"><span>'+_dmT('本应用占比')+'</span><b>'+_dmFmtPct(state.appBytes,state.deviceTotal)+'</b></div>'+
(state.bodyBytes>0?('<div class="dm-sum-row"><span>'+_dmT('其中应用本体')+'</span><b>'+_dmFmtBytes(state.bodyBytes)+'</b></div>'):'');
}
}
/* @endregion */
/* @region 渲染：条形图与统计口径 */
/* 条形宽度按"最大类"归一化(不按总量):否则小类会挤成几像素无法辨识。
   这里只回答"占用在哪",能不能清属于下方"可清理"区的职责 */
function _dmRenderBars(state){
var box=document.getElementById('dmBars');
if(!box)return;
/* 条长 = 该项占"应用总占用"的比例,轨道整条即总量:
   这样每一项的视觉长度可以直接相加理解,不会出现"最大项永远满格"的误读 */
var total=Number(state.total)||0;
var html='';
for(var i=0;i<state.items.length;i++){
var it=state.items[i];
var w=total>0?Math.round(it.bytes/total*100):0;
if(it.bytes>0&&w<2)w=2;
if(w>100)w=100;
var tag='';
var cls='dm-bar-row';
var attr='';
/* 隐私空间内条形图只有隐私一类,再给"去隐私系统清理"的入口没有意义 */
if(it.key==='privacy'&&!state.hideMain){
tag='<i class="dm-bar-tag">'+_dmT('隐私系统内清理')+'</i>';
cls+=' is-link';
attr=' data-dm-item="privacy" role="button" tabindex="0"';
}
html+='<div class="'+cls+'"'+attr+'>'+
'<div class="dm-bar-top"><span>'+_dmText(it.label)+tag+'</span><b>'+_dmFmtBytes(it.bytes)+'</b></div>'+
'<div class="dm-bar-track"><div class="dm-bar-fill" style="width:'+w+'%;background:'+it.color+'"></div></div>'+
'</div>';
}
box.innerHTML=html;
}
/* 统计口径:原来那段常驻小字改为问号按钮点开的面板,默认收起不干扰阅读 */
function _dmRenderScope(state){
var panel=document.getElementById('dmScopePanel');
if(!panel)return;
var rows=['<div class="dm-scope-h">'+_dmT('统计口径')+'</div>'];
rows.push('<div class="dm-scope-li">'+_dmT('应用占用 = 应用本体（安装包与其 lib、oat 目录）+ 应用数据目录 + 外部应用目录求和；设备存储空间取系统分区的总量与可用量。')+'</div>');
rows.push('<div class="dm-scope-li">'+_dmT('下面的分类只统计"应用数据"这一侧，不含应用本体——本体随安装包存在，卸载重装才会释放，也不能单独清理。')+'</div>');
for(var i=0;i<state.items.length;i++){
var it=state.items[i];
if(!it||!it.tip)continue;
rows.push('<div class="dm-scope-li"><b>'+_dmText(_dmT(it.label))+'</b>：'+_dmText(_dmT(it.tip))+'</div>');
}
if(state.probe&&state.probe.partial)rows.push('<div class="dm-scope-li is-warn">'+_dmT('目录遍历达到上限，占用为下限估计。')+'</div>');
if(!state.probe&&!state.hideMain)rows.push('<div class="dm-scope-li is-warn">'+_dmT('原生存储接口不可用，应用占用取自浏览器上报值。')+'</div>');
panel.innerHTML=rows.join('');
}
/* @endregion */
/* @region 渲染：可清理项 */
/* 一行一个可清理对象:名称 + 规模 + 分级按钮。
   按钮色调承担风险提示:普通=中性,需确认=警示色,不可恢复=红色(danger) */
function _dmCleanRow(name,meta,acts,note){
var html='<div class="dm-cl">'+
'<div class="dm-cl-top"><span class="dm-cl-name">'+_dmText(name)+'</span><b class="dm-cl-meta">'+_dmText(meta)+'</b></div>'+
(note?'<div class="dm-cl-note">'+_dmText(note)+'</div>':'')+
'<div class="dm-cl-acts">';
for(var i=0;i<acts.length;i++){
var a=acts[i];
html+='<button class="dm-act" data-dm-act="'+a.act+'" data-tone="'+(a.tone||'')+'"'+
(a.hint?' title="'+_dmText(a.hint)+'" aria-label="'+_dmText(a.hint)+'"':'')+'>'+_dmText(a.label)+'</button>';
}
return html+'</div></div>';
}
function _dmRenderClean(state){
var box=document.getElementById('dmCleanList');
if(!box)return;
var rows=[];
if(state.hideMain){
var notesState=state.notes||{trashCount:0,trashBytes:0};
if(notesState.trashCount>0){
rows.push(_dmCleanRow('隐私回收站',_dmT('{n} 篇 · {size}',{n:notesState.trashCount,size:_dmFmtBytes(notesState.trashBytes)}),[
{act:'trash',label:'永久删除',tone:'danger',hint:'删除隐私回收站中的全部笔记'}
],'只统计与清理隐私内容，主系统数据不可见'));
}
if(!rows.length){
box.innerHTML='<div class="ab-empty">'+_dmT('隐私系统暂无可清理的内容')+'</div>';
return;
}
box.innerHTML='<div class="dm-cl-list">'+rows.join('')+'</div>';
return;
}
var b=state.backups;
if(b&&b.count>0){
var meta=_dmT('共 {n} 个 · {size}',{n:b.count,size:_dmFmtBytes(b.bytes)});
if(!b.sizeKnown)meta+=_dmT('（大小部分未知）');
if((b.manual||0)>0||(b.auto||0)>0)meta+=_dmT('（手动 {a} · 自动 {b}）',{a:b.manual||0,b:b.auto||0});
var acts=[{act:'bkKeep1',label:'保留最新',hint:'仅保留最近一份手动备份，其余全部删除'}];
/* 手动超过 5 份才给这一档:按总数判断会出现"手动只有 3 份也显示保留 5 份"的空档 */
if((b.manual||0)>5)acts.push({act:'bkKeep5',label:'保留 5 份',hint:'保留最近五份手动备份，其余全部删除'});
acts.push({act:'bkAll',label:'全部删除',tone:'danger',hint:'删除全部备份文件，含自动备份'});
rows.push(_dmCleanRow('备份文件',meta,acts,'自动备份是临时快照，分档清理时会被一并清除'));
}
var u=state.unused;
if(u&&!u.unknown&&u.count>0){
rows.push(_dmCleanRow('未使用的图片',_dmT('{n} 张 · {size}',{n:u.count,size:_dmFmtBytes(u.bytes)}),[
{act:'assets',label:'清理',tone:'danger',hint:'删除没有被任何笔记引用的图片'}
],'头像与正在被引用的图片不会被删除'));
}
if(state.historyCount>0){
rows.push(_dmCleanRow('搜索历史',_dmT('{n} 条',{n:state.historyCount}),[
{act:'history',label:'清空',tone:'warn',hint:'清空全部搜索记录'}
]));
}
var tr=state.notes;
if(tr&&tr.trashCount>0){
rows.push(_dmCleanRow('回收站',_dmT('{n} 篇 · {size}',{n:tr.trashCount,size:_dmFmtBytes(tr.trashBytes)}),[
{act:'trash',label:'永久删除',tone:'danger',hint:'删除回收站中的全部笔记'}
],'删除后不可恢复，也不会进入回收站'));
}
if(!rows.length){
box.innerHTML='<div class="ab-empty">'+_dmT('暂无可清理的内容')+'</div>';
return;
}
box.innerHTML='<div class="dm-cl-list">'+rows.join('')+'</div>';
}
/* @endregion */
/* @region 清理动作：备份文件分档 */
/* 生成删除清单。"最近 N 份"直接取 extListManualBackups() 的前 N 项:
   该函数用 _noxSortDesc 按文件名内嵌时间戳倒序,且只含手动导出
   (backupIO 3.3.0 起 extListBackups() 已纳入 _auto_ 自动备份,
   拿它做"手动份数"会保留自动备份、把手动备份删光);
   本模块不再自行排序,前缀不参与比较,避免 _autosave_ 这类下划线前缀被排到最前 */
function _dmBackupPlan(keep){
var all=_dmBackupInfo().names.slice();
var keepN=Number(keep)||0;
if(keepN<=0)return {names:all,keep:[]};
var manual=[];
try{
if(typeof extListManualBackups==='function')manual=extListManualBackups()||[];
}catch(e){
manual=[];
}
var keepList=manual.slice(0,keepN);
if(!keepList.length)return {names:all,keep:[]};
var out=[];
for(var i=0;i<all.length;i++){
var N=all[i];
if(keepList.indexOf(N)>=0)continue;
/* _autosave_ 是"清空主系统之前"自动拍的逃生快照。
   分档清理只删常规备份、把它留下:否则用户清完备份后悔了,连最后一根救命稻草都没了。
   只有明确选"全部删除"时才连它一起清。 */
if(keepN>0&&N.indexOf('_autosave_')===0)continue;
out.push(N);
}
return {names:out,keep:keepList};
}
/* 分档清理:keep=0 全删,keep=1 保留最近一份,keep=5 保留最近五份。
   keep>0 时只保留手动备份,自动备份一律清除(临时快照,留着只占空间)。
   删除前必须二次确认(danger),删除后立即重算统计,避免界面数字与实际脱节 */
function _dmCleanBackups(keep){
if(_dmIsPrivacy()){
_dmAskMain('清理备份文件');
return;
}
var info=_dmBackupInfo();
if(!info.count){
toast('没有可清理的备份');
return;
}
var plan=_dmBackupPlan(keep);
var names=plan.names;
if(!names.length){
toast('没有可清理的备份');
return;
}
var msg;
if(plan.keep.length){
msg=(typeof t==='function'?t('将保留最近 {n} 份手动备份，删除其余 {m} 份（含定时自动备份）。',{n:plan.keep.length,m:names.length}):'将保留最近 '+plan.keep.length+' 份手动备份，删除其余 '+names.length+' 份（含定时自动备份）。');
msg+=' '+_dmT('清空数据之前的逃生备份会保留，不受这次清理影响。');
}else{
msg=(typeof t==='function'?t('将删除全部 {n} 份备份文件（含逃生备份）。',{n:names.length}):'将删除全部 '+names.length+' 份备份文件（含逃生备份）。');
}
msg+=' '+_dmT('删除后不可恢复，也不会进入回收站。');
confirmDlg({
title:plan.keep.length?(typeof t==='function'?t('保留最近 {n} 份备份',{n:plan.keep.length}):'保留最近 '+plan.keep.length+' 份备份'):'删除全部备份',
msg:msg,
ok:'删除',
danger:true
}).then(function(ok){
if(!ok)return;
var dir='';
try{
dir=typeof EXT_BACKUP_DIR==='string'?EXT_BACKUP_DIR:'';
}catch(e){
dir='';
}
var okN=0,failN=0;
for(var i=0;i<names.length;i++){
var done=false;
try{
done=(dir&&typeof extDelete==='function')?!!extDelete(dir+names[i]):false;
}catch(e){
done=false;
}
if(done)okN++;
else failN++;
}
if(failN)toast((typeof t==='function'?t('已删除 {ok} 个，{fail} 个失败',{ok:okN,fail:failN}):'已删除 '+okN+' 个，'+failN+' 个失败'));
else toast((typeof t==='function'?t('已删除 {n} 个备份文件',{n:okN}):'已删除 '+okN+' 个备份文件'));
_dmRefresh();
}).catch(_dmHandleError);
}
/* @endregion */
/* @region 清理动作：附件、搜索历史与回收站 */
/* 清理未引用附件:受两道保护——
   1) 笔记数据读取异常(window.__notesLoadCorrupt)时禁止清理,
      否则"读不到引用"会被误判成"没有引用",把正在用的图片删光;
   2) 头像(owner=profile)永不参与清理。 */
function _dmCleanAssets(){
if(_dmIsPrivacy()){
_dmAskMain('清理图片附件');
return;
}
var corrupt=false;
try{
corrupt=!!(typeof window!=='undefined'&&window.__notesLoadCorrupt);
}catch(e){
corrupt=false;
}
if(corrupt){
toast('笔记数据读取异常，已暂停清理以保护图片');
return;
}
_dmAssetRecords().then(function(records){
if(!records){
toast('无法读取图片资源库');
return;
}
var unused=_dmUnusedAssets(records);
if(!unused.count){
toast(typeof t==='function'?t('没有未使用的图片'):'没有未使用的图片');
return;
}
confirmDlg({
title:'清理未使用的图片',
msg:(typeof t==='function'?t('将删除 {n} 张没有被任何笔记引用的图片（{size}）。',{n:unused.count,size:_dmFmtBytes(unused.bytes)}):'将删除 '+unused.count+' 张没有被任何笔记引用的图片（'+_dmFmtBytes(unused.bytes)+'）。删除后不可恢复。'),
ok:'清理',
danger:true
}).then(function(ok){
if(!ok)return;
_dmDeleteAssets(unused.ids);
}).catch(_dmHandleError);
}).catch(_dmHandleError);
}
function _dmDeleteAssets(ids){
if(typeof AssetDB==='undefined'||!AssetDB||typeof AssetDB.remove!=='function'){
toast('图片资源库不可用');
return Promise.resolve({ok:0,fail:ids.length});
}
var okN=0,failN=0;
var chain=Promise.resolve();
ids.forEach(function(id){
chain=chain.then(function(){
return Promise.resolve(AssetDB.remove(id)).then(function(){
okN++;
}).catch(function(){
failN++;
});
});
});
return chain.then(function(){
if(failN)toast((typeof t==='function'?t('已清理 {ok} 张，{fail} 张失败',{ok:okN,fail:failN}):'已清理 '+okN+' 张，'+failN+' 张失败'));
else toast((typeof t==='function'?t('已清理 {n} 张未使用的图片',{n:okN}):'已清理 '+okN+' 张未使用的图片'));
_dmRefresh();
return {ok:okN,fail:failN};
});
}
/* 清空搜索历史:同时清内存变量与持久化键,
   只改 store 不改内存的话,本次会话里搜索面板仍会显示旧记录 */
function _dmCleanHistory(){
if(_dmIsPrivacy()){
_dmAskMain('清空搜索历史');
return;
}
var n=_dmHistoryCount();
if(!n){
toast('没有搜索历史');
return;
}
confirmDlg({
title:'清空搜索历史',
msg:(typeof t==='function'?t('将清空 {n} 条搜索记录。此操作不可恢复。',{n:n}):'将清空 '+n+' 条搜索记录。此操作不可恢复。'),
ok:'清空',
danger:true
}).then(function(ok){
if(!ok)return;
var done=false;
try{
if(typeof searchHistory!=='undefined'&&searchHistory&&typeof searchHistory.length==='number'){
searchHistory.length=0;
}
if(typeof store!=='undefined'&&store&&typeof store.set==='function')store.set(_historyKey(),[]);
done=true;
}catch(e){
done=false;
}
if(done){
toast('搜索历史已清空');
_dmRefresh();
}else{
toast('搜索历史清理失败');
}
}).catch(_dmHandleError);
}
/* 落盘:persist() 在主系统写 notesDB、隐私空间写 privacyDB,两条路径共用,
   避免隐私内容误写进主系统 */
function _dmSaveNotes(){
var p=null;
try{
if(typeof persist==='function')p=persist();
}catch(e){
return Promise.reject(e);
}
if(p&&typeof p.then==='function')return Promise.resolve(p);
return Promise.resolve();
}
/* 清空回收站:永久删除 trashed 标记的笔记。
   先备份内存数组,写盘失败则回滚并如实提示——不能让"看起来删了"的状态留着 */
function _dmCleanTrash(){
var list=_dmNotesList();
var n=0,i;
for(i=0;i<list.length;i++){
if(list[i]&&list[i].trashed)n++;
}
if(!n){
toast(typeof t==='function'?t('回收站是空的'):'回收站是空的');
return;
}
var scope=_dmIsPrivacy()?'隐私回收站':'回收站';
confirmDlg({
title:(typeof t==='function'?t('清空{scope}',{scope:t(scope)}):'清空'+scope),
msg:(typeof t==='function'?t('将从设备永久删除{scope}中的 {n} 篇笔记，删除后无法恢复。',{scope:t(scope),n:n}):'将从设备永久删除'+scope+'中的 '+n+' 篇笔记，删除后不可恢复。'),
ok:'永久删除',
danger:true
}).then(function(ok){
if(!ok)return;
var arr=_dmNotesList();
var backup=arr.slice();
var kept=[];
/* 链系统一致性(规划 2.12-6):回收站清空是"永久删除",必须同步回收内嵌图片资源,
   否则 assetDB 里的图片会永久滞留、只增不减。
   先收集待删笔记的 id,写盘成功后再删资源(写盘失败会回滚,此时不能删资源) */
var purgedIds=[];
for(var j=0;j<arr.length;j++){
if(arr[j]&&arr[j].trashed){purgedIds.push(String(arr[j].id||''));continue;}
kept.push(arr[j]);
}
var removed=arr.length-kept.length;
arr.length=0;
for(var k=0;k<kept.length;k++)arr.push(kept[k]);
_dmSaveNotes().then(function(){
try{
if(typeof assetRemoveByOwner==='function'){
for(var q=0;q<purgedIds.length;q++){
if(purgedIds[q])assetRemoveByOwner('note:'+purgedIds[q]);
}
}
}catch(e){}
toast((typeof t==='function'?t('已永久删除 {n} 篇笔记',{n:removed}):'已永久删除 '+removed+' 篇笔记'));
try{
if(typeof renderAll==='function')renderAll();
}catch(e){}
_dmRefresh();
},function(){
arr.length=0;
for(var m=0;m<backup.length;m++)arr.push(backup[m]);
toast('删除失败，笔记未改动');
});
}).catch(_dmHandleError);
}
/* @endregion */
/* @region 清空全部数据：身份验证 */
/* 身份验证顺序严格按"应用锁 → 隐私空间":任一失败即中止,绝不进入删除阶段,
   避免"验证一半就开始删"造成的部分删除。验密一律复用项目现成入口
   (_appLockPromptVerify / _privacyPromptVerify → appLockVerifyLocal / privacyVerifyLocal),
   本模块不自行比对哈希。 */
function _dmVerifyAppLock(){
var enabled=false;
try{
enabled=(typeof appLockIsEnabled==='function')&&!!appLockIsEnabled();
}catch(e){
enabled=false;
}
if(!enabled)return Promise.resolve(true);
if(typeof _appLockPromptVerify!=='function'){
return Promise.reject(_dmAbort('应用锁模块未就绪，无法验证密码'));
}
return Promise.resolve(_appLockPromptVerify('验证应用锁密码')).then(function(ok){
if(!ok)throw _dmAbort('应用锁验证未通过，已取消');
return true;
});
}
function _dmVerifyPrivacy(){
var enabled=false;
try{
enabled=(typeof privacyIsEnabled==='function')&&!!privacyIsEnabled();
}catch(e){
enabled=false;
}
if(!enabled)return Promise.resolve(true);
if(typeof _privacyPromptVerify!=='function'){
return Promise.reject(_dmAbort('隐私模块未就绪，无法验证密码'));
}
return Promise.resolve(_privacyPromptVerify('验证隐私空间密码')).then(function(ok){
if(!ok)throw _dmAbort('隐私密码验证未通过，已取消');
return true;
});
}
/* @endregion */
/* @region 清空全部数据：删除数据库 */
/* 打开数据库(复用已存在的库;版本号与创建方一致,不会误触发升级建库) */
function _dmOpenIDB(name,version){
return new Promise(function(res){
if(typeof indexedDB==='undefined'){
res(null);
return;
}
var rq;
try{
rq=version?indexedDB.open(name,version):indexedDB.open(name);
}catch(e){
res(null);
return;
}
var done=false;
rq.onsuccess=function(){
if(done)return;
done=true;
res(rq.result);
};
rq.onerror=function(){
if(done)return;
done=true;
res(null);
};
rq.onblocked=function(){
if(done)return;
done=true;
res(null);
};
});
}
function _dmAssetDBVersion(){
try{
if(typeof ASSET_DB_VERSION==='number')return ASSET_DB_VERSION;
}catch(e){}
return 1;
}
/* 逐个 objectStore 执行 clear()。
   这是"真删除"的关键:deleteDatabase 在本页仍持有连接时必然被阻塞,
   而 clear 事务会立刻把所有记录从库中移除,不依赖连接释放;
   deleteDatabase 随后仍会尽力发起,重载后由浏览器完成后半程。 */
function _dmWipeIDB(name,version,report){
return _dmOpenIDB(name,version).then(function(db){
if(!db){
report.push({step:name+' 数据',ok:false,note:'无法打开数据库'});
return;
}
var names=[];
try{
for(var i=0;i<db.objectStoreNames.length;i++)names.push(db.objectStoreNames[i]);
}catch(e){}
if(!names.length){
try{db.close();}catch(e){}
report.push({step:name+' 数据',ok:true,note:'库内无数据'});
return;
}
return new Promise(function(res){
var tx;
try{
tx=db.transaction(names,'readwrite');
}catch(e){
try{db.close();}catch(_){}
report.push({step:name+' 数据',ok:false,note:'事务创建失败'});
res();
return;
}
var cleared=0;
names.forEach(function(storeName){
try{
var os=tx.objectStore(storeName);
var cnt=os.count();
cnt.onsuccess=function(){
cleared+=Number(cnt.result)||0;
};
os.clear();
}catch(e){}
});
tx.oncomplete=function(){
try{db.close();}catch(e){}
report.push({step:name+' 数据',ok:true,note:(typeof t==='function'?t('已清除 {n} 条记录',{n:cleared}):'已清除 '+cleared+' 条记录')});
res();
};
tx.onerror=function(){
try{db.close();}catch(e){}
report.push({step:name+' 数据',ok:false,note:'清除事务失败'});
res();
};
tx.onabort=function(){
try{db.close();}catch(e){}
report.push({step:name+' 数据',ok:false,note:'清除被中止'});
res();
};
});
}).catch(function(e){
report.push({step:name+' 数据',ok:false,note:String((e&&e.message)||e)});
});
}
/* 删除整库:被阻塞是常态(本页 kvDB/AssetDB 持有长连接),
   记录为"重载后完成"而不是失败——数据记录已由上一步 clear 物理移除 */
function _dmDropIDB(name,report){
return new Promise(function(res){
if(typeof indexedDB==='undefined'){
report.push({step:name+' 库',ok:true,note:'无 IndexedDB'});
res();
return;
}
var rq;
try{
rq=indexedDB.deleteDatabase(name);
}catch(e){
report.push({step:name+' 库',ok:false,note:'删除调用失败'});
res();
return;
}
var done=false;
function finish(ok,note){
if(done)return;
done=true;
report.push({step:name+' 库',ok:ok,note:note});
res();
}
rq.onsuccess=function(){finish(true,'已删除');};
rq.onerror=function(){finish(false,'删除失败');};
rq.onblocked=function(){finish(true,'连接占用中，重启后完成删除');};
setTimeout(function(){finish(true,'删除请求已提交');},900);
});
}
/* @endregion */
/* @region 清空全部数据：本地配置与文件 */
/* 本地配置:按 yunji.* / notex.* 前缀删除。
   放在 IDB 之后执行——密钥类键(yunji.privacy/yunji.applock)一旦先删,
   万一数据没删干净,残留密文将永远无法解开 */
function _dmWipeLocal(report){
var keys=[];
try{
for(var i=0;i<localStorage.length;i++){
var k=localStorage.key(i);
if(k)keys.push(k);
}
}catch(e){}
var removed=0,fail=0;
for(var j=0;j<keys.length;j++){
var key=keys[j];
var hit=false;
for(var p=0;p<DM_LS_PREFIXES.length;p++){
if(key.indexOf(DM_LS_PREFIXES[p])===0){
hit=true;
break;
}
}
if(!hit)continue;
try{
localStorage.removeItem(key);
removed++;
}catch(e){
fail++;
}
}
report.push({step:'本地配置',ok:fail===0,note:(typeof t==='function'?t('已删除 {n} 项{m}',{n:removed,m:fail?(t('，{n} 项失败',{n:fail})):''}):'已删除 '+removed+' 项'+(fail?('，'+fail+' 项失败'):''))});
return Promise.resolve();
}
/* 会话级缓存:筛选条件等 sessionStorage 键,重载即失效,顺手清掉更干净 */
function _dmWipeSession(report){
var removed=0;
try{
var keys=[];
for(var i=0;i<sessionStorage.length;i++){
var k=sessionStorage.key(i);
if(k)keys.push(k);
}
for(var j=0;j<keys.length;j++){
if(keys[j].indexOf('notex.')!==0)continue;
try{
sessionStorage.removeItem(keys[j]);
removed++;
}catch(e){}
}
}catch(e){}
report.push({step:'会话缓存',ok:true,note:(typeof t==='function'?t('已清理 {n} 项',{n:removed}):'已清理 '+removed+' 项')});
return Promise.resolve();
}
/* 备份文件:目录下全部 .nox(含自动备份)一并删除 */
function _dmWipeBackups(report){
var names=_dmListNox();
if(!names.length){
report.push({step:'备份文件',ok:true,note:'无备份文件'});
return Promise.resolve();
}
var dir='';
try{
dir=typeof EXT_BACKUP_DIR==='string'?EXT_BACKUP_DIR:'';
}catch(e){
dir='';
}
var fail=0;
for(var i=0;i<names.length;i++){
var done=false;
try{
done=(dir&&typeof extDelete==='function')?!!extDelete(dir+names[i]):false;
}catch(e){
done=false;
}
if(!done)fail++;
}
report.push({
step:'备份文件',
ok:fail===0,
note:(typeof t==='function'?(fail?t('删除 {n} 项失败',{n:fail}):t('已删除 {n} 项',{n:names.length})):(fail?('删除 '+fail+' 项失败'):('已删除 '+names.length+' 项')))
});
return Promise.resolve();
}
/* 重启:优先整页替换回主界面,失败再退 reload */
function _dmReload(){
try{
location.replace('index.html');
return;
}catch(e){}
try{
location.reload();
}catch(e){}
}
/* @endregion */
/* @region 清空全部数据：流程编排 */
/* 全流程:验证 → 二次确认 → 备份文件 → 数据库 → 本地配置 → 会话缓存 → 重载。
   各步骤独立记录成败,最后统一汇报:只要有一项失败就明确告知步骤名,
   绝不吞掉异常假装成功。隐私空间内该操作不可执行,改为给"前往主系统"入口 */
function _dmWipeAll(){
var report=[];
return Promise.resolve()
.then(function(){return _dmWipeBackups(report);})
.then(function(){return _dmWipeIDB('yunji-notes',1,report);})
.then(function(){return _dmWipeIDB('yunji-assets',_dmAssetDBVersion(),report);})
.then(function(){return _dmDropIDB('yunji-notes',report);})
.then(function(){return _dmDropIDB('yunji-assets',report);})
.then(function(){return _dmWipeLocal(report);})
.then(function(){return _dmWipeSession(report);})
.then(function(){
var fails=[];
for(var i=0;i<report.length;i++){
if(!report[i].ok)fails.push(report[i].step);
}
try{
if(typeof console!=='undefined'&&console.info)console.info('[DataManage] 清空报告:',report);
}catch(e){}
if(fails.length){
toast((typeof t==='function'?t('部分数据未能清除：{detail}，请重试',{detail:fails.join('、')}):'部分数据未能清除：'+fails.join('、')+'，请重试'));
return {ok:false,report:report};
}
toast('已清空全部数据，正在重新启动…');
setTimeout(_dmReload,600);
return {ok:true,report:report};
});
}
var _dmBusy=false;
function _dmClearAllFlow(){
if(_dmBusy){
toast('清空正在进行，请稍候');
return Promise.resolve({ok:false,msg:'执行中'});
}
if(_dmIsPrivacy()){
/* 隐私空间不能动主系统数据:给通知按钮让用户直接过去,不静默拒绝 */
_dmAskMain('清空全部数据');
return Promise.resolve({ok:false,msg:'隐私空间'});
}
_dmBusy=true;
return _dmVerifyAppLock()
.then(function(){return _dmVerifyPrivacy();})
.then(function(){
return confirmDlg({
title:'清空全部数据',
msg:(typeof t==='function'?(t('将从设备物理删除全部笔记、邮件、图片附件、隐私笔记、备份文件与本机配置。')+t('此操作不可恢复，不会进入回收站，也不会自动生成备份。')+t('清空后回到首次安装状态（应用锁与隐私密码会被一并清除）。')):('将从设备物理删除全部笔记、邮件、图片附件、隐私笔记、备份文件与本机配置。'+'此操作不可恢复，不会进入回收站，也不会自动生成备份。'+'清空后回到首次安装状态（应用锁与隐私密码会被一并清除）。')),
ok:'清空全部',
danger:true
});
})
.then(function(ok){
if(!ok){
_dmBusy=false;
return {ok:false,msg:'已取消'};
}
return _dmWipeAll();
})
.then(function(r){
_dmBusy=false;
return r;
},function(e){
_dmBusy=false;
throw e;
});
}
/* @endregion */
/* @region 重置设置：快照与回写 */
function _dmResetObject(target,defaults){
if(!target||typeof target!=='object'||!defaults)return;
var k;
for(k in target){
if(Object.prototype.hasOwnProperty.call(target,k))delete target[k];
}
for(k in defaults){
if(Object.prototype.hasOwnProperty.call(defaults,k))target[k]=defaults[k];
}
}
function _dmReadStore(key){
try{
if(typeof store!=='undefined'&&store&&typeof store.get==='function')return store.get(key,null);
}catch(e){}
return null;
}
/* 快照:键集合固定(DM_SNAP_STORE_KEYS / DM_SNAP_LS_KEYS),
   只覆盖配置与偏好,笔记/邮件/图片/隐私密文不进快照 */
function _dmSettingsSnapshot(){
var snap={at:Date.now(),settings:null,ui:null,sort:null,view:null,noteColors:null,storeVals:{},lsVals:{}};
try{
if(typeof settings!=='undefined'&&settings)snap.settings=_dmClone(settings);
}catch(e){}
try{
if(typeof ui!=='undefined'&&ui)snap.ui=_dmClone(ui);
}catch(e){}
try{
if(typeof sort!=='undefined')snap.sort=sort;
}catch(e){}
try{
if(typeof view!=='undefined')snap.view=view;
}catch(e){}
try{
if(typeof noteColors!=='undefined'&&noteColors)snap.noteColors=noteColors.slice();
}catch(e){}
var i,k;
for(i=0;i<DM_SNAP_STORE_KEYS.length;i++){
k=DM_SNAP_STORE_KEYS[i];
snap.storeVals[k]=_dmReadStore(k);
}
for(i=0;i<DM_SNAP_LS_KEYS.length;i++){
k=DM_SNAP_LS_KEYS[i];
try{
snap.lsVals[k]=localStorage.getItem(k);
}catch(e){
snap.lsVals[k]=null;
}
}
return snap;
}
/* 回写:settings/ui 原地替换(其它模块持有引用),数组原地重建,
   写完按需重新应用外观;外观函数属于别的模块,缺失时静默跳过 */
function _dmApplySnapshot(snap){
if(!snap)return false;
var i,k;
try{
if(snap.settings&&typeof settings!=='undefined'&&settings)_dmResetObject(settings,_dmClone(snap.settings));
if(typeof saveSettings==='function')saveSettings();
}catch(e){}
try{
if(snap.ui&&typeof ui!=='undefined'&&ui)_dmResetObject(ui,_dmClone(snap.ui));
if(typeof sort!=='undefined'&&snap.sort!=null)sort=snap.sort;
if(typeof view!=='undefined'&&snap.view!=null)view=snap.view;
if(typeof saveUi==='function')saveUi();
}catch(e){}
try{
if(snap.noteColors&&typeof noteColors!=='undefined'&&noteColors){
noteColors.length=0;
for(i=0;i<snap.noteColors.length;i++)noteColors.push(snap.noteColors[i]);
}
if(typeof saveNoteColors==='function')saveNoteColors();
}catch(e){}
try{
if(typeof store!=='undefined'&&store){
for(i=0;i<DM_SNAP_STORE_KEYS.length;i++){
k=DM_SNAP_STORE_KEYS[i];
store.set(k,snap.storeVals[k]);
}
}
}catch(e){}
for(i=0;i<DM_SNAP_LS_KEYS.length;i++){
k=DM_SNAP_LS_KEYS[i];
try{
if(snap.lsVals[k]==null)localStorage.removeItem(k);
else localStorage.setItem(k,snap.lsVals[k]);
}catch(e){}
}
try{if(typeof applyTheme==='function')applyTheme();}catch(e2){}
try{if(typeof applyFont==='function')applyFont();}catch(e3){}
try{if(typeof applySide==='function')applySide();}catch(e4){}
try{if(typeof renderAll==='function')renderAll();}catch(e5){}
return true;
}
/* @endregion */
/* @region 重置设置：二次确认、执行与撤销 */
/* 重置:只写配置键,不碰 notes/mails/privateNotes/图片与备份。
   主题偏好单独存在 localStorage(yunji.theme/.pref),不一起动会出现
   "设置说自动、界面还是深色"的分裂状态,故一并重置。
   风险动作先快照,失败保留原配置,成功后用 toastAct 给 5 秒撤销窗口 */
function _dmResetSettingsFlow(){
if(_dmIsPrivacy()){
_dmAskMain('重置所有设置');
return Promise.resolve({ok:false,msg:'隐私空间'});
}
return confirmDlg({
title:'重置所有设置',
msg:(typeof t==='function'?(t('将把界面、编辑、回收站、备份与隐私相关的全部设置恢复为默认值，')+t('同时重置列表排序与视图、笔记标记色、标签分组、快捷滚动位置与主题偏好。')+t('笔记、邮件、图片附件与隐私内容不受影响；完成后 5 秒内可撤销。')):('将把界面、编辑、回收站、备份与隐私相关的全部设置恢复为默认值，'+'同时重置列表排序与视图、笔记标记色、标签分组、快捷滚动位置与主题偏好。'+'笔记、邮件、图片附件与隐私内容不受影响；完成后 5 秒内可撤销。')),
ok:'确认重置',
danger:true
}).then(function(ok){
if(!ok)return {ok:false,msg:'已取消'};
var snap=_dmSettingsSnapshot();
var okList=[],failList=[];
function step(label,fn){
try{
fn();
okList.push(label);
}catch(e){
failList.push(label);
}
}
step('界面设置',function(){
_dmResetObject(settings,DM_SETTINGS_DEFAULTS);
if(typeof saveSettings==='function')saveSettings();
});
step('列表视图',function(){
_dmResetObject(ui,DM_UI_DEFAULTS);
if(typeof sort!=='undefined')sort=DM_UI_DEFAULTS.sort;
if(typeof view!=='undefined')view=DM_UI_DEFAULTS.view;
if(typeof saveUi==='function')saveUi();
});
step('标记颜色',function(){
if(typeof noteColors!=='undefined'&&noteColors){
noteColors.length=0;
for(var i=0;i<DM_NOTE_COLORS.length;i++)noteColors.push(DM_NOTE_COLORS[i]);
}
if(typeof saveNoteColors==='function')saveNoteColors();
});
step('标签设置',function(){
if(typeof store==='undefined'||!store)throw new Error('store 不可用');
store.set('tagMeta',{v:1,sort:DM_TAG_META_BLANK.sort,tags:{}});
store.set('tagMeta.privacy',{v:1,sort:DM_TAG_META_BLANK.sort,tags:{}});
});
step('快捷滚动位置',function(){
if(typeof store==='undefined'||!store)throw new Error('store 不可用');
store.set('qsSide','right');
store.set('qsBottom',null);
});
step('主题偏好',function(){
try{
localStorage.removeItem('yunji.theme');
localStorage.removeItem('yunji.theme.pref');
}catch(e){}
});
if(failList.length){
toast((typeof t==='function'?t('部分设置重置失败：'):'部分设置重置失败：')+failList.join('、'));
if(snap)_dmApplySnapshot(snap);
_dmRefresh();
return {ok:false,okList:okList,failList:failList};
}
/* 撤销:回写整份快照,而不是"反向逐项重置"——
   反向重置会漏掉本次没动过的键,快照回写才与重置前逐字节一致 */
toastAct('设置已恢复默认','撤销',function(){
var restored=_dmApplySnapshot(snap);
toast(restored?'已撤销重置':'撤销失败：快照缺失');
_dmRefresh();
});
_dmRefresh();
return {ok:true,okList:okList,snapshot:snap};
}).catch(function(e){
_dmHandleError(e);
return {ok:false,msg:'失败'};
});
}
/* @endregion */
/* @region 进入：按需补齐动态节点 */
/* 骨架文件(js/shell/settingsSkeleton.js)由他人维护,本模块不改它,
   这里在进入时按 id 幂等补齐:内环、中心副标、设备摘要、隐藏说明、
   统计口径问号与面板。重复进入不会重复插入 */
function _dmEnsureDom(){
var page=document.getElementById('spPageDataManage');
if(!page)return;
var head=page.querySelector('.dm-head');
var ring=page.querySelector('.dm-ring');
var svg=ring?ring.querySelector('svg'):null;
/* 右侧图例与条形图数据重复,直接移除 */
var legend=document.getElementById('dmLegend');
if(legend&&legend.parentNode)legend.parentNode.removeChild(legend);
/* 内环:本应用占用;外环沿用骨架的 #dmRingFg(设备已用) */
if(svg&&!document.getElementById('dmRingApp')){
var c=document.createElementNS('http://www.w3.org/2000/svg','circle');
c.setAttribute('id','dmRingApp');
c.setAttribute('class','dm-ring-app');
c.setAttribute('cx','50');
c.setAttribute('cy','50');
c.setAttribute('r','29');
c.setAttribute('fill','none');
c.setAttribute('stroke-width','9');
var bg=svg.querySelector('.dm-ring-bg');
if(bg&&bg.nextSibling)svg.insertBefore(c,bg.nextSibling);
else svg.appendChild(c);
}
/* 中心副标:骨架写的是"已用",这里改成"应用占用",避免把设备占用当应用占用 */
var sub=ring?ring.querySelector('.dm-ring-txt span'):null;
if(sub){
sub.id='dmTotalSub';
sub.textContent='应用占用';
}
/* 设备摘要(替代原图例的位置) */
if(head&&!document.getElementById('dmSum')){
head.insertAdjacentHTML('beforeend','<div class="dm-sum" id="dmSum"></div>');
}
/* 环形不可用时的单行说明 */
if(head&&!document.getElementById('dmRingNote')){
head.insertAdjacentHTML('afterend','<div class="dm-note" id="dmRingNote" style="display:none"></div>');
}
/* 统计口径:圆圈问号按钮 + 折叠面板,默认收起 */
var bars=document.getElementById('dmBars');
if(bars&&!document.getElementById('dmScopeBtn')){
bars.insertAdjacentHTML('afterend',
'<div class="dm-help-wrap">'+
'<button class="dm-help-btn" id="dmScopeBtn" type="button" aria-expanded="false" aria-label="统计口径说明">?</button>'+
'<span class="dm-help-cap">统计口径</span>'+
'</div>'+
'<div class="dm-scope" id="dmScopePanel" style="display:none"></div>');
}
}
/* @endregion */
/* @region 刷新、事件委托与导出 */
var _dmSeq=0;
var _dmLastState=null;
/* 重新采集并渲染:用序号丢弃过期结果,避免连点清理时旧统计覆盖新统计 */
function _dmRefresh(){
var seq=++_dmSeq;
var totalEl=document.getElementById('dmTotalTxt');
if(totalEl)totalEl.textContent='…';
var bars=document.getElementById('dmBars');
if(bars)bars.innerHTML='<div class="ab-empty">正在统计…</div>';
var clean=document.getElementById('dmCleanList');
if(clean)clean.innerHTML='<div class="ab-empty">正在统计…</div>';
return _dmCollect().then(function(state){
if(seq!==_dmSeq)return state;
if(!state){
var b2=document.getElementById('dmBars');
if(b2)b2.innerHTML='<div class="ab-empty">统计失败，请下拉重试</div>';
var c2=document.getElementById('dmCleanList');
if(c2)c2.innerHTML='<div class="ab-empty">统计失败</div>';
var t2=document.getElementById('dmTotalTxt');
if(t2)t2.textContent='--';
return null;
}
_dmLastState=state;
_dmRenderRing(state);
_dmRenderBars(state);
_dmRenderScope(state);
_dmRenderClean(state);
return state;
});
}
/* 动作表集中在一处:每个动作都必须自带确认,隐私分支在动作内部处理 */
function _dmOnAct(act){
if(act==='bkKeep1')_dmCleanBackups(1);
else if(act==='bkKeep5')_dmCleanBackups(5);
else if(act==='bkAll')_dmCleanBackups(0);
else if(act==='assets')_dmCleanAssets();
else if(act==='history')_dmCleanHistory();
else if(act==='trash')_dmCleanTrash();
}
function _dmToggleScope(force){
var panel=document.getElementById('dmScopePanel');
var btn=document.getElementById('dmScopeBtn');
if(!panel)return;
var open=typeof force==='boolean'?force:panel.style.display==='none';
panel.style.display=open?'':'none';
if(btn)btn.setAttribute('aria-expanded',open?'true':'false');
}
/* 页面级事件委托:可清理行、条形图、问号按钮、危险区按钮全是动态内容,
   统一委托一次,页面重建后由 data-dm-bound 标记重新绑定 */
function _dmOnPageClick(e){
var t=e&&e.target;
if(!t||typeof t.closest!=='function')return;
var actEl=t.closest('[data-dm-act]');
if(actEl){
_dmOnAct(actEl.getAttribute('data-dm-act'));
return;
}
if(t.closest('#dmScopeBtn')){
_dmToggleScope();
return;
}
if(t.closest('#dmClearAll')){
_dmClearAllFlow().catch(function(err){
_dmHandleError(err);
});
return;
}
if(t.closest('#dmResetSettings')){
_dmResetSettingsFlow().catch(function(err2){
_dmHandleError(err2);
});
return;
}
if(t.closest('[data-dm-item="privacy"]')){
toast(_dmIsPrivacy()?'隐私内容已在本页统计，请在下方隐私回收站中清理':'隐私系统内容请进入隐私系统清理');
}
}
function _dmBind(){
var page=document.getElementById('spPageDataManage');
if(!page||typeof page.addEventListener!=='function')return;
if(page.getAttribute('data-dm-bound')==='1')return;
page.setAttribute('data-dm-bound','1');
page.addEventListener('click',_dmOnPageClick);
}
/* 统一错误出口:用户取消/验证失败走 toast,真异常额外留控制台痕迹 */
function _dmHandleError(e){
if(e&&e.aborted){
toast(String(e.message||'已取消'));
return;
}
toast((typeof t==='function'?t('操作失败：{detail}',{detail:String((e&&e.message)||e)}):'操作失败：'+String((e&&e.message)||e)));
try{
if(typeof console!=='undefined'&&console.warn)console.warn('[DataManage] 操作失败:',e);
}catch(_){}
}
/* 设置面板进入本子页时由 settings.js 的 spGoTo('dm') 调用 */
function dmOnEnter(){
_dmEnsureDom();
_dmBind();
return _dmRefresh();
}
window.DataManage={
onEnter:dmOnEnter,
refresh:_dmRefresh,
collect:_dmCollect,
lastState:function(){return _dmLastState;}
};
/* @endregion */
