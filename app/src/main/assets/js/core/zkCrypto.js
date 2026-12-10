/*
* @file       js/core/zkCrypto.js
* @description 零知识加密原语层：PBKDF2 密钥派生、AES-GCM 认证加密、vault 双解锁封装（密码/安全问题）、设备密钥、密码包装替换
* @version     1.0.1
*/
'use strict';
/* @region 模块说明 */
/* 背景与目标:
   本项目此前的加密全部依赖写死在代码里的主密钥(crypto.js 的 CRYPTO_MASTER_KEY、
   privacyCrypto.js 的 PRIVACY_MASTER_KEY),经 FNV-1a 派生后做 XXTEA——
   密钥与用户密码无关、无 IV、无认证标签:拿到代码即可解所有数据,密文被篡改
   也无法察觉,"解密成功"更判断不了密码对错。
   本模块是"密码即密钥"零知识体系的最底层原语,提供:
   1) KDF:PBKDF2-HMAC-SHA256,输出原始 32B 密钥字节(不是校验字符串);
   2) AEAD:AES-GCM,随机 12B IV + 128bit tag,解密失败统一报"密码错误/数据损坏";
   3) Vault:一份数据用随机 DEK 加密,DEK 被"密码 KEK"与"安全问题答案 KEK"
      分别包装两份——解开任意一份都能拿到同一个 DEK,即零知识的第二解锁路径;
   4) 设备密钥:无用户密码场景下的本地加密密钥来源(每台设备独立随机)。
   零知识要害:App 与文件都不保存密码本体,也不保存"密码对不对"的标记;
   认证标签就是校验器——密码错则 KEK 错则包装解不开则 tag 校验失败。
   阶段0 探针已确认目标 WebView(Android 14 / Chrome 130)原生支持全套 API。
   实现仍保留运行时能力检测,不支持时抛 ZK_UNSUPPORTED 而非静默降级到弱算法。 */
/* @endregion */
/* @region 常量 */
const ZK_VAULT_ALG='ZK-PBE-V1';
const ZK_KDF_ITER=210000;
const ZK_KDF_HASH='SHA-256';
const ZK_SALT_BYTES=16;
const ZK_IV_BYTES=12;
const ZK_DEK_BYTES=32;
const ZK_ERR_BAD_PASSWORD='ZK_BAD_PASSWORD';
const ZK_ERR_UNSUPPORTED='ZK_UNSUPPORTED';
const ZK_DEVICE_KEY_STORE='yunji.zkdevice';
/* @endregion */
/* @region 编码与错误工具 */
function _zkErr(code,msg){
var e=new Error(msg||code);
e.zkCode=code;
return e;
}
function _zkBytesToB64(arr){
var a=(arr instanceof Uint8Array)?arr:new Uint8Array(arr||[]);
var s='';
for(var i=0;i<a.length;i+=8192){
s+=String.fromCharCode.apply(null,a.subarray(i,Math.min(i+8192,a.length)));
}
try{return btoa(s);}catch(e){return '';}
}
function _zkB64ToBytes(b64){
var s;
try{s=atob(String(b64||''));}catch(e){return new Uint8Array(0);}
var out=new Uint8Array(s.length);
for(var i=0;i<s.length;i++)out[i]=s.charCodeAt(i);
return out;
}
function _zkTextEncode(str){
return new TextEncoder().encode(String(str==null?'':str));
}
function _zkTextDecode(u8){
try{return new TextDecoder().decode(u8);}catch(e){return '';}
}
/* 安全问题答案规范化:trim + 小写 + 去所有空白,按 \u0000 拼接。
   规范化是为了"用户输答案时带空格/大小写差异也能通过",同时不去标点
   (标点可能是答案的一部分);用 \u0000 分隔避免歧义。 */
function _zkNormalizeAnswers(answers){
var list=answers||[];
return list.map(function(a){
return String(a==null?'':a).trim().toLowerCase().replace(/\s+/g,'');
}).join('\u0000');
}
/* @endregion */
/* @region 能力检测与随机源 */
function zkCapable(){
try{
return !!(typeof crypto!=='undefined'&&crypto.subtle&&crypto.subtle.importKey&&
crypto.subtle.deriveBits&&crypto.subtle.encrypt&&crypto.subtle.decrypt&&
typeof TextEncoder==='function'&&typeof crypto.getRandomValues==='function');
}catch(e){return false;}
}
function zkRandom(bytes){
var n=Math.max(1,bytes||16);
var out=new Uint8Array(n);
if(!zkCapable())throw _zkErr(ZK_ERR_UNSUPPORTED);
crypto.getRandomValues(out);
return out;
}
/* @endregion */
/* @region KDF 与 AEAD 原语 */
/* 从口令+盐派生 32B 原始密钥字节(可作 AES-256 密钥)。
   iter 由调用方传入并随 vault 存盘,便于未来平滑上调迭代数而不破坏旧数据。 */
