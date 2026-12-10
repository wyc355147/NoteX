/*
* @file       js/features/security/appLockSettings.js
* @description 设置-安全分类：应用锁、改密码、后台锁定与失败记录
* @version     2.2.4
*/
'use strict';
/* @region 应用锁设置 UI */
/* 备份文件保护行在应用锁启用时动态注入,避免与 settingsSkeleton 装配区域耦合;
   注入时机:_appLockSyncUI 的首次调用(bootApp 后设置面板打开时触发);
   幂等:注入前检查 #appLockBackupSwitch 是否存在 */
function _ensureBackupProtectRow(){
var detail=document.getElementById('appLockDetail');
if(!detail)return;
var inner=detail.querySelector('.set-sub-inner');
if(!inner)return;
if(inner.querySelector('#appLockBackupSwitch'))return;
inner.insertAdjacentHTML('beforeend',
'<div class="set-row">'+
'<div class="set-row-main">'+
'<div><div class="lab">备份文件保护</div><div class="sub">导出的备份需输入密码才能恢复</div></div>'+
'</div>'+
'<button class="switch" id="appLockBackupSwitch" role="switch" aria-checked="true"><i></i></button>'+
'</div>'
);
var sw=document.getElementById('appLockBackupSwitch');
if(sw&&typeof appLockGetBackupProtect==='function'){
sw.setAttribute('aria-checked',appLockGetBackupProtect()?'true':'false');
}
}
function _appLockSyncUI(){
_ensureBackupProtectRow();
var sw=document.getElementById('appLockSwitch');
var detail=document.getElementById('appLockDetail');
var on=appLockIsEnabled();
if(sw)sw.setAttribute('aria-checked',on?'true':'false');
if(detail)detail.classList.toggle('is-open',on);
_appLockSyncBgLabel();
var bsw=document.getElementById('appLockBackupSwitch');
if(bsw&&typeof appLockGetBackupProtect==='function'){
bsw.setAttribute('aria-checked',appLockGetBackupProtect()?'true':'false');
}
}
function _appLockBgLabel(t){
if(t<0)return '永不';
if(t===0)return '立即';
if(t<60000)return Math.round(t/1000)+' 秒';
if(t<3600000)return Math.round(t/60000)+' 分钟';
return Math.round(t/3600000)+' 小时';
}
function _appLockSyncBgLabel(){
var el=document.getElementById('appLockBgTxt');
if(!el)return;
el.textContent=_appLockBgLabel(appLockGetBgTimeout());
}
function bindAppLockSettings(){
_ensureBackupProtectRow();
_appLockSyncUI();
_on($('#appLockSwitch'),'click',async function(){
var on=appLockIsEnabled();
if(on){
var ok=await _appLockPromptVerify('请输入当前密码');
if(!ok)return;
if(!appLockDisable()){toast('关闭失败');return;}
appLockClearSession();
_appLockSyncUI();
toast('应用锁已关闭');
}else{
var pin=await _appLockPromptSet('设置密码','请再次输入密码');
if(pin===null)return;
/* 零知识:启用应用锁后强制设置安全问题(忘记密码的唯一解锁路径) */
if(typeof SecurityQuestionsUI==='object'&&!SecurityQuestions.has(SecurityQuestions.SCOPE_MAIN)){
var okQ=await SecurityQuestionsUI.setupWizard({scope:SecurityQuestions.SCOPE_MAIN,password:pin,mandatory:true});
/* 只有"环境不支持零知识加密"这类不可恢复失败才会走到这里:
   此时密码已经落盘但凭证建不起来,必须立刻回滚,否则忘记密码即永久锁死 */
if(!okQ){appLockDisable();toast('当前环境无法保存安全问题，应用锁未开启');return;}
}
appLockMarkSessionUnlocked();
_appLockSyncUI();
toast('应用锁已开启');
}
});
_on($('#appLockChangeBtn'),'click',async function(){
await _appLockChangeFlow();
});
/* 修改安全问题:验证当前密码后重设问题与答案(DEK 不变,旧备份仍可解) */
_on($('#appLockEditQuestionsBtn'),'click',async function(){
if(typeof SecurityQuestionsUI!=='object'||!SecurityQuestions.has(SecurityQuestions.SCOPE_MAIN)){
toast('尚未设置安全问题，无法修改');return;
}
await SecurityQuestionsUI.editWizard({scope:SecurityQuestions.SCOPE_MAIN});
});
/* 忘记密码:通过安全问题验证身份重设应用锁密码 */
_on($('#appLockForgotBtn'),'click',async function(){
if(typeof SecurityQuestionsUI!=='object'||!SecurityQuestions.has(SecurityQuestions.SCOPE_MAIN)){
toast('尚未设置安全问题，无法找回');return;
}
await SecurityQuestionsUI.recoverWizard({scope:SecurityQuestions.SCOPE_MAIN});
});
_on($('#appLockBgBtn'),'click',function(e){
e.stopPropagation();
openAppLockBgMenu();
});
/* 备份文件保护开关:
   开启无需验证(提升安全级别);
   关闭需验证本地密码(降低安全级别需确认身份);
   验证失败不触发防枚举、不写日志(设置内身份确认语义) */
_on($('#appLockBackupSwitch'),'click',async function(){
if(typeof appLockGetBackupProtect!=='function'||typeof appLockSetBackupProtect!=='function')return;
var cur=appLockGetBackupProtect();
if(cur){
var ok=await _appLockPromptVerify('请输入当前密码');
if(!ok)return;
if(!appLockSetBackupProtect(false)){toast('操作失败');return;}
_appLockSyncUI();
toast('已关闭备份文件保护');
}else{
if(!appLockSetBackupProtect(true)){toast('操作失败');return;}
_appLockSyncUI();
toast('已开启备份文件保护');
}
});
}
/* @endregion */
/* @region 后台锁定下拉菜单 */
var _appLockBgMenuInjected=false;
function _injectAppLockBgMenu(){
if(_appLockBgMenuInjected)return;
if($('#appLockBgMenu')){_appLockBgMenuInjected=true;return;}
var m=document.createElement('div');
m.className='share-menu';
m.id='appLockBgMenu';
m.setAttribute('role','menu');
m.innerHTML=
'<button class="mo ripple" data-bg-val="0" role="menuitem"><span class="mo-check" data-ico="check"></span>立即</button>'+
'<button class="mo ripple" data-bg-val="30000" role="menuitem"><span class="mo-check" data-ico="check"></span>30 秒</button>'+
'<button class="mo ripple" data-bg-val="60000" role="menuitem"><span class="mo-check" data-ico="check"></span>1 分钟</button>'+
'<button class="mo ripple" data-bg-val="300000" role="menuitem"><span class="mo-check" data-ico="check"></span>5 分钟</button>'+
'<button class="mo ripple" data-bg-val="1800000" role="menuitem"><span class="mo-check" data-ico="check"></span>30 分钟</button>'+
'<button class="mo ripple" data-bg-val="-1" role="menuitem"><span class="mo-check" data-ico="check"></span>永不</button>';
document.body.appendChild(m);
if(typeof fillIcons==='function')fillIcons(m);
m.addEventListener('click',_onAppLockBgMenuClick);
addEventListener('resize',_onAppLockBgResize);
_appLockBgMenuInjected=true;
}
function _syncAppLockBgMenuChecks(){
var m=$('#appLockBgMenu');
if(!m)return;
var cur=appLockGetBgTimeout();
m.querySelectorAll('[data-bg-val]').forEach(function(b){
b.classList.toggle('is-on',parseInt(b.dataset.bgVal,10)===cur);
});
}
function openAppLockBgMenu(){
_injectAppLockBgMenu();
var m=$('#appLockBgMenu');
var btn=$('#appLockBgBtn');
if(!m||!btn)return;
if(m.classList.contains('open')){closeAppLockBgMenu();return;}
_syncAppLockBgMenuChecks();
if(typeof positionMenuAtAnchor==='function'){
var so=$('#setOverlay');
var boundEl=so?so.querySelector('.sheet-panel'):null;
positionMenuAtAnchor(m,btn,boundEl);
}else{
var r=btn.getBoundingClientRect();
m.style.left=r.left+'px';
m.style.top=(r.bottom+8)+'px';
}
m.classList.add('open');
btn.classList.add('open');
btn.setAttribute('aria-expanded','true');
/* 返回键与外部点击交给浮层栈,与分享方式/回收站保留期两个菜单共用同一套规则 */
if(typeof popoverRegister==='function')popoverRegister(m,closeAppLockBgMenu,{anchor:btn,closeOnScroll:true});
}
function closeAppLockBgMenu(){
var m=$('#appLockBgMenu');
var btn=$('#appLockBgBtn');
if(m)m.classList.remove('open');
if(m&&typeof popoverUnregister==='function')popoverUnregister(m);
if(btn){
btn.classList.remove('open');
btn.setAttribute('aria-expanded','false');
}
}
function _onAppLockBgMenuClick(e){
var b=e.target.closest('[data-bg-val]');
if(!b)return;
var v=parseInt(b.dataset.bgVal,10);
if(isNaN(v))return;
appLockSetBgTimeout(v);
_appLockSyncBgLabel();
_syncAppLockBgMenuChecks();
closeAppLockBgMenu();
toast('后台锁定已设为 '+_appLockBgLabel(v));
}
/* 外部点击与外部滚动关闭已统一交给 js/interaction/popover.js 的浮层栈,
   原先的 _onAppLockBgOutside/_onAppLockBgScroll 已删除 */
