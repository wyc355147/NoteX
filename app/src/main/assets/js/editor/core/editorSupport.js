/*
* @file       js/editor/core/editorSupport.js
* @description 编辑器辅助工具：自适应高度、镜像测量、撤销重做与滚动治理
* @version     1.4.3
*/
'use strict';
/* @region 模块说明 */
/* 本模块聚合编辑器的两类支撑能力:
   1) 自适应高度(标题与正文自动撑高,包含镜像测量与缓存);
   2) 撤销重做(栈管理、快照与滚动治理);
   二者虽功能不同,但均为编辑会话的"支撑层",不直接承载业务逻辑,
   且生命周期完全一致(编辑器打开至关闭),故合并为单一模块。 */
/* @endregion */
/* @region 编辑器自适应高度 */
function fitTitle(){
if(!edTitle)return;
/* 自适应高度先设 height='auto' 让 textarea 塌缩到内容自然高度,
   再用 scrollHeight 撑回正确值。但 'auto' 那一帧标题会瞬间变成 1 行高,
   edBody 内容总高度骤降——若此时 scrollTop>0,浏览器会钳制 scrollTop
   到新的 maxScroll(标题被滚出视野);同时 edBody 的 overflow-anchor:auto
   (浏览器默认值)会选正文做锚点、保持正文位置不动,进一步把标题推到上方。
   两层叠加表现为"编辑标题时每打一个字标题就缩回去"。
   修复:设 auto 前记下 scrollTop,设完 scrollHeight 后立即恢复。
   配合 edBody 的 overflow-anchor:none(CSS 侧),彻底杜绝被动偏移。 */
var _sv=(edBody&&edBody.scrollTop)||0;
edTitle.style.height='auto';
void edTitle.offsetHeight;
edTitle.style.height=edTitle.scrollHeight+'px';
if(edBody&&edBody.scrollTop!==_sv)edBody.scrollTop=_sv;
}
var _fitMirror=null;
function _ensureMirror(){
if(_fitMirror)return _fitMirror;
_fitMirror=document.createElement('div');
_fitMirror.id='_edFitMirror';
_fitMirror.setAttribute('aria-hidden','true');
_fitMirror.style.cssText='position:fixed;left:-9999px;top:-9999px;visibility:hidden;pointer-events:none;white-space:pre-wrap;overflow-wrap:anywhere;box-sizing:border-box;z-index:-1;';
document.body.appendChild(_fitMirror);
return _fitMirror;
}
/* fitContent 缓存:
   文本与宽度均未变时跳过重排。
   缓存命中条件基于字符串引用比较(V8 对未修改的 edContent.value 返回同一引用,
   比较为 O(1));编辑内容后引用变化,缓存自动失效。
   缓存仅在 edContent.hidden 为 false 时维护,预览模式下不参与。 */
var _fitCacheValue=null;
var _fitCacheWidth=0;
function _invalidateFitCache(){
_fitCacheValue=null;
_fitCacheWidth=0;
}
/* 把 textarea 的排版属性整套搬到镜像上:字号/字重/行高/字距/内边距任一不同,
   量出来的高度就不是用户看到的高度;两处测量(撑高与光标定位)共用这一份 */
function _mirrorApplyStyle(m,cs,w){
/* 镜像负责"量光标前文本有多高",它的换行行为必须与 textarea 完全一致,
   否则长文的行数会算错,进而光标 Y 与内容总高都偏。
   两个关键点:
   1) box-sizing 用 border-box 并传入含边框的宽度:镜像默认是 content-box,
      只设 width 再复制 padding 会让文本可用宽度比 textarea 多出左右内边距之和
      (本编辑器是 22+22=44px),每行多塞一两个字,行数累积少算;
   2) 补齐 overflow-wrap/word-break/tab-size/text-indent 这些同样参与折行的属性,
      textarea 默认按词断行,镜像少了它们会在长单词处折得不一样。 */
m.style.boxSizing='border-box';
m.style.width=w+'px';
m.style.fontFamily=cs.fontFamily;
m.style.fontSize=cs.fontSize;
m.style.fontWeight=cs.fontWeight;
m.style.fontStyle=cs.fontStyle;
m.style.lineHeight=cs.lineHeight;
m.style.letterSpacing=cs.letterSpacing;
m.style.wordSpacing=cs.wordSpacing;
m.style.textTransform=cs.textTransform;
m.style.textIndent=cs.textIndent;
m.style.tabSize=cs.tabSize;
m.style.overflowWrap=cs.overflowWrap;
m.style.wordBreak=cs.wordBreak;
m.style.paddingTop=cs.paddingTop;
m.style.paddingRight=cs.paddingRight;
m.style.paddingBottom=cs.paddingBottom;
m.style.paddingLeft=cs.paddingLeft;
m.style.borderTopWidth=cs.borderTopWidth;
m.style.borderRightWidth=cs.borderRightWidth;
m.style.borderBottomWidth=cs.borderBottomWidth;
m.style.borderLeftWidth=cs.borderLeftWidth;
}
/* 往镜像里填内容。
   坑:文本以换行结尾时,textarea 会把最后一个换行渲染成"还能打字的那一行",
   而普通 div 在 white-space:pre-wrap 下会把块尾换行折叠掉,少算整整一行。
   长文一旦末尾是换行,内容高度与光标 Y 就系统性偏小一行,表现是"最后一行看不见"
   或点文末时光标位置算得比实际高一行。补一个不换行空格把那一行占住。 */
