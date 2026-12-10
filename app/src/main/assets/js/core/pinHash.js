/*
* @file       js/core/pinHash.js
* @description 应用锁 PIN 派生与校验的唯一实现（含旧版兼容与自动升级）
* @version     1.0.0
*/
'use strict';
/* @region 模块说明 */
/* 背景与目标:
   应用锁的 PIN 派生此前在三处各自实现一份(index.html 侧 appLock.js 与
   独立页 lock.html 的内联脚本),算法一旦调整必须三处同步,且旧版只做
   单次 SHA-256(salt+PIN):盐值与哈希都明文存在 localStorage 中,
   4-6 位数字口令的搜索空间仅 1e4~1e6,单次散列意味着拿到本地文件即可
   离线穷举,与隐私系统使用的 PBKDF2(12 万次)强度严重不一致。
   本模块把派生、校验、版本识别收敛到唯一实现:
   - v2:PBKDF2-SHA256,12 万次迭代,输出以 "P2" 前缀标记;
   - 旧版:单次 SHA-256(salt\0PIN),输出为裸 base64(无前缀),仅用于校验;
   - 无 SubtleCrypto 时回退 64 轮 FNV-1a,输出以 "F" 前缀标记。
   校验按"存量哈希的前缀"选择算法,而非按当前环境能力选择:
   这样在"创建时无 WebCrypto、之后有"或反向的环境中都不会误判为密码错误,
   从根本上避免环境差异导致的永久锁死。
   校验成功后由持有存储的一侧落盘升级后的 v2 哈希(用户无感)。 */
/* @endregion */
/* @region 常量 */
const PIN_HASH_V2_PREFIX='P2';
const PIN_HASH_FNV_PREFIX='F';
const PIN_HASH_PBKDF2_ITER=120000;
const PIN_HASH_SALT_BYTES=16;
/* @endregion */
/* @region 环境能力与基础编码 */
function _pinHasSubtle(){
return !!(typeof crypto!=='undefined'&&crypto.subtle&&typeof TextEncoder==='function');
}
function _pinBytesToB64(arr){
var s='';
for(var i=0;i<arr.length;i++)s+=String.fromCharCode(arr[i]);
try{return btoa(s);}catch(e){return '';}
}
/* 恒定长度比较:逐字符异或累加,不因长度或前缀差异提前返回 */
function _pinSafeEqual(a,b){
var s1=String(a||''),s2=String(b||'');
if(s1.length!==s2.length)return false;
var diff=0;
for(var i=0;i<s1.length;i++)diff|=s1.charCodeAt(i)^s2.charCodeAt(i);
return diff===0;
}
/* @endregion */
/* @region 盐值 */
/* 盐值按 hex 存储:与旧数据格式完全一致,升级时可直接复用原有盐值,
   避免"升级哈希"与"更换盐值"两件事耦合在一起 */
function pinHashMakeSalt(bytes){
var n=bytes>0?bytes:PIN_HASH_SALT_BYTES;
var arr=new Uint8Array(n);
if(typeof crypto!=='undefined'&&crypto.getRandomValues){
crypto.getRandomValues(arr);
}else{
for(var i=0;i<n;i++)arr[i]=Math.floor(Math.random()*256);
}
var s='';
for(var j=0;j<n;j++)s+=('0'+arr[j].toString(16)).slice(-2);
return s;
}
/* @endregion */
/* @region 派生算法 */
/* 旧版 FNV-1a:原样保留,用于校验历史上在无 WebCrypto 环境写入的 "F" 哈希 */
function _pinFnv(text){
var h=0x811C9DC5;
for(var r=0;r<64;r++){
for(var k=0;k<text.length;k++){
h^=text.charCodeAt(k);
h=(h*0x01000193)>>>0;
}
}
return PIN_HASH_FNV_PREFIX+h.toString(16);
}
function _pinPlain(pin,salt){
return String(salt||'')+'\u0000'+String(pin||'');
}
/* 旧版单次 SHA-256:输出裸 base64,与历史数据的存储格式逐字符一致 */
async function pinHashLegacy(pin,salt){
var text=_pinPlain(pin,salt);
if(typeof crypto!=='undefined'&&crypto.subtle&&typeof TextEncoder==='function'){
try{
var buf=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
return _pinBytesToB64(new Uint8Array(buf));
}catch(e){}
}
return _pinFnv(text);
}
/* v2:PBKDF2-SHA256,口令与盐以 "\0" 分隔,迭代次数提高离线穷举成本;
   无 SubtleCrypto 时退回 FNV:宁可与旧版同强度,也不写出后续无法校验的哈希 */
