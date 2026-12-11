/*
* @file       js/core/permission.js
* @description 存储权限检测、申请与被拒引导
* @version     1.3.0
*/
'use strict';
/* @region 存储权限模块 */
/* 存储权限统一治理:检测、申请、被拒引导;
首次启动自动申请一次,之后仅在使用存储功能时按需补申请;
刻意不记录任何"不再询问"抑制标志,确保用户在任何拒绝情形下都能获得引导;
当系统回调返回 2(拒绝且不再询问)时,主动引导前往系统设置手动开启,
杜绝用户陷入"无权限且无引导"的死胡同 */
let _permResolve=null;
let _permTimer=null;
/* 权限结果全局回调:由 webapp.behold 注册,系统完成权限弹窗后触发;
result: 0=允许, 1=拒绝, 2=拒绝且不再询问 */
window.__yunjiPermResult=function(result){
if(_permTimer){clearTimeout(_permTimer);_permTimer=null;}
if(_permResolve){
var r=_permResolve;
_permResolve=null;
r(result);
}
};
/* 检测当前是否已有存储权限;
非 webapp 环境(浏览器调试)无存储权限概念,视为已有 */
function hasStoragePerm(){
if(!hasWebapp||typeof webapp.bestow!=='function')return true;
try{return !!webapp.bestow();}catch(e){return true;}
}
/* 发起存储权限申请,返回 Promise<result>;
result: 0=允许, 1=拒绝, 2=拒绝且不再询问, -1=不支持或异常;
已有权限时直接 resolve 0 不弹窗;20 秒超时兜底,杜绝 Promise 悬挂 */
/* 并发合并:申请在途时重复调用直接复用同一个 Promise;
   历史实现用单槽位 _permResolve 保存 resolver,第二次调用会覆盖第一次,
   导致前一个 await 永远悬挂(既不 resolve 也不 reject),
   调用方会卡在权限流程上无法继续;复用同一 Promise 后语义为
   "所有人共享这一次系统弹窗的结果",符合用户直觉 */
let _permPending=null;
function requestStoragePerm(){
if(_permPending)return _permPending;
_permPending=_permRequest().then(function(r){
_permPending=null;
return r;
},function(e){
_permPending=null;
throw e;
});
return _permPending;
}
function _permRequest(){
return new Promise(function(resolve){
if(!hasWebapp||typeof webapp.rights!=='function'){resolve(-1);return;}
if(hasStoragePerm()){resolve(0);return;}
_permResolve=resolve;
_permTimer=setTimeout(function(){
_permTimer=null;
if(_permResolve){
var r=_permResolve;
_permResolve=null;
r(hasStoragePerm()?0:1);
}
},20000);
try{
webapp.behold('__yunjiPermResult');
webapp.rights();
}catch(e){
if(_permTimer){clearTimeout(_permTimer);_permTimer=null;}
if(_permResolve){
var r=_permResolve;
_permResolve=null;
r(-1);
}
}
});
}
/* 按需确保存储权限:已有直接通过,缺失则发起申请;
返回 Promise<{granted,neverAsk}> 供调用方按场景分流处理;
本函数只负责检测与申请,不弹任何引导,引导交由调用方决策 */
async function requestStoragePermIfNeeded(){
if(hasStoragePerm())return {granted:true,neverAsk:false};
var result=await requestStoragePerm();
return {granted:result===0,neverAsk:result===2};
}
/* 被拒引导:根据拒绝类型给出对应引导;
"不再询问"时引导前往系统设置手动开启,普通拒绝时轻提示;
确保用户在任何拒绝情形下都有明确的下一步,不会陷入无引导状态。
scene 可选:'backup'(默认,备份场景文案) / 'avatar'(头像选图场景文案);
msg 可选:完全自定义文案,优先级高于 scene。
引导页(.onboard z-index 2000)期间 .dlg-wrap(200)会被盖住,
此时临时加 body.ob-perm-gate 把对话框抬到 2100,关闭后还原 */
function guideStoragePerm(neverAsk,scene,msg){
if(neverAsk){
if(typeof confirmDlg==='function'){
var body=document.body;
/* 用同文件的 _isOnboardGone() 判定引导是否仍在,不依赖具体 body class;
   引导页 .onboard z-index 2000,高于对话框默认 200,需要临时抬层 */
if(body&&body.classList&&!_isOnboardGone())body.classList.add('ob-perm-gate');
var text=msg||(scene==='avatar'
?'选择头像需要存储权限。请前往系统设置，手动开启本应用的存储权限。'
:'备份与恢复功能需要存储权限。请前往系统设置，手动开启本应用的存储权限。');
confirmDlg({
title:'需要存储权限',
msg:text,
ok:'去设置',
danger:false
}).then(function(ok){
if(body&&body.classList)body.classList.remove('ob-perm-gate');
if(ok&&hasWebapp&&typeof webapp.details==='function'){
try{webapp.details();}catch(e){}
}
});
}else if(typeof toast==='function'){
toast('请前往系统设置开启存储权限');
}
}else{
if(typeof toast==='function')toast('未获得存储权限，相关功能暂不可用');
}
}
/* 首次启动权限申请:仅在首次启动且尚无权限时自动发起一次;
等待启动页与引导页退场后再弹出,避免与启动/引导动画叠加;
允许则静默通过,拒绝则留待功能使用时按需补申请,
"不再询问"则立即引导设置,全程不打断用户 */
function maybeRequestStartupPerm(){
if(!hasWebapp)return;
if(hasStoragePerm())return;
if(store.get('permFirstAsked',false))return;
store.set('permFirstAsked',true);
_waitMaskGone(function(){
requestStoragePerm().then(function(result){
if(result===2)guideStoragePerm(true);
});
});
}
/* 等待全屏遮罩(启动页/引导页)移除后执行回调;
启动页以节点移除判定,引导页兼容"节点移除"与"display:none"两种隐藏形态;
轮询探测,最长 15 秒兜底,避免无限轮询或永久阻塞 */
function _waitMaskGone(fn){
var tries=0;
var timer=setInterval(function(){
tries++;
var splashGone=!document.getElementById('splash');
var onboardGone=_isOnboardGone();
if((splashGone&&onboardGone)||tries>75){
clearInterval(timer);
setTimeout(fn,500);
}
},200);
}
function _isOnboardGone(){
var onboard=document.getElementById('onboard');
if(!onboard)return true;
try{
if(window.getComputedStyle(onboard).display==='none')return true;
}catch(e){}
return false;
}
/* @endregion */
/* @region 权限状态跟踪与丢失修复(v1.3.0)
   目的:用户在使用过程中去系统设置里关掉某个权限后,应用再次回到前台时
   能发现"曾经开过、现在丢了",提示一句并可一键去重开;
   从未开过的权限不主动打扰——那是引导页的职责。
   状态来源全部是原生桥接(hasNotificationPermission/hasAllFilesAccess/
   hasInstallPermission),前端不猜测 Android 版本差异。 */
