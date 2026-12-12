/*
* @file       js/features/backup/backupFormat.js
* @description 备份格式定义、序列化、加密 NDJSON 与流式解析
* @version     4.4.6
*/
'use strict';
/* @region 备份格式定义 */
/* v1: 单一 JSON 文档 {format, version:1, exportedAt, notes, mails};
   v2: 明文 NDJSON 流式格式(首行 meta + note/mail 记录行);
   v3: 加密 NDJSON 格式(每行 base64(XXTEA(明文NDJSON)),仅含 note/mail);
   v4: 加密 NDJSON 格式 + 全量应用数据(含 cfg 设置类记录);
   v5(本版本): 在 v4 基础上新增 applock 记录:
       - 记录应用锁状态(hash/salt/bgLockTimeout);
       - 用于跨设备恢复时保留应用锁,或防止"清空数据绕过应用锁";
       - 仅当导出时应用锁已启用时写入;
       - 恢复时若本地未启用应用锁且备份包含 applock,
         则强制用户输入备份密码验证,通过后方可恢复;
       - applock 记录同样受 XXTEA 加密保护,与笔记数据同等安全级别;
   明确排除的键:
       - onboarded / agreed  — 法律层面,不应随备份迁移;
       - qsSide / qsBottom   — 设备特定,跨设备不适用;
       - permFirstAsked      — 设备特定。 */
const BACKUP_FORMAT='notex-backup';
const BACKUP_VERSION=5;
/* 备份的设置类键清单:仅包含可跨设备迁移的用户数据;
   顺序即序列化顺序,与恢复时的写入顺序一致;
   应用锁状态不走此清单,单独以 applock 记录类型承载。
   profile 是昵称与头像引用(头像字节另以 asset 记录导出),
   tagMeta 是标签的配色/固定/排序——两者都是用户在换设备后
   最直观会察觉"东西没了"的部分,必须跟着备份走;
   隐私停放表(privacyGhosts)刻意不在此列:它描述的是本机两套库的
   相对关系,跟着别人的备份走会把本机笔记误标成"在隐私系统里" */
const BACKUP_CONFIG_KEYS=['settings','ui','noteColors','history','mailsDeleted','profile','tagMeta'];
/* 隐私记录键清单(独立于 BACKUP_CONFIG_KEYS):
   - privateNotes:隐私笔记库的整库密文,原样搬运,导出侧不解密;
   - tagMeta.privacy:隐私系统的标签元数据(store 键);
   - notex.filter.privacy:隐私系统的筛选条件(sessionStorage 键,会话级)。
   刻意不并入 BACKUP_CONFIG_KEYS:那会让隐私数据混进普通 cfg 行,
   且 _snapshotAll/_applyRestoredSettings 会把隐私键当成普通设置处理;
   独立白名单 + 独立记录类型(privacy)是"隐私与主数据物理隔离"的落点。
   隐私记录只写在文件末尾,并且只有在"备份范围"勾选了隐私类别时才出现。 */
const BACKUP_PRIVACY_KEYS=['privateNotes','tagMeta.privacy','notex.filter.privacy'];
/* 应用锁"后台返回重锁"的合法取值:0/30秒/1分钟/5分钟/30分钟/-1(永不);
   -1 是合法取值(表示永不重锁),但仅限这一固定集合;
   备份中的数值若不是集合内成员,一律回落默认 30 秒,
   避免被篡改成极端值从而静默改变重锁策略 */
