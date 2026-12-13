/*
* @file       js/features/notes/notes.js
* @description 笔记基础操作、回收站、分享与多选批量操作
* @version     2.2.0
*/
'use strict';
/* @region 模块说明 */
/* 本模块聚合笔记数据的全部操作:
   - 单条操作:置顶、收藏、副本、删除、恢复、彻底删除(原 notes.js);
   - 分享:文本/文件/依据字数三种分享方式(原 notes.js);
   - 多选批量操作:多选模式、批量置顶/删除/恢复/彻底删除(原 select.js);
   两类操作均围绕"笔记集合"这一同源数据结构展开,合并在同一模块内
   便于数据契约的集中维护。

   v2.1.0 变更:
   - 新增 #selForeverAlways 多选按钮的事件绑定:
     该按钮仅在设置 → 行为 → "彻底删除常驻"开启时显示(见 overlay.css),
     位于 .selbar 的 .sel-normal 组内,与 #selForever(回收站模式)并列;
     点击后与 #selForever 相同的语义:对选中项执行永久删除;
     该按钮在不同模式下的表现:
     - 普通模式 + 设置开启 → 显示,点击永久删除选中项;
     - 回收站模式 → 隐藏(.sel-normal 组被 body.trash-mode 隐藏),
       回收站彻底删除由 .sel-trash 组的 #selForever 负责。 */
/* @endregion */
/* @region 笔记基础操作 */
function togglePin(id){
const n=find(id);if(!n)return;
n.pinned=!n.pinned;n.updatedAt=Date.now();
persist();
_flipUpdate(function(){renderAll();});
toast(n.pinned?'已置顶':'已取消置顶');
if(editing===id&&typeof updatePinBtn==='function')updatePinBtn(n);
}
function toggleFav(id){
const n=find(id);if(!n)return;
n.fav=!n.fav;n.updatedAt=Date.now();
persist();
_flipUpdate(function(){renderAll();});
toast(n.fav?'已收藏':'已取消收藏');
if(editing===id&&typeof updateFavBtns==='function')updateFavBtns(n);
}
/* 笔记标题的显示文本:
   1) 标题为空 → 当前语言的"未命名笔记";
   2) 标题命中系统生成模式(<未命名笔记> + <副本>,任意受支持语言)→ 按当前语言重建,
      使中文时期生成的副本标题在俄语/日语等界面下正确显示;
   3) 用户真实标题原样返回(用户数据不翻译)。 */
function noteTitle(n){
var raw=(n&&typeof n.title==='string')?n.title:'';
var _tt=function(x){return typeof t==='function'?t(x):x;};
if(!raw)return _tt('未命名笔记');
var m=raw.match(/^(未命名笔记|Untitled note|Заметка без названия|無題のノート|未命名筆記) (副本|Duplicate|Копия|コピー|Copy)$/);
return m?(_tt(m[1])+' '+_tt(m[2])):raw;
}
function duplicateNote(n){
/* 副本标题按当前语言生成:原笔记无标题,或原标题本身是系统生成的"未命名笔记/副本"
   组合时,用 noteTitle() 得到当前语言文本再追加当前语言的"副本"后缀。 */
var _tt=function(x){return typeof t==='function'?t(x):x;};
var c={...n,id:uid(),title:noteTitle(n)+' '+_tt('副本'),tags:[...n.tags],
pinned:false,fav:false,trashed:false,scroll:0,createdAt:Date.now(),updatedAt:Date.now()};
notes.unshift(c);persist();
_flipUpdate(function(){renderAll();});
toast(_tt('已创建副本'));return c;
}
/* @endregion */
/* @region 回收站操作 */
function toTrash(n){n.trashed=true;n.trashedAt=Date.now();}
function deleteNote(id){
const n=find(id);if(!n)return;
toTrash(n);persist();
_flipUpdate(function(){renderAll();});
lastDeleted=[id];
toastAct('已移入回收站','撤销',undoDelete);
}
function undoDelete(){
if(!lastDeleted)return;
lastDeleted.forEach(id=>{const n=find(id);if(n){n.trashed=false;delete n.trashedAt;n.updatedAt=Date.now();}});
lastDeleted=null;persist();
_flipUpdate(function(){renderAll();});
toast('已恢复');
}
function restoreNote(id){
const n=find(id);if(!n)return;
n.trashed=false;delete n.trashedAt;n.updatedAt=Date.now();
persist();
_flipUpdate(function(){renderAll();});
toast('已恢复笔记');
}
async function delForever(id){
const n=find(id);if(!n)return;
const ok=await confirmDlg({title:'彻底删除',msg:(typeof t==='function'?t('「{t}」将被永久删除,无法恢复。',{t:(n.title||t('未命名笔记'))}):`「${n.title||'未命名笔记'}」将被永久删除,无法恢复。`),ok:'永久删除',danger:true});
if(!ok)return;
/* 链系统一致性:笔记正文里的内嵌图片以 asset:<id> 引用资源库,
   owner 记为 note:<id>。彻底删除笔记时必须一并回收这些资源,
   否则图片会永久滞留在 IndexedDB,只增不减(用户看不到,但占用持续上涨) */
try{
if(typeof assetRemoveByOwner==='function'){
await assetRemoveByOwner('note:'+id);
}
}catch(e){}
notes=notes.filter(x=>x.id!==id);persist();
_flipUpdate(function(){renderAll();});
toast('已彻底删除');
}
/* @endregion */
/* @region 分享 */
/* Markdown 语法特征智能检测:
   用于"自动"格式的智能判断,依据标题、围栏代码块、列表、链接、
   加粗、引用、水平线、行内代码等特征累积评分;
   评分达到 2 分及以上判定为 Markdown 文本,否则视为纯文本;
   评分制在保证判断准确性的同时,避免单一特征误判(如仅出现一个 # 号) */
