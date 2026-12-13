/*
* @file       js/components/notify.js
* @description 应用内通用通知系统（toast / 富通知）与确认对话框
* @version     2.0.0
*/
'use strict';
/* @region 通知模块 */
/* 单例通知:新通知出现前先销毁上一条,同一时间仅保留一条;
支持左右滑动划走:跟手拖动、透明度渐变、速度/位移双阈值判定、弹性回弹。
toastAct 优先级保护:toastAct 是等待用户交互的通知(如位置恢复询问),
不应被普通 toast 覆盖,否则用户丢失交互机会;
策略:
- sticky(高优) toast 出现:无条件覆盖当前,无论当前是普通还是 sticky;
- normal(普通) toast 出现:若当前为 sticky,则直接忽略本次调用,
  等待用户处理 sticky 或滑动消除后,后续 toast 再正常显示;
- 该策略避免"用户刚打开笔记准备恢复位置,却被'已保存'等无关提示冲掉询问" */
let activeToast=null;
let activeToastSticky=false;
let _toastTimer=null;
let _toastTimeout=0;

function dismissToast(){
if(activeToast){activeToast.remove();activeToast=null;}
if(_toastTimer){clearTimeout(_toastTimer);_toastTimer=null;}
activeToastSticky=false;
}

function _startAutoDismiss(el,timeout){
if(_toastTimer)clearTimeout(_toastTimer);
_toastTimeout=timeout;
_toastTimer=setTimeout(function(){
if(activeToast===el){
el.classList.add('out');
setTimeout(function(){if(activeToast===el){el.remove();activeToast=null;activeToastSticky=false;}},300);
}
},timeout);
}

function mountToast(el,timeout,sticky){
/* sticky 优先级门:普通 toast 遇到 sticky 时不覆盖,直接忽略 */
if(activeToast&&activeToastSticky&&!sticky)return;
dismissToast();
toasts.appendChild(el);activeToast=el;
activeToastSticky=!!sticky;
_toastSwipeInit(el);
_startAutoDismiss(el,timeout);
}

function toast(msg){
const t=document.createElement('div');t.className='toast';t.textContent=msg;
mountToast(t,2300,false);
}

function toastAct(msg,label,fn){
const t=document.createElement('div');t.className='toast';
const s=document.createElement('span');s.textContent=msg;
const b=document.createElement('button');b.textContent=label;
b.onclick=()=>{fn();dismissToast();};
t.append(s,b);mountToast(t,5000,true);
}

/* 富通知:通用通知系统的完整形态(可选图标 + 标题 + 正文 + 可选动作)。
   与 toast 共用同一套挂载、单例、优先级与滑动手势——走这里的内容不再是
   "某个功能自己画的条",而是应用通用通知系统的一种呈现形态,
   全应用因此只有一处通知队列、一处层级、一处手势判定。
   用法:notice({title,text,icon,action:{label,run},tone,timeout,onClose}) */
