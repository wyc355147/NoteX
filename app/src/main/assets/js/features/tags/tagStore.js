/*
* @file       js/features/tags/tagStore.js
* @description 标签注册表：新建、重命名、合并、固定与配色
* @version     1.4.0
*/
'use strict';
/* 云记 𝗫 (Yunji) · 白云工作室-BaiyunStudio */
/* @region 标签注册表读写 */
/* 标签的"实体化"登记表。
   标签本身仍存在每篇笔记的 tags 数组里,那才是唯一事实来源;
   注册表只补三样笔记里不适合逐篇存放的东西:显示写法(大小写)、颜色、是否固定。
   它可丢:丢了只丢配色与固定状态,标签不会消失,所以不做加密也不进备份白名单。
   存 localStorage 而不是 IDB,是因为这里全是小对象、需要同步读写;
   标签文字本来就在笔记里明文存在,单独加密收益为零。
   两个空间各存一份(键名加 .privacy 后缀):隐私页能用全部标签功能,
   但隐私标签的显示名与配色不会落到主系统的配置里。 */
function _tagMetaKey(){
return (typeof window!=='undefined'&&window.__PRIVACY_MODE__)?'tagMeta.privacy':'tagMeta';
}
function _tagMetaBlank(){return {v:1,sort:'count',tags:{}};}
function _tagMeta(){
var m=null;
try{m=store.get(_tagMetaKey(),null);}catch(e){m=null;}
if(!m||typeof m!=='object'||m.v!==1||!m.tags||typeof m.tags!=='object')m=_tagMetaBlank();
return m;
}
function _tagMetaSave(m){
try{store.set(_tagMetaKey(),m);}catch(e){}
}
/* 标签的"身份"一律用小写:同一个标签不该被大小写撕成两条 */
function tagKey(raw){
var s=typeof normalizeTag==='function'?normalizeTag(raw):String(raw==null?'':raw);
return s.toLowerCase();
}
function _tagLabel(raw){
return typeof normalizeTag==='function'?normalizeTag(raw):String(raw==null?'':raw).trim();
}
/* @endregion */

/* @region 标签列表与排序 */
/* 收集当前库里的标签:计数来自笔记,显示写法/颜色/固定/次序来自注册表。
   注册表里 count=0 的项也返回(管理面板要能看到并清理),
   但用 orphan 标记,侧栏渲染时跳过 */
function tagAllList(){
var m=_tagMeta();
var counts=typeof tagStats==='function'?tagStats():[];
var out=[];
var seen={};
var dirty=false;
counts.forEach(function(pair){
if(!pair)return;
var label=pair[0];
var k=tagKey(label);
if(!k||seen[k])return;
seen[k]=1;
var it=m.tags[k]||null;
/* 懒登记:笔记里出现过一次的标签就写进注册表。
   否则标签只活在笔记的 tags 数组里,最后一句用到它的笔记一删(或搬进隐私系统),
   侧栏上这个标签就"凭空消失",用户会以为自己建的标签被系统删了。
   登记之后 count 归 0 也仍然列出,只有主动删除标签或"清理未使用"才会移除 */
if(!it){it={label:_tagLabel(label)};m.tags[k]=it;dirty=true;}
out.push({
key:k,
label:(it&&it.label)||_tagLabel(label),
count:pair[1]||0,
color:(it&&it.color)||'',
pinned:!!(it&&it.pinned),
order:(it&&it.order)||0
});
});
Object.keys(m.tags).forEach(function(k){
if(seen[k])return;
var it=m.tags[k]||{};
out.push({
key:k,
label:it.label||k,
count:0,
color:it.color||'',
pinned:!!it.pinned,
order:it.order||0,
orphan:true
});
});
if(dirty)_tagMetaSave(m);
return tagSortList(out,m.sort==='name'?'name':'count');
}
/* 排序模式记在注册表根上:count=按使用次数(默认),name=按名称。
   只影响显示顺序,不改任何笔记与标签数据,所以不进备份、丢了也无害 */
function tagSortModeGet(){
var m=_tagMeta();
return m.sort==='name'?'name':'count';
}
function tagSortModeSet(mode){
var next=mode==='name'?'name':'count';
if(tagSortModeGet()===next)return false;
var m=_tagMeta();
m.sort=next;
_tagMetaSave(m);
return true;
}
/* 排序:固定的永远在最前(用户显式固定的意图压过一切)→ 再按当前排序模式。
   count 模式保留手动顺序(order)与计数,order 全为 0 时自然退化为计数排序;
   name 模式只按名称,免得"手动顺序"把名称排得看不出规律 */
