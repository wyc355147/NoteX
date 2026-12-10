/*
* @file       js/interaction/gesture.js
* @description 移动端侧边栏滑动手势：右滑打开、左滑关闭
* @version     1.1.4
*/
'use strict';
/* @region 侧栏手势模块 */
(function(){
var rail=document.getElementById('rail');
var scrim=document.getElementById('scrim');
if(!rail||!scrim)return;
/* 常量配置 */
var RAIL_W=240;
var OPEN_RATIO=0.35;
var CLOSE_RATIO=0.30;
var VEL_LIMIT=0.5;
var DIR_LOCK=1.2;
var MIN_MOVE=10;
/* 运行时状态 */
var sx=0,sy=0,st=0;
var tracking=false,locked=false,mode=null;
/* @region 状态守卫 */
function mobile(){return window.innerWidth<840;}
function railOpen(){return document.body.classList.contains('rail-open');}
function uiBusy(){
if(typeof window.__yunjiOnboarding!=='undefined'&&window.__yunjiOnboarding)return true;
if(typeof overlay!=='undefined'&&overlay&&overlay.classList.contains('open'))return true;
if(typeof spPage!=='undefined'&&spPage&&spPage.classList.contains('open'))return true;
if(typeof setOverlay!=='undefined'&&setOverlay&&setOverlay.classList.contains('open'))return true;
if(typeof dlgWrap!=='undefined'&&dlgWrap&&dlgWrap.classList.contains('open'))return true;
if(typeof detailWrap!=='undefined'&&detailWrap&&detailWrap.classList.contains('open'))return true;
if(typeof fmtMenu!=='undefined'&&fmtMenu&&fmtMenu.classList.contains('open'))return true;
if(typeof ctx!=='undefined'&&ctx&&ctx.classList.contains('open'))return true;
if(typeof mailOverlay!=='undefined'&&mailOverlay&&mailOverlay.classList.contains('open'))return true;
if(typeof selecting!=='undefined'&&selecting)return true;
if(typeof mailSelecting!=='undefined'&&mailSelecting)return true;
return false;
}
function inputFocused(){
var el=document.activeElement;
if(!el)return false;
var tag=el.tagName;
return tag==='INPUT'||tag==='TEXTAREA'||el.isContentEditable===true;
}
function canOpen(){return mobile()&&!railOpen()&&!uiBusy()&&!inputFocused();}
function canClose(){return mobile()&&railOpen();}
/* @endregion */
/* @region 拖动控制 */
function dragOn(){
rail.classList.add('gesture-drag');
scrim.classList.add('gesture-drag');
}
function dragOff(){
rail.classList.remove('gesture-drag');
scrim.classList.remove('gesture-drag');
rail.style.transform='';
rail.style.boxShadow='';
scrim.style.opacity='';
}
/* @endregion */
/* @region 手势事件处理 */
function onStart(e){
if(e.touches.length!==1)return;
if(!mobile())return;
if(e.target&&e.target.closest&&e.target.closest('.toast'))return;
var open=railOpen();
if(open&&!canClose())return;
if(!open&&!canOpen())return;
var t=e.touches[0];
sx=t.clientX;sy=t.clientY;st=Date.now();
tracking=true;locked=false;mode=null;
}
function onMove(e){
if(!tracking)return;
/* 拖拽过程中出现第二根手指(双指缩放/误触)时,捏合手势接管:
   必须立即撤销拖拽的内联样式与 .gesture-drag 类,
   否则侧栏会停在半开位置、遮罩停在半透明,且 touchend 因
   tracking=false 直接返回,状态无人复位 */
if(e.touches.length!==1){
if(locked)dragOff();
tracking=false;locked=false;mode=null;
return;
}
var t=e.touches[0];
var dx=t.clientX-sx;
var dy=t.clientY-sy;
if(!locked){
var ax=Math.abs(dx),ay=Math.abs(dy);
if(ax<MIN_MOVE&&ay<MIN_MOVE)return;
if(ax>ay*DIR_LOCK){
var open=railOpen();
if(!open&&dx>0&&canOpen()){
mode='open';locked=true;dragOn();
if(typeof pressClear==='function')pressClear();
}else if(open&&dx<0&&canClose()){
mode='close';locked=true;dragOn();
}else{tracking=false;return;}
}else{tracking=false;return;}
return;
}
e.preventDefault();
if(mode==='open'){
var p=Math.min(1,Math.max(0,dx/RAIL_W));
rail.style.transform='translateX('+(-RAIL_W*(1-p))+'px)';
rail.style.boxShadow='20px 0 60px rgba(0,0,0,'+(0.18*p).toFixed(3)+')';
scrim.style.opacity=String(p);
}else{
var p2=Math.min(1,Math.max(0,-dx/RAIL_W));
rail.style.transform='translateX('+(-RAIL_W*p2)+'px)';
rail.style.boxShadow='20px 0 60px rgba(0,0,0,'+(0.18*(1-p2)).toFixed(3)+')';
scrim.style.opacity=String(1-p2);
}
}
function onEnd(e){
if(!tracking)return;
tracking=false;
if(!locked||!mode)return;
var ct=e.changedTouches[0];
var dx=ct.clientX-sx;
var dt=Math.max(1,Date.now()-st);
var vel=Math.abs(dx)/dt;
if(mode==='open'){
var p=Math.min(1,Math.max(0,dx/RAIL_W));
dragOff();
if(dx>0&&(p>OPEN_RATIO||vel>VEL_LIMIT)){
document.body.classList.add('rail-open');
}
}else{
var p2=Math.min(1,Math.max(0,-dx/RAIL_W));
dragOff();
if(dx<0&&(p2>CLOSE_RATIO||vel>VEL_LIMIT)){
document.body.classList.remove('rail-open');
}
}
mode=null;locked=false;
}
function onCancel(){
if(tracking&&locked){dragOff();}
tracking=false;locked=false;mode=null;
}
/* @endregion */
/* @region 事件绑定 */
document.addEventListener('touchstart',onStart,{passive:true});
document.addEventListener('touchmove',onMove,{passive:false});
document.addEventListener('touchend',onEnd,{passive:true});
document.addEventListener('touchcancel',onCancel,{passive:true});
/* @endregion */
})();
/* @endregion */