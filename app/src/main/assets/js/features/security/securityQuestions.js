/*
* @file       js/features/security/securityQuestions.js
* @description 零知识安全问题凭证库：两套系统各自的 vault 管理（密码/安全问题双解锁、改密码换包装），共享实现
* @version     1.1.1
*/
'use strict';
/* @region 模块说明 */
/* 目标:
   为"应用锁(主系统)"与"隐私系统"各自维护一份零知识凭证 vault——
   vault 里装着该系统的正式数据密钥 DEK,DEK 被"密码 KEK"与"安全问题答案 KEK"
   分别包装两份:
   - 正常解锁:密码 → KEK → 解出 DEK;
   - 忘记密码:答对全部安全问题 → 答案 KEK → 解出同一个 DEK → 重设密码;
   两条路径殊途同归,App 与文件都不保存密码本体,也不保存"密码对不对"的标记,
   认证标签就是校验器(见 js/core/zkCrypto.js)。
   本模块只管"凭证库"这一层:问题定义、vault 存取、解锁、重设、备份凭证导出/恢复;
   数据本身用什么 DEK 加密属于本地存储(阶段3)与备份(阶段4)的职责。
   关键安全约束:
   1) 安全问题"答案"绝不落盘,只存问题文本(问题不是秘密);
      答案只以"包装 DEK"的形式隐式存在,靠 zkCrypto 的 byAnswers 校验。
   2) 每套系统独立存储键(sq.main / sq.privacy),互不串用。
   3) 已解开的 DEK 只缓存在内存会话里,不写盘。 */
/* @endregion */
/* @region 常量与存储键 */
const SQ_SCOPE_MAIN='main';
const SQ_SCOPE_PRIV='privacy';
const SQ_KEY_MAIN='sq.main';
const SQ_KEY_PRIV='sq.privacy';
const SQ_MEMORY={};
function _sqKey(scope){
return scope===SQ_SCOPE_PRIV?SQ_KEY_PRIV:SQ_KEY_MAIN;
}
function _sqZK(){
return (typeof ZKCrypto!=='undefined')?ZKCrypto:null;
}
/* @endregion */
/* @region 答案尝试限流 */
/* 为什么需要:安全问题的答案熵远低于随机密码("母亲姓名""出生城市"),
   而答案 KDF 与密码同强度(210000 次 PBKDF2 ≈ 单次试错几百毫秒)。
   如果不限次,攻击者拿到设备后可以对着问题在线枚举——
   这是整条认证链里唯一"答案可能被猜到"的入口,必须设闸。
   策略与锁屏密码一致:前 3 次免费试,之后按次数指数退避,
   封顶 2 小时;答对一次即清零。
   局限:计数存在 localStorage,有本地脚本权限的人可以清掉。
   真正的根治要靠设备绑定/服务端计数,此处是纵深防御的一层。 */
