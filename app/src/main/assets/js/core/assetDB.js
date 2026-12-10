/*
* @file       js/core/assetDB.js
* @description 图片资源库（IndexedDB）：头像与笔记图片的统一存储
* @version     1.0.2
*/
'use strict';
/* @region 模块说明 */
/* 背景与目标:
   1) 头像此前以 data URL 形式随身份资料写进 localStorage(经 XXTEA 加密),
      与设置项混在同一个 KV 里,既撑大同步读写,也不便于单独清理;
   2) 笔记图片此前直接把 data URL 写进 Markdown 正文,一条笔记里塞入数张
      原图后正文可达数 MB,渲染、搜索、备份都要为这堆字符付出代价。
   本模块提供唯一的图片资源库(IndexedDB),对外只暴露稳定 ID:
   - put()      写入一份图片,返回 {id,mime,bytes,w,h};
   - getURL()   取回可直接用于 img.src 的对象 URL(带缓存与回收);
   - cachedURL() 同步取已缓存的对象 URL,供首帧直出;
   - prepareBackup()/syncGet() 供备份导出在同一次构建中同步取用字节;
   - migrateInline() 把历史笔记正文里的 data URL 迁移进资源库并改写为资产引用。
   索引库不可用时退化为内存库(本次会话可用),并在控制台给出警告,
   调用方无需分支处理。 */
/* @endregion */

/* @region 常量 */
const ASSET_DB_NAME='yunji-assets';
const ASSET_DB_VERSION=1;
const ASSET_STORE='assets';
const ASSET_URL_CACHE_MAX=80;
/* 账号/资源 ID 前缀:asset:<id> 会被 Markdown 渲染层识别为资源引用 */
const ASSET_SCHEME='asset:';
/* @endregion */

/* @region 内部状态 */
let _assetDbPromise=null;
let _assetMemOnly=false;
const _assetMem=new Map();
const _assetUrls=new Map();
const _assetUrlOrder=[];
const _assetBackupMap=new Map();
/* 写入失败提示只弹一次,避免连续插图时反复打扰 */
let _assetWarned=false;
/* @endregion */

/* @region 基础工具 */
/* 资源 ID:时间戳 + 随机段,足以避免同机并发写入冲突 */
function _assetNewId(){
var rand='';
try{
var buf=new Uint8Array(6);
if(typeof crypto!=='undefined'&&crypto.getRandomValues)crypto.getRandomValues(buf);
else for(var i=0;i<buf.length;i++)buf[i]=Math.floor(Math.random()*256);
for(var k=0;k<buf.length;k++)rand+=('0'+buf[k].toString(16)).slice(-2);
}catch(e){rand=String(Math.random()).slice(2,10);}
return Date.now().toString(36)+'-'+rand;
}
function _assetB64ToBytes(b64){
var bin=atob(b64),len=bin.length,arr=new Uint8Array(len);
for(var i=0;i<len;i++)arr[i]=bin.charCodeAt(i);
return arr;
}
function _assetBytesToB64(bytes){
var chunk=0x8000,out='';
for(var i=0;i<bytes.length;i+=chunk){
out+=String.fromCharCode.apply(null,bytes.subarray(i,i+chunk));
}
return btoa(out);
}
/* 解析 data URL:返回 {mime,bytes} 或 null */
function _assetParseDataURL(src){
var m=/^data:([^;,]+)(;base64)?,([\s\S]*)$/i.exec(String(src||''));
if(!m)return null;
var mime=m[1]||'image/jpeg';
var body=m[3]||'';
try{
if(m[2])return {mime:mime,bytes:_assetB64ToBytes(body)};
/* 非 base64 的 data URL 极罕见,按 URI 组件解码兜底 */
return {mime:mime,bytes:new TextEncoder().encode(decodeURIComponent(body))};
}catch(e){return null;}
}
function _assetMimeOfBlob(blob,mime){
if(mime)return mime;
if(blob&&blob.type)return blob.type;
return 'image/jpeg';
}
/* @endregion */

