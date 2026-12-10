/*
* @file       js/editor/ui/formatMenu.js
* @description 格式菜单颜色按钮动态渲染，色板取自 palette.js
* @version     1.0.1
*/
'use strict';
/* @region 颜色按钮渲染 */
/* 依据 palette.js 的 FORMAT_COLORS 权威色板,动态生成格式菜单中的文字色与背景色按钮;
   消除 index.html 中色值硬编码造成的资源私有化与重复定义(规范 11.4);
   事件绑定由 menus.js 通过事件委托统一处理,本模块只负责结构生成,职责单一 */
(function(){
function buildGroup(group){
var host=document.querySelector('[data-color-group="'+group+'"]');
if(!host)return;
var attr=group==='text'?'data-color':'data-bgc';
var restoreFmt=group==='text'?'uncolor':'unbgcolor';
var restoreLabel=group==='text'?'恢复默认颜色':'移除背景色';
var html='';
FORMAT_COLORS.forEach(function(c){
html+='<button class="fmc" '+attr+'="'+c.value+'" title="'+esc(c.name)+'" style="background:'+c.value+'"></button>';
});
html+='<button class="fmc def" data-fmt="'+restoreFmt+'" title="'+restoreLabel+'"></button>';
host.innerHTML=html;
}
buildGroup('text');
buildGroup('bg');
})();
/* @endregion */