function notice(opts){
opts=opts||{};
var title=opts.title?String(opts.title):'';
var text=opts.text?String(opts.text):'';
var act=(opts.action&&opts.action.label)?opts.action:null;
var tone=opts.tone?String(opts.tone):'';
var t=document.createElement('div');
t.className='toast rich'+(tone?' tone-'+tone:'');
if(opts.icon){
var ic=document.createElement('span');ic.className='toast-ico';
var icv=document.createElement('span');icv.setAttribute('data-ico',String(opts.icon));ic.appendChild(icv);
t.appendChild(ic);
}
var body=document.createElement('div');body.className='toast-body';
if(title){var tt=document.createElement('b');tt.className='toast-t';tt.textContent=title;body.appendChild(tt);}
if(text){var tx=document.createElement('span');tx.className='toast-x';tx.textContent=text;body.appendChild(tx);}
t.appendChild(body);
if(act){
var b=document.createElement('button');b.type='button';b.textContent=String(act.label);
b.onclick=function(){
try{if(typeof act.run==='function')act.run();}catch(e){}
dismissToast();
if(typeof opts.onClose==='function'){try{opts.onClose('action');}catch(e){}}
};
t.appendChild(b);
}
/* 次要动作(action2):与主动作并排、弱样式。
   用于"今天不再提示"这类非破坏性的当天静音,让用户在通知里就能控制,
   不必进设置、也不必等下次打开——这是通知"不打扰"设计的一部分 */
var act2=(opts.action2&&opts.action2.label)?opts.action2:null;
if(act2){
var b2=document.createElement('button');b2.type='button';b2.className='toast-btn-alt';
b2.textContent=String(act2.label);
b2.onclick=function(){
try{if(typeof act2.run==='function')act2.run();}catch(e){}
dismissToast();
if(typeof opts.onClose==='function'){try{opts.onClose('action2');}catch(e){}}
};
t.appendChild(b2);
}
if(typeof fillIcons==='function'){try{fillIcons(t);}catch(e){}}
var hasAct=!!act||!!act2;
mountToast(t,opts.timeout||(hasAct?9000:6000),hasAct);
}
/* @endregion */
/* @region 滑动划走 */
function _toastSwipeInit(el){
var sx=0,dx=0,st=0,tracking=false,swiping=false;
var DISMISS_RATIO=0.35;
var VEL_LIMIT=0.5;
var MIN_MOVE=6;

el.addEventListener('pointerdown',function(e){
if(e.pointerType==='mouse'&&e.button!==0)return;
sx=e.clientX;dx=0;st=Date.now();
tracking=true;swiping=false;
/* 永久禁用入场动画:防止后续移除 .swiping 时 toastIn 重播导致闪现 */
el.classList.add('interacted');
/* 触摸时暂停自动消失计时器 */
if(_toastTimer){clearTimeout(_toastTimer);_toastTimer=null;}
try{el.setPointerCapture(e.pointerId);}catch(_){}
});

el.addEventListener('pointermove',function(e){
if(!tracking)return;
var moveX=e.clientX-sx;
if(!swiping){
if(Math.abs(moveX)<MIN_MOVE)return;
swiping=true;
el.classList.add('swiping');
}
dx=moveX;
var w=el.offsetWidth||1;
var opacity=Math.max(0,1-Math.abs(dx)/(w*1.6));
el.style.transform='translateX('+dx+'px)';
el.style.opacity=String(opacity);
});

function onRelease(){
if(!tracking)return;
tracking=false;
if(!swiping){
/* 未进入滑动模式:恢复自动消失 */
_startAutoDismiss(el,_toastTimeout);
return;
}
swiping=false;
el.classList.remove('swiping');
var w=el.offsetWidth||1;
var dt=Math.max(1,Date.now()-st);
var vel=Math.abs(dx)/dt;
var dismiss=Math.abs(dx)>w*DISMISS_RATIO||vel>VEL_LIMIT;
if(dismiss){
/* 标记已滑动,阻止后续 click 误触按钮 */
el._swiped=true;
var dir=dx>0?1:-1;
el.style.transition='transform .25s var(--md-emphasized-accel),opacity .2s var(--ease)';
el.style.transform='translateX('+(dir*(w+60))+'px)';
el.style.opacity='0';
setTimeout(function(){
if(activeToast===el){el.remove();activeToast=null;}
},260);
}else{
/* 未达阈值:弹性回弹归位;
使用显式目标值(translateX(0)/opacity(1))驱动 transition,
避免清除 inline 样式后触发 CSS 动画重播;
--spring 曲线提供自然弹性过冲,符合 MD3 手势释放归位标准 */
el.style.transition='transform .5s var(--spring),opacity .35s var(--ease)';
el.style.transform='translateX(0px)';
el.style.opacity='1';
setTimeout(function(){
el.style.transition='';
el.style.transform='';
el.style.opacity='';
},520);
_startAutoDismiss(el,_toastTimeout);
}
}

el.addEventListener('pointerup',onRelease);
el.addEventListener('pointercancel',function(){
if(!tracking)return;
tracking=false;swiping=false;
el.classList.remove('swiping');
/* 取消时同样使用显式归位,避免闪现 */
el.style.transition='transform .4s var(--spring),opacity .3s var(--ease)';
el.style.transform='translateX(0px)';
el.style.opacity='1';
setTimeout(function(){
el.style.transition='';
el.style.transform='';
el.style.opacity='';
},420);
_startAutoDismiss(el,_toastTimeout);
});

/* 捕获阶段拦截:滑动后阻止按钮误触 */
el.addEventListener('click',function(e){
if(el._swiped){
e.stopPropagation();
e.preventDefault();
el._swiped=false;
}
},true);
}
/* @endregion */
/* @region 对话框模块 */
/* 对话框的键盘避让与安全区:
   全面屏上弹窗要避开刘海与手势条(--sat/--sab),软键盘弹出时也不能盖住输入行。
   这里用 visualViewport 算真实键盘高度写到 --dlg-kb,CSS 侧把该值加进
   .dlg-wrap 的 padding-bottom —— 布局视口(grid 居中)随之整体上移,
   而不是靠 transform 硬位移,避免和 .dlg 的入场动画抢 transform */
