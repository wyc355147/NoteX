/*
* @file       js/components/segment.js
* @description 分段选择控件工厂
* @version     1.0.2
*/
'use strict';
/* @region 分段控件 */
function makeSeg(el,cb){
/* 防重复初始化:若已挂载过则直接返回,避免事件监听器被重复绑定 */
if(!el || el.__segInit) return el;
el.__segInit = true;

const thumb=el.querySelector('.seg-thumb');
const btns=[...el.querySelectorAll('button')];
const cur=()=>btns.findIndex(b=>b.classList.contains('is-on'));
function apply(idx,fire){
/* 容器内没有任何 button 时(模板未渲染/被清空)继续往下会取到
   btns[idx].dataset 而抛错,分段控件应保持静默无效果 */
if(!btns.length)return;
if(idx<0)idx=0;
btns.forEach((b,i)=>b.classList.toggle('is-on',i===idx));
if(thumb){
thumb.style.width=`calc((100% - 6px)/${btns.length})`;
thumb.style.transform=`translateX(${idx*100}%)`;
}
if(fire&&cb)cb(btns[idx].dataset.value,btns[idx]);
}
btns.forEach((b,i)=>b.addEventListener('click',()=>{if(i!==cur())apply(i,true);}));
el.setByValue=v=>apply(btns.findIndex(b=>b.dataset.value===v),false);
return el;
}
/* @endregion */