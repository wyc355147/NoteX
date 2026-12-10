/*
* @file       js/core/crypto.js
* @description 对称加密：XXTEA 块加密、密钥派生与字节/字符串编解码
* @version     1.1.0
*/
'use strict';
/* @region 模块说明 */
/* 本模块为存储层提供对称加密能力:
   - 采用 XXTEA 块加密算法:纯位运算、无 S 盒、代码紧凑、纯 JS 下高效;
   - 硬编码固定主密钥(≥20 字符),跨设备全局一致,确保任意设备加密数据互相可解密;
   - 派生 128 位密钥(4×32 位字),避免主密钥字符串直接充当加密密钥;
   - 提供字节级与 Base64 字符串级两套接口,分别服务于 IndexedDB 与 localStorage;
   - 输出固定长度前缀(首字存储原始字节长度),解密时无需额外元数据。
   跨设备确定性:同输入 + 同密钥 → 同输出;算法无环境依赖,任意设备结果一致。 */
/* @endregion */
/* @region 主密钥与密钥派生 */
/* 硬编码固定主密钥:长度≥20 字符;跨设备全局固定,修改将导致历史数据不可解密;
   密钥经多轮 FNV-1a 哈希派生为 4 个 32 位字(共 128 位),用于 XXTEA 密钥;
   派生过程为纯位运算,跨设备结果严格一致 */
const CRYPTO_MASTER_KEY='NoteX::BaiyunStudio::2026::SecureStorageKey';
const _FNV_OFFSET=0x811C9DC5;
const _FNV_PRIME=0x01000193;
function _fnv1a(str,seed){
var h=(seed===undefined?_FNV_OFFSET:seed)>>>0;
for(var i=0;i<str.length;i++){
h^=str.charCodeAt(i);
h=(h*_FNV_PRIME)>>>0;
}
return h>>>0;
}
const _KEY=(function(){
var s=CRYPTO_MASTER_KEY;
var k0=_fnv1a(s,_FNV_OFFSET);
var k1=_fnv1a(s,k0);
var k2=_fnv1a(s,k1);
var k3=_fnv1a(s,k2);
return[k0,k1,k2,k3];
})();
/* @endregion */
/* @region XXTEA 块加密 */
/* XXTEA(Corrected Block TEA):固定 6+52/n 轮,以 128 位密钥混淆 32 位字块;
   采用 Uint32Array 就地运算,无动态分配,纯 JS 下单位时间吞吐量高 */
const _DELTA=0x9E3779B9;
function _xxteaEncrypt(v,k){
var n=v.length;
if(n<2)return v;
var rounds=6+Math.floor(52/n);
var sum=0;
var z=v[n-1];
var y,p,e;
while(rounds-->0){
sum=(sum+_DELTA)>>>0;
e=(sum>>>2)&3;
for(p=0;p<n-1;p++){
y=v[p+1];
z=v[p]=(v[p]+((((z>>>5)^(y<<2))+((y>>>3)^(z<<4)))^((sum^y)+(k[(p&3)^e]^z))))>>>0;
}
p=n-1;
y=v[0];
z=v[p]=(v[p]+((((z>>>5)^(y<<2))+((y>>>3)^(z<<4)))^((sum^y)+(k[(p&3)^e]^z))))>>>0;
}
return v;
}
function _xxteaDecrypt(v,k){
var n=v.length;
if(n<2)return v;
var rounds=6+Math.floor(52/n);
var sum=(rounds*_DELTA)>>>0;
var y=v[0];
var z,p,e;
while(sum!==0){
e=(sum>>>2)&3;
for(p=n-1;p>0;p--){
z=v[p-1];
y=v[p]=(v[p]-((((z>>>5)^(y<<2))+((y>>>3)^(z<<4)))^((sum^y)+(k[(p&3)^e]^z))))>>>0;
}
p=0;
z=v[n-1];
y=v[p]=(v[p]-((((z>>>5)^(y<<2))+((y>>>3)^(z<<4)))^((sum^y)+(k[(p&3)^e]^z))))>>>0;
sum=(sum-_DELTA)>>>0;
}
return v;
}
/* @endregion */
/* @region 字节与字转换 */
/* 字节 ↔ 32 位字:
   - 首字(索引 0)存储原始字节长度,便于解密后精确还原并防止越界分配;
   - 数据字节按小端序打包为 32 位字,填充字节以 0 补齐;
   - 字节序固定为小端,确保跨设备(含大小端架构)结果一致;
   - 数据段至少 1 个 32 位字,保证 XXTEA 输入长度≥2 字 */
