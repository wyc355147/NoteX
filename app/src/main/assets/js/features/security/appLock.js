/*
* @file       js/features/security/appLock.js
* @description 应用锁核心：密码派生、防枚举、失败日志与状态管理
* @version     1.8.0
*/
'use strict';
/* @region 存储键与常量 */
/* 应用锁状态不经过 storage.js 的加密封装:
   - lock.html 作为独立页面无法访问 storage.js 的解密逻辑;
   - 状态本身只包含启用标志、盐值与派生哈希,不含任何用户隐私数据;
   - 使用独立键名 yunji.applock 与 storage.js 的 yunji.* 命名空间隔离,
     避免 store.get('applock') 时触发解密失败回退到明文解析造成的语义混乱 */
const APPLOCK_KEY='yunji.applock';
const APPLOCK_SESSION_KEY='yunji.applock.session';
const APPLOCK_NOTICE_KEY='yunji.applock.notice';
/* 失败日志:记录每次密码输入失败的时间、错误密码、累计失败次数;
   最多保留 50 条,超出时按时间顺序删除最旧记录;
   供"查看记录"面板展示,帮助用户识别失败尝试的来源;
   生命周期:从首次失败开始累积,到成功解锁弹窗关闭时清空;
   未达弹窗阈值即成功解锁时同样清空,杜绝跨会话累积 */
const APPLOCK_LOG_KEY='yunji.applock.log';
const APPLOCK_LOG_MAX=50;
const APPLOCK_PIN_LENGTH=6;
const APPLOCK_SALT_BYTES=16;
const APPLOCK_BG_DEFAULT=30000;
/* @endregion */
/* @region 防枚举策略 */
/* 指数退避+分级阈值:
   - 失败 1-4 次:仅提示剩余次数,不锁定;
   - 失败 5 次及以上:按分级表设定锁定解除时刻,失败越多锁得越久;
   - 锁定解除时刻存绝对时间戳,跨会话保留;
   - 验证成功后立即清零失败计数与锁定状态;
   分级表采用保守策略(参考 iOS/Android 锁屏机制):
     5 次 → 30 秒
     6 次 → 1 分钟
     7 次 → 5 分钟
     8 次 → 30 分钟
     9 次 → 1 小时
     10 次及以上 → 24 小时 */
const APPLOCK_LOCK_STEPS=[
{threshold:5,duration:30*1000},
{threshold:6,duration:60*1000},
{threshold:7,duration:5*60*1000},
{threshold:8,duration:30*60*1000},
{threshold:9,duration:60*60*1000},
{threshold:10,duration:24*60*60*1000}
];
const APPLOCK_WARN_BEFORE=5;
/* 失败通知阈值:累计失败达此值后,下次成功解锁时弹窗提醒 */
const APPLOCK_NOTICE_THRESHOLD=3;
/* @endregion */
/* @region 底层读写 */
function _appLockRead(){
try{
var raw=localStorage.getItem(APPLOCK_KEY);
if(!raw)return {
enabled:false,hash:'',salt:'',
bgLockTimeout:APPLOCK_BG_DEFAULT,
failCount:0,lockUntil:0,
backupProtect:true
};
var o=JSON.parse(raw);
if(!o||typeof o!=='object')return {
enabled:false,hash:'',salt:'',
bgLockTimeout:APPLOCK_BG_DEFAULT,
failCount:0,lockUntil:0,
backupProtect:true
};
return {
enabled:!!o.enabled,
hash:typeof o.hash==='string'?o.hash:'',
salt:typeof o.salt==='string'?o.salt:'',
bgLockTimeout:typeof o.bgLockTimeout==='number'?o.bgLockTimeout:APPLOCK_BG_DEFAULT,
failCount:typeof o.failCount==='number'&&o.failCount>=0?o.failCount:0,
lockUntil:typeof o.lockUntil==='number'&&o.lockUntil>=0?o.lockUntil:0,
backupProtect:typeof o.backupProtect==='boolean'?o.backupProtect:true
};
}catch(e){
return {
enabled:false,hash:'',salt:'',
bgLockTimeout:APPLOCK_BG_DEFAULT,
failCount:0,lockUntil:0,
backupProtect:true
};
}
}
function _appLockWrite(state){
try{
localStorage.setItem(APPLOCK_KEY,JSON.stringify({
enabled:!!state.enabled,
hash:String(state.hash||''),
salt:String(state.salt||''),
bgLockTimeout:typeof state.bgLockTimeout==='number'?state.bgLockTimeout:APPLOCK_BG_DEFAULT,
failCount:typeof state.failCount==='number'&&state.failCount>=0?state.failCount:0,
lockUntil:typeof state.lockUntil==='number'&&state.lockUntil>=0?state.lockUntil:0,
backupProtect:typeof state.backupProtect==='boolean'?state.backupProtect:true
}));
return true;
}catch(e){return false;}
}
/* @endregion */
/* @region 密码派生与校验 */
/* 基于 WebCrypto SHA-256 派生:
   - 盐值为随机 16 字节,hex 编码后与 PIN 拼接再散列;
   - 盐值与哈希均以明文 base64 存储于 localStorage,
     lock.html 与主应用共用同一算法,跨页面校验结果一致;
   - 校验使用恒定长度比较,规避时间侧信道差异(工程习惯,非强制安全需求);
   - WebCrypto 不可用(极端环境)时回退到 64 轮 FNV-1a,保证功能可用 */
