/*
* @file       js/features/tags/tagManager.js
* @description 标签操作统一入口：新建、长按菜单、改名、配色、固定、合并与清理
* @version     2.5.1
*/
'use strict';
/* 云记 𝗫 (Yunji) · 白云工作室-BaiyunStudio */
/* @region 标签操作入口：长按菜单 */
/* 标签管理不再另开一个面板:所有操作都走 #railCtx 这套既有的长按菜单。
   理由:面板要把"目标标签"塞进列表里逐行找,长按天然带着目标,
   少一次"在列表里再找回来"的往返,也不用再维护一套列表 DOM 与滚动容器。
   本文件只负责菜单内容的装配与具体动作,菜单本身的定位/关闭
   仍由 navigation.js 的 openRailCtx 负责。 */
var _tmCtxKey=null;    /* 当前长按的标签 key */
var _tmMergeSrc=null;  /* 合并模式:已选中的源标签 key */

function _tmTagByKey(key){
var arr=(typeof TagStore==='object'&&TagStore)?TagStore.list():[];
for(var i=0;i<arr.length;i++){if(arr[i].key===key)return arr[i];}
return null;
}
function _tmCountHits(key){
var hits=0;
if(!Array.isArray(notes))return 0;
notes.forEach(function(n){
if(!Array.isArray(n.tags))return;
for(var i=0;i<n.tags.length;i++){
if(TagStore.key(n.tags[i])===key){hits++;return;}
}
});
return hits;
}
/* 打开某个标签的长按菜单。
   固定项文案要跟着当前状态走,所以每次打开时重写一次 .lbl;
   菜单项本身常驻 DOM,只改文本不动结构,避免重建导致图标丢失。 */
function openTagMenu(key,anchor){
if(typeof TagStore!=='object'||!TagStore)return;
var t=_tmTagByKey(key);
if(!t)return;
_tmCtxKey=key;
/* 正在等"点目标标签"时又去长按了另一个标签:说明用户改主意了,
   先退出合并态,避免下一次点击被当成选目标标签 */
if(_tmMergeSrc&&_tmMergeSrc!==key)_tmCancelMerge(true);
var pinBtn=document.querySelector('#railCtx [data-rail-ca="tagPin"] .lbl');
if(pinBtn)pinBtn.textContent=t.pinned?'取消固定':'固定到顶部';
if(typeof openRailCtx==='function')openRailCtx(anchor,'tag');
}
/* 标签区整体动作(标题行右侧的三点按钮):
   这里放的是不需要目标标签的列表级动作——排序、搜索、清理;
   它们对整张标签列表生效,长按某个具体标签时不该看到 */
function openTagListMenu(anchor){
_tmCtxKey=null;
/* 打开前先按当前排序方式刷一次勾:菜单项是常驻 DOM,
   不刷新会把上一次的选中态留在菜单上 */
_tmSyncSortMenu();
if(typeof openRailCtx==='function')openRailCtx(anchor,'taglist');
}
/* @endregion */

/* @region 具体动作：改名、配色、固定、合并、删除、清理 */
/* 可撤回地执行一次标签动作。
   项目统一设计:能回滚的操作做完后 toast 带「撤回」(见 notes.js 的删除/清空),
   标签动作尤其需要——改名/合并/删除会一次改掉几十篇笔记的 tags,
   点错了没有退路。回滚粒度取整份快照(TagStore.snapshot/restore):
   注册表很小,整表回滚与为每个动作各写一套逆操作等价,代码却少一半。
   msg 传函数时会拿到 run() 的返回值,用于"影响 N 篇"这类要先算才知道的文案。 */
function _tmUndoable(run,msg,undoMsg){
var snap=null;
try{snap=(typeof TagStore==='object'&&TagStore&&TagStore.snapshot)?TagStore.snapshot():null;}catch(e){snap=null;}
var ret=run();
if(typeof msg==='function')msg=msg(ret);
if(typeof renderAll==='function')renderAll();
if(snap&&typeof TagStore.restore==='function'&&typeof toastAct==='function'){
toastAct(msg,'撤回',function(){
TagStore.restore(snap);
if(typeof toast==='function')toast(undoMsg||'已撤销');
});
}else if(typeof toast==='function'){
toast(msg);
}
return ret;
}
/* 颜色在调色板里循环:自动 → 第1色 → … → 最后一色 → 回到自动。
   不需要配色面板:一个标签的颜色是可枚举的小集合,
   点一次换下一个比"打开取色器再选"快得多 */