function _mirrorText(m,text){
var t=text||' ';
if(t.charAt(t.length-1)==='\n')t+='\u00a0';
m.textContent=t;
}
function fitContent(){
if(!edContent||edContent.hidden)return;
/* 宽度是否可信统一由 _taSafeWidth 判断(与 _caretGeom 同一条判据):
   只判 offsetWidth>0 不够 —— 抽屉动画里它可能只剩左右内边距(44),
   那样镜像会把每个字折成一行,textarea 被撑到几万像素。 */
var sw=_taSafeWidth();
if(!sw){
_fitCacheValue=null;
setTimeout(function(){
if(typeof editing==='undefined'||!editing||!edContent||edContent.hidden)return;
if(_taSafeWidth())fitContent();
},120);
return;
}
var w=sw.w;
if(edContent.value===_fitCacheValue&&w===_fitCacheWidth)return;
var m=_ensureMirror();
var cs=sw.cs;
_mirrorApplyStyle(m,cs,w);
_mirrorText(m,edContent.value||' ');
/* 下限取 .ed-body 的可视高度:短文本时 textarea 也至少铺满一屏,
   再叠加 CSS 里 .ed-body::after 的 --ed-tail(约 60vh)空白,
   .ed-body 才真正具备可滚余量 —— 否则"留白"会被"内容更矮"抵消掉,
   点文末仍然滚不动(实测短文本下 scrollHeight 与 clientHeight 相等)。 */
var h=Math.max(m.scrollHeight,(edBody?edBody.clientHeight:0));
edContent.style.height=h+'px';
edContent.scrollTop=0;
_fitCacheValue=edContent.value;
_fitCacheWidth=w;
/* 正文高度变了,滚动条的显隐与胶囊位置都要跟着重算:
   字数跨过启用门槛时要能立刻出现/消失 */
if(typeof EditorScrollbar==='object'&&EditorScrollbar&&EditorScrollbar.syncSoon)EditorScrollbar.syncSoon();
}
/* 让光标停在舒服的位置:
   输入法弹出后可视区会变矮,而 textarea 是被撑到内容全高的,
   光标行很容易被键盘或底部工具栏盖住。这里用镜像量出"光标前文本的高度",
   据此调整 .ed-body 的 scrollTop,并让光标行下方留出约一行半的余量,
   而不是刚好贴着可视区底边(贴着底边时再按一次回车就立刻需要手动滚)。
   只在编辑态且正文可见时生效,预览模式下不干预。 */
/* 量出光标几何:一次性读齐所有需要的尺寸,供保底校正与智能滚动共用 */
/* 解析行高。
   v26 的 _getLineHeightPx 是同款处理:computedStyle.lineHeight 可能是 'normal'、
   '28px'、'1.75'、'1.75em'、'1.75rem'、'21pt',直接 parseFloat 会在 'normal' 上得到 NaN。
   行高错会让"光标行"整体偏一到两行,是定位不准的常见来源。 */
function _taLineHeight(cs){
var s=(cs&&cs.lineHeight)||'';
var fs=parseFloat(cs&&cs.fontSize)||16;
if(!s||s==='normal')return Math.round(fs*1.9);
if(s.slice(-2)==='px')return parseFloat(s);
if(s.slice(-3)==='rem'||s.slice(-2)==='em')return parseFloat(s)*fs;
if(s.slice(-2)==='pt')return Math.round(parseFloat(s)*1.3333);
var n=parseFloat(s);
if(isFinite(n)&&n>0&&n<10)return n*fs;
if(isFinite(n)&&n>0)return n;
return Math.round(fs*1.9);
}
/* 拿到"可信的"测量宽度。
   只判 offsetWidth>0 是不够的:编辑器抽屉动画里 offsetWidth 可能只剩左右内边距(实测 44),
   此时镜像的文本可用宽只有 1~2px,每个字都被折成一行,量出来的高度能到几万像素。
   返回 null 表示这一帧的布局还不可信 —— 调用方必须放弃本次测量,而不是拿错数去滚。 */
