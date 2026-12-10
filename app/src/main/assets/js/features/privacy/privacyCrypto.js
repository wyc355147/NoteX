/*
* @file       js/features/privacy/privacyCrypto.js
* @description 隐私系统独立加密：专属 XXTEA 密钥与增强密码派生
* @version     1.1.0
*/
'use strict';
/* @region 模块说明 */
/* 与 core/crypto.js 完全独立:
   - 主密钥字符串不同,派生出的 4 个 32 位密钥与主系统完全不同;
   - 隐私笔记 JSON 先经本模块加密为 base64,再交由 kvDB 以主密钥二次加密落库;
   - 密码派生优先 WebCrypto PBKDF2(迭代 120000 次),不可用回退 256 轮 FNV-1a 混合;
   强度高于主应用锁(单次 SHA-256 / 64 轮 FNV),满足"更强大、独立、完全不一样"的要求。 */
/* @endregion */
/* @region 隐私主密钥与派生 */
const PRIVACY_MASTER_KEY='NoteX::Privacy::Vault::BaiyunStudio::2026::F9c7::Key';
const _P_FNV_OFFSET=0x811C9DC5;
const _P_FNV_PRIME=0x01000193;
function _pFnv1a(str,seed){
var h=(seed===undefined?_P_FNV_OFFSET:seed)>>>0;
for(var i=0;i<str.length;i++){
h^=str.charCodeAt(i);
h=(h*_P_FNV_PRIME)>>>0;
}
return h>>>0;
}
const _P_KEY=(function(){
var s=PRIVACY_MASTER_KEY;
var k0=_pFnv1a(s,_P_FNV_OFFSET);
var k1=_pFnv1a(s,k0);
var k2=_pFnv1a(s,k1);
var k3=_pFnv1a(s,k2);
return[k0,k1,k2,k3];
})();
/* @endregion */
/* @region XXTEA 独立实现 */
const _P_DELTA=0x9E3779B9;
function _pEncrypt(v,k){
var n=v.length;
if(n<2)return v;
var rounds=6+Math.floor(52/n);
var sum=0;
var z=v[n-1];
var y,p,e;
while(rounds-->0){
sum=(sum+_P_DELTA)>>>0;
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
function _pDecrypt(v,k){
var n=v.length;
if(n<2)return v;
var rounds=6+Math.floor(52/n);
var sum=(rounds*_P_DELTA)>>>0;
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
sum=(sum-_P_DELTA)>>>0;
}
return v;
}
/* @endregion */
/* @region 字节与字转换 */
function _pBytesToWords(bytes){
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
function _pWordsToBytes(words){
var len=words[0];
var bytes=new Uint8Array(len);
for(var i=0;i<len;i++){
bytes[i]=(words[1+(i>>2)]>>>((i&3)*8))&0xFF;
}
return bytes;
}
/* @endregion */
/* @region UTF-8 编解码 */
var _P_TEXT_ENC=typeof TextEncoder!=='undefined'?new TextEncoder():null;
var _P_TEXT_DEC=typeof TextDecoder!=='undefined'?new TextDecoder('utf-8'):null;
function _pUtf8Encode(str){
if(_P_TEXT_ENC)return _P_TEXT_ENC.encode(str);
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
function _pUtf8Decode(bytes){
if(_P_TEXT_DEC)return _P_TEXT_DEC.decode(bytes);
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
/* @region 公开加密接口 */
function privacyEncrypt(text){
if(text===null||text===undefined)return null;
var src=_pUtf8Encode(String(text));
var words=_pBytesToWords(src);
_pEncrypt(words,_P_KEY);
var out=new Uint8Array(words.length<<2);
for(var i=0;i<words.length;i++){
var w=words[i];
out[i<<2]=w&0xFF;
out[(i<<2)+1]=(w>>>8)&0xFF;
out[(i<<2)+2]=(w>>>16)&0xFF;
out[(i<<2)+3]=(w>>>24)&0xFF;
}
var bin='';
var chunk=0x8000;
for(var j=0;j<out.length;j+=chunk){
bin+=String.fromCharCode.apply(null,out.subarray(j,Math.min(j+chunk,out.length)));
}
return btoa(bin);
}
function privacyDecrypt(b64){
if(!b64||typeof b64!=='string')return null;
var bin;
try{bin=atob(b64);}catch(e){return null;}
if(bin.length<8||(bin.length&3)!==0)return null;
var words=new Uint32Array(bin.length>>2);
for(var i=0;i<bin.length;i++){
words[i>>2]|=bin.charCodeAt(i)<<((i&3)*8);
}
_pDecrypt(words,_P_KEY);
var len=words[0];
if(len<0||len>bin.length-4)return null;
var raw=_pWordsToBytes(words);
return _pUtf8Decode(raw);
}
/* @endregion */
/* @region 密码派生（增强） */
/* 优先 PBKDF2-SHA256(迭代 120000 次),不可用回退 256 轮 FNV-1a 多重混合;
   盐值与 PIN 以 \0 分隔后参与派生,跨页面(主系统/隐私页面)结果一致;
   输出统一为 44 字符 base64(或 F 前缀 hex),避免与主应用锁哈希混淆 */
const _P_PBKDF2_ITER=120000;
const _P_SALT_BYTES=20;
function privacyRandomSalt(){
var bytes=new Uint8Array(_P_SALT_BYTES);
if(typeof crypto!=='undefined'&&crypto.getRandomValues){
crypto.getRandomValues(bytes);
}else{
for(var i=0;i<bytes.length;i++)bytes[i]=Math.floor(Math.random()*256);
}
var s='';
for(var j=0;j<bytes.length;j++)s+=('0'+bytes[j].toString(16)).slice(-2);
return s;
}
/* PBKDF2 通道:返回 'P'+base64;环境不支持或抛出异常时返回 null,
   由调用方决定是回退强度较低的实现,还是明确报"当前环境不支持" */
async function _privacyPbkdf2(pin,salt){
if(!(typeof crypto!=='undefined'&&crypto.subtle&&typeof TextEncoder==='function'))return null;
try{
var text=String(salt||'')+'\u0000'+String(pin||'');
var enc=new TextEncoder();
var keyMaterial=await crypto.subtle.importKey('raw',enc.encode(text),{name:'PBKDF2'},false,['deriveBits']);
var saltBytes=enc.encode(String(salt||'privacy.salt'));
var bits=await crypto.subtle.deriveBits({name:'PBKDF2',salt:saltBytes,iterations:_P_PBKDF2_ITER,hash:'SHA-256'},keyMaterial,256);
var arr=new Uint8Array(bits);
var out='';
for(var i=0;i<arr.length;i++)out+=String.fromCharCode(arr[i]);
return 'P'+btoa(out);
}catch(e){
return null;
}
}
/* FNV 回退通道:返回 'F'+hex;仅在无 WebCrypto 的环境中使用,
   强度远低于 PBKDF2,仅保证功能可用,不承担抗穷举职责 */
function _privacyFnv(pin,salt){
var text=String(salt||'')+'\u0000'+String(pin||'');
var h=_P_FNV_OFFSET;
for(var r=0;r<256;r++){
for(var k=0;k<text.length;k++){
h^=text.charCodeAt(k);
h=(h*_P_FNV_PRIME)>>>0;
}
h^=(h>>>13);
h=(h*_P_FNV_PRIME)>>>0;
}
return 'F'+h.toString(16);
}
async function privacyDeriveHash(pin,salt){
var v=await _privacyPbkdf2(pin,salt);
if(v!==null)return v;
return _privacyFnv(pin,salt);
}
/* 校验:按"存量哈希的前缀"选择算法,而不是按当前环境能力选择。
   历史实现在设密码与验密码时各自"看环境决定算法",两条路径产出的
   哈希前缀不同(P 与 F),一旦环境能力发生变化(系统升级、备份恢复
   到他机、不同入口的加载来源不同)就会永远验不过,
   用户唯一的出路是重置隐私空间,代价是清空全部隐私笔记。
   按前缀派发后,同一份哈希在任何环境下都用同一种算法重算,
   环境不支持该算法时明确返回 unsupported,由调用方提示而非静默判错。 */
async function privacyVerifyPin(pin,salt,storedHash){
var stored=String(storedHash||'');
if(!stored)return {ok:false,status:'mismatch'};
if(stored.charAt(0)==='P'){
var v=await _privacyPbkdf2(pin,salt);
if(v===null)return {ok:false,status:'unsupported'};
if(privacySafeEqual(v,stored))return {ok:true,status:'ok'};
return {ok:false,status:'mismatch'};
}
if(stored.charAt(0)==='F')return privacySafeEqual(_privacyFnv(pin,salt),stored)?{ok:true,status:'ok'}:{ok:false,status:'mismatch'};
/* 无前缀的历史哈希:保持旧行为(按当前环境能力计算后比对) */
var computed=await privacyDeriveHash(pin,salt);
if(privacySafeEqual(computed,stored))return {ok:true,status:'ok'};
return {ok:false,status:'mismatch'};
}
function privacySafeEqual(a,b){
var s1=String(a||''),s2=String(b||'');
if(s1.length!==s2.length)return false;
var diff=0;
for(var i=0;i<s1.length;i++)diff|=s1.charCodeAt(i)^s2.charCodeAt(i);
return diff===0;
}
/* @endregion */