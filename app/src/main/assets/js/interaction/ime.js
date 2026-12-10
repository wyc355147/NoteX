/*
 * @file       js/interaction/ime.js
 * @description 输入法避让、输入态边到边联动与模态框滚动隔离
 * @version     1.5.2
 */
'use strict';
/* @region 输入法避让模块 */
(function(){
const vv=window.visualViewport;
function fit(){
/* 仅在编辑器遮罩层打开时进行尺寸同步,
 避免非编辑态下对无关 DOM 节点的无效操作与潜在冲突 */
if(!overlay||!overlay.classList.contains('open'))return;
const h=vv?vv.height:window.innerHeight;
const t=vv?vv.offsetTop:0;
overlay.style.height=h+'px';
overlay.style.top=t+'px';
overlay.style.bottom='auto';
}
if(vv){vv.addEventListener('resize',fit);vv.addEventListener('scroll',fit);}
window.addEventListener('resize',fit);
window.addEventListener('orientationchange',()=>setTimeout(fit,80));
fit();
/* 聚焦后的布局同步:输入法弹起会压矮可视区,延时等输入法稳定后
   重新对齐遮罩层高度,避免正文底部被输入法盖住 —— 这是本模块该管的"尺寸"部分。
   这里刻意移除了原先对输入框的 scrollIntoView 调用,原因有三:
   1) 标题固定在 .ed-body 顶部且随输入动态增高,对它执行
      scrollIntoView({block:'center'}) 会把容器一路滚到"把标题摆到视口中央",
      直观表现就是"点一下标题就跳到文末";标题每敲一个字触发的 fitTitle
      高度变化又会与这种滚动持续打架,形成反复跳动。标题聚焦时本就可见,无需滚动。
   2) 正文的光标可见性由 editorBindings 的 ensureCaretVisibleSoon 负责
      (经 editorSupport 的 smartScrollUp/ensureCaretVisible),它读取真实光标几何
      与滚动容器做带目标区/容差/节流的对齐,远比笼统的 scrollIntoView 精确;
      此处再滚一次只会与它互相冲突。
   3) 标签输入框位于正文滚动容器之外,由浏览器原生保证聚焦可见。
   输入法避让只负责尺寸同步,光标与视图位置交给更专业的模块,职责分离。 */
[edTitle,edContent,tagInput].forEach(el=>{
if(!el)return;
el.addEventListener('focus',()=>{
setTimeout(fit,300);
});
});
})();
/* @endregion */
/* @region 输入态与边到边联动 */
(function(){
/* 全局输入态边到边联动:
 使用 focusin/focusout 委托覆盖常驻与动态创建的输入(含弹窗 #dlgInput、
 个人资料昵称、引导昵称、分享阈值等),避免静态数组遗漏导致输入法避让失效 */
let kb=false;
const SKIP_TYPES={hidden:1,checkbox:1,radio:1,button:1,submit:1,reset:1,file:1,range:1,color:1};
function isEditable(el){
if(!el||el.disabled===true||el.readOnly===true)return false;
if(el.isContentEditable==='true')return true;
const tag=el.tagName;
if(tag==='TEXTAREA'||tag==='SELECT')return true;
if(tag!=='INPUT')return false;
return !SKIP_TYPES[String(el.type||'').toLowerCase()];
}
function onIn(){
if(!kb){
kb=true;
/* 先同步当前页状态栏色,再取消边到边,
 确保状态栏转不透明时即贴合当前页面背景 */
_syncInputBarsColor();
if(typeof native!=='undefined'&&native.setEdgeToEdge)native.setEdgeToEdge(false);
}
}
function onOut(){
setTimeout(()=>{
if(!isEditable(document.activeElement)&&kb){
kb=false;
if(typeof native!=='undefined'&&native.setEdgeToEdge)native.setEdgeToEdge(true);
/* 恢复边到边后清空输入页背景色暂存,避免残留干扰主题色 */
if(typeof native!=='undefined'&&native.setInputBarsColor)native.setInputBarsColor(null);
}
},160);
}
document.addEventListener('focusin',e=>{if(isEditable(e.target))onIn();},true);
document.addEventListener('focusout',()=>{onOut();},true);
/* 输入态状态栏配色:取消边到边后状态栏转为不透明,
 其颜色须贴合当前输入所在页面的背景,避免沿用主页固定色造成视觉割裂;
 搜索页背景为 --bg,其余输入所在页面(编辑器/弹窗/设置/引导)为 --surface;
 读取 CSS 变量实际值以自动适配深浅色主题 */
function _syncInputBarsColor(){
if(typeof native==='undefined'||typeof native.setInputBarsColor!=='function')return;
var color=null;
try{
var name=(document.activeElement===spInput)?'--bg':'--surface';
color=getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}catch(e){}
if(color)native.setInputBarsColor(color);
}
})();
/* @endregion */
/* @region 模态框滚动隔离模块 */
(function(){
/* 统一的模态框滚动隔离:自动识别打开的对话框/菜单/面板,
 锁定 body 滚动并在捕获阶段拦截背景 touchmove/wheel,
 同时豁免当前模态框内部可滚容器,防止滚动穿透与多弹窗叠加泄漏。
 采用独立 body.dialog-open 类,不复用全项目共用的 body.locked。 */
const MODAL_SEL='.dlg-wrap.open,.mask.open,.me-mask.open,[role="dialog"][aria-modal="true"].open,'+
'.cm-mask.open,.sheet-panel.open,.ob-sheet-overlay.open,.me-sheet.open,.pick-mask.open,.applock-mask.open,'+
'.ctx.open,.fmenu.open,.share-menu.open,.fab-morph.open,.sheet.open,.ro-overlay.open,.set-overlay.open,'+
'.ed-overlay.open,.overlay.open,.mail-overlay.open,.privacy-sheet.open,.backup-restore-mask.open';
let listeners=false;
let touchY=0;
function onTouchStart(e){touchY=e.touches&&e.touches[0]?e.touches[0].clientY:0;}
function blockScroll(e){
if(!document.body.classList.contains('dialog-open'))return;
/* wheel 用 deltaY 判定方向;touch 用起点与当前位置之差:
 手指向上滑(touchY 变小)内容为向下滚动,delta 记为正 */
const delta=e.type==='wheel'?(e.deltaY||0):
(e.touches&&e.touches[0]?(touchY-e.touches[0].clientY):0);
const path=e.composedPath?e.composedPath():[];
/* 事件路径中存在当前 Modal 内部可滚容器,且未滚到边界时,放行滚动 */
for(let i=0;i<path.length;i++){
const el=path[i];
if(!el||el.nodeType!==1)continue;
const st=getComputedStyle(el);
const oy=st.overflowY;
if(oy!=='auto'&&oy!=='scroll')continue;
if(el.scrollHeight<=el.clientHeight+1)continue;
const top=el.scrollTop,max=el.scrollHeight-el.clientHeight;
if(delta<0?top>0:top<max-1)return;
}
if(e.cancelable)e.preventDefault();
}
function refresh(){
const count=document.querySelectorAll(MODAL_SEL).length;
const on=count>0;
document.body.classList.toggle('dialog-open',on);
if(on&&!listeners){
document.addEventListener('touchstart',onTouchStart,{passive:true,capture:true});
document.addEventListener('touchmove',blockScroll,{passive:false,capture:true});
document.addEventListener('wheel',blockScroll,{passive:false,capture:true});
listeners=true;
}else if(!on&&listeners){
document.removeEventListener('touchstart',onTouchStart,{passive:true,capture:true});
document.removeEventListener('touchmove',blockScroll,{passive:false,capture:true});
document.removeEventListener('wheel',blockScroll,{passive:false,capture:true});
listeners=false;
}
}
const mo=new MutationObserver(refresh);
mo.observe(document.documentElement,{attributes:true,childList:true,subtree:true,attributeFilter:['class','style']});
window.addEventListener('DOMContentLoaded',refresh);
refresh();
})();
/* @endregion */
