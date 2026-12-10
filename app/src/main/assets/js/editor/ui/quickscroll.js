/*
* @file       js/editor/ui/quickscroll.js
* @description 编辑器快速定位按钮:方向状态机、拖拽定位与键盘避让
* @version     1.4.2
*/
'use strict';
/* @region 方向状态与按钮定位 */
/* 由 editor.js 迁出:本模块与编辑器生命周期无耦合,是独立的编辑器辅助 UI 组件;
   规范 11.2 关注点分离——按职责归位,editor.js 专注编辑会话生命周期管理 */
let _qsTimer=null,_qsIconTimer=null,_qsScrollingToTarget=false,_qsRaf=null;
let _qsDragging=false,_qsStartY=0,_qsStartBottom=0,_qsLongPressTimer=null,_qsHasMoved=false;
let _qsOffX=0,_qsOffY=0,_qsHost=null;
let _qsSide=store.get('qsSide','right');
const _QS_LONG_PRESS=400;
/* 方向状态:以原有逻辑(按滚动方向翻转)为基准,只在贴近上下边界时强制指向另一端。
   ① 贴近文首(距顶不到一段窄带) → 强制指向底部(箭头朝下);
   ② 贴近文末(距底不到一段窄带) → 强制指向顶部(箭头朝上);
   ③ 其余位置 → 完全沿用原有逻辑:向下滚定位底部、向上滚定位顶部,
      斜率由 settings.quickScrollReverse(反向折返)整体取反。
   窄带宽度取可视高的 1/4(下限 40px),够宽到"滚到底就一定是朝上",
   又不至于把中间区域全部吃掉——中间仍按用户滚动方向走。 */
let _qsTargetUp=false;
let _qsLastScrollTop=0;
function _qsKbActive(){
var vv=window.visualViewport;
if(!vv)return false;
var ref=screen.height||window.innerHeight;
return vv.height<ref*0.80;
}
function _qsContainerH(){
if(quickScrollBtn&&quickScrollBtn.parentElement){
return quickScrollBtn.parentElement.clientHeight||window.innerHeight;
}
return window.innerHeight;
}
function _qsDefaultBottom(){
var ch=_qsContainerH();
var bh=quickScrollBtn?quickScrollBtn.offsetHeight:48;
return Math.round(ch/2-bh/2);
}
function _qsMobile(){return innerWidth<840;}
function _qsUpdateIcon(){
if(!quickScrollBtn||!edBody)return;
const max=edBody.scrollHeight-edBody.clientHeight;
if(max<=0)return;
quickScrollBtn.classList.toggle('is-up',_qsTargetUp);
quickScrollBtn.title=_qsTargetUp?'滚动到顶部':'滚动到底部';
}
/* 上下边界窄带宽度:可视高的 1/4,最少 40px */
const _QS_EDGE_RATIO=0.25;
function _qsEdgeBand(){
var ch=edBody?edBody.clientHeight:0;
if(!(ch>0))ch=window.innerHeight||0;
return Math.max(40,Math.round(ch*_QS_EDGE_RATIO));
}
/* 重算方向并立刻刷新图标;_qsTargetUp 同时决定 icon 方向与点击跳转目标。
   dir: +1 向下滚 / -1 向上滚 / 0 方向未知(初始化、可见性变化、位置应用等)
   边界带内强制方向,边界带外用 dir 走原有逻辑;dir=0 且落在中间区时保持现值。 */
function _qsSyncTarget(dir){
if(!quickScrollBtn||!edBody)return;
var st=edBody.scrollTop||0;
var max=edBody.scrollHeight-edBody.clientHeight;
if(max<=0)return;
var band=_qsEdgeBand();
if(st<=band){
_qsTargetUp=false;                 /* 贴近文首:指向底部 */
}else if(st>=max-band){
_qsTargetUp=true;                  /* 贴近文末:指向顶部 */
}else if(dir>0){
_qsTargetUp=!!settings.quickScrollReverse;
}else if(dir<0){
_qsTargetUp=!settings.quickScrollReverse;
}
_qsUpdateIcon();
}
/* 快速定位按钮的启用门槛:正文超过 1000 字才出现;
   短笔记一屏就看完了,按钮反而是干扰(用户明确要求的阈值) */
