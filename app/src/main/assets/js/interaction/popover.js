/*
* @file       js/interaction/popover.js
* @description 浮层栈：统一返回键与外部点击关闭
* @version    1.0.0
*/
'use strict';
/* @region 浮层分类与栈的约定 */
/* 项目里的浮层分三类,关闭来源各不相同,本模块只统一"谁在最上层"这一件事:
   - 长按菜单(.ctx 族):由 menus.js 的 openCtx/openRailCtx 管理,
     cascade.js 中单独成档,不属于本栈;
   - 单选下拉(.dropdown 族):由 render.js/stats.js 直接切 open 类,
     cascade.js 已有"整批摘 open"档,也不属于本栈;
   - 锚定浮层(.share-menu 族):打开在设置面板之上、形态最重,
     原先三份文件(settingsShare/settingsSwitches/appLockSettings)
     各自监听 pointerdown 关闭,且都没有接入返回键 ——
     用返回键只能靠手动点空白才消失,这正是本模块要收口的问题;
   登记顺序即层级顺序:后登记者在上,返回键与外部点击只作用于最上层,
   保证"逐层返回"的直觉,不会一次把多层浮层全部关掉。 */
var _popStack=[];
/* @endregion */
/* @region 浮层登记与查询 */
/* el      : 浮层根元素(带 open 类的那个)
   closeFn : 该浮层的关闭函数,缺省时退化为摘 open 类
   opts    : anchor 触发按钮(点它不算外部,否则 toggle 会闪一下);
             closeOnScroll 是否在外部滚动时关闭(默认否,按需开启);
   重复登记同一元素会先移除旧记录再压栈,避免栈内残留已关闭的浮层 */
function popoverRegister(el,closeFn,opts){
if(!el)return;
var o=opts||{};
popoverUnregister(el);
_popStack.push({el:el,close:(typeof closeFn==='function'?closeFn:null),anchor:o.anchor||null,closeOnScroll:!!o.closeOnScroll});
}
function popoverUnregister(el){
if(!el)return;
for(var i=_popStack.length-1;i>=0;i--){if(_popStack[i].el===el)_popStack.splice(i,1);}
}
function popoverIsOpen(el){
if(!el)return false;
for(var i=0;i<_popStack.length;i++){if(_popStack[i].el===el)return true;}
return false;
}
/* 最上层浮层:栈尾。
   栈内元素可能已被别处直接摘掉 open 类(如设置面板整体关闭),
   这里顺手把这类失效记录剔掉,避免返回键被一个看不见的浮层吃掉 */
function popoverTop(){
var i=_popStack.length-1;
while(i>=0){
var it=_popStack[i];
if(it&&it.el&&it.el.classList&&it.el.classList.contains('open'))return it;
_popStack.splice(i,1);
i--;
}
return null;
}
/* @endregion */
/* @region 关闭入口 */
function _popDoClose(it){
if(!it)return false;
if(typeof it.close==='function'){it.close();}
else if(it.el&&it.el.classList){it.el.classList.remove('open');}
popoverUnregister(it.el);
return true;
}
/* 供 cascade.js 调用:关闭最上一层,返回 true 表示本次返回键已被消费 */
function popoverCloseTop(){
var it=popoverTop();
if(!it)return false;
return _popDoClose(it);
}
function popoverCloseAll(){
while(_popStack.length){if(!_popDoClose(_popStack[_popStack.length-1]))break;}
}
/* @endregion */
/* @region 外部点击与滚动监听 */
/* 触发器自身不在 pointerdown 阶段关闭:由它自己的 click 处理器做 toggle,
   否则一次点击会"先关再开",表现为菜单闪一下就没了 */
function _popOutside(e){
var it=popoverTop();
if(!it)return;
var t=e.target;
if(it.el&&it.el.contains&&it.el.contains(t))return;
if(it.anchor&&(it.anchor===t||(it.anchor.contains&&it.anchor.contains(t))))return;
_popDoClose(it);
}
function _popScroll(e){
var it=popoverTop();
if(!it||!it.closeOnScroll)return;
if(it.el&&it.el.contains&&it.el.contains(e.target))return;
_popDoClose(it);
}
document.addEventListener('pointerdown',_popOutside,true);
addEventListener('scroll',_popScroll,true);
/* @endregion */