function permMarkGranted(kind){
try{localStorage.setItem('yunji.perm.granted.'+kind,'1');}catch(e){}
}
function permNow(kind){
try{
if(typeof window.webapp!=='object'||!window.webapp)return undefined;
if(kind==='notif')return typeof webapp.hasNotificationPermission==='function'?!!webapp.hasNotificationPermission():undefined;
if(kind==='allfiles')return typeof webapp.hasAllFilesAccess==='function'?!!webapp.hasAllFilesAccess():undefined;
if(kind==='install')return typeof webapp.hasInstallPermission==='function'?!!webapp.hasInstallPermission():undefined;
if(kind==='media')return typeof webapp.hasMediaPermission==='function'?!!webapp.hasMediaPermission():undefined;
}catch(e){}
return undefined;
}
function permRevokedList(){
var out=[];
var kinds=['notif','allfiles','install','media'];
for(var i=0;i<kinds.length;i++){
var k=kinds[i];
var cur=permNow(k);
if(cur===true){permMarkGranted(k);continue;}
if(cur===false){
var ever=false;
try{ever=localStorage.getItem('yunji.perm.granted.'+k)==='1';}catch(e){}
if(ever)out.push(k);
}
}
return out;
}
window.PERM_NAMES={notif:'通知',allfiles:'所有文件访问',install:'安装未知应用',media:'照片与视频'};
/* 重新申请:notif 走运行时弹窗,allfiles/install 只能跳系统设置页,
   两者都通过原生回调告知结果;成功则刷新"曾授权"记录 */
function permRepair(kind,cb){
if(typeof window.webapp!=='object'||!window.webapp){if(cb)cb(false);return;}
window.__yunjiPermRepairCb=function(v){
if(v==='0')permMarkGranted(kind);
/* -1 = 系统已禁止（用户此前选了"不再询问"）：运行时弹窗弹不出来，
   必须给一句去系统设置的指引，否则用户点"开启"没有任何反应 */
if(v==='-1'&&kind==='media'&&typeof toast==='function'){
toast('照片与视频权限已在系统中被禁止，请到系统设置开启');
}
if(typeof cb==='function')cb(v==='0');
};
try{
if(kind==='notif'&&typeof webapp.requestNotificationPermission==='function'){
webapp.requestNotificationPermission('__yunjiPermRepairCb');
}else if(kind==='allfiles'&&typeof webapp.requestAllFilesAccess==='function'){
webapp.requestAllFilesAccess('__yunjiPermRepairCb');
}else if(kind==='install'&&typeof webapp.openInstallPermissionSettings==='function'){
webapp.openInstallPermissionSettings();
if(typeof cb==='function')setTimeout(function(){cb(!!permNow('install'));},600);
}else if(kind==='media'&&typeof webapp.requestMediaPermission==='function'){
webapp.requestMediaPermission('__yunjiPermRepairCb');
}
}catch(e){if(typeof cb==='function')cb(false);}
}
/* @endregion */