const SQ_ATTEMPT_PREFIX='yunji.sq.attempt.';
const SQ_ATTEMPT_FREE=3;
function _sqAttemptKey(scope){return SQ_ATTEMPT_PREFIX+scope;}
function _sqAttemptRead(scope){
try{
var raw=localStorage.getItem(_sqAttemptKey(scope));
if(!raw)return {n:0,until:0};
var o=JSON.parse(raw);
return {n:(o&&o.n)||0,until:(o&&o.until)||0};
}catch(e){return {n:0,until:0};}
}
function _sqAttemptWrite(scope,n,until){
try{localStorage.setItem(_sqAttemptKey(scope),JSON.stringify({n:n,until:until}));}catch(e){}
}
/* 返回剩余锁定毫秒数,0 表示可以继续尝试 */
function sqAnswersLockRemain(scope){
var a=_sqAttemptRead(scope);
if(!a.until)return 0;
var left=a.until-Date.now();
return left>0?left:0;
}
function _sqAttemptFail(scope){
var a=_sqAttemptRead(scope);
var n=(a.n||0)+1;
var until=0;
if(n>SQ_ATTEMPT_FREE){
/* 3 次之后:超出的第 k 次锁 2^(k-1) 分钟,封顶 120 分钟 */
var k=n-SQ_ATTEMPT_FREE;
var mins=Math.min(120,Math.pow(2,k-1));
until=Date.now()+mins*60*1000;
}
_sqAttemptWrite(scope,n,until);
return {n:n,until:until};
}
function _sqAttemptClear(scope){
try{localStorage.removeItem(_sqAttemptKey(scope));}catch(e){}
}
/* @endregion */
/* @region 凭证库读写 */
function sqHas(scope){
var rec=store.get(_sqKey(scope),null);
return !!(rec&&rec.vault&&rec.vault.alg);
}
function sqGetMeta(scope){
var rec=store.get(_sqKey(scope),null);
if(!rec)return {has:false,count:0,questions:[]};
var qs=(rec.vault&&rec.vault.q&&rec.vault.q.questions)||[];
return {has:true,count:qs.length,questions:qs.slice()};
}
/* 创建/重设凭证库:生成一份新的随机 DEK 作为该系统正式数据密钥,
   用 password + 安全问题双包装。返回 DEK(Uint8Array)供调用方缓存/使用。
   注意:调用方必须先验证过当前密码(若是重设),本函数不负责身份认证。 */
async function sqSetup(scope,password,questions,answers){
var Z=_sqZK();
if(!Z||!Z.capability())throw new Error('当前设备不支持加密，无法继续');
var dek=Z.random(Z.ITER?32:32);
var dekB64=Z.bytesToB64(dek);
var vault=await Z.createVault(dekB64,password,questions||[],answers||[]);
var ok=store.set(_sqKey(scope),{vault:vault,updatedAt:Date.now()});
if(!ok)throw new Error('保存失败，请重试');
SQ_MEMORY[scope]=dek;
return dek;
}
/* 用密码解锁凭证库,成功返回 DEK(Uint8Array)并缓存到内存。 */
async function sqUnlock(scope,password){
var Z=_sqZK();
if(!Z)throw new Error('加密模块未就绪');
var rec=store.get(_sqKey(scope),null);
if(!rec||!rec.vault)throw new Error('该系统尚未设置安全问题');
var dekB64=await Z.openVault(rec.vault,password);
var dek=Z.b64ToBytes(dekB64);
SQ_MEMORY[scope]=dek;
return dek;
}
/* 用安全问题答案解锁(必须全部答对),成功返回同一份 DEK 并缓存。
   带失败限流:答错累计计数并按指数退避锁定,答对一次即清零。 */
async function sqUnlockWithAnswers(scope,answers){
var Z=_sqZK();
if(!Z)throw new Error('加密模块未就绪');
/* 先看是否还在锁定中:锁定期间连 KDF 都不跑,直接拒绝 */
var left=sqAnswersLockRemain(scope);
if(left>0){
var mins=Math.ceil(left/60000);
var e=new Error('尝试次数过多，请 '+mins+' 分钟后再试');
e.code='SQ_LOCKED';
e.remainMs=left;
throw e;
}
var rec=store.get(_sqKey(scope),null);
if(!rec||!rec.vault)throw new Error('该系统尚未设置安全问题');
var dekB64;
try{
dekB64=await Z.openVaultWithAnswers(rec.vault,answers||[]);
}catch(err){
var a=_sqAttemptFail(scope);
var e2=new Error('答案不正确');
e2.code='SQ_WRONG';
e2.attempts=a.n;
e2.remainMs=a.until?Math.max(0,a.until-Date.now()):0;
throw e2;
}
_sqAttemptClear(scope);
var dek=Z.b64ToBytes(dekB64);
SQ_MEMORY[scope]=dek;
return dek;
}
/* 重设密码(安全问题可保留):先用旧密码或答案解出明文 DEK,再用新密码重新包装。 */
async function sqRewrapWithPassword(scope,oldPassword,newPassword,questions,answers){
var dekB64=await (async function(){
var Z=_sqZK();
var rec=store.get(_sqKey(scope),null);
if(!rec||!rec.vault)throw new Error('该系统尚未设置安全问题');
return await Z.openVault(rec.vault,oldPassword);
})();
return await _sqRewrapFromPlain(scope,dekB64,newPassword,questions,answers);
}
/* 常规改密码(记得旧密码):只替换 vault 的密码包装,保留安全问题包装不变。
   因为拿不到答案明文,不能重建 byAnswers;但 DEK 不变,故换 byPassword 即可。
   返回 true 表示成功。 */