function _onAppLockBgResize(){
var m=$('#appLockBgMenu');
if(!m||!m.classList.contains('open'))return;
var btn=$('#appLockBgBtn');
if(!btn)return;
if(typeof positionMenuAtAnchor==='function'){
var so=$('#setOverlay');
var boundEl=so?so.querySelector('.sheet-panel'):null;
positionMenuAtAnchor(m,btn,boundEl);
}
}
/* @endregion */
/* @region 失败通知弹窗 */
/* 触发时机:bootApp 完成或 appLockOverlay 解锁成功后;
   触发条件:appLockShouldNotice() 返回 true;
   弹窗后清除失败通知标记(仅抑制重复弹窗),不清理日志;
   日志的清理时机:弹窗关闭时(任意出口),详见 closeAppLockNotice;
   残留日志兜底清理:checkAppLockNotice 在不需弹窗时主动清空日志,
     防止应用被系统回收后旧会话日志跨会话累积;
   视觉复用 .dlg-wrap / .dlg 体系,简洁至上:不含图标;
   文本结构:
     第一段:客观事实陈述;
     第二段:安全场景(非本人操作)的警示与紧急建议,
       "不是您本人"以 <strong class="applock-warn-text"> 包裹为红字;
     第三段:体验场景(本人但记忆困难)的软性提示,
       以星号前缀 + 灰色斜体小字呈现,视觉上为附注性质;
   标题使用 --danger 色强调"安全警示"语义;
   事件穿透拦截与遮罩层一致,杜绝滚动/点击穿透 */