const BACKUP_BG_TIMEOUTS=[0,30000,60000,300000,1800000,-1];
/* @endregion */
/* @region 备份数据序列化 */
function _serNote(n){
var o={i:n.id,c:n.createdAt,u:n.updatedAt};
if(n.title)o.t=n.title;
if(n.body)o.b=n.body;
if(n.tags&&n.tags.length)o.g=n.tags;
if(n.color)o.k=n.color;
if(n.pinned)o.p=true;
if(n.fav)o.f=true;
if(n.trashed)o.x=true;
if(n.trashedAt)o.xt=n.trashedAt;
if(n.view)o.v=n.view;
if(n.scroll)o.s=n.scroll;
return o;
}
function _deNote(o){
return {
id:String(o.i),
title:String(o.t||''),
body:String(o.b||''),
tags:Array.isArray(o.g)?o.g.map(String):[],
color:(typeof o.k==='string'&&/^#([0-9a-fA-F]{3,8})$/.test(o.k))?o.k:null,
pinned:!!o.p,
fav:!!o.f,
trashed:!!o.x,
trashedAt:o.xt||undefined,
view:o.v||'',
scroll:typeof o.s==='number'?o.s:0,
createdAt:+o.c||Date.now(),
updatedAt:+o.u||Date.now()
};
}
function _serMail(m){
var o={
i:m.id,u:m.slug||null,j:m.subject,b:m.body,
f:{n:m.from.name||'',a:m.from.address||''},
o:{n:m.to.name||'',a:m.to.address||''},
c:m.createdAt,r:m.read?1:0
};
if(m.kind)o.k=m.kind;
if(m.archived)o.a=true;
if(m.trashed)o.x=true;
if(m.trashedAt)o.xt=m.trashedAt;
if(m.scroll)o.s=m.scroll;
if(typeof m.tilt==='number')o.tl=m.tilt;
return o;
}
function _deMail(o){
return {
id:String(o.i),
slug:o.u||null,
subject:String(o.j||''),
body:String(o.b||''),
from:{name:(o.f&&o.f.n)||'',address:(o.f&&o.f.a)||''},
to:{name:(o.o&&o.o.n)||'',address:(o.o&&o.o.a)||''},
createdAt:+o.c||Date.now(),
read:!!o.r,
kind:o.k||'',
archived:!!o.a,
trashed:!!o.x,
trashedAt:o.xt||null,
scroll:typeof o.s==='number'?o.s:0,
tilt:typeof o.tl==='number'?o.tl:undefined
};
}
/* @endregion */
/* @region 设置类序列化 */
function _readConfigKey(key){
try{return store.get(key,undefined);}catch(e){return undefined;}
}
/* 配置键写入:仅允许 BACKUP_CONFIG_KEYS 清单内的键;
   备份文件是外部输入,若放任其决定键名,一行构造的 cfg 记录即可写入
   yunji.applock(替换应用锁密码)、yunji.notes(localStorage 副本优先于
   IDB 被读取,可直接替换全部笔记)等敏感命名空间;
   白名单是这条写入路径唯一的收口点,快照回滚同样经过此处 */
function _writeConfigKey(key,value){
if(BACKUP_CONFIG_KEYS.indexOf(key)<0)return false;
/* store.set 写入失败时返回 false 而不抛异常,必须把它透传出去,
   否则"已恢复 N 项设置"会把没写进去的项也数进去 */
try{return store.set(key,value)!==false;}catch(e){return false;}
}
/* @endregion */
/* @region 备份范围读取 */
/* 备份范围由设置面板维护(见 backupSettings.js 的 BackupScope):
   本文件只以只读方式取当前勾选,不做任何 UI 决策;
   BackupScope 未定义(格式层被单独加载的测试场景)时返回 null = 全量,
   保证既有导出路径行为不变 */
function _backupScopeOn(){
try{
if(typeof BackupScope==='object'&&BackupScope&&typeof BackupScope.current==='function')return BackupScope.current();
}catch(e){}
return null;
}
/* 未定义范围(旧调用方直接调 buildNDJSON)时一律放行 */
function _scopeAllows(scope,key){
if(!scope)return true;
return !!scope[key];
}
/* cfg 白名单键 -> 范围分组;分组规则与 backupSettings.js 的 BK_CFG_GROUPS 一致,
   这里保留本地兜底映射,避免两者加载顺序变化导致分组失效 */
function _cfgScopeKey(key){
try{
if(typeof BackupScope==='object'&&BackupScope&&typeof BackupScope.groupOf==='function')return BackupScope.groupOf(key);
}catch(e){}
if(key==='tagMeta')return 'tags';
if(key==='profile')return 'avatar';
return 'settings';
}
/* @endregion */
/* @region NDJSON 序列化 */
/* extra:可选,由 backupIO.exportBackup 从 backupSettings.bkCollectPrivacy 取到的隐私密文;
   结构 {privateNotes:string|null, tagMeta:*, filter:string|null};
   缺省/为 null 表示本次导出不含隐私数据(清空前自动备份就固定走这条)。
   未勾选的类别不写行:文件里根本不存在该记录,导入侧自然也恢复不出数据,
   这比"写进去再在导入时过滤"更彻底,也避免隐私密文被误带进备份。 */
function buildNDJSON(extra){
var scope=_backupScopeOn();
var lines=[];
lines.push(JSON.stringify({f:BACKUP_FORMAT,v:BACKUP_VERSION,t:Date.now()}));
var i;
if(_scopeAllows(scope,'notes')){
for(i=0;i<notes.length;i++){
var no=_serNote(notes[i]);no.type='note';
lines.push(JSON.stringify(no));
}
}
if(_scopeAllows(scope,'mails')){
for(i=0;i<mails.length;i++){
var mo=_serMail(mails[i]);mo.type='mail';
lines.push(JSON.stringify(mo));
}
}
/* 图片资源行:正文只存 asset:<id> 引用,真正的字节随备份一起走,
   换设备恢复后图片才能正常显示(历史实现只带引用,恢复后全是破图) */
if(_scopeAllows(scope,'assets')&&typeof AssetDB!=='undefined'&&AssetDB&&typeof AssetDB.backupRecords==='function'){
var assetRows=AssetDB.backupRecords();
for(i=0;i<assetRows.length;i++){
var ar=assetRows[i];
lines.push(JSON.stringify({type:'asset',id:ar.id,mime:ar.mime,w:ar.w,h:ar.h,owner:ar.owner,d:ar.b64}));
}
}
for(i=0;i<BACKUP_CONFIG_KEYS.length;i++){
var key=BACKUP_CONFIG_KEYS[i];
if(!_scopeAllows(scope,_cfgScopeKey(key)))continue;
var val=_readConfigKey(key);
if(val===undefined)continue;
lines.push(JSON.stringify({type:'cfg',k:key,v:val}));
}
/* 隐私记录:写在主数据之后,独立记录类型;
   只有调用方显式给出 extra 才会出现,且每条单独判空——
   隐私笔记未勾选时 extra.privateNotes 为 null,不会产生空密文行 */
var _hasPrivacyData=false;
if(extra&&typeof extra==='object'){
if(typeof extra.privateNotes==='string'&&extra.privateNotes){
lines.push(JSON.stringify({type:'privacy',k:'privateNotes',v:extra.privateNotes}));
_hasPrivacyData=true;
}
if(extra.tagMeta!==undefined&&extra.tagMeta!==null){
lines.push(JSON.stringify({type:'privacy',k:'tagMeta.privacy',v:extra.tagMeta}));
_hasPrivacyData=true;
}
if(typeof extra.filter==='string'&&extra.filter){
lines.push(JSON.stringify({type:'privacy',k:'notex.filter.privacy',v:extra.filter}));
_hasPrivacyData=true;
}
/* 隐私密码凭证:仅当备份确实含隐私数据、且本机隐私系统启用了密码时写入。
   恢复时它作为隐私数据的独立门禁——只有输入对应隐私密码才放行隐私数据,
   与应用锁(applock)各自守各自的系统,互不当整份文件的守门员。
   没有这条记录 = 隐私系统无密码 = 恢复时隐私数据直接放行。 */
if(_hasPrivacyData&&typeof privacyExportCredential==='function'){
var pcred=privacyExportCredential();
if(pcred){
lines.push(JSON.stringify({
type:'privacycred',
enabled:true,
hash:pcred.hash,
salt:pcred.salt
}));
}
}
}
/* 应用锁状态:仅当启用时写入;
   与 cfg 记录并列,但语义独立(不入 BACKUP_CONFIG_KEYS);
   导入时若本地未启用应用锁且此记录 enabled:true,
   则强制用户输入备份密码验证 */
if(typeof appLockExportState==='function'){
var lock=appLockExportState();
if(lock){
lines.push(JSON.stringify({
type:'applock',
enabled:true,
hash:lock.hash,
salt:lock.salt,
bgLockTimeout:lock.bgLockTimeout
}));
}
}
return lines.join('\n');
}
/* @endregion */
/* @region 加密备份格式 */
const _ENC_CHUNK_CHARS=1000000;
function _bytesToB64Str(bytes){
var bin='';
var chunk=0x8000;
for(var i=0;i<bytes.length;i+=chunk){
bin+=String.fromCharCode.apply(null,bytes.subarray(i,Math.min(i+chunk,bytes.length)));
}
return btoa(bin);
}
function _b64StrToBytes(b64){
var bin;
try{bin=atob(b64);}catch(e){return null;}
var bytes=new Uint8Array(bin.length);
for(var i=0;i<bin.length;i++)bytes[i]=bin.charCodeAt(i);
return bytes;
}
function _encSafeSlice(text,start,end){
if(end>=text.length)return text.slice(start);
var c=text.charCodeAt(end-1);
if(c>=0xD800&&c<=0xDBFF)end++;
return text.slice(start,end);
}
function buildEncryptedBackupText(extra){
var plain=buildNDJSON(extra);
var lines=[];
var pos=0;
var total=plain.length;
while(pos<total){
var end=Math.min(pos+_ENC_CHUNK_CHARS,total);
var chunk=_encSafeSlice(plain,pos,end);
pos+=chunk.length;
var enc=encryptBytes(chunk);
if(!enc)break;
lines.push(_bytesToB64Str(enc));
}
return lines.join('\n');
}
function _isEncryptedBackup(firstLine){
if(!firstLine)return false;
var t=firstLine.trim();
if(!t)return false;
var c=t.charAt(0);
if(c==='{'||c==='[')return false;
return /^[A-Za-z0-9+/=]+$/.test(t);
}
function _decryptBackupLine(line){
var t=String(line||'').trim();
if(!t)return null;
var bytes=_b64StrToBytes(t);
if(!bytes)return null;
return decryptBytes(bytes);
}
function _parseEncryptedBackupText(text){
var decrypted='';
/* 解密失败的行要计数:静默丢弃会让"部分损坏的备份"看起来恢复成功,
   用户无从知道自己少了哪几篇 */
var skipped=0;
var lines=String(text||'').split('\n');
for(var i=0;i<lines.length;i++){
var dec=_decryptBackupLine(lines[i]);
if(dec!==null)decrypted+=dec;
else if(String(lines[i]||'').trim())skipped++;
}
if(!decrypted){var emptyRes=_emptyParsed();emptyRes.skipped=skipped;return emptyRes;}
var nl=decrypted.indexOf('\n');
var firstLine=nl>=0?decrypted.slice(0,nl):decrypted;
var parsedRes=_isNDJSONMeta(firstLine)?_parseNDJSONFull(decrypted):parseBackupV1(decrypted);
if(parsedRes&&typeof parsedRes==='object'&&!parsedRes.error)parsedRes.skipped=(parsedRes.skipped||0)+skipped;
return parsedRes;
}
function _collectEncryptedLines(text,buffer,collected){
var combined=buffer+text;
var lastNl=combined.lastIndexOf('\n');
if(lastNl===-1)return {buffer:combined,text:collected,skipped:0};
var complete=combined.slice(0,lastNl);
var rest=combined.slice(lastNl+1);
var lines=complete.split('\n');
var skipped=0;
for(var i=0;i<lines.length;i++){
var dec=_decryptBackupLine(lines[i]);
if(dec!==null)collected+=dec;
else if(String(lines[i]||'').trim())skipped++;
}
return {buffer:rest,text:collected,skipped:skipped};
}
function _parseNDJSONFull(text){
var result=_emptyParsed();
var lines=String(text||'').split('\n');
for(var i=0;i<lines.length;i++)_parseNDJSONLine(lines[i],result);
return result;
}
/* @endregion */
/* @region 空解析结果构造 */
function _emptyParsed(){
return {notes:[],mails:[],configs:[],assets:[],applock:null,privacycred:null,privacy:null,exportedAt:null,skipped:0,
/* v6 零知识备份:三条解析路径共用本结果结构,z kvault 记录在此收集,
   由 _showParsedResult 交给 ZKBackup.unlockAndMerge 分系统解密后回填 notes/privacy。
   旧格式(v1~v5)这些字段保持空,下游逻辑完全不受影响。 */
v6:false,zkVaults:{}};
}
/* @endregion */
/* @region 备份文件名 */
function _backupFileName(){
var d=new Date();
return 'CloudNoteX-'+d.getFullYear()+pad(d.getMonth()+1)+pad(d.getDate())+
'-'+pad(d.getHours())+pad(d.getMinutes())+pad(d.getSeconds())+'.nox';
}
function _autosaveFileName(){
var d=new Date();
return EXT_AUTOSAVE_PREFIX+'CloudNoteX-'+
d.getFullYear()+pad(d.getMonth()+1)+pad(d.getDate())+
'-'+pad(d.getHours())+pad(d.getMinutes())+pad(d.getSeconds())+'.nox';
}
/* 定时自动备份文件名:与清空前自动保存(_autosave_)分开前缀,
   两类文件在备份目录里互不干扰,枚举与清理也各自走各自的清单 */
function _autoFileName(){
var d=new Date();
return EXT_AUTO_PREFIX+'CloudNoteX-'+
d.getFullYear()+pad(d.getMonth()+1)+pad(d.getDate())+
'-'+pad(d.getHours())+pad(d.getMinutes())+pad(d.getSeconds())+'.nox';
}
function _formatBackupName(name){
var raw=name;
if(raw.indexOf(EXT_AUTOSAVE_PREFIX)===0)raw=raw.slice(EXT_AUTOSAVE_PREFIX.length);
if(typeof EXT_AUTO_PREFIX==='string'&&raw.indexOf(EXT_AUTO_PREFIX)===0)raw=raw.slice(EXT_AUTO_PREFIX.length);
var m=/^CloudNoteX-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})\.nox$/i.exec(raw);
if(!m)return name;
return m[1]+'/'+m[2]+'/'+m[3]+' '+m[4]+':'+m[5]+':'+m[6];
}
/* @endregion */
/* @region NDJSON 流式解析公共逻辑 */
function _feedNDJSON(text,buffer,result){
var combined=buffer+text;
var lastNl=combined.lastIndexOf('\n');
if(lastNl===-1)return combined;
var complete=combined.slice(0,lastNl);
var rest=combined.slice(lastNl+1);
var lines=complete.split('\n');
for(var i=0;i<lines.length;i++)_parseNDJSONLine(lines[i],result);
return rest;
}
function _isNDJSONMeta(line){
try{
var o=JSON.parse(line);
return o&&o.f===BACKUP_FORMAT&&typeof o.v==='number'&&o.v>=2;
}catch(e){return false;}
}
/* 单行解析:支持 note/mail/cfg/applock 四类记录;
   头部行(含 f 字段)解析为导出时间戳;
   未知类型静默跳过(向前兼容) */
