/*
 * @file       js/features/backup/zkBackup.js
 * @description 零知识备份容器：v6 分系统 vault 编解码（有密码=密码派生密钥 / 无密码=设备密钥+全局密钥双封装）
 * @version     1.0.4
 */
'use strict';
/* @region 模块说明 */
/* 目标:把备份文件从"硬编码密钥整包加密(v3~v5)"升级为零知识分系统容器(v6)。
    核心洞察:securityQuestions 的凭证 vault 里装的是该系统的 DEK,DEK 被
    "密码 KEK"与"安全问题答案 KEK"分别包装。它本身就是天然的零知识容器——
    导出时用 DEK 加密该系统的 NDJSON 行,把凭证 vault 随备份带上;
    恢复时用用户输入的密码(或安全问题答案)解开凭证 vault 拿到同一个 DEK,
    再解开数据。App 与文件都不保存密码本体、不保存"密码对不对"的标记,
    认证标签就是校验器——天然实现"输对应密码只恢复对应系统"的门禁。
    分系统:主数据(note/mail/asset/cfg/applock)与隐私数据(privacy/privacycred)
    按记录类型拆分,各自装进自己的 vault,互不当对方的守门员。
    无密码系统:没有"只有用户知道的秘密",做不了零知识保护,但也绝不写明文——
    用设备级认证加密(encryptString)应对"本机/同一设备恢复"这一最常见场景,
    再用全局密钥 encryptBytes 封一份兜底,保证换设备时仍能按流程直接恢复。
    两条路都要过认证标签,解不开才算失败。
    兼容:v5 及以下旧格式解析路径完全保留,由 backupFormat 旧函数处理。 */
/* @endregion */
/* @region 常量 */
var ZK_BACKUP_FORMAT='notex-backup';
var ZK_BACKUP_VERSION=6;
var ZK_BACKUP_ENC='ZK-PBE-V1';
/* 恢复时各 scope 解开的 DEK,暂存供同一次 zkOpen 使用 */
var _zkSessionDEK={};
/* 本次恢复中用户为各 scope 输入的密码,仅存活于本次调用栈。
   用途:凭证写回本地后要用同一个密码重新解锁一次,把 SQ_MEMORY 里的 DEK
   换成"备份里那把"。否则内存里留着恢复前的旧 DEK,紧接着 _applyPrivacy
   写回隐私笔记时会用旧 DEK 封装,而凭证已是新 vault——下次启动用新密码
   解出的是新 DEK,这批刚写的笔记就再也解不开了。
   恢复结束(成功或失败)一律清空,不留在内存里。 */
var _zkSessionPwd={};
/* @endregion */
/* @region 依赖获取 */
function _zkZ(){
return (typeof ZKCrypto!=='undefined'&&ZKCrypto&&ZKCrypto.capability())?ZKCrypto:null;
}
function _zkSQ(){
return (typeof SecurityQuestions!=='undefined')?SecurityQuestions:null;
}
/* @endregion */
/* @region 主/隐私记录拆分 */
/* buildNDJSON 产出的是完整明文 NDJSON:meta + note/mail/asset/cfg/applock
   + privacy/privacycred。按记录类型拆两套:privacy/privacycred 归隐私,
   其余归主系统。基于行的拆分不改动 buildNDJSON 本身,风险最低。 */
function _zkSplitScopes(plainNDJSON){
var main=[],priv=[];
String(plainNDJSON||'').split('\n').forEach(function(line){
var isPriv=false;
try{var o=JSON.parse(line);isPriv=!!(o&&(o.type==='privacy'||o.type==='privacycred'));}catch(e){}
(isPriv?priv:main).push(line);
});
return {main:main.join('\n'),privacy:priv.join('\n')};
}
/* 隐私段里是否真有隐私数据(排除只有 meta/空行):有才写隐私 vault */
function _zkHasPrivacy(privNDJSON){
var found=false;
String(privNDJSON||'').split('\n').forEach(function(line){
if(!line)return;
try{var o=JSON.parse(line);if(o&&o.type==='privacy'&&o.v!==undefined&&o.v!==null)found=true;}catch(e){}
});
return found;
}
/* @endregion */
/* @region 导出:构建 v6 文本 */
/* 拿该系统 DEK:优先用内存缓存;没有但凭证 vault 存在时弹密码解锁。
   返回 null 有两种含义:该系统本来就没有凭证(无密码,走设备密钥分支),
   或者用户取消/环境不支持。后者由 _zkSealScope 抛错、导出层降级为旧 v5
   加密格式——任何情况下都不会退化成明文。 */
