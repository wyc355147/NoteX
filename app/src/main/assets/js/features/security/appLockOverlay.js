/*
* @file       js/features/security/appLockOverlay.js
* @description 应用锁全屏遮罩：后台返回超时后展示，强制输入密码解锁
* @version     1.6.2
*/
'use strict';
/* @region 模块说明 */
/* 后台返回锁定采用内嵌全屏遮罩而非跳转 lock.html,理由:
   - 保护用户编辑状态;
   - 快速恢复;
   - 视觉一致性;
   - 安全性:遮罩 z-index 5000 高于所有浮层与 toast。
   切到后台时先 commit 落盘,确保未保存内容不丢失;
   事件穿透治理、键盘拦截、防枚举集成等见下方各区域注释。 */
/* @endregion */
/* @region 遮罩状态 */
var _alkOvHost=null;
var _alkOvInput='';
var _alkOvBusy=false;
var _alkOvLen=6;
var _alkOvInstalled=false;
var _alkOvBgTime=0;
var _alkOvLocked=false;
var _alkOvCountdownTimer=null;
var _alkOvVvBound=false;
/* @endregion */
/* @region 遮罩构建 */
function _alkOvBuild(){
if(_alkOvHost)return _alkOvHost;
var ov=document.createElement('div');
ov.className='applock-overlay';
ov.id='appLockOverlay';
ov.setAttribute('role','application');
ov.setAttribute('aria-label','应用已锁定');
/* 可聚焦:上锁时把焦点收到遮罩本身,切断与背后编辑器的焦点关系 */
ov.setAttribute('tabindex','-1');
ov.innerHTML=
'<div class="applock-overlay-stage">'+
'<div class="applock-overlay-hint">'+
'<div class="applock-overlay-dots" id="appLockOvDots"></div>'+
'<div class="applock-overlay-msg" id="appLockOvMsg"></div>'+
'</div>'+
'<div class="applock-overlay-pad" id="appLockOvPad"></div>'+
/* 忘记密码入口:后台返回这道锁此前只有数字键盘,用户一旦忘记密码就无路可走,
   只能去系统设置清数据。入口必须和启动锁页一致,否则同一件事在两处体验不同 */
'<button type="button" class="alk-forgot" id="appLockOvForgot">忘记密码？</button>'+
'</div>';
document.body.appendChild(ov);
var pad=ov.querySelector('#appLockOvPad');
var html='';
for(var i=1;i<=9;i++)html+='<button type="button" class="alk-pk" data-k="'+i+'">'+i+'</button>';
html+='<button type="button" class="alk-pk alk-pk-empty" tabindex="-1" aria-hidden="true"></button>';
html+='<button type="button" class="alk-pk" data-k="0">0</button>';
html+='<button type="button" class="alk-pk alk-pk-del" data-k="del" aria-label="删除">'+
'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 4H8l-7 8 7 8h13a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2z"/><line x1="18" y1="9" x2="12" y2="15"/><line x1="12" y1="9" x2="18" y2="15"/></svg>'+
'</button>';
pad.innerHTML=html;
pad.addEventListener('pointerdown',function(e){
var btn=e.target.closest('.alk-pk');
if(!btn||btn.classList.contains('alk-pk-empty'))return;
e.preventDefault();
if(_alkOvLocked)return;
var k=btn.dataset.k;
if(k){
_alkOvPress(k);
try{if(navigator.vibrate)navigator.vibrate(8);}catch(_){}
}
});
(function bindEventBlock(){
var types=[
'pointerdown','pointerup','pointermove','pointercancel',
'touchstart','touchmove','touchend','touchcancel',
'mousedown','mouseup','mousemove',
'click','dblclick','contextmenu',
'wheel'
];
types.forEach(function(t){
ov.addEventListener(t,function(e){
if(!ov.classList.contains('open'))return;
e.stopPropagation();
if(t==='touchmove'||t==='wheel'){
try{e.preventDefault();}catch(_){}
}
},false);
});
})();
var fg=ov.querySelector('#appLockOvForgot');
if(fg)fg.addEventListener('click',function(e){
e.preventDefault();
_alkOvForgot();
});
_alkOvHost=ov;
return ov;
}
/* @endregion */
/* @region 忘记密码(后台锁场景) */
/* 内嵌找回:不跳页面、不重载,保留用户原有编辑态 —— 与启动锁页跳转 index 的做法
   在这里反而是错的,因为本遮罩就长在应用内部。
   找回向导用 .applock-log(全屏滑入, z-index 270),而遮罩是 5000;
   临时把遮罩压到 260 让向导浮上来,期间底层依旧不可点。 */