/* @region 索引库连接 */
function _assetOpenDB(){
if(_assetDbPromise)return _assetDbPromise;
_assetDbPromise=new Promise(function(resolve){
var done=false;
function fallback(){
if(done)return;
done=true;
_assetMemOnly=true;
try{console.warn('[AssetDB] IndexedDB 不可用,本会话降级为内存资源库');}catch(e){}
resolve(null);
}
if(typeof indexedDB==='undefined'){fallback();return;}
var req;
try{req=indexedDB.open(ASSET_DB_NAME,ASSET_DB_VERSION);}catch(e){fallback();return;}
req.onupgradeneeded=function(ev){
var db=ev.target.result;
if(!db.objectStoreNames.contains(ASSET_STORE)){
var os=db.createObjectStore(ASSET_STORE,{keyPath:'id'});
os.createIndex('owner','owner',{unique:false});
os.createIndex('createdAt','createdAt',{unique:false});
}
};
req.onsuccess=function(){
if(done)return;
done=true;
resolve(req.result);
};
req.onerror=function(){fallback();};
req.onblocked=function(){fallback();};
});
return _assetDbPromise;
}
/* 通用事务执行:mode 为 readonly/readwrite,exec 收到 store 并返回 IDBRequest */
function _assetTx(mode,exec){
return _assetOpenDB().then(function(db){
if(!db)return null;
return new Promise(function(resolve,reject){
var tx;
try{tx=db.transaction(ASSET_STORE,mode);}catch(e){reject(e);return;}
var req;
try{req=exec(tx.objectStore(ASSET_STORE));}catch(e){reject(e);return;}
tx.oncomplete=function(){resolve(req?req.result:null);};
tx.onerror=function(){reject(tx.error);};
tx.onabort=function(){reject(tx.error);};
});
});
}
/* @endregion */

/* @region 对象 URL 缓存 */
function _assetCacheURL(id,url){
_assetUrls.set(id,url);
_assetUrlOrder.push(id);
while(_assetUrlOrder.length>ASSET_URL_CACHE_MAX){
var old=_assetUrlOrder.shift();
if(old===id)continue;
var oldUrl=_assetUrls.get(old);
if(oldUrl){
_assetUrls.delete(old);
try{URL.revokeObjectURL(oldUrl);}catch(e){}
}
}
}
function assetCachedURL(id){
if(!id)return '';
return _assetUrls.get(id)||'';
}
/* @endregion */

/* @region 资源读写与删除 */
/* 写入图片:支持 data URL 字符串、Blob、ArrayBuffer */
function assetPut(source,meta){
meta=meta||{};
var mime=meta.mime||'';
var blob=null;
if(typeof source==='string'){
var parsed=_assetParseDataURL(source);
if(!parsed)return Promise.resolve(null);
mime=parsed.mime;
blob=new Blob([parsed.bytes],{type:mime});
}else if(source instanceof Blob){
blob=source;
mime=_assetMimeOfBlob(blob,mime);
}else if(source instanceof ArrayBuffer){
blob=new Blob([source],{type:mime||'image/jpeg'});
}else{
return Promise.resolve(null);
}
var rec={
id:meta.id||_assetNewId(),
owner:String(meta.owner||''),
mime:mime,
bytes:blob.size,
w:meta.w||0,
h:meta.h||0,
createdAt:Date.now(),
blob:blob
};
if(_assetMemOnly||typeof indexedDB==='undefined'){
_assetMem.set(rec.id,rec);
return Promise.resolve({id:rec.id,mime:rec.mime,bytes:rec.bytes,w:rec.w,h:rec.h,owner:rec.owner});
}
return _assetTx('readwrite',function(os){return os.put(rec);}).then(function(){
return {id:rec.id,mime:rec.mime,bytes:rec.bytes,w:rec.w,h:rec.h,owner:rec.owner};
}).catch(function(){
/* 写入失败时退到内存,保证当次会话里图片仍可见;
   但内存记录重启即丢,正文里的 asset:<id> 会变成空图,
   属于用户无法自行察觉的数据丢失,必须明确告知一次 */
_assetMem.set(rec.id,rec);
if(!_assetWarned){
_assetWarned=true;
if(typeof console!=='undefined'&&console.warn)console.warn('[assetDB] 图片写入失败,仅本次会话可见');
if(typeof toast==='function')toast('图片未能保存到本地，重启应用后将无法显示');
}
return {id:rec.id,mime:rec.mime,bytes:rec.bytes,w:rec.w,h:rec.h,owner:rec.owner};
});
}

