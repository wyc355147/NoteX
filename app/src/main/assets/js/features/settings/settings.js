/*
* @file       js/features/settings/settings.js
* @description 设置面板入口、分类切换、层级导航、偏好与仓库外链、问题反馈
* @version     2.10.2
*/
'use strict';
/* @region 模块说明 */
/* 本模块聚合设置面板的入口逻辑与偏好应用:
   - 面板打开/关闭/分类切换/层级导航;
   - 主题、字号、功能面板侧、版本信息的应用(原 settingsPrefs.js);
   偏好应用函数虽在多个模块被调用(applyTheme/applyFont/applySide),
   但本质上是"设置面板状态的应用出口",与面板生命周期同源,
   合并后避免"面板交互"与"面板结果应用"分散在两个文件。 */
/* @endregion */
/* @region 设置面板交互 */
$('#settingsBtn').addEventListener('click',()=>{
/* 打开设置前关闭可能覆盖在主页的搜索页 */
if(typeof closeSp==='function')closeSp();
document.body.classList.remove('rail-open');
syncAgreeChecks();
syncScrollMemUI();
syncDoubleBackUI();
syncQuickScrollUI();
syncIndentUI();
syncIndentOptimizeUI();
syncNewFocusUI();
syncSmartPunctuationUI();
syncShareModeUI();
/* 这两项此前只在模块加载期同步过一次:备份恢复会原地替换 settings,
   不在这里重读就会一直显示恢复前的旧开关状态 */
if(typeof syncAlwaysForeverUI==='function')syncAlwaysForeverUI();
if(typeof syncPrivacyInUI==='function')syncPrivacyInUI();
if(typeof syncDataStat==='function')syncDataStat();
if(typeof _appLockSyncUI==='function')_appLockSyncUI();
if(typeof syncTrashUI==='function')syncTrashUI();
/* 人性化关注:同上面两项——备份恢复会原地替换 settings,
   每次打开设置都要按当前 settings 重画一次开关与子项展开状态 */
if(typeof syncCareUI==='function')syncCareUI();
/* 功能使用计数:只累计"打开过设置"这个事实,不记录改了哪一项(改了什么在快照白名单里) */
if(typeof CareData!=='undefined'){try{CareData.trackFeature('settings');}catch(e){}}
_spSyncNavInit();
/* 导航项的飞入延迟按位次自适应:序号写进 --sni-i 交给 CSS 的 calc。
   封顶 12 是为了以后分类变多时,最后一条也不会让人干等。 */
var _sniLastCount=-1;
function _navStaggerIndex(){
var items=$$('.set-nav-item');
if(!items||!items.length)return;
if(_sniLastCount===items.length&&items[0].style.getPropertyValue('--sni-i'))return;
items.forEach(function(b,i){b.style.setProperty('--sni-i',Math.min(i,12));});
_sniLastCount=items.length;
}
_navStaggerIndex();
setOverlay.classList.add('open');document.body.classList.add('locked');
});
function closeSettings(){
if(typeof exitSearchMode==='function')exitSearchMode();
setOverlay.classList.remove('open');
document.body.classList.remove('locked');
if(typeof _exitBackupSel==='function')_exitBackupSel();
if(typeof _closeBackupCtx==='function')_closeBackupCtx();
if(typeof closeShareMenu==='function')closeShareMenu();
blurActive();
resetSettingsState();
}
/* 导航项高亮状态统一初始化 */
function _spSyncNavInit(){
if(_spMobileList()){
$$('.set-nav-item').forEach(function(b){b.classList.remove('is-on');});
}else{
var target=spCat||'appearance';
$$('.set-nav-item').forEach(function(b){b.classList.toggle('is-on',b.dataset.cat===target);});
}
}
/* 静默关闭所有子页 */
function _spSilentCloseAllSub(){
if(!setOverlay)return;
setOverlay.classList.add('sp-notrans');
/* sp-sub-active 是 CSS 里真正"让出内容区"的开关(settingsPages.css 42-46),
   把分类页推到 -100% 且 visibility:hidden。这里若只清 sp-show-* 僵尸标记
   而漏掉它,setCategory 后分类页会被藏住、子页又已清空 → 空白页;
   并且 spSubPage 已被置 null,之后没有任何路径再清这个类 → 点任何分类都无效、
   返回键直接 closeSettings。必须在这里一并清掉。 */
setOverlay.classList.remove('sp-show-nav','sp-show-lic','sp-show-backup','sp-show-backupset','sp-show-dm','sp-sub-active');
void setOverlay.offsetWidth;
setOverlay.classList.remove('sp-notrans');
void setOverlay.offsetWidth;
}
/* 静默重置设置面板内部状态 */
function resetSettingsState(){
if(!setOverlay)return;
setOverlay.classList.add('sp-notrans');
setOverlay.classList.remove('sp-show-nav','sp-show-lic','sp-show-backup','sp-show-backupset','sp-show-dm','sp-sub-active','set-cat-open');
spSubPage=null;
spSubStack.length=0;
if(typeof _spResetSubLayers==='function')_spResetSubLayers();
spCat='appearance';
var target=_catEl(spCat);
$$('.sp-page-cat').forEach(function(p){
p.classList.remove('is-exiting');
p.classList.toggle('is-active',p===target);
});
_spSyncNavInit();
var mt=setOverlay.querySelector('.sp-t-main');
if(_spMobileList()){
if(mt)mt.textContent='设置';
}else{
if(mt)mt.textContent=_catLabel(spCat);
}
spSubPage=null;
_spSyncHeadBtn();
void setOverlay.offsetWidth;
setOverlay.classList.remove('sp-notrans');
if(target)target.scrollTop=0;
if(typeof resetAutosaveTipState==='function')resetAutosaveTipState();
}
setOverlay.addEventListener('click',e=>{if(e.target===setOverlay)closeSettings();});
/* 与 app.js 的同名绑定共用防重判断:app.js 先给 #themeSeg 挂过 setByValue,
   这里再 makeSeg 一次会在同一元素上叠第二套 click 监听,
   每次点主题都会把 saveSettings/applyTheme 各跑两遍。
   另外补上 toast,让主题与字号、面板位置三个分段的反馈一致 */
