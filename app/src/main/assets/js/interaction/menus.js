/*
* @file       js/interaction/menus.js
* @description 长按菜单与格式菜单管理
* @version     1.5.0
*/
'use strict';
/* @region 长按聚焦效果 */
/* 启用后长按菜单呼出时对全局背景施加磨砂模糊,
克隆被长按卡片置于模糊层上方以突出当前操作对象;
未启用时全部逻辑短路,零开销保持原有表现 */
let _ctxFocusBackdrop=null;
let _ctxFocusClone=null;
function ctxFocusOn(cardEl){
if(!settings.ctxFocus)return;
if(!cardEl)return;
ctxFocusOff();
/* 尺寸与位置测量:临时禁用 transform 获取精确布局矩形

   背景与缺陷:
   - 项目全局 box-sizing:border-box,卡片位于多列布局中
     (.grid columns:228px / .mail-grid columns:250px),
     列宽是容器可用宽度的分数结果;
   - getComputedStyle().width 在 border-box 元素上的返回语义
     存在浏览器差异:部分场景返回内容盒宽度,部分返回总宽;
     Clone 保持 border-box,style.width 设置的是总宽,
     若以内容盒宽度作为总宽会导致内容盒偏小(padding+border 被重复扣除),
     -webkit-line-clamp 的断行位置偏移,邮件标题末尾被裁(123→12);
   - offsetWidth 是整数四舍五入的 border-box 总宽,列宽为分数时
     引入 0.5px 级误差,同样触发裁切;
   - getBoundingClientRect() 在卡片带 transform 时返回 AABB,不可直接用。

   本方案:
   - 以 inline !important 临时禁用 transform 与 transition 并强制重排;
     此时 getBoundingClientRect() 返回的即为元素的**布局矩形**:
     border-box 总宽/总高(亚像素精度)+ 布局左上角坐标;
   - 读取后立即恢复,原卡片视觉与过渡不受影响;
   - Clone 保持继承的 box-sizing:border-box,width 设为 layoutW;
     Clone 内容盒 = layoutW - padding - border = 原卡片内容盒,
     内容排版逐字符对齐,彻底消除裁切;
   - 位置直接使用布局左上角,无需中心点反推;
   - Clone 初始 transform 为 scale(.965)(邮件附加 rotate(tilt)),
     与原卡片按下状态视觉完全重合;下一帧过渡到 scale(1),
     呈现"卡片从按下态平滑弹回完整"的动画,
     过渡参数与项目既有 .card/.mail-card 的 transition 定义对齐。 */
cardEl.classList.remove('pressing');
if(typeof pressClear==='function')pressClear();
var prevT=cardEl.style.getPropertyValue('transition');
var prevTP=cardEl.style.getPropertyPriority('transition');
cardEl.style.setProperty('transition','none','important');
cardEl.style.setProperty('transform','none','important');
void cardEl.offsetWidth;
var rect=cardEl.getBoundingClientRect();
var layoutW=rect.width;
var layoutH=rect.height;
var layoutLeft=rect.left;
var layoutTop=rect.top;
if(prevT)cardEl.style.setProperty('transition',prevT,prevTP);
else cardEl.style.removeProperty('transition');
cardEl.style.removeProperty('transform');
if(!_ctxFocusBackdrop){
_ctxFocusBackdrop=document.createElement('div');
_ctxFocusBackdrop.className='ctx-focus-backdrop';
document.body.appendChild(_ctxFocusBackdrop);
}
_ctxFocusClone=cardEl.cloneNode(true);
_ctxFocusClone.classList.add('ctx-focus-clone');
_ctxFocusClone.classList.remove('pressing');
if(board&&board.dataset.view==='list'){
_ctxFocusClone.classList.add('list-clone');
}
var isMail=_ctxFocusClone.classList.contains('mail-card');
var tilt='0deg';
if(isMail){
var tv=cardEl.style.getPropertyValue('--tilt');
if(!tv||!tv.trim()){
try{tv=getComputedStyle(cardEl).getPropertyValue('--tilt');}catch(e){}
}
if(tv&&tv.trim())tilt=tv.trim();
}
var t0=isMail?('rotate('+tilt+') scale(.965)'):'scale(.965)';
var t1=isMail?('rotate('+tilt+') scale(1)'):'scale(1)';
_ctxFocusClone.style.position='fixed';
_ctxFocusClone.style.top=layoutTop+'px';
_ctxFocusClone.style.left=layoutLeft+'px';
_ctxFocusClone.style.width=layoutW+'px';
_ctxFocusClone.style.height=layoutH+'px';
_ctxFocusClone.style.zIndex='260';
_ctxFocusClone.style.margin='0';
_ctxFocusClone.style.pointerEvents='none';
_ctxFocusClone.style.animation='none';
_ctxFocusClone.style.transformOrigin='50% 50%';
_ctxFocusClone.style.transition='none';
_ctxFocusClone.style.transform=t0;
document.body.appendChild(_ctxFocusClone);
requestAnimationFrame(function(){
if(!_ctxFocusClone)return;
var dur=isMail?'.3s var(--spring)':'.24s var(--ease)';
_ctxFocusClone.style.transition='transform '+dur+', opacity .25s var(--ease)';
_ctxFocusClone.style.transform=t1;
if(_ctxFocusBackdrop)_ctxFocusBackdrop.classList.add('open');
});
}
function ctxFocusOff(){
if(_ctxFocusBackdrop)_ctxFocusBackdrop.classList.remove('open');
if(_ctxFocusClone){
_ctxFocusClone.classList.add('ctx-focus-out');
var el=_ctxFocusClone;
_ctxFocusClone=null;
setTimeout(function(){el.remove();},300);
}
}
/* @endregion */
/* @region 长按菜单触发 */
/* 长按仅唤起菜单(阻止系统文本选择),多选入口收归菜单项 */
let lastPointerType='mouse', pressingCard=null;
/* 菜单打开时间戳:用于 pointerdown 的时序防御;
   长按触发 contextmenu 后,部分 Android WebView 会取消当前 pointer 序列
   并可能重新发送 pointerdown,若直接响应会导致"未松手菜单即关闭";
   记录打开时刻,pointerdown 在 400ms 内一律忽略,从时序维度拦截重发 */