function _taSafeWidth(){
if(!edContent)return null;
var cs=getComputedStyle(edContent);
var pl=parseFloat(cs.paddingLeft)||0,pr=parseFloat(cs.paddingRight)||0;
var bl=parseFloat(cs.borderLeftWidth)||0,br=parseFloat(cs.borderRightWidth)||0;
var w=edContent.offsetWidth||edContent.clientWidth||0;
if(w>0&&(w-bl-br-pl-pr)>8)return {w:w,cs:cs,textW:w-bl-br-pl-pr};
var bw=edBody?edBody.clientWidth:0;
if(bw>0&&(bw-pl-pr)>8)return {w:bw,cs:cs,textW:bw-pl-pr,fallback:true};
return null;
}
/* 量出光标几何:一次性读齐所有需要的尺寸,供保底校正与智能滚动共用。
   坐标系说明(踩过的坑):
   .ed-body 是滚动容器且没有 position:relative,所以 edContent.offsetTop 会一路算到
   .ed-main 那个定位祖先,拿它和 edBody.scrollTop 相减得到的是错位坐标系
   (差出一个 .ed-mhead 的高度),表现为"定位总是偏几十像素"。
   这里改用两个 getBoundingClientRect 的差,再补上 scrollTop,得到稳定的"滚动内容坐标"。 */
function _caretGeom(){
if(!edContent||!edBody||edContent.hidden)return null;
var viewH=edBody.clientHeight;
if(!(viewH>0))return null;
var sw=_taSafeWidth();
if(!sw)return null;
var cs=sw.cs;
var lh=_taLineHeight(cs);
var pos=0;
try{pos=edContent.selectionStart||0;}catch(_){pos=0;}
var padTop=parseFloat(cs.paddingTop)||0;
var padBottom=parseFloat(cs.paddingBottom)||0;
var borderTop=parseFloat(cs.borderTopWidth)||0;
var m=_ensureMirror();
_mirrorApplyStyle(m,cs,sw.w);
_mirrorText(m,edContent.value.slice(0,pos));
var textH=m.scrollHeight-padTop-padBottom;
if(!isFinite(textH)||textH<0)return null;
var caretBottom=padTop+textH;
var caretTop=caretBottom-lh;
if(caretTop<0)caretTop=0;
var bodyRect=edBody.getBoundingClientRect();
var taRect=edContent.getBoundingClientRect();
if(!bodyRect||!taRect)return null;
if(!(bodyRect.height>0)||!(taRect.height>0))return null;
var taTopInScroll=(taRect.top-bodyRect.top)+edBody.scrollTop;
var absTop=taTopInScroll+borderTop+caretTop;
var absBottom=taTopInScroll+borderTop+caretBottom;
var sh=edBody.scrollHeight;
if(!isFinite(absTop)||!isFinite(absBottom))return null;
if(absBottom<0||absBottom>sh+2)return null;
return {
lh:lh,
absTop:absTop,
absBottom:absBottom,
viewH:viewH,
sh:sh,
top:edBody.scrollTop,
max:Math.max(0,sh-viewH)
};
}
/* 保底校正:光标跑到可视区之外(或被键盘顶到边缘)时把它拉回来。
   智能滚动关闭时由这里接管 */
function ensureCaretVisible(){
if(typeof editing==='undefined'||!editing)return;
var g=_caretGeom();
if(!g)return;
var margin=Math.round(g.lh*1.5)+18;
if(g.absBottom>g.top+g.viewH-margin){
edBody.scrollTop=Math.max(0,g.absBottom-g.viewH+margin);
}else if(g.absTop<g.top+Math.round(margin*0.5)){
edBody.scrollTop=Math.max(0,g.absTop-Math.round(margin*0.5));
}
if(typeof EditorScrollbar==='object'&&EditorScrollbar&&EditorScrollbar.paintSoon)EditorScrollbar.paintSoon();
}
/* @region 智能滚动 */
/* 移植并升级云记 v26 的 editor-optimization:它的核心不是"快到边缘才跳",
   而是"聚焦到哪里,就把那一行送到视口中上方",所以连续写作时视线不必跟着屏幕跑。
   这里把它拆成两种模式,避免打字时每敲一个字都整屏跳:
     focus —— 点击/聚焦/切换时"对齐"到目标带(光标行放到视口 30% 高度处);
     type  —— 打字时"跟随",只在光标行掉出目标带下沿时才把它拉回目标位。
   参数:目标带中心取视口高的 30%(中上方),容差 ±10%,节流 200ms(大于平滑动画时长)。 */
