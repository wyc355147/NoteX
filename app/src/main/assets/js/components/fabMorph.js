/*
* @file       js/components/fabMorph.js
* @description Morph 公共组件：FAB 原位生长为面板，右下角锚定
* @version     1.1.4
*/
'use strict';
/* @region 模块说明 */
/* 通用锚定 Morph 组件，把任意 FAB 类触发器"原地生长"为菜单面板；
   与普通弹出菜单的区别（决定视觉感知的核心）：
   - 普通菜单：从某点弹出，与按钮无共享固定角，视觉是"按钮旁出现菜单"；
   - 本组件：面板的右下角全程钉在触发器的右下角，其余三角向外推开，
     视觉是"按钮本身膨胀成面板"，参考 Apple Hero transition / MD3 FAB 展开。
   几何数学（保证右下角锚定）：
     设触发器矩形 (r.left, r.top, r.right, r.bottom)，目标面板宽 W 高 H；
     锚定右下角 ⇒ 目标 right = r.right，bottom = r.bottom，
     即 targetLeft = r.right − W，targetTop = r.bottom − H − offset。
     动画期 left 与 width 使用相同曲线与时长，变化量互为相反数：
       Δleft = r.right − W − r.left = r.width − W
       Δwidth = W − r.width
       Δleft + Δwidth = 0
     任意时刻 t：right(t) = left(t) + width(t)
                = (r.left + Δleft·f(t)) + (r.width + Δwidth·f(t))
                = r.left + r.width + 0 = r.right（恒定）
     同理 bottom(t) = r.bottom − offset 恒定。这就是锚定 morph 的数学本质。
   动态宽度：
   - 面板宽度由内容自然宽度决定（width:max-content 测量），
     受 minWidth / maxWidth 双向钳制，避免"内容少但面板过宽"；
   - 极窄屏自动以 maxWidth = 视口宽 − 24 兜底，确保任何设备不溢出；
   - 内容超出 maxWidth 时，.mo 的 ellipsis 规则保证文字被裁剪而不撑破布局。
   API：
   fabMorph.open(anchor, {
     items: [
       { icon:'back', label:'返回主系统', onClick:fn },
       { divider:true },
       { icon:'trash', label:'删除', onClick:fn, danger:true }
     ],
     minWidth: 180,          // 最小宽度（px），默认 180
     maxWidth: 280,          // 最大宽度（px），默认 280
     maxHeight: 0,           // 最大高度（px），0=不限；超过时内部滚动
     offset: 0,              // 面板底部与触发器底部的间距，默认 0（完全重合）
     className: '',          // 附加到面板根节点的自定义类
     ariaLabel: '菜单',      // 面板无障碍标签
     onOpen: fn,             // 展开完成后回调
     onClose: fn             // 收缩完成后回调
   });
   fabMorph.close(afterFn?);  // afterFn 在收缩动画完成后调用
   fabMorph.isOpen();         // 当前是否展开

   v1.1.0 变更：
   - 动画提速：展开几何 380ms → 320ms，内容延迟 180ms → 100ms，
     关闭几何 280ms → 200ms，节奏更利落，内容出现不再滞后；
   - 修复关闭期点击穿透：close() 立即将面板 pointer-events 设为 none，
     杜绝"点空白关闭后立即再点原菜单项区域触发按钮"的缺陷；
   - 增加 onOpen / onClose 生命周期回调，用于外部联动；
   - 增加 maxHeight（内部滚动）、className（外观定制）、ariaLabel（无障碍）；
   - 复用性清理：打开时若检测到上一次关闭的残留定时器，
     先清理再重新打开，保证快速 open-close-open 时不出现状态错乱。 */