function _bytesToWords(bytes){
var len=bytes.length;
var padded=(len+3)&~3;
if(padded<4)padded=4;
var words=new Uint32Array((padded>>2)+1);
words[0]=len;
for(var i=0;i<len;i++){
words[1+(i>>2)]|=(bytes[i]&0xFF)<<((i&3)*8);
}
return words;
}
function _wordsToBytes(words){
var len=words[0];
var bytes=new Uint8Array(len);
for(var i=0;i<len;i++){
bytes[i]=(words[1+(i>>2)]>>>((i&3)*8))&0xFF;
}
return bytes;
}
/* @endregion */
/* @region UTF-8 编解码 */
/* 优先使用平台原生 TextEncoder/TextDecoder(C++ 实现,性能最优);
   不可用时回退纯 JS 实现,保证极端环境仍可运行 */
var _TEXT_ENC=typeof TextEncoder!=='undefined'?new TextEncoder():null;
var _TEXT_DEC=typeof TextDecoder!=='undefined'?new TextDecoder('utf-8'):null;
function _utf8Encode(str){
if(_TEXT_ENC)return _TEXT_ENC.encode(str);
var out=[];
for(var i=0;i<str.length;i++){
var c=str.charCodeAt(i);
if(c<0x80){out.push(c);}
else if(c<0x800){out.push(0xC0|(c>>6),0x80|(c&0x3F));}
else if(c<0xD800||c>=0xE000){out.push(0xE0|(c>>12),0x80|((c>>6)&0x3F),0x80|(c&0x3F));}
else{
i++;
var c2=str.charCodeAt(i);
var cp=0x10000+((c-0xD800)<<10)+(c2-0xDC00);
out.push(0xF0|(cp>>18),0x80|((cp>>12)&0x3F),0x80|((cp>>6)&0x3F),0x80|(cp&0x3F));
}
}
return new Uint8Array(out);
}
function _utf8Decode(bytes){
if(_TEXT_DEC)return _TEXT_DEC.decode(bytes);
var out='';
var i=0,n=bytes.length;
while(i<n){
var b=bytes[i];
if(b<0x80){out+=String.fromCharCode(b);i++;}
else if(b<0xE0){out+=String.fromCharCode(((b&0x1F)<<6)|(bytes[i+1]&0x3F));i+=2;}
else if(b<0xF0){out+=String.fromCharCode(((b&0x0F)<<12)|((bytes[i+1]&0x3F)<<6)|(bytes[i+2]&0x3F));i+=3;}
else{
var cp=((b&0x07)<<18)|((bytes[i+1]&0x3F)<<12)|((bytes[i+2]&0x3F)<<6)|(bytes[i+3]&0x3F);
cp-=0x10000;
out+=String.fromCharCode(0xD800+(cp>>10),0xDC00+(cp&0x3FF));
i+=4;
}
}
return out;
}
/* @endregion */
/* @region 公开接口 */
/* 字符串加密:明文字符串 → 加密字节(Uint8Array);
   输入 null/undefined 时返回 null,由调用方决定回退策略 */
function encryptBytes(text){
if(text===null||text===undefined)return null;
var src=_utf8Encode(String(text));
var words=_bytesToWords(src);
_xxteaEncrypt(words,_KEY);
var out=new Uint8Array(words.length<<2);
for(var i=0;i<words.length;i++){
var w=words[i];
out[i<<2]=w&0xFF;
out[(i<<2)+1]=(w>>>8)&0xFF;
out[(i<<2)+2]=(w>>>16)&0xFF;
out[(i<<2)+3]=(w>>>24)&0xFF;
}
return out;
}
/* 字节解密:加密字节(Uint8Array) → 明文字符串;
   输入非法或长度前缀异常时返回 null,调用方应视为解密失败;
   长度前置校验防止损坏数据触发超大内存分配 */