let _ctxOpenedAt=0;
function pressClear(){
if(pressingCard){
pressingCard.classList.remove('pressing');
pressingCard.style.removeProperty('transform');
pressingCard=null;
}
}
board.addEventListener('pointerdown',e=>{
/* 菜单打开时忽略 pointerdown:
   Android WebView 在长按识别完成后可能重发 pointerdown,
   若不加拦截,board 层会重新给卡片添加 .pressing 与 inline transform,
   导致菜单打开期间卡片持续保持缩小态(视觉残留);
   菜单打开期间 board 层不响应任何 pointerdown,
   卡片按下的视觉反馈由"菜单打开前的原始手势"提供;
   该拦截与 document.pointerdown 的三重防御协同,
   从 board 层与 document 层两个维度杜绝长按手势的重发副作用 */
if(ctx&&ctx.classList.contains('open'))return;
lastPointerType=e.pointerType;
const card=e.target.closest('.card');
if(card&&e.pointerType==='touch'&&!selecting){
pressingCard=card;
card.classList.add('pressing');
card.style.setProperty('transform','scale(.965)','important');
}
});
['pointerup','pointercancel'].forEach(ev=>board.addEventListener(ev,pressClear));
board.addEventListener('contextmenu',e=>{
e.preventDefault();
const card=e.target.closest('.card');
if(!card||selecting)return;
pressClear();
if(lastPointerType==='touch'&&settings.vibrate&&navigator.vibrate)navigator.vibrate(18);
openCtx(card.dataset.id,e.clientX,e.clientY);
});
function openCtx(id,x,y){
ctxId=id;const n=find(id);if(!n)return;
ctx.dataset.mode=n.trashed?'trash':'normal';
$('#ctxPinTxt').textContent=n.pinned?'取消置顶':'置顶';
$('#ctxFavTxt').textContent=n.fav?'取消收藏':'收藏';
if(typeof positionMenuAtPoint==='function'){
positionMenuAtPoint(ctx,x,y);
}else{
const mw=ctx.offsetWidth;
const mh=ctx.offsetHeight;
const vw=innerWidth;
const vh=innerHeight;
const gap=8;
let px,py,ox,oy;
if(x+mw+gap<=vw){px=x;ox='left';}
else if(x-mw-gap>=0){px=x-mw;ox='right';}
else{px=Math.max(gap,vw-mw-gap);ox='right';}
if(y+mh+gap<=vh){py=y;oy='top';}
else if(y-mh-gap>=0){py=y-mh;oy='bottom';}
else{py=Math.max(gap,vh-mh-gap);oy='bottom';}
ctx.style.left=px+'px';
ctx.style.top=py+'px';
ctx.style.transformOrigin=oy+' '+ox;
}
ctx.classList.add('open');
_ctxOpenedAt=Date.now();
/* 长按聚焦:查找被长按的卡片元素并触发聚焦效果 */
var cardEl=board.querySelector('.card[data-id="'+id+'"]');
if(cardEl)ctxFocusOn(cardEl);
}
/* @endregion */
/* @region 长按菜单事件 */
/* privacyOut 分支仅在隐私模式下存在:
   privacy.js 的 _privacyExtendCtx 会在启动适配时向 ctx 注入
   <button data-ca="privacyOut">,由本处 click 委托统一分发;
   typeof 防御确保在主模式下(privacyMoveOut 未定义时)静默跳过,
   不影响任何既有菜单项的行为 */