function _alkOvForgot(){
if(!_alkOvHost)return;
if(typeof SecurityQuestionsUI!=='object'||typeof SecurityQuestions!=='object'||
typeof SecurityQuestions.has!=='function'){
if(typeof toast==='function')toast('找回功能未就绪，请稍后重试');
return;
}
if(!SecurityQuestions.has(SecurityQuestions.SCOPE_MAIN)){
if(typeof toast==='function')toast('尚未设置安全问题，无法找回');
return;
}
_alkOvHost.classList.add('recovering');
_alkOvStopCountdown();
/* 向导容器可能在上锁那一刻已被 inert(它在 body 顶层、不在遮罩内):
   inert 元素浏览器原生拒绝聚焦与点击,单靠事件放行是没用的,必须解掉 */
try{
var _sqp=document.getElementById('sqPanel');
if(_sqp&&_sqp.hasAttribute&&_sqp.hasAttribute('inert'))_sqp.removeAttribute('inert');
}catch(_){}
SecurityQuestionsUI.recoverWizard({scope:SecurityQuestions.SCOPE_MAIN}).then(function(ok){
if(!_alkOvHost)return;
_alkOvHost.classList.remove('recovering');
if(ok){
/* 重设成功:密码已换,会话直接放行,用户回到原来的编辑位置。
   不在这里弹 toast:找回向导内部 _sqSubmitRecover 已按空间给出
   「密码已重设 / 隐私密码已重设」的准确文案,这里再弹一次既是重复,
   还会用笼统的旧文案覆盖刚才那条准确提示,正是用户反馈的歧义来源。 */
appLockHideOverlay();
if(typeof appLockMarkSessionUnlocked==='function')appLockMarkSessionUnlocked();
}else{
/* 取消或失败:回到锁屏,键盘与倒计时照旧 */
if(appLockIsOverlayOpen()){
var st=appLockGetLockState();
if(st&&st.locked)_alkOvStartCountdown();
}
}
});
}
/* @endregion */
/* @region 可视区校准 */
/* 为什么必须校准:
   遮罩用 position:fixed + inset:0,钉的是 layout viewport。
   软键盘弹起时 layout viewport 不变,但真正能看见的只有上半屏;
   此时"居中"会把数字键盘推到可见区之外,用户在屏幕上看到的是一个
   只有圆点和提示、点哪儿都没反应的空浮层。
   用 visualViewport 把高度与偏移钉到真实可见区,并允许容器内滚动,
   键盘就一定在用户能看到、能点到的地方。
   另有兜底:若遮罩尺寸异常(极小的布局视口、宿主在后台时被压成 0),
   300ms 后按窗口尺寸强制纠正一次,避免留下一个不可操作的残层。 */