/* 读取图片记录 */
function assetGet(id){
if(!id)return Promise.resolve(null);
if(_assetMem.has(id))return Promise.resolve(_assetMem.get(id));
if(_assetMemOnly)return Promise.resolve(null);
return _assetTx('readonly',function(os){return os.get(id);}).then(function(rec){
return rec||null;
}).catch(function(){return null;});
}

/* 内存缓存的图片记录(备份同步构建用) */
function assetSyncGet(id){
if(!id)return null;
return _assetBackupMap.get(id)||_assetMem.get(id)||null;
}

/* 取对象 URL:优先命中缓存,未命中则读库并生成 */
function assetGetURL(id){
if(!id)return Promise.resolve('');
var hit=_assetUrls.get(id);
if(hit)return Promise.resolve(hit);
return assetGet(id).then(function(rec){
if(!rec||!rec.blob)return '';
var url='';
try{url=URL.createObjectURL(rec.blob);}catch(e){url='';}
if(!url)return '';
_assetCacheURL(id,url);
return url;
});
}

/* 预热:批量把对象 URL 放进缓存(供首帧直出) */
function assetWarm(ids){
var list=Array.isArray(ids)?ids:[ids];
return Promise.all(list.map(function(id){return assetGetURL(id);})).then(function(){
return true;
});
}

/* 删除单条 */
function assetRemove(id){
if(!id)return Promise.resolve(false);
_assetMem.delete(id);
_assetBackupMap.delete(id);
var url=_assetUrls.get(id);
if(url){
_assetUrls.delete(id);
try{URL.revokeObjectURL(url);}catch(e){}
}
if(_assetMemOnly||typeof indexedDB==='undefined')return Promise.resolve(true);
return _assetTx('readwrite',function(os){return os.delete(id);}).then(function(){
return true;
}).catch(function(){return false;});
}

/* 按归属批量删除(例如删除笔记时清理其图片) */
function assetRemoveByOwner(owner){
if(!owner)return Promise.resolve(0);
var removed=0;
_assetMem.forEach(function(v,k){
if(v.owner===owner){_assetMem.delete(k);removed++;}
});
if(_assetMemOnly||typeof indexedDB==='undefined')return Promise.resolve(removed);
return _assetOpenDB().then(function(db){
if(!db)return removed;
return new Promise(function(resolve){
var tx=db.transaction(ASSET_STORE,'readwrite');
var os=tx.objectStore(ASSET_STORE);
var idx=os.index('owner');
var req=idx.openCursor(IDBKeyRange.only(owner));
req.onsuccess=function(){
var cur=req.result;
if(!cur){return;}
try{cur.delete();}catch(e){}
removed++;
cur.continue();
};
tx.oncomplete=function(){resolve(removed);};
tx.onerror=function(){resolve(removed);};
});
});
}

/* @endregion */
/* @region 资源统计与备份导出 */
/* 统计占用 */
function assetUsage(){
if(_assetMemOnly||typeof indexedDB==='undefined'){
var count=0,bytes=0;
_assetMem.forEach(function(v){count++;bytes+=v.bytes||0;});
return Promise.resolve({count:count,bytes:bytes});
}
return _assetOpenDB().then(function(db){
if(!db)return {count:0,bytes:0};
return new Promise(function(resolve){
var tx=db.transaction(ASSET_STORE,'readonly');
var os=tx.objectStore(ASSET_STORE);
var count=0,bytes=0;
var req=os.openCursor();
req.onsuccess=function(){
var cur=req.result;
if(!cur)return;
count++;
bytes+=(cur.value&&cur.value.bytes)||0;
cur.continue();
};
tx.oncomplete=function(){resolve({count:count,bytes:bytes});};
tx.onerror=function(){resolve({count:0,bytes:0});};
});
});
}

/* 备份导出准备:把需要的记录(含 base64 字节)读进同步映射,
   随后 buildNDJSON 可以在同一次构建里同步取用 */
