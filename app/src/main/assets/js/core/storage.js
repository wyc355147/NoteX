/*
* @file       js/core/storage.js
* @description 本地存储封装与异步键值库(IndexedDB)
* @version     2.3.0
*/
'use strict';
/* @region 旧品牌迁移 */
/* 将旧版本(liubai.*)的数据迁移至新键(yunji.*);
   迁移后立即以加密格式重写,避免明文长期驻留;
   解析失败时保留原始字符串,由后续读取层按明文回退解析 */
['notes','settings','ui','history'].forEach(function(k){
try{
if(localStorage.getItem('yunji.'+k)==null){
var old=localStorage.getItem('liubai.'+k);
if(old!=null){
var parsed=null;
try{parsed=JSON.parse(old);}catch(_){}
if(parsed!==null){
var enc=encryptString(JSON.stringify(parsed));
if(enc!==null)localStorage.setItem('yunji.'+k,enc);
else localStorage.setItem('yunji.'+k,old);
}else{
localStorage.setItem('yunji.'+k,old);
}
}
}
}catch(e){}
});
/* @endregion */
/* @region 存储封装 */
/* 同步键值存储封装:面向配置类小数据(settings/ui/history/noteColors 等);
   加密策略:写入即加密(base64 字符串),读取时先解密再回退明文解析,
   兼容升级前的历史明文数据,用户无感完成格式切换 */
const store={
get(k,f){
try{
var v=localStorage.getItem('yunji.'+k);
if(v==null)return f;
var dec=decryptString(v);
if(dec!==null){
try{return JSON.parse(dec);}catch(_){return f;}
}
try{return JSON.parse(v);}catch(_){return f;}
}catch(e){return f;}
},
set(k,v){
try{
var json=JSON.stringify(v);
var enc=encryptString(json);
if(enc!==null){
localStorage.setItem('yunji.'+k,enc);
}else{
localStorage.setItem('yunji.'+k,json);
}
return true;
}catch(e){
if(typeof console!=='undefined'&&console.warn){
console.warn('[storage] localStorage 写入失败:',k,e&&e.name);
}
return false;
}
}
};
/* @endregion */
/* @region 搜索历史键分区 */
/* 搜索历史按空间隔离:隐私系统在独立页面(privacy.html)运行,与主系统共用
   localStorage。历史里记录的是用户真正搜过的关键词(往往是笔记标题/正文里
   的敏感词),属于隐私数据,绝不能让两个空间串用——否则在隐私系统搜过的词
   会在主系统搜索页的历史里出现,反之亦然。
   主系统读写 yunji.history,隐私系统读写 yunji.history.privacy,与标签元数据
   (_tagMetaKey)、筛选条件(_filterKey)采用完全相同的分区约定。
   判据惰性求值:__PRIVACY_MODE__ 由 privacy.html 头部内联脚本在所有业务脚本
   之前写入,这里只在调用时读取,不在加载期做快照;并兼容 Node 单测无 window。 */
function _historyKey(){
return (typeof window!=='undefined'&&window.__PRIVACY_MODE__)?'history.privacy':'history';
}
/* @endregion */
/* @region 键值数据库设计说明 */
/* 通用 IndexedDB 键值存储层:单一 kv objectStore 承载全部持久化数据,
各业务域通过独立 key 隔离(notes/mails/privateNotes),同连接事务天然串行不会乱序;
IndexedDB 不可用(老旧 WebView 等)时自动回退 localStorage 同步通道。

加密策略:
- IndexedDB 直接存储加密字节(Uint8Array),无 base64 编码膨胀,IO 效率更高;
- localStorage 应急通道存储加密后的 base64 字符串;
- 读取时先按密文解密,失败再按明文解析,兼容历史遗留数据。

双源一致性策略(核心):
- IDB 为常规权威源;localStorage 仅在 IDB 写入失败时作为应急通道承载最新数据。
- 首次创建数据库:从 localStorage 迁移历史副本到 IDB,迁移成功后清 localStorage,
  避免新旧双源长期共存造成的数据歧义。
- 写入:IDB 事务成功 → 清除 localStorage 副本;
       IDB 事务失败 → 写 localStorage 副本作为应急。
- 读取:localStorage 副本存在 = 上次 IDB 写入失败过,副本是最新数据,优先使用;
       副本不存在 → 读取 IDB。
- 写入串行化:同一 key 的写入按调用顺序排队,避免"先写的事务后完成"
  造成的内存与落库状态不一致。
- 删除:privateNotes 等敏感键的"彻底删除"语义由 delete 方法提供,
  真正从 objectStore 移除记录,而非写入空值;避免 IndexedDB 底层页残留
  可被取证恢复的数据。 */