/* @endregion */
/* @region 组件状态 */
let _el=null;
let _inner=null;
let _open=false;
let _anchor=null;
let _config=null;
let _contentTimer=null;
let _closeStartTimer=null;
let _hideTimer=null;
/* @endregion */
/* @region DOM 构造 */
function _ensureEl(){
if(_el)return;
_el=document.createElement('div');
_el.className='fab-morph';
_el.id='fabMorph';
_el.style.visibility='hidden';
_inner=document.createElement('div');
_inner.className='fab-morph-inner';
_el.appendChild(_inner);
document.body.appendChild(_el);
_el.addEventListener('click',_onItemClick);
}
function _renderItems(items){
if(!_inner)return;
var html='';
items.forEach(function(it,idx){
if(it.divider){
html+='<hr class="ctx-sep">';
return;
}
var cls='mo ripple'+(it.danger?' danger':'');
var icon=it.icon?'<span data-ico="'+it.icon+'"></span>':'';
/* 菜单项文案属于渲染数据:统一走公共转义,避免将来接入
   笔记标题/文件名等用户输入时成为本地 HTML 注入点 */
var label=esc(it.label==null?'':String(it.label));
html+='<button class="'+cls+'" data-fm-idx="'+idx+'">'+icon+label+'</button>';
});
_inner.innerHTML=html;
if(typeof fillIcons==='function')fillIcons(_inner);
}
/* @endregion */
/* @region 事件分发 */
function _onItemClick(e){
if(!_open)return;
var btn=e.target.closest('[data-fm-idx]');
if(!btn||!_config)return;
var idx=parseInt(btn.dataset.fmIdx,10);
var items=_config.items||[];
var item=items[idx];
if(!item)return;
/* 先关闭再执行：用户点击菜单项时立即看到关闭动作，
   回调中的副作用（打开编辑器/弹出对话框/跳转页面）随之发生，
   视觉上"点完即生效"，收缩动画退居背景 */
close();
if(typeof item.onClick==='function'){
try{item.onClick();}catch(_){}
}
}
function _onOutside(e){
if(!_open)return;
if(_el&&_el.contains(e.target))return;
close();
}
function _onEsc(e){
if(e.key==='Escape'&&_open){
e.preventDefault();
e.stopImmediatePropagation();
close();
}
}
function _onScroll(e){
if(!_open)return;
if(_el&&_el.contains(e.target))return;
close();
}
/* @endregion */
/* @region 打开 */
function open(anchor,config){
if(_open)return;
if(!anchor)return;
/* 清理上次关闭可能残留的定时器：
   用户在展开—收缩—再展开的快速操作序列中，
   上一轮 close 的 content fade / close start / hide 定时器
   可能仍在排队；若不清理，会在新一轮打开后触发关闭动作，
   造成面板瞬开瞬关 */
if(_contentTimer){clearTimeout(_contentTimer);_contentTimer=null;}
if(_closeStartTimer){clearTimeout(_closeStartTimer);_closeStartTimer=null;}
if(_hideTimer){clearTimeout(_hideTimer);_hideTimer=null;}
/* 上一轮 close 的收尾定时器若刚被上面清掉,旧锚点会停留在
   opacity:0 / pointer-events:none 的隐藏态(且记录值被污染成 '0'),
   导致该触发器永久不可见、不可点,只能刷新页面;
   打开新面板前先按记录值把旧锚点还原,再重置记录 */
if(_anchor&&typeof _anchor._prevOpacity==='string'){
_anchor.style.opacity=_anchor._prevOpacity;
_anchor.style.pointerEvents=_anchor._prevPE||'';
delete _anchor._prevOpacity;
delete _anchor._prevPE;
}
config=config||{};
_config={
items:config.items||[],
minWidth:config.minWidth||180,
maxWidth:config.maxWidth||280,
maxHeight:config.maxHeight||0,
offset:typeof config.offset==='number'?config.offset:0,
className:config.className||'',
ariaLabel:config.ariaLabel||'菜单',
onOpen:typeof config.onOpen==='function'?config.onOpen:null,
onClose:typeof config.onClose==='function'?config.onClose:null
};
_ensureEl();
_renderItems(_config.items);
/* 附加自定义类：清除上一轮可能存在的自定义类，再叠加本轮 */
_el.className='fab-morph'+( _config.className?' '+_config.className:'')+' open';
_el.setAttribute('role','menu');
_el.setAttribute('aria-label',_config.ariaLabel);
_anchor=anchor;
_open=true;
/* 恢复交互能力（上一次 close 可能已将 pointer-events 置为 none） */
_el.style.pointerEvents='';
_inner.style.pointerEvents='';
var r=anchor.getBoundingClientRect();
var vw=window.innerWidth;
var safe=12;
var maxW=Math.min(_config.maxWidth,vw-safe*2);
var minW=Math.min(_config.minWidth,maxW);
/* 测量阶段：元素保持 hidden，移到视口外避免闪烁；
   清空所有过渡，确保初始状态被浏览器立即提交为测量起点；
   inner 用 width:max-content + white-space:nowrap 让内容不换行、
   自行撑开到自然宽度，从而测得"内容真实需要的宽度"；
   这是动态宽度的核心——不预设固定宽度，由内容决定 */
_el.style.transition='none';
_el.style.visibility='hidden';
_el.style.left='-9999px';
_el.style.top='0';
_el.style.width='0';
_el.style.height='0';
_inner.style.width='max-content';
_inner.style.whiteSpace='nowrap';
_inner.style.transition='none';
_inner.style.opacity='0';
_inner.style.maxHeight='';
_inner.style.overflowY='';
void _el.offsetWidth;
var naturalW=_inner.offsetWidth;
var naturalH=_inner.offsetHeight;
/* 动态宽度：内容自然宽度 → 钳制到 [minW, maxW] */
var targetW=Math.min(Math.max(naturalW,minW),maxW);
var targetH=naturalH>0?naturalH:180;
/* maxHeight 支持：内容自然高度超出时启用内部滚动 */
if(_config.maxHeight>0&&naturalH>_config.maxHeight){
targetH=_config.maxHeight;
_inner.style.maxHeight=_config.maxHeight+'px';
_inner.style.overflowY='auto';
}
/* 恢复 inner 布局：宽度锁定为目标宽度，解除 nowrap（.mo 自身的 nowrap 由 CSS 保证），
   避免运行时宽度抖动 */
_inner.style.width=targetW+'px';
_inner.style.whiteSpace='';
/* 锚定右下角计算目标位置：
   tLeft = r.right - targetW ⇒ right = tLeft + targetW = r.right（恒定）
   tTop  = r.bottom - targetH - offset ⇒ bottom = tTop + targetH = r.bottom - offset
   offset 默认 0，即右下角完全重合 */
var tLeft=r.right-targetW;
var tTop=r.bottom-targetH-_config.offset;
/* 屏幕边界兜底：极窄/极矮屏时钳制到安全区；
   仅当面板大于可用空间时触发，属于极端场景 */
if(tLeft<safe)tLeft=safe;
if(tTop<safe)tTop=safe;
/* 初始几何 = 触发器矩形，视觉上与触发器完全重合 */
_el.style.left=r.left+'px';
_el.style.top=r.top+'px';
_el.style.width=r.width+'px';
_el.style.height=r.height+'px';
_el.style.borderRadius='19px';
_el.style.background='var(--accent)';
_el.style.boxShadow='0 10px 26px color-mix(in srgb, var(--accent) 46%, transparent)';
_el.style.visibility='visible';
/* 隐藏触发器本体：面板与触发器完全重合，
   此时若两者同时可见会形成双重视觉与事件冲突；
   opacity:0 + pointer-events:none 保证视觉唯一且点击由面板接管；
   记录原值以便关闭时精确还原 */
_anchor._prevOpacity=anchor.style.opacity;
_anchor._prevPE=anchor.style.pointerEvents;
anchor.style.opacity='0';
anchor.style.pointerEvents='none';
/* 强制重排：提交初始几何为过渡起点 */
void _el.offsetWidth;
/* 展开过渡（提速至 320ms）：
   left/top/width/height 使用同一曲线与时长，保证右下角全程锚定；
   采用 MD3 emphasized-decelerate，先快后慢，收尾舒缓；
   border-radius/background/box-shadow 用 200ms 略早完成，
   避免背景过早变白造成面板"空心"观感 */
var dur=320;
var ease='cubic-bezier(.05,.7,.1,1)';
_el.style.transition=
'left '+dur+'ms '+ease+', '+
'top '+dur+'ms '+ease+', '+
'width '+dur+'ms '+ease+', '+
'height '+dur+'ms '+ease+', '+
'border-radius 200ms '+ease+', '+
'background 200ms '+ease+', '+
'box-shadow 200ms '+ease;
_el.style.left=tLeft+'px';
_el.style.top=tTop+'px';
_el.style.width=targetW+'px';
_el.style.height=targetH+'px';
_el.style.borderRadius='16px';
_el.style.background='var(--surface)';
_el.style.boxShadow='var(--shadow)';
/* 内容淡入（延迟从 180ms 降至 100ms，内容更快出现）：
   对应尺寸动画约 40% 进度，此时面板已初具形态，内容出现不显拥挤 */
_contentTimer=setTimeout(function(){
_contentTimer=null;
if(!_open)return;
_inner.style.transition='opacity 180ms var(--ease)';
_inner.style.opacity='1';
},100);
/* 监听器异步添加：避免本次 click 触发后立即被外部点击监听误判为关闭 */
setTimeout(function(){
if(!_open)return;
document.addEventListener('pointerdown',_onOutside,true);
document.addEventListener('keydown',_onEsc,true);
window.addEventListener('scroll',_onScroll,true);
window.addEventListener('resize',_onScroll);
},0);
/* onOpen 回调：几何动画与内容淡入均开始后调用，
   便于调用方在动画进行中做联动（如状态更新、埋点） */
if(_config.onOpen){
setTimeout(function(){
if(!_open)return;
try{_config.onOpen();}catch(_){}
},dur);
}
}
/* @endregion */
/* @region 关闭 */
function close(afterFn){
if(!_open){
if(typeof afterFn==='function')afterFn();
return;
}
_open=false;
/* 摘除打开态标记:供全局模态框滚动隔离模块识别并解除背景锁 */
if(_el)_el.classList.remove('open');
/* 清理开启阶段的延迟定时器，避免关闭后内容再次淡入 */
if(_contentTimer){clearTimeout(_contentTimer);_contentTimer=null;}
document.removeEventListener('pointerdown',_onOutside,true);
document.removeEventListener('keydown',_onEsc,true);
window.removeEventListener('scroll',_onScroll,true);
window.removeEventListener('resize',_onScroll);
var el=_el;
var anchor=_anchor;
if(!el||!anchor){
if(typeof afterFn==='function')afterFn();
return;
}
/* 关键修复：立即禁用整个面板的指针事件：
   关闭动画期间（50ms 内容淡出 + 200ms 几何收缩 + 20ms 尾部）面板仍可见，
   若不禁用 pointer-events，用户在收缩过程中或收缩完成后立即点击
   面板原位置（此时面板已缩至 FAB 大小但仍有 pointer-events:auto），
   会触发菜单项按钮的 click 事件（例如"彻底删除"），造成危险操作；
   在 close() 入口即设为 none，从根源杜绝点击穿透；
   open() 入口再恢复为 auto，保证下次打开时正常交互 */
el.style.pointerEvents='none';
_inner.style.pointerEvents='none';
/* 内容先行淡出：50ms 短于面板收缩，避免内容在压缩中变形被看见 */
_inner.style.transition='opacity 50ms var(--ease)';
_inner.style.opacity='0';
var cfg=_config;
if(_closeStartTimer)clearTimeout(_closeStartTimer);
_closeStartTimer=setTimeout(function(){
_closeStartTimer=null;
var r=anchor.getBoundingClientRect();
/* 收缩提速至 200ms，emphasized-accelerate 曲线先慢后快、快速退出 */
var dur=200;
var ease='cubic-bezier(.3,0,.8,.15)';
el.style.transition=
'left '+dur+'ms '+ease+', '+
'top '+dur+'ms '+ease+', '+
'width '+dur+'ms '+ease+', '+
'height '+dur+'ms '+ease+', '+
'border-radius 180ms '+ease+', '+
'background 180ms '+ease+', '+
'box-shadow 180ms '+ease;
el.style.left=r.left+'px';
el.style.top=r.top+'px';
el.style.width=r.width+'px';
el.style.height=r.height+'px';
el.style.borderRadius='19px';
el.style.background='var(--accent)';
el.style.boxShadow='0 10px 26px color-mix(in srgb, var(--accent) 46%, transparent)';
if(_hideTimer)clearTimeout(_hideTimer);
_hideTimer=setTimeout(function(){
_hideTimer=null;
el.style.visibility='hidden';
/* 恢复 pointer-events，为下次打开做准备 */
el.style.pointerEvents='';
_inner.style.pointerEvents='';
anchor.style.opacity=anchor._prevOpacity||'';
anchor.style.pointerEvents=anchor._prevPE||'';
delete anchor._prevOpacity;
delete anchor._prevPE;
if(cfg&&typeof cfg.onClose==='function'){
try{cfg.onClose();}catch(_){}
}
if(typeof afterFn==='function')afterFn();
},dur+20);
},50);
}
/* @endregion */
/* @region 状态查询与导出 */
function isOpen(){return _open;}
const fabMorph={
open:open,
close:close,
isOpen:isOpen
};
/* @endregion */