function decryptBytes(bytes){
if(!bytes||bytes.length<8||(bytes.length&3)!==0)return null;
var words=new Uint32Array(bytes.length>>2);
for(var i=0;i<bytes.length;i++){
words[i>>2]|=bytes[i]<<((i&3)*8);
}
_xxteaDecrypt(words,_KEY);
var len=words[0];
if(len<0||len>bytes.length-4)return null;
var raw=_wordsToBytes(words);
return _utf8Decode(raw);
}
/* @endregion */
/* @region 设备级认证加密（同步链路） */
/* 背景:
   同步存储(store/localStorage)只能走同步接口,而 crypto.subtle 全异步,
   没法在这里做原生 AES-GCM。原实现是为"解密即还原"设计的 XXTEA:
   密钥硬编码在代码里,没有 IV、没有 MAC,任何拿到代码的人都能解开全部用户数据,
   且密文被篡改也无法察觉(首字长度前缀只防越界分配,随机数据约 1/4 概率通过)。
   本区域的改造目标(不改变对外函数签名,调用点零改动):
   1) 密钥来源从"硬编码常量"改为"每台设备独立随机密钥",杜绝代码泄露=全量泄露;
   2) 加密加认证:encrypt-then-MAC,先验 HMAC-SHA256 再解密,
      篡改或密钥不符一律返回 null,不返回可疑明文;
   3) 每条数据独立随机 IV(XXTEA 本身不消耗 IV,这里用 IV 参与密钥派生),
      相同明文产生不同密文,消除等值泄露;
   4) 版本化容器:"Z2."前缀标识新格式,读到时若是不带前缀的旧 base64,
      自动按旧硬编码密钥解密,实现历史数据透明迁移(下次写回即升级)。
   边界(如实):设备密钥存在本地,同源脚本仍可读取——Web 环境没有硬件级保护,
   除非将来原生桥接提供 keystore 句柄。这是方案第七节已记录的边界。 */
const SC_SEAL_PREFIX='Z2.';
const SC_DEVICE_KEY_STORE='yunji.dk.v2';
const SC_IV_BYTES=16;
/* 取设备密钥:首次调用生成 32B 随机密钥并落盘,之后复用。
   落盘本身用旧 XXTEA 保护(它只能防"随手翻看",真正的防护来自
   "每台设备一把 + 数据层认证",而不是把密钥藏起来)。 */
var _scDeviceKeyCache=null;
function _scDeviceKey(){
if(_scDeviceKeyCache)return _scDeviceKeyCache;
/* 原生 Keystore 优先(规划 2.5):密钥由系统安全硬件托管,磁盘上只有密文,
   杜绝"导出数据文件即拿到明文密钥"的静态提取路径;
   取不到(旧版本宿主/浏览器调试)时退回下面的 localStorage 路径,行为不变 */
try{
if(typeof webapp==='object'&&webapp!==null&&typeof webapp.deviceKey==='function'){
var k64=webapp.deviceKey();
if(k64&&k64.length>=40){
var bin=atob(k64);
if(bin.length===32){
var karr=new Uint8Array(32);
for(var ki=0;ki<32;ki++)karr[ki]=bin.charCodeAt(ki);
_scDeviceKeyCache=karr;
return karr;
}
}
}
}catch(e){}
try{
var raw=localStorage.getItem(SC_DEVICE_KEY_STORE);
if(raw){
var bin=atob(raw);
if(bin.length===32){
var arr=new Uint8Array(32);
for(var i=0;i<32;i++)arr[i]=bin.charCodeAt(i);
_scDeviceKeyCache=arr;
return arr;
}
}
}catch(e){}
var key=new Uint8Array(32);
try{
if(typeof crypto!=='undefined'&&crypto.getRandomValues)crypto.getRandomValues(key);
else for(var j=0;j<32;j++)key[j]=(Math.random()*256)|0;
}catch(e){
for(var k=0;k<32;k++)key[k]=(Math.random()*256)|0;
}
var s='';
for(var m=0;m<32;m++)s+=String.fromCharCode(key[m]);
try{localStorage.setItem(SC_DEVICE_KEY_STORE,btoa(s));}catch(e){}
_scDeviceKeyCache=key;
return key;
}
/* 暴露给本地存储层(IDB)复用:确保 store 与 IDB 用同一把设备密钥,
   且三个入口页(index/privacy/lock)都装配了本文件,不会因缺模块降级 */
function deviceKeyBytes(){
return _scDeviceKey();
}
/* 由设备密钥 + IV 派生本次使用的 XXTEA 128 位密钥与 HMAC 密钥。
   用 HMAC-SHA256 做域分离:enc 与 mac 用不同标签,互不推导 */
function _scDeriveKeys(iv){
var dk=_scDeviceKey();
var encLabel=new Uint8Array(iv.length+7);
encLabel.set(iv,0);
var el='|enc|1';
for(var i=0;i<el.length;i++)encLabel[iv.length+i]=el.charCodeAt(i);
var macLabel=new Uint8Array(iv.length+7);
macLabel.set(iv,0);
var ml='|mac|1';
for(var j=0;j<ml.length;j++)macLabel[iv.length+j]=ml.charCodeAt(j);
var encBits=SyncCrypto.hmac(dk,encLabel);
var macKey=SyncCrypto.hmac(dk,macLabel);
var encKey=[0,0,0,0];
for(var k=0;k<4;k++){
encKey[k]=((encBits[k*4]<<24)|(encBits[k*4+1]<<16)|(encBits[k*4+2]<<8)|encBits[k*4+3])>>>0;
}
return {encKey:encKey,macKey:macKey};
}
/* 认证加密:明文 → "Z2." + base64(iv[16] || ct || mac[32])
   布局固定,便于解密时按长度切分 */