/* 应用个性化：入口打开子页 */
const _pzEntry=$('#pzEntryRow');
if(_pzEntry)_on(_pzEntry,'click',function(){spGoTo('personalize');});
/* 渲染内核切换：系统 WebView / 火狐 GeckoView（切换需重启应用生效） */
const _engineRow=$('#engineRow');
function _syncEngineTxt(){
  const el=$('#engineTxt');
  if(!el)return;
  const cur=(typeof webapp!=='undefined'&&webapp.getEngine)?webapp.getEngine():'system';
  el.textContent=cur==='gecko'?'火狐 GeckoView · 更强渲染与隐私（重启生效）':'系统 WebView · 兼容优先';
}
if(_engineRow)_on(_engineRow,'click',function(){
  const cur=(typeof webapp!=='undefined'&&webapp.getEngine)?webapp.getEngine():'system';
  const next=cur==='gecko'?'system':'gecko';
  if(typeof webapp!=='undefined'&&webapp.setEngine)webapp.setEngine(next);
  _syncEngineTxt();
  toast('已切换到'+(next==='gecko'?'火狐内核':'系统内核')+'，重启应用后生效');
});
_syncEngineTxt();
const _themeSeg=$('#themeSeg');
if(_themeSeg&&typeof _themeSeg.setByValue!=='function'){
makeSeg(_themeSeg,v=>{settings.theme=v;saveSettings();applyTheme(true);toast('主题已切换');});
}
makeSeg($('#sideSeg'),v=>{settings.side=v;saveSettings();applySide();toast('功能面板已切换到'+(v==='left'?'左侧':'右侧'));});
makeSeg($('#fontSeg'),v=>{settings.font=v;saveSettings();applyFont();toast('字号已调整');});
const vibSwitch=$('#vibSwitch');
vibSwitch.addEventListener('click',()=>{
settings.vibrate=!settings.vibrate;
vibSwitch.setAttribute('aria-checked',settings.vibrate);
saveSettings();
if(settings.vibrate&&navigator.vibrate)navigator.vibrate(12);
});
const ctxFocusSwitch=$('#ctxFocusSwitch');
if(ctxFocusSwitch){
ctxFocusSwitch.setAttribute('aria-checked',!!settings.ctxFocus);
ctxFocusSwitch.addEventListener('click',()=>{
settings.ctxFocus=!settings.ctxFocus;
ctxFocusSwitch.setAttribute('aria-checked',settings.ctxFocus);
saveSettings();
toast(settings.ctxFocus?'已启用长按聚焦':'已关闭长按聚焦');
});
}
const indentSwitch=$('#indentSwitch');
function syncIndentUI(){
if(indentSwitch)indentSwitch.setAttribute('aria-checked',settings.indentFirst!==false);
}
if(indentSwitch){
syncIndentUI();
indentSwitch.addEventListener('click',()=>{
settings.indentFirst=!(settings.indentFirst!==false);
saveSettings();
syncIndentUI();
toast(settings.indentFirst!==false?'已开启段首缩进':'已关闭段首缩进');
});
}
const indentOptimizeSwitch=$('#indentOptimizeSwitch');
function syncIndentOptimizeUI(){
if(indentOptimizeSwitch)indentOptimizeSwitch.setAttribute('aria-checked',settings.indentOptimize!==false);
}
if(indentOptimizeSwitch){
syncIndentOptimizeUI();
indentOptimizeSwitch.addEventListener('click',()=>{
settings.indentOptimize=!(settings.indentOptimize!==false);
saveSettings();
syncIndentOptimizeUI();
toast(settings.indentOptimize!==false?'已开启换行优化':'已关闭换行优化');
});
}
const newFocusSeg=$('#newFocusSeg');
function syncNewFocusUI(){
if(newFocusSeg&&typeof newFocusSeg.setByValue==='function'){
newFocusSeg.setByValue(settings.newFocus||'title');
}
}
if(newFocusSeg){
makeSeg(newFocusSeg,v=>{
settings.newFocus=v;
saveSettings();
toast(v==='title'?'新建笔记将聚焦标题':'新建笔记将聚焦正文');
});
}
const smartPunctuationSwitch=$('#smartPunctuationSwitch');
function syncSmartPunctuationUI(){
if(smartPunctuationSwitch)smartPunctuationSwitch.setAttribute('aria-checked',settings.smartPunctuation!==false);
}
if(smartPunctuationSwitch){
syncSmartPunctuationUI();
smartPunctuationSwitch.addEventListener('click',()=>{
settings.smartPunctuation=!(settings.smartPunctuation!==false);
saveSettings();
syncSmartPunctuationUI();
toast(settings.smartPunctuation!==false?'已开启标点补全':'已关闭标点补全');
});
}
const quickScrollSwitch=$('#quickScrollSwitch');
const quickScrollDetail=$('#quickScrollDetail');
const quickScrollReverseSwitch=$('#quickScrollReverseSwitch');
function syncQuickScrollUI(){
if(quickScrollSwitch)quickScrollSwitch.setAttribute('aria-checked',settings.quickScroll!==false);
if(quickScrollDetail)quickScrollDetail.classList.toggle('is-open',settings.quickScroll!==false);
if(quickScrollReverseSwitch)quickScrollReverseSwitch.setAttribute('aria-checked',!!settings.quickScrollReverse);
}
if(quickScrollSwitch){
quickScrollSwitch.addEventListener('click',()=>{
settings.quickScroll=!(settings.quickScroll!==false);
saveSettings();
syncQuickScrollUI();
if(typeof _qsCheckVisibility==='function')_qsCheckVisibility();
toast(settings.quickScroll!==false?'已启用快速定位按钮':'已关闭快速定位按钮');
});
}
if(quickScrollReverseSwitch){
quickScrollReverseSwitch.addEventListener('click',()=>{
settings.quickScrollReverse=!settings.quickScrollReverse;
saveSettings();
syncQuickScrollUI();
if(typeof _qsUpdateIcon==='function')_qsUpdateIcon();
toast(settings.quickScrollReverse?'已启用反向折返':'已关闭反向折返');
});
}
syncQuickScrollUI();
const smartScrollSwitch=$('#smartScrollSwitch');
function syncSmartScrollUI(){
if(smartScrollSwitch)smartScrollSwitch.setAttribute('aria-checked',settings.smartScroll!==false);
}
if(smartScrollSwitch){
smartScrollSwitch.addEventListener('click',()=>{
settings.smartScroll=!(settings.smartScroll!==false);
saveSettings();
syncSmartScrollUI();
toast(settings.smartScroll!==false?'已开启智能滚动':'已关闭智能滚动，改为仅在光标出界时校正');
});
}
syncSmartScrollUI();
/* @endregion */
/* @region 设置内部层级导航 */
let spSubPage=null;
/* 子页栈:设置里存在三级嵌套(数据页 -> 备份 -> 选择备份文件),
   只记"当前在哪一层"会让返回键从第三层直接跳回分类页。
   这里记下进入顺序,返回时逐层退;清空(回分类页/关闭设置)时一并丢弃。 */
