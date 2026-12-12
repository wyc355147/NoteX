/*
* @file       js/features/notes/navigation.js
* @description 列表点击、侧栏导航、标签筛选、排序视图与新建笔记菜单分流
* @version     1.4.0
*/
'use strict';
/* @region 回收站清空 */
function emptyTrash(){
const trashed=notes.filter(n=>n.trashed);
if(!trashed.length){toast('回收站已经是空的');return;}
confirmDlg({title:'清空回收站',msg:(typeof t==='function'?t('将永久删除回收站中的 {n} 篇笔记,此操作无法撤销。',{n:trashed.length}):`将永久删除回收站中的 ${trashed.length} 篇笔记,此操作无法撤销。`),ok:'清空',danger:true}).then(ok=>{
if(!ok)return;
trashBackup=trashed;
/* 链系统一致性:与 delForever 同理,清空回收站也要回收这些笔记的内嵌图片资源。
   注意撤销只恢复笔记数据,已回收的图片资源无法还原——
   这是有意的取舍:资源长期滞留的代价(只增不减的占用)远大于"清空后撤销丢图",
   且撤销窗口仅 6 秒,用户极少在此时依赖图片仍在。 */
try{
if(typeof assetRemoveByOwner==='function'){
trashed.forEach(function(n){
try{assetRemoveByOwner('note:'+(n.id||''));}catch(e){}
});
}
}catch(e){}
notes=notes.filter(n=>!n.trashed);persist();renderAll();
/* 「清空提醒」只约束启动时的自动清空(见 js/features/settings/settingsSwitches.js);
   手动清空始终保留撤销,文案带上篇数,和自动清空的提醒口径一致 */
toastAct('已清空 '+trashed.length+' 篇笔记','撤销',()=>{
if(!trashBackup)return;
notes=[...trashBackup,...notes];trashBackup=null;
persist();renderAll();toast('已恢复回收站内容');
});
setTimeout(function(){trashBackup=null;},6000);
});
}
/* @endregion */
/* @region 列表点击事件 */
/* board 点击处理中的菜单关闭补正:
   此前仅移除 .open 类,未调用 ctxFocusOff,
   导致"点击卡片关闭菜单时,模糊背景残留";
   补正后,点击卡片将同时关闭菜单与模糊,与菜单项点击路径一致;
   长按聚焦的克隆体亦随 ctxFocusOff 一并淡出,
   视觉上与"点击卡片打开编辑器"的过渡连贯 */