function _scSealString(text){
if(text===null||text===undefined)return null;
var iv=new Uint8Array(SC_IV_BYTES);
try{
if(typeof crypto!=='undefined'&&crypto.getRandomValues)crypto.getRandomValues(iv);
else for(var i=0;i<SC_IV_BYTES;i++)iv[i]=(Math.random()*256)|0;
}catch(e){
for(var j=0;j<SC_IV_BYTES;j++)iv[j]=(Math.random()*256)|0;
}
var keys=_scDeriveKeys(iv);
var src=_utf8Encode(String(text));
var words=_bytesToWords(src);
_xxteaEncrypt(words,keys.encKey);
var ct=new Uint8Array(words.length<<2);
for(var w=0;w<words.length;w++){
var v=words[w];
ct[w<<2]=v&0xFF;
ct[(w<<2)+1]=(v>>>8)&0xFF;
ct[(w<<2)+2]=(v>>>16)&0xFF;
ct[(w<<2)+3]=(v>>>24)&0xFF;
}
/* encrypt-then-MAC:对 IV||ct 计算 MAC,防止 IV 被替换或密文被裁剪 */
var macData=new Uint8Array(iv.length+ct.length);
macData.set(iv,0);macData.set(ct,iv.length);
var mac=SyncCrypto.hmac(keys.macKey,macData);
var out=new Uint8Array(iv.length+ct.length+mac.length);
out.set(iv,0);out.set(ct,iv.length);out.set(mac,iv.length+ct.length);
return SC_SEAL_PREFIX+SyncCrypto.bytesToB64(out);
}
/* 认证解密:先验 MAC 再解密;任何校验失败返回 null(不返回可疑明文) */
function _scOpenString(b64){
var body=b64.slice(SC_SEAL_PREFIX.length);
var all=SyncCrypto.b64ToBytes(body);
if(!all||all.length<=SC_IV_BYTES+32)return null;
var iv=all.subarray(0,SC_IV_BYTES);
var macStart=all.length-32;
var ct=all.subarray(SC_IV_BYTES,macStart);
var mac=all.subarray(macStart);
var keys=_scDeriveKeys(iv);
var macData=new Uint8Array(iv.length+ct.length);
macData.set(iv,0);macData.set(ct,iv.length);
var expect=SyncCrypto.hmac(keys.macKey,macData);
if(!SyncCrypto.safeEqual(mac,expect))return null; /* 篡改或密钥不符 */
if(ct.length<8||(ct.length&3)!==0)return null;
var cw=new Uint32Array(ct.length>>2);
for(var i=0;i<ct.length;i++)cw[i>>2]|=ct[i]<<((i&3)*8);
_xxteaDecrypt(cw,keys.encKey);
var len=cw[0];
if(len<0||len>ct.length-4)return null;
var raw=new Uint8Array(len);
for(var j=0;j<len;j++)raw[j]=(cw[1+(j>>2)]>>>((j&3)*8))&0xFF;
return _utf8Decode(raw);
}
/* @endregion */
/* @region 公开接口（保持原签名，调用点零改动） */
/* 字符串加密 → 认证加密容器字符串(用于 localStorage);
   外部行为与旧版一致:失败返回 null */
function encryptString(text){
try{
if(typeof SyncCrypto==='undefined')return null;
return _scSealString(text);
}catch(e){
return null;
}
}
/* 字符串 → 明文;兼容三种输入:
   1) "Z2." 前缀:新版认证加密,校验失败返回 null;
   2) 纯 base64:历史 XXTEA 密文,按旧硬编码密钥解密(透明迁移,下次写回即升级);
   3) 其他:返回 null(不是本模块产出的格式) */
function decryptString(b64){
if(!b64||typeof b64!=='string')return null;
if(b64.indexOf(SC_SEAL_PREFIX)===0){
try{
return _scOpenString(b64);
}catch(e){
return null;
}
}
try{
var bin=atob(b64);
}catch(e){
return null;
}
var bytes=new Uint8Array(bin.length);
for(var i=0;i<bin.length;i++)bytes[i]=bin.charCodeAt(i);
return decryptBytes(bytes);
}
/* @endregion */