/* 派生与校验统一委托给 js/core/pinHash.js(须先于本文件加载):
   - 新密码一律用 PBKDF2-SHA256(12 万次)派生,与隐私系统强度对齐;
   - 旧版单次 SHA-256 / FNV 哈希仍可按前缀校验,并在首次校验成功时
     自动升级为 PBKDF2 落盘,老用户无感;
   - 校验算法由"存量哈希"决定而非当前环境,避免环境差异导致永久锁死。 */
function _appLockRandomSalt(){
return PinHash.makeSalt(APPLOCK_SALT_BYTES);
}
async function appLockDeriveHash(pin,salt){
return PinHash.derive(pin,salt);
}
function _appLockSafeEqual(a,b){
return PinHash.safeEqual(a,b);
}
/* 把旧版哈希原地升级为 PBKDF2 版本:盐值不变,仅替换 hash 字段;
   失败(存储不可写)时静默忽略 —— 升级是锦上添花,不能影响解锁流程 */
function _appLockUpgradeHash(nextHash){
try{
var st=_appLockRead();
if(!st.enabled||!nextHash)return;
_appLockWrite({
enabled:st.enabled,
hash:nextHash,
salt:st.salt,
bgLockTimeout:st.bgLockTimeout,
failCount:st.failCount||0,
lockUntil:st.lockUntil||0,
backupProtect:st.backupProtect
});
}catch(e){}
}
/* @endregion */
/* @region 失败日志 */
/* 日志项结构:{t:失败时间戳,enc:密文, len:位数, fc:当时累计失败次数};
   失败密码**加密后**落盘(复用 crypto.js 的 XXTEA + 项目主密钥),
   在记录面板里解密成明文展示——用户要能认出"我当时输的是什么",
   但存储里不留明文:localStorage 对拿到设备的人是可直接读取的;
   len 保留作解密失败(主密钥变更/密文损坏)时的降级展示;
   **仅解锁场景**的密码验证失败会记录日志;
   设置面板内的身份验证(关闭应用锁、修改密码、切换备份保护)不记录,
   因其不是解锁尝试,记录会污染"失败-解锁"的语义边界;
   保持时间顺序,新记录追加至末尾,超出上限时删除最旧 */
function appLockLogEncrypt(pin){
try{
var t=String(pin||'');
if(!t)return null;
if(typeof encryptString==='function')return encryptString(t);
}catch(e){}
return null;
}
function appLockLogDecrypt(enc){
try{
if(!enc||typeof enc!=='string')return null;
if(typeof decryptString==='function')return decryptString(enc);
}catch(e){}
return null;
}
function appLockLogFail(pin,fc){
try{
var raw=localStorage.getItem(APPLOCK_LOG_KEY);
var arr=raw?JSON.parse(raw):[];
if(!Array.isArray(arr))arr=[];
arr.push({t:Date.now(),enc:appLockLogEncrypt(pin),len:String(pin||'').length,fc:fc||1});
if(arr.length>APPLOCK_LOG_MAX)arr=arr.slice(arr.length-APPLOCK_LOG_MAX);
localStorage.setItem(APPLOCK_LOG_KEY,JSON.stringify(arr));
}catch(e){}
}
function appLockGetFailLog(){
try{
var raw=localStorage.getItem(APPLOCK_LOG_KEY);
if(!raw)return [];
var arr=JSON.parse(raw);
if(!Array.isArray(arr))return [];
/* 兼容旧版:①极早期把失败密码原文存在 pin 字段 → 就地加密成 enc 并删掉 pin;
   ②上一版只存 len → 原样保留,展示时降级为"位数"; */
var dirty=false;
arr=arr.map(function(it){
if(!it||typeof it!=='object')return it;
if('pin' in it){
dirty=true;
var enc=appLockLogEncrypt(it.pin);
var out={t:it.t,len:String(it.pin||'').length,fc:it.fc||1};
if(enc)out.enc=enc;
return out;
}
return it;
});
if(dirty){try{localStorage.setItem(APPLOCK_LOG_KEY,JSON.stringify(arr));}catch(e){}}
/* 对外统一带明文 pin(解密得到的),调用方直接展示即可;
   解不开时 pin 为 null,调用方回退到 len */
return arr.map(function(it){
if(!it||typeof it!=='object')return it;
return {
t:it.t,
pin:appLockLogDecrypt(it.enc),
len:(it.len!=null&&it.len!=='')?String(it.len):'',
fc:it.fc||1
};
});
}catch(e){return [];}
}
function appLockClearFailLog(){
try{localStorage.removeItem(APPLOCK_LOG_KEY);}catch(e){}
}
/* @endregion */
/* @region 失败通知 */
/* 失败通知独立于防枚举计数:
   - 防枚举计数在成功时立即清零(仅约束单次会话);
   - 失败通知在成功时保留,由应用启动后检查并弹窗提醒用户
     "近期存在多次失败",用户确认或修改密码后清除;
   - 阈值 APPLOCK_NOTICE_THRESHOLD:达到后触发弹窗;
   - 存储结构:{count:累计次数,lastFail:最后失败时间戳} */
