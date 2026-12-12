/*
* @file       js/features/onboarding/onboarding.js
* @description 初次运行引导：导航选择、账户信息、协议确认、协议查看与边到边延迟生效
* @version     1.8.1
*/
'use strict';
/* @region 引导状态 */
/* 引导状态使用明文键 yunji.onboarded / yunji.agreed 存储:
   - index.html 头部内联脚本需在 store.js 加载前读取,
     无法通过 store.get 解密,故必须以明文形式存储;
   - 历史版本曾通过 store.set 加密写入,以下读取逻辑兼容两种格式:
     非空且非 'false' 的任意字符串均视为 true(含明文 'true' 与加密 base64);
   - 写入时统一使用明文,确保后续所有读取点一致; */
function _obReadFlag(key){
try{
var v=localStorage.getItem('yunji.'+key);
if(v===null)return false;
if(v==='false')return false;
return true;
}catch(e){return false;}
}
function _obWriteFlag(key,val){
try{
localStorage.setItem('yunji.'+key,val?'true':'false');
return true;
}catch(e){return false;}
}
window.__yunjiOnboarding=!_obReadFlag('onboarded')||!_obReadFlag('agreed');
let _obReconsent=false;
/* 五步总数:语言 → 导航方式 → 账户信息 → 权限统一申请 → 协议。
   语言放在第一步,让用户在进入任何界面前先定好语言;
   重新同意协议(仅协议变更)只走协议步(第 5 步),进度条由 CSS 隐藏,
   所以下面的步数只用于完整引导的进度指示 */
const OB_TOTAL=5;
let _obStep=1;
/* 第 2 步输入框的内存值:用户来回切步时输入内容不丢;
   不逐字写库,只在离开该步时提交一次(见 _obCommitProfile) */
let _obName='';
/* @endregion */
/* @region 协议查看面板 */
/* 面板状态管理:统一入口与出口,确保任何路径打开/关闭均无残留;
   `_obSheetTimer` 跟踪延迟清理定时器,打开前清除旧定时器防止误清新增类;
   `blurActive` 在关闭时释放触发按钮焦点,避免返回后残留描边 */
let _obSheetTimer=null;
function _resetObSheetState(){
if(_obSheetTimer){clearTimeout(_obSheetTimer);_obSheetTimer=null;}
var s=$('#obSheetOverlay');
if(!s)return;
s.classList.remove('lic-mode');
s.classList.remove('child-mode');
}
function closeObSheet(){
var s=$('#obSheetOverlay');
if(!s)return;
s.classList.remove('open');
if(_obSheetTimer)clearTimeout(_obSheetTimer);
_obSheetTimer=setTimeout(function(){
_obSheetTimer=null;
s.classList.remove('lic-mode');
s.classList.remove('child-mode');
},400);
blurActive();
}
/* 全局协议查看入口:引导期与设置页共用;协议正文取自 agreements.js 原始数据 */
function openAgreementSheet(type){
const sheet=$('#obSheetOverlay');
if(!sheet)return;
_resetObSheetState();
/* 协议正文按当前语言取:英文界面下必须显示英文协议,
   不能让中文原文泄漏到"设置 → 关于 → 协议"面板。 */
var _at=(typeof agreementTexts==='function')?agreementTexts():null;
const title=(_at&&_at.titles&&_at.titles[type])||'';
const body=(_at&&_at.bodies&&_at.bodies[type])||'';
$('#obSheetTitle').textContent=title;
$('#obSheetBody').innerHTML=body?md(body):'<p>'+t('协议内容未找到。')+'</p>';
var sheetBody=$('#obSheetBody');
if(sheetBody)sheetBody.scrollTop=0;
var _so=document.getElementById('setOverlay');
if(_so&&_so.classList.contains('open')){
sheet.classList.add('child-mode');
}
sheet.classList.add('open');
}
_on($('#obSheetClose'),'click',closeObSheet);
_on($('#obSheetOverlay'),'click',e=>{if(e.target===$('#obSheetOverlay'))closeObSheet();});
/* @endregion */
/* @region 步骤切换与进度 */
/* 三步共用一套显隐与方向动画:
   - 非当前步移除 is-active(display:none),当前步加上;
   - 前进给 .rev 取反,后退加上,配合 onboard.css 的 obStepNext / obStepBack;
   - 已经处于 active 的步不重复添加,避免初次进入时把入场动画打断重播;
   顶部三点进度同步更新:is-on 标当前步,is-done 标走过的步 */
