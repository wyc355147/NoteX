/*
* @file       js/features/search/search.js
* @description 独立搜索页与搜索历史，支持笔记与邮件上下文搜索
* @version     1.2.9
*/
'use strict';
/* @region 搜索模块 */
function pushHistory(q){
q=q.trim();if(!q)return;
searchHistory=searchHistory.filter(x=>x!==q);searchHistory.unshift(q);searchHistory=searchHistory.slice(0,12);
store.set(_historyKey(),searchHistory);
}
function searchNotes(q){
q=q.trim().toLowerCase();if(!q)return[];
return notes.filter(n=>!n.trashed&&(n.title+' '+n.body+' '+(n.tags||[]).join(' ')).toLowerCase().includes(q))
.sort((a,b)=>b.updatedAt-a.updatedAt);
}
function isMailContext(){return filter.type==='inbox';}
function renderSp(){
if(!spQuery){
spBody.classList.toggle('sp-edit',false);
if(!searchHistory.length){
spBody.innerHTML='<div class="sp-hint">'+(typeof t==='function'?t('暂无搜索历史，输入关键词后点击搜索。'):'暂无搜索历史，输入关键词后点击搜索。')+'</div>';return;
}
spBody.innerHTML=
`<div class="sp-lab"><b>${ICON.clock}搜索历史</b>
<span class="lab-acts"><button class="link-btn" id="spEditBtn">编辑</button></span></div>
<div class="hchips">${searchHistory.map((h,i)=>
`<button class="hchip ripple" data-h="${esc(h)}" style="animation-delay:${i*30}ms"><span>${esc(h)}</span><span class="hx" data-del="${i}">${ICON.x}</span></button>`).join('')}
</div>`;
return;
}
if(isMailContext()){renderSpMailResults();return;}
const res=searchNotes(spQuery);
if(!res.length){
spBody.innerHTML='<div class="sp-hint">'+(typeof t==='function'?t('没有匹配的笔记'):'没有匹配的笔记')+'「'+esc(spQuery)+'」</div>';return;
}
spBody.innerHTML=`<div class="sp-count">${res.length} 条结果</div>`+res.map((n,i)=>
`<article class="srow ripple" data-id="${n.id}" style="animation-delay:${Math.min(i,8)*40}ms">
<h3>${esc(n.title)||'未命名笔记'}</h3>
<p>${esc(excerpt(n.body))||'空白笔记'}</p>
<footer>${n.fav?`<span class="i-fav">${ICON.star}</span>`:''}${n.pinned?`<span class="i-pin">${ICON.pin}</span>`:''}${rel(n.updatedAt)}
<span style="margin-left:auto">${(Array.isArray(n.tags)?n.tags:[]).slice(0,2).map(t=>'#'+esc(t)).join(' ')}</span></footer>
</article>`).join('');
}
function renderSpMailResults(){
const res=searchMails(spQuery);
if(!res.length){
spBody.innerHTML='<div class="sp-hint">'+(typeof t==='function'?t('没有匹配的邮件'):'没有匹配的邮件')+'「'+esc(spQuery)+'」</div>';return;
}
spBody.innerHTML=`<div class="sp-count">${res.length} 封邮件</div>`+res.map((m,i)=>
`<article class="srow ripple" data-mail-id="${m.id}" style="animation-delay:${Math.min(i,8)*40}ms">
<h3>${esc(m.subject)}</h3>
<p>${esc(excerpt(typeof mailBody==='function'?mailBody(m):m.body))||'无内容'}</p>
<footer>${m.read?'':'<b style="color:var(--accent)">未读</b>'}<span style="margin-left:auto">${esc(m.from.name)} · ${rel(m.createdAt)}</span></footer>
</article>`).join('');
}
function renderSpEdit(){
spBody.classList.add('sp-edit');
if(!searchHistory.length){spBody.innerHTML='<div class="sp-hint">'+(typeof t==='function'?t('暂无搜索历史。'):'暂无搜索历史。')+'</div>';return;}
spBody.innerHTML=
`<div class="sp-lab"><b>${ICON.clock}搜索历史</b>
<span class="lab-acts">
<button class="link-btn danger" id="spClearAll">清空</button>
<button class="link-btn" id="spEditBtn">完成</button>
</span></div>
<div class="hchips">${searchHistory.map((h,i)=>
`<button class="hchip ripple" data-h="${esc(h)}" style="animation-delay:${i*30}ms"><span>${esc(h)}</span><span class="hx" data-del="${i}">${ICON.x}</span></button>`).join('')}
</div>`;
}
let spEditing=false;
function doSearch(){
const q=spInput.value.trim();
spQuery=q;
if(q)pushHistory(q);
spEditing=false;
renderSp();
}
function openSp(){
spPage.classList.add('open');
spQuery='';spEditing=false;spInput.value='';renderSp();
/* 非笔记页面无滚动记忆:搜索页每次打开从头开始 */
var spBodyEl=document.querySelector('.sp-body');
if(spBodyEl)spBodyEl.scrollTop=0;
if(spInput)spInput.placeholder=isMailContext()?'搜索邮件':'输入关键词';
/* 延时聚焦用于等入场动画结束,但用户可能在这 420ms 内就关掉了搜索页:
   不校验就会在页面关闭后重新弹出键盘 */
setTimeout(()=>{if(!spPage.classList.contains('open'))return;if(spInput)spInput.focus();},420);
}
/* 关闭搜索页:释放返回按钮焦点,避免搜索页关闭后 spBack 残留描边 */
function closeSp(){
spPage.classList.remove('open');
if(spInput)spInput.blur();
blurActive();
}
/* 搜索结果内返回搜索历史:先释放 spBack 焦点,再由延迟聚焦 spInput 接管,
   消除延迟窗口内返回按钮的描边闪现 */
function backInSp(){
if(spQuery){
spQuery='';
spInput.value='';
spEditing=false;
renderSp();
blurActive();
setTimeout(()=>{if(spInput)spInput.focus();},100);
return true;
}
return false;
}
$('#searchOpen').addEventListener('click',openSp);
$('#spBack').addEventListener('click',()=>{if(!backInSp())closeSp();});
$('#spGo').addEventListener('click',doSearch);
if(spInput){
spInput.addEventListener('keydown',e=>{if(e.key==='Enter')doSearch();});
spInput.addEventListener('input',()=>{
if(spQuery){spQuery='';renderSp();}
else if(spEditing){renderSp();spEditing=false;}
});
}
if(spBody){
spBody.addEventListener('click',e=>{
if(e.target.closest('#spEditBtn')){
spEditing=!spEditing;
spEditing?renderSpEdit():renderSp();
return;
}
if(e.target.closest('#spClearAll')){searchHistory=[];store.set(_historyKey(),searchHistory);renderSpEdit();toast('已清空搜索历史');return;}
const del=e.target.closest('.hx');
if(del){searchHistory.splice(+del.dataset.del,1);store.set(_historyKey(),searchHistory);renderSpEdit();return;}
const mailRow=e.target.closest('[data-mail-id]');
if(mailRow){closeSp();openMailReader(mailRow.dataset.mailId);return;}
const row=e.target.closest('.srow');
if(row){
/* 不关闭搜索页:用户点开结果、看完按返回,应该回到原来那批结果,
   而不是退回看板重新搜一遍。编辑器 overlay 层级在搜索页之上,
   返回键会先关编辑器,再关搜索页 */
blurActive();
openEditor(row.dataset.id);return;
}
const chip=e.target.closest('.hchip');
if(chip){spInput.value=chip.dataset.h;doSearch();}
});
}
/* @endregion */