async function zkDeriveBits(passStr,saltB64,iter){
if(!zkCapable())throw _zkErr(ZK_ERR_UNSUPPORTED);
var it=(typeof iter==='number'&&iter>0)?iter:ZK_KDF_ITER;
var material=await crypto.subtle.importKey('raw',_zkTextEncode(passStr),{name:'PBKDF2'},false,['deriveBits']);
var bits=await crypto.subtle.deriveBits(
{name:'PBKDF2',salt:_zkB64ToBytes(saltB64),iterations:it,hash:ZK_KDF_HASH},
material,256);
return new Uint8Array(bits);
}
async function _zkAesKey(rawU8,usages){
return await crypto.subtle.importKey('raw',rawU8,{name:'AES-GCM'},false,usages);
}
/* 认证加密:返回 {iv,ct},均为 base64 字符串。随机 IV 保证相同明文不同密文。 */
async function zkSeal(plainStr,rawKeyU8){
var key=await _zkAesKey(rawKeyU8,['encrypt']);
var iv=zkRandom(ZK_IV_BYTES);
var ct=await crypto.subtle.encrypt({name:'AES-GCM',iv:iv},key,_zkTextEncode(plainStr));
return {iv:_zkBytesToB64(iv),ct:_zkBytesToB64(new Uint8Array(ct))};
}
/* 认证解密:tag/MAC 校验失败统一抛 ZK_ERR_BAD_PASSWORD。
   不区分"密码错"与"数据被篡改"——避免给攻击者提供区分 oracle。 */
async function zkOpen(sealed,rawKeyU8){
try{
var key=await _zkAesKey(rawKeyU8,['decrypt']);
var pt=await crypto.subtle.decrypt(
{name:'AES-GCM',iv:_zkB64ToBytes(sealed&&sealed.iv)},key,_zkB64ToBytes(sealed&&sealed.ct));
return _zkTextDecode(new Uint8Array(pt));
}catch(e){
throw _zkErr(ZK_ERR_BAD_PASSWORD);
}
}
/* @endregion */
/* @region Vault 双解锁封装 */
/* 创建 vault:
   - plainStr:要保护的明文(通常是序列化后的整库 JSON)
   - password:用户密码(可为空字符串=无密码场景,由设备密钥路径另行处理)
   - questions/answers:安全问题文本数组 / 对应答案数组(全部答对才解得出)
   返回对象可直接 JSON 序列化随备份导出。 */
async function zkCreateVault(plainStr,password,questions,answers){
var dek=zkRandom(ZK_DEK_BYTES);
var pSalt=_zkBytesToB64(zkRandom(ZK_SALT_BYTES));
var pBits=await zkDeriveBits(String(password==null?'':password),pSalt,ZK_KDF_ITER);
var wrappedByPassword=await zkSeal(_zkBytesToB64(dek),pBits);
var wrappedByAnswers=null,aSalt=null;
var qs=(questions&&questions.length)?questions.slice():[];
if(answers&&answers.length){
aSalt=_zkBytesToB64(zkRandom(ZK_SALT_BYTES));
var aBits=await zkDeriveBits(_zkNormalizeAnswers(answers),aSalt,ZK_KDF_ITER);
wrappedByAnswers=await zkSeal(_zkBytesToB64(dek),aBits);
}
var data=await zkSeal(plainStr,dek);
return {
alg:ZK_VAULT_ALG,
kdf:{name:'PBKDF2',hash:ZK_KDF_HASH,iter:ZK_KDF_ITER,salt:pSalt},
answerKdf:wrappedByAnswers?{name:'PBKDF2',hash:ZK_KDF_HASH,iter:ZK_KDF_ITER,salt:aSalt}:null,
q:{count:qs.length,questions:qs},
wrapped:{byPassword:wrappedByPassword,byAnswers:wrappedByAnswers},
data:data
};
}
/* 用密码打开 vault:密码错误/数据篡改抛 ZK_ERR_BAD_PASSWORD。 */
async function zkOpenVault(vault,password){
if(!vault||!vault.kdf||!vault.wrapped||!vault.wrapped.byPassword||!vault.data)
throw _zkErr(ZK_ERR_BAD_PASSWORD);
var kd=vault.kdf;
var bits=await zkDeriveBits(String(password==null?'':password),kd.salt,kd.iter);
var dekB64=await zkOpen(vault.wrapped.byPassword,bits);
return await zkOpen(vault.data,_zkB64ToBytes(dekB64));
}
/* 用安全问题答案打开 vault:必须全部答对。 */
async function zkOpenVaultWithAnswers(vault,answers){
if(!vault||!vault.wrapped||!vault.wrapped.byAnswers||!vault.answerKdf)
throw _zkErr(ZK_ERR_BAD_PASSWORD);
var ad=vault.answerKdf;
var bits=await zkDeriveBits(_zkNormalizeAnswers(answers),ad.salt,ad.iter);
var dekB64=await zkOpen(vault.wrapped.byAnswers,bits);
return await zkOpen(vault.data,_zkB64ToBytes(dekB64));
}
/* 已解开明文后重设密码:用新密码/新安全问题重建 vault(DEK 重新随机,旧包装作废)。
   忘记密码场景:openVaultWithAnswers 拿到明文后调用本函数即完成重设。 */