function _obSteps(){
return [$('.ob-step-lang'),$('.ob-step-1'),$('.ob-step-2'),$('.ob-step-2b'),$('.ob-step-3')];
}
function _obSyncProgress(){
var p=$('#obProgress');
if(!p)return;
var dots=p.querySelectorAll('i');
for(var i=0;i<dots.length;i++){
dots[i].classList.toggle('is-on',i+1===_obStep);
dots[i].classList.toggle('is-done',i+1<_obStep);
}
}
function _obShowStep(n,back){
if(n<1)n=1;
if(n>OB_TOTAL)n=OB_TOTAL;
var steps=_obSteps();
for(var i=0;i<steps.length;i++){
var el=steps[i];
if(!el)continue;
if(i+1===n){
if(back)el.classList.add('rev');
else el.classList.remove('rev');
if(!el.classList.contains('is-active'))el.classList.add('is-active');
}else{
el.classList.remove('is-active');
}
}
_obStep=n;
_obSyncProgress();
}
/* @endregion */
/* @region 账户信息步骤 */
/* 账户信息(昵称 + 头像)直接复用「我的」页那一份 profile 资料:
   - 不新建存储、不上传:昵称走 MePage.rename(内部已做压空白与按码点截断 12),
     头像走 MePage.pickAvatar(内部已做等比压缩、落资源库与全站头像同步);
   - 两个字段都可以不填:不填即沿用默认「笔记用户」与默认头像,
     "稍后再说"因此不需要额外的回滚逻辑,只要不调用写入即可;
   - 名称规整复用 MePage.normalizeName,保证预览文本与真正落库的值完全同口径,
     不会出现"预览显示 12 字、保存后变成 11 字"这类不一致 */
function _obDisplayName(raw){
if(typeof MePage!=='undefined'&&MePage&&typeof MePage.normalizeName==='function'){
return MePage.normalizeName(raw);
}
var t=String(raw==null?'':raw).replace(/\s+/g,' ').trim();
if(!t)t='笔记用户';
return Array.from(t).slice(0,12).join('');
}
/* 欢迎语实时预览:只改 <b> 里的文本,不重建节点,
   避免每次输入都触发图标重绘与布局抖动 */
function _obSyncHello(){
var b=$('#obHello');
if(!b)return;
var target=b.querySelector('b');
if(!target)return;
target.textContent=_obDisplayName(_obName);
}
function _obSyncAvatar(){
var face=$('#obAvaFace');
if(face&&typeof MePage!=='undefined'&&MePage&&typeof MePage.markAvatar==='function'){
MePage.markAvatar(face);
}
}
/* 提交昵称:空值不写、与原值相同不写。
   这两条一起保证了"跳过"绝不会把用户原有的昵称重置成默认值 */
function _obCommitProfile(){
var raw=_obName;
if(!raw)return;
if(typeof MePage==='undefined'||!MePage||typeof MePage.rename!=='function')return;
var next=_obDisplayName(raw);
if(typeof MePage.getName==='function'&&MePage.getName()===next)return;
MePage.rename(next);
}
/* 头像点击:打开与「我的」页完全相同的选择器。
   相册插件是应用内 DOM 覆盖(z-index:1140),低于引导遮罩(2000),
   选择期间给 body 挂 ob-pick 把引导降到 1090(onboard.css),
   拿到结果(含取消)后立即撤掉;
   选完再渲染一次头像位,不依赖返回值 —— 无论成功与否都重新取当前资料 */