let spSubStack=[];
function _spSyncHeadBtn(){
var headBtn=$('#spHeadBtn');
if(!headBtn)return;
var back=!!spSubPage||(_spMobileList()&&setOverlay.classList.contains('set-cat-open'));
if(back){headBtn.title='返回';headBtn.setAttribute('aria-label','返回');}
else{headBtn.title='关闭';headBtn.setAttribute('aria-label','关闭');}
}
_on($('#spHeadBtn'),'click',function(){
if(setOverlay.classList.contains('sp-search-active')){
exitSearchMode();
return;
}
if(spSubPage){if(!spBackUp())spBackToMain();}
else if(spBackToList()){return;}
else{closeSettings();}
});
function spGoTo(page,back){
var overlay=setOverlay;
if(!overlay)return;
if(!back){
if(page&&spSubPage&&spSubPage!==page)spSubStack.push(spSubPage);
if(!page)spSubStack.length=0;
}
if(page&&overlay.classList.contains('sp-search-active'))exitSearchMode();
if(spSubPage==='backup'&&page!=='backup'){
if(typeof _exitBackupSel==='function')_exitBackupSel();
if(typeof _closeBackupCtx==='function')_closeBackupCtx();
}
var _prevSub=spSubPage;
if(!page){
overlay.classList.remove('sp-show-nav','sp-show-lic','sp-show-backup','sp-show-backupset','sp-show-dm');
}
if(page==='nav'){
updateNavCards();
$('#spSubTitle').textContent='系统导航方式';
var navPage=$('#spPageNav');
if(navPage)navPage.scrollTop=0;
overlay.classList.add('sp-show-nav','sp-sub-active');
spSubPage='nav';
}else if(page==='lic'){
if(typeof renderLicList==='function')renderLicList();
$('#spSubTitle').textContent='第三方许可';
var licPage=$('#spPageLic');
if(licPage)licPage.scrollTop=0;
overlay.classList.add('sp-show-lic','sp-sub-active');
spSubPage='lic';
}else if(page==='personalize'){
$('#spSubTitle').textContent='个性化';
var pzPage=$('#spPagePersonalize');
if(pzPage)pzPage.scrollTop=0;
if(typeof fillIcons==='function')fillIcons(pzPage||overlay);
if(typeof initPersonalize==='function')initPersonalize();
overlay.classList.add('sp-sub-active');
spSubPage='personalize';
}else if(page==='backup'){
$('#spSubTitle').textContent='选择备份文件';
if(typeof enterBackupPage==='function')enterBackupPage();
overlay.classList.add('sp-show-backup','sp-sub-active');
spSubPage='backup';
}else if(page==='backupset'){
$('#spSubTitle').textContent='备份';
var bp=$('#spPageBackupSet');
if(bp)bp.scrollTop=0;
overlay.classList.add('sp-show-backupset','sp-sub-active');
spSubPage='backupset';
if(typeof BackupSettings!=='undefined'&&BackupSettings&&typeof BackupSettings.onEnter==='function')BackupSettings.onEnter();
}else if(page==='dm'){
$('#spSubTitle').textContent='数据管理';
var dp=$('#spPageDataManage');
if(dp)dp.scrollTop=0;
overlay.classList.add('sp-show-dm','sp-sub-active');
spSubPage='dm';
if(typeof DataManage!=='undefined'&&DataManage&&typeof DataManage.onEnter==='function')DataManage.onEnter();
}else if(page==='perm'){
$('#spSubTitle').textContent='应用权限';
var pp=$('#spPagePerm');
if(pp)pp.scrollTop=0;
overlay.classList.add('sp-sub-active');
spSubPage='perm';
if(typeof syncPermPage==='function')syncPermPage();
}else{
overlay.classList.remove('sp-sub-active');
spSubPage=null;
}
_spPaintSubLayers(_prevSub,page,!!back);
_spSyncHeadBtn();
}
/* 子页层级只在这里表达:目标页 is-on、它上面一层 is-back(左侧待命),
   其余层保持原样不动——这样"进入"是左移出+右滑入,"返回"是右滑出+左滑回,
   两个方向不会再共用同一套方向 */
