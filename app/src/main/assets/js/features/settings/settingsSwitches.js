/*
* @file       js/features/settings/settingsSwitches.js
* @description 设置开关：返回、删除、滚动记忆、隐私与回收站
* @version     1.7.0
*/
'use strict';
/* @region 双击返回退出设置 */
const doubleBackSwitch=$('#doubleBackSwitch');
function syncDoubleBackUI(){
if(doubleBackSwitch)doubleBackSwitch.setAttribute('aria-checked',settings.doubleBack!==false);
}
if(doubleBackSwitch){
syncDoubleBackUI();
doubleBackSwitch.addEventListener('click',()=>{
settings.doubleBack=!(settings.doubleBack!==false);
doubleBackSwitch.setAttribute('aria-checked',settings.doubleBack);
saveSettings();
toast(settings.doubleBack?'已启用双击返回退出':'已关闭双击返回退出');
});
}
/* @endregion */
/* @region 彻底删除常驻设置 */
/* 用户可在此开关"彻底删除"按钮是否常驻长按菜单与多选栏;
   默认关闭:仅在回收站模式下显示"彻底删除",与历史行为一致;
   开启后:body 添加 .always-forever-delete 类,
           overlay.css 中的规则将使 #ctx .ctx-forever-always
           与 .selbar .forever-always 在普通模式下也显示;
   关闭后:类移除,按钮恢复隐藏;
   设置持久化到 settings.alwaysForeverDelete,
   未定义视为 false(兼容旧版备份);
   开关点击逻辑与 CSS 层通过"body 类 + CSS 选择器"解耦,
   避免在 menus.js / notes.js 中散布条件判断,降低耦合 */
const alwaysForeverSwitch=$('#alwaysForeverSwitch');
function syncAlwaysForeverUI(){
var on=!!settings.alwaysForeverDelete;
if(alwaysForeverSwitch)alwaysForeverSwitch.setAttribute('aria-checked',on?'true':'false');
document.body.classList.toggle('always-forever-delete',on);
}
if(alwaysForeverSwitch){
alwaysForeverSwitch.addEventListener('click',function(){
settings.alwaysForeverDelete=!settings.alwaysForeverDelete;
saveSettings();
syncAlwaysForeverUI();
toast(settings.alwaysForeverDelete?'长按菜单将始终显示彻底删除':'已恢复默认，仅回收站显示彻底删除');
});
}
syncAlwaysForeverUI();
/* @endregion */
/* @region 移入隐私系统开关 */
/* 控制主系统长按菜单是否出现「移入隐私系统」;
   与"彻底删除常驻"同构:点击只改 settings + body 类,菜单项显隐全交给
   overlay.css 的选择器决定,不在 menus.js 里写条件判断;
   两个类的语义分工:
   - .privacy-quick-in:用户开关(设置项);
   - .privacy-sys-on:隐私系统当前是否启用(由 privacy.js 维护),
     未启用时即使开关打开也不出现该菜单项 —— 移入一个不存在的空间没有意义 */
