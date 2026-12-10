/*
* @file       js/interaction/ripple.js
* @description 水波纹触感反馈与全局长按拦截
* @version     1.0.0
*/
'use strict';
/* @region 水波纹与触感模块 */
document.addEventListener('pointerdown',e=>{
if(e.pointerType==='mouse'&&e.button!==0)return;
const t=e.target.closest('.ripple');
if(t){
const r=t.getBoundingClientRect(),s=document.createElement('i');
s.className='ink';
const d=Math.max(r.width,r.height)*2.1;
s.style.cssText=`width:${d}px;height:${d}px;left:${e.clientX-r.left-d/2}px;top:${e.clientY-r.top-d/2}px`;
t.appendChild(s);setTimeout(()=>s.remove(),650);
if(settings.vibrate&&navigator.vibrate&&e.pointerType!=='mouse')navigator.vibrate(6);
}
});
/* @endregion */
/* @region 全局长按菜单拦截 */
document.addEventListener('contextmenu',e=>{
if(e.target.closest('input,textarea,[contenteditable="true"]'))return;
e.preventDefault();
});
/* @endregion */