function _parseNDJSONLine(line,result){
line=line.trim();
if(!line)return;
var obj;
try{obj=JSON.parse(line);}catch(e){result.skipped=(result.skipped||0)+1;return;}
/* 备份文件可能含 null、数字、数组等非记录行:
   一律跳过,避免后续 obj.type 抛错导致整份备份导入失败 */
if(!obj||typeof obj!=='object')return;
if(obj.f===BACKUP_FORMAT){
if(typeof obj.t==='number')result.exportedAt=obj.t;
/* v6 零知识备份标记:enc 字段是格式断点,区别于 v5 及以前的 XXTEA 整包加密。
   首行只有 meta 没有 note/mail 行,识别后 _showParsedResult 走 vault 解密分支。 */
if(obj.enc==='ZK-PBE-V1')result.v6=true;
return;
}
if(obj.type==='zkvault'){
/* v6 分系统 vault:只收合法 scope 的完整记录,不在解析期解密(需用户密码,
   在 _showParsedResult 交互)。宽松解析——坏记录跳过,不阻断另一系统。 */
if((obj.scope==='main'||obj.scope==='privacy')&&(obj.mode==='password'||obj.mode==='plain'||obj.mode==='none')){
result.v6=true;
result.zkVaults[obj.scope]=obj;
}
return;
}
if(obj.type==='note'){
delete obj.type;
result.notes.push(_deNote(obj));
}else if(obj.type==='mail'){
delete obj.type;
result.mails.push(_deMail(obj));
}else if(obj.type==='asset'){
if(typeof obj.id==='string'&&obj.id&&typeof obj.d==='string'&&obj.d){
result.assets.push({id:obj.id,mime:typeof obj.mime==='string'?obj.mime:'image/jpeg',
w:typeof obj.w==='number'?obj.w:0,h:typeof obj.h==='number'?obj.h:0,
owner:typeof obj.owner==='string'?obj.owner:'',b64:obj.d});
}
}else if(obj.type==='cfg'&&typeof obj.k==='string'){
/* 只接受已知配置键:未知键静默忽略(向前兼容)且绝不写入存储 */
if(BACKUP_CONFIG_KEYS.indexOf(obj.k)<0)return;
result.configs.push({key:obj.k,value:obj.v});
}else if(obj.type==='applock'){
if(obj.enabled&&typeof obj.hash==='string'&&typeof obj.salt==='string'){
result.applock={
enabled:true,
hash:obj.hash,
salt:obj.salt,
bgLockTimeout:BACKUP_BG_TIMEOUTS.indexOf(obj.bgLockTimeout)>=0?obj.bgLockTimeout:30000
};
}
}else if(obj.type==='privacycred'){
/* 隐私密码凭证:独立于 applock,专为隐私数据的恢复门禁服务;
   只接受合法 hash/salt 字符串,不合法则忽略(隐私数据仍可被恢复,
   只是失去独立门禁——这是"宽松解析、严格导出"的一贯策略)。 */
if(obj.enabled&&typeof obj.hash==='string'&&typeof obj.salt==='string'){
result.privacycred={enabled:true,hash:obj.hash,salt:obj.salt};
}
}else if(obj.type==='privacy'&&typeof obj.k==='string'){
/* 隐私记录只接受 BACKUP_PRIVACY_KEYS 内的键:
   和 cfg 行同样的收口思路——备份文件是外部输入,放任键名就等于
   允许一份构造文件往任意 store 键里写值 */
if(BACKUP_PRIVACY_KEYS.indexOf(obj.k)<0)return;
if(obj.v===undefined||obj.v===null)return;
/* 隐私笔记必须是字符串密文:非字符串说明文件被改坏,跳过而不是强转;
   类型校验必须放在建对象之前,否则一行坏记录也会留下一个空的 privacy 容器,
   让下游"备份是否含隐私数据"的判断依赖额外的条数检查 */
if(obj.k==='privateNotes'&&typeof obj.v!=='string')return;
if(obj.k==='notex.filter.privacy'&&typeof obj.v!=='string')return;
if(!result.privacy)result.privacy={};
result.privacy[obj.k]=obj.v;
}
}
function _readAsArrayBuffer(blob){
return new Promise(function(resolve,reject){
var r=new FileReader();
r.onload=function(){resolve(r.result);};
r.onerror=function(){reject(r.error);};
r.readAsArrayBuffer(blob);
});
}
async function _parseBackupFileStream(file){
var CHUNK_SIZE=1024*1024;
var decoder=new TextDecoder('utf-8');
var buffer='';
var wholeText='';
var result=_emptyParsed();
var mode=null;
var offset=0;
var encLineBuf='';
var decryptedText='';
while(offset<file.size){
var slice=file.slice(offset,offset+CHUNK_SIZE);
var arrBuf=await _readAsArrayBuffer(slice);
var text=decoder.decode(arrBuf,{stream:true});
offset+=slice.size;
if(mode===null){
buffer+=text;
var nl=buffer.indexOf('\n');
if(nl!==-1){
var firstLine=buffer.slice(0,nl);
if(_isEncryptedBackup(firstLine)){
mode='encrypted';
var r=_collectEncryptedLines('',buffer,decryptedText);
encLineBuf=r.buffer;decryptedText=r.text;buffer='';
}else if(_isNDJSONMeta(firstLine)){
mode='ndjson';
buffer=_feedNDJSON('',buffer,result);
}else{
mode='legacy';wholeText=buffer;buffer='';
}
}
continue;
}
if(mode==='encrypted'){
var r2=_collectEncryptedLines(text,encLineBuf,decryptedText);
encLineBuf=r2.buffer;decryptedText=r2.text;
}else if(mode==='ndjson'){
buffer=_feedNDJSON(text,buffer,result);
}else{
wholeText+=text;
}
}
if(mode===null){
buffer+=decoder.decode();
var nl2=buffer.indexOf('\n');
var firstLine2=nl2>=0?buffer.slice(0,nl2):buffer;
if(firstLine2.trim()&&_isEncryptedBackup(firstLine2)){
mode='encrypted';
var r3=_collectEncryptedLines('',buffer,decryptedText);
encLineBuf=r3.buffer;decryptedText=r3.text;
}else if(firstLine2.trim()&&_isNDJSONMeta(firstLine2)){
mode='ndjson';
buffer=_feedNDJSON('',buffer,result);
}else if(buffer.trim()){
mode='legacy';wholeText=buffer;buffer='';
}
}
if(mode==='encrypted'){
var r4=_collectEncryptedLines(decoder.decode(),encLineBuf,decryptedText);
encLineBuf=r4.buffer;decryptedText=r4.text;
if(encLineBuf.trim()){
var dec=_decryptBackupLine(encLineBuf);
if(dec!==null)decryptedText+=dec;
}
return _parseNDJSONFull(decryptedText);
}
if(mode==='ndjson'){
buffer=_feedNDJSON(decoder.decode(),buffer,result);
if(buffer.trim())_parseNDJSONLine(buffer,result);
return result;
}
if(mode==='legacy'){
wholeText+=decoder.decode();
var legacy=parseBackupV1(wholeText);
if(legacy.error)return {error:legacy.error};
return legacy;
}
return {error:'invalid-structure'};
}
/* @endregion */
/* @region 备份解析:v1 单文档 JSON(兼容) */
function parseBackupV1(text){
var obj;
try{obj=JSON.parse(text);}catch(e){return {error:'invalid-json'};}
if(!obj||typeof obj!=='object')return {error:'invalid-json'};
if(obj.format!==BACKUP_FORMAT)return {error:'invalid-format'};
if(typeof obj.version!=='number'||obj.version>5)return {error:'unsupported-version'};
if(!Array.isArray(obj.notes)||!Array.isArray(obj.mails))return {error:'invalid-structure'};
var result=_emptyParsed();
if(typeof obj.exportedAt==='number')result.exportedAt=obj.exportedAt;
for(var i=0;i<obj.notes.length;i++){
var n=obj.notes[i];
if(!n||typeof n!=='object'||!n.i)continue;
result.notes.push(_deNote(n));
}
for(var j=0;j<obj.mails.length;j++){
var m=obj.mails[j];
if(!m||typeof m!=='object'||!m.i)continue;
result.mails.push(_deMail(m));
}
return result;
}
/* @endregion */
/* @region 隐私数据应用与快照 */
/* 隐私笔记库整库密文:导出时原样搬运,导入时也只写密文本身;
   写入前先做一次结构校验(新版 ZK1 看 iv/ct,旧格式看能否解出数组),
   校验不过就整体跳过——宁可少恢复,也不让隐私库进入半损坏状态。
   绝不把隐私笔记 push 进 notes:隐私系统的身份由 __PRIVACY_MODE__ 决定,
   一旦混进主库,应用锁与隐私模式都拦不住它们,
   "不得让隐私笔记以主系统身份出现"的落点就在这一条 */