const privacyInSwitch=$('#privacyInSwitch');
function syncPrivacyInUI(){
var on=!!settings.privacyQuickIn;
if(privacyInSwitch)privacyInSwitch.setAttribute('aria-checked',on?'true':'false');
document.body.classList.toggle('privacy-quick-in',on);
}
if(privacyInSwitch){
privacyInSwitch.addEventListener('click',function(){
settings.privacyQuickIn=!settings.privacyQuickIn;
saveSettings();
syncPrivacyInUI();
toast(settings.privacyQuickIn?'长按菜单将显示「移入隐私系统」':'已关闭「移入隐私系统」');
});
}
syncPrivacyInUI();
/* @endregion */
/* @region 滚动记忆设置 */
const scrollMemSwitch=$('#scrollMemSwitch');
const scrollMemDetail=$('#scrollMemDetail');
const scrollMemTrash=$('#scrollMemTrash');
const scrollMemMail=$('#scrollMemMail');
const scrollMemModeSeg=$('#scrollMemModeSeg');
function syncScrollMemUI(){
if(scrollMemSwitch)scrollMemSwitch.setAttribute('aria-checked',!!settings.scrollMemory);
if(scrollMemDetail)scrollMemDetail.classList.toggle('is-open',!!settings.scrollMemory);
if(scrollMemTrash)scrollMemTrash.setAttribute('aria-checked',!!settings.scrollMemoryTrash);
if(scrollMemMail)scrollMemMail.setAttribute('aria-checked',!!settings.scrollMemoryMail);
if(scrollMemModeSeg&&scrollMemModeSeg.setByValue)scrollMemModeSeg.setByValue(settings.scrollMemoryMode||'ask');
}
if(scrollMemSwitch){
scrollMemSwitch.addEventListener('click',()=>{
settings.scrollMemory=!settings.scrollMemory;
saveSettings();
syncScrollMemUI();
toast(settings.scrollMemory?'已启用阅读位置记忆':'已关闭阅读位置记忆');
});
}
if(scrollMemTrash){
scrollMemTrash.addEventListener('click',()=>{
settings.scrollMemoryTrash=!settings.scrollMemoryTrash;
saveSettings();
syncScrollMemUI();
});
}
if(scrollMemMail){
scrollMemMail.addEventListener('click',()=>{
settings.scrollMemoryMail=!settings.scrollMemoryMail;
saveSettings();
syncScrollMemUI();
});
}
if(scrollMemModeSeg){
makeSeg(scrollMemModeSeg,v=>{
settings.scrollMemoryMode=v;
saveSettings();
toast(v==='ask'?'恢复方式:询问':'恢复方式:自动');
});
}
syncScrollMemUI();
/* @endregion */
/* @region 导航方式选择 */
const navOptions=$('#navOptions');
function updateNavCards(){
if(!navOptions)return;
navOptions.querySelectorAll('.nav-card').forEach(c=>{
c.classList.toggle('is-on',c.dataset.nav===settings.nav);
});
}
function updateNavDesc(){
const btnTxt=$('#navBtnTxt');
const label=settings.nav==='three'?'三键导航':'全面屏手势';
if(btnTxt)btnTxt.textContent=label;
}
if(navOptions){
navOptions.addEventListener('click',e=>{
const card=e.target.closest('.nav-card');
if(!card)return;
const mode=card.dataset.nav;
if(mode===settings.nav)return;
settings.nav=mode;
saveSettings();
setNavMode(mode);
if(typeof native!=='undefined'&&native.setEdgeToEdge)native.setEdgeToEdge(true);
updateNavCards();
updateNavDesc();
toast((typeof t==='function'?t('已切换为'):'已切换为')+' '+(typeof t==='function'?t(mode==='three'?'三键导航':'全面屏手势'):(mode==='three'?'三键导航':'全面屏手势')));
});
}
/* @endregion */
/* @region 协议同意管理 */
/* 协议同意状态使用明文键 yunji.agreed 存储:
   - index.html 头部内联脚本需在 store.js 加载前读取,无法通过 store.get 解密;
   - 历史加密数据由读取逻辑兼容:非空且非 'false' 视为 true;
   - 写入时统一使用明文,与 onboarding.js 的 _obWriteFlag 保持一致 */
const agreeCheck=$('#agreeCheck');
function _agReadFlag(){
try{
var v=localStorage.getItem('yunji.agreed');
if(v===null)return false;
if(v==='false')return false;
return true;
}catch(e){return false;}
}
function _agWriteFlag(val){
try{localStorage.setItem('yunji.agreed',val?'true':'false');}catch(e){}
}
function syncAgreeChecks(){
if(agreeCheck)agreeCheck.checked=_agReadFlag();
}
async function handleAgreeWithdraw(){
const r=await confirmDlg3({
title:'撤回协议同意',
msg:'取消勾选即表示撤回对《用户协议》与《隐私协议》的同意。撤回后，下次启动应用时需重新确认协议方可继续使用。',
cancel:'取消',stay:'确认暂不退出',exit:'确认并退出'
});
if(r==='cancel'){if(agreeCheck)agreeCheck.checked=true;return;}
_agWriteFlag(false);
syncAgreeChecks();
if(r==='exit'){native.exit();return;}
toast('已撤回同意，下次启动需重新确认');
}
_on(agreeCheck,'click',e=>{
if(_agReadFlag()){
e.preventDefault();
handleAgreeWithdraw();
}else{
_agWriteFlag(true);
toast('已重新同意协议');
}
});
$$('.agree-lnk').forEach(b=>_on(b,'click',()=>openAgreementSheet(b.dataset.doc)));
syncAgreeChecks();
/* @endregion */

/* @region 回收站自动清空设置 */
/* 设置 → 安全 →「回收站自动清空」:这里只负责界面与取值,
   真正的清理在 js/store/state.js 的数据初始化里读 settings.trashDays 执行。
   存储键(都在 yunji.settings 内):
   trashDays        '7'|'14'|'30'|'60'|'90'|'off' 默认 '30',off=永不自动清空
   trashExpireWarn  布尔 默认 false,回收站笔记临期时提醒
   trashClearNotice 布尔 默认 false,自动清空后提示篇数并可撤回 */
