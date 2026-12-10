/*
* @file       js/editor/core/editor.js
* @description 编辑器生命周期、状态同步、详情弹窗与段首缩进
* @version     7.3.2
*/
'use strict';
/* @region 模块说明 */
/* 本模块聚合编辑器核心逻辑:
   - 编辑会话生命周期(openEditor / closeEditor / commit);
   - 状态同步(fillEditor / updateEdMeta / updatePinBtn / setMode);
   - 详情弹窗(openDetail / closeDetail);
   - 段首缩进(_indentOnEnter / _indentOnBackspace);
   段首缩进与编辑器生命周期高度耦合(focus 事件、Enter/Backspace 键处理),
   且不属于编辑器 UI 部件,归入本模块比独立文件更符合职责内聚原则。 */
/* @endregion */
/* @region 段首缩进 */
/* 中文段落自动段首缩进:默认缩进单元是两个全角空格(U+3000),宽度等价两个
   中文字符;但换行时绝不写死这个单元,而是读取上一段真正的首行空白串
   (全角空格/半角空格/tab/混合),动态继承或清空,适配用户已有排版;
   触发规则:
   - 新笔记首次聚焦正文且正文为空时写入默认缩进;
   - Enter 换行以光标所在正文段为"上一段":该段首行有空白就原样继承,
     段首无空白则新行无缩进;光标在空行时向上跨空行找最近正文段,
     文本行换行与空行再换行口径一致;
   - 光标在段中换行时同样写入缩进,光标停在缩进后,尾随正文进入新行;
   - Markdown 结构行(列表/引用/标题/表格/分隔线)不缩进,代码块内不缩进;
   - Backspace 时,若光标前的缩进属于当前行首,一次性删除整块缩进;
   - 开关由 settings.indentOptimize(换行优化总开关)与 settings.indentFirst 控制,关闭后所有自动缩进逻辑短路;
   - 成对符号活跃对内按 Enter/Backspace 时,smartPunctuation.js 先拦截,
     本区域处理器不会被触发,语义互不冲突 */
var _INDENT='\u3000\u3000';
/* 判断光标前是否存在未闭合的代码块围栏(```/~~~);
   奇数计数表示光标位于代码块内部,此时禁止缩进,保护代码块内容结构 */