function _tmCycleColor(key,label){
var t=_tmTagByKey(key);
var cur=(t&&t.color)?t.color:'';
var pal=(typeof PALETTE!=='undefined'&&Array.isArray(PALETTE))?PALETTE:[];
if(!pal.length)return;
var idx=cur?pal.indexOf(cur):-1;
var next=idx<0?pal[0]:(idx+1>=pal.length?'':pal[idx+1]);
var cname=(next&&typeof paletteName==='function')?paletteName(next):'';
var msg=next?(cname?((typeof t==='function'?t('「{a}」换成{b}',{a:label,b:cname}):'「'+label+'」换成'+cname)):(typeof t==='function'?t('「{a}」换了一个颜色',{a:label}):'「'+label+'」换了一个颜色')):((typeof t==='function'?t('「{a}」恢复自动配色',{a:label}):'「'+label+'」恢复自动配色'));
_tmUndoable(function(){TagStore.setColor(key,next,label);},msg,(typeof t==='function'?t('已撤回，「{a}」的配色复原',{a:label}):'已撤回，「'+label+'」的配色复原'));
}
function _tmRename(key,label){
if(typeof promptDlg!=='function'){
TagStore.rename(key,label);
return;
}
promptDlg({
title:'重命名标签',
msg:'改名会同步修改所有用到它的笔记',
value:label,
placeholder:'标签名称',
ok:'重命名'
}).then(function(v){
if(v==null||v===label)return;
var nv=TagStore.label(v);
if(!nv)return;
/* 改成已有的标签名等于合并:这一步必须说清楚,
   否则用户会以为只是换了个写法,实际两个标签的笔记被并到一起 */
var nk=TagStore.key(v);
var exist=(nk!==key)?_tmTagByKey(nk):null;
if(exist){
confirmDlg({
title:'标签已存在',
msg:(typeof t==='function'?t('「{a}」已经有了，重命名会把两个标签合并成一个，影响 {n} 篇笔记。',{a:exist.label,n:(_tmCountHits(key)+_tmCountHits(nk))}):'「'+exist.label+'」已经有了，重命名会把两个标签合并成一个，影响 '+(_tmCountHits(key)+_tmCountHits(nk))+' 篇笔记。'),
ok:(typeof t==='function'?t('合并成「')+exist.label+'」':(typeof t==='function'?t('合并成「{a}」',{a:exist.label}):'合并成「'+exist.label+'」'))
}).then(function(ok){
if(!ok)return;
_tmUndoable(function(){TagStore.merge([key],exist.label);},
(typeof t==='function'?t('已并入「{a}」',{a:exist.label}):'已并入「'+exist.label+'」'),(typeof t==='function'?t('已撤回，「{a}」恢复为独立标签',{a:label}):'已撤回，「'+label+'」恢复为独立标签'));
});
return;
}
_tmUndoable(function(){return TagStore.rename(key,v);},
function(hits){return hits>0?((typeof t==='function'?t('已重命名为「{a}」，影响 {n} 篇',{a:nv,n:hits}):'已重命名为「'+nv+'」，影响 '+hits+' 篇')):((typeof t==='function'?t('已重命名为「{a}」',{a:nv}):'已重命名为「'+nv+'」'));},
(typeof t==='function'?t('已撤回，标签名恢复为「{a}」',{a:label}):'已撤回，标签名恢复为「'+label+'」'));
});
}
function _tmTogglePin(key,label){
var t=_tmTagByKey(key);
var next=!(t&&t.pinned);
var msg=next?((typeof t==='function'?t('已将「{a}」固定到顶部',{a:label}):'已将「'+label+'」固定到顶部')):((typeof t==='function'?t('已取消固定「{a}」',{a:label}):'已取消固定「'+label+'」'));
_tmUndoable(function(){TagStore.setPinned(key,next,label);},msg,next?(typeof t==='function'?t('已撤回，「{a}」不再固定',{a:label}):'已撤回，「'+label+'」不再固定'):(typeof t==='function'?t('已撤回，「{a}」重新固定',{a:label}):'已撤回，「'+label+'」重新固定'));
}
function _tmConfirmDelete(key,label){
var hits=_tmCountHits(key);
confirmDlg({
title:'删除标签',
msg:(typeof t==='function'?t(hits?'从 {n} 篇笔记里移除「{label}」?笔记本身不会被删除。':'「{label}」已经没有笔记在使用，确认删除？',{n:hits,label:label}):(hits?('从 '+hits+' 篇笔记里移除「'+label+'」?笔记本身不会被删除。'):('「'+label+'」已经没有笔记在使用，确认删除？'))),
ok:'删除',
danger:true
}).then(function(ok){
if(!ok)return;
_tmUndoable(function(){TagStore.remove(key);},(typeof t==='function'?t('已删除标签「{a}」',{a:label}):'已删除标签「'+label+'」'),(typeof t==='function'?t('已撤回，标签「{a}」与笔记上的标记都已恢复',{a:label}):'已撤回，标签「'+label+'」与笔记上的标记都已恢复'));
});
}
function _tmDoMerge(srcKey,srcLabel,targetKey,targetLabel){
if(srcKey===targetKey)return;
var hits=_tmCountHits(srcKey);
confirmDlg({
title:'合并标签',
msg:(typeof t==='function'?t('把「{a}」并入「{b}」?影响 {n} 篇笔记，同名标签会自动去重。',{a:srcLabel,b:targetLabel,n:hits}):'把「'+srcLabel+'」并入「'+targetLabel+'」?影响 '+hits+' 篇笔记，同名标签会自动去重。'),
ok:'合并'
}).then(function(ok){
if(!ok)return;
_tmUndoable(function(){TagStore.merge([srcKey],targetLabel);},
'已并入「'+targetLabel+'」',(typeof t==='function'?t('已撤回，「{a}」已从「{b}」里拆回来',{a:srcLabel,b:targetLabel}):'已撤回，「'+srcLabel+'」已从「'+targetLabel+'」里拆回来'));
});
}
function _tmClean(){
var snap=null;
try{snap=(typeof TagStore==='object'&&TagStore&&TagStore.snapshot)?TagStore.snapshot():null;}catch(e){snap=null;}
var removed=TagStore.cleanUnused();
renderAll();
if(!removed){if(typeof toast==='function')toast('没有可清理的标签');return;}
if(snap&&typeof TagStore.restore==='function'&&typeof toastAct==='function'){
toastAct((typeof t==='function'?t('已清理 {n} 个未使用标签',{n:removed}):'已清理 '+removed+' 个未使用标签'),'撤回',function(){
TagStore.restore(snap);
if(typeof toast==='function')toast('已撤回，被清理的标签已恢复');
});
}else if(typeof toast==='function')toast((typeof t==='function'?t('已清理 {n} 个未使用标签',{n:removed}):'已清理 '+removed+' 个未使用标签'));
}
/* @endregion */

