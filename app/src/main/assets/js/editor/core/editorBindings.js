/*
* @file       js/editor/core/editorBindings.js
* @description 编辑器事件绑定、面板交互、标签与色板渲染
* @version     1.2.2
*/
'use strict';
/* @region 编辑器输入与交互事件 */
function onEdit(){
fitTitle();fitContent();
_qsCheckVisibility();
/* 格式化按钮与撤销/重做直接写 textarea.value,不派发 input 事件:
   标点补全模块缓存的 lastValue 会与实际内容失步,导致下一次按键
   的增量判断出错(成对补全静默失效);在编辑收敛点统一对齐一次 */
if(typeof smartPunctuationSync==='function')smartPunctuationSync();
clearTimeout(snapTimer);
snapTimer=setTimeout(takeSnap,600);
clearTimeout(saveTimer);
saveTimer=setTimeout(()=>commit(true),700);
/* 回车换行后 textarea 立刻变高,但 .ed-body 的 scrollTop 不会跟着走,
   表现为"换行没滚动、再敲一个字才滚";这里每帧校正一次光标位置。
   输入走 type 模式:只在光标掉出目标带下沿时回位,不会每敲一个字整屏跳 */
ensureCaretVisibleSoon('type');
}
_on(edContent,'paste',function(){
requestAnimationFrame(function(){
requestAnimationFrame(function(){
fitTitle();fitContent();
});
});
});
_on(edTitle,'input',()=>{
if(edTitle.value.includes('\n')){
const s=edTitle.selectionStart;
const before=edTitle.value;
edTitle.value=before.replace(/\r?\n/g,' ');
const ns=before.slice(0,s).replace(/\r?\n/g,' ').length;
try{edTitle.setSelectionRange(ns,ns);}catch(_){}
}
onEdit();
});
_on(edContent,'input',onEdit);
_on(edTitle,'keydown',e=>{if(e.key==='Enter'){e.preventDefault();if(edContent)edContent.focus();}});
/* 正文 keydown 综合处理:
   段首缩进(Enter/Backspace)优先拦截,其后为原有快捷键(撤销/重做/加粗/斜体/代码);
   IME 组合输入中(isComposing/keyCode 229)完全放行,避免中文输入法候选确认被拦截;
   注意:成对符号活跃对内按 Enter/Backspace 时,smartPunctuation.js 已先行拦截,
   本处理器不会被触发,语义互不冲突 */
_on(edContent,'keydown',e=>{
/* 段首缩进:Enter 换行继承缩进,Backspace 智能删除整块缩进 */
if(settings.indentOptimize!==false&&settings.indentFirst!==false&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&!e.isComposing&&e.keyCode!==229){
if(e.key==='Enter'){
e.preventDefault();
takeSnap();
_indentOnEnter(edContent);
onEdit();
return;
}
if(e.key==='Backspace'){
if(_indentOnBackspace(edContent)){
e.preventDefault();
takeSnap();
onEdit();
return;
}
}
}
/* 快捷键处理 */
if(!(e.ctrlKey||e.metaKey))return;
const k=e.key.toLowerCase();
if(k==='z'&&!e.shiftKey){e.preventDefault();undo();}
else if(k==='z'||k==='y'){e.preventDefault();redo();}
else if(k==='b'){e.preventDefault();takeSnap();FMT.bold();}
else if(k==='i'){e.preventDefault();takeSnap();FMT.italic();}
else if(k==='e'){e.preventDefault();takeSnap();FMT.code();}
});
/* 新笔记首次聚焦正文且正文为空时,自动插入段首缩进;
   仅 isNew 且 value 为空时触发,已有笔记或用户已输入内容时不干预;
   focus 事件可能因自动聚焦、手动点击、Tab 等多种路径触发,统一在此收口 */