var SMART_SCROLL_TARGET_RATIO=0.30;
var SMART_SCROLL_TOLERANCE_RATIO=0.10;
var SMART_SCROLL_THROTTLE=200;
var _smartLastAt=0;
function smartScrollUp(mode){
if(!edContent||!edBody||edContent.hidden)return false;
if(typeof editing==='undefined'||!editing)return false;
/* 平滑滚动正在进行时不要再发新指令:否则每 200ms 的重算会把动画从头拉起,
   表现为"一卡一卡地挪"。等它走完再按最新光标位置判断即可 */
if(typeof EditorScrollbar==='object'&&EditorScrollbar&&typeof EditorScrollbar.isAnimating==='function'&&EditorScrollbar.isAnimating())return true;
var now=Date.now();
if(now-_smartLastAt<SMART_SCROLL_THROTTLE)return true;
var g=_caretGeom();
if(!g)return false;
var idealY=Math.round(g.viewH*SMART_SCROLL_TARGET_RATIO);
var tol=Math.max(8,Math.round(g.viewH*SMART_SCROLL_TOLERANCE_RATIO));
var relY=g.absBottom-g.top;
var need=false;
if(mode==='type'){
/* 打字:光标掉出目标带下沿才回位,避免每个字符都整屏滚动 */
need=(relY>idealY+tol);
}else{
/* 聚焦/点击:只要不在目标带里就对齐过去 */
need=(Math.abs(relY-idealY)>tol);
}
if(!need){_smartLastAt=0;return true;}
_smartLastAt=now;
var target=Math.max(0,Math.min(g.absBottom-idealY,g.max));
if(Math.abs(target-g.top)<2)return true;
if(typeof EditorScrollbar==='object'&&EditorScrollbar&&typeof EditorScrollbar.smoothTo==='function'){
EditorScrollbar.smoothTo(target);
}else{
edBody.scrollTop=target;
}
return true;
}
/* 按设置分流:智能滚动默认开启;关闭后退回保底校正 */
function caretAdjust(mode){
/* 只有真正编辑正文(焦点在正文 textarea)时才允许光标滚动。
   标题输入框的 input/focus/click 同样会经 onEdit → ensureCaretVisibleSoon
   走到这里,但那时焦点在 edTitle:正文光标几何与用户正在编辑的位置无关,
   拿它去滚 edBody 就是"编辑标题时视图无端滚动"的根因。
   在统一入口按 activeElement 判定,标题态直接不滚;正文各路径则照常。
   注意判定放在延迟回调的执行时刻(而非 onEdit 调用瞬间),避免
   "标题 input 后同一次事件里转聚焦正文"的竞态被误判成标题态。 */
if(document.activeElement!==edContent)return;
var on=true;
try{on=!(settings&&settings.smartScroll===false);}catch(_){on=true;}
if(on&&smartScrollUp(mode||'focus'))return;
ensureCaretVisible();
}
/* @endregion */
/* 焦点变化后浏览器会自己滚一次,往往把光标顶到最上/最下;
   下一帧再校正一次,以我们的余量为准 */
