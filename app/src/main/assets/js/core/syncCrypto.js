/*
* @file       js/core/syncCrypto.js
* @description 同步认证加密原语：纯 JS SHA-256 / HMAC-SHA256，为同步存储接口提供可校验的加密
* @version     1.0.0
*/
'use strict';
/* @region 模块说明 */
/* 存在理由:
   项目里两个存储层的接口性质不同——
   - kvDB(IndexedDB) 天然异步,可以用 WebCrypto 的 AES-GCM 做认证加密;
   - store(localStorage) 是同步接口,被状态层在加载期同步调用 80 处,
     无法塞进 crypto.subtle(全异步)。
   而现有同步链路只有 XXTEA,没有 IV、没有 MAC,"解密成功"判断不了
   密码对错,也判断不了密文是否被篡改(随机数据约 1/4 概率通过长度检查)。
   本模块提供纯 JS 的 SHA-256 与 HMAC-SHA256,让同步链路也能做
   encrypt-then-MAC 认证加密,达到与异步链路同等的数据完整性保障。
   性能边界:纯 JS 实现比原生慢一到两个数量级,但 store 只承载配置类
   小数据(settings/ui/history/noteColors,通常几 KB 到几十 KB),
   笔记正文走 kvDB 的原生 AES-GCM,不受本模块性能约束。 */
/* @endregion */
/* @region SHA-256 常量表 */
/* FIPS 180-4 规定的 64 个 32 位轮常量与 8 个初始哈希值 */
const SC_K=[0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
const SC_H0=[0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];
/* @endregion */
/* @region 32 位无符号运算辅助 */
/* JS 的位运算结果是有符号 32 位,所有中间量都要显式 >>>0 归一,
   否则高位移位会带符号扩展,导致哈希结果错误 */
function _scRotr(x,n){return ((x>>>n)|(x<<(32-n)))>>>0;}
function _scAdd(){
var s=0;
for(var i=0;i<arguments.length;i++)s=(s+(arguments[i]>>>0))>>>0;
return s;
}
/* @endregion */
/* @region SHA-256 核心 */
/* 输入 Uint8Array,输出 32 字节 Uint8Array。
   消息填充遵循 FIPS 180-4:补 0x80,补零到 56 mod 64,末尾 8 字节大端写比特长度 */
function scSha256Bytes(bytes){
var len=bytes.length;
var bitLenHi=Math.floor(len/536870912); /* len*8 的高 32 位:len>>29 */
var bitLenLo=(len<<3)>>>0;
var padLen=((len+8)>>6)+1;
var total=padLen<<6;
var m=new Uint8Array(total);
m.set(bytes);
m[len]=0x80;
/* 末尾 8 字节:64 位大端比特长度 */
m[total-8]=(bitLenHi>>>24)&0xFF;
m[total-7]=(bitLenHi>>>16)&0xFF;
m[total-6]=(bitLenHi>>>8)&0xFF;
m[total-5]=bitLenHi&0xFF;
m[total-4]=(bitLenLo>>>24)&0xFF;
m[total-3]=(bitLenLo>>>16)&0xFF;
m[total-2]=(bitLenLo>>>8)&0xFF;
m[total-1]=bitLenLo&0xFF;
var H=SC_H0.slice();
var W=new Uint32Array(64);
for(var off=0;off<total;off+=64){
for(var i=0;i<16;i++){
var j=off+(i<<2);
W[i]=((m[j]<<24)|(m[j+1]<<16)|(m[j+2]<<8)|m[j+3])>>>0;
}
for(var t=16;t<64;t++){
var w15=W[t-15],w2=W[t-2];
var s0=(_scRotr(w15,7)^_scRotr(w15,18)^(w15>>>3))>>>0;
var s1=(_scRotr(w2,17)^_scRotr(w2,19)^(w2>>>10))>>>0;
W[t]=_scAdd(W[t-16],s0,W[t-7],s1);
}
var a=H[0],b=H[1],c=H[2],d=H[3],e=H[4],f=H[5],g=H[6],h=H[7];
for(var r=0;r<64;r++){
var S1=(_scRotr(e,6)^_scRotr(e,11)^_scRotr(e,25))>>>0;
var ch=((e&f)^((~e)&g))>>>0;
var t1=_scAdd(h,S1,ch,SC_K[r],W[r]);
var S0=(_scRotr(a,2)^_scRotr(a,13)^_scRotr(a,22))>>>0;
var maj=((a&b)^(a&c)^(b&c))>>>0;
var t2=_scAdd(S0,maj);
h=g;g=f;f=e;e=_scAdd(d,t1);
d=c;c=b;b=a;a=_scAdd(t1,t2);
}
H[0]=_scAdd(H[0],a);H[1]=_scAdd(H[1],b);H[2]=_scAdd(H[2],c);H[3]=_scAdd(H[3],d);
H[4]=_scAdd(H[4],e);H[5]=_scAdd(H[5],f);H[6]=_scAdd(H[6],g);H[7]=_scAdd(H[7],h);
}
var out=new Uint8Array(32);
for(var k=0;k<8;k++){
out[k<<2]=(H[k]>>>24)&0xFF;
out[(k<<2)+1]=(H[k]>>>16)&0xFF;
out[(k<<2)+2]=(H[k]>>>8)&0xFF;
out[(k<<2)+3]=H[k]&0xFF;
}
return out;
}
/* @endregion */
/* @region HMAC-SHA256 */
/* 按 RFC 2104:key 长于块长(64B)时先哈希;ipad=0x36、opad=0x5c 异或填充 */
function scHmacSha256(keyBytes,msgBytes){
var key=keyBytes;
if(key.length>64)key=scSha256Bytes(key);
var ipad=new Uint8Array(64);
var opad=new Uint8Array(64);
for(var i=0;i<64;i++){
var kb=i<key.length?key[i]:0;
ipad[i]=kb^0x36;
opad[i]=kb^0x5c;
}
var inner=new Uint8Array(64+msgBytes.length);
inner.set(ipad);inner.set(msgBytes,64);
var innerHash=scSha256Bytes(inner);
var outer=new Uint8Array(64+32);
outer.set(opad);outer.set(innerHash,64);
return scSha256Bytes(outer);
}
/* @endregion */
/* @region 恒定时间比较 */
/* 逐字节累积差异,不在发现第一处不同时提前返回,避免时序侧信道 */
function scSafeEqual(a,b){
if(!a||!b||a.length!==b.length)return false;
var diff=0;
for(var i=0;i<a.length;i++)diff|=(a[i]^b[i]);
return diff===0;
}
/* @endregion */
/* @region 字节与 Base64 互转 */
/* 同步链路要在 localStorage 里存字符串,需要不依赖外部工具的稳定编解码 */
function scBytesToB64(bytes){
var bin='';
var chunk=0x8000;
for(var i=0;i<bytes.length;i+=chunk){
bin+=String.fromCharCode.apply(null,bytes.subarray(i,Math.min(i+chunk,bytes.length)));
}
return btoa(bin);
}
function scB64ToBytes(b64){
if(!b64||typeof b64!=='string')return null;
var bin;
try{bin=atob(b64);}catch(e){return null;}
var out=new Uint8Array(bin.length);
for(var i=0;i<bin.length;i++)out[i]=bin.charCodeAt(i);
return out;
}
/* @endregion */
/* @region 导出 */
var SyncCrypto={
sha256:scSha256Bytes,
hmac:scHmacSha256,
safeEqual:scSafeEqual,
bytesToB64:scBytesToB64,
b64ToBytes:scB64ToBytes
};
/* @endregion */