/* 点击正文区域的大片空白:
   textarea 被撑到内容全高,其下方仍是 .ed-body 的空白;
   点到那里时焦点从 textarea 掉到不可聚焦的容器上,输入法随之收起,
   用户会以为"点正文没反应"。这里把空白点击接管为聚焦正文并落到末尾。
   只在编辑态、正文可见、且点击目标不是标题/正文/预览时生效;
   不用 pointerdown 的 preventDefault,以免掐掉从空白处起手的滑动滚动。 */
_on(edBody,'click',function(e){
if(!edContent||edContent.hidden)return;
var t=e.target;
if(!t)return;
if(t===edTitle||t===edContent||t===mdView)return;
if(t.closest&&(t.closest('.ed-vbar')||t.closest('#mdView')))return;
var len=0;
try{len=edContent.value.length;}catch(_){len=0;}
edContent.focus();
try{edContent.setSelectionRange(len,len);}catch(_){}
/* 点空白:先把光标准确落到末尾,再按 focus 模式对齐到视口中上方 */
ensureCaretVisibleSoon('focus');
});
/* 输入法弹出会把可视区压矮,聚焦后必须重新校正光标位置,
   否则从文末点进来时正文仍是原来的滚动位置,光标被键盘盖住 */
_on(edContent,'focus',function(){ensureCaretVisibleSoon('focus');});
/* 已聚焦状态下点正文任意位置:此时不会再触发 focus 事件,
   若只靠 focus 就永远只有"从非聚焦进聚焦"那一次智能滚动。
   这里补 click/pointerup 两条入口;有选区(拖选文本)时跳过,
   否则拖完一段文本会让视图突然跳走。
   pointerup 与 click 之间用 140ms 去抖,避免一次点击跑两遍 */
var _lastCaretTapAt=0;
function _onBodyTap(){
var now=Date.now();
if(now-_lastCaretTapAt<140)return;
_lastCaretTapAt=now;
try{if(edContent.selectionStart!==edContent.selectionEnd)return;}catch(_){}
ensureCaretVisibleSoon('focus');
}
_on(edContent,'click',_onBodyTap);
_on(edContent,'pointerup',_onBodyTap);
_on(edContent,'focus',function(){
if(settings.indentFirst===false)return;
if(!isNew)return;
if(edContent.value)return;
edContent.value=_INDENT;
try{edContent.setSelectionRange(_INDENT.length,_INDENT.length);}catch(_){}
onEdit();
});
/* 标签容器点击:
   委托处理两类按钮 —[data-tag-remove] 移除当前标签,[data-tag-add] 添加已有标签;
   两者均就地刷新编辑器标签区(含可选建议区)、详情弹窗(如开启)与看板,
   保证数据与视图一致 */
_on(edTags,'click',e=>{
const n=find(editing);if(!n)return;
const delBtn=e.target.closest('[data-tag-remove]');
if(delBtn){
const idx=+delBtn.dataset.tagRemove;
n.tags.splice(idx,1);n.updatedAt=Date.now();
persist();renderEdTags(n);updateEdMeta(n);renderAll();
}
});
/* 可选标签建议区:与已选标签同样的事件委托,点击虚线胶囊即添加 */
_on(tagSuggest,'click',e=>{
const n=find(editing);if(!n)return;
const addBtn=e.target.closest('[data-tag-add]');
if(!addBtn)return;
const t=addBtn.dataset.tagAdd;
if(!t||n.tags.indexOf(t)>=0)return;
n.tags.push(t);n.updatedAt=Date.now();
persist();renderEdTags(n);updateEdMeta(n);renderAll();
});
/* 提交输入框里的标签草稿:回车、输入框失焦、关闭编辑器三条路径共用。
   此前只在按回车或逗号时提交,用户打完标签直接关编辑器(或点别处)就会
   白打一次;失焦提交还能接住"输入法上屏后没按回车"的常见情况。
   重复标签按大小写不敏感比较,与 normalizeTag 的口径保持一致。 */