const TRASH_DAY_OPTS=[
{val:'7',label:'7 天'},
{val:'14',label:'14 天'},
{val:'30',label:'30 天'},
{val:'60',label:'60 天'},
{val:'90',label:'90 天'},
{val:'off',label:'永不自动清空'}
];
function trashDaysLabel(v){
for(var i=0;i<TRASH_DAY_OPTS.length;i++){if(TRASH_DAY_OPTS[i].val===v)return TRASH_DAY_OPTS[i].label;}
return '30 天';
}
const trashDaysBtn=$('#trashDaysBtn');
const trashDaysTxt=$('#trashDaysTxt');
const trashDaysDetail=$('#trashDaysDetail');
const trashExpireWarnSwitch=$('#trashExpireWarnSwitch');
const trashClearNoticeSwitch=$('#trashClearNoticeSwitch');
/* 其他:自动检查更新。默认开 —— 启动时静默检查一次,发现更新才提示 */
const autoUpdateSwitch=$('#autoUpdateSwitch');
/* 默认值由"关"改成"开"之后,老库里残留的 false 是旧默认值留下的:
一次性回填成 true 并记下标记,此后用户在设置里主动关闭会被正常记住,不再回填。
放在这里而不是 state.js —— 那里 saveSettings 还没定义(const 声明有 TDZ) */
if(!settings.autoUpdateMigrated){
settings.autoUpdateMigrated=1;
if(settings.autoCheckUpdate===false){settings.autoCheckUpdate=true;saveSettings();}
}
function syncOtherUI(){
if(autoUpdateSwitch)autoUpdateSwitch.setAttribute('aria-checked',settings.autoCheckUpdate?'true':'false');
}
if(autoUpdateSwitch){
_on(autoUpdateSwitch,'click',function(){
settings.autoCheckUpdate=!settings.autoCheckUpdate;
saveSettings();
syncOtherUI();
toast(settings.autoCheckUpdate?'已开启自动检查更新，下次启动时检查':'已关闭自动检查更新');
});
}
syncOtherUI();
/* 更新渠道:测试版(默认)/稳定版。与"自动检查"同页相邻,
   切换后立即按新渠道重查一次——否则用户改完渠道看不到任何差别,
   会以为设置没生效(下载进行中时由 updateChecker 自行跳过重查) */
const updChannelSeg=$('#updChannelSeg');
const updChannelSub=$('#updChannelSub');
function updChannelDesc(v){
var k=v==='stable'?'只接收正式发行版，更新更稳':'测试版可抢先体验新功能，稳定版更少意外';
return typeof t==='function'?t(k):k;
}
if(updChannelSeg){
makeSeg(updChannelSeg,function(v){
settings.updateChannel=v;
saveSettings();
if(updChannelSub)updChannelSub.textContent=updChannelDesc(v);
if(typeof UpdateChecker!=='undefined'&&UpdateChecker.refreshChannel)UpdateChecker.refreshChannel();
});
/* 老库没有该字段时按默认值定位滑块,不把"未设置"显示成稳定版 */
updChannelSeg.setByValue(settings.updateChannel==='stable'?'stable':'alpha');
if(updChannelSub)updChannelSub.textContent=updChannelDesc(settings.updateChannel);
}
function syncTrashUI(){
/* 备份恢复会原地替换整个 settings,这里顺手强制重读一次保留期缓存,
   保证界面显示与 state.js 启动时的清理判定同源 */
trashRetentionDays(true);
if(trashDaysTxt)trashDaysTxt.textContent=trashDaysLabel(settings.trashDays||'30');
/* 选「永不自动清空」时临期与清空提醒永远不会触发,收起子项而不是留两个无效开关 */
if(trashDaysDetail)trashDaysDetail.classList.toggle('is-open',(settings.trashDays||'30')!=='off');
if(trashExpireWarnSwitch)trashExpireWarnSwitch.setAttribute('aria-checked',settings.trashExpireWarn?'true':'false');
if(trashClearNoticeSwitch)trashClearNoticeSwitch.setAttribute('aria-checked',settings.trashClearNotice?'true':'false');
}
if(trashExpireWarnSwitch){
_on(trashExpireWarnSwitch,'click',function(){
settings.trashExpireWarn=!settings.trashExpireWarn;
saveSettings();
syncTrashUI();
toast(settings.trashExpireWarn?'已开启临期提醒:到期前 3 天提示一次':'已关闭临期提醒');
});
}
if(trashClearNoticeSwitch){
_on(trashClearNoticeSwitch,'click',function(){
settings.trashClearNotice=!settings.trashClearNotice;
saveSettings();
syncTrashUI();
toast(settings.trashClearNotice?'已开启清空提醒:自动清空后可撤回':'已关闭清空提醒');
});
}
syncTrashUI();
/* @endregion */