/* @region 标签区排序与搜索 */
/* 排序方式记在注册表的 sort 字段里(见 tagStore.js 的 tagSortModeGet/Set),
   改完立刻重排侧栏;菜单项右侧的勾靠 is-on 类,
   每次打开菜单时同步一次,避免把上一次的选中态留在菜单上 */
function _tmSyncSortMenu(){
var mode=(typeof TagStore==='object'&&TagStore&&TagStore.sortMode)?TagStore.sortMode():'count';
var ctx=document.getElementById('railCtx');
if(!ctx)return;
var items=ctx.querySelectorAll('[data-rail-ca^="tagSort"]');
for(var i=0;i<items.length;i++){
var on=(items[i].dataset.railCa==='tagSortCount')===(mode==='count');
items[i].classList.toggle('is-on',on);
}
}
function _tmSetSort(mode){
var changed=false;
if(typeof TagStore==='object'&&TagStore&&TagStore.setSortMode)changed=TagStore.setSortMode(mode);
_tmSyncSortMenu();
/* 排序变了侧栏就得重排,统一走 renderAll;
   已经是这个顺序时也照跑一次(幂等,代价只是重排 DOM),文案改说"已经在这了" */
if(typeof renderAll==='function')renderAll();
if(typeof toast==='function')toast(changed?(mode==='name'?'标签已按名称排序':'标签已按笔记数排序'):(mode==='name'?'已经是按名称排序':'已经是按笔记数排序'));
}
/* 侧栏标签搜索:输入即过滤,规则只有一份。
   render.js 的 renderRail 调 tagManagerRailFilter 取过滤结果,
   那边只管画,不重复实现匹配 —— 两处各写一套必然有一处先改错 */