function _obPickAvatar(){
if(typeof MePage==='undefined'||!MePage||typeof MePage.pickAvatar!=='function')return;
var ap=(typeof BaiyunStudio!=='undefined'&&BaiyunStudio.AlbumPicker)?BaiyunStudio.AlbumPicker:null;
var inApp=!!(ap&&typeof ap.isSupported==='function'&&ap.isSupported());
if(inApp)document.body.classList.add('ob-pick');
var fin=function(){
document.body.classList.remove('ob-pick');
_obSyncAvatar();
};
var p=MePage.pickAvatar();
if(p&&typeof p.then==='function')p.then(fin,fin);
else fin();
}
/* @endregion */
/* @region 引导页键盘避让 */
/* 引导第 2 步的昵称输入框在页面下半部,键盘弹起后容易被完全盖住:
   这里把键盘真实高度写进 --ob-kb,CSS 用 padding-bottom 让整块内容上移。
   差值口径与 notify.js 的对话框一致:
   键盘高度 = 布局视口高 - 可视视口高 - 可视视口偏移;
   部分 ROM 会同步缩 innerHeight(视口 resize 模式),那类差值本就是 0 */
let _obKbBound=false;
function _obKbFit(){
const ob=document.getElementById('onboard');
if(!ob){return;}
const vv=window.visualViewport;
if(!vv)return;
const kb=Math.max(0,Math.round((window.innerHeight||0)-vv.height-(vv.offsetTop||0)));
ob.style.setProperty('--ob-kb',(kb>40?kb:0)+'px');
}
function _obKbBind(){
if(_obKbBound)return;
const vv=window.visualViewport;
if(!vv)return;
_obKbBound=true;
vv.addEventListener('resize',_obKbFit);
vv.addEventListener('scroll',_obKbFit);
window.addEventListener('orientationchange',function(){setTimeout(_obKbFit,80);});
}
/* @endregion */
/* @region 引导交互 */function initOnboarding(){
const ob=$('#onboard');
if(!ob)return;
document.body.classList.add('locked');
_obReconsent=_obReadFlag('onboarded')&&!_obReadFlag('agreed');
/* 第 1 步(新增):语言选择。
   默认选中当前生效语言——换设备恢复或清除引导标志重走时,
   用户已经设定的语言不该被重置成简体中文;
   'auto' 先落到 systemLang() 归一后的值,与 i18nLang() 一致。
   点击即调用 setLanguage(lang,true) 立即生效并持久化,
   再 relocalizeAll + applyI18n 把已经渲染好的引导骨架整体翻成新语言。 */
const langList=$('#obLangList');
let pickedLang=(typeof i18nLang==='function')?i18nLang():'zh-CN';
if(langList){
function _obMarkLang(lang){
langList.querySelectorAll('.ob-lang-card').forEach(function(c){
var on=c.getAttribute('data-lang')===lang;
c.classList.toggle('is-on',on);
c.setAttribute('aria-checked',on?'true':'false');
});
}
_obMarkLang(pickedLang);
langList.addEventListener('click',function(e){
var card=e.target.closest('.ob-lang-card');
if(!card)return;
var lang=card.getAttribute('data-lang');
if(!lang)return;
pickedLang=lang;
_obMarkLang(lang);
if(typeof setLanguage==='function'){
setLanguage(lang,true);
if(typeof applyI18n==='function')applyI18n(document);
if(typeof relocalizeAll==='function')relocalizeAll();
if(typeof renderAll==='function')renderAll();
}
});
}
_on($('#obNextLang'),'click',()=>{_obShowStep(2,false);});
const opts=$('#obOptions');
let picked=settings.nav||'gesture';
if(opts){
opts.addEventListener('click',e=>{
const card=e.target.closest('.nav-card');
if(!card)return;
picked=card.dataset.nav;
opts.querySelectorAll('.nav-card').forEach(c=>c.classList.toggle('is-on',c===card));
});
}
/* 第 2 步:导航方式 → 账户信息 */
_on($('#obNext'),'click',()=>{_obShowStep(3,false);});
/* 第 3 步:昵称与头像 */
const nameInput=$('#obNameInput');
if(nameInput){
/* 已有自定义昵称时预填:清除引导标志或换设备恢复后重走引导,
   用户不该看到一个空输入框,否则"跳过"会显得像是把名字丢了;
   默认昵称不预填,让 placeholder 继续表达"这一项可以不填" */
if(!_obName&&typeof MePage!=='undefined'&&MePage&&typeof MePage.getName==='function'){
const cur=MePage.getName();
if(cur&&cur!==_obDisplayName(''))_obName=cur;
}
nameInput.value=_obName;
_on(nameInput,'input',()=>{_obName=nameInput.value;_obSyncHello();});
/* 键盘避让:与对话框同一套口径——用 visualViewport 量出真实键盘高度,
   写到 .onboard 的 --ob-kb 上(CSS 把它加进 padding-bottom),
   居中块因此整体上移,输入框始终留在键盘上方;
   scrollIntoView 只作为兜底,不再依赖它做主要避让 */
_on(nameInput,'focus',()=>{
_obKbBind();
setTimeout(_obKbFit,120);
setTimeout(function(){_obKbFit();try{nameInput.scrollIntoView({block:'center'});}catch(e){}},360);
});
_on(nameInput,'blur',()=>{setTimeout(_obKbFit,160);});
_on(nameInput,'keydown',e=>{
if(e.key!=='Enter')return;
e.preventDefault();
blurActive();
_obCommitProfile();
_obShowStep(4,false);
});
}
_on($('#obAvaBtn'),'click',_obPickAvatar);
/* "继续"与"稍后再说"都按输入框实际内容提交一次:
   用户已经打出来的名字不该因为点了弱按钮就丢掉;
   两者真正的差别在视觉权重与文案,而不是数据行为 */
_on($('#obNext2'),'click',()=>{
blurActive();
_obCommitProfile();
_obShowStep(4,false);
});
_on($('#obSkip'),'click',()=>{
blurActive();
_obCommitProfile();
_obShowStep(4,false);
});
/* 第 2b 步:权限统一申请(只列清单,点哪项申请哪项) */
_on($('#obPerms'),'click',e=>{
const btn=e.target.closest('.ob-perm');
if(!btn)return;
_obRequestPerm(btn.getAttribute('data-perm')||'');
});
_on($('#obNext3'),'click',()=>{_obShowStep(5,false);});
_on($('#obSkipPerm'),'click',()=>{_obShowStep(5,false);});
/* 第 5 步(协议):确认 */
const agreeCheck=$('#obAgreeCheck');
const confirmBtn=$('#obConfirm');
_on(agreeCheck,'change',()=>{confirmBtn.disabled=!agreeCheck.checked;});
_on($('.ob-agreements'),'click',e=>{
const link=e.target.closest('.ob-agree-link');
if(!link)return;
openAgreementSheet(link.dataset.doc);
});
_on(confirmBtn,'click',()=>{
if(!agreeCheck.checked)return;
finishOnboarding(picked,ob);
});
/* 两个返回按钮共用一套委托:新版本里第 2、3 步各有一个 .ob-back */
_on(ob,'click',e=>{
if(e.target.closest('[data-ob-back]'))obStepBack();
});
/* 重新同意协议:直接落在协议步(第 5 步),不经过前面各步 */
_obShowStep(_obReconsent?5:1,false);
_obSyncHello();
_obSyncAvatar();
_obSyncPerms();
if(typeof native!=='undefined'&&native.bindBack)native.bindBack();
}
/* @region 权限统一申请步骤 */
/* 设计约束:引导页不主动弹任何系统窗口。
   这一页只是清单——用户点哪一项,才申请哪一项;不点、点"稍后再说"都能进入协议。
   状态徽标读系统真实状态(桥接层),从系统设置返回时由 visibilitychange 复查;
   Android 11+ 的"所有文件访问"与"安装未知应用"只能跳设置页,用户返回后补一次刷新。 */
