/*
* @file       js/interaction/position.js
* @description 浮层四象限弹出定位公有工具
* @version     1.3.2
*/
'use strict';
/* 顶部安全区高度:沉浸/全屏时状态栏压在页面之上,
   浮层若按 y=8 钳制,菜单第一项会被状态栏叠住 */
function _posSafeTop(){
try{
var v=getComputedStyle(document.documentElement).getPropertyValue('--sat');
var n=v?parseFloat(v):0;
return (isFinite(n)&&n>0)?n:0;
}catch(e){return 0;}
}
/* @region 四象限弹出定位 */
/* 以坐标点为锚点的四象限弹出定位:根据锚点在视口中的位置动态决定展开方向,
确保菜单始终完整显示在可视区域内,绝不超出屏幕边界。
使用 offsetWidth/offsetHeight 获取布局尺寸,不受 transform:scale 影响。
boundEl 为可选边界元素:提供时以该元素的视口矩形为约束域,
用于将菜单限制在模态框等容器内部,避免在容器外的遮罩层区域渲染;
不提供时行为等同历史版本,以视口为约束域 */
function positionMenuAtPoint(el,x,y,boundEl){
var gap=8;
var mw=el.offsetWidth;
var mh=el.offsetHeight;
/* 约束域:默认视口;boundEl 提供且有效时改用其视口矩形 */
var bl=0,bt=_posSafeTop(),br=innerWidth,bb=innerHeight;
if(boundEl){
var r=boundEl.getBoundingClientRect();
if(r.width>0&&r.height>0){
bl=r.left;bt=r.top;br=r.right;bb=r.bottom;
}
}
var px,py,ox,oy;
/* 水平象限:右侧空间充足则向右展开,否则向左展开 */
if(x+mw+gap<=br){px=x;ox='left';}
else if(x-mw-gap>=bl){px=x-mw;ox='right';}
else{px=Math.max(bl+gap,br-mw-gap);ox='right';}
/* 垂直象限:下方空间充足则向下展开,否则向上展开 */
if(y+mh+gap<=bb){py=y;oy='top';}
else if(y-mh-gap>=bt){py=y-mh;oy='bottom';}
else{py=Math.max(bt+gap,bb-mh-gap);oy='bottom';}
py=Math.min(Math.max(py,bt+gap),Math.max(bt+gap,bb-mh-gap));
el.style.left=px+'px';
el.style.top=py+'px';
el.style.transformOrigin=oy+' '+ox;
}
/* 以锚点元素为基准的弹出定位:
   菜单"左对齐锚点左边缘并向下展开",视觉上从锚点正下方开始向右延伸,
   符合行业标准下拉菜单的交互直觉(如系统设置、Material Design 下拉)。
   水平策略(优先级从高到低):
     1) 左对齐锚点左边缘(菜单左边缘 = 锚点左边缘,菜单向右延伸);
     2) 左对齐越界时,改右对齐锚点右边缘(菜单右边缘 = 锚点右边缘,菜单向左延伸);
     3) 两者均越界时,在约束域内水平钳制。
   垂直策略(优先级从高到低):
     1) 下方空间充足则向下展开(菜单顶部 = 锚点底部 + gap);
     2) 否则向上展开(菜单底部 = 锚点顶部 - gap);
     3) 均不足则钳制到约束域内。
   boundEl 语义与 positionMenuAtPoint 一致 */
function positionMenuAtAnchor(el,anchorEl,boundEl){
var gap=8;
var r=anchorEl.getBoundingClientRect();
var mw=el.offsetWidth;
var mh=el.offsetHeight;
var bl=0,bt=_posSafeTop(),br=innerWidth,bb=innerHeight;
if(boundEl){
var cr=boundEl.getBoundingClientRect();
if(cr.width>0&&cr.height>0){
bl=cr.left;bt=cr.top;br=cr.right;bb=cr.bottom;
}
}
var px,py,ox,oy;
/* 水平:优先左对齐锚点左边缘(菜单从锚点正下方开始向右延伸);
左对齐越界则改右对齐锚点右边缘;仍越界则水平钳制 */
if(r.left+mw+gap<=br){px=r.left;ox='left';}
else if(r.right-mw>=bl+gap){px=r.right-mw;ox='right';}
else{px=Math.max(bl+gap,Math.min(r.left,br-mw-gap));ox='left';}
/* 兜底钳制:锚点自身部分越界时(如容器正在位移动画中),
   上面的"右对齐锚点右边缘"会算出 > 约束域右缘的坐标,这里统一收回域内 */
px=Math.min(Math.max(px,bl+gap),Math.max(bl+gap,br-mw-gap));
/* 垂直:优先下方展开,空间不足则向上展开 */
if(r.bottom+mh+gap<=bb){py=r.bottom+gap;oy='top';}
else if(r.top-mh-gap>=bt){py=r.top-mh-gap;oy='bottom';}
else{py=Math.max(bt+gap,bb-mh-gap);oy='bottom';}
el.style.left=px+'px';
el.style.top=py+'px';
el.style.transformOrigin=oy+' '+ox;
}
/* @endregion */