var _appLockNoticeInjected=false;
function _injectAppLockNotice(){
if(_appLockNoticeInjected)return;
if($('#appLockNoticeWrap')){_appLockNoticeInjected=true;return;}
var wrap=document.createElement('div');
wrap.className='dlg-wrap';
wrap.id='appLockNoticeWrap';
wrap.innerHTML=
'<div class="dlg applock-notice-dlg" role="dialog" aria-modal="true" aria-labelledby="appLockNoticeTitle">'+
'<h3 class="applock-notice-title" id="appLockNoticeTitle">安全提醒</h3>'+
'<div class="applock-notice-body">'+
'<p>检测到近期多次密码输入失败后成功解锁。</p>'+
'<p>如果这些操作<strong class="applock-warn-text">不是您本人</strong>，密码可能存在泄露风险，建议立即修改密码以保护笔记安全。</p>'+
'<p class="applock-notice-tip">若密码不易记忆，可考虑更换为更易记的密码</p>'+
'</div>'+
'<div class="dlg-acts">'+
'<button class="btn ripple" id="appLockNoticeLater">稍后再说</button>'+
'<button class="btn ripple" id="appLockNoticeLog">查看记录</button>'+
'<button class="btn btn-accent ripple" id="appLockNoticeChange">修改密码</button>'+
'</div>'+
'</div>';
document.body.appendChild(wrap);
_on($('#appLockNoticeLater'),'click',function(){closeAppLockNotice();});
_on($('#appLockNoticeLog'),'click',function(){openAppLockLog();});
_on($('#appLockNoticeChange'),'click',async function(){
closeAppLockNotice();
/* 与设置页"修改密码"走同一条原子流程:这里同样需要旧密码明文
   才能把安全问题凭证库一起换包装。少了这一步,锁密码换了、凭证库还是旧密码,
   导出的零知识备份就再也解不开——因此不能再图省事只改锁密码。 */
var changed=await _appLockChangeFlow();
if(!changed)return;
appLockMarkSessionUnlocked();
_appLockSyncUI();
});
wrap.addEventListener('click',function(e){
if(e.target===wrap)closeAppLockNotice();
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
wrap.addEventListener(t,function(e){
if(!wrap.classList.contains('open'))return;
e.stopPropagation();
if(t==='touchmove'||t==='wheel'){
try{e.preventDefault();}catch(_){}
}
},false);
});
})();
_appLockNoticeInjected=true;
}
function openAppLockNotice(){
_injectAppLockNotice();
var w=$('#appLockNoticeWrap');
if(!w)return;
w.classList.add('open');
}
/* 关闭通知弹窗:
   无论从哪个出口关闭(稍后再说/修改密码/点击遮罩/系统返回键),
   本段"失败记录"视为已消费,立即清空日志;
   该设计保证日志生命周期严格对应"从首次失败到成功解锁"的完整故事,
   不跨会话堆积,符合用户预期;
   日志面板若仍处于打开状态,先关闭再清空 */