function assetPrepareBackup(ids){
var list=(Array.isArray(ids)?ids:[]).filter(function(id){return !!id;});
var uniq=[];
var seen={};
for(var i=0;i<list.length;i++){
if(seen[list[i]])continue;
seen[list[i]]=1;
uniq.push(list[i]);
}
return Promise.all(uniq.map(function(id){
return assetGet(id).then(function(rec){
if(!rec||!rec.blob)return null;
return assetBlobToB64(rec.blob).then(function(b64){
if(!b64)return null;
var item={id:rec.id,mime:rec.mime||'image/jpeg',w:rec.w||0,h:rec.h||0,owner:rec.owner||'',b64:b64};
_assetBackupMap.set(rec.id,item);
return item;
});
});
})).then(function(){return _assetBackupMap;});
}

/* 备份导出:把已准备的记录转成可序列化数组 */
function assetBackupRecords(){
var out=[];
_assetBackupMap.forEach(function(item){
if(item&&item.b64)out.push(item);
});
return out;
}

/* 把 Blob 读成 base64(用于备份行) */
function assetBlobToB64(blob){
return new Promise(function(resolve){
if(!blob)return resolve('');
try{
var fr=new FileReader();
fr.onload=function(){
var url=String(fr.result||'');
var idx=url.indexOf(',');
resolve(idx>=0?url.slice(idx+1):'');
};
fr.onerror=function(){resolve('');};
fr.readAsDataURL(blob);
}catch(e){resolve('');}
});
}

/* 备份导入:把一条资源记录写回库 */
function assetImport(rec){
if(!rec||!rec.id||!rec.b64)return Promise.resolve(false);
var bytes;
try{bytes=_assetB64ToBytes(rec.b64);}catch(e){return Promise.resolve(false);}
var blob=new Blob([bytes],{type:rec.mime||'image/jpeg'});
return assetPut(blob,{id:rec.id,owner:rec.owner||'',mime:rec.mime,w:rec.w,h:rec.h}).then(function(){
return true;
});
}
/* @endregion */

/* @region 历史内联图片迁移 */
/* 老版本把 data URL 直接写进正文;这里把它们搬进资源库,
   并把正文改写为 asset:<id> 引用,显著缩小笔记体积与备份大小。
   onSave(note) 由调用方提供:迁移后需要把新正文落盘。 */
function assetMigrateInline(notes,onSave){
if(!Array.isArray(notes)||!notes.length)return Promise.resolve(0);
var targets=notes.filter(function(n){
return n&&typeof n.body==='string'&&n.body.indexOf('](data:image/')>=0;
});
if(!targets.length)return Promise.resolve(0);
var moved=0;
var chain=Promise.resolve();
targets.forEach(function(note){
chain=chain.then(function(){
var body=note.body;
var out=[];
var jobs=[];
var cursor=0;
var re=/!\[([^\]]*)\]\((data:image\/[a-zA-Z.+-]+;base64,[A-Za-z0-9+/=]+)\)/g;
var m;
while((m=re.exec(body))!==null){
out.push(body.slice(cursor,m.index));
var slot=out.length;
out.push('');
cursor=m.index+m[0].length;
jobs.push({slot:slot,alt:m[1],src:m[2]});
}
if(!jobs.length)return null;
out.push(body.slice(cursor));
var fill=Promise.resolve();
jobs.forEach(function(job){
fill=fill.then(function(){
return assetPut(job.src,{owner:'note:'+(note.id||'')}).then(function(rec){
out[job.slot]=rec?('!['+job.alt+']('+ASSET_SCHEME+rec.id+')'):('!['+job.alt+']('+job.src+')');
if(rec)moved++;
});
});
});
return fill.then(function(){
var next=out.join('');
if(next===body)return null;
note.body=next;
try{if(typeof onSave==='function')onSave(note);}catch(e){}
return null;
});
});
});
return chain.then(function(){return moved;});
}
/* @endregion */

/* @region 对外挂载 */
const AssetDB={
isSupported:function(){
return !_assetMemOnly;
},
open:_assetOpenDB,
put:assetPut,
get:assetGet,
getURL:assetGetURL,
cachedURL:assetCachedURL,
syncGet:assetSyncGet,
warm:assetWarm,
remove:assetRemove,
removeByOwner:assetRemoveByOwner,
usage:assetUsage,
prepareBackup:assetPrepareBackup,
backupRecords:assetBackupRecords,
blobToB64:assetBlobToB64,
importRecord:assetImport,
migrateInline:assetMigrateInline,
newId:_assetNewId,
scheme:ASSET_SCHEME
};
window.AssetDB=AssetDB;
/* @endregion */