function _validPrivacyNotes(cipher){
if(typeof cipher!=='string'||!cipher)return null;
/* 方案C 之后隐私笔记换成 'ZK1.' 前缀、由隐私系统 DEK 做 AES-GCM 封装。
   这一层只做结构校验(前缀 + iv/ct 都在),真正的解密交给 privacyDB:
   它拿不到/拿错 DEK 时会判 corrupt 并不覆盖写入,不会把解不开当空数据。
   此前这里只认旧格式 privacyDecrypt,新版密文一律被判非法并静默跳过——
   结果是"导出的备份恢复了，隐私笔记却没回来",属于发行级数据丢失。
   旧格式继续走隐私密码派生算法校验,保证旧备份仍可恢复。 */
if(cipher.indexOf('ZK1.')===0){
var body=null;
try{body=atob(cipher.slice(4));}catch(e){return null;}
var obj=null;
try{obj=JSON.parse(body);}catch(e){return null;}
if(!obj||typeof obj.iv!=='string'||typeof obj.ct!=='string')return null;
if(!obj.iv||!obj.ct)return null;
return cipher;
}
if(typeof privacyDecrypt!=='function')return null;
try{
var plain=privacyDecrypt(cipher);
if(typeof plain!=='string'||!plain)return null;
var arr=JSON.parse(plain);
if(!Array.isArray(arr))return null;
return cipher;
}catch(e){return null;}
}
/* 备份里实际携带的隐私记录条数:0 表示这份备份不含隐私数据,
   导入流程据此决定"要不要先弹告知"与"要不要动本地隐私库" */
function _parsedPrivacyCount(parsed){
if(!parsed||!parsed.privacy||typeof parsed.privacy!=='object')return 0;
var n=0;
if(typeof parsed.privacy['privateNotes']==='string')n++;
if(parsed.privacy['tagMeta.privacy']!==undefined)n++;
if(typeof parsed.privacy['notex.filter.privacy']==='string')n++;
return n;
}
/* 恢复前的隐私现场快照:与笔记/邮件快照同时抓取,
   「撤销」时一并回滚,否则用户撤销了笔记却留下备份里的隐私密文,
   两套库就出现了时间点错位的组合状态。
   privateNotes 的三态必须分清:
     undefined = 没读到(读取失败/损坏) -> 撤销时保持现状,绝不删除;
     null      = 确认当时没有隐私笔记 -> 撤销时删除;
     string    = 当时存在的密文       -> 撤销时写回。
   把"读失败"当成"没有"会直接删掉用户的隐私库,这是不可接受的误删 */