/* @region 回收站保留期下拉菜单 */
/* 做法照抄 js/features/security/appLockSettings.js 的后台锁定菜单:
   懒注入到 body、positionMenuAtAnchor 跟随按钮定位、外部点击/滚动/缩放关闭 */
var _trashDaysMenuBound=false;
function _injectTrashDaysMenu(){
var m=document.getElementById('trashDaysMenu');
if(!m){
m=document.createElement('div');
m.className='share-menu';
m.id='trashDaysMenu';
m.setAttribute('role','menu');
m.innerHTML=TRASH_DAY_OPTS.map(function(o){
return '<button class="mo ripple" data-days-val="'+o.val+'" role="menuitem"><span class="mo-check" data-ico="check"></span>'+o.label+'</button>';
}).join('');
document.body.appendChild(m);
if(typeof fillIcons==='function')fillIcons(m);
}
if(_trashDaysMenuBound)return m;
_trashDaysMenuBound=true;
_on(m,'click',function(e){
var b=e.target.closest('[data-days-val]');
if(!b)return;
setTrashDays(b.dataset.daysVal);
});
window.addEventListener('resize',_trashDaysMenuReposition);
return m;
}
function _syncTrashDaysMenu(){
var m=document.getElementById('trashDaysMenu');
if(!m)return;
var cur=settings.trashDays||'30';
m.querySelectorAll('[data-days-val]').forEach(function(b){
b.classList.toggle('is-on',b.dataset.daysVal===cur);
});
}
function _trashDaysMenuReposition(){
var m=document.getElementById('trashDaysMenu');
if(!m||!trashDaysBtn||!m.classList.contains('open'))return;
if(typeof positionMenuAtAnchor==='function'){
var so=document.getElementById('setOverlay');
var boundEl=so?so.querySelector('.sheet-panel'):null;
positionMenuAtAnchor(m,trashDaysBtn,boundEl);
}else{
var r=trashDaysBtn.getBoundingClientRect();
m.style.left=r.left+'px';
m.style.top=(r.bottom+8)+'px';
}
}
function closeTrashDaysMenu(){
var m=document.getElementById('trashDaysMenu');
if(m)m.classList.remove('open');
if(m&&typeof popoverUnregister==='function')popoverUnregister(m);
if(trashDaysBtn){
trashDaysBtn.classList.remove('open');
trashDaysBtn.setAttribute('aria-expanded','false');
}
}
function openTrashDaysMenu(){
var m=_injectTrashDaysMenu();
if(!m||!trashDaysBtn)return;
if(m.classList.contains('open')){closeTrashDaysMenu();return;}
_syncTrashDaysMenu();
/* 必须先加 open 再定位:
   定位函数开头有"菜单未打开就返回"的守卫(它还要被 scroll/resize 复用),
   此刻若还没 open 会直接 return,left/top 永远不写,
   菜单就停在 body 末尾没有坐标——表现就是"点了没反应";
   而且菜单可见后才量得到真实尺寸,定位结果才准 */
m.classList.add('open');
_trashDaysMenuReposition();
trashDaysBtn.classList.add('open');
trashDaysBtn.setAttribute('aria-expanded','true');
/* 返回键与外部点击交给浮层栈:本文件的 _onTrashDaysMenuOutside/_onTrashDaysMenuScroll
   已删,统一由 js/interaction/popover.js 管理,避免三份菜单各写一套关闭规则 */
if(typeof popoverRegister==='function')popoverRegister(m,closeTrashDaysMenu,{anchor:trashDaysBtn});
}
/* 外部点击与外部滚动关闭已由浮层栈统一处理(见 openTrashDaysMenu 的 popoverRegister),
   原先的 _onTrashDaysMenuOutside/_onTrashDaysMenuScroll 两个本文件私有实现已删除;
   注意原 scroll 实现是"重新定位"而不是"关闭",这里保留同样的意图:
   菜单跟随按钮位置,由 resize 监听 + 面板滚动自然重算,不需要额外关闭 */
function setTrashDays(v){
settings.trashDays=v;
saveSettings();
/* 保留期带缓存(见 js/store/state.js 的 trashRetentionDays),改完必须强制刷新 */
trashRetentionDays(true);
syncTrashUI();
_syncTrashDaysMenu();
closeTrashDaysMenu();
/* 空态文案与临期天数都依赖保留期,回收站视图里立刻重绘 */
if(filter.type==='trash')renderBoard();
toast(v==='off'?(typeof t==='function'?t('已改为永不自动清空，回收站笔记将一直保留'):'已改为永不自动清空，回收站笔记将一直保留'):(typeof t==='function'?t('回收站将在 {n} 天后自动清空',{n:parseInt(v,10)}):('回收站将在 '+trashDaysLabel(v)+'后自动清空')));
}
if(trashDaysBtn){
_on(trashDaysBtn,'click',function(e){
e.stopPropagation();
openTrashDaysMenu();
});
}
/* @endregion */