let _dlgKbBound=false;
function _dlgKbFit(){
if(!dlgWrap)return;
if(!dlgWrap.classList.contains('open')){dlgWrap.style.removeProperty('--dlg-kb');return;}
const vv=window.visualViewport;
if(!vv)return;
/* 键盘高度 = 布局视口高度 - 可视视口高度 - 可视视口偏移;
   部分 ROM 在键盘弹出时会同步缩 window.innerHeight(视口 resize 模式),
   那种情况下差值为 0,不做补偿也是对的 */
const kb=Math.max(0,Math.round((window.innerHeight||0)-vv.height-(vv.offsetTop||0)));
dlgWrap.style.setProperty('--dlg-kb',(kb>40?kb:0)+'px');
}
function _dlgKbBind(){
if(_dlgKbBound)return;
const vv=window.visualViewport;
if(!vv)return;
_dlgKbBound=true;
vv.addEventListener('resize',_dlgKbFit);
vv.addEventListener('scroll',_dlgKbFit);
window.addEventListener('orientationchange',function(){setTimeout(_dlgKbFit,80);});
}
function confirmDlg({title,msg,ok='确认',danger=false}){
return new Promise(res=>{
var _t=function(x){return typeof t==='function'?t(x):x;};
$('#dlgTitle').textContent=_t(title);$('#dlgMsg').textContent=_t(msg);$('#dlgOk').textContent=_t(ok);
$('#dlgStay').hidden=true;
$('#dlgOk').classList.toggle('btn-danger',danger);
$('#dlgOk').classList.toggle('btn-accent',!danger);
dlgWrap.classList.add('open');
const done=v=>{dlgWrap.classList.remove('open');$('#dlgOk').onclick=$('#dlgCancel').onclick=dlgWrap.onclick=null;res(v);};
$('#dlgOk').onclick=()=>done(true);
$('#dlgCancel').onclick=()=>done(false);
dlgWrap.onclick=e=>{if(e.target===dlgWrap)done(false);};
});
}
/* 单行输入对话框:复用 #dlgWrap 的同一套骨架,
   只在确认前后追加一条输入行(默认隐藏,关闭时清空并复位);
   resolve 输入字符串或 null(取消/点遮罩/Esc)。
   用于"给标签改名"这类只需要一个短文本的场景,
   避免为了一个输入框再自建一套面板 */