function _spSubEl(id){
var map={nav:'spPageNav',lic:'spPageLic',personalize:'spPagePersonalize',backup:'spPageBackup',backupset:'spPageBackupSet',dm:'spPageDataManage',perm:'spPagePerm'};
return map[id]?document.getElementById(map[id]):null;
}
function _spResetSubLayers(){
['nav','lic','personalize','backup','backupset','dm','perm'].forEach(function(k){
var el=_spSubEl(k);
if(el)el.classList.remove('is-on','is-back');
});
}
function _spPaintSubLayers(prev,next,back){
if(!next){_spResetSubLayers();return;}
var to=_spSubEl(next);
if(!to)return;
var from=prev&&prev!==next?_spSubEl(prev):null;
if(from){
if(back)from.classList.remove('is-on');           /* 退场:回到右侧待命 */
else{from.classList.remove('is-on');from.classList.add('is-back');} /* 前进:向左移出 */
}
to.classList.remove('is-back');
to.classList.add('is-on');
}
/* @region 数据页的两个入口 */
/* 数据页本身只有两个入口:备份与数据管理,真正的操作都在子页里;
   子页用 spGoTo 统一滑入,返回键与标题由既有机制负责 */
/* 两个入口都是真 button(与"系统导航方式"同构):
   浏览器自带 Enter/Space 触发,不需要再做键盘适配;
   行本身不再挂 click,点行的空白处不会进子页,也就不会有"点了行却留在行上"的残留态 */
