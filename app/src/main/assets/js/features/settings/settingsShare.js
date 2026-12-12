/*
* @file       js/features/settings/settingsShare.js
* @description 分享方式设置：同步 UI、下拉菜单与输入审查
* @version     1.0.2
*/
'use strict';
/* @region 分享菜单注入与开关定位 */
/* 分享方式设置:文本直发 / 文件分享 / 依据字数三种模式;
   文件分享支持 TXT / MD / 自动三种格式;
   依据字数模式在分享文本长度低于阈值时分享文本,达到或超过阈值时分享文件;
   下拉菜单采用单容器三页滑动结构,以触发按钮为锚点动态展开在按钮正下方:
     页1:方式选择(分享文本 / 分享文件 / 依据字数);
     页2:文件格式选择(来自"分享文件");
     页3:字数阈值配置(来自"依据字数");
   通过 data-page 属性驱动 track 位移,过渡参数与项目浮层语言一致;
   系统栏避让:阈值输入框聚焦时调用 native.setEdgeToEdge(false),
   与编辑器 ime.js 完全同源,让顶部状态栏与底部导航栏变不透明占据布局空间,
   键盘弹起时由系统自动缩小可视区,输入框与菜单始终可见;
   输入审查:仅允许数字,截断至 5 位,钳制至 [1, 10000],同步拦截非数字键 */
var SHARE_THRESHOLD_MAX=10000;
function syncShareModeUI(){
var el=$('#shareModeTxt');
if(!el)return;
var mode=settings.shareMode||'text';
var _T=function(x){return typeof t==='function'?t(x):x;};
if(mode==='file'){
var f=settings.shareFormat||'auto';
el.textContent=_T('分享文件')+' · '+(f==='txt'?'TXT':f==='md'?'MD':_T('自动'));
}else if(mode==='threshold'){
var th=parseInt(settings.shareThreshold,10);
if(!(th>0))th=200;
el.textContent=_T('依据字数')+' · '+th+' '+_T('字');
}else{
el.textContent=_T('分享文本');
}
}
var _shareMenuInjected=false;
function _injectShareMenu(){
if(_shareMenuInjected)return;
if($('#shareMenu')){_shareMenuInjected=true;return;}
var m=document.createElement('div');
m.className='share-menu';
m.id='shareMenu';
m.dataset.page='1';
m.setAttribute('role','menu');
m.innerHTML=
'<div class="share-menu-track">'+
/* 页1:方式选择 */
'<div class="share-menu-page share-menu-mode">'+
'<button class="mo ripple" data-share-mode="text" role="menuitem"><span class="mo-check" data-ico="check"></span>分享文本</button>'+
'<button class="mo ripple" data-share-mode="file" role="menuitem"><span class="mo-check" data-ico="check"></span>分享文件</button>'+
'<button class="mo ripple" data-share-mode="threshold" role="menuitem"><span class="mo-check" data-ico="check"></span>依据字数</button>'+
'</div>'+
/* 页2:文件格式选择 */
'<div class="share-menu-page share-menu-format">'+
'<button class="mo ripple" data-share-back role="menuitem"><span data-ico="back"></span>返回</button>'+
'<button class="mo ripple" data-share-format="txt" role="menuitem"><span class="mo-check" data-ico="check"></span>TXT</button>'+
'<button class="mo ripple" data-share-format="md" role="menuitem"><span class="mo-check" data-ico="check"></span>MD</button>'+
'<button class="mo ripple" data-share-format="auto" role="menuitem"><span class="mo-check" data-ico="check"></span>自动</button>'+
'</div>'+
/* 页3:依据字数阈值配置 */
'<div class="share-menu-page share-menu-threshold">'+
'<button class="mo ripple" data-share-back role="menuitem"><span data-ico="back"></span>返回</button>'+
'<div class="sm-threshold-row">'+
'<span class="sm-threshold-lab">阈值</span>'+
'<input type="text" class="sm-threshold-input" id="shareThresholdInput" inputmode="numeric" pattern="[0-9]*" maxlength="5" autocomplete="off" spellcheck="false" enterkeyhint="done">'+
'<span class="sm-threshold-unit">字</span>'+
'</div>'+
'<div class="sm-threshold-tip">低于阈值分享文本，达到或超过阈值分享文件</div>'+
'<div class="sm-threshold-formats">'+
'<button class="sm-format-btn" type="button" data-share-format-th="txt">TXT</button>'+
'<button class="sm-format-btn" type="button" data-share-format-th="md">MD</button>'+
'<button class="sm-format-btn" type="button" data-share-format-th="auto">自动</button>'+
'</div>'+
'<button class="btn btn-accent ripple sm-threshold-confirm" type="button" data-share-th-confirm><span data-ico="check"></span>确定</button>'+
'</div>'+
'</div>';
document.body.appendChild(m);
if(typeof fillIcons==='function')fillIcons(m);
m.addEventListener('click',_onShareMenuClick);
m.addEventListener('input',_onShareMenuInput);
m.addEventListener('keydown',_onShareMenuKeydown);
_bindThresholdIme();
_shareMenuInjected=true;
}
function _syncShareMenuChecks(){
var m=$('#shareMenu');
if(!m)return;
var curMode=settings.shareMode||'text';
var curFmt=settings.shareFormat||'auto';
m.querySelectorAll('[data-share-mode]').forEach(function(b){
b.classList.toggle('is-on',b.dataset.shareMode===curMode);
});
m.querySelectorAll('[data-share-format]').forEach(function(b){
b.classList.toggle('is-on',b.dataset.shareFormat===curFmt);
});
m.querySelectorAll('[data-share-format-th]').forEach(function(b){
b.classList.toggle('is-on',b.dataset.shareFormatTh===curFmt);
});
var input=$('#shareThresholdInput');
if(input&&document.activeElement!==input){
var th=parseInt(settings.shareThreshold,10);
if(!(th>0))th=200;
input.value=String(th);
}
}
/* 阈值输入框与系统栏边到边联动:
   聚焦时取消边到边(顶部状态栏与底部导航栏变不透明占据布局空间),
   让键盘与系统栏完整避让输入区;失焦时延时恢复边到边。
   本函数与 ime.js 中编辑器输入态的处理逻辑完全同源,
   均通过 bridge.js 的公有 API(native.setEdgeToEdge / native.setInputBarsColor)实现,
   保证系统栏避让行为在编辑器与设置面板内严格一致;
   状态栏色同步为设置面板内容区背景(--surface),避免视觉割裂 */