async function zkRewrapVault(plainStr,newPassword,newQuestions,newAnswers){
return await zkCreateVault(plainStr,newPassword,newQuestions,newAnswers);
}
/* 只替换 vault 的"密码包装",保留安全问题包装与 data 原样。
   场景:用户记得旧密码的常规改密码——此时拿不到安全问题答案明文,
   无法重建 byAnswers;但 DEK 不变,故只换 byPassword 即可:
   新密码能解开、旧密码失效,而答案包装仍可解开同一份 DEK(忘记密码路径不受影响)。
   oldPassword 错误或数据被篡改时抛 ZK_ERR_BAD_PASSWORD。 */
async function zkSwapPassword(vault,oldPassword,newPassword){
if(!vault||!vault.kdf||!vault.wrapped||!vault.wrapped.byPassword)
throw _zkErr(ZK_ERR_BAD_PASSWORD);
var oldBits=await zkDeriveBits(String(oldPassword==null?'':oldPassword),vault.kdf.salt,vault.kdf.iter);
var dekB64=await zkOpen(vault.wrapped.byPassword,oldBits); /* 用旧密码解出 DEK */
var newSalt=_zkBytesToB64(zkRandom(ZK_SALT_BYTES));
var newBits=await zkDeriveBits(String(newPassword==null?'':newPassword),newSalt,ZK_KDF_ITER);
var newWrap=await zkSeal(dekB64,newBits); /* 用新密码重新包装同一个 DEK */
return {
alg:vault.alg,
kdf:{name:'PBKDF2',hash:ZK_KDF_HASH,iter:ZK_KDF_ITER,salt:newSalt},
answerKdf:vault.answerKdf,
q:vault.q,
wrapped:{byPassword:newWrap,byAnswers:vault.wrapped.byAnswers},
data:vault.data
};
}
/* @endregion */
/* @region 设备密钥（无密码场景） */
/* 无用户密码时本地加密的密钥来源:每台设备独立随机 32B,避免"代码泄露=全量泄露"。
   阶段1 先用 localStorage 版本化容器落地;阶段3 接入本地存储时可替换为原生
   keystore 句柄(若 webapp 桥接提供)。注意:同源脚本仍可读该密钥,Web 环境
   无硬件级保护——这是已如实记录在方案第七节的边界。 */
function zkGetDeviceKey(){
try{
var raw=localStorage.getItem(ZK_DEVICE_KEY_STORE);
if(raw){
var o=JSON.parse(raw);
if(o&&o.alg==='raw'&&o.k){
var k=_zkB64ToBytes(o.k);
if(k.length===ZK_DEK_BYTES)return k;
}
}
}catch(e){}
var key=zkRandom(ZK_DEK_BYTES);
try{
localStorage.setItem(ZK_DEVICE_KEY_STORE,JSON.stringify({alg:'raw',k:_zkBytesToB64(key)}));
}catch(e){}
return key;
}
/* @endregion */
/* @region 导出 */
var ZKCrypto={
capability:zkCapable,
random:zkRandom,
deriveBits:zkDeriveBits,
seal:zkSeal,
open:zkOpen,
createVault:zkCreateVault,
openVault:zkOpenVault,
openVaultWithAnswers:zkOpenVaultWithAnswers,
rewrapVault:zkRewrapVault,
swapPassword:zkSwapPassword,
deviceKey:zkGetDeviceKey,
normalizeAnswers:_zkNormalizeAnswers,
bytesToB64:_zkBytesToB64,
b64ToBytes:_zkB64ToBytes,
ERR_BAD_PASSWORD:ZK_ERR_BAD_PASSWORD,
ERR_UNSUPPORTED:ZK_ERR_UNSUPPORTED,
ALG:ZK_VAULT_ALG,
ITER:ZK_KDF_ITER
};
/* @endregion */