_on($('#backupEntryBtn'),'click',function(){spGoTo('backupset');if(typeof requestBackupAccess==='function')requestBackupAccess();});
_on($('#dataManageEntryBtn'),'click',function(){spGoTo('dm');if(typeof requestBackupAccess==='function')requestBackupAccess();});
/* @endregion */
/* 逐层返回:还有上层子页就退一层,否则回分类页。
   返回键与头部按钮都走这里,避免第三层直接跳回第一层 */
function spBackUp(){
if(!spSubStack.length)return false;
var prev=spSubStack.pop();
spGoTo(prev||null,true);
return true;
}
function spBackToMain(){
spSubStack.length=0;
_spResetSubLayers();
spGoTo(null);
blurActive();
requestAnimationFrame(function(){
var headBtn=document.getElementById('spHeadBtn');
if(headBtn&&document.activeElement===headBtn){
try{headBtn.blur();}catch(_){}
}
});
}
_on($('#navOpenBtn'),'click',function(){spGoTo('nav');});
_on($('#licOpenBtn'),'click',function(){spGoTo('lic');});
/* 应用权限子页:安全页「管理」进入;状态读原生桥接,行点击即申请,
   从系统设置返回后由 visibilitychange 复查(与引导页同一套权限源) */
_on($('#permManageBtn'),'click',function(){spGoTo('perm');syncPermPage();});
function syncPermPage(){
var box=$('#permPageList');
if(!box)return;
var rows=[
{kind:'notif',ico:'bell',label:'通知',desc:'备份完成、版本更新等提醒'},
{kind:'allfiles',ico:'folder',label:'所有文件访问',desc:'把备份保存到公共存储'},
{kind:'media',ico:'image',label:'照片与视频',desc:'从相册选择图片作为封面与插图'},
{kind:'install',ico:'dl',label:'安装未知应用',desc:'应用内直接更新版本'}
];
var html='';
for(var i=0;i<rows.length;i++){
var r=rows[i],ok=false;
try{ok=(typeof permNow==='function')?!!permNow(r.kind):false;}catch(e){}
html+='<button class="perm-row'+(ok?' is-on':'')+'" data-perm="'+r.kind+'" type="button">'+
'<span class="perm-ico" data-ico="'+r.ico+'"></span>'+
'<span class="perm-txt"><b>'+r.label+'</b><i>'+r.desc+'</i></span>'+
'<span class="perm-state">'+(ok?'已开启':'开启')+'</span>'+
'</button>';
}
box.innerHTML=html;
if(typeof fillIcons==='function')fillIcons(box);
}
_on($('#permPageList'),'click',function(e){
var btn=e.target.closest('.perm-row');
if(!btn)return;
if(typeof permRepair==='function'){permRepair(btn.getAttribute('data-perm'),syncPermPage);}
});
document.addEventListener('visibilitychange',function(){
if(document.visibilityState==='visible'&&$('#spPagePerm')&&$('#spPagePerm').classList.contains('is-on'))syncPermPage();
});
/* 项目仓库:外链复用「第三方许可」那条能力(js/features/licenses/licensesViewer.js 的 _licOpenUrl),
   打包环境交给系统浏览器打开,不在 WebView 内跳转;仅在能力缺失时退回 window.open */