/* @endregion */
/* @region 键值数据库实现 */
const kvDB=(function(){
let _db=null,_bad=false;
function open(){
return new Promise(res=>{
if(_db)return res(_db);
if(_bad||typeof indexedDB==='undefined')return res(null);
try{
const rq=indexedDB.open('yunji-notes',1);
rq.onupgradeneeded=function(e){
const d=rq.result;
if(!d.objectStoreNames.contains('kv'))d.createObjectStore('kv');
/* 首次创建数据库:从 localStorage 迁移历史副本;
   迁移时优先按密文解析(新格式),失败再按明文解析(旧格式);
   写入 IDB 时统一加密,新库不再包含明文 */
try{
var tx=e.target.transaction;
var st=tx.objectStore('kv');
var keys=['notes','mails'];
/* 已成功写入 IDB 的键:仅对它们清理 localStorage 副本;
   历史副本若不是有效数据(截断、旧密钥、非 JSON),put 会被跳过,
   此时若仍删除副本,就等于把唯一一份数据彻底抹掉,
   因此清理范围必须与"真正迁移成功"的键严格对应 */
var migrated=[];
keys.forEach(function(key){
var raw=null;
try{raw=localStorage.getItem('yunji.'+key);}catch(_){}
if(raw==null)return;
var val=null;
var dec=decryptString(raw);
if(dec!==null){
try{val=JSON.parse(dec);}catch(_){val=null;}
}
if(val===null){
try{val=JSON.parse(raw);}catch(_){val=null;}
}
if(val===null)return;
var encoded=encryptBytes(JSON.stringify(val));
if(!encoded)return;
st.put(encoded,key);
migrated.push(key);
});
tx.oncomplete=function(){
migrated.forEach(function(key){
try{localStorage.removeItem('yunji.'+key);}catch(_){}
});
};
}catch(_){}
};
rq.onsuccess=function(){_db=rq.result;res(_db);};
rq.onerror=function(){_bad=true;res(null);};
rq.onblocked=function(){_bad=true;res(null);};
}catch(e){_bad=true;res(null);}
});
}
/* 读取 localStorage 应急副本:优先按密文解析,失败再按明文解析 */
function readLS(key){
try{
var raw=localStorage.getItem('yunji.'+key);
if(raw==null)return null;
var dec=decryptString(raw);
if(dec!==null){
try{return JSON.parse(dec);}catch(_){return null;}
}
try{return JSON.parse(raw);}catch(_){return null;}
}catch(e){return null;}
}
/* 写入 localStorage 应急副本:统一加密后写入 */
function writeLS(key,value){
try{
var json=JSON.stringify(value);
var enc=encryptString(json);
if(enc!==null)localStorage.setItem('yunji.'+key,enc);
else localStorage.setItem('yunji.'+key,json);
}catch(e){}
}
function clearLS(key){
try{localStorage.removeItem('yunji.'+key);}catch(e){}
}
/* IDB 编解码:密文以 Uint8Array 直接落库,无需 base64 中转;
   读取时若为旧版明文对象/数组,原样返回,实现无缝向后兼容。
   升级为认证加密(AES-256-GCM)后:
   - 新密文带 "ZIDB2" 尾标签,先验 GCM tag 再解密,篡改一律读不出;
   - 旧 XXTEA 字节仍能读(走 decryptBytes),下次写回即自动升级。
   密钥来源:有用户密码时用该系统的 DEK(SecurityQuestions 已解开),
   无密码时用设备级密钥,两条路径都不再依赖硬编码常量。 */
const _IDB_TAG='ZIDB2';
/* 本地 IDB 密钥:统一使用设备级随机密钥(DK),与用户密码彻底解耦。
   为什么不用密码 DEK(重要设计决策):
   - notes 在 state.js 加载期就要读取,那时用户尚未输入应用锁密码,
     DEK 尚未解出;若用 DEK 加密,解锁前后写的笔记会用不同密钥,
     下次启动必然解不开——直接导致数据损坏。
   - 用户改密码/忘记密码重置/恢复备份都会轮换 DEK,用 DEK 加密本地数据
     等于把"数据可解密性"绑在密码上,任何密码变动都可能锁死历史笔记。
   - 应用锁的职责是"能否进入应用"(由 appLockOverlay 遮罩强制),
     不是"数据加密密钥";本地落盘的防护交给设备 DK + AES-GCM,
     符合方案第六节与用户 q3"保留现有方案并按大厂标准升级安全性"的要求。
   - 密码 DEK 只用于备份文件的零知识保护(阶段4),两层各司其职。 */
function _idbKeyPromise(){
/* 复用 crypto.js 的权威设备密钥:三个入口页都装配了 crypto.js,
   而 lock.html 未装配 zkCrypto.js——统一到这里可避免 lock 页缺失密钥 */
if(typeof deviceKeyBytes==='function'){
try{
var dk=deviceKeyBytes();
if(dk)return Promise.resolve(dk);
}catch(e){}
}
return Promise.resolve(null);
}
/* 加密:返回 Uint8Array(12B IV || GCM 密文含 tag || "ZIDB2" 标记字节) */
function _encodeForIDB(value){
return _idbKeyPromise().then(function(key){
var json=JSON.stringify(value);
if(!key){
/* 极端降级:拿不到任何密钥时退回旧同步加密,保证不丢数据 */
return encryptBytes(json);
}
var iv=new Uint8Array(12);
try{
if(typeof crypto!=='undefined'&&crypto.getRandomValues)crypto.getRandomValues(iv);
else for(var i=0;i<12;i++)iv[i]=(Math.random()*256)|0;
}catch(e){
for(var j=0;j<12;j++)iv[j]=(Math.random()*256)|0;
}
return crypto.subtle.importKey('raw',key,{name:'AES-GCM'},false,['encrypt']).then(function(k){
return crypto.subtle.encrypt({name:'AES-GCM',iv:iv},k,new TextEncoder().encode(json));
}).then(function(ct){
var ctBytes=new Uint8Array(ct);
var tag=new Uint8Array(5);
for(var t=0;t<5;t++)tag[t]=_IDB_TAG.charCodeAt(t);
var out=new Uint8Array(iv.length+ctBytes.length+tag.length);
out.set(iv,0);out.set(ctBytes,iv.length);out.set(tag,iv.length+ctBytes.length);
return out;
}).catch(function(){
return encryptBytes(json);
});
});
}
function _decodeFromIDB(raw){
if(raw==null)return null;
if(raw instanceof Uint8Array||raw instanceof ArrayBuffer){
var bytes=raw instanceof Uint8Array?raw:new Uint8Array(raw);
/* 先判是否新版 AES-GCM 容器:末尾 5 字节为标记 */
if(bytes.length>12+16+5){
var isNew=true;
for(var t=0;t<5;t++){
if(bytes[bytes.length-5+t]!==_IDB_TAG.charCodeAt(t)){isNew=false;break;}
}
if(isNew){
return _idbKeyPromise().then(function(key){
if(!key)return null;
var iv=bytes.subarray(0,12);
var ct=bytes.subarray(12,bytes.length-5);
return crypto.subtle.importKey('raw',key,{name:'AES-GCM'},false,['decrypt']).then(function(k){
return crypto.subtle.decrypt({name:'AES-GCM',iv:iv},k,ct);
}).then(function(pt){
try{return JSON.parse(new TextDecoder().decode(new Uint8Array(pt)));}catch(_){return null;}
}).catch(function(){
/* 认证失败:可能换过密码导致 DEK 变更,返回 null 交由上层判为 corrupt */
return null;
});
});
}
}
/* 旧 XXTEA 字节 */
var dec=decryptBytes(bytes);
if(dec===null)return null;
try{return JSON.parse(dec);}catch(_){return null;}
}
return Promise.resolve(raw);
}
/* 带状态的读取:区分三种"看起来都没有数据"的情况,
   避免上层把异常读成空数据后用示例内容覆盖真实数据:
   - {value:null, corrupt:false, empty:true}  确实没有数据(全新安装);
   - {value:null, corrupt:true,  empty:false} 有数据但解密/解析失败;
   - {value:.., corrupt:false, empty:false}   读取成功。
   调用方据 corrupt 决定"以内存现状启动且不落盘",而不是补种子并保存 */
function loadEx(key){
return open().then(d=>new Promise(res=>{
var lsRaw=null;
try{lsRaw=localStorage.getItem('yunji.'+key);}catch(e){}
/* localStorage 应急副本优先:副本存在即说明上次 IDB 写入曾失败,副本承载最新数据 */
var lsVal=readLS(key);
if(lsVal!==null){res({value:lsVal,corrupt:false,empty:false});return;}
if(!d){
/* IDB 不可用:副本存在却解析失败即为损坏,否则视为全新环境 */
if(lsRaw!=null){res({value:null,corrupt:true,empty:false});return;}
res({value:null,corrupt:false,empty:true});return;
}
try{
var rq=d.transaction('kv','readonly').objectStore('kv').get(key);
rq.onsuccess=function(){
var raw=rq.result;
if(raw==null){
if(lsRaw!=null){res({value:null,corrupt:true,empty:false});return;}
res({value:null,corrupt:false,empty:true});return;
}
/* 记录存在却解不开:这是损坏,不是空数据 */
Promise.resolve(_decodeFromIDB(raw)).then(function(dec){
if(dec===null){res({value:null,corrupt:true,empty:false});return;}
res({value:dec,corrupt:false,empty:false});
}).catch(function(){
/* 解密过程抛错同样是"有数据但不可信",不能当空数据 */
res({value:null,corrupt:true,empty:false});
});
};
/* 读事务失败不等于"库里没有数据":若按空数据处理,上层会补空种子
   并立刻落盘,一次瞬时读错误就把真实数据整库覆盖掉;
   故归入 corrupt(不可信),让上层以内存现状启动且不落盘 */
rq.onerror=function(){res({value:null,corrupt:true,empty:false});};
}catch(e){res({value:null,corrupt:true,empty:false});}
}));
}
/* 兼容旧调用点:损坏时返回 null,与"无数据"的历史语义保持一致 */
function load(key){
return loadEx(key).then(function(r){return r.corrupt?null:r.value;});
}
function _doSave(key,value){
return open().then(d=>new Promise(res=>{
if(!d){writeLS(key,value);return res(false);}
Promise.resolve().then(function(){return _encodeForIDB(value);}).then(function(encoded){
if(!encoded){writeLS(key,value);return res(false);}
try{
var tx=d.transaction('kv','readwrite');
tx.objectStore('kv').put(encoded,key);
tx.oncomplete=function(){clearLS(key);res(true);};
tx.onerror=function(){writeLS(key,value);res(false);};
tx.onabort=function(){writeLS(key,value);res(false);};
}catch(e){writeLS(key,value);res(false);}
}).catch(function(){writeLS(key,value);res(false);});
}));
}
/* 写入串行化:同一 key 维护 Promise 链,保证 IDB 写入按调用顺序依次落库 */
var _chains={};
function save(key,value){
var prev=_chains[key]||Promise.resolve();
var next=prev.then(function(){return _doSave(key,value);},function(){return _doSave(key,value);});
_chains[key]=next;
return next;
}
/* 删除 key:
   与 save 走同一串行链,保证"先 save 后 delete"或"先 delete 后 save"
   的执行顺序与调用顺序一致;
   IDB 可用时调用 objectStore.delete,真正移除记录;
   IDB 不可用时降级为清理 localStorage 应急副本;
   删除后同样清理 localStorage 副本,避免残留副本与 IDB 状态不一致;
   供 privacyDB.clear 等"彻底删除"语义场景使用 */
function del(key){
return open().then(d=>new Promise(res=>{
var prev=_chains[key]||Promise.resolve();
var next=prev.then(function(){
return new Promise(resolve=>{
if(!d){clearLS(key);return resolve(true);}
try{
var tx=d.transaction('kv','readwrite');
tx.objectStore('kv').delete(key);
tx.oncomplete=function(){clearLS(key);resolve(true);};
tx.onerror=function(){resolve(false);};
tx.onabort=function(){resolve(false);};
}catch(e){resolve(false);}
});
},function(){
return new Promise(resolve=>{
if(!d){clearLS(key);return resolve(true);}
try{
var tx=d.transaction('kv','readwrite');
tx.objectStore('kv').delete(key);
tx.oncomplete=function(){clearLS(key);resolve(true);};
tx.onerror=function(){resolve(false);};
tx.onabort=function(){resolve(false);};
}catch(e){resolve(false);}
});
});
_chains[key]=next;
next.then(function(ok){res(ok);});
}));
}
return{load:load,loadEx:loadEx,save:save,delete:del};
})();
/* @endregion */
/* @region 笔记异步数据库 */
/* 笔记存储兼容层:委托通用键值数据库,保留原有接口语义,调用点零改动 */
const notesDB=(function(){
return{
load(){return kvDB.load('notes').then(function(v){return Array.isArray(v)?v:null;});},
/* 带状态的读取:corrupt 为 true 表示"库里有笔记但解不开",
   调用方不得据此补种子或保存,否则会用示例数据覆盖真实笔记 */
loadEx(){return kvDB.loadEx('notes').then(function(r){
if(r.corrupt)return {corrupt:true,notes:null};
return {corrupt:false,notes:Array.isArray(r.value)?r.value:null};
});},
save(arr){return kvDB.save('notes',arr);}
};
})();
/* @endregion */
/* @region 邮件异步数据库 */
/* 邮件存储:与笔记共享同一 kv objectStore,通过独立 key 'mails' 实现数据隔离 */
const mailsDB=(function(){
return{
load(){return kvDB.load('mails').then(function(v){return Array.isArray(v)?v:null;});},
loadEx(){return kvDB.loadEx('mails').then(function(r){
if(r.corrupt)return {corrupt:true,mails:null};
return {corrupt:false,mails:Array.isArray(r.value)?r.value:null};
});},
save(arr){return kvDB.save('mails',arr);}
};
})();
/* @endregion */