async function sqSwapPassword(scope,oldPassword,newPassword){
var Z=_sqZK();
var rec=store.get(_sqKey(scope),null);
if(!rec||!rec.vault)throw new Error('该系统尚未设置安全问题');
var newVault=await Z.swapPassword(rec.vault,oldPassword,newPassword);
var ok=store.set(_sqKey(scope),{vault:newVault,updatedAt:Date.now()});
if(!ok)throw new Error('保存失败，请重试');
return true;
}
async function sqRewrapWithAnswers(scope,oldAnswers,newPassword,questions,answers){
var Z=_sqZK();
var rec=store.get(_sqKey(scope),null);
if(!rec||!rec.vault)throw new Error('该系统尚未设置安全问题');
var dekB64=await Z.openVaultWithAnswers(rec.vault,oldAnswers||[]);
return await _sqRewrapFromPlain(scope,dekB64,newPassword,questions,answers);
}
async function _sqRewrapFromPlain(scope,dekB64,newPassword,questions,answers){
var Z=_sqZK();
var vault=await Z.createVault(dekB64,newPassword,questions||[],answers||[]);
var ok=store.set(_sqKey(scope),{vault:vault,updatedAt:Date.now()});
if(!ok)throw new Error('保存失败，请重试');
SQ_MEMORY[scope]=Z.b64ToBytes(dekB64);
return SQ_MEMORY[scope];
}
/* 获取已缓存的 DEK(解锁后会话内使用),未解锁返回 null。 */
function sqCachedDEK(scope){
return SQ_MEMORY[scope]||null;
}
function sqForget(scope){
delete SQ_MEMORY[scope];
}
/* @endregion */
/* @region 备份凭证导出与恢复 */
/* 备份导出:只导出 vault 凭证结构(不含答案明文,问题文本随 vault.q 走)。 */
function sqExportCredential(scope){
var rec=store.get(_sqKey(scope),null);
if(!rec||!rec.vault)return null;
return {alg:rec.vault.alg,vault:rec.vault,updatedAt:rec.updatedAt};
}
/* 从备份恢复凭证:写入本地凭证库;不缓存 DEK(需重新解锁)。 */
function sqApplyCredential(scope,cred){
if(!cred||!cred.vault||!cred.vault.alg)return false;
return store.set(_sqKey(scope),{vault:cred.vault,updatedAt:cred.updatedAt||Date.now()});
}
/* @endregion */
/* @region 导出 */
var SecurityQuestions={
SCOPE_MAIN:SQ_SCOPE_MAIN,
SCOPE_PRIV:SQ_SCOPE_PRIV,
has:sqHas,
meta:sqGetMeta,
setup:sqSetup,
unlock:sqUnlock,
unlockWithAnswers:sqUnlockWithAnswers,
rewrapWithPassword:sqRewrapWithPassword,
rewrapWithAnswers:sqRewrapWithAnswers,
swapPassword:sqSwapPassword,
cachedDEK:sqCachedDEK,
forget:sqForget,
answersLockRemain:sqAnswersLockRemain,
exportCredential:sqExportCredential,
applyCredential:sqApplyCredential
};
/* @endregion */