var _tmSearch='';
function _tmSearchBox(){return document.getElementById('railTagSearch');}
function _tmOpenTagSearch(){
var box=_tmSearchBox();
if(!box)return;
box.hidden=false;
var inp=document.getElementById('railTagSearchInput');
if(inp){
inp.value=_tmSearch;
try{inp.focus();}catch(e){}
if(inp.select)inp.select();
}
}
function _tmCloseTagSearch(){
var box=_tmSearchBox();
var had=!!_tmSearch;
_tmSearch='';
var inp=document.getElementById('railTagSearchInput');
if(inp)inp.value='';
if(box)box.hidden=true;
if(typeof renderRail==='function')renderRail();
/* 本来就是空搜索时点 × 只是收起面板,不必再补一句"已退出" */
if(had&&typeof toast==='function')toast('已退出标签搜索');
}
function tagManagerRailFilter(list){
if(!_tmSearch)return list;
var q=_tmSearch.toLowerCase();
return (Array.isArray(list)?list:[]).filter(function(t){return String(t&&t.label||'').toLowerCase().indexOf(q)>=0;});
}
function tagManagerSearching(){return !!_tmSearch;}
/* 搜索行的输入与关闭:元素由 skeleton 静态注入,
   用 document 级委托绑定,谁也不依赖谁的脚本执行顺序 */
document.addEventListener('input',function(e){
var el=e.target;
if(!el||el.id!=='railTagSearchInput')return;
_tmSearch=String(el.value||'').trim();
if(typeof renderRail==='function')renderRail();
});
document.addEventListener('keydown',function(e){
var el=e.target;
if(!el||el.id!=='railTagSearchInput')return;
if(e.key==='Escape'||e.keyCode===27){e.stopPropagation();_tmCloseTagSearch();}
});
document.addEventListener('click',function(e){
if(e.target&&e.target.closest&&e.target.closest('#railTagSearchClose'))_tmCloseTagSearch();
});
window.tagManagerRailFilter=tagManagerRailFilter;
window.tagManagerSearching=tagManagerSearching;
window.openTagListMenu=openTagListMenu;
/* @endregion */

/* @region 侧栏新建标签（对话框） */
/* 直接在标签侧栏建一个空标签,不必先打开某篇笔记。
   入口按钮 #railTagNewBtn 由 skeleton.js 静态注入在 #tagList 之外,
   这里用 document 级委托接管(元素早于本脚本存在,不依赖加载顺序)。
   输入改用全局 promptDlg:它是应用唯一的单行输入对话框,
   自带安全区留白、软键盘避让、Enter 提交/Esc 取消,
   比在侧栏里塞一个内联输入框更不容易被键盘盖住。
   校验口径复用 TagStore.create(normalizeTag+小写判重),与编辑器 commitTagDraft 一致。 */