function commitTagDraft(){
if(!tagInput)return false;
const n=find(editing);if(!n)return false;
const v=normalizeTag(tagInput.value);
if(!v)return false;
const key=v.toLowerCase();
const dup=n.tags.some(function(t){return String(t).toLowerCase()===key;});
tagInput.value='';
if(dup){toast('标签已存在');return false;}
n.tags.push(v);n.updatedAt=Date.now();
persist();renderEdTags(n);updateEdMeta(n);renderAll();
return true;
}
_on(tagInput,'keydown',e=>{
const n=find(editing);if(!n)return;
/* 中文输入法组字过程中的回车/逗号是"上屏",不能当成提交标签:
   isComposing 在部分安卓 ROM 上不置位,所以 keyCode 229 也要一并跳过 */
if(e.isComposing||e.keyCode===229)return;
if(e.key==='Enter'||e.key===','||e.key==='，'){
e.preventDefault();
if(!tagInput.value.trim()){toast('先输入标签名');return;}
commitTagDraft();
}else if(e.key==='Backspace'&&!tagInput.value&&n.tags.length){
/* 空框退格删最后一个标签:保留这个快捷操作,但补一句提示——
   此前是静默删除,用户容易以为只是删了光标而丢掉一个标签 */
const gone=n.tags.pop();n.updatedAt=Date.now();
persist();renderEdTags(n);updateEdMeta(n);renderAll();
toast((typeof t==='function'?t('已移除标签 #{tag}',{tag:gone}):('已移除标签 #'+gone)));
}
});
_on(tagInput,'blur',commitTagDraft);
/* 色板点击:
   - [data-action="openColorManager"] 打开颜色管理弹窗;
   - 其它 [data-c] 按钮按十六进制写入当前笔记颜色,空串表示移除颜色 */
_on(swatches,'click',e=>{
const addBtn=e.target.closest('[data-action="openColorManager"]');
if(addBtn){
if(typeof openColorManager==='function')openColorManager();
return;
}
const b=e.target.closest('.sw');if(!b)return;
const n=find(editing);if(!n)return;
n.color=b.dataset.c||null;n.updatedAt=Date.now();
persist();renderSwatches(n);renderBoard();
});
/* 渲染标签编辑区(第一行):
   仅渲染当前笔记已选标签,实心胶囊 + × 移除按钮;
   可选标签建议移至第二行独立区域,由 renderTagSuggest 渲染 */
/* @endregion */
/* @region 标签渲染与建议 */
function renderEdTags(n){
if(!edTags)return;
var html='';
n.tags.forEach(function(t,i){
html+='<span class="chip">#'+esc(t)+'<button type="button" data-tag-remove="'+i+'" title="移除标签">'+ICON.x+'</button></span>';
});
edTags.innerHTML=html;
renderTagSuggest(n);
}
/* 渲染可选标签建议区(第二行):
   收集全库非回收站笔记使用过的标签,过滤掉当前已选,按字典序排序;
   空集合时置空,由 CSS :empty 隐藏整行,避免占据无意义空间 */
function renderTagSuggest(n){
if(!tagSuggest)return;
var _ts=(typeof TagStore==='object'&&TagStore);
/* 用归一后的 key 判重:笔记里写的是"工作",建议区若按原样比较,
   存在"大小写不同"的历史写法时会把同一个标签再推荐一遍 */
var currentSet=new Set((n.tags||[]).map(function(t){return _ts?TagStore.key(t):t;}));
var allTags=collectAllTags();
var html='';
allTags.forEach(function(t){
if(currentSet.has(_ts?TagStore.key(t):t))return;
html+='<button type="button" class="chip chip-opt" data-tag-add="'+esc(t)+'">#'+esc(t)+'</button>';
});
tagSuggest.innerHTML=html;
}
/* 收集当前所有非回收站笔记使用过的标签,按字典序排序;
   仅用于"快速选择"辅助展示,不参与数据持久化 */