const _QS_MIN_CHARS=1000;
function _qsCharCount(){
if(!edContent||typeof edContent.value!=='string')return 0;
return edContent.value.replace(/\s+/g,'').length;
}
function _qsCheckVisibility(){
if(!quickScrollBtn||!edBody)return;
const max=edBody.scrollHeight-edBody.clientHeight;
const show=settings.quickScroll!==false&&_qsCharCount()>_QS_MIN_CHARS&&max>50&&!_qsScrollingToTarget;
quickScrollBtn.classList.toggle('is-visible',show);
/* 每次重新可见时先按当前位置把箭头指对:
   否则切换笔记后会沿用上一篇的方向,要滚一下才纠正 */
if(show)_qsSyncTarget();
if(typeof EditorScrollbar==='object'&&EditorScrollbar&&EditorScrollbar.avoid)EditorScrollbar.avoid();
}
function _qsOnScroll(){
if(!quickScrollBtn||_qsScrollingToTarget||_qsDragging)return;
var _curTop=edBody.scrollTop;
var _dir=0;
if(_curTop>_qsLastScrollTop)_dir=1;else if(_curTop<_qsLastScrollTop)_dir=-1;
_qsLastScrollTop=_curTop;
/* 滚动过程中直接切换箭头,不经 requestAnimationFrame 节流:
   本内核在滚动期间会把 rAF 推迟到滚动结束,靠它调度会导致
   "手停下来箭头才换向",与位置已经变化的事实不符 */
_qsSyncTarget(_dir);
if(quickScrollBtn.classList.contains('is-visible')){
quickScrollBtn.classList.remove('is-visible');
}
clearTimeout(_qsTimer);
_qsTimer=setTimeout(function(){
_qsCheckVisibility();
_qsSyncTarget();
},250);
}
function _qsApplyPos(){
if(!quickScrollBtn)return;
if(_qsDragging)return;
var ch=_qsContainerH();
var maxB=Math.max(60,ch-120);
var bottom;
if(_qsKbActive()){
bottom=Math.max(60,Math.min(_qsDefaultBottom(),maxB));
}else{
var saved=store.get('qsBottom',null);
if(saved!==null){
bottom=Math.max(60,Math.min(saved,maxB));
}else{
bottom=Math.max(60,Math.min(_qsDefaultBottom(),maxB));
}
}
quickScrollBtn.style.bottom=bottom+'px';
_qsApplySide();
/* 位置应用往往发生在"打开笔记/切换笔记/键盘起落"之后,
   此时 scrollTop 可能已被滚动记忆改写,箭头要按新位置重算一次 */
_qsSyncTarget();
/* 位置一变就可能和滚动条滑块撞上,交给滚动条模块重新判定让位 */
if(typeof EditorScrollbar==='object'&&EditorScrollbar&&EditorScrollbar.avoid)EditorScrollbar.avoid();
}
function _qsScheduleApply(){
requestAnimationFrame(function(){
requestAnimationFrame(function(){
_qsApplyPos();
});
});
}
function _qsApplySide(){
if(!quickScrollBtn)return;
quickScrollBtn.classList.toggle('qs-left',_qsMobile()&&_qsSide==='left');
}
function _qsDragStart(e){
if(!quickScrollBtn||(e.pointerType==='mouse'&&e.button!==0))return;
_qsHasMoved=false;
if(_qsKbActive())return;
_qsStartY=e.clientY;
_qsStartBottom=parseFloat(getComputedStyle(quickScrollBtn).bottom)||120;
_qsLongPressTimer=setTimeout(function(){
if(_qsKbActive())return;
_qsDragging=true;_qsHasMoved=true;
/* 拖拽期间位置由 left/top 直接决定,先清掉避让位移,否则 transform 会把拖动位置带偏 */
quickScrollBtn.classList.remove('qs-bar-shift','qs-bar-hide');
quickScrollBtn.style.removeProperty('--qs-shift');
var r=quickScrollBtn.getBoundingClientRect();
_qsOffX=e.clientX-r.left;_qsOffY=e.clientY-r.top;
if(_qsMobile()){
var hr=quickScrollBtn.parentElement.getBoundingClientRect();
_qsHost={left:hr.left,top:hr.top,w:hr.width,h:hr.height};
quickScrollBtn.style.right='auto';
quickScrollBtn.style.bottom='auto';
quickScrollBtn.style.left=(r.left-hr.left)+'px';
quickScrollBtn.style.top=(r.top-hr.top)+'px';
}
quickScrollBtn.classList.add('qs-dragging');
if(settings.vibrate&&navigator.vibrate)navigator.vibrate(12);
try{quickScrollBtn.setPointerCapture(e.pointerId);}catch(_){}
},_QS_LONG_PRESS);
}
function _qsDragMove(e){
if(!_qsDragging)return;
e.preventDefault();
if(_qsMobile()&&_qsHost){
var r=quickScrollBtn.getBoundingClientRect();
var x=e.clientX-_qsOffX-_qsHost.left;
var y=e.clientY-_qsOffY-_qsHost.top;
x=Math.max(0,Math.min(x,_qsHost.w-r.width));
y=Math.max(0,Math.min(y,_qsHost.h-r.height));
quickScrollBtn.style.left=x+'px';
quickScrollBtn.style.top=y+'px';
}else{
var dy=_qsStartY-e.clientY;
var newBottom=_qsStartBottom+dy;
var maxB=Math.max(60,_qsContainerH()-120);
quickScrollBtn.style.bottom=Math.max(60,Math.min(newBottom,maxB))+'px';
}
}
function _qsDragEnd(){
clearTimeout(_qsLongPressTimer);
if(!_qsDragging)return;
_qsDragging=false;
var btn=quickScrollBtn;
btn.classList.remove('qs-dragging');
if(_qsMobile()&&_qsHost){
var r=btn.getBoundingClientRect();
_qsSide=(r.left+r.width/2)<innerWidth/2?'left':'right';
var maxB=Math.max(60,_qsHost.h-120);
var nb=Math.max(60,Math.min(_qsHost.h-(r.top-_qsHost.top)-r.height,maxB));
store.set('qsSide',_qsSide);
store.set('qsBottom',nb);
btn.classList.toggle('qs-left',_qsSide==='left');
btn.style.left='';btn.style.top='';btn.style.right='';
btn.style.bottom=nb+'px';
var fr=btn.getBoundingClientRect();
var dx=r.left-fr.left,dy=r.top-fr.top;
btn.style.transition='none';
btn.style.transform='translate('+dx+'px,'+dy+'px)';
void btn.offsetWidth;
btn.style.transition='';
btn.style.transform='';
_qsHost=null;
}else{
var b=parseFloat(btn.style.bottom)||120;
store.set('qsBottom',b);
}
if(settings.vibrate&&navigator.vibrate)navigator.vibrate(6);
_qsCheckVisibility();
_qsUpdateIcon();
}
/* @endregion */
/* @region 键盘避让与事件绑定 */
/* 键盘避让:输入法升起/收起时重新计算按钮位置 */
(function(){
var vv=window.visualViewport;
if(!vv)return;
var lastKb=_qsKbActive();
vv.addEventListener('resize',function(){
var nowKb=_qsKbActive();
if(nowKb!==lastKb){
lastKb=nowKb;
_qsScheduleApply();
_qsSyncTarget();
/* 输入法升降都会改变可视高度:起键盘时把光标拉回可视区,
   收键盘时重新让按钮回到保存的位置 */
if(nowKb&&typeof ensureCaretVisibleSoon==='function')ensureCaretVisibleSoon('focus');
}
});
})();
/* 事件绑定与初始定位 */
if(quickScrollBtn&&edBody){
_on(edBody,'scroll',_qsOnScroll,{passive:true});
_qsApplyPos();
_on(quickScrollBtn,'pointerdown',_qsDragStart);
_on(quickScrollBtn,'pointermove',_qsDragMove);
_on(quickScrollBtn,'pointerup',_qsDragEnd);
_on(quickScrollBtn,'pointercancel',_qsDragEnd);
_on(window,'resize',_qsScheduleApply);
_on(quickScrollBtn,'click',function(e){
if(_qsHasMoved){e.preventDefault();e.stopPropagation();return;}
if(!edBody)return;
var max=edBody.scrollHeight-edBody.clientHeight;
_qsScrollingToTarget=true;
quickScrollBtn.classList.remove('is-visible');
/* 复用编辑器滚动条的缓动:原生 scrollTo(smooth) 在这个 WebView 上不生效 */
var _qsTargetPos=_qsTargetUp?0:max;
if(typeof EditorScrollbar==='object'&&EditorScrollbar&&EditorScrollbar.smoothTo)EditorScrollbar.smoothTo(_qsTargetPos);
else edBody.scrollTop=_qsTargetPos;
setTimeout(function(){
_qsScrollingToTarget=false;
_qsLastScrollTop=edBody.scrollTop;
_qsCheckVisibility();
_qsUpdateIcon();
},500);
});
}
/* @endregion */