function promptDlg({title,msg='',value='',placeholder='',ok='确定',allowEmpty=false}){
return new Promise(res=>{
var inp=$('#dlgInput');
var _t=function(x){return typeof t==='function'?t(x):x;};
$('#dlgTitle').textContent=_t(title);$('#dlgMsg').textContent=_t(msg);
$('#dlgMsg').hidden=!msg;
inp.hidden=false;inp.value=value||'';inp.placeholder=placeholder?_t(placeholder):'';
$('#dlgOk').textContent=_t(ok);
$('#dlgStay').hidden=true;
$('#dlgOk').classList.remove('btn-danger');$('#dlgOk').classList.add('btn-accent');
dlgWrap.classList.add('open');
_dlgKbBind();
/* 等键盘动画起来后再量一次:部分 ROM 的 visualViewport 在 focus 之后才更新 */
setTimeout(function(){try{inp.focus();inp.select();}catch(e){}},60);
setTimeout(_dlgKbFit,360);
const done=v=>{
dlgWrap.classList.remove('open');
dlgWrap.style.removeProperty('--dlg-kb');
/* 主动释放焦点:关闭时输入框转为 hidden 后,部分 ROM 仍把它保持为
   activeElement,导致 ime.js 的全局失焦判定认为仍在输入态,
   边到边无法恢复;显式 blur 使状态确定 */
try{inp.blur();}catch(e){}
inp.hidden=true;inp.value='';
$('#dlgMsg').hidden=false;
$('#dlgOk').onclick=$('#dlgCancel').onclick=dlgWrap.onclick=inp.onkeydown=null;
res(v);
};
/* allowEmpty:空输入也要当真值提交(如清空笔记标题)。
   不加这个开关时空输入与取消的返回值都是 null,调用方无法区分,
   "清空标题后保存"会表现成没反应 */
const commit=()=>{const t=(inp.value||'').trim();if(!t&&allowEmpty){done('');return;}done(t||null);};
$('#dlgOk').onclick=commit;
$('#dlgCancel').onclick=()=>done(null);
dlgWrap.onclick=e=>{if(e.target===dlgWrap)done(null);};
/* 键盘上按 Enter 提交、Esc 取消;两者都要 stopPropagation,
   否则同一次按键会继续冒泡到全局快捷键(Esc 会顺带取消标签合并等操作) */
inp.onkeydown=e=>{
if(e.key==='Enter'||e.keyCode===13){
e.preventDefault();e.stopPropagation();
if(e.isComposing||e.keyCode===229)return;  /* 中文输入法上屏中,不要当作提交 */
commit();return;
}
if(e.key==='Escape'||e.keyCode===27){
e.preventDefault();e.stopPropagation();
done(null);
}
};
});
}
/* 三按钮对话框:取消 / 暂缓确认(stay) / 最终确认(exit),resolve 对应字符串;
用于协议撤回等需要区分"确认但不退出"与"确认并退出"的场景 */
function confirmDlg3({title,msg,cancel='取消',stay='确认暂不退出',exit='确认并退出'}){
return new Promise(res=>{
var _t=function(x){return typeof t==='function'?t(x):x;};
$('#dlgTitle').textContent=_t(title);$('#dlgMsg').textContent=_t(msg);
const stayBtn=$('#dlgStay');
stayBtn.textContent=_t(stay);stayBtn.hidden=false;
$('#dlgOk').textContent=_t(exit);
$('#dlgOk').classList.add('btn-danger');
$('#dlgOk').classList.remove('btn-accent');
dlgWrap.classList.add('open');
const done=v=>{
dlgWrap.classList.remove('open');stayBtn.hidden=true;
$('#dlgOk').onclick=$('#dlgCancel').onclick=stayBtn.onclick=dlgWrap.onclick=null;
res(v);
};
$('#dlgCancel').onclick=()=>done('cancel');
stayBtn.onclick=()=>done('stay');
$('#dlgOk').onclick=()=>done('exit');
dlgWrap.onclick=e=>{if(e.target===dlgWrap)done('cancel');};
});
}
/* @endregion */