function _alkOvFitViewport(){
if(!_alkOvHost)return;
var vv=window.visualViewport;
var h=(vv&&vv.height)?vv.height:window.innerHeight;
var top=(vv&&vv.offsetTop)?vv.offsetTop:0;
if(h>0){
_alkOvHost.style.top=top+'px';
_alkOvHost.style.height=h+'px';
_alkOvHost.style.bottom='auto';
}
}
function _alkOvOnVvChange(){
if(!appLockIsOverlayOpen())return;
_alkOvFitViewport();
}
function _alkOvWatchViewport(on){
var vv=window.visualViewport;
if(!vv)return;
if(on){
if(_alkOvVvBound)return;
_alkOvVvBound=true;
vv.addEventListener('resize',_alkOvOnVvChange);
vv.addEventListener('scroll',_alkOvOnVvChange);
}else{
if(!_alkOvVvBound)return;
_alkOvVvBound=false;
vv.removeEventListener('resize',_alkOvOnVvChange);
vv.removeEventListener('scroll',_alkOvOnVvChange);
}
}
function _alkOvHealSize(){
if(!_alkOvHost||!appLockIsOverlayOpen())return;
var r=_alkOvHost.getBoundingClientRect();
/* 200px 是"绝不可能正常"的阈值:正常手机上遮罩必占满屏幕 */
if(r.width<200||r.height<200){
_alkOvHost.style.top='0px';
_alkOvHost.style.bottom='auto';
_alkOvHost.style.height=(window.innerHeight||document.documentElement.clientHeight||0)+'px';
_alkOvHost.style.width=(window.innerWidth||document.documentElement.clientWidth||0)+'px';
_alkOvFitViewport();
}
}
/* @endregion */
/* @region 遮罩渲染 */
function _alkOvRenderDots(){
if(!_alkOvHost)return;
var dots=_alkOvHost.querySelector('#appLockOvDots');
if(!dots)return;
var html='';
for(var i=0;i<_alkOvLen;i++){
html+='<span class="alk-dot'+(_alkOvInput.length>i?' filled':'')+'"></span>';
}
dots.innerHTML=html;
}
function _alkOvShowError(msg){
if(!_alkOvHost)return;
var msgEl=_alkOvHost.querySelector('#appLockOvMsg');
var dots=_alkOvHost.querySelector('#appLockOvDots');
if(msgEl){msgEl.textContent=msg;msgEl.classList.add('show');msgEl.classList.remove('countdown');}
if(dots){
dots.classList.remove('error');
void dots.offsetWidth;
dots.classList.add('error');
}
setTimeout(function(){if(dots)dots.classList.remove('error');},900);
}
function _alkOvShowCountdown(msg){
if(!_alkOvHost)return;
var msgEl=_alkOvHost.querySelector('#appLockOvMsg');
if(msgEl){msgEl.textContent=msg;msgEl.classList.add('show');msgEl.classList.add('countdown');}
}
function _alkOvClearMsg(){
if(!_alkOvHost)return;
var msgEl=_alkOvHost.querySelector('#appLockOvMsg');
if(msgEl){msgEl.classList.remove('show');msgEl.classList.remove('countdown');}
}
function _alkOvPress(k){
if(_alkOvBusy)return;
if(_alkOvLocked)return;
if(k==='del'){
if(_alkOvInput.length>0){
_alkOvInput=_alkOvInput.slice(0,-1);
_alkOvRenderDots();
}
return;
}
if(!/^[0-9]$/.test(k))return;
if(_alkOvInput.length>=_alkOvLen)return;
_alkOvClearMsg();
_alkOvInput+=k;
_alkOvRenderDots();
if(_alkOvInput.length===_alkOvLen){
_alkOvBusy=true;
setTimeout(_alkOvSubmit,120);
}
}
async function _alkOvSubmit(){
if(_alkOvBusy!==true)return;
var s0=appLockGetLockState();
if(s0.locked){
_alkOvBusy=false;
_alkOvInput='';
_alkOvRenderDots();
_alkOvStartCountdown();
return;
}
var pin=_alkOvInput;
/* 遮罩场景为真正的"解锁",失败计入通知(trackNotice 默认 true) */
var r=await appLockVerifyAndRecord(pin);
if(r.ok){
appLockHideOverlay();
appLockMarkSessionUnlocked();
/* 失败计数按"一次上锁→解锁"统计,不跨周期累积:
   达到提醒阈值才交给安全提醒流程(弹窗关闭后由它清零);
   没达到就在这里直接清掉,下次上锁重新从 0 开始计,
   否则用户累计失败三次之后每次解锁都会被提醒一次 */
if(typeof appLockShouldNotice==='function'&&appLockShouldNotice()){
/* 延迟 320ms 等待遮罩退场动画完成后弹出,避免视觉重叠 */
setTimeout(function(){
if(typeof checkAppLockNotice==='function')checkAppLockNotice();
},320);
}else if(typeof appLockClearFailNotice==='function'){
appLockClearFailNotice();
}
return;
}
_alkOvInput='';
_alkOvBusy=false;
_alkOvRenderDots();
if(r.locked){
_alkOvStartCountdown();
}else{
_alkOvShowError('密码错误，还可尝试 '+r.remaining+' 次');
}
}
/* @endregion */
/* @region 倒计时 */
function _alkOvStartCountdown(){
if(_alkOvCountdownTimer){clearInterval(_alkOvCountdownTimer);_alkOvCountdownTimer=null;}
var tick=function(){
var s=appLockGetLockState();
if(!s.locked){
_alkOvStopCountdown();
_alkOvLocked=false;
var pad=_alkOvHost?_alkOvHost.querySelector('#appLockOvPad'):null;
var dots=_alkOvHost?_alkOvHost.querySelector('#appLockOvDots'):null;
if(pad)pad.classList.remove('is-locked');
if(dots)dots.classList.remove('dim');
_alkOvInput='';
_alkOvRenderDots();
_alkOvClearMsg();
return;
}
_alkOvLocked=true;
var pad2=_alkOvHost?_alkOvHost.querySelector('#appLockOvPad'):null;
var dots2=_alkOvHost?_alkOvHost.querySelector('#appLockOvDots'):null;
if(pad2)pad2.classList.add('is-locked');
if(dots2)dots2.classList.add('dim');
_alkOvShowCountdown('请等待 '+appLockFormatRemain(s.remainMs));
};
tick();
_alkOvCountdownTimer=setInterval(tick,1000);
}
function _alkOvStopCountdown(){
if(_alkOvCountdownTimer){clearInterval(_alkOvCountdownTimer);_alkOvCountdownTimer=null;}
}
/* @endregion */
/* @region 显示与隐藏 */
function appLockShowOverlay(){
/* 回前台锁屏前先同步一次主题:
   遮罩层与数字键盘全部取自 CSS 变量,而应用在后台期间系统主题可能已切换
   (auto 偏好),matchMedia 的 change 事件在部分 WebView 的后台状态下不会及时派发,
   若直接建层,用户会先看到旧主题的密码键盘、随后才跳变到当前主题;
   ThemeBoot.sync 为纯同步解析 + 无过渡重绘,可在建层之前完成修正 */
try{
if(window.ThemeBoot&&typeof ThemeBoot.sync==='function')ThemeBoot.sync();
}catch(e){}
_alkOvBuild();
_alkOvInput='';
_alkOvBusy=false;
_alkOvLocked=false;
_alkOvRenderDots();
_alkOvClearMsg();
_alkOvHost.classList.add('open');
/* 先按真实可视区钉尺寸再上锁:顺序反了会有一帧"按 layout viewport 居中"的错位 */
_alkOvFitViewport();
_alkOvWatchViewport(true);
setTimeout(_alkOvHealSize,300);
/* 用专属类而不复用 body.locked:locked 是全项目"某层全屏浮层打开"的共用标记,
   编辑器/取色器/邮件阅读/引导页都会 remove 它,上锁期间被谁摘掉就等于放开了滚动 */
document.body.classList.add('applock-open');
/* 先封锁再收焦点:顺序反了会在 blur 与 focus 之间留一个事件窗口 */
_alkOvSeal();
_alkOvInertOn();
_alkOvBlurActive();
var s=appLockGetLockState();
if(s.locked){
_alkOvStartCountdown();
}
}
function appLockHideOverlay(){
if(!_alkOvHost)return;
_alkOvStopCountdown();
_alkOvHost.classList.remove('open');
/* 清掉内联尺寸,避免下次以旧可视区高度打开 */
_alkOvHost.style.top='';
_alkOvHost.style.height='';
_alkOvHost.style.bottom='';
_alkOvHost.style.width='';
_alkOvWatchViewport(false);
document.body.classList.remove('applock-open');
_alkOvUnseal();
_alkOvInertOff();
_alkOvLocked=false;
/* 解锁后把焦点还给上锁前的元素:用户是从编辑器被锁住的,解锁就该回到原处;
   否则焦点留在一个已移除 open 类的遮罩上,keydown 全落空、点哪都没反应 */
try{
var pf=_alkOvPrevFocus;
_alkOvPrevFocus=null;
/* 只把焦点还给"非输入类"元素(按钮/卡片等):输入的恢复等于立刻把软键盘拉起来,
   而解锁后紧跟着可能要弹安全提醒,键盘一起就把弹窗顶掉了;
   用户想继续写,点一下正文即可,不需要我们替他决定 */
var pfTag=pf&&pf.tagName?pf.tagName:'';
var pfInput=(pfTag==='TEXTAREA'||pfTag==='INPUT'||pfTag==='SELECT');
if(pf&&!pfInput&&pf!==document.body&&pf.isConnected!==false&&typeof pf.focus==='function'){
setTimeout(function(){try{pf.focus();}catch(e){}},60);
}else{
try{if(document.activeElement&&typeof document.activeElement.blur==='function')document.activeElement.blur();}catch(e){}
}
}catch(e){}
}
function appLockIsOverlayOpen(){
return !!(_alkOvHost&&_alkOvHost.classList.contains('open'));
}
/* @endregion */
/* @region 指针与焦点的封锁 */
/* 只靠 stopPropagation 不够:它只拦冒泡,既拦不住捕获阶段先跑的监听,
   也拦不住浏览器的默认行为(焦点回到背后 textarea、唤起软键盘、选中文本、滚动)。
   但真正造成"点屏幕就弹输入法"的根因更直接:上锁那一刻背后的 textarea 仍是
   activeElement,软键盘从未收起——遮罩把点击吃掉只是让它看起来"没响应",
   输入法却还挂在屏幕上,用户一碰就以为是穿透。
   因此这里做三件事:①上锁时主动 blur 并把焦点收到遮罩;②document 捕获阶段
   统一收口指针类事件(遮罩内放行数字键、只阻止选择/滚动这类默认行为);
   ③focusin 守卫,焦点一旦跑到遮罩外立刻抢回。 */