function _tmScrollToTag(label){
var tl=document.getElementById('tagList');
if(!tl)return;
/* 用 dataset.tag 精确比较,不拼 CSS 选择器
   (标签名可能含引号/特殊字符,拼选择器会被转义问题坑到) */
var items=tl.querySelectorAll('.tag-item');
for(var i=0;i<items.length;i++){
if(items[i].dataset.tag===label){
try{items[i].scrollIntoView({block:'nearest'});}catch(e){}
return;
}
}
}
/* 真正落库:raw 是用户在对话框里输入的原始文本 */
function _tmCreate(raw){
if(typeof TagStore!=='object'||!TagStore||typeof TagStore.create!=='function')return false;
/* 先自己判一次重:重名不该弹"撤回",直接把用户带到已存在那条 */
var probe=TagStore.label(raw),pk=TagStore.key(probe);
var cur=TagStore.rail();
for(var i=0;i<cur.length;i++){
if(cur[i].key===pk){
if(typeof toast==='function')toast('标签已存在');
/* 搜索态下过滤会把已有标签藏起来,定位前先退出搜索 */
if(typeof tagManagerSearching==='function'&&tagManagerSearching())_tmCloseTagSearch();
setTimeout(function(){_tmScrollToTag(cur[i].label);},0);
return false;
}
}
var done=false;
_tmUndoable(function(){
var r=TagStore.create(raw);
done=!!(r&&r.ok);
return r;
},function(r){
return (r&&r.ok)?((typeof t==='function'?t('已创建标签「{a}」',{a:r.label}):'已创建标签「'+r.label+'」')):((r&&r.msg)||'创建失败');
},'已撤销创建');
if(!done)return false;
if(typeof tagManagerSearching==='function'&&tagManagerSearching())_tmCloseTagSearch();
var lb=TagStore.label(raw);
setTimeout(function(){_tmScrollToTag(lb);},0);
return true;
}
function _tmAddOpen(){
if(typeof promptDlg!=='function')return;
promptDlg({title:'新建标签',msg:'',value:'',placeholder:'标签名',ok:'创建'}).then(function(v){
if(v===null)return;                       /* 取消/点遮罩 */
var raw=String(v||'').trim();
if(!raw)return;                           /* 空输入等同取消 */
_tmCreate(raw);
});
}
document.addEventListener('click',function(e){
if(!e.target||!e.target.closest)return;
if(e.target.closest('#railTagNewBtn')){e.preventDefault();_tmAddOpen();}
});
/* @endregion */

/* @region 标签多选动作栏 */
/* 标签多选与笔记多选共用同一条 .selbar(按钮在 skeleton.js 的 .sel-group.sel-tag 里),
   这里只做三件事:切组合方式、清空筛选、复用 #selCancel 退出。
   #selCancel 上已有 notes.js 的"退出笔记多选"(冒泡阶段),所以本委托用
   capture 阶段:只有当前确实是标签多选(body.tag-multi)才截住并退出,
   否则原样放行——无论如何都不能把笔记多选的退出抢走 */
function _tmTagModeToggle(){
if(!filter||filter.type!=='tag')return;
filter.tagsMode=(_filterTagsMode()==='or'?'and':'or');
_boardAnimate=true;
renderAll();
if(typeof toast==='function')toast(filter.tagsMode==='or'
?'组合方式改为「或」:命中任一标签即可'
:'组合方式改为「且」:需同时具备全部标签');
}
/* 清空筛选 = 回到全部笔记。走 navigation.js 的 exitTagMulti,
   不在这里再复制一份"退出多选"的实现 */
function _tmTagFilterClear(){
if(typeof exitTagMulti==='function')return exitTagMulti();
if(!filter||(filter.type!=='tag'&&!filter.multi))return false;
filter={type:'all',tag:null,tags:[],tagsMode:'and'};
_boardAnimate=true;
renderAll();
return true;
}
document.addEventListener('click',function(e){
var el=e.target;
if(!el||!el.closest)return;
if(el.closest('#selTagMode')){
e.preventDefault();
if(!document.body.classList.contains('tag-multi'))return;
_tmTagModeToggle();
return;
}
if(el.closest('#selTagClear')){
e.preventDefault();
if(_tmTagFilterClear()&&typeof toast==='function')toast('已清空标签筛选');
return;
}
if(el.closest('#selCancel')){
/* 不是标签多选态:别拦,交回笔记多选自己的监听。
   笔记多选进行中(body.selecting)时动作栏归笔记多选(它的按钮是上位操作),
   这里也必须放行,否则点一次 × 会先退出标签多选而不是笔记多选 */
if(!document.body.classList.contains('tag-multi'))return;
if(document.body.classList.contains('selecting'))return;
e.preventDefault();
e.stopPropagation();
_tmTagFilterClear();
}
},true);
/* @endregion */