async function _capturePrivacyState(){
var out={privateNotes:undefined,tagMeta:undefined,filter:''};
try{
if(typeof kvDB!=='undefined'&&kvDB&&typeof kvDB.loadEx==='function'){
var r=await kvDB.loadEx('privateNotes');
if(r&&!r.corrupt){
out.privateNotes=(typeof r.value==='string'&&r.value)?r.value:null;
}
}
}catch(e){}
try{
if(typeof store!=='undefined'&&store&&typeof store.get==='function'){
var tm=store.get('tagMeta.privacy',undefined);
if(tm!==undefined)out.tagMeta=tm;
}
}catch(e){}
try{out.filter=sessionStorage.getItem('notex.filter.privacy')||'';}catch(e){}
return out;
}
/* 回滚隐私现场:kvDB.save 自带同 key 串行链,这里不 await 也不会乱序;
   撤销按钮是同步回调,不能因为 IDB 写入而让 UI 卡住 */
function _restorePrivacyState(state){
if(!state||typeof state!=='object')return;
try{
if(typeof kvDB!=='undefined'&&kvDB&&typeof kvDB.save==='function'){
if(state.privateNotes===undefined){
/* 快照没读到:不动隐私库,宁可少回滚也不能误删 */
}else if(state.privateNotes){
kvDB.save('privateNotes',state.privateNotes);
}else if(typeof kvDB.delete==='function'){
/* 快照时确认没有:删除而不是写空串,否则隐私库会从"不存在"变成
   "存在一份空密文",privacyDB 的 empty 判定会失真 */
kvDB.delete('privateNotes');
}
}
}catch(e){}
try{
if(typeof store!=='undefined'&&store&&typeof store.set==='function'&&state.tagMeta!==undefined){
store.set('tagMeta.privacy',state.tagMeta);
}
}catch(e){}
try{
if(state.filter)sessionStorage.setItem('notex.filter.privacy',state.filter);
else sessionStorage.removeItem('notex.filter.privacy');
}catch(e){}
}
/* 把备份里的隐私记录写回各自归属的库:三条记录各回各家,
   返回实际写入的条数,供恢复结果文案显示 */
async function _applyPrivacy(parsed){
var p=parsed&&parsed.privacy;
if(!p||typeof p!=='object')return 0;
var applied=0;
var notesCipher=_validPrivacyNotes(p['privateNotes']);
if(notesCipher){
try{
if(typeof kvDB!=='undefined'&&kvDB&&typeof kvDB.save==='function'){
await kvDB.save('privateNotes',notesCipher);
applied++;
}
}catch(e){}
}
if(p['tagMeta.privacy']!==undefined){
try{
if(typeof store!=='undefined'&&store&&typeof store.set==='function'){
store.set('tagMeta.privacy',p['tagMeta.privacy']);
applied++;
}
}catch(e){}
}
var f=p['notex.filter.privacy'];
if(typeof f==='string'&&f&&f.length<=4096){
try{
sessionStorage.setItem('notex.filter.privacy',f);
applied++;
}catch(e){}
}
return applied;
}
/* @endregion */
/* @region 备份快照与撤销 */
function _snapshotAll(){
var configs=[];
for(var i=0;i<BACKUP_CONFIG_KEYS.length;i++){
var k=BACKUP_CONFIG_KEYS[i];
configs.push({key:k,value:_readConfigKey(k)});
}
return {notes:notes.slice(),mails:mails.slice(),configs:configs};
}
function _restoreFromSnapshot(snapshot){
if(!snapshot)return;
notes=snapshot.notes;
mails=snapshot.mails;
/* 撤销同样是把整批笔记换回旧集合:若不清账本,下一次对账会把
   "撤销掉的这批"当彻底删除、"撤销回来的这批"当首见,
   净增会因此出现一条巨额负数——与覆盖式恢复是同一个坑 */
if(typeof StatsData!=='undefined'&&StatsData&&typeof StatsData.resetLedger==='function'){
StatsData.resetLedger();
if(typeof StatsData.touch==='function')StatsData.touch();
}
for(var i=0;i<snapshot.configs.length;i++){
_writeConfigKey(snapshot.configs[i].key,snapshot.configs[i].value);
}
_applyRestoredSettings();
/* 隐私库随主库一起回滚:撤销是一次"回到恢复前"的整体动作,
   只回滚笔记与设置会留下备份带来的隐私密文,两套库的时间点就错位了 */
_restorePrivacyState(snapshot.privacy);
persist();persistMail();renderAll();
if(typeof syncDataStat==='function')syncDataStat();
}
/* 快照仅在下一次恢复时被覆盖:
   历史实现 8 秒后自动置空,而提示条上的「撤销」按钮在整个展示期内都可见,
   用户稍晚点击就会命中空快照 —— 按钮还在却静默无效,
   属于"看起来能撤销、实际撤销不了"的假承诺;
   快照只是若干数组与配置值的引用,常驻内存的开销可忽略,故不再定时失效 */
let _restoreSnapshot=null;
function _setRestoreSnapshot(snapshot){
_restoreSnapshot=snapshot;
}
/* @endregion */
/* @region 恢复前的笔记归一与过滤 */
function _mergeNotes(backupNotes){
var map=new Map();
notes.forEach(function(n){map.set(n.id,n);});
var add=0,upd=0;
backupNotes.forEach(function(bn){
var cur=map.get(bn.id);
if(!cur){
map.set(bn.id,bn);add++;
}else if((bn.updatedAt||0)>(cur.updatedAt||0)){
map.set(bn.id,bn);upd++;
}
});
var out=[];
map.forEach(function(v){out.push(v);});
return {notes:out,add:add,upd:upd};
}
function _mergeMails(backupMails){
var map=new Map();
mails.forEach(function(m){map.set(m.id,m);});
var add=0,upd=0;
backupMails.forEach(function(bm){
var cur=map.get(bm.id);
if(!cur){
map.set(bm.id,bm);add++;
}else if((bm.createdAt||0)>(cur.createdAt||0)){
map.set(bm.id,bm);upd++;
}
});
var out=[];
map.forEach(function(v){out.push(v);});
return {mails:out,add:add,upd:upd};
}
/* 应用备份中的应用锁状态:
   - 仅当备份包含 applock 且本地未启用应用锁时应用;
   - 本地已有应用锁时,保持本地(用户在本地已通过身份验证);
   - 调用方(appLockApplyBackupState)内部重置 failCount/lockUntil;
   返回值 true 表示应用锁状态被应用,false 表示未应用或不需应用 */
/* _applyRestoredSettings() 内部的 _appLockSyncUI() 读的是 localStorage,
   而应用锁是在它之后才写进去的(_applyBackupAppLock 调用点更靠后),
   于是"恢复完备份，应用锁已经生效，但设置里开关还是关着",要退出设置再进才对。
   恢复成功后在这里补一次同步;并把本次会话标记为已解锁——刚恢复出来的锁
   不该立刻把用户挡在门外(他可能根本不记得备份里的密码)。 */
function _afterAppLockRestored(applied){
if(!applied)return;
try{if(typeof _appLockSyncUI==='function')_appLockSyncUI();}catch(e){}
try{if(typeof syncDoubleBackUI==='function')syncDoubleBackUI();}catch(e){}
try{if(typeof appLockMarkSessionUnlocked==='function')appLockMarkSessionUnlocked();}catch(e){}
}
function _applyBackupAppLock(bakLock){
if(!bakLock||!bakLock.enabled)return false;
if(typeof appLockIsEnabled==='function'&&appLockIsEnabled())return false;
if(typeof appLockApplyBackupState!=='function')return false;
return appLockApplyBackupState(bakLock);
}
/* 备份文件里可能含有"已经搬进隐私系统"的笔记:当初搬移时它们就从主系统删掉了,
   只是导出时的备份里还留着。直接合并或覆盖会让它们复活到主系统,
   等于一次恢复就把隐私系统击穿——用户从没点过"移出"。
   privacyGhosts 是隐私搬移与统计共用的停放表(id 不含任何文字),这里按它过滤。 */