if(board){
board.addEventListener('click',e=>{
if(ctx&&ctx.classList.contains('open')){
ctx.classList.remove('open');
if(typeof ctxFocusOff==='function')ctxFocusOff();
return;
}
if(e.target.closest('#emptyTrash')){emptyTrash();return;}
if(e.target.id==='clearTagFilterBtn'||e.target.closest('#clearTagFilterBtn')){
if(typeof exitTagMulti==='function')exitTagMulti();
return;
}
if(e.target.id==='emptyAction'||e.target.closest('#emptyAction')){
if(filter.type==='trash'){filter={type:'all',tag:null,tags:[],tagsMode:'and'};renderAll();return;}
if(notes.filter(n=>!n.trashed).length===0)openEditor(null);
else{filter={type:'all',tag:null,tags:[],tagsMode:'and'};renderAll();}
return;
}
/* 卡片上的 #标签 直接可点:想"看看这个标签下都有什么"时,
   不该先滚回侧栏找同名标签;回收站里同样允许(只是换个筛选视角,不改变笔记) */
const chip=e.target.closest('.ctag');
if(chip){
if(selecting)return;
const ct=(chip.textContent||'').replace(/^#/,'').trim();
if(!ct)return;
if(typeof closeSp==='function')closeSp();
filter={type:'tag',tag:ct,tags:[ct],tagsMode:'and'};
_boardAnimate=true;
renderAll();
document.body.classList.remove('rail-open');
return;
}
const card=e.target.closest('.card');
if(card){
if(selecting){toggleSel(card.dataset.id);return;}
if(filter.type==='trash'){openRoReader(card.dataset.id);return;}
openEditor(card.dataset.id);
}
});
}
/* @endregion */
/* @region 侧栏导航与标签 */
/* 侧栏分类点击:视为"切换视图"的强意图,必须先关闭覆盖内容区的搜索页;
   根因:搜索页 .sp 采用 fixed 全屏覆盖,z-index:90 高于侧栏的 z-index:60;
   在 ≥1024px 屏幕上搜索页 left:240px 让出左侧侧栏可见区,
   用户此时能点击侧栏却看不到内容区变化——侧栏处理器只更新 filter 与重绘看板,
   搜索页始终覆盖在 board 之上,用户感知为"侧栏导航完全失效";
   修复:任何视图级切换入口统一调用 closeSp(),
   与 closeSettings 中处理搜索状态的治理策略完全一致:
   "导航级操作必须清空搜索覆盖层"确立为项目级规范;
   closeSp 对未打开状态天然幂等,不产生副作用;
   视图切换前设置 _boardAnimate=true 以播放入场动画 */
$$('.rail-nav .nav-item[data-filter]').forEach(b=>{
b.addEventListener('click',()=>{
if(selecting)exitSelect();
if(typeof closeSp==='function')closeSp();
filter={type:b.dataset.filter,tag:null,tags:[],tagsMode:'and'};
_boardAnimate=true;
renderAll();document.body.classList.remove('rail-open');
});
const f=b.dataset.filter;
if(f==='inbox'||f==='trash'){
b.addEventListener('contextmenu',e=>{
e.preventDefault();
if(selecting)return;
openRailCtx(b,f==='inbox'?'mail':'trash');
});
}
});
/* 标签筛选:同属导航级操作,同步关闭搜索页 */
/* 多选切换:点中的标签在集合里就移除,不在就追加。
   入口有两个:桌面 Ctrl/⌘/Shift+点击;触屏走标签长按菜单的
   「加入多选筛选」项(长按本身已经让给标签操作菜单了) */
function _multiToggle(t,cur,_key){
const k=_key(t);
const idx=cur.findIndex(x=>_key(x)===k);
if(idx>=0)cur.splice(idx,1);else cur.push(t);
/* multi 标记 = "这次筛选是从多选入口进入的"。
   过滤条据此判断是否升成多选动作栏(见 render.js 的 renderTagFilterBar):
   从长按菜单加入第一个标签时也要有可见的多选界面,而普通点按的单标签
   筛选仍保持安静,所以标记必须来自入口而不是标签个数。
   条件删空即回到全部笔记,标记随之消失 */
filter=cur.length?{type:'tag',tag:(cur.length===1?cur[0]:null),tags:cur,tagsMode:(filter&&filter.tagsMode==='or'?'or':'and'),multi:true}
:{type:'all',tag:null,tags:[],tagsMode:'and'};
_boardAnimate=true;
renderAll();
if(typeof toast==='function'&&cur.length){
toast(cur.length>1?('标签多选:共 '+cur.length+' 个条件'):'已加入标签多选');
}
}
/* 退出多选筛选:动作栏右侧的 × 走这里,回到全部笔记。
   不额外绑 Esc:全局 Esc 已被搜索页/设置/编辑器/合并态各自占用,
   没有统一的关闭栈,再挂一个只会让"按一次 Esc 关掉两样东西"。 */
function exitTagMulti(){
if(filter.type!=='tag'&&!filter.multi)return false;
filter={type:'all',tag:null,tags:[],tagsMode:'and'};
_boardAnimate=true;
renderAll();
return true;
}
window.exitTagMulti=exitTagMulti;
/* 供标签长按菜单调用:把某个标签加入多选筛选。
   菜单项叫"加入",所以已经在集合里时不再 toggle 掉——
   用户点"加入"却看到标签消失,会以为点错了 */
function addTagToFilter(tag){
if(!tag)return;
if(typeof closeSp==='function')closeSp();
const _ts=(typeof TagStore==='object'&&TagStore);
const _key=x=>_ts?TagStore.key(x):String(x);
const cur=(filter.type==='tag'&&Array.isArray(filter.tags))?filter.tags.slice():(filter.tag?[filter.tag]:[]);
if(cur.some(x=>_key(x)===_key(tag))){
/* 已经在多选里:只确保动作栏处于展开态,并说清"它已经在了" */
filter.multi=true;
_boardAnimate=true;
renderAll();
if(typeof toast==='function')toast('「'+tag+'」'+(typeof t==='function'?t('已在多选筛选里'):'已在多选筛选里'));
}else{
_multiToggle(tag,cur,_key);
}
document.body.classList.remove('rail-open');
}
window.addTagToFilter=addTagToFilter;
if(tagList){
/* 长按标签 = 标签操作菜单(重命名/换色/固定/多选/合并/删除)。
   长按不再兼职"多选":同一个手势不能既开菜单又改筛选,
   多选入口收进菜单里的「加入多选筛选」一项 */
tagList.addEventListener('contextmenu',e=>{
const b=e.target.closest('.tag-item');if(!b)return;
e.preventDefault();
if(selecting)exitSelect();
const t=b.dataset.tag;if(!t)return;
if(typeof openTagMenu==='function'){
const _ts=(typeof TagStore==='object'&&TagStore);
openTagMenu(_ts?TagStore.key(t):t,b);
}
});
tagList.addEventListener('click',e=>{
const b=e.target.closest('.tag-item');if(!b)return;
if(selecting)exitSelect();
/* 合并模式的第二段:此时点标签是"选目标",不能当成切换筛选 */
if(typeof tagManagerConsumeTagClick==='function'&&tagManagerConsumeTagClick(b.dataset.tag))return;
if(typeof closeSp==='function')closeSp();
const t=b.dataset.tag;
/* 二次点击取消筛选:判定用归一后的 key,
   避免注册表改过显示写法后"看起来在同一个标签上却取消不掉" */
const _ts=(typeof TagStore==='object'&&TagStore);
const _key=x=>_ts?TagStore.key(x):String(x);
const cur=(filter.type==='tag'&&Array.isArray(filter.tags))?filter.tags.slice():(filter.tag?[filter.tag]:[]);
const _multi=e.ctrlKey||e.metaKey||e.shiftKey||!!filter.multi;
if(_multi){
/* 多选:在现有集合上增删一个标签;删空即回到全部笔记。
   已经处在多选动作栏里时,单击就是增删条件——与笔记多选的
   "选中态下点卡片=切换选中"是同一套交互范式,不用再长按一次 */
_multiToggle(t,cur,_key);
}else{
/* 单选:已在筛选中的这个标签 -> 取消;否则整集替换成它一个。
   单选时明确把 tagsMode 复位成 and,避免上一次 OR 的语义残留 */
const same=cur.length===1&&_key(cur[0])===_key(t);
filter=same?{type:'all',tag:null,tags:[],tagsMode:'and'}:{type:'tag',tag:t,tags:[t],tagsMode:'and'};
}
_boardAnimate=true;
renderAll();document.body.classList.remove('rail-open');
});
}
/* 过滤条:chip 上的 × 移除单个条件,右侧切换"且/或",
   最右的 × 退出多选筛选回到全部笔记(与笔记多选栏的取消同构)。
   条本身是运行时渲染的,故用容器上的事件委托,避免每次重渲染重绑 */
_on($('#tagFilterBar'),'click',e=>{
const bar=e.currentTarget;
const chip=e.target.closest('[data-tfc]');
if(chip){
const t=chip.dataset.tfc;
const _key=x=>(typeof TagStore==='object'&&TagStore)?TagStore.key(x):String(x);
const cur=(Array.isArray(filter.tags)?filter.tags:[]).filter(x=>_key(x)!==_key(t));
/* 移除条件后仍在多选里,继续保留 multi:不能因为只剩一个标签
   就把动作栏收起来,那等于用户刚点一下就"被退出"多选 */
filter=cur.length?{type:'tag',tag:(cur.length===1?cur[0]:null),tags:cur,tagsMode:(filter.tagsMode==='or'?'or':'and'),multi:true}
:{type:'all',tag:null,tags:[],tagsMode:'and'};
_boardAnimate=true;renderAll();return;
}
if(e.target.closest('[data-tfb="mode"]')){
filter.type='tag';
filter.tagsMode=(filter.tagsMode==='or'?'and':'or');
renderAll();
if(typeof toast==='function')toast(filter.tagsMode==='or'?'多选标签:命中任一即可':'多选标签:需同时具备');
return;
}
if(e.target.closest('[data-tfb="exit"]')){
exitTagMulti();return;
}
if(e.target.closest('[data-tfb="clear"]')){
filter={type:'all',tag:null,tags:[],tagsMode:'and'};
_boardAnimate=true;renderAll();
}
});
_on($('#menuBtn'),'click',()=>document.body.classList.toggle('rail-open'));
_on($('#scrim'),'click',()=>document.body.classList.remove('rail-open'));
/* 新建笔记菜单:
    主模式与隐私模式共用同一套展示资源(fabMorph + .ctx + positionMenuAtAnchor),
    仅菜单项不同;本段提供主系统的"新建笔记 / 导入笔记"两个入口 */
function _openMainFabMorph(anchor){
if(typeof fabMorph!=='undefined'&&fabMorph&&typeof fabMorph.isOpen==='function'&&fabMorph.isOpen()){
fabMorph.close();
return;
}
var items=[
{icon:'plus',label:'新建笔记',onClick:function(){
if(typeof closeSp==='function')closeSp();
openEditor(null);
}},
{divider:true},
{icon:'up',label:'导入笔记',onClick:function(){
if(typeof NoteFile!=='undefined'&&NoteFile&&typeof NoteFile.importNote==='function'){
if(typeof closeSp==='function')closeSp();
NoteFile.importNote();
}else{
toast('导入功能暂不可用');
}
}}
];
if(typeof fabMorph!=='undefined'&&fabMorph&&typeof fabMorph.open==='function'){
fabMorph.open(anchor||document.getElementById('fab'),{
items:items,
minWidth:180,
maxWidth:280
});
}else{
openEditor(null);
}
}
function _mainEnsureDropdown(){
var m=document.getElementById('mainNewMenu');
if(m)return m;
m=document.createElement('div');
m.className='ctx';
m.id='mainNewMenu';
m.innerHTML=
'<button class="mo ripple" data-mna="create"><span data-ico="plus"></span>新建笔记</button>'+
'<hr class="ctx-sep">'+
'<button class="mo ripple" data-mna="import"><span data-ico="up"></span>导入笔记</button>';
document.body.appendChild(m);
if(typeof fillIcons==='function')fillIcons(m);
m.addEventListener('click',function(e){
var b=e.target.closest('[data-mna]');
if(!b)return;
var act=b.dataset.mna;
m.classList.remove('open');
if(act==='create'){
if(typeof closeSp==='function')closeSp();
openEditor(null);
}else if(act==='import'){
if(typeof NoteFile!=='undefined'&&NoteFile&&typeof NoteFile.importNote==='function'){
if(typeof closeSp==='function')closeSp();
NoteFile.importNote();
}else{
toast('导入功能暂不可用');
}
}
});
document.addEventListener('pointerdown',function(e){
if(!m.classList.contains('open'))return;
if(e.target.closest('#mainNewMenu'))return;
if(e.target.closest('#newBtn')||e.target.closest('#fab'))return;
m.classList.remove('open');
},true);
return m;
}
function _openMainDropdown(anchor){
var m=_mainEnsureDropdown();
if(!m)return;
if(m.classList.contains('open')){m.classList.remove('open');return;}
m.classList.add('open');
if(typeof positionMenuAtAnchor==='function'){
positionMenuAtAnchor(m,anchor);
}else{
var r=anchor.getBoundingClientRect();
m.style.left=Math.max(8,r.right-m.offsetWidth)+'px';
m.style.top=Math.max(8,r.bottom+8)+'px';
m.style.transformOrigin='top right';
}
}
/* 新建笔记入口:
   主模式:关闭搜索页后直接打开编辑器;
   隐私模式:关闭搜索页后弹出隐私专用菜单(返回主系统 / 创建文章 / 移入文章);
   隐私模式的菜单由 privacy.js 的 openPrivacyNewMenu 提供,
   触发器为按钮自身(通过 getBoundingClientRect 定位),
   若 privacy.js 未就绪(极端加载异常)则回退为直接创建笔记,
   保证功能可用性不因隐私模块异常而完全丧失 */
function _handleNewEntry(anchor){
if(typeof closeSp==='function')closeSp();
if(window.__PRIVACY_MODE__&&typeof openPrivacyNewMenu==='function'){
openPrivacyNewMenu(anchor);
return;
}
/* 主系统弹出菜单:以触发器 id 决定展示形态,与隐私系统保持同一范式 */
if(anchor&&anchor.id==='fab'){
_openMainFabMorph(anchor);
}else if(anchor){
_openMainDropdown(anchor);
}else{
openEditor(null);
}
}
_on($('#newBtn'),'click',function(e){_handleNewEntry(e.currentTarget);});
_on($('#fab'),'click',function(e){_handleNewEntry(e.currentTarget);});
/* @endregion */
/* @region 侧栏长按菜单 */
const railCtxEl=$('#railCtx');
/* 侧栏菜单打开时间戳:与 noteCtx/mailCtx 同一防御策略;
   长按触发 contextmenu 后 Android WebView 可能重发 pointerdown,
   400ms 内一律忽略,杜绝"未松手菜单即关闭" */
let _railCtxOpenedAt=0;
function openRailCtx(anchor,mode){
if(!railCtxEl)return;
railCtxEl.dataset.mode=mode;
const r=anchor.getBoundingClientRect();
const x=r.left+r.width/2;
const y=r.top+r.height/2;
const mw=railCtxEl.offsetWidth;
const mh=railCtxEl.offsetHeight;
const vw=innerWidth,vh=innerHeight,gap=8;
let px,py,ox,oy;
if(x+mw+gap<=vw){px=x;ox='left';}
else if(x-mw-gap>=0){px=x-mw;ox='right';}
else{px=Math.max(gap,vw-mw-gap);ox='right';}
if(y+mh+gap<=vh){py=y;oy='top';}
else if(y-mh-gap>=0){py=y-mh;oy='bottom';}
else{py=Math.max(gap,vh-mh-gap);oy='bottom';}
/* 夹紧:锚点落在视口外时(窄屏侧栏收起,标签项还带着 translateX(-105%),
   getBoundingClientRect 给出负坐标),上面四选一仍可能把菜单算到屏外。
   这里再做一道边界收敛,保证至少有一条边贴着视口边缘,菜单始终可见可点 */
const _mw=railCtxEl.offsetWidth,_mh=railCtxEl.offsetHeight;
px=Math.min(Math.max(gap,px),Math.max(gap,vw-_mw-gap));
py=Math.min(Math.max(gap,py),Math.max(gap,vh-_mh-gap));
railCtxEl.style.left=px+'px';
railCtxEl.style.top=py+'px';
railCtxEl.style.transformOrigin=oy+' '+ox;
railCtxEl.classList.add('open');
_railCtxOpenedAt=Date.now();
}
function closeRailCtx(){if(railCtxEl)railCtxEl.classList.remove('open');}
if(railCtxEl){
railCtxEl.addEventListener('click',e=>{
const btn=e.target.closest('[data-rail-ca]');
if(!btn)return;
closeRailCtx();
const act=btn.dataset.railCa;
if(act==='emptyTrash'){emptyTrash();}
else if(act==='markAllRead'){
let c=0;
mails.forEach(m=>{if(!m.read&&!m.trashed&&!m.archived){m.read=true;c++;}});
if(c){persistMail();renderAll();toast(typeof t==='function'?t('已将 {n} 封邮件标为已读',{n:c}):`已将 ${c} 封邮件标为已读`);}
else toast('没有未读邮件');
}
});
}
/* 菜单外部点击关闭:三重防御与 noteCtx/mailCtx 完全一致 */
let _railCtxClickBlocked=false;
document.addEventListener('pointerdown',e=>{
if(!e.target.closest('#railCtx')){
if(Date.now()-_railCtxOpenedAt<400)return;
if(railCtxEl&&railCtxEl.classList.contains('open')){
_railCtxClickBlocked=true;
setTimeout(function(){_railCtxClickBlocked=false;},500);
}
closeRailCtx();
}
});
document.addEventListener('click',function(e){
if(_railCtxClickBlocked){
e.stopPropagation();
e.preventDefault();
_railCtxClickBlocked=false;
}
},true);
addEventListener('scroll',()=>{closeRailCtx();},true);
addEventListener('resize',()=>{closeRailCtx();});
/* @endregion */
/* @region 排序与视图切换 */
function setSort(v){
sort=v;saveUi();
/* 选中态与文案统一交给 render.js 的 syncSortDropUI,
   回收站新增的两种排序也共用这张映射表,避免两处维护 */
if(typeof syncSortDropUI==='function')syncSortDropUI();
_boardAnimate=true;
renderBoard();
}
_on($('#sortBtn'),'click',e=>{e.stopPropagation();if(sortDrop)sortDrop.classList.toggle('open');});
if(sortDrop){
sortDrop.addEventListener('click',e=>{
const o=e.target.closest('.mo');if(!o)return;
setSort(o.dataset.value);sortDrop.classList.remove('open');
});
}
document.addEventListener('pointerdown',e=>{
if(!e.target.closest('.dropdown'))$$('.dropdown.open').forEach(d=>d.classList.remove('open'));
});
makeSeg($('#viewSeg'),v=>{view=v;saveUi();_boardAnimate=true;renderBoard();});
/* 回收站专属排序(按删除时间/按临期时间)只在回收站视图出现:
   模板里常驻,显隐由 css 的 body.trash-mode 负责,这里同步读屏器的可见性;
   renderAll 每次视图切换后调用(定义放这里,它属于排序控件的绑定侧) */
function syncTrashSortAvail(){
const on=!!(filter&&filter.type==='trash');
$$('#sortDrop .mo.trash-only-sort').forEach(function(o){
if(on)o.removeAttribute('aria-hidden');
else o.setAttribute('aria-hidden','true');
});
}
/* @endregion */