function closeAppLockNotice(){
var w=$('#appLockNoticeWrap');
if(w)w.classList.remove('open');
closeAppLockLog();
if(typeof appLockClearFailLog==='function')appLockClearFailLog();
}
/* 启动检查:
   - 需弹窗:延迟 320ms 打开,等待主界面或遮罩退场动画完成;
   - 不需弹窗:主动清理残留日志,
     防止应用在弹窗未关闭时被系统回收导致日志跨会话累积 */
function checkAppLockNotice(){
if(!appLockShouldNotice()){
var alkNotice=document.getElementById('appLockNoticeWrap');
if(!alkNotice||!alkNotice.classList.contains('open')){
if(typeof appLockClearFailLog==='function')appLockClearFailLog();
}
return;
}
if(!appLockIsEnabled()){appLockClearFailNotice();return;}
setTimeout(function(){
appLockClearFailNotice();
openAppLockNotice();
},320);
}
/* @endregion */
/* @region 失败记录面板 */
/* 全屏滑入式面板,复用设置面板子页(.sp-page-sub)的统一动画范式:
   - 初始状态 transform:translateX(100%),visibility:hidden;
   - 打开状态 transform:translateX(0),visibility:visible;
   - 过渡曲线 var(--md-emphasized) 400ms,与项目其他滑入面板严格一致;
   - z-index 270,高于通知弹窗(260),低于 toast(2600);
   内容区:按时间倒序展示失败记录;
   顶部仅有返回按钮,无清空按钮:
     日志随弹窗关闭自动清空,手动清空属冗余操作,移除后界面更简洁 */