function _inCodeBlock(v,pos){
var before=v.slice(0,pos);
var m=before.match(/^```|^~~~/gm);
if(!m)return false;
return m.length%2===1;
}
/* 判断行首内容是否属于不可缩进的 Markdown 语法行:
   列表项(- * + 或 数字.)、引用(>)、标题(#)、分隔线、表格(|) */
function _isMarkdownSyntaxLine(line){
return /^\s*([-*+]\s|\d+[.)]\s|>|#{1,6}\s|\||-{3,}|\*{3,}|_{3,})/.test(line);
}
/* 取一段文本的首行缩进串:只认空白类字符(全角/半角空格、tab 等),
   遇到第一个非空白字符即停止;纯空白段落返回空串,避免把空行当成缩进模板 */
function _lineIndent(line){
var m=line.match(/^[\s\u3000]*/);
return m?m[0]:'';
}
/* 取得光标所在段落(Markdown 口径:空行分隔段落)的正文文本:
   有正文时它就是正在编辑的上一段;只有当前段为空/纯空白时,才需要向上跨空行找源段落。
   段落终点遇到下一个空行即止,防止行中换行的尾随内容被误认成下一行的缩进来源 */
function _currentParagraphText(v,pos){
var lineStart=v.lastIndexOf('\n',pos-1)+1;
var start=lineStart;
while(start>0){
var prevEnd=start-1;
var prevStart=v.lastIndexOf('\n',prevEnd-1)+1;
if(!v.slice(prevStart,prevEnd).replace(/^[\s\u3000]+/,''))start=prevStart;
else break;
}
var nl=v.indexOf('\n',pos);
var end=nl<0?v.length:nl;
while(end<v.length){
var nextEnd=v.indexOf('\n',end+1);
if(nextEnd<0)nextEnd=v.length;
if(v.slice(end+1,nextEnd).replace(/^[\s\u3000]+/,''))break;
end=nextEnd;
}
return v.slice(start,end);
}
/* 向上寻找最近一个"有正文"的段落(Markdown 口径:空行分隔段落),
   返回其首行真实缩进串;找不到返回空串。
   若段落首行是 Markdown 结构行,视为不应继承,同样返回空串。
   只有当前段为空/纯空白时才调用,跳过所有空白段落,文本行换行与空行再换行
   都基于同一个"上一段"口径,不会出现固定规则带来的不一致 */
function _inheritedIndent(v,pos){
var curLineStart=v.lastIndexOf('\n',pos-1)+1;
var p=curLineStart;
while(p>0){
var end=p-1;
var start=v.lastIndexOf('\n',end-1)+1;
var line=v.slice(start,end);
if(line.replace(/^[\s\u3000]+/,'')){
if(_isMarkdownSyntaxLine(line))return '';
return _lineIndent(line);
}
p=start;
}
return '';
}
/* Enter 换行处理:以光标所在段落为准,继承"上一段"的真实缩进。
   当前段有正文:它就是上一段,读取其首行真实缩进(有则继承、无则无),
   段首或段中光标都保持同一口径,行中换行的尾随内容进入新行正文;
   当前段为空/纯空白(例如刚换行到空行):跳过空行向上找最近正文段,
   与文本行换行口径一致,绝不会无端补出固定缩进;
   Markdown 结构行与代码块内一律不缩进 */
function _indentOnEnter(ta){
if(typeof settings!=='undefined'&&settings&&settings.indentOptimize===false)return;
var v=ta.value;
var s=ta.selectionStart;
var e=ta.selectionEnd;
if(s!==e){
v=v.slice(0,s)+v.slice(e);
ta.value=v;
ta.selectionStart=ta.selectionEnd=s;
}
var paraText=_currentParagraphText(v,s);
var sourceText=paraText;
if(!sourceText.replace(/^[\s\u3000]+/,'')){
var nlStart=v.lastIndexOf('\n',s-1)+1;
sourceText=_inheritedIndent(v,nlStart);
}
var indent='';
if(!_inCodeBlock(v,s)&&!_isMarkdownSyntaxLine(paraText)){
indent=_lineIndent(sourceText);
}
var insert='\n'+indent;
ta.value=v.slice(0,s)+insert+v.slice(s);
ta.selectionStart=ta.selectionEnd=s+insert.length;
}
/* Backspace 智能删除:光标位于当前行首真实缩进串末尾时,一次性删除整块缩进;
   缩进串可以是全角空格/半角空格/tab/混合,不再限定固定 _INDENT;
   其余情况返回 false,交回浏览器默认单字符删除逻辑 */
function _indentOnBackspace(ta){
if(typeof settings!=='undefined'&&settings&&settings.indentOptimize===false)return false;
var v=ta.value;
var s=ta.selectionStart;
var e=ta.selectionEnd;
if(s!==e)return false;
var ls=v.lastIndexOf('\n',s-1)+1;
var before=v.slice(ls,s);
if(!before)return false;
var indent=_lineIndent(before);
if(indent!==before)return false;
ta.value=v.slice(0,ls)+v.slice(s);
ta.selectionStart=ta.selectionEnd=ls;
return true;
}
/* @endregion */
/* @region 编辑器全局状态 */
/* 说明:撤销重做栈与快照已迁至 editorSupport.js;
   自适应高度与镜像测量已迁至 editorSupport.js;
   面板交互与事件绑定已迁至 editorBindings.js;
   本文件保留编辑器生命周期、状态同步、段首缩进与详情弹窗。 */
let savedSel=null;
let skipFocusScroll=false;
/* 异步预览渲染的取消令牌:切换笔记/模式/关闭编辑器时置 cancelled 并清空 */
let _mdRenderToken=null;
function _cancelMdRender(){
if(_mdRenderToken){_mdRenderToken.cancelled=true;_mdRenderToken=null;}
}
/* @endregion */
/* @region 编辑器生命周期 */
function fillEditor(n){
/* 切换笔记前取消上一轮的异步预览渲染 */
_cancelMdRender();
/* 切换笔记前先把上一笔记的待写内容落盘:
   openEditor 可以被二次调用(分栏点击另一张卡片、搜索定位后直接打开),
   此时上一笔记仍有 ≤700ms 的防抖保存未执行,若直接替换编辑区内容,
   这段输入会永久丢失;同时清掉待触发的快照 timer,
   避免它在新笔记上生成一条属于旧内容的撤销快照。 */
if(editing&&editing!==n.id){
clearTimeout(saveTimer);saveTimer=null;
clearTimeout(snapTimer);snapTimer=null;
commit(true);
}
/* 同一篇笔记重复打开(再次点卡片、搜索结果定位重入):
   编辑区此刻就是这篇笔记的内容,再填充一次会把 ≤700ms 内的未保存输入
   回滚成库里的旧内容,并连带清空撤销栈 */
if(overlay&&overlay.classList.contains('open')&&editing===n.id)return;
editing=n.id;
edTitle.value=n.title;edContent.value=n.body;
/* 标签输入框是"草稿区",不属于笔记数据:切换笔记时必须清空,
   否则上一篇没提交完的标签名会挂在下一篇的输入框里,回车就记错笔记 */
if(typeof tagInput!=='undefined'&&tagInput)tagInput.value='';
renderEdTags(n);renderSwatches(n);updatePinBtn(n);updateFavBtns(n);updateEdMeta(n);
undoStack.length=0;redoStack.length=0;lastSnap=edContent.value;updateUR();
setMode(n.view||settings.mode,false);
if(edBody)edBody.scrollTop=0;
/* 重置快速定位方向状态:新笔记打开时默认指向底部(用户在顶部) */
_qsTargetUp=false;
_qsLastScrollTop=0;
/* 重置标点补全状态:切换笔记后活跃对与 lastValue 需同步为新笔记内容,
   否则跨笔记的输入判断会出现错位;由 smartPunctuation.js 提供该接口 */
if(typeof smartPunctuationReset==='function')smartPunctuationReset();
fitTitle();fitContent();
_qsApplyPos();_qsCheckVisibility();_qsUpdateIcon();
/* 内容高度变了,滚动条的滑块比例要跟着重算;
   打开笔记这一刻 over 从 0 变成实际值,不在这里同步一次就不会出现 */
if(typeof EditorScrollbar==='object'&&EditorScrollbar&&EditorScrollbar.sync)EditorScrollbar.sync();
_applyScrollMemory(n);
}
function _applyScrollMemory(n){
if(!settings.scrollMemory||!edBody)return;
var pos=typeof n.scroll==='number'?n.scroll:0;
if(pos<=0)return;
requestAnimationFrame(function(){
requestAnimationFrame(function(){
if(!edBody)return;
var maxScroll=edBody.scrollHeight-edBody.clientHeight;
if(!needScrollRestore(pos,edBody.scrollTop,maxScroll))return;
if(settings.scrollMemoryMode==='auto'){
edBody.scrollTo({top:pos,behavior:'smooth'});
}else{
toastAct('是否恢复到上次阅读位置?','恢复',function(){
if(edBody)edBody.scrollTo({top:pos,behavior:'smooth'});
});
}
});
});
}
function openEditor(id){
let n;
if(id){
n=find(id);
/* 笔记可能已被删除或尚未从存储读回:取不到就停止,
   否则后续 fillEditor 会读 undefined 的属性而抛错 */
if(!n){if(typeof toast==='function')toast('笔记不存在或已删除');return;}
isNew=false;
}
else{
/* 回收站视图下创建新笔记:先切回"全部"视图,
   避免新建的未删除笔记被回收站过滤条件筛掉而不可见 */
if(filter.type==='trash'){filter={type:'all',tag:null,tags:[],tagsMode:'and'};}
/* 在标签视图里新建笔记默认继承当前筛选的标签:
   多选条件下全部带上,这样新笔记建完就出现在当前列表里,
   不会出现「刚建完就从眼前消失」的错觉 */
const _newTags=(filter.type==='tag')?(Array.isArray(filter.tags)&&filter.tags.length?filter.tags.slice():(filter.tag?[filter.tag]:[])):[];
n={id:uid(),title:'',body:'',tags:_newTags,color:null,
pinned:false,fav:false,trashed:false,view:'',scroll:0,createdAt:Date.now(),updatedAt:Date.now()};
notes.unshift(n);isNew=true;persist();renderAll();
}
if(editor)editor.classList.remove('sheet-open');
fillEditor(n);
var edSideEl=editor?editor.querySelector('.ed-side'):null;
if(edSideEl)edSideEl.scrollTop=0;
if(overlay)overlay.classList.add('open');
document.body.classList.add('locked');
skipFocusScroll=true;
/* 新笔记自动聚焦:按 settings.newFocus 选择聚焦标题或正文;
   聚焦正文且启用段首缩进时,由 edContent 的 focus 事件自动插入缩进,
   二者在此处天然联动,无需额外逻辑;
   非新笔记不自动聚焦,保持阅读态中用户点击行为的自由度 */
if(isNew){
clearTimeout(focusTimer);
/* 延时聚焦期间用户可能已关掉编辑器或切到另一篇:
   定时器必须自校验,否则会去 focus 已隐藏的输入框,
   段首缩进联动还会把缩进写进新笔记的正文 */
focusTimer=setTimeout(()=>{
focusTimer=null;
if(!overlay||!overlay.classList.contains('open'))return;
if(editing!==n.id)return;
if(settings.newFocus==='body'){
if(edContent)edContent.focus();
}else{
if(edTitle)edTitle.focus();
}
},420);
}
}
function closeEditor(){
if(!editing)return;
/* 关闭编辑器时取消进行中的异步预览渲染,避免其在关闭后回写 DOM */
_cancelMdRender();
/* 清理待执行的防抖 timer:避免关闭后 timer 触发造成对已切换笔记的意外写入;
   显式置空变量,与 onEdit 中的赋值语义保持一致 */
clearTimeout(saveTimer);saveTimer=null;
clearTimeout(snapTimer);snapTimer=null;
clearTimeout(focusTimer);focusTimer=null;
const n=find(editing);
if(n){
if(isNew&&!edTitle.value.trim()&&!edContent.value.trim()){
notes=notes.filter(x=>x.id!==editing);persist();
/* 静默删除会让用户困惑"刚写的笔记去哪了";
   明确提示用户,使行为透明可预期;
   此路径仅覆盖"从未开始书写"的场景——用户输入任意非空白字符后,
   判定条件不再成立,笔记会被保留 */
toast('空白笔记未保存');
}else{
if(settings.scrollMemory&&edBody){
var st=edBody.scrollTop;
n.scroll=st>80?st:0;
}
commit(true);
}
}
editing=null;skipFocusScroll=false;
/* 关闭编辑器时同步清空标点补全状态,避免下次打开时残留旧活跃对 */
if(typeof smartPunctuationReset==='function')smartPunctuationReset();
if(trashBtn){trashBtn.classList.remove('arm');clearTimeout(trashBtn._armTimer);trashBtn._armTimer=null;}
if(editor)editor.classList.remove('sheet-open');
closeFmtMenu();closeDetail();
if(overlay){overlay.style.height='';overlay.style.top='';overlay.style.bottom='';overlay.classList.remove('open');}
document.body.classList.remove('locked');
renderAll();
blurActive();
}
function commit(silent){
const n=find(editing);if(!n)return;
const _title=edTitle.value.trim();
const _body=edContent.value;
/* 只有内容真的变了才推进 updatedAt。
   此前是无条件刷新时间戳,于是"点开笔记看一眼再关掉"就会:
   ①把它顶到"最近更新"排序的最前面,打乱用户心智里的顺序;
   ②把它的记录日从昨天挪到今天,热力图与活跃天数跟着失真。 */
const _dirty=(_title!==n.title)||(_body!==n.body);
n.title=_title;n.body=_body;
if(_dirty)n.updatedAt=Date.now();
persist();
/* 详情弹窗未打开时不更新 edMeta:
   该 DOM 内容仅在弹窗打开时可见,未打开时更新无意义;
   超大文本下字符统计为 O(n) 全量正则,是关闭编辑器的显著耗时来源;
   弹窗打开时由 openDetail 主动调用 updateEdMeta,保证内容始终与编辑器一致。 */
if(detailWrap&&detailWrap.classList.contains('open'))updateEdMeta(n);
renderAll();flashCard(n.id);
if(!silent)toast('已保存');
}
/* @endregion */
/* @region 编辑器状态同步 */
function updateEdMeta(n){
if(!n||!edMeta)return;
/* 详情弹窗未打开时跳过 O(n) 字符统计:
   edMeta 内容仅在详情弹窗内可见,弹窗未打开时更新无意义;
   字符统计 O(n) 正则是切换笔记、编辑标签时的显著耗时来源,
   大文本场景下尤为突出(每次切换笔记都会无谓执行);
   openDetail 中已调整为先打开弹窗再调用本函数,
   保证用户打开详情时统计必然执行;fillEditor 等调用点零改动 */
if(!detailWrap||!detailWrap.classList.contains('open'))return;
const c=edContent.value.replace(/\s+/g,'').length;
edMeta.innerHTML=
`<div class="mrow"><span>创建时间</span><b>${fmtFull(n.createdAt)}</b></div>
<div class="mrow"><span>更新时间</span><b>${rel(n.updatedAt)}</b></div>
<div class="mrow"><span>字符数</span><b id="metaChars">${c}</b></div>
<div class="mrow"><span>标签</span><b>${n.tags.length?esc(n.tags.join(', ')):'无'}</b></div>`;
}
function updatePinBtn(n){
if(!pinBtn)return;
pinBtn.classList.toggle('is-on',n.pinned);
pinBtn.title=n.pinned?'取消置顶':'置顶';
}
function updateFavBtns(n){$$('.fav-btn').forEach(b=>b.classList.toggle('is-on',!!n.fav));}
const modeSegs=$$('.modeSeg').map(el=>makeSeg(el,v=>setMode(v)));
/* setMode:预览模式改用分块异步渲染;
   切换模式/笔记时取消上一轮未完成的渲染,避免过期结果回写 DOM;
   渐进式渲染期间每 500ms 更新一次 mdView,最终以完整结果覆盖;
   取消后 mdView 内容保持进入预览时的"渲染中"提示,不会残留半成品。 */
function setMode(m,savePref=true){
if(savePref){settings.mode=m;saveSettings();}
const n=find(editing);if(n)n.view=m;
modeSegs.forEach(el=>el.setByValue(m));
/* 任何模式切换均取消上一轮渲染 */
_cancelMdRender();
if(m==='preview'){
var src=edContent.value;
if(mdView)mdView.innerHTML='<p class="dim">渲染中…</p>';
if(edContent)edContent.hidden=true;
if(mdView)mdView.hidden=false;
var token={cancelled:false};
_mdRenderToken=token;
mdAsync(src,function(partialHtml){
if(token.cancelled)return;
if(mdView)mdView.innerHTML=partialHtml||'<p class="dim">暂无内容</p>';
},token).then(function(html){
if(token.cancelled)return;
if(mdView)mdView.innerHTML=html||'<p class="dim">暂无内容</p>';
if(_mdRenderToken===token)_mdRenderToken=null;
}).catch(function(){
if(token.cancelled)return;
if(mdView)mdView.innerHTML='<p class="dim">渲染失败</p>';
if(_mdRenderToken===token)_mdRenderToken=null;
});
}else{
if(edContent)edContent.hidden=false;
if(mdView)mdView.hidden=true;
fitContent();
if(editing&&overlay&&overlay.classList.contains('open')&&edContent)edContent.focus();
}
_qsCheckVisibility();_qsUpdateIcon();
}
/* @endregion */
/* @region 详情弹窗 */
function openDetail(){
const n=find(editing);if(!n)return;
/* 先打开弹窗再更新元数据:
   updateEdMeta 内部有"弹窗未打开则跳过"的防御,
   顺序调整后此处调用不会被误拦,且统计的 O(n) 计算仅在弹窗打开时发生;
   classList.add 为同步操作,紧随的 contains('open') 立即为 true */
if(detailWrap)detailWrap.classList.add('open');
updateEdMeta(n);
}
/* 关闭详情弹窗:释放触发按钮焦点,避免弹窗关闭后详情入口按钮残留描边 */
function closeDetail(){
if(detailWrap)detailWrap.classList.remove('open');
blurActive();
}
_on($('#detailOpen'),'click',openDetail);
_on($('#detailClose'),'click',closeDetail);
_on(detailWrap,'click',e=>{if(e.target===detailWrap)closeDetail();});
/* @endregion */