function appLockMarkFailNotice(){
try{
var raw=localStorage.getItem(APPLOCK_NOTICE_KEY);
var o=raw?JSON.parse(raw):null;
var count=o&&typeof o.count==='number'?o.count:0;
localStorage.setItem(APPLOCK_NOTICE_KEY,JSON.stringify({
count:count+1,
lastFail:Date.now()
}));
}catch(e){}
}
function appLockGetFailNotice(){
try{
var raw=localStorage.getItem(APPLOCK_NOTICE_KEY);
if(!raw)return null;
var o=JSON.parse(raw);
if(!o||typeof o.count!=='number')return null;
return {count:o.count,lastFail:o.lastFail||0};
}catch(e){return null;}
}
function appLockClearFailNotice(){
try{localStorage.removeItem(APPLOCK_NOTICE_KEY);}catch(e){}
}
function appLockShouldNotice(){
var n=appLockGetFailNotice();
return !!(n&&n.count>=APPLOCK_NOTICE_THRESHOLD);
}
/* @endregion */
/* @region 防枚举状态查询与更新 */
function appLockGetLockState(){
var st=_appLockRead();
var now=Date.now();
var remain=Math.max(0,(st.lockUntil||0)-now);
return {
locked:remain>0,
remainMs:remain,
failCount:st.failCount||0,
remaining:remain>0?0:Math.max(0,APPLOCK_WARN_BEFORE-(st.failCount||0))
};
}
function appLockRecordFail(){
var st=_appLockRead();
var fc=(st.failCount||0)+1;
var lockUntil=st.lockUntil||0;
var now=Date.now();
for(var i=0;i<APPLOCK_LOCK_STEPS.length;i++){
var step=APPLOCK_LOCK_STEPS[i];
if(fc>=step.threshold){
var candidate=now+step.duration;
if(candidate>lockUntil)lockUntil=candidate;
}
}
_appLockWrite({
enabled:st.enabled,
hash:st.hash,
salt:st.salt,
bgLockTimeout:st.bgLockTimeout,
failCount:fc,
lockUntil:lockUntil,
backupProtect:st.backupProtect
});
return {
locked:lockUntil>now,
remainMs:Math.max(0,lockUntil-now),
failCount:fc,
remaining:lockUntil>now?0:Math.max(0,APPLOCK_WARN_BEFORE-fc)
};
}
function appLockResetFail(){
var st=_appLockRead();
if(!st.failCount&&!st.lockUntil)return;
_appLockWrite({
enabled:st.enabled,
hash:st.hash,
salt:st.salt,
bgLockTimeout:st.bgLockTimeout,
failCount:0,
lockUntil:0,
backupProtect:st.backupProtect
});
}
function appLockClearLock(){
appLockResetFail();
}
/* @endregion */
/* @region 带防枚举的验证入口 */
/* 验证 PIN 并自动记录失败/重置成功:
   返回 { ok, locked, remainMs, failCount, remaining };
   - ok:true 表示密码正确;
   - locked:true 表示当前处于锁定状态,密码未被比对;
   - remainMs:锁定剩余毫秒数(锁定中有效);
   - failCount:累计失败次数;
   - remaining:剩余可尝试次数(锁定期间为 0);
   opts.trackNotice:是否计入失败通知,默认为 true;
     仅在真正的"解锁"场景(lock.html 冷启动、appLockOverlay 后台返回)中启用;
     设置面板内的密码验证传 false;
   opts.trackLog:是否写入失败日志,默认为 true;
     与 trackNotice 语义对齐,设置内验证传 false,
     避免设置内身份确认失败污染"失败-解锁"日志;

   日志生命周期(关键):
   - 失败:追加日志(仅当 trackLog 为 true);
   - 成功解锁:
       · 若 notice.count >= APPLOCK_NOTICE_THRESHOLD(即将弹窗),
         保留日志,供弹窗与"查看记录"面板展示;
       · 若 notice.count < APPLOCK_NOTICE_THRESHOLD(不会弹窗),
         立即清空日志,防止跨会话累积;
   - 弹窗关闭:清空日志(由 closeAppLockNotice 调用)。 */
