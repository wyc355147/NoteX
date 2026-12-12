/*
* @file       js/engine/render.js
* @description 格式化函数、数据筛选、FLIP 动画工具、面板渲染与存储分流
* @version     1.8.7
*/
'use strict';
/* @region 格式化函数 */
function rel(ts){
const d=Date.now()-ts,m=6e4,h=36e5,day=864e5;
const L=(typeof i18nLang==='function')?i18nLang():'zh-CN';
const n=function(k){return typeof t==='function'?t(k):k;};
if(d<m)return n('刚刚');
if(d<h)return Math.floor(d/m)+' '+n('分钟前');
if(d<day)return Math.floor(d/h)+' '+n('小时前');
if(d<2*day)return n('昨天');
if(d<7*day)return Math.floor(d/day)+' '+n('天前');
/* 月日交给 Intl:中文/繁体"12月12日"、英文"Dec 12"、俄文"12 дек."、日文"12月12日" */
try{return new Intl.DateTimeFormat(L==='en'?'en-US':L,{month:'short',day:'numeric'}).format(new Date(ts));}
catch(e){const t=new Date(ts);return (t.getMonth()+1)+'/'+t.getDate();}
}
function fmtFull(ts){const d=new Date(ts);return `${d.getFullYear()}/${pad(d.getMonth()+1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;}
/* excerpt:摘要提取。
   性能优化(超大文本场景):
   原实现对全文执行 5 层正则替换,复杂度 O(n),超大文本(如数亿字符)下单次调用耗时显著;
   卡片渲染每次 renderBoard 对每篇笔记调用一次,是关闭编辑器的核心耗时来源之一。
   优化策略:由于最终只取前 160 字符,可对前缀窗口处理以降低复杂度;
   窗口截断需保证与原实现完全等价——关键风险在于未闭合的 ``` 代码块:
   若窗口内 ``` 计数为奇数,说明代码块跨越窗口边界,截断会改变正则行为;
   因此仅当窗口内 ``` 成对出现时截断,否则回退全量处理(用户笔记以超大代码块开头的极端场景)。
   等价性论证:
   - 前 160 有效字符所需的原文前缀通常远小于 20000 字符(即使 markdown 语法密集);
   - 窗口 20000 字符对正常摘要场景充分覆盖;
   - ``` 成对性检测保证代码块截断不影响后续正则的匹配结果。 */
const _EXCERPT_WINDOW=20000;
function excerpt(s){
s=String(s);
if(s.length>_EXCERPT_WINDOW){
var head=s.slice(0,_EXCERPT_WINDOW);
if((head.match(/```/g)||[]).length%2===0){
s=head;
}
}
return s.replace(/```[\s\S]*?```/g,' ').replace(/\[([^\]]*)\]\([^)]*\)/g,'$1')
.replace(/\[([^\]]*)\]\{[^}]*\}/g,'$1')
.replace(/[#>*`\-\[\]()|=~!{}]/g,'').replace(/\s+/g,' ').trim().slice(0,160);
}
function tagColor(t){let h=0;for(const c of t)h=(h*31+c.charCodeAt(0))%997;return PALETTE[h%PALETTE.length];}
function tagStats(){
const m=new Map();
/* tags 可能被导入的旧备份写成 undefined,裸访问会让整个看板渲染失败:
   过滤 n.tags 存在且是数组,条目也用 String 兜底 */
notes.filter(n=>!n.trashed).forEach(n=>{
if(!Array.isArray(n.tags))return;
n.tags.forEach(t=>{if(t==null||t==='')return;const k=String(t);m.set(k,(m.get(k)||0)+1);});
});
return [...m.entries()].sort((a,b)=>b[1]-a[1]);
}
const find=id=>notes.find(n=>n.id===id);
/* 排序项文案表:排序下拉(#sortTxt 与 .mo 选项)、setSort、回收站退场回退、
   自动分类逻辑共用一份,避免同一套文案分散在多文件后逐渐失同步 */
const SORT_LABELS={updated:'最近更新',created:'最新创建',title:'标题排序',deleted:'按删除时间',expire:'按临期时间'};
/* 回收站日期分栏标题:今天/昨天/M 月 D 日,跨年补年份
   (去年同日与今年同日若混成同一组,用户会误判"这批怎么删了这么久") */
function trashDayLabel(ts){
const d=new Date(ts||0),now=new Date();
const today=new Date(now.getFullYear(),now.getMonth(),now.getDate()).getTime();
const that=new Date(d.getFullYear(),d.getMonth(),d.getDate()).getTime();
const diff=Math.round((today-that)/864e5);
if(diff===0)return t('今天');
if(diff===1)return t('昨天');
/* 月日格式交给 Intl:中文"12月12日"、英文"Dec 12"、俄文"12 дек."自动分派 */
try{
if(typeof i18nLocaleTag==='function'){
const sameYear=d.getFullYear()===now.getFullYear();
return new Intl.DateTimeFormat(i18nLocaleTag(),sameYear?{month:'short',day:'numeric'}:{year:'numeric',month:'short',day:'numeric'}).format(d);
}
}catch(e){}
var L=(typeof i18nLang==='function')?i18nLang():'zh-CN';var md;try{md=new Intl.DateTimeFormat(L==='en'?'en-US':L,{month:'short',day:'numeric'}).format(d);}catch(e){md=(d.getMonth()+1)+'/'+d.getDate();}
return d.getFullYear()===now.getFullYear()?md:(function(L){try{return new Intl.DateTimeFormat(L==='en'?'en-US':L,{year:'numeric',month:'short',day:'numeric'}).format(d);}catch(e){return d.getFullYear()+'年'+md;}})((typeof i18nLang==='function')?i18nLang():'zh-CN');
}
/* @endregion */
/* @region 数据筛选与持久化 */
/* persist 依据运行环境切换数据源:
   - 隐私模式:写 privacyDB(独立加密键 privateNotes),
     不使用 localStorage 应急副本,防止隐私数据经主系统的明文缓存通道泄漏;
     隐私数据的最终加密由 privacyDB 内部完成,主密钥与主系统不同;
   - 主模式:写 notesDB(与历史版本完全一致),保留 localStorage 应急副本
     作为 IndexedDB 失败时的兜底通道;
   dataRevision 的语义为"笔记数据版本号",隐私模式下独立递增,
   不影响主系统的 stats 字数缓存,反之亦然(两者页面独立运行) */
let dataRevision=0;
function persist(){
dataRevision++;
if(window.__PRIVACY_MODE__&&typeof privacyDB==='object'){
privacyDB.save(notes).catch(function(){});
return;
}
/* kvDB.save 失败时 resolve(false) 而不是 reject,
   因此必须检查返回值:否则 IDB 与 localStorage 双失败时改动一笔没落盘,
   界面上却看不出任何异常 */
var wp=notesDB.save(notes);
if(wp&&typeof wp.then==='function'){
wp.then(function(ok){
if(ok===false&&!window.__persistWarned){
window.__persistWarned=true;
if(typeof toast==='function')toast('本地存储写入失败，本次改动可能不会保留');
}
});
}
}
/* 标签匹配一律走归一后的 key:注册表可以把"工作"改成"工作相关",
   也可能存在大小写不同的历史写法,逐字 includes 会漏掉它们 */
function _tagMatch(n,tagName){
if(!tagName||!Array.isArray(n.tags))return false;
const _ts=(typeof TagStore==='object'&&TagStore);
const want=_ts?TagStore.key(tagName):String(tagName);
for(let i=0;i<n.tags.length;i++){
const t=n.tags[i];
if(t==null)continue;
if((_ts?TagStore.key(t):String(t))===want)return true;
}
return false;
}
/* 当前生效的标签集合与组合方式:
   多选走 filter.tags,单选回落到旧的 filter.tag 字段,两者可共存 */
function _filterTags(){
if(!filter||filter.type!=='tag')return [];
if(Array.isArray(filter.tags)&&filter.tags.length)return filter.tags;
return filter.tag?[filter.tag]:[];
}
function _filterTagsMode(){return (filter&&filter.tagsMode==='or')?'or':'and';}
/* 筛选条件里已经不存在了的标签要自动摘掉:
   删掉最后一个用到「工作」的笔记之后,侧栏里这个标签就消失了,
   但顶栏标题还挂着 #工作、列表空空——用户会以为笔记被吞了。
   注册表里还有(被固定/配过色的孤儿标签)就保留,只是它不会再被选中 */
function _pruneTagFilter(){
if(!filter||filter.type!=='tag')return;
var ft=_filterTags();
if(!ft.length){
filter={type:'all',tag:null,tags:[],tagsMode:_filterTagsMode()};
return;
}
/* 判据用"侧栏里还看不看得见"而不是"注册表里还在不在":
   注册表里留着一条没有笔记的标签(配过色/固定过)时侧栏并不显示它,
   这时再保留筛选,用户就卡在一个既看不到入口、又退不出去的视图里 */
var alive={};
var _ts=(typeof TagStore==='object'&&TagStore);
if(_ts){TagStore.rail().forEach(function(t){alive[t.key]=1;});}
if(typeof tagStats==='function'){
tagStats().forEach(function(p){alive[_ts?TagStore.key(p[0]):p[0]]=1;});
}
var keep=ft.filter(function(x){return alive[_ts?TagStore.key(x):x];});
if(keep.length===ft.length)return;
if(!keep.length){
filter={type:'all',tag:null,tags:[],tagsMode:_filterTagsMode()};
return;
}
filter.tags=keep;
filter.tag=keep[0];
}
function _tagsMatch(n,tags,mode){
if(!tags||!tags.length)return true;
if(mode==='or'){
for(let i=0;i<tags.length;i++){if(_tagMatch(n,tags[i]))return true;}
return false;
}
for(let i=0;i<tags.length;i++){if(!_tagMatch(n,tags[i]))return false;}
return true;
}
function visibleNotes(){
let arr;
if(filter.type==='trash')arr=notes.filter(n=>n.trashed);
else{
arr=notes.filter(n=>!n.trashed);
if(filter.type==='pinned')arr=arr.filter(n=>n.pinned);
if(filter.type==='fav')arr=arr.filter(n=>n.fav);
if(filter.type==='tag'){const _ft=_filterTags();if(_ft.length)arr=arr.filter(n=>_tagsMatch(n,_ft,_filterTagsMode()));}
}
/* 排序口径:
   updated/created/title 是全局排序,回收站与非回收站通用;
   deleted(按删除时间)与 expire(按临期时间)是回收站专属,
   进入回收站时在下拉里出现,离开时由 renderAll 回退到 updated,避免
   普通视图带着一个看不见的排序项(下拉里那两项是隐藏的)继续生效;
   expire 取最早到期在前:保留期是全体统一的,因此等价于删除时刻正序 */
arr.sort((a,b)=>{
if(sort==='created')return b.createdAt-a.createdAt;
if(sort==='title')return (a.title||'未命名').localeCompare(b.title||'未命名','zh');
if(sort==='deleted')return (b.trashedAt||b.updatedAt||0)-(a.trashedAt||a.updatedAt||0);
if(sort==='expire')return (a.trashedAt||a.updatedAt||0)-(b.trashedAt||b.updatedAt||0);
return b.updatedAt-a.updatedAt;
});
return arr;
}
/* @endregion */
/* @region FLIP 动画工具 */
/* FLIP(First-Last-Invert-Play)列表重排动画:
   用途:board 全量重建(renderAll → renderBoard)后,为位置发生变化的
   卡片提供平滑的位置过渡,替代"瞬间跳变"的生硬视觉;
   触发场景:置顶、收藏、创建副本、删除、恢复、批量操作等所有会改变
   卡片排序或可见性的操作;
   First:记录重建前每张卡片的视口矩形,以 data-id 为键;
   Last:重建后获取每张卡片的视口矩形;
   Invert:对同 id 卡片计算位移差,用 inline transform 逆推回旧位置,
   使卡片在视觉上看起来"停在原地";
   Play:下一帧清除 inline transform 并启用 transition,
   让浏览器从旧位置平滑过渡到新位置;
   新增卡片(First 中无记录)不做 FLIP,直接以最终位置出现;
   已删除卡片(Last 中无记录)直接消失,其下方卡片通过 FLIP 平滑上移;
   时长/曲线 .35s var(--spring) 与项目卡片其它过渡语言统一,
   弹性曲线提供轻微过冲,符合 MD3 动效规范;
   与 _boardAnimate 的协同:进入时设置 _boardAnimate=false,
   使 renderBoard 走 board-static 分支不重播入场动画,
   仅由 FLIP 处理位置过渡,避免入场动画与位置动画叠加 */
function _flipUpdate(updateFn){
if(!board){updateFn();return;}
var firstMap=new Map();
var oldCards=board.querySelectorAll('.card, .mail-card');
for(var i=0;i<oldCards.length;i++){
var c=oldCards[i];
if(c.dataset.id)firstMap.set(c.dataset.id,c.getBoundingClientRect());
}
_boardAnimate=false;
updateFn();
if(!firstMap.size)return;
var anims=[];
var newCards=board.querySelectorAll('.card, .mail-card');
for(var j=0;j<newCards.length;j++){
var n=newCards[j];
var id=n.dataset.id;
if(!id)continue;
var f=firstMap.get(id);
if(!f)continue;
var l=n.getBoundingClientRect();
var dx=f.left-l.left;
var dy=f.top-l.top;
if(dx===0&&dy===0)continue;
anims.push({el:n,dx:dx,dy:dy});
}
if(!anims.length)return;
for(var k=0;k<anims.length;k++){
var a=anims[k];
a.el.style.transition='none';
a.el.style.transform='translate('+a.dx+'px,'+a.dy+'px)';
}
void board.offsetWidth;
for(var m=0;m<anims.length;m++){
var b2=anims[m];
b2.el.style.transition='transform .35s var(--spring)';
b2.el.style.transform='';
}
setTimeout(function(){
for(var p=0;p<anims.length;p++){
var q=anims[p];
q.el.style.transition='';
q.el.style.transform='';
}
},420);
}
/* @endregion */
/* @region 笔记面板渲染 */
let _boardAnimate=true;
function cardHTML(n,i){
const style=`--d:${Math.min(i,10)*26}ms${n.color?';--nc:'+n.color:''}`;
const tags=(Array.isArray(n.tags)?n.tags:[]).slice(0,2).map(t=>`<span class="ctag">#${esc(t)}</span>`).join('');
/* 回收站按临期排序时,卡片脚注从"删除于何时"换成"还剩几天":
   这一视图的用途是"先处理最快到期的",剩余天数是唯一需要一眼看到的量;
   其余情形保持原有时间文案。剩余天数 -1 表示未开启自动清空 */
let time=n.trashed?(t('删除于')+' '+rel(n.trashedAt||n.updatedAt)):rel(n.updatedAt);
if(n.trashed&&sort==='expire'){
const _left=trashDaysLeft(n);
time=_left<0?t('不会自动清空'):(_left===0?t('今天到期'):t('剩余')+' '+_left+' '+t('天'));
}
return `<article class="card ripple ${n.color?'tinted':''} ${selected.has(n.id)?'selected':''}" data-id="${n.id}" style="${style}">
<i class="ck">${CHECK}</i>
<h3 class="card-title">${esc(n.title)||t('未命名笔记')}</h3>
<p class="card-ex">${esc(excerpt(n.body))||'<span class="dim">'+t('空白笔记，点击编辑')+'</span>'}</p>
<footer class="card-foot">
<span class="cf-l"><i class="cdot" style="background:${n.color||'var(--line2)'}"></i>${n.fav?`<span class="i-fav">${ICON.star}</span>`:''}${n.pinned?`<span class="i-pin">${ICON.pin}</span>`:''}${time}</span>
<span>${tags}</span>
</footer>
</article>`;
}
const secLabel=(zh,extra='')=>`<div class="sec-label"><b>${zh}</b><i></i>${extra}</div>`;
function emptyState(title,sub,btn){
return `<div class="empty"><div class="empty-orb"></div><h2>${title}</h2><p>${sub}</p>
<button class="btn btn-accent ripple" id="emptyAction"><span data-ico="plus"></span>${btn}</button></div>`;
}
function renderBoard(){
board.dataset.view=view;
if(_boardAnimate){
board.classList.remove('board-static');
}else{
board.classList.add('board-static');
}
_boardAnimate=false;
if(filter.type==='inbox'&&typeof renderMailBoard==='function'){renderMailBoard();return;}
const list=visibleNotes();
if(filter.type!=='trash'&&notes.filter(n=>!n.trashed).length===0){
board.innerHTML=emptyState(t('还没有任何笔记'),t('写下第一篇，让想法落地。'),t('创建第一篇笔记'));fillIcons(board);return;
}
if(list.length===0){
/* 标签筛选没有结果时必须给出"清掉筛选"的出口:
   原来的通用空态只说"这里还没有内容 + 换个分类看看",没有按钮,
   用户被一个筛不出来东西的标签困住,只能自己去侧栏研究怎么取消 */
if(filter.type==='tag'){
const _ft=_filterTags();
const _e1=_ft.length>1?'没有同时带有这些标签的笔记':'这个标签下还没有笔记';
const _e2=_ft.length>1?'减少几个标签，或者清掉筛选条件。':'给它写一篇，或者换个标签看看。';
board.innerHTML='<div class="empty"><div class="empty-orb"></div><h2>'+esc(_e1)+'</h2><p>'+esc(_e2)+'</p>'+
'<button class="btn ripple" id="clearTagFilterBtn"><span data-ico="x"></span>清除标签筛选</button></div>';
fillIcons(board);
return;
}
const msg=filter.type==='trash'?'回收站是空的':'这里还没有内容';
/* 空态文案里的保留期跟着设置走:写死"30 天"在用户改过保留期后就是错的 */
const _keepDays=trashRetentionDays();
const sub=filter.type==='trash'
?(_keepDays>0?(typeof t==='function'?t('删除的笔记会在这里保留 {n} 天。',{n:_keepDays}):('删除的笔记会在这里保留 '+_keepDays+' 天。')):'删除的笔记会一直保留，直到手动清空。')
:'换个分类看看，或创建一篇新笔记。';
board.innerHTML=`<div class="empty"><div class="empty-orb"></div><h2>${msg}</h2><p>${sub}</p></div>`;return;
}
let html='';
if(filter.type==='all'){
const pinned=list.filter(n=>n.pinned),rest=list.filter(n=>!n.pinned);
const _pinSec=pinned.length?secLabel('置顶')+`<div class="grid">${pinned.map(cardHTML).join('')}</div>`:'';
const _restSec=rest.length?secLabel('全部')+`<div class="grid">${rest.map(cardHTML).join('')}</div>`:'';
html+=_pinSec+_restSec;
}else if(filter.type==='trash'){
/* 「清空」入口固定在回收站标题行,与是否分栏无关,必须始终存在 */
const _clearBtn=`<button class="sec-act ripple" id="emptyTrash">清空</button>`;
if(sort==='deleted'){
/* 按删除时间:复用"置顶/全部"同款 sec-label 分组,按删除日期分栏;
   名单已在 visibleNotes 里按删除时刻倒序,这里顺次切段即可,不再重排 */
html+=secLabel('回收站',_clearBtn);
let _curKey=null,_curTs=0,_curItems=null;
const _flush=()=>{html+=secLabel(trashDayLabel(_curTs))+`<div class="grid">${_curItems.map(cardHTML).join('')}</div>`;};
list.forEach(n=>{
const _ts=n.trashedAt||n.updatedAt||0;
const _d=new Date(_ts);
const _key=_d.getFullYear()+'-'+_d.getMonth()+'-'+_d.getDate();
if(_key!==_curKey){
if(_curItems&&_curItems.length)_flush();
_curKey=_key;_curTs=_ts;_curItems=[];
}
_curItems.push(n);
});
if(_curItems&&_curItems.length)_flush();
}else{
html+=secLabel('回收站',_clearBtn)+`<div class="grid">${list.map(cardHTML).join('')}</div>`;
}
}else{
const label=filter.type==='pinned'?'置顶':filter.type==='fav'?'收藏':'#'+filter.tag;
html+=secLabel(label)+`<div class="grid">${list.map(cardHTML).join('')}</div>`;
}
board.innerHTML=html;
}
function flashCard(id){
const el=board.querySelector(`.card[data-id="${id}"]`);
if(el){el.classList.add('flash');setTimeout(()=>el.classList.remove('flash'),1100);}
}
/* 排序下拉的显示态同步:选项勾选 + 按钮文案。
   供 navigation.js 的 setSort 与 renderAll 的"回收站退场回退"共用,
   避免两份 DOM 操作各写一遍后逐渐不一致 */
function syncSortDropUI(){
if(sortDrop)sortDrop.querySelectorAll('.mo').forEach(o=>o.classList.toggle('is-on',o.dataset.value===sort));
const st=$('#sortTxt');
if(st){var _sl=SORT_LABELS[sort]||SORT_LABELS.updated;st.textContent=(typeof t==='function')?t(_sl):_sl;}
}
function fillIcons(root){root.querySelectorAll('[data-ico]').forEach(el=>el.innerHTML=ICON[el.dataset.ico]||'');}
/* @endregion */
/* @region 侧栏渲染 */
function setH1Title(txt){
const h1=document.querySelector('.today h1');
if(!h1)return;
const sup=h1.querySelector('sup');
for(let i=h1.childNodes.length-1;i>=0;i--){
if(h1.childNodes[i].nodeType===3)h1.removeChild(h1.childNodes[i]);
}
h1.insertBefore(document.createTextNode(txt),sup);
}
/* 标签列表的滚动提示:不画滚动条,改用上下两端的透明渐隐。
   只把"这一侧还能不能继续滚"翻译成两个 CSS 变量交给 mask 端点,
   到边了就给 0px(不遮),所以滚到底部时下半截不会一直灰着。 */
var TAG_FADE=14;
function _railFadeSync(){
var tl=document.getElementById('tagList');
if(!tl)return;
var st=tl.scrollTop,ch=tl.clientHeight,sh=tl.scrollHeight;
var over=sh-ch>2;
tl.style.setProperty('--tagFadeTop',(over&&st>2)?(TAG_FADE+'px'):'0px');
tl.style.setProperty('--tagFadeBottom',(over&&st+ch<sh-2)?(TAG_FADE+'px'):'0px');
}
var _railFadeBound=false;
function _railFadeBind(){
if(_railFadeBound)return;
var tl=document.getElementById('tagList');
if(!tl)return;
_railFadeBound=true;
tl.addEventListener('scroll',_railFadeSync,{passive:true});
window.addEventListener('resize',_railFadeSync);
}
function renderRail(){
const live=notes.filter(n=>!n.trashed);
countAll.textContent=live.length;
countPin.textContent=live.filter(n=>n.pinned).length;
countFav.textContent=live.filter(n=>n.fav).length;
countTrash.textContent=notes.length-live.length;
const isInbox=filter.type==='inbox';
/* 回收站视图的标题与计数必须跟着视图走:
   此前回收站页顶栏仍写"笔记 N",而 N 是非回收站笔记数,
   用户在回收站里看到"笔记 12"、列表却只有 3 条,无法判断自己删了几篇 */
const isTrash=filter.type==='trash';
const trashCount=notes.length-live.length;
/* 标签视图也要跟着走:此前切到标签后顶栏仍写"笔记 N",N 还是全库笔记数,
   用户看到列表只剩 3 条、标题却写着 12,无法判断筛选是否生效 */
const _ft=_filterTags();
const isTag=filter.type==='tag'&&_ft.length>0;
const tagCount=isTag?live.filter(n=>_tagsMatch(n,_ft,_filterTagsMode())).length:0;
/* 标题只写主标签:附加条件由上方过滤条逐条列出,
   标题里再写"+N"会和右侧的篇数数字连读成"#工作 +11",反而看不懂 */
const _tagTitle=isTag?('#'+_ft[0]):'笔记';
setH1Title(isInbox?'邮箱':(isTrash?'回收站':_tagTitle));
h1Count.textContent=isInbox
?(typeof mailUnread==='function'?mailUnread():0)
:(isTrash?trashCount:(isTag?tagCount:live.length));
const cm=$('#countMail');
if(cm&&typeof mailUnread==='function'){
const u=mailUnread();
cm.textContent=u;
cm.classList.toggle('hide',u===0);
}
$$('.rail-nav .nav-item').forEach(b=>b.classList.toggle('is-active',b.dataset.filter===filter.type));
/* 标签列表优先走注册表:那里有显示写法、自定义颜色、固定与手排序;
   TagStore 未加载时退回 tagStats 的原始计数,保证任何加载顺序都不白屏 */
const _ts=(typeof TagStore==='object'&&TagStore);
const tlist0=_ts?TagStore.rail():tagStats().map(function(p){return {key:p[0],label:p[0],count:p[1],color:'',pinned:false};});
/* 侧栏标签搜索:标签多时靠它定位。过滤逻辑放在 tagManager 里(它是
   搜索行与菜单的主人),这里只负责"过滤后怎么画",不重复实现一份匹配规则 */
const tlist=(typeof tagManagerRailFilter==='function')?tagManagerRailFilter(tlist0):tlist0;
const _isTagActive=t=>_ft.some(x=>_ts?TagStore.key(x)===t.key:String(x)===t.key);
/* 合并模式:源标签打标、整个标签区进 merging 态,
   其余标签给出"可点选为目标"的视觉提示——否则用户只知道"点另一个标签",
   却看不出哪些能点、自己刚才选的是哪一个 */
const _merging=(typeof tagManagerMerging==='function')&&tagManagerMerging();
const _msrc=_merging&&(typeof tagManagerMergeSrc==='function')?tagManagerMergeSrc():null;
tagList.innerHTML=tlist.length
?tlist.map(t=>`<button class="tag-item ripple ${_isTagActive(t)?'is-active':''}${(_msrc&&_msrc===t.key)?' is-merge-src':''}${t.pinned?' is-pinned':''}${t.count?'':' is-empty'}" data-tag="${esc(t.label)}"><i class="tdot" style="background:${esc(t.color||tagColor(t.label))}"></i><span class="tlabel">${esc(t.label)}</span>${t.pinned?`<span class="i-pin">${ICON.pin}</span>`:''}<b>${t.count}</b></button>`).join('')
/* 空态要分两种:搜索没有匹配 ≠ 整个库还没有标签。
   前者给"没有匹配"并保留管理入口,后者才是"暂无标签" */
:(tlist0.length?'<div class="tag-empty">没有匹配的标签</div>':'<div class="tag-empty">暂无标签</div>');
/* 有标签时才显示"标签"标题行右侧的管理入口;
   判定用未过滤的 tlist0——搜索没有匹配时按钮不能跟着消失,
   否则用户搜出一片空白后连关掉搜索的入口都找不到 */
const _rail=$('#rail');
if(_rail){_rail.classList.toggle('has-tags',tlist0.length>0);_rail.classList.toggle('is-merging',!!_merging);}
/* 列表刚重建,高度与内容都变了,渐隐状态要跟着重算 */
_railFadeBind();
_railFadeSync();
}
/* 标签多选:动作栏不再自己画一条,而是直接借用笔记多选那条 .selbar。
   同一个 <header>、同一套 .ibtn 反色按钮、同一条升起动画——
   这里只负责把"现在算不算标签多选"翻译成一个 body 类(body.tag-multi),
   以及往那条共用动作栏里写它该显示的文案/按钮状态;
   具体"怎么算多选":条件有两条以上,或本次筛选来自多选入口(filter.multi)。
   于是从长按菜单加入第一个标签时动作栏也会升起——
   用户点了「加入多选筛选」,必须看到"我已进入多选"的界面证据;
   而普通点按进来的单标签筛选仍然安静(顶栏标题已写明是哪个标签),
   不会每点一次标签就压一条常驻控件。
   正文里只留 chips 条(当前筛了哪些标签、点 × 取消其中一个)。 */
function renderTagFilterBar(){
const bar=$('#tagFilterBar');
const _ft=(filter&&filter.type==='tag')?_filterTags():[];
const multi=_ft.length>=2||(!!(filter&&filter.multi)&&_ft.length>0);
const _sel=document.body.classList.contains('selecting');
const mode=_filterTagsMode();
document.body.classList.toggle('tag-multi',multi);
/* 计数与组合方式按钮都属于那条共用动作栏。
   笔记多选进行中(body.selecting)时不碰它们,否则会覆盖 notes.js
   写的"已选 N 篇";标签多选退场时把计数文案还原,避免下次升起时
   还挂着上一次的标签名 */
const cnt=$('#selCount');
if(cnt&&!(_sel&&!multi))cnt.textContent=multi
?(_ft.map(function(t){return '#'+t;}).join(' ')+(typeof t==='function'?t(' ×{n} 个',{n:_ft.length}):(' ×'+_ft.length+' 个')))
:'已选 0 篇';
const _mb=$('#selTagMode');
if(_mb){
const _mt=_mb.querySelector('.stm-txt');
if(_mt)_mt.textContent=(mode==='or'?'或':'且');
/* 只有一个标签时组合方式没有意义(只有一个组合),给禁用态而不是藏起来:
   按钮位置固定,不会让"清空"按钮左右跳 */
_mb.classList.toggle('off',_ft.length<2);
_mb.title=_ft.length<2
?'需要两个以上标签才能组合'
:(typeof t==='function'?t('当前:{m}',{m:(mode==='or'?(typeof t==='function'?t('满足任一标签',{}):('满足任一标签')):(typeof t==='function'?t('需同时具备全部标签',{}):('需同时具备全部标签')))}):(('当前:'+(mode==='or'?'满足任一标签':'需同时具备全部标签'))));
}
if(!bar)return;
if(!multi){bar.hidden=true;bar.innerHTML='';return;}
bar.hidden=false;
bar.innerHTML='<div class="tfb-chips">'
+_ft.map(function(t){return '<button class="tfc ripple" data-tfc="'+esc(t)+'"><span class="tfc-t">#'+esc(t)+'</span><i class="tfc-x">×</i></button>';}).join('')
+'</div>';
}
function renderAll(){
/* 回收站专属排序(deleted/expire)在离开回收站时回退到「最近更新」:
   这两项在普通视图的排序下拉里是隐藏的,若不回退,列表顺序会悄悄按
   一个用户看不到也点不掉的规则排;顺带同步下拉文案与勾选态 */
if(filter.type!=='trash'&&(sort==='deleted'||sort==='expire')){
sort='updated';
if(typeof saveUi==='function')saveUi();
syncSortDropUI();
}
_pruneTagFilter();
renderRail();renderBoard();renderTagFilterBar();
if(typeof saveFilter==='function')saveFilter();
document.body.classList.toggle('trash-mode',filter.type==='trash');
document.body.classList.toggle('inbox-mode',filter.type==='inbox');
/* 排序下拉里两种回收站专属排序的可用性同步(定义在 js/features/notes/navigation.js) */
if(typeof syncTrashSortAvail==='function')syncTrashSortAvail();
var sbTxt=document.querySelector('#searchOpen .sb-txt');
if(sbTxt)sbTxt.textContent=filter.type==='inbox'?t('搜索邮件'):t('搜索笔记');
if(filter.type!=='inbox'&&typeof mailSelecting!=='undefined'&&mailSelecting){
if(typeof exitMailSelect==='function')exitMailSelect();
}
}
/* @endregion */