function openRepoUrl(){
var url='https://github.com/wyc355147/NoteX';
if(typeof _licOpenUrl==='function'){_licOpenUrl(url);return;}
window.open(url,'_blank');
}
_on($('#repoOpenBtn'),'click',openRepoUrl);
/* 问题与建议:反馈渠道。点击整行 = 复制邮箱,随后给一个"去写信"的动作按钮。
   为什么默认是复制而不是直接拉起邮件:
   WebView 里的 mailto 经常被系统拦下或静默失败,用户会得到"点了没反应"的结论;
   复制在任何设备上都是确定成功的一步,想写信的人拿到地址即可,
   也方便把地址带到电脑上慢慢写。只有用户显式点"去写信"才尝试 mailto */
const FEEDBACK_MAIL='wyc_355147@petalmail.com';
/* 复制回退:剪贴板 API 在非安全上下文/旧 WebView 上不可用,
   退回到临时 textarea + execCommand;两条路都失败时返回 false,
   由调用方把地址原样显示出来,信息至少不会丢 */
function _copyFeedbackText(text){
function fallback(){
var ta=document.createElement('textarea');
ta.value=text;
ta.setAttribute('readonly','');
ta.style.position='fixed';
ta.style.top='-1000px';
ta.style.opacity='0';
var ok=false;
try{
document.body.appendChild(ta);
ta.select();
if(ta.setSelectionRange)ta.setSelectionRange(0,text.length);
ok=document.execCommand('copy');
}catch(e){ok=false;}
if(ta.parentNode)ta.parentNode.removeChild(ta);
return ok;
}
if(navigator.clipboard&&navigator.clipboard.writeText){
return navigator.clipboard.writeText(text).then(function(){return true;}).catch(function(){return fallback();});
}
return Promise.resolve(fallback());
}
function openFeedbackMail(){
var url='mailto:'+FEEDBACK_MAIL+'?subject='+encodeURIComponent('Note 𝗫 问题与建议');
if(typeof _licOpenUrl==='function'){_licOpenUrl(url);return;}
window.open(url,'_blank');
}
function copyFeedbackMail(){
_copyFeedbackText(FEEDBACK_MAIL).then(function(ok){
if(ok)toastAct('邮箱已复制','发邮件',openFeedbackMail);
else toast('邮箱：'+FEEDBACK_MAIL);
});
}
_on($('#feedbackRow'),'click',copyFeedbackMail);
/* 视口尺寸变化只做视觉同步,绝不终止搜索态。
   搜索态是显式的用户意图,只能由用户操作退出:再次点搜索按钮 / Esc / 返回键 /
   点结果跳转 / 关闭整个面板。任何"环境事件"(resize、输入法、边到边切换)
   都不该替用户决定退出搜索。
   此前这里在 innerWidth 跨越 840 断点时会调用 exitSearchMode,本意是处理
   移动/桌面两套搜索栏布局切换;但 Android WebView 在输入法弹起、状态栏
   边到边切换时,visualViewport 与 layout viewport 的换算会让 innerWidth
   出现瞬时抖动,一旦抖过断点就被误判为"布局切换",于是
   focus → 键盘弹起 → resize → exitSearchMode → blurActive → 键盘收起 →
   搜索框与输入法一起关闭,正是"点一下闪一下就一起关"的时序来源。
   断点切换后搜索态保持不变:输入事件委托本就同时接受移动与桌面两个 input id,
   用户直接点当前可见的搜索框继续输入即可,无需也不该重置状态。 */