async function appLockVerifyAndRecord(pin,opts){
opts=opts||{};
var trackNotice=opts.trackNotice!==false;
var trackLog=opts.trackLog!==false;
var lock=appLockGetLockState();
if(lock.locked){
return {ok:false,locked:true,remainMs:lock.remainMs,failCount:lock.failCount,remaining:0};
}
var st=_appLockRead();
if(!st.enabled||!st.hash||!st.salt){
return {ok:false,locked:false,remainMs:0,failCount:0,remaining:0};
}
var r=await PinHash.verify(pin,st.salt,st.hash);
if(r.status==='unsupported'){
/* 存量哈希所需的算法在当前环境不可用:既不是密码错误,
   也不能记失败次数,否则用户会被自己正确的密码锁在门外 */
return {ok:false,locked:false,remainMs:0,failCount:st.failCount||0,remaining:APPLOCK_WARN_BEFORE,unsupported:true};
}
if(r.ok){
appLockResetFail();
/* 旧版单次散列校验通过:顺手升级为 PBKDF2 并落盘,用户无感 */
if(r.upgraded&&r.hash)_appLockUpgradeHash(r.hash);
/* 成功解锁后的日志裁决:
   达阈值则保留,未达阈值则清空,杜绝跨会话累积 */
if(!appLockShouldNotice())appLockClearFailLog();
return {ok:true,locked:false,remainMs:0,failCount:0,remaining:APPLOCK_WARN_BEFORE};
}
var r=appLockRecordFail();
if(trackLog)appLockLogFail(pin,r.failCount);
if(trackNotice)appLockMarkFailNotice();
return {ok:false,locked:r.locked,remainMs:r.remainMs,failCount:r.failCount,remaining:r.remaining};
}
async function appLockVerify(pin){
var r=await appLockVerifyAndRecord(pin);
return !!r.ok;
}
/* @endregion */
/* @region 独立验证 */
/* 针对指定 hash/salt 验证密码:
   与 appLockVerifyAndRecord 的区别:
     - 不修改任何持久化状态(不计失败、不触发防枚举、不写日志);
     - 不读取本地 applock 状态,完全独立;
   用于备份恢复场景:验证用户输入是否匹配备份中的应用锁密码;
   验证失败不触发任何副作用,由调用方决定是否提示 */
async function appLockVerifyAgainst(hash,salt,pin){
if(!hash||!salt)return false;
var r=await PinHash.verify(pin,salt,hash);
return !!r.ok;
}
/* 设置面板内的身份验证:验证本地密码但不触发防枚举、不写日志、不计通知;
   用户已通过解锁进入应用,设置内验证失败不应恶化其锁定状态;
   调用场景:关闭应用锁、修改密码、切换备份保护开关 */
async function appLockVerifyLocal(pin){
var st=_appLockRead();
if(!st.enabled||!st.hash||!st.salt)return false;
return appLockVerifyAgainst(st.hash,st.salt,pin);
}
/* @endregion */
/* @region 状态管理 */
function appLockIsEnabled(){
var st=_appLockRead();
return !!(st.enabled&&st.hash&&st.salt);
}
function appLockIsSessionUnlocked(){
try{return sessionStorage.getItem(APPLOCK_SESSION_KEY)==='1';}catch(e){return false;}
}
function appLockMarkSessionUnlocked(){
try{sessionStorage.setItem(APPLOCK_SESSION_KEY,'1');}catch(e){}
}
function appLockClearSession(){
try{sessionStorage.removeItem(APPLOCK_SESSION_KEY);}catch(e){}
}
/* 设置或修改密码:清空防枚举计数、失败通知与失败日志;
   修改密码后旧的失败历史不再具有参考价值,一并清除 */