var _ALK_SEAL_TYPES=['pointerdown','pointerup','pointermove','pointercancel',
'touchstart','touchmove','touchend','touchcancel',
'mousedown','mouseup','mousemove','click','dblclick','contextmenu',
'wheel','dragstart','selectstart'];
var _alkOvPrevFocus=null;
var _alkOvSealed=false;
function _alkOvInOverlay(t){
try{return !!(_alkOvHost&&t&&(_alkOvHost===t||(_alkOvHost.contains&&_alkOvHost.contains(t))));}catch(e){return false;}
}
/* 锁屏层:上锁期间唯一允许交互的"层"。
   遮罩只是这一层的一部分 —— 找回密码向导(.applock-log)、密码输入对话框
   (.applock-dlg-wrap)、轻提示(.toasts) 都长在遮罩之上,用户必须能点、能聚焦、
   能调出输入法。此前的封锁只认"在不在遮罩 DOM 里",于是向导一旦弹出就落在
   "层外":点击被 stopImmediatePropagation 吞掉、焦点被抢回遮罩、输入法弹不出来,
   "忘记密码"这条自助出口被自己的防穿透机制彻底封死 —— 表现为整页点什么都
   没反应。防的是"穿透到背后",不是"锁屏层内不许交互"。 */
function _alkOvInLockLayer(t){
if(!t)return false;
if(_alkOvInOverlay(t))return true;
try{
if(t.closest&&t.closest('.applock-log,.applock-dlg-wrap,.toasts'))return true;
}catch(e){}
return false;
}
/* 是否正在锁屏层内的输入框中打字:这类元素的键盘事件必须原样放行,
   否则找回向导里"输入安全问题答案""设置新密码"同样打不出字 */