_on(window,'resize',function(){
if(setOverlay.classList.contains('open')){
_spSyncHeadBtn();
_spSyncNavInit();
}
});
/* @endregion */
/* @region 设置分类切换 */
const SET_CATS=[
{id:'appearance',label:'外观与布局'},
{id:'editor',label:'编辑器'},
{id:'behavior',label:'行为'},
{id:'security',label:'安全'},
{id:'data',label:'数据'},
{id:'other',label:'其他'},
{id:'about',label:'关于'}
];
let spCat=null;
function _catEl(id){
for(var i=0;i<SET_CATS.length;i++){
if(SET_CATS[i].id!==id)continue;
var key=SET_CATS[i].id;
return document.getElementById('spCat'+key.charAt(0).toUpperCase()+key.slice(1));
}
return null;
}
function _catLabel(id){
for(var i=0;i<SET_CATS.length;i++){if(SET_CATS[i].id===id)return SET_CATS[i].label;}
return '设置';
}
function _spMobileList(){return innerWidth<840;}
function _spForceSettle(){
$$('.sp-page-cat.is-exiting').forEach(function(p){
p.classList.add('sp-page-instant');
p.classList.remove('is-exiting');
void p.offsetWidth;
p.classList.remove('sp-page-instant');
});
}
function setCategory(id,animate){
if(!id)return;
if(animate===undefined)animate=true;
if(!_spMobileList()&&id===spCat&&!spSubPage)return;
var prev=spCat;
spCat=id;
if(!_spMobileList()){
$$('.set-nav-item').forEach(function(b){b.classList.toggle('is-on',b.dataset.cat===id);});
}
/* 从子页(可能多层)直接切分类:委托 spGoTo(null) 走唯一退出出口。
   原实现在这里手写了一份清理(spSubPage/spSubStack/is-on/sp-show-*)却漏了
   sp-sub-active 与备份多选态,造成空白页与状态漂移。spGoTo(null) 会一并:
   退出备份多选(_exitBackupSel)、关长按菜单(_closeBackupCtx)、清子页栈、
   清 sp-sub-active 并重置子层 class。 */
if(spSubPage||spSubStack.length||setOverlay.classList.contains('sp-sub-active')){
setOverlay.classList.add('sp-notrans');
spGoTo(null);
setOverlay.classList.remove('sp-notrans');
}
_spForceSettle();
var inEl=_catEl(id);
var outEl=(prev&&prev!==id)?_catEl(prev):null;
var silent=!animate||_spMobileList();
if(silent)setOverlay.classList.add('sp-notrans');
if(outEl){
outEl.classList.remove('is-active');
if(!silent)outEl.classList.add('is-exiting');
}
if(inEl){
inEl.classList.add('is-active');
inEl.scrollTop=0;
}
var mt=setOverlay.querySelector('.sp-t-main');
if(mt)mt.textContent=_catLabel(id);
/* 从子页直接切分类后,.sp-t-sub 会残留上个子页的副标题(如"选择备份文件")。
   非子页态它虽被 CSS 设为 opacity:0 不可见,但状态不干净;这里一并清空,
   下次进子页时 spGoTo 会重新写入。 */
var st=setOverlay.querySelector('.sp-t-sub');
if(st)st.textContent='';
if(silent){
void setOverlay.offsetWidth;
setOverlay.classList.remove('sp-notrans');
}else if(outEl){
var ref=outEl;
setTimeout(function(){
ref.classList.add('sp-page-instant');
ref.classList.remove('is-exiting');
void ref.offsetWidth;
ref.classList.remove('sp-page-instant');
},420);
}
if(_spMobileList())setOverlay.classList.add('set-cat-open');
_spSyncHeadBtn();
}
function spBackToList(){
if(!_spMobileList())return false;
if(!setOverlay.classList.contains('set-cat-open'))return false;
setOverlay.classList.remove('set-cat-open');
_spSyncHeadBtn();
blurActive();
requestAnimationFrame(function(){
var hb=$('#spHeadBtn');
if(hb&&document.activeElement===hb){
try{hb.blur();}catch(_){}
}
});
return true;
}
_on($('#setNavClose'),'click',closeSettings);
/* @endregion */
/* @region 偏好应用 */
const mq=matchMedia('(prefers-color-scheme: dark)');
/* 主题应用统一委托给引导模块(js/core/themeBoot.js):
   1) 首屏脚本与这里的判定规则必须完全一致,否则会出现
      "首帧一个主题、bootApp 后又切到另一个主题"的双重切换;
   2) 偏好(auto/dark/light)与生效值一并明文落盘,
      lock.html / privacy.html 首帧即可取到,无需解密 settings;
   3) 系统主题监听、从后台返回的重新校验由模块统一持有(单点订阅),
      不再各处维护一份 matchMedia 监听,避免重复与遗漏。 */