ctx.addEventListener('click',e=>{
const b=e.target.closest('[data-ca]');if(!b)return;
const id=ctxId;ctx.classList.remove('open');ctxFocusOff();
const n=find(id);if(!n)return;
switch(b.dataset.ca){
case 'edit':
/* 重命名:不再进编辑器(单击卡片已能编辑),只改标题。
   空标题允许(与编辑器一致:标题为空时卡片回落到正文首行),
   值未变化时不写盘、不推进 updatedAt,避免无意义的排序跳动 */
if(typeof promptDlg==='function'){
promptDlg({title:'重命名笔记',value:n.title||'',placeholder:'输入笔记标题',ok:'保存',allowEmpty:true}).then(function(v){
if(v===null||v===undefined)return;
var t=String(v).trim();
if(t===(n.title||''))return;
n.title=t;
n.updatedAt=Date.now();
persist();renderAll();
if(typeof toast==='function')toast((typeof window!=='undefined'&&typeof window.t==='function')?window.t('已重命名为「{t}」',{t:(t||'无标题')}):('已重命名为「'+(t||'无标题')+'」'));
}).catch(function(){});
}else{
openEditor(id);
}
break;
case 'select':enterSelect(id);break;
case 'pin':togglePin(id);break;
case 'fav':toggleFav(id);break;
case 'share':shareNote(n);break;
case 'dup':duplicateNote(n);break;
case 'restore':restoreNote(id);break;
case 'del':deleteNote(id);break;
case 'forever':delForever(id);break;
case 'privacyOut':
if(typeof privacyMoveOut==='function')privacyMoveOut(id);
break;
case 'privacyIn':
/* 主系统侧:把这篇笔记搬进隐私库。菜单项显隐由 CSS 控制
   (开关 + 隐私系统已启用 + 非回收站),这里只在真正点到时执行,
   typeof 防御保证 privacy.js 未加载时静默跳过 */
if(typeof privacyMoveInFromMain==='function')privacyMoveInFromMain(id);
break;
}
});
/* 菜单外部点击关闭:
   三重防御避免"长按未松手时模糊被误关闭":
   1) 点击菜单内 → 交给菜单项 click 处理,不在此关闭;
   2) 菜单打开 400ms 内的 pointerdown → 忽略;
      拦截部分 Android WebView 在长按识别完成后重新发送的 pointerdown;
   3) pointerdown 落在任意卡片上 → 忽略;
      避免用户"长按后继续按住卡片"或"按住其他卡片"时误关闭菜单;
      点击卡片的行为由 board.click 处理器接管(先关菜单再执行),
      不依赖此处 pointerdown 关闭;
   仅当 pointerdown 落在上述三类之外(空白区域、侧栏、顶栏等)才关闭菜单。
   该策略的核心语义:菜单关闭应由"用户的独立、明确的外部点击"触发,
   而非"当前长按手势的延续"触发。 */
