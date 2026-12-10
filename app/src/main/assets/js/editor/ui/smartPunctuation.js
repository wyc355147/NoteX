/*
* @file       js/editor/ui/smartPunctuation.js
* @description 标点符号智能补全:选区包裹与无选区自动补右双模式，回车跳出补全区
* @version     3.0.0
*/
/* 变更记录:
   3.0.0 恢复「无选区打左符号自动补右+回车跳出」双模式，与选区包裹共存；
         捕获阶段拦截 Enter 并快照兜底，sync 改现场校验，兼容 IME 选词与段首缩进
   2.0.0 有选区包裹、无选区只输入左符号、右侧同符号 typing-over；删除与 Enter 回归原生
   1.1.2 无选区自动补右符号 + activePair 活跃对追踪/整体删除 */
'use strict';
/* @region 标点符号智能补全 */
(function(){
var VERSION='3.0.0';
var PAIRS={
'"':'"',
"'":"'",
'(' :')',
'[':']',
'{':'}',
'（':'）',
'【':'】',
'《':'》',
'\u201C':'\u201D',
'\u2018':'\u2019'
};
var _editor=null;
var _initialized=false;
var _pendingWrap=null;
var _lastValue='';
/* 场景 B 的活跃自动对:
   {left,close,leftAt,closeAt} —— 左右符号在 value 中的绝对下标,
   每次 input / sync 现场复核,任一失效即作废。单对而非栈:嵌套时指向最近一层,
   连续回车不逐层退出,符合"回车跳出当前补全区"的直觉。 */
var _autoPair=null;
/* execCommand 插入右符号会同步派发一次 input，用标志屏蔽本次重入 */
var _suppressInput=false;
/* 上一次 compositionend 的时刻:Android 中文输入法"选词→compositionend→keydown(Enter)"
   会在同一事件循环送入一个 Enter,这个时间窗内放行 Enter,避免把"选词确认"误当跳出 */
var _lastCompositionEnd=0;
var IME_ENTER_GRACE_MS=250;
function _isEnabled(){
return typeof settings==='undefined'||settings.smartPunctuation!==false;
}
function _isIme(event){
if(!event)return false;
return !!event.isComposing||event.inputType==='insertCompositionText'||event.keyCode===229;
}
function _targetRange(event){
/* beforeinput 阶段 textarea 的原选区仍然可读，优先用它；
   getTargetRanges() 在部分 Chromium textarea 上返回 0/0，不能作为首选。 */
var s=_editor.selectionStart;
var e=_editor.selectionEnd;
if(typeof s==='number'&&typeof e==='number')return {start:s,end:e};
try{
if(event&&typeof event.getTargetRanges==='function'){
var ranges=event.getTargetRanges();
if(ranges&&ranges.length){
return {start:ranges[0].startOffset,end:ranges[0].endOffset};
}
}
}catch(err){}
return {start:s,end:e};
}
function _notifyEdit(){
if(typeof takeSnap==='function')takeSnap();
if(typeof onEdit==='function')onEdit();
}
function _clearPending(){
_pendingWrap=null;
}
function _clearAuto(){
_autoPair=null;
}
/* 现场校验活跃对是否仍然成立:
   - value 中 leftAt 处仍是左符号、closeAt 处仍是右符号;
   - 光标在 (leftAt, closeAt] 区间内(Allow 光标恰在 closeAt 之前 = 跳出位);
   - 左右符号未被外部整体改写。
   任一条不满足就作废,绝不"猜"一个新位置,防止误把用户手打的同名符号当成补全区。 */
function _validateAuto(){
if(!_autoPair||!_editor)return false;
var v=_editor.value;
var a=_autoPair;
var s=_editor.selectionStart,e=_editor.selectionEnd;
/* 左符号必须仍在原位 */
if(a.leftAt<0||a.leftAt+a.left.length>v.length||v.substr(a.leftAt,a.left.length)!==a.left){_clearAuto();return false;}
/* 右符号位置随内部输入动态变化：从左侧之后搜最近的右符号，刷新 closeAt。
   嵌套同名符号时取最靠外的第一个，配合单状态设计，回车跳出最外层。 */
var closeAt=v.indexOf(a.close,a.leftAt+a.left.length);
if(closeAt<0){_clearAuto();return false;}
a.closeAt=closeAt;
if(s!==e||s<a.leftAt+a.left.length||s>closeAt){_clearAuto();return false;}
return true;
}
/* 用 execCommand 插入文本以保住原生撤销栈;不可用或被吞时退回改写 value。
   两条路都以"value 实际变化"判定成功,避免把"命令返回 true 但没插入"当成成功。 */
function _insertText(text){
try{
var before=_editor.value;
var ok=document.queryCommandSupported&&document.queryCommandSupported('insertText')
?document.execCommand('insertText',false,text):false;
if(ok&&_editor.value!==before)return true;
}catch(e){}
var s=_editor.selectionStart,e=_editor.selectionEnd;
_editor.value=_editor.value.slice(0,s)+text+_editor.value.slice(e);
try{_editor.setSelectionRange(s+text.length,s+text.length);}catch(err){}
return true;
}
/* 场景 A:有选区 —— beforeinput 记原始范围,input 时重建 左+原文+右。
   场景 B:无选区且右侧已是同一个右符号 —— typing-over,只把光标右移一格。
   场景 C:无选区其余情况 —— 不在这里直接插入,交给浏览器原生输入左符号,
          input 事件里再补右符号(这样 IME/撤销栈行为最自然)。 */
function _handleBeforeInput(event){
if(!_editor||!_isEnabled())return;
if(_isIme(event))return;
if(!event||event.inputType!=='insertText')return;
var typed=event.data;
if(!typed||!PAIRS.hasOwnProperty(typed))return;
var range=_targetRange(event);
var start=range.start,end=range.end;
if(typeof start!=='number'||typeof end!=='number')return;
if(start!==end){
_autoPair=null;
_pendingWrap={
start:start,
end:end,
left:typed,
selected:_editor.value.slice(start,end)
};
return;
}
_clearPending();
if(_editor.value.charAt(start)===PAIRS[typed]){
event.preventDefault();
try{_editor.setSelectionRange(start+1,start+1);}catch(e){}
_lastValue=_editor.value;
_notifyEdit();
}
}
/* 消费有选区的包裹:浏览器已把选区替换成左符号,
   这里恢复选中文字并在其两侧补上左右符号,光标放到右符号之后。 */
function _consumeWrap(pending){
var v=_editor.value;
if(v.charAt(pending.start)!==pending.left)return false;
var right=PAIRS[pending.left];
var wrapped=v.slice(0,pending.start)+pending.left+pending.selected+right+v.slice(pending.start+1);
_editor.value=wrapped;
var caret=pending.start+pending.left.length+pending.selected.length+right.length;
try{_editor.setSelectionRange(caret,caret);}catch(e){}
_lastValue=wrapped;
_autoPair=null;
_notifyEdit();
return true;
}
/* input 事件:
   1) 有 pending 包裹 → 先重建;
   2) 无包裹但刚输入了一个左符号 → 自动补右并建立活跃对;
   3) 其余情况 → 现场校验活跃对(输入内容后仍成立则保留,失效则作废)。 */
function _handleInput(event){
if(!_editor)return;
if(_suppressInput){_suppressInput=false;_lastValue=_editor.value;return;}
/* IME 组合输入:不介入补全,但必须同步 lastValue,否则组合结束后
   长度差判断会落在旧值上,留下隐性状态 */
if(_isIme(event)){_lastValue=_editor.value;return;}
var pending=_pendingWrap;
_clearPending();
if(!_isEnabled()){
_lastValue=_editor.value;
_clearAuto();
return;
}
if(pending&&_consumeWrap(pending))return;
var v=_editor.value;
/* 自动补右:识别"刚打入一个左符号"。
   首选 InputEvent.data —— 它就是本次插入的文本,不依赖 lastValue 是否同步;
   只有事件没带 data(部分浏览器或合成事件)时才回退到"长度差恰为 1"的判断,
   这样既不受格式化/撤销等直接改写 value 的操作干扰,也不会把粘贴多字符误判成补全。 */
var _typed=(event&&typeof event.data==='string')?event.data:'';
var _caret=_editor.selectionStart;
var _isLeft=_typed.length===1&&PAIRS.hasOwnProperty(_typed)&&_caret>0&&v.charAt(_caret-1)===_typed;
if(!_isLeft&&_typed===''&&v.length===_lastValue.length+1){
var _ch=_caret>0?v.charAt(_caret-1):'';
_isLeft=(_caret>0&&PAIRS.hasOwnProperty(_ch));
}
if(!_pendingWrap&&_isLeft){
var s=_caret;
var ch=v.charAt(s-1);
if(s>0){
var close=PAIRS[ch];
/* 先插入右符号(屏蔽其派发的 input)，再登记活跃对，顺序颠倒会被重入作废 */
_suppressInput=true;
_insertText(close);
_suppressInput=false;
try{_editor.setSelectionRange(s,s);}catch(e){}
_autoPair={left:ch,close:close,leftAt:s-1,closeAt:s};
_lastValue=_editor.value;
_notifyEdit();
return;
}
}
/* 其余按键:先同步 lastValue 再现场校验 —— sync 在 onEdit() 里也会再调一次,
   两处都做校验保证任何调用顺序下活跃对都不会被误清。 */
_lastValue=v;
_validateAuto();
}
/* Enter 跳出补全区(捕获阶段):
   编辑器 core 的 Enter 处理挂在冒泡阶段且会直接改写 value(段首缩进),
   preventDefault 拦不住它 —— 因此这里用捕获 + stopImmediatePropagation 抢先,
   并在 setTimeout(0) 里比对快照还原,任何注册顺序下都只把光标送到右符号后。 */
function _handleKeydownCapture(event){
if(!_editor||!_isEnabled()||event.target!==_editor)return;
if(event.key!=='Enter'||event.shiftKey||event.ctrlKey||event.metaKey||event.altKey)return;
if(_isIme(event))return;
if(Date.now()-_lastCompositionEnd<IME_ENTER_GRACE_MS)return;
if(!_validateAuto())return;
var a=_autoPair;
var v=_editor.value;
var s=_editor.selectionStart,e=_editor.selectionEnd;
if(s!==e||s!==a.closeAt||v.charAt(a.closeAt)!==a.close)return;
var snapshot=v;
event.preventDefault();
if(event.stopImmediatePropagation)event.stopImmediatePropagation();
else if(event.stopPropagation)event.stopPropagation();
var target=a.closeAt+a.close.length;
/* 同步跳转一次,给不走冒泡改写的环境即时反馈 */
try{_editor.setSelectionRange(target,target);}catch(err){}
_clearAuto();
/* 兜底:下一个宏任务里若值被别人的 Enter 处理改过,还原快照并重新定位光标 */
setTimeout(function(){
if(_editor.value!==snapshot)_editor.value=snapshot;
try{_editor.setSelectionRange(target,target);}catch(err){}
_lastValue=_editor.value;
},0);
}
/* 重置:切换笔记/关闭编辑器时清空活跃对与 pending,并对齐 lastValue */
window.smartPunctuationReset=function(){
_clearPending();
_clearAuto();
_lastCompositionEnd=0;
if(_editor)_lastValue=_editor.value;
};
/* 编辑收敛点同步:格式化按钮、撤销/重做直接改写 textarea.value 而不派发 input,
   这里现场校验活跃对,左右符号仍在原位就保留(否则"输入第一个字后回车跳出"会失效),
   只在大值变化或符号失效时作废。 */
window.smartPunctuationSync=function(){
if(!_editor)return;
var v=_editor.value;
if(v!==_lastValue){
_lastValue=v;
_validateAuto();
}else if(_autoPair){
_validateAuto();
}
};
function _init(){
if(_initialized)return;
_editor=typeof edContent!=='undefined'?edContent:document.getElementById('edContent');
if(!_editor)return;
_lastValue=_editor.value;
/* keydown 挂在 document 捕获阶段:同一目标上的捕获/冒泡监听按注册顺序执行,
   挂在 textarea 自身会被先注册的 editorBindings 抢跑;祖先捕获必先于目标阶段 */
_on(document,'keydown',_handleKeydownCapture,true);
_on(_editor,'beforeinput',_handleBeforeInput);
_on(_editor,'input',_handleInput);
_on(_editor,'compositionend',function(){_lastCompositionEnd=Date.now();});
_on(_editor,'blur',function(){_clearPending();_clearAuto();});
_initialized=true;
}
_init();
})();
/* @endregion */