async function _zkEnsureDEK(scope,allowPrompt){
var SQ=_zkSQ();
if(!SQ)return null;
var dek=SQ.cachedDEK(scope);
if(dek)return dek;
if(!SQ.exportCredential(scope))return null;
/* 自动备份等无人值守场景不弹密码框:没有缓存 DEK 就返回 null,
   由调用方降级旧格式;绝不因为弹框打断"清空前自动备份"这类流程 */
if(allowPrompt===false)return null;
var dlg=(typeof _appLockOpenDialog==='function')?_appLockOpenDialog:null;
if(!dlg)return null;
var got=null;
var pwd=await dlg({
title:scope==='main'?'请输入主系统密码以加密备份':'请输入隐私密码以加密备份',
mode:'verify',
verifyFn:async function(p){
try{got=await SQ.unlock(scope,p);return true;}catch(e){return false;}
}
});
return pwd===null?null:got;
}
/* 无凭证(无密码系统):不能用"密码即密钥"做零知识保护,但**绝不能写明文**。
   这里采用与"本地无密码数据"完全一致的设备级认证加密:
   设备密钥(每台设备独立随机、存本地)派生 AES/XXTEA + HMAC,
   密文带认证标签,改一个字节都解不开——这正是 store/IDB 落盘用的同一套机制。
   但设备密钥不跨设备,只写它会让备份换机即废,因此再做一层全局密钥封装作为
   跨设备兜底:恢复时先试设备密钥(本机最快、也符合"和本地数据一样"),
   解不开再用全局封装密钥(代码内置,跨设备可解,安全性等同 v5 整包加密)。
   两层都不是明文,离线拿到文件也无法直接读出笔记内容。 */