var _appLockLogInjected=false;
function _injectAppLockLog(){
if(_appLockLogInjected)return;
if($('#appLockLog')){_appLockLogInjected=true;return;}
var el=document.createElement('div');
el.className='applock-log';
el.id='appLockLog';
el.setAttribute('role','dialog');
el.setAttribute('aria-modal','true');
el.setAttribute('aria-label','失败记录');
el.innerHTML=
'<header class="applock-log-head">'+
'<button class="ibtn ripple" id="appLockLogBack" title="返回" aria-label="返回">'+
'<span data-ico="back"></span>'+
'</button>'+
'<h2>失败记录</h2>'+
'</header>'+
'<div class="applock-log-body" id="appLockLogBody"></div>';
document.body.appendChild(el);
if(typeof fillIcons==='function')fillIcons(el);
_on($('#appLockLogBack'),'click',closeAppLockLog);
_appLockLogInjected=true;
}
function _fmtLogTime(ts){
var d=new Date(ts);
return d.getFullYear()+'/'+pad(d.getMonth()+1)+'/'+pad(d.getDate())+
' '+pad(d.getHours())+':'+pad(d.getMinutes())+':'+pad(d.getSeconds());
}
function renderAppLockLog(){
var body=$('#appLockLogBody');
if(!body)return;
var list=appLockGetFailLog();
if(!list.length){
body.innerHTML='<div class="applock-log-empty">暂无失败记录。<br>密码输入失败时会自动记录在此。</div>';
return;
}
var html='';
for(var i=list.length-1;i>=0;i--){
var it=list[i];
/* 展示解密后的明文:存储侧是密文(见 appLock.js 的 appLockLogEncrypt),
   面板里解出来给用户认"我当时输的是什么";
   密文损坏或主密钥变更导致解不开时,退回到位数,至少还能看出输了几位 */
var pinText=(it&&it.pin!=null&&it.pin!=='')?String(it.pin):'';
var lenText=(it&&it.len!=null&&it.len!=='')?String(it.len):'';
var shown=pinText?pinText:(lenText?lenText+' 位':'（无法还原）');
html+='<article class="applock-log-item">'+
'<div class="applock-log-time">'+_fmtLogTime(it.t)+'</div>'+
'<div class="applock-log-pin">'+
'<span class="applock-log-label">输入密码</span>'+
'<code class="applock-log-code">'+esc(shown)+'</code>'+
'</div>'+
'<div class="applock-log-meta">累计第 '+it.fc+' 次失败</div>'+
'</article>';
}
body.innerHTML=html;
}
function openAppLockLog(){
_injectAppLockLog();
renderAppLockLog();
var el=$('#appLockLog');
if(!el)return;
el.classList.add('open');
var body=$('#appLockLogBody');
if(body)body.scrollTop=0;
}
function closeAppLockLog(){
var el=$('#appLockLog');
if(el)el.classList.remove('open');
}
function appLockIsLogOpen(){
var el=$('#appLockLog');
return !!(el&&el.classList.contains('open'));
}
document.addEventListener('keydown',function(e){
if(!appLockIsLogOpen())return;
if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();closeAppLockLog();return;}
},true);
/* @endregion */
/* @region 密码对话框构建与键盘输入 */
/* 单例对话框,动态注入;返回 Promise<string|null>;
   支持两种模式:
     - 常规验证模式:使用 appLockVerifyLocal 校验本地密码,
       不计失败、不触发防枚举、不写日志(设置内身份确认);
     - 备份验证模式:通过 opts.verifyFn 提供自定义验证函数,
       用于备份恢复场景,验证逻辑与本地应用锁状态解耦;
   防御性重置:若对话框因异常状态仍处于打开,先以 null 完成旧 Promise,
     避免两次验证互相干扰;正常流程中不会触发此分支。 */