/* @region 回收站临期与清空提醒 */
/* 两个提醒都只在启动首帧触发一次(入口见 js/app.js 的 bootApp):
   - 临期提醒:存在 3 天内到期的回收站笔记时提示,一天最多一次;
   - 清空提醒:本次启动真的自动清空了若干篇后提示,可一键撤回。
   隐私模式不提示:隐私系统不跑主系统回收站清理(见 js/store/state.js 注释)。 */
const TRASH_WARN_DAYS=3;
function _trashTodayKey(){
var d=new Date(),mm=d.getMonth()+1,dd=d.getDate();
return d.getFullYear()+'-'+(mm<10?'0'+mm:''+mm)+'-'+(dd<10?'0'+dd:''+dd);
}
/* 跳到回收站并指定排序:沿用全项目「改 filter + renderAll」的视图切换范式,
   排序值写进既有 ui.sort(state.js 的 saveUi),不另造持久化键 */
function trashGoTo(key){
if(typeof closeSp==='function')closeSp();
filter={type:'trash',tag:null,tags:[],tagsMode:'and'};
if(key){
sort=key;
if(typeof saveUi==='function')saveUi();
if(typeof syncSortDropUI==='function')syncSortDropUI();
}
_boardAnimate=true;
renderAll();
document.body.classList.remove('rail-open');
}
function checkTrashExpireWarn(){
if(!settings.trashExpireWarn)return false;
if(trashRetentionDays()<=0)return false;
if(typeof toastAct!=='function')return false;
var due=notes.filter(function(n){
var left=trashDaysLeft(n);
return left>=0&&left<=TRASH_WARN_DAYS;
});
if(!due.length)return false;
var today=_trashTodayKey();
if(store.get('trashWarnDay','')===today)return false;
/* 记账放在真正弹出时:被清空提醒挤掉的那天不写标记,第二天仍会提醒 */
store.set('trashWarnDay',today);
toastAct((typeof t==='function'?t('{n} 篇回收站笔记将在 3 天内自动清空',{n:due.length}):(due.length+' 篇回收站笔记将在 3 天内自动清空')),(typeof t==='function'?t('去处理'):'去处理'),function(){
trashGoTo('expire');
});
return true;
}
/* 返回 true 表示本次启动处理过自动清空(无论是否弹了提醒),
   让 app.js 据此跳过同轮的临期提醒——两条 toastAct 会互相覆盖 */
function trashAfterAutoClean(){
var cnt=window.__trashExpiredN||0;
var kept=Array.isArray(window.__trashExpiredNotes)?window.__trashExpiredNotes:[];
window.__trashExpiredN=0;
window.__trashExpiredNotes=null;
if(!cnt)return false;
if(typeof toast!=='function')return true;
if(!settings.trashClearNotice||!kept.length||typeof toastAct!=='function'){
toast(cnt+' 篇回收站笔记已超过保留期，已永久删除');
return true;
}
/* 撤回池只活在内存里:提醒消失即释放,既不落盘也不留历史记录 */
window.__trashUndoPool=kept.slice();
toastAct('已自动清空 '+cnt+' 篇回收站笔记','撤回',function(){
var pool=Array.isArray(window.__trashUndoPool)?window.__trashUndoPool:[];
window.__trashUndoPool=null;
if(!pool.length)return;
var have={};
notes.forEach(function(x){have[x.id]=1;});
var back=0;
pool.forEach(function(x){
if(!x||!x.id||have[x.id])return;
/* 重置删除时刻重新计期:否则撤回的笔记已过保留期,下次启动会被立刻再清掉,
   用户会以为撤回无效;重排进「今天」也让撤回结果一眼可见 */
x.trashed=true;
x.trashedAt=Date.now();
notes.push(x);
have[x.id]=1;
back++;
});
if(!back){toast('这些笔记已经不在了');return;}
persist();
trashGoTo('deleted');
/* toastAct 的按钮点完会 dismissToast(),所以结果提示要晚一拍再弹,否则会被一起关掉 */
setTimeout(function(){toast('已恢复 '+back+' 篇笔记');},60);
});
setTimeout(function(){window.__trashUndoPool=null;},6000);
return true;
}
/* @endregion */