async function _zkSealScope(scope,plain,allowPrompt){
var Z=_zkZ();
var SQ=_zkSQ();
var cred=SQ?SQ.exportCredential(scope):null;
/* 该系统设了密码:必须用密码/DEK 加密,绝不能静默降级为明文——
   否则"有密码却导出明文备份"等于让离线攻击者直接拿走数据。
   拿不到 DEK(用户取消/环境不支持)就抛错,由导出层降级到旧 v5 加密格式,
   至少不是明文。 */
if(cred){
if(!Z)throw new Error('当前设备不支持加密，无法导出备份');
var dek=await _zkEnsureDEK(scope,allowPrompt);
if(!dek)throw new Error('未能解锁'+scope+'系统，无法导出该部分数据');
return {
type:'zkvault',scope:scope,mode:'password',
cred:cred,
data:await Z.seal(plain,dek)
};
}
/* 无密码系统:设备级认证加密 + 全局密钥兜底(见上方注释) */
var devSealed=null;
try{if(typeof encryptString==='function')devSealed=encryptString(plain);}catch(e){devSealed=null;}
var bakSealed=null;
try{
if(typeof encryptBytes==='function'){
var b=encryptBytes(plain);
if(b&&typeof ZKCrypto==='object'&&ZKCrypto&&typeof ZKCrypto.bytesToB64==='function'){
bakSealed=ZKCrypto.bytesToB64(b);
}
}
}catch(e){bakSealed=null;}
if(!devSealed&&!bakSealed)throw new Error('无密码系统数据加密失败');
return {type:'zkvault',scope:scope,mode:'device',dev:devSealed,bak:bakSealed};
}
async function zkBuildBackupText(extra,allowPrompt){
var Z=_zkZ();
if(!Z)throw new Error('当前设备不支持加密，无法导出备份');
var plain=buildNDJSON(extra);
var parts=_zkSplitScopes(plain);
var lines=[];
lines.push(JSON.stringify({f:ZK_BACKUP_FORMAT,v:ZK_BACKUP_VERSION,t:Date.now(),enc:ZK_BACKUP_ENC}));
lines.push(JSON.stringify(await _zkSealScope('main',parts.main,allowPrompt)));
if(_zkHasPrivacy(parts.privacy)){
lines.push(JSON.stringify(await _zkSealScope('privacy',parts.privacy,allowPrompt)));
}
return lines.join('\n');
}
/* @endregion */
/* @region 解析 v6 */
function zkIsBackup(firstLine){
try{
var o=JSON.parse(firstLine);
return !!(o&&o.f===ZK_BACKUP_FORMAT&&o.enc===ZK_BACKUP_ENC);
}catch(e){return false;}
}
function zkParseBackupText(text){
var result=_emptyParsed();
result.v6=true;
result.zkVaults={};
String(text||'').split('\n').forEach(function(line){
var t=String(line||'').trim();
if(!t)return;
var o;
try{o=JSON.parse(t);}catch(e){result.skipped=(result.skipped||0)+1;return;}
if(!o||typeof o!=='object')return;
if(o.f===ZK_BACKUP_FORMAT){if(typeof o.t==='number')result.exportedAt=o.t;return;}
if(o.type==='zkvault'&&(o.scope==='main'||o.scope==='privacy')){
result.zkVaults[o.scope]=o;
}
});
return result;
}
/* @endregion */
/* @region 恢复:解锁单个 vault */
/* 弹密码验证并解开;verifyFn 用凭证 vault 能否解开做校验,通过即拿到 DEK。 */
async function zkUnlockVaultWithPrompt(scope,rec){
if(rec.mode==='plain'||rec.mode==='none')return {ok:true,plain:rec.data};
/* 无密码系统(mode:'device'):优先用本机设备密钥解,换设备/设备密钥重置时
   回落到全局密钥封装——两条路都要过认证标签,任一处失败即整体失败 */
if(rec.mode==='device'){
if(rec.dev&&typeof decryptString==='function'){
var a=null;
try{a=decryptString(rec.dev);}catch(e){a=null;}
if(a!==null&&a!==undefined)return {ok:true,plain:a};
}
if(rec.bak&&typeof decryptBytes==='function'&&typeof ZKCrypto==='object'&&ZKCrypto&&typeof ZKCrypto.b64ToBytes==='function'){
var bytes=null;
try{bytes=ZKCrypto.b64ToBytes(rec.bak);}catch(e){bytes=null;}
if(bytes){
var b=null;
try{b=decryptBytes(bytes);}catch(e){b=null;}
if(b!==null&&b!==undefined)return {ok:true,plain:b};
}
}
return {ok:false,reason:'device-open-failed'};
}
if(rec.mode!=='password')return {ok:false,reason:'unsupported-mode'};
var Z=_zkZ();
if(!Z||!rec.cred||!rec.cred.vault)return {ok:false,reason:'no-cred'};
var dlg=(typeof _appLockOpenDialog==='function')?_appLockOpenDialog:null;
if(!dlg)return {ok:false,reason:'no-dialog'};
var pwd=await dlg({
title:scope==='main'?'请输入主系统密码以恢复':'请输入隐私系统密码以恢复',
mode:'verify',
verifyFn:async function(p){
try{
var dekB64=await Z.openVault(rec.cred.vault,p);
_zkSessionDEK[scope]=Z.b64ToBytes(dekB64);
_zkSessionPwd[scope]=p;
return true;
}catch(e){return false;}
}
});
if(pwd===null)return {ok:false,reason:'cancelled'};
try{
var plain=await Z.open(rec.data,_zkSessionDEK[scope]);
return {ok:true,plain:plain};
}catch(e){return {ok:false,reason:'open-failed'};}
}
/* 用安全问题答案解开(忘记密码路径):全部答对 → 同一 DEK。 */
async function zkUnlockVaultWithAnswers(scope,rec,answers){
if(rec.mode!=='password'||!rec.cred||!rec.cred.vault)return {ok:false};
var Z=_zkZ();
if(!Z)return {ok:false};
try{
var dekB64=await Z.openVaultWithAnswers(rec.cred.vault,answers||[]);
var plain=await Z.open(rec.data,Z.b64ToBytes(dekB64));
return {ok:true,plain:plain};
}catch(e){return {ok:false};}
}
/* 解开所有 vault 并把明文行合并进 parsed。
   返回 {mainOk,privOk,privCount}:各系统是否成功,供恢复编排决定跳过谁。 */