var _appLockDlgHost=null;
var _appLockDlgResolve=null;
var _appLockDlgInput='';
var _appLockDlgLen=6;
var _appLockDlgBusy=false;
var _appLockDlgLocked=false;
var _appLockDlgCountdownTimer=null;
var _appLockDlgMode='verify';
var _appLockDlgVerifyFn=null;
function _ensureAppLockDlg(){
if(_appLockDlgHost)return _appLockDlgHost;
var wrap=document.createElement('div');
wrap.className='applock-dlg-wrap';
wrap.id='appLockDlg';
wrap.innerHTML=
'<div class="applock-dlg" role="dialog" aria-modal="true" aria-labelledby="appLockDlgTitle">'+
'<h3 class="applock-dlg-title" id="appLockDlgTitle">请输入密码</h3>'+
'<div class="applock-dots" id="appLockDlgDots"></div>'+
'<div class="applock-msg" id="appLockDlgMsg"></div>'+
'<div class="applock-pad" id="appLockDlgPad"></div>'+
'<div class="applock-dlg-acts">'+
'<button type="button" class="btn ripple" id="appLockDlgCancel">取消</button>'+
'</div>'+
'</div>';
document.body.appendChild(wrap);
var pad=wrap.querySelector('#appLockDlgPad');
var html='';
for(var i=1;i<=9;i++)html+='<button type="button" class="pk" data-k="'+i+'">'+i+'</button>';
html+='<button type="button" class="pk pk-empty" tabindex="-1" aria-hidden="true"></button>';
html+='<button type="button" class="pk" data-k="0">0</button>';
html+='<button type="button" class="pk pk-del" data-k="del" aria-label="删除">'+
'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 4H8l-7 8 7 8h13a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2z"/><line x1="18" y1="9" x2="12" y2="15"/><line x1="12" y1="9" x2="18" y2="15"/></svg>'+
'</button>';
pad.innerHTML=html;
pad.addEventListener('pointerdown',function(e){
var btn=e.target.closest('.pk');
if(!btn||btn.classList.contains('pk-empty'))return;
e.preventDefault();
if(_appLockDlgLocked)return;
var k=btn.dataset.k;
if(k){
_appLockDlgPress(k);
try{if(navigator.vibrate)navigator.vibrate(8);}catch(_){}
}
});
wrap.querySelector('#appLockDlgCancel').addEventListener('click',function(){
_appLockDlgClose(null);
});
wrap.addEventListener('click',function(e){
if(e.target===wrap)_appLockDlgClose(null);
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
wrap.addEventListener(t,function(e){
if(!wrap.classList.contains('open'))return;
e.stopPropagation();
if(t==='touchmove'||t==='wheel'){
try{e.preventDefault();}catch(_){}
}
},false);
});
})();
_appLockDlgHost=wrap;
return wrap;
}
function _appLockDlgRenderDots(){
if(!_appLockDlgHost)return;
var dots=_appLockDlgHost.querySelector('#appLockDlgDots');
if(!dots)return;
var html='';
for(var i=0;i<_appLockDlgLen;i++){
html+='<span class="applock-dot'+(_appLockDlgInput.length>i?' filled':'')+'"></span>';
}
dots.innerHTML=html;
}
function _appLockDlgShowError(msg){
if(!_appLockDlgHost)return;
var msgEl=_appLockDlgHost.querySelector('#appLockDlgMsg');
var dots=_appLockDlgHost.querySelector('#appLockDlgDots');
if(msgEl){msgEl.textContent=msg;msgEl.classList.add('show');msgEl.classList.remove('countdown');}
if(dots){
dots.classList.remove('error');
void dots.offsetWidth;
dots.classList.add('error');
}
setTimeout(function(){if(dots)dots.classList.remove('error');},900);
}
function _appLockDlgClearMsg(){
if(!_appLockDlgHost)return;
var msgEl=_appLockDlgHost.querySelector('#appLockDlgMsg');
if(msgEl){msgEl.classList.remove('show');msgEl.classList.remove('countdown');}
}
function _appLockDlgPress(k){
if(_appLockDlgBusy)return;
if(_appLockDlgLocked)return;
if(k==='del'){
if(_appLockDlgInput.length>0){
_appLockDlgInput=_appLockDlgInput.slice(0,-1);
_appLockDlgRenderDots();
}
return;
}
if(!/^[0-9]$/.test(k))return;
if(_appLockDlgInput.length>=_appLockDlgLen)return;
_appLockDlgClearMsg();
_appLockDlgInput+=k;
_appLockDlgRenderDots();
if(_appLockDlgInput.length===_appLockDlgLen){
_appLockDlgBusy=true;
setTimeout(_appLockDlgSubmit,140);
}
}
/* @endregion */
/* @region 密码提交与对话框生命周期 */
async function _appLockDlgSubmit(){
if(_appLockDlgBusy!==true)return;
if(_appLockDlgMode==='verify'){
/* 备份验证模式:使用自定义验证函数,不参与本地防枚举 */
if(_appLockDlgVerifyFn){
var pinB=_appLockDlgInput;
var okB=false;
try{okB=await _appLockDlgVerifyFn(pinB);}catch(_){okB=false;}
_appLockDlgInput='';
_appLockDlgBusy=false;
if(okB){
_appLockDlgClose(pinB);
}else{
_appLockDlgRenderDots();
_appLockDlgShowError('密码错误');
}
return;
}
/* 常规模式:设置面板内的身份验证,使用 appLockVerifyLocal;
   不计失败、不触发防枚举锁定、不写日志、不计通知 */
var pin=_appLockDlgInput;
var ok=false;
try{ok=await appLockVerifyLocal(pin);}catch(_){ok=false;}
_appLockDlgInput='';
_appLockDlgBusy=false;
if(ok){
_appLockDlgClose(pin);
}else{
_appLockDlgRenderDots();
_appLockDlgShowError('密码错误');
}
return;
}
/* 设置模式:不校验,直接把输入值返回给调用方进行一致性比对 */
var v2=_appLockDlgInput;
_appLockDlgInput='';
_appLockDlgBusy=false;
_appLockDlgClose(v2);
}
function _appLockDlgStopCountdown(){
if(_appLockDlgCountdownTimer){clearInterval(_appLockDlgCountdownTimer);_appLockDlgCountdownTimer=null;}
}
function _appLockDlgClose(value){
if(!_appLockDlgHost)return;
_appLockDlgStopCountdown();
_appLockDlgHost.classList.remove('open');
var r=_appLockDlgResolve;
_appLockDlgResolve=null;
_appLockDlgInput='';
_appLockDlgBusy=false;
_appLockDlgLocked=false;
_appLockDlgVerifyFn=null;
if(r)r(value);
}
function _appLockOpenDialog(opts){
opts=opts||{};
_ensureAppLockDlg();
/* 防御性重置:若对话框因异常状态仍处于打开(如上次验证尚未关闭),
   先以 null 完成旧 Promise,避免两次验证互相干扰;
   正常流程中每次验证均先关闭对话框再发起下一次,不会触发此分支 */
if(_appLockDlgHost.classList.contains('open')){
var oldR=_appLockDlgResolve;
_appLockDlgResolve=null;
_appLockDlgHost.classList.remove('open');
_appLockDlgStopCountdown();
if(oldR)oldR(null);
}
_appLockDlgInput='';
_appLockDlgBusy=false;
_appLockDlgLocked=false;
_appLockDlgLen=opts.length||APPLOCK_PIN_LENGTH;
_appLockDlgMode=opts.mode||'verify';
_appLockDlgVerifyFn=opts.verifyFn||null;
var host=_appLockDlgHost;
var titleEl=host.querySelector('#appLockDlgTitle');
if(titleEl)titleEl.textContent=opts.title||'请输入密码';
_appLockDlgClearMsg();
var pad=host.querySelector('#appLockDlgPad');
var dots=host.querySelector('#appLockDlgDots');
if(pad)pad.classList.remove('is-locked');
if(dots)dots.classList.remove('dim');
_appLockDlgRenderDots();
host.classList.add('open');
return new Promise(function(resolve){
_appLockDlgResolve=resolve;
});
}
async function _appLockPromptVerify(title){
var pin=await _appLockOpenDialog({title:title||'请输入密码',mode:'verify'});
if(pin===null)return false;
return true;
}
/* 改密码的唯一入口:锁密码与安全问题凭证库必须原子更换。
   返回 true=已改成功,false=用户取消或失败(调用方据此决定是否刷新 UI)。
   流程顺序不能反:
   1) 先验证当前密码并拿到明文 —— swapPassword 用它解出旧包装;
   2) 只取新密码、不落盘 —— 落盘必须放在凭证库换好之后;
   3) 先换凭证库(可回滚),再写锁密码;写失败就把凭证库换回去。
   若反过来先写锁密码,一旦凭证库同步失败,用户看到的是"密码已更新",
   实际却留下"锁密码是新的、凭证库仍用旧密码包装"的错配:
   导出零知识备份解不开,再改密码时输入的当前密码是新密码、而
   swapPassword 校验的是旧密码,必然失败,只能退回用安全问题重置。 */