function _filterParked(list){
if(!Array.isArray(list))return [];
var g={};
try{
if(typeof StatsData!=='undefined'&&StatsData&&typeof StatsData.ghosts==='function')g=StatsData.ghosts()||{};
}catch(_){g={};}
if(!g||!Object.keys(g).length)return list;
return list.filter(function(n){return n&&!g[n.id];});
}
/* 备份里带进来的标签可能来自老版本或被手工改过的文件:
   "#工作"、"工作 "、"工作、写作" 这类写法在编辑器里会被归一,
   导入路径却原样落库,于是同一个标签在侧栏裂成好几条。
   恢复是唯一能成批引入脏标签的入口,在这里统一过一遍 normalizeTag 并逐篇去重 */
function _normalizeNoteTags(list){
if(!Array.isArray(list))return [];
var fn=(typeof normalizeTag==='function')?normalizeTag:null;
if(!fn)return list;
list.forEach(function(n){
if(!n||!Array.isArray(n.tags))return;
var out=[];
var seen={};
n.tags.forEach(function(t){
if(t==null)return;
var s=fn(t);
if(!s)return;
var k=s.toLowerCase();
if(seen[k])return;
seen[k]=1;
out.push(s);
});
n.tags=out;
});
return list;
}
/* @endregion */
/* @region 合并与覆盖式恢复 */
function _applyMerge(parsed){
var nr=_mergeNotes(_normalizeNoteTags(_filterParked(parsed.notes)));
var mr=_mergeMails(parsed.mails);
notes=nr.notes;
mails=mr.mails;
persist();persistMail();
/* 合并模式的语义是"笔记/邮件按新旧合并，设置与外观直接采用备份值":
   历史实现把 cfgApplied 写死为 0、从不处理 parsed.configs,
   用户选「合并」后设置与外观静默丢失,而导出侧却确实写了 cfg 记录,
   属于导入与导出不对称;此处与覆盖模式共用同一白名单写入入口 */
var cfgApplied=0;
for(var i=0;i<parsed.configs.length;i++){
var c=parsed.configs[i];
if(_writeConfigKey(c.key,c.value))cfgApplied++;
}
if(cfgApplied>0)_applyRestoredSettings();
renderAll();
if(typeof syncDataStat==='function')syncDataStat();
var lockApplied=_applyBackupAppLock(parsed.applock);
_afterAppLockRestored(lockApplied);
return {
mode:'merge',
nAdd:nr.add,nUpd:nr.upd,
mAdd:mr.add,mUpd:mr.upd,
cfgApplied:cfgApplied,
lockApplied:lockApplied
};
}
function _applyReplace(parsed){
var _kept=_normalizeNoteTags(_filterParked(parsed.notes));
notes=_kept.slice();
mails=parsed.mails.slice();
/* 覆盖式恢复把整份笔记集合换掉了。统计账本记的是"上次见到的字数",
   不重置的话下一次对账会把旧集合每一篇都算成删除、新集合每一篇都算成首见,
   我的页第二天就会显示一条巨额负数。重置后立刻 touch 建立新基线。 */
if(typeof StatsData!=='undefined'&&StatsData&&typeof StatsData.resetLedger==='function'){
StatsData.resetLedger();
if(typeof StatsData.touch==='function')StatsData.touch();
}
persist();persistMail();
var cfgApplied=0;
for(var i=0;i<parsed.configs.length;i++){
var c=parsed.configs[i];
if(_writeConfigKey(c.key,c.value))cfgApplied++;
}
_applyRestoredSettings();
var lockApplied=_applyBackupAppLock(parsed.applock);
_afterAppLockRestored(lockApplied);
renderAll();
if(typeof syncDataStat==='function')syncDataStat();
return {
mode:'replace',
nAdd:_kept.length,nUpd:0,
mAdd:parsed.mails.length,mUpd:0,
cfgApplied:cfgApplied,
lockApplied:lockApplied
};
}
/* 恢复图片资源:必须在笔记落库之前完成,
   否则首屏渲染时正文里的 asset:<id> 还查不到字节,会出现一批破图 */
async function _restoreAssets(list){
if(!Array.isArray(list)||!list.length)return 0;
if(typeof AssetDB==='undefined'||!AssetDB||typeof AssetDB.importRecord!=='function')return 0;
var ok=0;
for(var i=0;i<list.length;i++){
try{
var done=await AssetDB.importRecord(list[i]);
if(done)ok++;
}catch(e){}
}
return ok;
}
/* 按系统分门禁执行恢复。
   opts.allowMain / opts.allowPrivacy 分别由主密码、隐私密码的验证结果决定;
   两套门禁互不当守门员:某一系统未通过只跳过该系统,不影响另一系统。
   默认二者都为 true,保持旧调用方(_restoreFromSnapshot 之外的内部路径)行为不变。 */
async function _applyParsedBackup(parsed,mode,opts){
opts=opts||{};
var allowMain=opts.allowMain!==false;
var allowPrivacy=opts.allowPrivacy!==false;
/* 备份里是否真的带主系统数据:没有就别跑 _applyReplace/_applyMerge,
   否则一份"只含隐私"的备份会在覆盖模式下把主笔记清空。
   应用锁记录也算主数据——单独存在时要能被应用。 */
var hasMainData=!!(parsed.notes.length||parsed.mails.length||parsed.configs.length||
(parsed.assets&&parsed.assets.length)||parsed.applock);
var result={mode:mode};
if(allowMain&&hasMainData){
await _restoreAssets(parsed.assets);
var r=(mode==='replace')?_applyReplace(parsed):_applyMerge(parsed);
for(var k in r){if(Object.prototype.hasOwnProperty.call(r,k))result[k]=r[k];}
}else{
result.mainSkipped=true;
}
/* 隐私记录独立落库:它不在 notes/mails 里,与合并/覆盖两条主路径互不影响。
   仅当隐私门禁通过时才写;未通过则完全不碰本地隐私库。 */
if(allowPrivacy){
result.privApplied=await _applyPrivacy(parsed);
/* 隐私门禁随数据一起恢复:备份里带 privacycred 表示原设备的隐私系统
   启用了密码,恢复回来的隐私密文也由这把密码派生的 DEK 封装。
   只写数据不写门禁的话,本地仍认为"隐私系统未启用",入口不显示,
   用户无从进入;等下次启用时新建 DEK,刚恢复的密文就全部解不开了。
   无 privacycred(原设备关闭了"备份时保护")时拿不到 hash/salt,
   保持原状不动,由用户原路恢复。 */
if(result.privApplied>0&&parsed.privacycred&&parsed.privacycred.enabled){
try{
if(typeof privacyRestoreGate==='function'&&
privacyRestoreGate(parsed.privacycred.hash,parsed.privacycred.salt)){
result.privGateRestored=true;
}
}catch(e){}
}
}else{
result.privSkipped=true;
result.privApplied=0;
}
return result;
}

/* 导出前准备:把正文引用到的图片与头像读进内存映射,
   供同一次同步构建写进备份文件 */