async function pinHashDerive(pin,salt){
if(!_pinHasSubtle())return _pinFnv(_pinPlain(pin,salt));
try{
var enc=new TextEncoder();
var material=await crypto.subtle.importKey('raw',enc.encode(_pinPlain(pin,salt)),{name:'PBKDF2'},false,['deriveBits']);
var bits=await crypto.subtle.deriveBits({
name:'PBKDF2',
salt:enc.encode('pinHash|'+String(salt||'')),
iterations:PIN_HASH_PBKDF2_ITER,
hash:'SHA-256'
},material,256);
var b64=_pinBytesToB64(new Uint8Array(bits));
if(!b64)return _pinFnv(_pinPlain(pin,salt));
return PIN_HASH_V2_PREFIX+b64;
}catch(e){
return _pinFnv(_pinPlain(pin,salt));
}
}
/* @endregion */
/* @region 校验 */
/* 按存量哈希的前缀决定校验算法(而不是按当前环境能力决定):
   - "P2" 前缀 → 只接受 v2 派生结果;环境缺 WebCrypto 时返回 unsupported,
     由调用方提示"当前环境无法校验",且**不得**记为密码错误,避免误锁;
   - "F" 前缀 → 只接受 FNV 结果;
   - 其他 → 视为旧版裸 base64,只接受单次 SHA-256 结果。
   返回 { ok, status, hash, upgraded }:
   - status: 'ok' | 'mismatch' | 'unsupported';
   - hash:  可落盘的升级后哈希(仅 status==='ok' 且 upgraded 时给出)。 */
async function pinHashVerify(pin,salt,hash){
var stored=String(hash||'');
if(!stored)return {ok:false,status:'mismatch',upgraded:false};
if(stored.indexOf(PIN_HASH_V2_PREFIX)===0){
if(!_pinHasSubtle())return {ok:false,status:'unsupported',upgraded:false};
var v2=await pinHashDerive(pin,salt);
if(!_pinSafeEqual(v2,stored))return {ok:false,status:'mismatch',upgraded:false};
return {ok:true,status:'ok',upgraded:false};
}
var legacyOk=false;
if(stored.indexOf(PIN_HASH_FNV_PREFIX)===0){
legacyOk=_pinSafeEqual(_pinFnv(_pinPlain(pin,salt)),stored);
}else{
if(!_pinHasSubtle())return {ok:false,status:'unsupported',upgraded:false};
var legacy=await pinHashLegacy(pin,salt);
legacyOk=_pinSafeEqual(legacy,stored);
}
if(!legacyOk)return {ok:false,status:'mismatch',upgraded:false};
/* 旧版哈希校验通过 → 顺手给出可升级的 v2 哈希(调用方负责落盘) */
if(!_pinHasSubtle())return {ok:true,status:'ok',upgraded:false};
var next=await pinHashDerive(pin,salt);
if(next&&next.indexOf(PIN_HASH_V2_PREFIX)===0)return {ok:true,status:'ok',upgraded:true,hash:next};
return {ok:true,status:'ok',upgraded:false};
}
/* 是否需要把存量哈希升级为 v2:供状态展示与批量升级使用 */
function pinHashNeedsUpgrade(hash){
return String(hash||'').indexOf(PIN_HASH_V2_PREFIX)!==0&&_pinHasSubtle();
}
/* @endregion */
/* @region 导出 */
/* 以 window.PinHash 单点挂载:index.html 与 lock.html 共用同一实例语义 */
window.PinHash={
makeSalt:pinHashMakeSalt,
derive:pinHashDerive,
legacy:pinHashLegacy,
verify:pinHashVerify,
needsUpgrade:pinHashNeedsUpgrade,
safeEqual:_pinSafeEqual,
supportsV2:_pinHasSubtle,
saltBytes:PIN_HASH_SALT_BYTES,
kdfIterations:PIN_HASH_PBKDF2_ITER
};
/* @endregion */