function _isMarkdownText(text){
if(!text)return false;
var score=0;
if(/^#{1,6}\s/m.test(text))score+=2;
if(/```[\s\S]*?```/.test(text))score+=2;
if(/^\s*[-*+]\s/m.test(text))score+=1;
if(/^\s*\d+[.)]\s/m.test(text))score+=1;
if(/\[[^\]]+\]\([^)]+\)/.test(text))score+=1;
if(/\*\*[^*]+\*\*/.test(text))score+=1;
if(/^\s*>\s/m.test(text))score+=1;
if(/^---+\s*$/m.test(text))score+=1;
if(/`[^`]+`/.test(text))score+=1;
return score>=2;
}
/* 文件名安全化:剔除路径分隔符与控制字符,防止目录穿越与写入失败;
   空结果回退"未命名笔记";长度截断至 80 字符,兼容主流文件系统限制 */
function _safeShareFileName(name){
var s=String(name||'').replace(/[\\/:*?"<>|\x00-\x1F]/g,'_').replace(/^\.+/,'').trim();
if(!s)s='未命名笔记';
return s.slice(0,80);
}
/* 分享临时文件目录探测:
   优先 webapp.getdirb()(应用专属外部存储,无需存储权限);
   回退 webapp.getdirc()(应用内部数据目录);
   两者均为应用私有,用户不可见,符合"临时文件不导出到外部"的要求 */
function _shareTempDir(){
try{
if(typeof window.webapp==='object'&&window.webapp!==null){
if(typeof webapp.getdirb==='function'){
var b=webapp.getdirb();
if(b&&typeof b==='string'&&b.charAt(0)==='/')return b.charAt(b.length-1)==='/'?b:b+'/';
}
if(typeof webapp.getdirc==='function'){
var c=webapp.getdirc();
if(c&&typeof c==='string'&&c.charAt(0)==='/')return c.charAt(c.length-1)==='/'?c:c+'/';
}
}
}catch(e){}
return null;
}
/* 分享临时文件生命周期:
   每次分享前清理上一次的临时文件,避免长期堆积;
   分享成功后延时 5 分钟清理——系统分享面板可能异步读取文件,
   过早清理会导致目标应用读取失败 */
var _shareTempPath=null;
var _shareTempTimer=null;
function _cleanupShareTemp(){
if(_shareTempTimer){clearTimeout(_shareTempTimer);_shareTempTimer=null;}
if(_shareTempPath){
try{
if(typeof window.webapp==='object'&&window.webapp!==null&&typeof webapp.awayfile==='function'){
webapp.awayfile(_shareTempPath);
}
}catch(e){}
_shareTempPath=null;
}
}
function _scheduleShareTempCleanup(){
if(_shareTempTimer)clearTimeout(_shareTempTimer);
_shareTempTimer=setTimeout(_cleanupShareTemp,300000);
}
/* 文件分享流程:
   1) 依据 settings.shareFormat 决定后缀:md / txt / auto(智能判断);
   2) 优先在应用专属目录创建临时文件,经 webapp.givefile 调起系统分享面板;
      文件对用户不可见,分享完成后自动清理,不产生任何外部产物;
   3) 原生通道不可用时降级至 navigator.share({files})——File 对象为纯内存实例,
      完全不落盘,同样满足"临时文件"语义;
   4) 以上均不可用时降级为文本分享,toast 明确告知用户,返回 false 由调用方接管;
   返回 true 表示文件分享流程已处理(含用户取消,视为完成一次分享意图) */
async function _shareAsFile(n,text){
var fmt=settings.shareFormat||'auto';
var ext;
if(fmt==='md')ext='md';
else if(fmt==='txt')ext='txt';
else ext=_isMarkdownText(text)?'md':'txt';
var name=_safeShareFileName(n.title)+'.'+ext;
/* 方案一:应用内临时文件 + 原生文件分享 */
if(typeof window.webapp==='object'&&window.webapp!==null&&
typeof webapp.savefile==='function'&&typeof webapp.givefile==='function'&&
typeof _utf8ToB64==='function'){
var dir=_shareTempDir();
if(dir){
_cleanupShareTemp();
var path=dir+name;
try{
webapp.savefile(path,_utf8ToB64(text));
try{
webapp.givefile(path);
_shareTempPath=path;
_scheduleShareTempCleanup();
return true;
}catch(e){
try{webapp.awayfile(path);}catch(_){}
}
}catch(e){}
}
}
/* 方案二:Web 标准文件分享(File 对象为纯内存实例,不落盘) */
if(navigator.share&&navigator.canShare&&typeof File==='function'){
try{
var file=new File([text],name,{type:'text/plain;charset=utf-8'});
if(navigator.canShare({files:[file]})){
await navigator.share({files:[file],title:n.title||'Note 𝗫 笔记'});
return true;
}
}catch(e){
if(e&&e.name==='AbortError')return true;
}
}
/* 方案三:当前设备不支持文件分享,降级为文本分享以保证功能可用 */
toast('当前设备不支持文件分享，已改为分享文本');
return false;
}
/* 分享笔记:
   依据 settings.shareMode 决定分享策略:
   - 'text'      → 直接分享文本;
   - 'file'      → 制作临时文件后调起系统分享面板;
   - 'threshold' → 依据字数动态判定:分享文本长度 >= shareThreshold 时分享文件,
                   否则分享文本;
   分享文本长度以"标题 + 换行 + 正文"的完整字符串为准,与用户感知的分享内容一致;
   分享内容格式与原有一致(标题 + 换行 + 正文) */
async function shareNote(n){
var mode=settings.shareMode||'text';
/* 内嵌资源优先:正文含 asset: 引用时,纯文本分享到其他设备只会显示破图;
   故无论用户选了哪种分享方式,都强制走"自包含文件"通道(把图片字节内嵌进文件)。
   若资源打包失败(读库异常)再退回原有文本流程并明确提示 */
var hasAssets=(typeof NoteFile!=='undefined'&&NoteFile&&typeof NoteFile.hasAssets==='function')
  ?NoteFile.hasAssets(n):false;
if(hasAssets&&typeof NoteFile.pack==='function'){
try{
var packed=await NoteFile.pack(n);
if(packed&&packed.text){
if(packed.missing)toast('有 '+packed.missing+' 张图片未能一并打包');
if(await _shareAsFile({title:packed.name},packed.text))return;
/* 文件分享通道不可用(设备不支持)时降级:图片已内嵌在 packed.text,
   继续走下面的文本分享,至少内容不会丢图(若文本通道也失败会提示) */
var packedText=packed.text;
if(native.share(packedText))return;
if(navigator.share){
try{await navigator.share({title:packed.name,text:packedText});return;}
catch(e){if(e&&e.name==='AbortError')return;}
}
try{await navigator.clipboard.writeText(packedText);toast('已复制含图片的笔记文本到剪贴板');}
catch(e){toast('分享失败');}
return;
}
}catch(e){toast('图片打包失败，将分享纯文本');}
}
const text=(n.title||'未命名笔记')+'\n'+n.body;
if(mode==='threshold'){
var th=parseInt(settings.shareThreshold,10);
if(!(th>0))th=200;
mode=text.length>=th?'file':'text';
}
if(mode==='file'){
if(await _shareAsFile(n,text))return;
}
if(native.share(text))return;
if(navigator.share){
try{await navigator.share({title:n.title||'Note 𝗫 笔记',text});return;}
catch(e){if(e&&e.name==='AbortError')return;}
}
try{await navigator.clipboard.writeText(text);toast('已复制到剪贴板');}
catch(e){toast('分享失败');}
}
/* 导出为 Markdown 文件:
   保留原有导出能力(编辑器"导出"按钮使用);
   与"分享"语义区分:导出是用户主动请求产生外部可见产物,
   分享是经由系统分享面板流转,二者互不干扰 */
function download(name,text){
const a=document.createElement('a');
a.href=URL.createObjectURL(new Blob([text],{type:'text/plain;charset=utf-8'}));
a.download=name;a.click();
setTimeout(()=>URL.revokeObjectURL(a.href),500);
}
/* @endregion */
/* @region 多选操作 */
function enterSelect(id){
if(filter.type==='inbox')return;
selecting=true;selected.clear();selected.add(id);
document.body.classList.add('selecting');
const card=board.querySelector(`.card[data-id="${id}"]`);
if(card)card.classList.add('selected');
updateSelbar();
}
function exitSelect(){
selecting=false;selected.clear();
document.body.classList.remove('selecting');
board.querySelectorAll('.card.selected').forEach(c=>c.classList.remove('selected'));
}
function toggleSel(id){
selected.has(id)?selected.delete(id):selected.add(id);
if(!selected.size){exitSelect();return;}
const card=board.querySelector(`.card[data-id="${id}"]`);
if(card)card.classList.toggle('selected',selected.has(id));
updateSelbar();
}
function updateSelbar(){selCount.textContent=`已选 ${selected.size} 篇`;}
$('#selCancel').addEventListener('click',()=>{
if(typeof mailSelecting!=='undefined'&&mailSelecting)return;
exitSelect();
});
$('#selAll').addEventListener('click',()=>{
if(filter.type==='inbox')return;
const vis=visibleNotes().map(n=>n.id);
if(selected.size>=vis.length){exitSelect();return;}
vis.forEach(id=>selected.add(id));
board.querySelectorAll('.card').forEach(c=>c.classList.toggle('selected',selected.has(c.dataset.id)));
updateSelbar();
});
/* 批量操作统一走 _flipUpdate 包裹 renderAll:
   FLIP 让位置变化的卡片平滑过渡,与单条操作保持一致的视觉语言;
   批量场景下位移更显著,FLIP 的视觉收益更大 */
$('#selPin').addEventListener('click',()=>{
if(filter.type==='inbox')return;
const ns=[...selected].map(find).filter(Boolean);if(!ns.length)return;
const up=ns.some(n=>!n.pinned);
ns.forEach(n=>{n.pinned=up;n.updatedAt=Date.now();});
persist();_flipUpdate(function(){renderAll();});updateSelbar();
toast(up?`已置顶 ${ns.length} 篇笔记`:`已取消置顶 ${ns.length} 篇笔记`);
});
$('#selDel').addEventListener('click',()=>{
if(filter.type==='inbox')return;
const ids=[...selected];if(!ids.length)return;
ids.forEach(id=>{const n=find(id);if(n)toTrash(n);});
persist();lastDeleted=ids;exitSelect();
_flipUpdate(function(){renderAll();});
toastAct(typeof t==='function'?t('已将 {n} 篇笔记移入回收站',{n:ids.length}):`已将 ${ids.length} 篇笔记移入回收站`,'撤销',undoDelete);
});
$('#selRestore').addEventListener('click',()=>{
if(filter.type==='inbox')return;
let c=0;
[...selected].forEach(id=>{const n=find(id);if(n&&n.trashed){n.trashed=false;delete n.trashedAt;c++;}});
persist();exitSelect();
_flipUpdate(function(){renderAll();});
toast(typeof t==='function'?t('已恢复 {n} 篇笔记',{n:c}):`已恢复 ${c} 篇笔记`);
});
$('#selForever').addEventListener('click',async()=>{
if(filter.type==='inbox')return;
const c=selected.size;
const ok=await confirmDlg({title:'彻底删除',msg:(typeof t==='function'?t('选中的 {n} 篇笔记将被永久删除,无法恢复。',{n:c}):`选中的 ${c} 篇笔记将被永久删除,无法恢复。`),ok:'永久删除',danger:true});
if(!ok)return;
notes=notes.filter(n=>!selected.has(n.id));
persist();exitSelect();
_flipUpdate(function(){renderAll();});
toast('已彻底删除');
});
/* 普通模式下的"彻底删除"批量按钮(#selForeverAlways):
   仅在设置 → 行为 → "彻底删除常驻"开启时可见(见 overlay.css),
   与 #selForever(回收站模式)语义完全一致:对选中项执行永久删除;
   使用 on() 兼容性绑定,即使按钮未挂载(极端加载异常)也不报错 */
_on(document.getElementById('selForeverAlways'),'click',async()=>{
if(filter.type==='inbox')return;
const c=selected.size;
if(!c)return;
const ok=await confirmDlg({title:'彻底删除',msg:(typeof t==='function'?t('选中的 {n} 篇笔记将被永久删除,无法恢复。',{n:c}):`选中的 ${c} 篇笔记将被永久删除,无法恢复。`),ok:'永久删除',danger:true});
if(!ok)return;
notes=notes.filter(n=>!selected.has(n.id));
persist();exitSelect();
_flipUpdate(function(){renderAll();});
toast('已彻底删除');
});
/* @endregion */