function _alkOvIsTyping(t){
if(!t)return false;
try{
if(!_alkOvInLockLayer(t))return false;
if(t.isContentEditable==='true')return true;
var tag=t.tagName;
return tag==='INPUT'||tag==='TEXTAREA'||tag==='SELECT';
}catch(e){return false;}
}
function _alkOvBlurActive(){
/* 焦点交还给遮罩:否则背后 textarea 保持聚焦,软键盘不会收起 */
try{
var ae=document.activeElement;
if(ae&&ae!==document.body&&ae!==document.documentElement&&ae!==_alkOvHost){
_alkOvPrevFocus=ae;
if(typeof ae.blur==='function')ae.blur();
}
}catch(e){}
try{if(_alkOvHost)_alkOvHost.focus();}catch(e){}
}
function _alkOvOnFocusIn(e){
if(!appLockIsOverlayOpen())return;
if(_alkOvInLockLayer(e.target))return;
/* 焦点跑到遮罩外的任何元素(典型是背后编辑器)都立刻收回 */
try{e.stopPropagation();}catch(_){}
try{e.preventDefault();}catch(_){}
/* preventDefault 拦不住已经发生的 focus,必须在下一拍把焦点抢回来;
   同步再 focus 一次有时会被同一次焦点切换流程吞掉,故双管齐下 */
try{if(_alkOvHost)_alkOvHost.focus();}catch(_){}
try{setTimeout(function(){if(appLockIsOverlayOpen()&&_alkOvHost&&document.activeElement!==_alkOvHost)_alkOvHost.focus();},0);}catch(_){}
}
function _alkOvOnSeal(e){
if(!appLockIsOverlayOpen())return;
var t=e.target;
if(_alkOvInLockLayer(t)){
/* 锁屏层内:点击、聚焦全部放行(数字键、忘记密码、向导里的输入框与按钮都要能响应)。
   只压住会改变位置或选中的默认行为 —— 层内滚动会让数字键漂移,
   长按选中会浮出系统菜单,这些仍然要挡。 */
if(e.type==='wheel'||e.type==='touchmove'||e.type==='selectstart'||e.type==='dragstart'||e.type==='contextmenu'){
try{e.preventDefault();}catch(_){}
}
return;
}
/* 目标在锁屏层之外(背后真正的内容):吞掉,连同默认行为 */
e.stopImmediatePropagation();
try{e.preventDefault();}catch(_){}
}
/* inert:让 body 下的其它顶层容器整体"不可聚焦、不可点击、不可被读屏访问"。
   这是 modal 的标准做法(比逐个事件拦截更彻底):浏览器原生就拒绝把焦点
   移进去,程序化的 el.focus() 也一样被拒——事件拦截做不到这一点。
   不支持 inert 的旧内核上退化成上方的捕获拦截,不会更差。 */