function ensureCaretVisibleSoon(mode){
/* rAF 在某些 WebView 的过渡/合成阶段会被推迟到下一帧才跑,
   光标定位不能等:先补一次 setTimeout 兜底,再让 rAF 在布局稳定后校正一次 */
/* v26 在 focus/click 后用 setTimeout(150) 单次校正 —— 那时浏览器已经把光标位置与
   滚动都定下来了。这里取 90ms 单次(比 150 快一点,体感更跟手),
   不再叠加多次校正:一次点击触发三次计算、且中间动画没走完,正是上一版"乱跳"的来源。 */
var m=mode||'focus';
var _ran=false;
function _once(){
if(_ran)return;
_ran=true;
caretAdjust(m);
}
try{requestAnimationFrame(function(){setTimeout(_once,90);});}catch(_){setTimeout(_once,90);}
}
_on(window,'resize',()=>{if(editing){fitTitle();fitContent();}});
/* 字体加载完成后字宽/字高可能变化,清空缓存并强制重测,确保高度正确 */
if(document.fonts&&document.fonts.ready)document.fonts.ready.then(()=>{if(editing){_invalidateFitCache();fitTitle();fitContent();}});
/* @endregion */
/* @region 撤销重做与保存 */
const undoStack=[],redoStack=[];
let lastSnap='';
function takeSnap(){
const v=edContent.value;
if(v===lastSnap)return;
undoStack.push(lastSnap);
if(undoStack.length>120)undoStack.shift();
redoStack.length=0;
lastSnap=v;updateUR();
}
function undo(){
if(!undoStack.length)return;
var oldVal=edContent.value;
var newVal=undoStack.pop();
redoStack.push(oldVal);
var savedScroll=edBody?edBody.scrollTop:0;
var wasFocused=document.activeElement===edContent;
edContent.value=newVal;lastSnap=newVal;
/* 输入法活跃时恢复选区至变更位置:阻止 WebView 将光标重置到文末
从而杜绝输入法框架异步触发 scrollIntoView 滚至底部的行为 */
if(wasFocused){
var pos=_findDiffPos(oldVal,newVal);
try{edContent.setSelectionRange(pos,pos);}catch(_){}
}
onEdit();updateUR();
_undoRedoScroll(oldVal,newVal,savedScroll,wasFocused);
}
function redo(){
if(!redoStack.length)return;
var oldVal=edContent.value;
var newVal=redoStack.pop();
undoStack.push(oldVal);
var savedScroll=edBody?edBody.scrollTop:0;
var wasFocused=document.activeElement===edContent;
edContent.value=newVal;lastSnap=newVal;
if(wasFocused){
var pos=_findDiffPos(oldVal,newVal);
try{edContent.setSelectionRange(pos,pos);}catch(_){}
}
onEdit();updateUR();
_undoRedoScroll(oldVal,newVal,savedScroll,wasFocused);
}
function updateUR(){
$$('.undoBtn').forEach(b=>b.classList.toggle('off',!undoStack.length));
$$('.redoBtn').forEach(b=>b.classList.toggle('off',!redoStack.length));
}
$$('.undoBtn').forEach(b=>_on(b,'click',undo));
$$('.redoBtn').forEach(b=>_on(b,'click',redo));
$$('.saveAct').forEach(b=>_on(b,'click',()=>{takeSnap();commit(false);}));
/* @endregion */
/* @region 撤销重做滚动治理 */
/* 定位新旧文本首个差异字符位置 */
function _findDiffPos(oldVal,newVal){
var diffPos=0;
var minLen=Math.min(oldVal.length,newVal.length);
while(diffPos<minLen&&oldVal.charCodeAt(diffPos)===newVal.charCodeAt(diffPos))diffPos++;
return diffPos;
}
/* 操作前保存滚动位置,操作后智能定位变更点:
变更点在视口内→静默恢复原位;变更点在视口外→平滑滚动至变更点;
输入法活跃时浏览器/输入法框架会在下一帧异步触发光标滚动,
必须使用双重 rAF 确保滚动恢复在其之后执行 */
function _undoRedoScroll(oldVal,newVal,savedScroll,wasFocused){
if(!edBody)return;
var diffPos=_findDiffPos(oldVal,newVal);
var charY=_measureCharY(diffPos);
var titleH=edTitle?edTitle.offsetHeight:0;
var absY=titleH+charY;
var pad=60;
if(wasFocused){
requestAnimationFrame(function(){
requestAnimationFrame(function(){
_applyUndoRedoScroll(absY,savedScroll,pad);
});
});
}else{
_applyUndoRedoScroll(absY,savedScroll,pad);
}
}
function _applyUndoRedoScroll(absY,savedScroll,pad){
if(!edBody)return;
var viewTop=edBody.scrollTop;
var viewBot=viewTop+edBody.clientHeight;
if(absY>=viewTop+pad&&absY<=viewBot-pad){
edBody.scrollTop=savedScroll;
}else{
var target=Math.max(0,absY-Math.round(edBody.clientHeight/3));
edBody.scrollTo({top:target,behavior:'smooth'});
}
}
function _measureCharY(charPos){
var m=_ensureMirror();
var cs=getComputedStyle(edContent);
m.style.width=edContent.offsetWidth+'px';
m.style.fontFamily=cs.fontFamily;
m.style.fontSize=cs.fontSize;
m.style.fontWeight=cs.fontWeight;
m.style.fontStyle=cs.fontStyle;
m.style.lineHeight=cs.lineHeight;
m.style.letterSpacing=cs.letterSpacing;
m.style.wordSpacing=cs.wordSpacing;
m.style.textTransform=cs.textTransform;
m.style.paddingTop=cs.paddingTop;
m.style.paddingRight=cs.paddingRight;
m.style.paddingBottom='0px';
m.style.paddingLeft=cs.paddingLeft;
m.textContent=(edContent.value||'').slice(0,charPos)||' ';
return m.scrollHeight;
}
/* @endregion */