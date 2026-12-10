/*
* @file       js/features/privacy/privacyDB.js
* @description 隐私笔记库：内层用隐私密码派生密钥加密后落入 kvDB
* @version     1.2.0
*/
'use strict';
/* @region 模块说明 */
/* v1.2.0（方案C）：隐私笔记的内层加密不再用写死在源码里的 PRIVACY_MASTER_KEY，
   改用隐私空间的零知识 DEK（SecurityQuestions 的 SCOPE_PRIV 凭证，
   由隐私密码派生、也可被安全问题答案解出同一把 DEK）。
   密文格式为 'ZK1.' + base64(JSON.stringify({iv,ct}))，AES-GCM 认证加密。
   - 为什么用 DEK 而不是直接用隐私密码派生新密钥：
     忘记密码时要能靠安全问题答案恢复同一把密钥，否则又回到"忘记密码=数据全丢"。
     DEK 正好支持密码与答案双解锁，且 rewrapWithAnswers 保持 DEK 不变。
   - 外层仍由 kvDB 用设备级 DK 加密（ZIDB2），两层各司其职。
   - 旧格式兼容：历史记录内层是 privacyCrypto 密文（纯 base64），
     _decode 识别后照旧解密；下次保存自动升级为 ZK1. 格式。
   - 降级：若 DEK 尚未解出（老用户还没设安全问题，强制引导会补设），
     save 退回旧格式 privacyEncrypt，保证这段时间不丢数据。
   - clear 改为 kvDB.delete('privateNotes')，真正从 objectStore 移除记录，
     底层不留可被取证恢复的数据页。 */
/* @endregion */
/* @region 隐私数据库 */
const privacyDB=(function(){
/* 损坏标记:一旦"库里有密文但解不开",本会话内禁止任何写入,
   否则下一次自动保存会用空数组覆盖原始密文,隐私笔记永久不可恢复 */
var _corrupt=false;
var _bakDone=false;
var _ZK_PREFIX='ZK1.';
function _markCorrupt(){
if(!_corrupt&&typeof console!=='undefined'&&console.warn){
console.warn('[privacyDB] 隐私笔记密文无法解密或解析,已禁止写入并保留原始密文副本');
}
_corrupt=true;
}
/* 取隐私空间当前已缓存的 DEK(门禁通过后解出,仅存在于内存)。
   取不到返回 null:调用方据此走旧格式兼容或判损坏,绝不当空数据。 */
function _privacyDEK(){
try{
if(typeof SecurityQuestions==='undefined'||!SecurityQuestions||typeof SecurityQuestions.cachedDEK!=='function')return null;
return SecurityQuestions.cachedDEK(SecurityQuestions.SCOPE_PRIV)||null;
}catch(e){return null;}
}
/* 解密内层。返回 Promise<array>，统一三条支路的形态。 */
function _decode(v){
if(v==null)return Promise.resolve([]);
/* 新格式:DEK 封装的 AES-GCM 密文 */
if(typeof v==='string'&&v.indexOf(_ZK_PREFIX)===0){
var dek=_privacyDEK();
/* 有密文却没有密钥:这是"数据被锁住",绝不是"没有数据" */
if(!dek){_markCorrupt();return Promise.resolve([]);}
return Promise.resolve().then(function(){
var s=JSON.parse(atob(v.slice(_ZK_PREFIX.length)));
return zkOpen(s,dek);
}).then(function(json){
var arr=JSON.parse(json);
if(!Array.isArray(arr)){_markCorrupt();return [];}
return arr;
}).catch(function(){_markCorrupt();return [];});
}
/* 旧格式:内层是 privacyCrypto 密文字符串(含历史 privateNotes.bak 语义) */
if(typeof v==='string'){
var dec=privacyDecrypt(v);
if(dec===null){_markCorrupt();return Promise.resolve([]);}
try{
var arr=JSON.parse(dec);
if(!Array.isArray(arr)){_markCorrupt();return Promise.resolve([]);}
return Promise.resolve(arr);
}catch(_){_markCorrupt();return Promise.resolve([]);}
}
if(Array.isArray(v))return Promise.resolve(v);
_markCorrupt();
return Promise.resolve([]);
}
function load(){
/* 用带状态的读取区分"没有数据"与"有数据但读不出来":
    后者若被当作空数组处理,用户会看到"0 条隐私笔记",
    随手新建一条即触发保存,把历史密文整体覆盖 */
var p=kvDB.loadEx?kvDB.loadEx('privateNotes'):kvDB.load('privateNotes').then(function(v){return {value:v,corrupt:false};});
return p.then(function(r){
if(r&&r.corrupt)_markCorrupt();
return _decode(r?r.value:null).then(function(arr){
/* 首次发现损坏时,先把原始密文另存一份 privateNotes.bak,
    为后续人工抢救留出可能,原键内容保持不变 */
if(_corrupt&&!_bakDone){
_bakDone=true;
if(r&&typeof r.value==='string'){
try{kvDB.save('privateNotes.bak',r.value);}catch(e){}
}
}
return arr;
});
}).catch(function(){return [];});
}
/* 损坏状态对外可见:供上层提示用户"数据异常,已暂停写入" */
function isCorrupt(){return _corrupt;}
function save(arr){
/* 损坏时拒绝写入:这是防止一次瞬时解密失败把历史隐私笔记覆盖成空数组的最后一道闸 */
if(_corrupt)return Promise.resolve(false);
var json;
try{json=JSON.stringify(Array.isArray(arr)?arr:[]);}catch(e){return Promise.resolve(false);}
var dek=_privacyDEK();
var payload;
if(dek&&typeof zkSeal==='function'){
/* 正常路径:用隐私 DEK 做 AES-GCM 认证加密 */
payload=Promise.resolve().then(function(){return zkSeal(json,dek);}).then(function(s){
try{return _ZK_PREFIX+btoa(JSON.stringify(s));}catch(e){return null;}
});
}else{
/* 降级:DEK 还没解出(老用户等待补设安全问题),退回旧格式,保证不丢数据 */
payload=Promise.resolve(privacyEncrypt(json));
}
return Promise.resolve(payload).then(function(enc){
if(enc===null)return false;
return kvDB.save('privateNotes',enc);
}).catch(function(){return false;});
}
/* 彻底删除:调用 kvDB.delete 真正移除 IndexedDB 中的 privateNotes 记录;
    localStorage 应急副本的清理由 kvDB.delete 内部完成;
    返回 Promise<boolean>,供 privacyDisableFlow 判断删除是否成功 */
function clear(){
/* 用户明确要求彻底删除:解除损坏保护,删除成功与否如实返回;
    损坏期另存的 privateNotes.bak 是同一份隐私数据的密文副本,
    必须一并删除,否则"彻底删除"之后仍留有一份可离线解密恢复的数据 */
_corrupt=false;
var main=kvDB.delete('privateNotes').catch(function(){return false;});
var bak;
try{bak=kvDB.delete('privateNotes.bak').catch(function(){return false;});}catch(e){bak=Promise.resolve(false);}
return Promise.all([main,bak]).then(function(r){return !!r[0];});
}
return {load:load,save:save,clear:clear,isCorrupt:isCorrupt};
})();
/* @endregion */