function _obPermReady(kind){
try{
if(typeof window.webapp!=='object'||!window.webapp)return false;
if(kind==='notif')return typeof webapp.hasNotificationPermission==='function'?!!webapp.hasNotificationPermission():true;
if(kind==='allfiles')return typeof webapp.hasAllFilesAccess==='function'?!!webapp.hasAllFilesAccess():true;
if(kind==='install')return typeof webapp.hasInstallPermission==='function'?!!webapp.hasInstallPermission():true;
if(kind==='media')return typeof webapp.hasMediaPermission==='function'?!!webapp.hasMediaPermission():false;
}catch(e){}
return false;
}
function _obSyncPerms(){
var rows=document.querySelectorAll('.ob-perm');
for(var i=0;i<rows.length;i++){
var btn=rows[i];
var kind=btn.getAttribute('data-perm')||'';
var ok=_obPermReady(kind);
btn.classList.toggle('is-on',ok);
var st=btn.querySelector('.ob-perm-state');
if(st)st.textContent=ok?'已开启':'开启';
}
}
function _obRequestPerm(kind){
try{
if(kind==='notif'&&typeof webapp.requestNotificationPermission==='function'){
webapp.requestNotificationPermission('__obPermRefresh');
}else if(kind==='allfiles'&&typeof webapp.requestAllFilesAccess==='function'){
webapp.requestAllFilesAccess('__obPermRefresh');
}else if(kind==='install'&&typeof webapp.openInstallPermissionSettings==='function'){
webapp.openInstallPermissionSettings();
}else if(kind==='media'&&typeof webapp.requestMediaPermission==='function'){
webapp.requestMediaPermission('__obPermRefresh');
}
}catch(e){}
setTimeout(_obSyncPerms,700);
}
window.__obPermRefresh=function(){setTimeout(_obSyncPerms,150);};
/* 从系统设置返回:补一次状态刷新(权限可能刚被打开) */
document.addEventListener('visibilitychange',function(){
if(document.visibilityState==='visible'&&window.__yunjiOnboarding)_obSyncPerms();
});
/* @endregion */
/* 系统返回键与页面返回按钮共用:
   - 重新同意协议:没有可回退的步,返回 false 交给 nativeBack 吞键;
   - 第 1 步:同样返回 false,由 nativeBack 提示"请先完成初始设置";
   - 第 2、3 步:退一步并返回 true 表示已消费,
     保证返回键既不会穿透退出应用,也不会把用户困在某一步 */