var _alkOvInerted=[];
function _alkOvInertOn(){
try{
var kids=document.body.children;
for(var i=0;i<kids.length;i++){
var el=kids[i];
if(!el||el===_alkOvHost)continue;
if(el.classList&&(el.classList.contains('applock-overlay')||el.classList.contains('applock-log')||el.classList.contains('applock-dlg-wrap')||el.classList.contains('toasts')))continue;
if(el.hasAttribute&&el.hasAttribute('inert'))continue;
if(el.setAttribute){el.setAttribute('inert','');_alkOvInerted.push(el);}
}
}catch(e){}
}
function _alkOvInertOff(){
for(var i=0;i<_alkOvInerted.length;i++){
try{if(_alkOvInerted[i].removeAttribute)_alkOvInerted[i].removeAttribute('inert');}catch(e){}
}
_alkOvInerted.length=0;
}
function _alkOvSeal(){
if(_alkOvSealed)return;
_alkOvSealed=true;
for(var i=0;i<_ALK_SEAL_TYPES.length;i++){
document.addEventListener(_ALK_SEAL_TYPES[i],_alkOvOnSeal,true);
}
document.addEventListener('focusin',_alkOvOnFocusIn,true);
}
function _alkOvUnseal(){
if(!_alkOvSealed)return;
_alkOvSealed=false;
for(var i=0;i<_ALK_SEAL_TYPES.length;i++){
document.removeEventListener(_ALK_SEAL_TYPES[i],_alkOvOnSeal,true);
}
document.removeEventListener('focusin',_alkOvOnFocusIn,true);
}
/* @endregion */
/* @region 键盘事件拦截 */
document.addEventListener('keydown',function(e){
if(!appLockIsOverlayOpen())return;
/* 向导里的输入框必须能正常打字:键盘拦截只针对"遮罩自己的数字键输入",
   不能把找回密码的唯一出口一起封死 */
if(_alkOvIsTyping(e.target))return;
e.stopImmediatePropagation();
if(_alkOvBusy||_alkOvLocked){e.preventDefault();return;}
if(e.key>='0'&&e.key<='9'){e.preventDefault();_alkOvPress(e.key);return;}
if(e.key==='Backspace'){e.preventDefault();_alkOvPress('del');return;}
e.preventDefault();
},true);
document.addEventListener('keyup',function(e){
if(!appLockIsOverlayOpen())return;
if(_alkOvIsTyping(e.target))return;
e.stopImmediatePropagation();
e.preventDefault();
},true);
document.addEventListener('keypress',function(e){
if(!appLockIsOverlayOpen())return;
if(_alkOvIsTyping(e.target))return;
e.stopImmediatePropagation();
e.preventDefault();
},true);
/* @endregion */
/* @region 后台锁定监听 */
function appLockInstallBgLock(){
if(_alkOvInstalled)return;
_alkOvInstalled=true;
document.addEventListener('visibilitychange',function(){
if(document.visibilityState==='hidden'){
try{
if(typeof editing!=='undefined'&&editing){
if(typeof saveTimer!=='undefined'&&saveTimer){
clearTimeout(saveTimer);saveTimer=null;
}
if(typeof commit==='function')commit(true);
}
}catch(_){}
_alkOvBgTime=Date.now();
}else if(document.visibilityState==='visible'){
if(!_alkOvBgTime)return;
if(!appLockIsEnabled()){_alkOvBgTime=0;return;}
if(appLockIsOverlayOpen()){_alkOvBgTime=0;return;}
var t=appLockGetBgTimeout();
if(t<0){_alkOvBgTime=0;return;}
var elapsed=Date.now()-_alkOvBgTime;
_alkOvBgTime=0;
if(elapsed>=t){
appLockClearSession();
appLockShowOverlay();
}
}
});
}
appLockInstallBgLock();
/* @endregion */