let _ctxClickBlocked=false;
document.addEventListener('pointerdown',e=>{
if(e.target.closest('.ctx'))return;
if(Date.now()-_ctxOpenedAt<400)return;
if(e.target.closest('.card, .mail-card'))return;
if(ctx.classList.contains('open')){
_ctxClickBlocked=true;
setTimeout(function(){_ctxClickBlocked=false;},500);
ctx.classList.remove('open');ctxFocusOff();
}
if(!e.target.closest('#fmtMenu')&&!e.target.closest('.fmtOpen'))closeFmtMenu();
});
document.addEventListener('click',function(e){
if(_ctxClickBlocked){
e.stopPropagation();
e.preventDefault();
_ctxClickBlocked=false;
}
},true);
/* 滚动收起浮层:菜单内部自身滚动除外,避免内容滚动误触关闭 */
addEventListener('scroll',e=>{
const t=e.target;
if(fmtMenu.contains(t))return;
ctx.classList.remove('open');ctxFocusOff();
closeFmtMenu();
},true);
addEventListener('resize',()=>{ctx.classList.remove('open');ctxFocusOff();closeFmtMenu();});
/* @endregion */
/* @region 格式菜单模块 */
/* 全局唯一菜单实例:fixed 定位 + JS 坐标钳制,彻底规避父级滚动容器裁剪与层叠遮挡 */
function openFmtMenu(anchor){
fmtMenu.classList.add('open');
if(innerWidth<840){
fmtMenu.classList.add('sheet-mode');
fmtMenu.style.cssText='';
return;
}
fmtMenu.classList.remove('sheet-mode');
const r=anchor.getBoundingClientRect();
const mw=Math.min(352,innerWidth-16);
fmtMenu.style.width=mw+'px';
const mh=fmtMenu.offsetHeight;
let left=Math.max(8,Math.min(r.left,innerWidth-mw-8));
let top=r.top-mh-10,origin='bottom left';
if(top<8){top=Math.min(r.bottom+10,Math.max(8,innerHeight-mh-8));origin='top left';}
fmtMenu.style.left=left+'px';
fmtMenu.style.top=top+'px';
fmtMenu.style.transformOrigin=origin;
}
function closeFmtMenu(){
fmtMenu.classList.remove('open');
$$('.fmtOpen').forEach(b=>b.classList.remove('open'));
}
$$('.fmtOpen').forEach(b=>b.addEventListener('click',e=>{
e.stopPropagation();
if(fmtMenu.classList.contains('open')){closeFmtMenu();return;}
$$('.fmtOpen').forEach(x=>x.classList.remove('open'));
b.classList.add('open');
openFmtMenu(b);
}));
/* 选区保护:textarea 仍聚焦时捕获选区;存在选区则阻止默认行为避免失焦取消选区,
无选区时不拦截以保证菜单可滚动 */
function fmtPreserve(e){
if(edContent && document.activeElement===edContent)captureSel();
if(edContent&&edContent.selectionStart!==edContent.selectionEnd)e.preventDefault();
}
$$('.fmtOpen').forEach(b=>b.addEventListener('pointerdown',fmtPreserve));
fmtMenu.addEventListener('pointerdown',e=>{ if(e.target.closest('button'))fmtPreserve(e); });
fmtMenu.addEventListener('click',e=>{
if(typeof restoreSel==='function')restoreSel();
const c=e.target.closest('[data-color]');
if(c){takeSnap();applyColor(c.dataset.color,false);closeFmtMenu();return;}
const g=e.target.closest('[data-bgc]');
if(g){takeSnap();applyColor(g.dataset.bgc,true);closeFmtMenu();return;}
const b=e.target.closest('[data-fmt]');
if(b){
const f=FMT[b.dataset.fmt];
if(f){takeSnap();f();}
closeFmtMenu();
}
});
/* @endregion */