function _bindThresholdIme(){
var input=$('#shareThresholdInput');
if(!input||input._imeBound)return;
input._imeBound=true;
input.addEventListener('focus',function(){
if(typeof native==='undefined'||typeof native.setEdgeToEdge!=='function')return;
var color=null;
try{color=getComputedStyle(document.documentElement).getPropertyValue('--surface').trim();}catch(e){}
if(color&&typeof native.setInputBarsColor==='function')native.setInputBarsColor(color);
native.setEdgeToEdge(false);
});
input.addEventListener('blur',function(){
setTimeout(function(){
var ae=document.activeElement;
/* 焦点仍停留在任意可输入元素时,不恢复边到边,
   避免连续切换输入焦点时的视觉抖动 */
if(ae&&(ae.tagName==='INPUT'||ae.tagName==='TEXTAREA'||ae.isContentEditable))return;
if(typeof native==='undefined'||typeof native.setEdgeToEdge!=='function')return;
native.setEdgeToEdge(true);
if(typeof native.setInputBarsColor==='function')native.setInputBarsColor(null);
},160);
});
}
/* 打开分享方式菜单:注入 + 定位;
   定位使用 positionMenuAtAnchor,优先左对齐锚点左边缘并在按钮下方展开 */
function openShareMenu(){
_injectShareMenu();
var m=$('#shareMenu');
var btn=$('#shareModeBtn');
if(!m||!btn)return;
if(m.classList.contains('open')){closeShareMenu();return;}
m.dataset.page='1';
_syncShareMenuChecks();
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
/* 交给浮层栈接管返回键与外部点击:本文件不再自行监听 pointerdown/scroll,
   两条关闭来源统一由 popover 处理,避免"界面关了但栈里还留着"的不一致 */
if(typeof popoverRegister==='function')popoverRegister(m,closeShareMenu,{anchor:btn,closeOnScroll:true});
}
function closeShareMenu(){
var m=$('#shareMenu');
var btn=$('#shareModeBtn');
if(m)m.classList.remove('open');
if(m&&typeof popoverUnregister==='function')popoverUnregister(m);
if(btn){
btn.classList.remove('open');
btn.setAttribute('aria-expanded','false');
}
}
/* 页面切换后重新定位:菜单高度可能变化,需要重算以便垂直方向尽量容纳内容;
   水平位置通常不变(锚点未移动),但走同一工具保证边界处理一致 */