async function prepareBackupAssets(){
if(typeof AssetDB==='undefined'||!AssetDB||typeof AssetDB.prepareBackup!=='function')return 0;
var ids=[];
var seen={};
var i;
for(i=0;i<notes.length;i++){
var body=notes[i]&&typeof notes[i].body==='string'?notes[i].body:'';
if(body.indexOf('asset:')<0)continue;
var re=/asset:([A-Za-z0-9_-]+)/g;
var m;
while((m=re.exec(body))!==null){
if(seen[m[1]])continue;
seen[m[1]]=1;
ids.push(m[1]);
}
}
try{
var prof=store.get('profile',null);
if(prof&&typeof prof==='object'&&typeof prof.avatarId==='string'&&prof.avatarId&&!seen[prof.avatarId]){
seen[prof.avatarId]=1;
ids.push(prof.avatarId);
}
}catch(e){}
if(!ids.length)return 0;
var map=await AssetDB.prepareBackup(ids);
return map&&typeof map.size==='number'?map.size:ids.length;
}
function _applyRestoredSettings(){
try{
var s=store.get('settings',null);
if(s&&typeof s==='object')settings=Object.assign({},settings,s);
var u=store.get('ui',null);
if(u&&typeof u==='object'){
ui=Object.assign({},ui,u);
if(u.sort)sort=u.sort;
if(u.view)view=u.view;
}
var colors=store.get('noteColors',null);
if(Array.isArray(colors)&&colors.length){
noteColors.length=0;
colors.forEach(function(c){noteColors.push(c);});
}
/* 恢复后重建内存历史:按当前空间的分区键读取,避免隐私页恢复备份时
   把备份文件里携带的主系统历史(yunji.history)灌进隐私页的 searchHistory;
   主系统恢复时 _historyKey() 正是 'history',行为与原来一致。 */
var hist=store.get(_historyKey(),null);
if(Array.isArray(hist)){
searchHistory.length=0;
hist.forEach(function(h){searchHistory.push(h);});
}
}catch(e){}
try{if(typeof applyTheme==='function')applyTheme();}catch(e){}
try{if(typeof applyFont==='function')applyFont();}catch(e){}
try{if(typeof applySide==='function')applySide();}catch(e){}
try{if(typeof setNavMode==='function')setNavMode(settings.nav);}catch(e){}
try{if(typeof syncScrollMemUI==='function')syncScrollMemUI();}catch(e){}
/* 昵称与头像引用是从 store 现读的,内存里的 meProfile 还是旧值,
   不重载的话恢复完备份界面上仍是原来的名字与头像 */
try{if(window.MePage&&typeof MePage.reload==='function')MePage.reload();}catch(e){}
try{if(typeof syncDoubleBackUI==='function')syncDoubleBackUI();}catch(e){}
try{if(typeof syncQuickScrollUI==='function')syncQuickScrollUI();}catch(e){}
try{if(typeof syncIndentUI==='function')syncIndentUI();}catch(e){}
try{if(typeof syncNewFocusUI==='function')syncNewFocusUI();}catch(e){}
try{if(typeof syncSmartPunctuationUI==='function')syncSmartPunctuationUI();}catch(e){}
try{if(typeof syncShareModeUI==='function')syncShareModeUI();}catch(e){}
try{if(typeof syncAlwaysForeverUI==='function')syncAlwaysForeverUI();}catch(e){}
try{if(typeof syncPrivacyInUI==='function')syncPrivacyInUI();}catch(e){}
/* 回收站保留期带缓存(js/store/state.js 的 trashRetentionDays),恢复出来的
   trashDays 不强制刷新的话,本次会话仍按旧保留期清理,明天启动才生效 */
try{if(typeof trashRetentionDays==='function')trashRetentionDays(true);}catch(e){}
try{if(typeof syncTrashUI==='function')syncTrashUI();}catch(e){}
/* 第13轮新增的「其他」分类开关此前没进这份清单:恢复备份后
   自动检查更新仍显示旧值,要退出设置再进才正常 */
try{if(typeof syncOtherUI==='function')syncOtherUI();}catch(e){}
try{if(typeof _appLockSyncUI==='function')_appLockSyncUI();}catch(e){}
/* 分段控件与排序的视觉状态必须跟着恢复出来的值走。
   启动路径(js/app.js)对 themeSeg/fontSeg/sideSeg/viewSeg 都调了 setByValue,
   但恢复路径此前只改了内存里的 settings 与 ui,控件仍停在下标 0 或旧值,
   用户看到的是"恢复完成了，可是外观/排序一点没变" */
try{
if(typeof setSort==='function')setSort(sort);
}catch(e){}
try{
[['#themeSeg',settings.theme],['#fontSeg',settings.font],['#sideSeg',settings.side],['#viewSeg',view]].forEach(function(pair){
var el=document.querySelector(pair[0]);
if(el&&typeof el.setByValue==='function')el.setByValue(pair[1]);
});
}catch(e){}
}
/* @endregion */
/* @region 恢复摘要与结果 */
/* 生成备份摘要:用于恢复对话框展示,帮助用户明确了解备份内容范围;
   导出时间以本地格式呈现,与用户对文件时间的直觉一致 */
function _buildBackupSummary(parsed){
var parts=[];
var T=function(k,v){return typeof t==='function'?t(k,v):k;};
if(parsed.notes.length)parts.push(T('{n} 篇笔记',{n:parsed.notes.length}));
if(parsed.mails.length)parts.push(T('{n} 封邮件',{n:parsed.mails.length}));
if(parsed.configs.length)parts.push(T('{n} 项设置',{n:parsed.configs.length}));
if(parsed.assets&&parsed.assets.length)parts.push(T('{n} 张图片',{n:parsed.assets.length}));
if(parsed.applock&&parsed.applock.enabled)parts.push(T('应用锁保护'));
/* 隐私记录单列一条:用户必须在恢复前就知道这份备份里有没有隐私数据,
   而不是恢复完才去隐私系统里发现多出几篇 */
var privCount=_parsedPrivacyCount(parsed);
if(privCount)parts.push(T('{n} 项隐私数据',{n:privCount}));
if(!parts.length)return T('空备份');
return parts.join(' · ');
}
function _formatBackupTime(ts){
if(!ts||typeof ts!=='number')return '';
var d=new Date(ts);
return d.getFullYear()+'/'+pad(d.getMonth()+1)+'/'+pad(d.getDate())+
' '+pad(d.getHours())+':'+pad(d.getMinutes());
}
function _formatResultText(result){
var T=function(k,v){return typeof t==='function'?t(k,v):k;};
if(result.mode==='replace'){
var segs=[T('已覆盖恢复 {n} 篇笔记',{n:result.nAdd}),T('· {n} 封邮件',{n:result.mAdd})];
if(result.cfgApplied)segs.push(T('· {n} 项设置',{n:result.cfgApplied}));
if(result.lockApplied)segs.push(T('应用锁已启用'));
if(result.privApplied)segs.push(T('· {n} 项隐私数据已写入隐私系统',{n:result.privApplied}));
/* 门禁也随备份换掉了:不说明的话用户会拿本机旧隐私密码去开,必然失败 */
if(result.privGateRestored)segs.push(T('· 隐私系统密码已随备份恢复'));
if(result.skipped)segs.push(T('· 跳过 {n} 行损坏数据',{n:result.skipped}));
return segs.join(' ');
}
var parts=[];
if(result.nAdd)parts.push((typeof t==='function'?t('新增 {n} 篇',{n:result.nAdd}):('新增 '+result.nAdd+' 篇')));
if(result.nUpd)parts.push((typeof t==='function'?t('更新 {n} 篇',{n:result.nUpd}):('更新 '+result.nUpd+' 篇')));
if(result.mAdd)parts.push((typeof t==='function'?t('新增 {n} 封',{n:result.mAdd}):('新增 '+result.mAdd+' 封')));
if(result.mUpd)parts.push((typeof t==='function'?t('更新 {n} 封',{n:result.mUpd}):('更新 '+result.mUpd+' 封')));
if(result.lockApplied)parts.push((typeof t==='function'?t('应用锁已启用',{}):('应用锁已启用')));
/* 隐私数据不在主列表里显示,必须在结果里点名,否则用户会以为没恢复成功 */
if(result.privApplied)parts.push((typeof t==='function'?t('{n} 项隐私数据已写入隐私系统',{n:result.privApplied}):(result.privApplied+' 项隐私数据已写入隐私系统')));
if(result.privGateRestored)parts.push((typeof t==='function'?t('隐私系统密码已随备份恢复',{}):('隐私系统密码已随备份恢复')));
if(result.skipped)parts.push((typeof t==='function'?t('跳过 {n} 行损坏数据',{n:result.skipped}):('跳过 '+result.skipped+' 行损坏数据')));
return parts.length?parts.join(' · '):'数据无变化';
}
function _parseErrMsg(err){
var msg={
'invalid-json':'文件内容无法识别',
'invalid-format':'不是 NoteX 备份文件',
'unsupported-version':'备份文件版本不受支持',
'invalid-structure':'备份文件结构损坏'
};
return msg[err]||'恢复失败';
}
/* 恢复主流程:
   1) 校验备份非空;
   2) 应用锁验证:若备份含应用锁,始终强制用户输入备份密码;
      验证目的:备份是独立的安全单元,其访问权必须由备份自身的密码授权,
      与本地是否已启用应用锁无关;
      该设计封堵以下两条绕过路径:
        · 清空本地数据后本地无锁,但攻击者无备份密码,无法恢复;
        · 攻击者在本设备先设置已知密码的应用锁,再导入他人备份,
          当前版本同样强制要求提供备份密码,本地锁无法作为备份访问凭证;
   3) 弹出对话框,展示摘要并让用户选择恢复模式;
   4) 快照当前状态;
   5) 应用恢复;
   6) 展示结果与撤销入口。
   应用锁验证通过后的行为(由 _applyBackupAppLock 决定):
     - 本地无锁:将备份的应用锁状态写入本地(迁移);
     - 本地有锁:保持本地应用锁不变(备份锁仅作为本次访问凭证);
   两种场景下,本地密码均保持用户已知状态,不产生密码切换的困惑。 */