/* @region 菜单事件与长按入口 */
/* 菜单项分发:与 navigation.js 的 railCtx 委托并列存在,
   那边只处理空回收站/一键已读,这边只处理 tag*,
   两边的 data-rail-ca 取值没有交集,互不干扰 */
(function(){
var ctx=document.getElementById('railCtx');
if(!ctx)return;
ctx.addEventListener('click',function(e){
var btn=e.target.closest('[data-rail-ca]');
if(!btn)return;
var act=btn.dataset.railCa;
if(!/^tag/.test(act))return;
var key=_tmCtxKey;
var t=key?_tmTagByKey(key):null;
if(act==='tagClean'){_tmClean();return;}
/* 列表级动作(排序/搜索)不依赖目标标签,必须在 if(!t) 之前处理:
   taglist 模式下 _tmCtxKey 恒为 null,放后面会被直接 return 掉 */
if(act==='tagSortCount'){_tmSetSort('count');return;}
if(act==='tagSortName'){_tmSetSort('name');return;}
if(act==='tagSearch'){_tmOpenTagSearch();return;}
if(!t)return;
if(act==='tagRename'){_tmRename(t.key,t.label);return;}
if(act==='tagColor'){_tmCycleColor(t.key,t.label);return;}
if(act==='tagPin'){_tmTogglePin(t.key,t.label);return;}
if(act==='tagDel'){_tmConfirmDelete(t.key,t.label);return;}
if(act==='tagMerge'){
_tmMergeSrc=t.key;
if(typeof renderAll==='function')renderAll();
if(typeof toast==='function')toast((typeof t==='function'?t('点另一个标签，把「{a}」并过去',{a:t.label}):'点另一个标签，把「'+t.label+'」并过去'));
return;
}
if(act==='tagFilter'){
if(typeof addTagToFilter==='function')addTagToFilter(t.label);
return;
}
});
})();
/* 合并模式的第二段:此时点任意标签 = 选目标标签,
   优先级高于"切换筛选",否则用户点了目标却跳去筛选视图 */
function tagManagerConsumeTagClick(label){
if(!_tmMergeSrc)return false;
var srcKey=_tmMergeSrc;
/* 点回源标签自己 = 取消合并:用户最常见的"我不想合并了"操作,
   不需要再跑到菜单里找撤销 */
if(TagStore.key(label)===srcKey){_tmCancelMerge();return true;}
var t=_tmTagByKey(srcKey);
_tmMergeSrc=null;
_tmDoMerge(srcKey,t?t.label:srcKey,TagStore.key(label),label);
return true;
}
/* 退出合并态。silent=true 用于"改主意去长按别的标签"这种隐式退出,
   不弹提示也不打扰;显式取消才回一句 */
function _tmCancelMerge(silent){
if(!_tmMergeSrc)return false;
_tmMergeSrc=null;
if(typeof renderAll==='function')renderAll();
if(!silent&&typeof toast==='function')toast('已取消合并');
return true;
}
function tagManagerMerging(){return !!_tmMergeSrc;}
function tagManagerMergeSrc(){return _tmMergeSrc;}
/* 齿轮按钮:标签区整体动作;兜底在 TagStore 未加载时静默 */
document.addEventListener('click',function(e){
if(e.target.closest&&e.target.closest('#tagManageBtn')){
e.preventDefault();
if(typeof TagStore==='object'&&TagStore)openTagListMenu(e.target.closest('#tagManageBtn'));
}
});
window.openTagMenu=openTagMenu;
window.tagManagerConsumeTagClick=tagManagerConsumeTagClick;
window.tagManagerMerging=tagManagerMerging;
window.tagManagerMergeSrc=tagManagerMergeSrc;
/* Esc 退出合并:键盘用户不该被"必须点某个标签"困住 */
document.addEventListener('keydown',function(e){
if((e.key==='Escape'||e.keyCode===27)&&_tmMergeSrc){_tmCancelMerge();}
});
/* @endregion */