function _repositionShareMenu(){
var m=$('#shareMenu');
var btn=$('#shareModeBtn');
if(!m||!btn||!m.classList.contains('open'))return;
if(typeof positionMenuAtAnchor!=='function')return;
var so=$('#setOverlay');
var boundEl=so?so.querySelector('.sheet-panel'):null;
positionMenuAtAnchor(m,btn,boundEl);
}
/* @endregion */
/* @region 分享阈值校验与菜单交互事件 */
/* 输入审查:
   1) 仅保留数字字符(过滤输入法/粘贴带入的非数字内容);
   2) 移除前导零,避免"00100"之类的输入;
   3) 截断至 5 位(10000 为 5 位,更大的位数无意义);
   4) 钳制至 [1, 10000];超过 10000 自动回填为 10000;
   所有处理在 input 事件内同步完成,用户输入非法字符时即时被过滤,
   不会进入 settings,也不会引发任何安全问题 */
function _sanitizeThresholdInput(input){
if(!input)return '';
var cleaned=String(input.value||'').replace(/\D/g,'');
if(cleaned.length>1)cleaned=cleaned.replace(/^0+/,'');
if(cleaned.length>5)cleaned=cleaned.slice(0,5);
var val=parseInt(cleaned,10);
if(!isNaN(val)&&val>SHARE_THRESHOLD_MAX)cleaned=String(SHARE_THRESHOLD_MAX);
if(input.value!==cleaned)input.value=cleaned;
return cleaned;
}
/* keydown 增强拦截(桌面端):仅允许数字字符与必要控制键;
   移动端数字键盘不触发键值,由 input 事件过滤兜底 */
function _onShareMenuKeydown(e){
if(!e.target||e.target.id!=='shareThresholdInput')return;
if(e.key==='Enter'){
e.preventDefault();
var btn=$('#shareMenu')?$('#shareMenu').querySelector('[data-share-th-confirm]'):null;
if(btn)btn.click();
return;
}
if(e.key==='Backspace'||e.key==='Delete'||e.key==='Tab'||
e.key==='ArrowLeft'||e.key==='ArrowRight'||
e.key==='ArrowUp'||e.key==='ArrowDown'||
e.key==='Home'||e.key==='End'||e.key==='Escape')return;
if(e.ctrlKey||e.metaKey||e.altKey)return;
if(e.key&&e.key.length===1&&!/^[0-9]$/.test(e.key))e.preventDefault();
}
/* 菜单点击统一处理:
   页1:方式选择;选择文本直接应用并关闭,选择文件/依据字数则滑入对应子页;
   页2:格式选择,应用后关闭;
   页3:格式选择即时保存(不关闭),确定按钮应用阈值并关闭 */