async function _appLockChangeFlow(){
var oldPin=await _appLockOpenDialog({title:'请输入当前密码',mode:'verify'});
if(oldPin===null)return false;
var pin=await _appLockAskSetOnly('设置新密码','请再次输入新密码');
if(pin===null)return false;
var _hasSQ=(typeof SecurityQuestions==='object'&&SecurityQuestions.has(SecurityQuestions.SCOPE_MAIN));
if(_hasSQ){
try{
await SecurityQuestions.swapPassword(SecurityQuestions.SCOPE_MAIN,oldPin,pin);
}catch(e){
toast('密码未修改：安全问题未能同步，请稍后重试');
return false;
}
}
var _lockOk=await appLockSetPin(pin);
if(!_lockOk){
if(_hasSQ){try{await SecurityQuestions.swapPassword(SecurityQuestions.SCOPE_MAIN,pin,oldPin);}catch(e){}}
toast('密码未修改：写入失败，请稍后重试');
return false;
}
toast('密码已更新');
return true;
}
/* 只取新密码(两次输入一致性校验),不落盘。
   改密码时锁密码与安全问题凭证库必须一起换,顺序不能由这里决定——
   先把密码写进去,就没法在凭证库同步失败时保持"两者都不变"。
   需要一次性落盘的场景(首次设置密码)继续用 _appLockPromptSet。 */