async function appLockSetPin(pin){
var salt=_appLockRandomSalt();
var hash=await appLockDeriveHash(pin,salt);
var cur=_appLockRead();
var ok=_appLockWrite({
enabled:true,
hash:hash,
salt:salt,
bgLockTimeout:cur.bgLockTimeout,
failCount:0,
lockUntil:0,
backupProtect:cur.backupProtect
});
if(ok){
appLockClearFailNotice();
appLockClearFailLog();
}
return ok;
}
function appLockDisable(){
var cur=_appLockRead();
var ok=_appLockWrite({
enabled:false,
hash:'',
salt:'',
bgLockTimeout:cur.bgLockTimeout,
failCount:0,
lockUntil:0,
backupProtect:cur.backupProtect
});
if(ok){
appLockClearFailNotice();
appLockClearFailLog();
}
return ok;
}
function appLockPinLength(){return APPLOCK_PIN_LENGTH;}
function appLockGetBgTimeout(){
var st=_appLockRead();
return typeof st.bgLockTimeout==='number'?st.bgLockTimeout:APPLOCK_BG_DEFAULT;
}
function appLockSetBgTimeout(t){
var cur=_appLockRead();
if(!cur.enabled)return false;
return _appLockWrite({
enabled:true,
hash:cur.hash,
salt:cur.salt,
bgLockTimeout:t,
failCount:cur.failCount,
lockUntil:cur.lockUntil,
backupProtect:cur.backupProtect
});
}
/* 备份文件保护开关的读写:
   - 默认开启;关闭后,导出的备份文件不携带应用锁状态记录,
     恢复到新设备时不强制验证密码(用户承担丢失保护的风险);
   - 关闭前需通过 appLockVerifyLocal 验证身份(由设置 UI 层负责);
   - 仅在应用锁已启用时有效 */
function appLockGetBackupProtect(){
var st=_appLockRead();
return st.backupProtect!==false;
}
function appLockSetBackupProtect(v){
var cur=_appLockRead();
if(!cur.enabled)return false;
return _appLockWrite({
enabled:true,
hash:cur.hash,
salt:cur.salt,
bgLockTimeout:cur.bgLockTimeout,
failCount:cur.failCount,
lockUntil:cur.lockUntil,
backupProtect:!!v
});
}
/* @endregion */
/* @region 倒计时格式化 */
function appLockFormatRemain(ms){
if(!(ms>0))return '0 秒';
var s=Math.ceil(ms/1000);
if(s<60)return s+' 秒';
var m=Math.ceil(s/60);
if(m<60)return m+' 分钟';
var h=Math.ceil(m/60);
if(h<24)return h+' 小时';
return Math.ceil(h/24)+' 天';
}
/* @endregion */
/* @region 备份状态导出与应用 */
/* 导出当前应用锁状态,供备份序列化使用;
   仅当应用锁已启用**且**备份文件保护已开启时返回有效对象,
   否则返回 null(不写入 applock 记录);
   导出字段仅含恢复所需的最少信息:
     - hash / salt:用于跨设备恢复时的密码验证;
     - bgLockTimeout:用户偏好,一并迁移;
   failCount / lockUntil 属运行时状态,不导出;
   backupProtect 字段本身不导出(它是导出决策的依据,不是导出内容) */
function appLockExportState(){
var st=_appLockRead();
if(!st.enabled||!st.hash||!st.salt)return null;
if(st.backupProtect===false)return null;
return {
enabled:true,
hash:String(st.hash),
salt:String(st.salt),
bgLockTimeout:typeof st.bgLockTimeout==='number'?st.bgLockTimeout:APPLOCK_BG_DEFAULT
};
}
/* 应用备份中的应用锁状态到本地:
   - 仅在本地未启用应用锁时调用(调用方负责判断);
   - 直接写入 yunji.applock,设置 enabled:true 与备份的 hash/salt;
   - failCount / lockUntil 重置为 0,避免备份中的旧锁定状态污染新环境;
   - backupProtect 默认 true(新环境默认开启保护);
   - 同步清空失败通知与失败日志(新环境从零开始);
   返回 true 表示应用成功 */
function appLockApplyBackupState(state){
if(!state||!state.enabled||!state.hash||!state.salt)return false;
var ok=_appLockWrite({
enabled:true,
hash:String(state.hash),
salt:String(state.salt),
bgLockTimeout:typeof state.bgLockTimeout==='number'?state.bgLockTimeout:APPLOCK_BG_DEFAULT,
failCount:0,
lockUntil:0,
backupProtect:true
});
if(ok){
appLockClearFailNotice();
appLockClearFailLog();
}
return ok;
}
/* @endregion */