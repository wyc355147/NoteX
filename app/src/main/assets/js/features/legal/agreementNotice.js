/*
* @file       js/features/legal/agreementNotice.js
* @description 协议更新通知：比对协议版本，向应用内邮箱投递一封变更说明邮件
* @version     1.0.0
*/
'use strict';
/* @region 协议更新通知 */
/* 为什么用 localStorage 而不是 store:
   - 与 yunji.onboarded / yunji.agreed 同属"法律状态"这一类标志,放在同一处便于排查;
   - backupFormat.js 明确不把 onboarded / agreed 随备份迁移,协议阅读状态同理
     (换设备后应重新同意,不能带着旧设备的"已读"结论过去);
   - 明文键在 store 解密之前就能读,不受 bootApp 加载顺序影响。

 三条分支:
   1) 键缺失 + 已完成引导(老用户升级上来) → 投递通知邮件;
   2) 键缺失 + 未完成引导(全新用户) → 不投递,等引导里同意时写入当前版本;
   3) 键存在但版本不同 → 投递通知邮件。
 投递本身是幂等的(见 mailCore.js 的 mailNotifySystem),重复调用不会产生多封。 */
const AGREEMENT_VER_KEY='yunji.agreementVer';
function agreementReadVer(){
try{return localStorage.getItem(AGREEMENT_VER_KEY)||'';}catch(e){return '';}
}
function agreementWriteVer(v){
try{localStorage.setItem(AGREEMENT_VER_KEY,v||'');return true;}catch(e){return false;}
}
function agreementOnboarded(){
try{
var v=localStorage.getItem('yunji.onboarded');
return v!==null&&v!=='false';
}catch(e){return false;}
}
/* 协议更新通知邮件：每个句子都以中文原文作为 i18n 键交给 t()，
   中文环境下 t() 原样返回，英文环境下返回 en.json 里的译文。
   这样邮件正文跟随界面语言，且不新增任何硬编码（键就是原有的中文句子）。
   日期单独按语言选取：中文用 AGREEMENT_UPDATED_AT，英文用 AGREEMENT_UPDATED_AT_EN。 */
function agreementNoticeMail(ver){
var en=(typeof i18nLang==='function'&&i18nLang()==='en');
var _t=(typeof t==='function')?t:function(k){return k;};
var date=en?((typeof AGREEMENT_UPDATED_AT_EN!=='undefined')?AGREEMENT_UPDATED_AT_EN:'November 19, 2026')
:((typeof AGREEMENT_UPDATED_AT!=='undefined')?AGREEMENT_UPDATED_AT:'');
var body=_t('您好，Note 𝗫 的用户协议与隐私协议已更新（')+date+'）。'+'\n\n'+
_t('本次主要变化：')+'\n'+
_t('- 说明应用内「邮箱」是本地消息模块，不使用真实邮件服务；')+'\n'+
_t('- 说明「检查更新」是唯一的网络行为，并披露会向 GitHub 发送哪些常规技术信息；')+'\n'+
_t('- 补充应用锁与隐私空间的加密方式，以及密码为什么无法找回；')+'\n'+
_t('- 补充备份责任、第三方组件与协议变更通知方式；')+'\n'+
_t('- 联系邮箱统一为 wyc_355147@petalmail.com。')+'\n\n'+
_t('完整正文可随时在「设置 → 关于 → 用户协议 / 隐私协议」查看。')+'\n'+
_t('继续使用即视为接受更新后的协议；如不接受，可卸载本软件。')+'\n\n'+
_t('—— 白云工作室-BaiyunStudio');
return {
slug:'agreement-'+ver,
kind:'system',
subject:_t('用户协议与隐私协议已更新'),
tags:[_t('更新')],
meta:{version:ver},
body:body
};
}
/* 启动时调用一次:投递与否由版本比对决定,调用方不需要知道任何细节 */
function agreementNoticeCheck(){
if(typeof AGREEMENT_VERSION==='undefined')return false;
if(typeof window.__PRIVACY_MODE__!=='undefined'&&window.__PRIVACY_MODE__)return false;
if(typeof mailNotifySystem!=='function')return false;
var ver=agreementReadVer();
if(ver===AGREEMENT_VERSION)return false;
/* 全新用户:引导里同意协议时才会写版本,这里不打扰 */
if(!ver&&!agreementOnboarded())return false;
mailNotifySystem(agreementNoticeMail(AGREEMENT_VERSION));
/* 无论邮件是本次投递、早已存在还是被用户删过,都把版本记为已读,
   否则每次启动都会重试(删过的邮件也会被反复重建,违背用户意愿) */
agreementWriteVer(AGREEMENT_VERSION);
return true;
}
/* @endregion */
