/*
* @file       js/editor/ui/drag.js
* @description 编辑器分栏拖拽与底部抽屉拖拽
* @version     1.0.0
*/
'use strict';
/* @region 分栏拖拽 */
let dragging=false;
if(edDivider){
_on(edDivider,'pointerdown',e=>{
e.preventDefault();
dragging=true;edDivider.classList.add('drag');
document.body.classList.add('dragging');
edDivider.setPointerCapture(e.pointerId);
});
_on(edDivider,'pointermove',e=>{
if(!dragging)return;
const rect=edSplit.getBoundingClientRect();
let x=e.clientX-rect.left;
if(settings.side==='right')x=rect.width-x;
x=Math.max(240,Math.min(x,Math.min(480,rect.width*0.6)));
settings.split=Math.round(x);
edSplit.style.setProperty('--split',x+'px');
});
const endDrag=()=>{
if(!dragging)return;
dragging=false;edDivider.classList.remove('drag');
document.body.classList.remove('dragging');
saveSettings();
};
_on(edDivider,'pointerup',endDrag);
_on(edDivider,'pointercancel',endDrag);
_on(edDivider,'dblclick',()=>{
settings.split=320;saveSettings();
edSplit.style.setProperty('--split','320px');
toast('分栏宽度已复位');
});
}
/* @endregion */
/* @region 底部抽屉拖拽 */
const edSide=$('.ed-side');
const edHandle=$('#edHandle');
const sheetScrim=$('#sheetScrim');
let sheetDrag=null;
function sheetEnd(){
if(!sheetDrag)return;
if(edSide)edSide.style.transition='';
if(sheetScrim)sheetScrim.style.opacity='';
const h=edSide?edSide.offsetHeight:0;
const dt=Date.now()-sheetDrag.t0;
const vel=sheetDrag.dy/Math.max(1,dt);
if(sheetDrag.dy>h*0.3||vel>0.55){
if(editor)editor.classList.remove('sheet-open');
}
if(edSide)edSide.style.transform='';
sheetDrag=null;
}
if(edHandle){
_on(edHandle,'pointerdown',e=>{
if(innerWidth>=840)return;
sheetDrag={y:e.clientY,dy:0,t0:Date.now()};
if(edSide)edSide.style.transition='none';
try{edHandle.setPointerCapture(e.pointerId);}catch(_){}
});
_on(edHandle,'pointermove',e=>{
if(!sheetDrag)return;
const dy=e.clientY-sheetDrag.y;
sheetDrag.dy=dy;
const off=Math.max(0,dy);
if(edSide)edSide.style.transform='translateY('+off+'px)';
if(sheetScrim)sheetScrim.style.opacity=String(Math.max(0,1-off/(edSide?edSide.offsetHeight:1)));
});
_on(edHandle,'pointerup',sheetEnd);
_on(edHandle,'pointercancel',sheetEnd);
}
/* @endregion */