function collectAllTags(){
/* 有标签注册表时优先用它:显示写法统一、固定与手排序也一并带过来,
   建议区顺序因此与侧栏一致,不再是纯字典序 */
var _ts=(typeof TagStore==='object'&&TagStore);
if(_ts){
var seen={};
var out=[];
TagStore.rail().forEach(function(t){
if(!t||!t.label||seen[t.key])return;
seen[t.key]=1;
out.push(t.label);
});
if(out.length)return out;
}
var set=new Set();
notes.forEach(function(nt){
if(nt.trashed)return;
var tags=nt.tags||[];
for(var i=0;i<tags.length;i++)set.add(tags[i]);
});
return Array.from(set).sort();
}
/* 渲染色板:
   结构 = [移除颜色] + [所有自定义颜色] + [+ 管理颜色];
   全部置于水平滚动轨道,一行内左右滑动查看;
   "+"按钮唤起颜色管理弹窗,完成添加/删除操作 */
function renderSwatches(n){
if(!swatches)return;
var html='';
html+='<button class="sw sw-none '+(n.color?'':'is-on')+'" data-c="" title="移除颜色"></button>';
noteColors.forEach(function(c){
html+='<button class="sw '+(n.color===c?'is-on':'')+'" data-c="'+esc(c)+'" title="'+esc(c)+'" style="--c:'+esc(c)+'"></button>';
});
html+='<button class="sw sw-add" data-action="openColorManager" title="管理颜色">'+ICON.plus+'</button>';
swatches.innerHTML=html;
}
/* @endregion */
/* @region 编辑器事件绑定 */
_on(pinBtn,'click',()=>togglePin(editing));
$$('.fav-btn').forEach(b=>_on(b,'click',()=>toggleFav(editing)));
_on($('#shareBtn'),'click',()=>{const n=find(editing);if(n)shareNote(n);});
_on($('#copyBtn'),'click',()=>{
const n=find(editing);if(!n)return;
commit(true);
const c=duplicateNote(n);
fillEditor(c);isNew=false;
});
_on($('#dlBtn'),'click',()=>{
const n=find(editing);if(!n)return;
/* 自包含导出:正文含 asset: 引用时把图片字节内嵌进 Markdown,
   导出的 .md 在任何阅读器里都能显示图片,不再依赖本机资源库 */
if(typeof NoteFile!=='undefined'&&NoteFile&&typeof NoteFile.hasAssets==='function'&&NoteFile.hasAssets(n)){
NoteFile.pack(n).then(function(p){
if(!p||!p.text){toast('导出失败');return;}
var dlName=String(p.name||'未命名笔记').replace(/[\\/:*?"<>|\x00-\x1F]/g,'_').slice(0,80)||'未命名笔记';
download(dlName+'.md',p.text);
if(p.missing)toast((typeof t==='function'?t('已导出，有 {n} 张图片未能内嵌',{n:p.missing}):('已导出，有 '+p.missing+' 张图片未能内嵌')));
else toast('已导出含图片的 Markdown');
}).catch(function(){toast('导出失败');});
return;
}
download((n.title||'未命名笔记')+'.md','# '+(n.title||'未命名笔记')+'\n'+n.body);
toast('已导出 Markdown');
});
_on(trashBtn,'click',()=>{
if(!trashBtn)return;
if(trashBtn.classList.contains('arm')){
const id=editing;
if(!id)return;
clearTimeout(trashBtn._armTimer);trashBtn._armTimer=null;
trashBtn.classList.remove('arm');
/* 走完整的关闭流程:此前只手动复位 overlay 样式，漏掉 blurActive、
   格式菜单与详情弹窗关闭、异步预览取消、标点状态复位，
   删完笔记后键盘不收起、.fmenu 还会悬浮在列表页上 */
closeEditor();
deleteNote(id);
}else{
trashBtn.classList.add('arm');toast('再次点击，移入回收站');
/* arm 态定时器要跟踪:用户先点一次再去做别的事，旧定时器会把新的 arm 态
   提前摘掉，二次确认退化成三次点击 */
clearTimeout(trashBtn._armTimer);
trashBtn._armTimer=setTimeout(()=>{trashBtn.classList.remove('arm');trashBtn._armTimer=null;},2400);
}
});
/* .ed-close 事件绑定:closeEditor 定义于 js/editor/editor.js,
   本文件加载早于 editor.js，故此处必须以箭头函数包装，
   将 closeEditor 的求值推迟至 click 事件触发时(运行时);
   若直接传递函数引用，顶层执行瞬间即会因 closeEditor 未定义而抛出 ReferenceError */
$$('.ed-close').forEach(b=>_on(b,'click',()=>closeEditor()));
_on(overlay,'click',e=>{if(e.target===overlay)closeEditor();});
_on($('#detailsBtn'),'click',()=>{if(editor)editor.classList.toggle('sheet-open');});
_on($('#sheetScrim'),'click',()=>{if(editor)editor.classList.remove('sheet-open');});
$$('.focusBtn').forEach(b=>_on(b,'click',()=>{
if(!editor)return;
const f=editor.classList.toggle('focus');
editor.classList.remove('sheet-open');
toast(f?'已进入全屏编辑':'已退出全屏编辑');
}));
/* 任务清单勾选:仅切换当前任务的 DOM 状态，不重渲染整个预览;
   原实现勾选一行会对全文重新执行 markdown 渲染 + 全量 HTML 替换，
   长文档下造成预览区闪烁并重新布局，视觉不适;
   改为局部更新:切换 .task 的 done 类 + 更新 aria-checked,
   与底部 textarea 数据双向同步，渲染结果与原实现完全等价，
   但无需重建预览，视觉平滑无闪烁 */
_on(mdView,'click',e=>{
/* 图片预览:预览区任意图片点击即唤起全局图片预览插件(BaiyunStudio.ImageViewer);
   以预览区当前所有可显示图片为列表，支持左右切换与缩放;
   占位图 .md-asset-ph(资源尚未从库里就绪)与无 src 的图不参与，避免预览空白;
   插件缺失时静默跳过，不影响下方的任务勾选逻辑 */
var imgEl=(e.target&&e.target.closest)?e.target.closest('img'):null;
if(imgEl&&!imgEl.classList.contains('md-asset-ph')&&imgEl.src){
const iv=(typeof BaiyunStudio!=='undefined'&&BaiyunStudio)?BaiyunStudio.ImageViewer:null;
if(iv&&typeof iv.open==='function'){
const all=[...mdView.querySelectorAll('img')].filter(x=>x.src&&!x.classList.contains('md-asset-ph'));
const idx=all.indexOf(imgEl);
try{iv.open(all.map(x=>x.src),idx<0?0:idx);}catch(err){}
return;
}
}
const b=e.target.closest('.task-box');if(!b)return;
const ln=+b.dataset.line,lines=edContent.value.split('\n');
if(lines[ln]==null)return;
if(!/\[[ xX]\]/.test(lines[ln]))return;
takeSnap();
var wasChecked=/\[ \]/.test(lines[ln]);
lines[ln]=wasChecked?lines[ln].replace('[ ]','[x]'):lines[ln].replace(/\[[xX]\]/,'[ ]');
edContent.value=lines.join('\n');
onEdit();
var task=b.closest('.task');
if(task){
task.classList.toggle('done',wasChecked);
b.setAttribute('aria-checked',wasChecked?'true':'false');
}
});
let lastHeadY=0;
if(edBody){
_on(edBody,'scroll',()=>{
if(innerWidth>=840||!overlay||!overlay.classList.contains('open'))return;
const y=edBody.scrollTop;
if(y<=8&&editor)editor.classList.remove('heads-hidden');
else if(y>lastHeadY+6&&editor)editor.classList.add('heads-hidden');
else if(y<lastHeadY-6&&editor)editor.classList.remove('heads-hidden');
lastHeadY=y;
},{passive:true});
}
/* @endregion */
/* @region 工具栏焦点保持 */
$$('.ed-toolbar,.tool-row').forEach(bar=>{
bar.addEventListener('pointerdown',e=>{
if(e.target.closest('button'))e.preventDefault();
});
});
/* @endregion */