function tagSortList(list,mode){
var byName=(mode||tagSortModeGet())==='name';
return list.slice().sort(function(a,b){
if(a.pinned!==b.pinned)return a.pinned?-1:1;
if(byName)return String(a.label).localeCompare(String(b.label),'zh-Hans-CN');
if(a.order!==b.order)return a.order-b.order;
if(a.count!==b.count)return b.count-a.count;
return String(a.label).localeCompare(String(b.label),'zh-Hans-CN');
});
}
/* 侧栏用的列表:注册表里存在的标签一律显示。
   此前这里过滤掉 count===0 与 orphan,于是删掉/改掉"最后一篇用到它的笔记"
   之后标签就从侧栏消失,用户的第一反应是"我的标签被删了";
   现在空标签留在侧栏并显示 0,只有用户手动删除或显式「清理未使用标签」
   才会真正消失。笔记里新出现的标签仍由 tagAllList 合并 tagStats 自动入表,
   所以"新标签自动出现"这条原有能力不受影响。 */
function tagRailList(){
return tagAllList();
}
/* @endregion */

/* @region 标签改写：新建、改名、合并、删除 */
/* 直接新建一个标签(不依附任何笔记)。
   标签的"实体"仍只存在笔记的 tags 数组里,注册表只是显示/配色/固定/次序的补充;
   但 tagAllList 的 orphan 分支会把注册表里有、笔记里没引用的项以 count=0 列出,
   tagRailList 又不再过滤空标签,所以"先建空标签、后打标"这条顺序是成立的。
   order 取现有最大值+1:手排过的表里 order 已被压实成 1..N,新建项给 0 会霸占首位,
   从侧栏底部入口建的标签理应落在末尾。
   返回 {ok,msg,key,label} 供调用方统一 toast,与 addNoteColor 同范式。
   注意:tagCleanUnused() 会清掉无笔记引用的项,新建的空标签在其列。 */
function tagCreate(raw){
var label=_tagLabel(raw);
if(!label)return {ok:false,msg:'先输入标签名'};
var k=tagKey(label);
if(!k)return {ok:false,msg:'先输入标签名'};
/* 两条判重都要查:笔记里出现过但还没懒登记的(靠 tagStats),
   以及注册表里已有的 orphan 空标签(靠 m.tags) */
if(typeof tagStats==='function'){
var counts=tagStats();
for(var i=0;i<counts.length;i++){
if(tagKey(counts[i][0])===k)return {ok:false,msg:'标签已存在',key:k,label:_tagLabel(counts[i][0])};
}
}
var m=_tagMeta();
if(m.tags[k])return {ok:false,msg:'标签已存在',key:k,label:m.tags[k].label||label};
var maxO=0;
Object.keys(m.tags).forEach(function(x){
var o=(m.tags[x]&&m.tags[x].order)||0;
if(o>maxO)maxO=o;
});
m.tags[k]={label:label,color:'',pinned:false,order:maxO+1};
_tagMetaSave(m);
return {ok:true,key:k,label:label};
}
/* 把某个标签从所有笔记里移除,必要时同时写入新写法。
   返回受影响篇数,供调用方给出"影响 N 篇"的反馈。
   只改 tags 数组,不动笔记其它字段;回收站里的笔记同样处理,
   否则回收站里会残留一个看不见的旧标签,清理与统计口径对不上 */
function tagReplaceInNotes(oldKey,newLabel){
if(!oldKey)return 0;
var label=_tagLabel(newLabel);
var nk=label?tagKey(label):'';
var hits=0;
notes.forEach(function(n){
if(!Array.isArray(n.tags))return;
var changed=false;
var out=[];
var has={};
n.tags.forEach(function(t){
if(tagKey(t)===oldKey){
changed=true;
if(nk&&!has[nk]){out.push(label);has[nk]=1;}
return;
}
var k=tagKey(t);
if(k&&!has[k]){out.push(t);has[k]=1;}
});
if(!changed)return;
n.tags=out;
n.updatedAt=Date.now();
hits++;
});
return hits;
}
/* 改显示名(含仅改大小写) */
function tagRename(oldKey,newLabel){
var label=_tagLabel(newLabel);
if(!oldKey||!label)return 0;
var m=_tagMeta();
var old=m.tags[oldKey]||{};
var nk=tagKey(label);
var hits=tagReplaceInNotes(oldKey,label);
/* 注册表迁移:旧键的属性带到新键;新键已存在时保留它自己的颜色与固定态 */
delete m.tags[oldKey];
if(!m.tags[nk])m.tags[nk]={label:label,color:old.color||'',pinned:!!old.pinned,order:old.order||0};
m.tags[nk].label=label;
_tagMetaSave(m);
if(hits>0){persist();renderAll();}
return hits;
}
/* 合并:把 srcKeys 全部并入 targetLabel。逐篇去重,不会出现同名两条 */
function tagMerge(srcKeys,targetLabel){
var label=_tagLabel(targetLabel);
if(!label||!Array.isArray(srcKeys)||!srcKeys.length)return 0;
var m=_tagMeta();
var hits=0;
srcKeys.forEach(function(k){
if(!k||k===tagKey(label))return;
hits+=tagReplaceInNotes(k,label);
var src=m.tags[k];
if(src&&!m.tags[tagKey(label)])m.tags[tagKey(label)]={label:label,color:src.color||'',pinned:!!src.pinned,order:src.order||0};
delete m.tags[k];
});
var tgt=m.tags[tagKey(label)];
if(tgt)tgt.label=label;
_tagMetaSave(m);
if(hits>0){persist();renderAll();}
return hits;
}
/* 删除标签本身:只从笔记里摘掉这个标签,笔记一条都不删 */
function tagDelete(key){
if(!key)return 0;
var m=_tagMeta();
var hits=tagReplaceInNotes(key,'');
delete m.tags[key];
_tagMetaSave(m);
if(hits>0){persist();renderAll();}
return hits;
}
/* 清理注册表里已经没有任何笔记引用的项 */
function tagCleanUnused(){
var m=_tagMeta();
var live={};
if(typeof tagStats==='function'){
tagStats().forEach(function(pair){var k=tagKey(pair[0]);if(k)live[k]=1;});
}
var removed=0;
Object.keys(m.tags).forEach(function(k){
if(live[k])return;
delete m.tags[k];removed++;
});
if(removed)_tagMetaSave(m);
return removed;
}
/* @endregion */