async function zkUnlockAndMerge(parsed){
var merged={notes:[],mails:[],configs:[],assets:[],privacy:{},privacyLines:[]};
var out={mainOk:false,privOk:false};
var vaults=parsed.zkVaults||{};
if(vaults.main){
var r=await zkUnlockVaultWithPrompt('main',vaults.main);
if(r.ok){
var sub=_emptyParsed();
String(r.plain||'').split('\n').forEach(function(line){_parseNDJSONLine(line,sub);});
merged.notes=sub.notes;merged.mails=sub.mails;merged.configs=sub.configs;
merged.assets=sub.assets;merged.applock=sub.applock;
if(typeof sub.exportedAt==='number')parsed.exportedAt=sub.exportedAt;
out.mainOk=true;
}
}
if(vaults.privacy){
var r2=await zkUnlockVaultWithPrompt('privacy',vaults.privacy);
if(r2.ok){
var sub2=_emptyParsed();
String(r2.plain||'').split('\n').forEach(function(line){_parseNDJSONLine(line,sub2);});
merged.privacy=sub2.privacy||{};
/* 门禁凭证一并带出来:恢复时要靠它重建本地隐私门禁(见 _applyParsedBackup),
   否则隐私数据虽然写回库,本地却仍认为隐私系统未启用,入口不显示。 */
merged.privacycred=sub2.privacycred||null;
out.privOk=true;
}
}
/* 写回 parsed,供 _applyParsedBackup 按既有分系统逻辑消费 */
parsed.notes=merged.notes;
parsed.mails=merged.mails;
parsed.configs=merged.configs;
parsed.assets=merged.assets;
parsed.applock=merged.applock||null;
parsed.privacy=merged.privacy;
parsed.privacycred=merged.privacycred||parsed.privacycred;
/* 隐私凭证随备份恢复:把凭证 vault 写回本地,新设备才能用同一密码/答案解锁 */
try{
var SQ=_zkSQ();
if(SQ&&vaults.privacy&&vaults.privacy.cred&&out.privOk){
SQ.applyCredential(SQ.SCOPE_PRIV,vaults.privacy.cred);
}
if(SQ&&vaults.main&&vaults.main.cred&&out.mainOk){
SQ.applyCredential(SQ.SCOPE_MAIN,vaults.main.cred);
}
/* 凭证换成本机的了,内存里的 DEK 也必须是这一把:
   用刚才验证过的同一个密码重新解锁一次。失败不阻断恢复——
   后续写回会走"无 DEK 降级"分支(数据仍可读,只是加密强度低一档),
   比用错密钥封装备份数据导致下次启动解不开要好得多。 */
if(SQ&&_zkSessionPwd[SQ.SCOPE_PRIV]&&vaults.privacy&&vaults.privacy.cred){
try{await SQ.unlock(SQ.SCOPE_PRIV,_zkSessionPwd[SQ.SCOPE_PRIV]);}catch(e){}
}
if(SQ&&_zkSessionPwd[SQ.SCOPE_MAIN]&&vaults.main&&vaults.main.cred){
try{await SQ.unlock(SQ.SCOPE_MAIN,_zkSessionPwd[SQ.SCOPE_MAIN]);}catch(e){}
}
}catch(e){}
/* 密码不留在内存:恢复编排已经拿到全部明文,后续不再需要它 */
_zkSessionPwd={};
out.privCount=_parsedPrivacyCount(parsed);
return out;
}
/* @endregion */
/* @region 旧格式升级写回
   旧备份(v1~v5)恢复成功后,静默生成一份 v6 零知识备份(仿 pinHash 的 upgraded 范式)。
   三条安全约束:
   1) 绝不覆盖用户原备份文件——那是唯一回退凭据,用标准文件名另存新文件;
   2) 绝不弹密码框——仅当两套系统的 DEK 都已在内存(用户已解锁)时才加密写回,
      否则跳过。若系统有密码却没解锁 DEK,宁可不升级也不能降级成明文备份;
   3) 全程 best-effort,任何失败静默忽略,绝不影响本次恢复的结果。 */
async function zkUpgradeWriteback(){
try{
var SQ=_zkSQ();
if(!SQ||!SQ.cachedDEK(SQ.SCOPE_MAIN))return false;
/* 隐私系统若有凭证但未解锁,跳过——避免把隐私数据写成明文 */
if(SQ.exportCredential(SQ.SCOPE_PRIV)&&!SQ.cachedDEK(SQ.SCOPE_PRIV))return false;
if(typeof extAvailable!=='function'||!extAvailable())return false;
if(typeof extEnsureRoot!=='function'||!extEnsureRoot())return false;
if(typeof prepareBackupAssets==='function')await prepareBackupAssets();
var extra=null;
if(typeof bkCollectPrivacy==='function')extra=await bkCollectPrivacy();
var text=await zkBuildBackupText(extra,false);
if(typeof _writeChunked!=='function'||typeof _backupFileName!=='function')return false;
if(!await _writeChunked(EXT_BACKUP_DIR+_backupFileName(),text))return false;
toast('备份已自动升级为加密格式');
return true;
}catch(e){return false;}
}
/* @endregion */
/* @region 导出 API */
var ZKBackup={
buildText:zkBuildBackupText,
isBackup:zkIsBackup,
parse:zkParseBackupText,
unlockAndMerge:zkUnlockAndMerge,
unlockVaultWithPrompt:zkUnlockVaultWithPrompt,
unlockVaultWithAnswers:zkUnlockVaultWithAnswers,
upgradeWriteback:zkUpgradeWriteback,
VERSION:ZK_BACKUP_VERSION
};
/* @endregion */