async function _showParsedResult(parsed,name){
/* v6 零知识备份:先按系统各自解密。unlockAndMerge 内部交互输密码、
   把明文行回填 parsed、凭证写回本地;每个系统"能否解开"就是它的门禁,
   解开失败只跳过该系统,互不当对方的守门员(用户明确要求)。
   必须在计算 hasMainData/privCount 之前做——它们依赖解密后的数据。 */
var zkResult=null;
if(parsed.v6&&typeof ZKBackup==='object'&&ZKBackup&&typeof ZKBackup.unlockAndMerge==='function'){
zkResult=await ZKBackup.unlockAndMerge(parsed);
if(!zkResult.mainOk&&!zkResult.privOk){
toast('未能解开备份数据（密码错误或已取消）');
return false;
}
}
var privCount=_parsedPrivacyCount(parsed);
var pcred=parsed.privacycred;
var bakLock=parsed.applock;
/* 主系统数据是否真的存在:没有就别跑 _applyReplace/_applyMerge,
   否则一份"只含隐私"的备份会在覆盖模式下把主笔记清空。
   applock 记录也算主数据——单独存在时要能被应用。 */
var hasMainData=!!(parsed.notes.length||parsed.mails.length||parsed.configs.length||
(parsed.assets&&parsed.assets.length)||bakLock);
if(!hasMainData&&!privCount){
toast('备份文件中没有可恢复的内容');
return false;
}
/* 门禁判定:
   - v6:用 vault 解开结果(能解开=密码正确=放行),已无独立 hash 验证;
   - 旧格式(v1~v5):沿用原 hash 验证,行为完全不变。 */
var allowMain=zkResult?zkResult.mainOk:true;
var allowPrivacy=zkResult?zkResult.privOk:true;
if(!zkResult){
/* 主系统门禁:只有备份记录了主系统密码(applock)时才验证。
   验证失败/取消 = 只跳过主系统数据,不阻断隐私系统的恢复。
   主系统无密码(无 applock 记录)时 allowMain 保持 true,直接恢复。 */
if(hasMainData&&bakLock&&bakLock.enabled){
if(typeof _appLockPromptBackupVerify!=='function'){
toast('缺少应用锁模块，无法验证主系统密码');
allowMain=false;
}else{
allowMain=await _appLockPromptBackupVerify(
bakLock.hash,bakLock.salt,
'此备份的主系统数据受应用锁保护，请输入主系统密码'
);
}
}
/* 隐私系统门禁:只有备份记录了隐私密码(privacycred)时才验证。
   与主系统完全独立——只用隐私密码放行隐私数据,主密码不碰隐私数据。
   隐私无密码(无 privacycred 记录)时直接恢复,只做一次明确告知。 */
if(privCount&&pcred&&pcred.enabled){
if(typeof _privacyPromptBackupVerify!=='function'){
toast('缺少隐私模块，无法验证隐私密码');
allowPrivacy=false;
}else{
allowPrivacy=await _privacyPromptBackupVerify(
pcred.hash,pcred.salt,
'此备份的隐私数据受密码保护，请输入隐私密码'
);
}
}else if(privCount){
/* 隐私数据存在但备份里没有隐私密码凭证:无门禁,直接恢复,
   但必须让用户知道会写回隐私系统(取消行为降级为"跳过隐私数据",不再整单取消) */
var privOk=await confirmDlg({
title:'备份包含隐私数据',
msg:(typeof t==='function'?(t('这份备份含有 {n} 项隐私系统数据（隐私笔记、隐私标签或隐私筛选条件）。',{n:privCount})+function(){var q=typeof t==='function'?t('该备份的隐私系统未设置密码，恢复时将直接写回隐私系统，不会出现在主笔记列表里。'):'';return q?'\n'+q:'';}()):('这份备份含有 '+privCount+' 项隐私系统数据（隐私笔记、隐私标签或隐私筛选条件）。\n该备份的隐私系统未设置密码，恢复时将直接写回隐私系统，不会出现在主笔记列表里。'))
});
allowPrivacy=!!privOk;
}
}
/* 两套门禁都没通过:没有任何系统会被恢复 */
if(!allowMain&&!allowPrivacy){
toast('已取消恢复');
return false;
}
/* 恢复方式选择只影响主系统(merge/replace),隐私数据不受其影响;
   因此只在确实恢复主数据时才询问。 */
var mode='merge';
if(allowMain&&hasMainData){
mode=await _showRestoreDialog(parsed,name);
if(!mode)return false;
}
var snapshot=_snapshotAll();
/* 隐私现场单独抓取:撤销要能一并回滚,所以快照必须覆盖两套库 */
snapshot.privacy=await _capturePrivacyState();
var result=await _applyParsedBackup(parsed,mode,{allowMain:allowMain,allowPrivacy:allowPrivacy});
_setRestoreSnapshot(snapshot);
toastAct(_formatResultText(result),'撤销',function(){
if(!_restoreSnapshot)return;
_restoreFromSnapshot(_restoreSnapshot);
_restoreSnapshot=null;
toast('已撤销恢复');
});
/* 旧格式(v1~v5)恢复成功后自动升级写回 v6(用户已确认的迁移策略):
   异步、fire-and-forget,不阻塞本次恢复;内部三重安全约束(不覆盖原文件、
   不弹密码框、无 DEK 不降级明文),失败静默忽略。 */
if(!zkResult&&typeof ZKBackup==='object'&&ZKBackup&&typeof ZKBackup.upgradeWriteback==='function'){
try{ZKBackup.upgradeWriteback();}catch(e){}
}
return true;
}
/* @endregion */