function obStepBack(){
if(_obReconsent)return false;
if(_obStep<=1)return false;
_obShowStep(_obStep-1,true);
return true;
}
function finishOnboarding(mode,ob){
if(!window.__yunjiOnboarding)return;
window.__yunjiOnboarding=false;
settings.nav=mode;saveSettings();
/* 明文写入引导状态,确保 index.html 头部脚本与设置面板均可正确读取;
   历史加密格式由读取端的兼容逻辑处理,写入端统一使用明文 */
_obWriteFlag('onboarded',true);
_obWriteFlag('agreed',true);
/* 记录本次同意的协议版本:老用户下次启动据此判断协议是否又变了,
   新用户则从这里开始拥有"已读到哪一版"的基准(见 js/features/legal/agreementNotice.js) */
if(typeof agreementWriteVer==='function'&&typeof AGREEMENT_VERSION!=='undefined'){
try{agreementWriteVer(AGREEMENT_VERSION);}catch(e){}
}
bootApp();
document.body.classList.remove('locked');
document.body.classList.add('boot');
ob.classList.add('ob-leave');
setTimeout(()=>{
ob.remove();document.body.classList.remove('boot');
if(typeof native!=='undefined'&&native.unlockSplash)native.unlockSplash();
/* 引导期间 body.locked 会让启动问候主动放弃,这里补一次:
   首次进入完成引导后才算"真正进入应用",此时问候一次是自然时机;
   careWelcome 内部自己判断总开关是否打开,关闭时直接返回 */
if(typeof careWelcome==='function')setTimeout(function(){try{careWelcome();}catch(e){}},200);
},820);
}
/* @endregion */