/* @region 标签属性：固定、配色、次序 */
function _tagMetaItem(m,key,label){
var it=m.tags[key];
if(!it){
it={label:label||key,color:'',pinned:false,order:0};
m.tags[key]=it;
}
return it;
}
function tagSetPinned(key,on,label){
if(!key)return false;
var m=_tagMeta();
var it=_tagMetaItem(m,key,label);
it.pinned=!!on;
_tagMetaSave(m);
return true;
}
function tagSetColor(key,color,label){
if(!key)return false;
var m=_tagMeta();
var it=_tagMetaItem(m,key,label);
it.color=String(color||'');
_tagMetaSave(m);
return true;
}
/* 上移/下移:在当前排序里的相邻项之间交换 order。
   首次调整时把整表的 order 按当前显示顺序压实,避免所有项都是 0 而换不动 */
function tagMove(key,dir){
if(!key)return false;
var list=tagRailList();
if(list.length<2)return false;
var i=-1;
for(var j=0;j<list.length;j++){if(list[j].key===key){i=j;break;}}
if(i<0)return false;
var target=i+(dir<0?-1:1);
if(target<0||target>=list.length)return false;
var m=_tagMeta();
m.sort='count';
list.forEach(function(t,k){_tagMetaItem(m,t.key,t.label).order=k+1;});
var a=m.tags[list[i].key];
var b=m.tags[list[target].key];
if(a&&b){var tmp=a.order;a.order=b.order;b.order=tmp;}
_tagMetaSave(m);
return true;
}
/* @endregion */

/* @region 标签撤回快照 */
/* 标签动作会同时改两处:笔记里的 tags 数组,以及注册表 tagMeta。
   撤回必须两处一起回滚,否则会出现"名字改回来了但笔记还挂着新名字"
   或"笔记回滚了但注册表留下一个没人用的空标签"这类半吊子状态。
   快照取整张注册表 + 每篇笔记的 tags 副本:注册表只有几十条,
   整表回滚与逐条回滚等价,代码却少一半。
   按 id 回写笔记,快照之后新建的笔记不在名单里,不会被误伤;
   updatedAt 不参与回滚——它只负责"最近修改"的展示,撤回标签
   不该让笔记的时间也倒退。 */
function tagUndoSnapshot(){
var bag={};
notes.forEach(function(n){
if(n&&n.id&&Array.isArray(n.tags))bag[n.id]=n.tags.slice();
});
return {meta:_tagMeta(),notes:bag};
}
function tagUndoRestore(snap){
if(!snap||!snap.meta)return false;
var m=null;
try{m=JSON.parse(JSON.stringify(snap.meta));}catch(e){m=null;}
_tagMetaSave(m||_tagMetaBlank());
var bag=snap.notes||{};
notes.forEach(function(n){
if(!n||!n.id)return;
if(!Object.prototype.hasOwnProperty.call(bag,n.id))return;
n.tags=Array.isArray(bag[n.id])?bag[n.id].slice():[];
});
if(typeof persist==='function')persist();
if(typeof renderAll==='function')renderAll();
return true;
}
/* @endregion */

window.TagStore={
list:tagAllList,
rail:tagRailList,
key:tagKey,
label:_tagLabel,
create:tagCreate,
rename:tagRename,
merge:tagMerge,
remove:tagDelete,
cleanUnused:tagCleanUnused,
setPinned:tagSetPinned,
setColor:tagSetColor,
move:tagMove,
sortMode:tagSortModeGet,
setSortMode:tagSortModeSet,
snapshot:tagUndoSnapshot,
restore:tagUndoRestore
};