function _onShareMenuClick(e){
var m=$('#shareMenu');
if(!m)return;
/* 子页返回页1 */
if(e.target.closest('[data-share-back]')){
m.dataset.page='1';
requestAnimationFrame(function(){requestAnimationFrame(_repositionShareMenu);});
return;
}
/* 页1:方式选择 */
var mb=e.target.closest('[data-share-mode]');
if(mb){
var v=mb.dataset.shareMode;
if(v==='text'){
settings.shareMode='text';
saveSettings();
syncShareModeUI();
_syncShareMenuChecks();
closeShareMenu();
toast('已选择分享文本');
}else if(v==='file'){
settings.shareMode='file';
if(!settings.shareFormat)settings.shareFormat='auto';
saveSettings();
syncShareModeUI();
_syncShareMenuChecks();
m.dataset.page='2';
requestAnimationFrame(function(){requestAnimationFrame(_repositionShareMenu);});
}else if(v==='threshold'){
settings.shareMode='threshold';
if(!settings.shareFormat)settings.shareFormat='auto';
if(!(parseInt(settings.shareThreshold,10)>0))settings.shareThreshold=200;
saveSettings();
syncShareModeUI();
_syncShareMenuChecks();
m.dataset.page='3';
requestAnimationFrame(function(){requestAnimationFrame(_repositionShareMenu);});
/* 滑入完成后聚焦输入框;
   聚焦触发 _bindThresholdIme 的 focus 监听,自动取消边到边,
   系统栏变不透明并占据布局空间,键盘与菜单均正确避让 */
setTimeout(function(){
var input=$('#shareThresholdInput');
if(input){try{input.focus();input.select();}catch(_){}}
},340);
}
return;
}
/* 页2:格式选择,应用并关闭 */
var fb=e.target.closest('[data-share-format]');
if(fb){
settings.shareMode='file';
settings.shareFormat=fb.dataset.shareFormat;
saveSettings();
syncShareModeUI();
_syncShareMenuChecks();
closeShareMenu();
var fl=fb.dataset.shareFormat==='txt'?'TXT':fb.dataset.shareFormat==='md'?'MD':'自动';
toast((typeof t==='function'?t('已选择分享文件'):'已选择分享文件')+' · '+fl);
return;
}
/* 页3:格式选择,即时保存,不关闭 */
var fth=e.target.closest('[data-share-format-th]');
if(fth){
settings.shareMode='threshold';
settings.shareFormat=fth.dataset.shareFormatTh;
saveSettings();
syncShareModeUI();
_syncShareMenuChecks();
return;
}
/* 页3:确定,应用阈值并关闭 */
if(e.target.closest('[data-share-th-confirm]')){
var input=$('#shareThresholdInput');
var cleaned=input?_sanitizeThresholdInput(input):'';
var val=parseInt(cleaned,10);
if(!(val>0)||val>SHARE_THRESHOLD_MAX){
toast((typeof t==='function'?t('请输入'):'请输入')+' 1 ~ '+SHARE_THRESHOLD_MAX+' '+(typeof t==='function'?t('之间的字数'):'之间的字数'));
if(input){try{input.focus();}catch(_){}}
return;
}
settings.shareMode='threshold';
settings.shareThreshold=val;
if(!settings.shareFormat)settings.shareFormat='auto';
saveSettings();
syncShareModeUI();
_syncShareMenuChecks();
closeShareMenu();
toast('已设置依据字数 · '+val+' 字');
return;
}
}
/* 阈值输入框:同步审查 + 即时持久化;
   过滤后仍为合法范围时才写入 settings,避免用户删空输入时覆盖已有值 */
function _onShareMenuInput(e){
if(!e.target||e.target.id!=='shareThresholdInput')return;
var cleaned=_sanitizeThresholdInput(e.target);
var val=parseInt(cleaned,10);
if(val>0&&val<=SHARE_THRESHOLD_MAX){
settings.shareThreshold=val;
saveSettings();
syncShareModeUI();
}
}
_on($('#shareModeBtn'),'click',function(e){
e.stopPropagation();
openShareMenu();
});
/* 菜单外部点击与外部滚动关闭:已统一交给 js/interaction/popover.js 的浮层栈,
   触发器自身的 toggle 语义、菜单内部滚动不关闭,都由栈内同一条规则保证 */
addEventListener('resize',function(){
var m=$('#shareMenu');
if(m&&m.classList.contains('open'))_repositionShareMenu();
});
syncShareModeUI();
/* @endregion */