function applyTheme(animate){
/* 生效值统一交给 ThemeBoot 解析:它内部优先取原生 uiMode,
   matchMedia 只作兜底——否则 auto 在 WebView 里永远停在浅色。
   显式选择(dark/light)时不依赖系统,直接采用设置值。 */
const eff=settings.theme!=='auto'?settings.theme
:(typeof ThemeBoot!=='undefined'&&ThemeBoot&&typeof ThemeBoot.sys==='function'
?ThemeBoot.sys()
:(mq.matches?'dark':'light'));
const bgColor=eff==='dark'?'#0F110F':'#F7F5F0';
if(typeof ThemeBoot!=='undefined'&&ThemeBoot&&typeof ThemeBoot.commit==='function'){
/* animate=true 仅用于用户主动切换:换色走平滑过渡,而不是瞬间闪现。
   系统主题变化走 onChange 回调,此处传 false——recheck 已经带过渡重绘过。 */
ThemeBoot.commit(eff,settings.theme,animate===true);
}else{
/* 引导模块缺失时的最小兜底:保持与旧版一致的外观行为 */
document.documentElement.dataset.theme=eff;
const mt=document.getElementById('metaTheme');
if(mt)mt.content=bgColor;
try{localStorage.setItem('yunji.theme',eff);}catch(e){}
}
if(!window.__yunjiOnboarding&&typeof native!=='undefined'&&native.barsTransparent)native.barsTransparent(eff==='dark',bgColor);
}
/* 系统主题切换、同源页面改写偏好、应用从后台返回等外部变化,
   经引导模块广播后统一刷新状态栏/导航栏等原生外观;
   广播只在生效值真正变化时触发,commit 不会回调,不存在递归 */
if(typeof ThemeBoot!=='undefined'&&ThemeBoot&&typeof ThemeBoot.onChange==='function'){
ThemeBoot.onChange(function(){applyTheme();});
}
function applyFont(){
editor.style.setProperty('--ed-fs',{sm:'13.5px',md:'15px',lg:'17px'}[settings.font]||'15px');
}
function applySide(){edSplit.dataset.side=settings.side;}
(function(){
const name=native.versionName();
const code=native.versionCode();
const el=$('#aboutVersion');
if(el){
if(name&&code) el.textContent=name+' ('+code+')';
else if(name) el.textContent=name;
else if(code) el.textContent=code;
else el.textContent='-';
}
})();
/* @endregion */