async function _appLockAskSetOnly(title,confirmTitle){
var pin1=await _appLockOpenDialog({title:title||'设置密码',mode:'set'});
if(pin1===null)return null;
var pin2=await _appLockOpenDialog({title:confirmTitle||'请再次输入密码',mode:'set'});
if(pin2===null)return null;
if(pin1!==pin2){
toast('两次输入不一致');
return null;
}
return pin1;
}
async function _appLockPromptSet(title,confirmTitle){
var pin1=await _appLockAskSetOnly(title,confirmTitle);
if(pin1===null)return null;
var ok=await appLockSetPin(pin1);
if(!ok){
toast('设置失败');
return null;
}
return pin1;
}
/* 备份密码验证入口:由 backupFormat.js 在恢复备份时调用;
   参数 hash/salt 来自备份文件中的 applock 记录;
   使用自定义验证函数,不修改本地应用锁状态,不计失败,不触发防枚举;
   返回 true 表示验证通过,false 表示用户取消或验证失败 */
async function _appLockPromptBackupVerify(hash,salt,title){
if(typeof appLockVerifyAgainst!=='function')return false;
if(!hash||!salt)return false;
var pin=await _appLockOpenDialog({
title:title||'请输入备份密码',
mode:'verify',
verifyFn:function(p){
return appLockVerifyAgainst(hash,salt,p);
}
});
return pin!==null;
}
/* @endregion */
/* @region 键盘事件拦截与初始化 */
document.addEventListener('keydown',function(e){
if(!_appLockDlgHost||!_appLockDlgHost.classList.contains('open'))return;
e.stopImmediatePropagation();
if(_appLockDlgBusy||_appLockDlgLocked){e.preventDefault();return;}
if(e.key>='0'&&e.key<='9'){e.preventDefault();_appLockDlgPress(e.key);return;}
if(e.key==='Backspace'){e.preventDefault();_appLockDlgPress('del');return;}
if(e.key==='Escape'){e.preventDefault();_appLockDlgClose(null);return;}
e.preventDefault();
},true);
bindAppLockSettings();
/* @endregion */
