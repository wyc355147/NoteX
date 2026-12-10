/*
* @file       js/features/settings/settingsSearch.js
* @description 设置搜索：索引构建、结果渲染与跳转高亮
* @version     1.0.2
*/
'use strict';
/* @region 搜索索引与结果渲染 */
var _spSearchIndex=null;
var _spSearchResults=[];
var _navListOriginalHTML=null;
function _buildSearchIndex(){
var idx=[];
$$('.sp-page-cat').forEach(function(page){
var raw=page.id.replace(/^spCat/,'');
var cat=raw.charAt(0).toLowerCase()+raw.slice(1);
page.querySelectorAll('.set-row').forEach(function(row){
var labEl=row.querySelector('.lab');
if(!labEl)return;
var label=(labEl.textContent||'').trim();
if(!label)return;
var subEl=row.querySelector('.sub');
var subtext=subEl?(subEl.textContent||'').trim():'';
idx.push({
cat:cat,label:label,sub:subtext,row:row,
key:(label+' '+subtext).toLowerCase()
});
});
page.querySelectorAll('.about-row').forEach(function(row){
var span=row.querySelector('span');
if(!span)return;
var label=(span.textContent||'').trim();
if(!label)return;
idx.push({cat:cat,label:label,sub:'',row:row,key:label.toLowerCase()});
});
page.querySelectorAll('.set-btn').forEach(function(btn){
var label=(btn.textContent||'').trim();
if(!label)return;
idx.push({cat:cat,label:label,sub:'',row:btn,key:label.toLowerCase()});
});
});
return idx;
}
function _searchSetItems(q){
var query=q.trim().toLowerCase();
if(!query)return [];
if(!_spSearchIndex)_spSearchIndex=_buildSearchIndex();
var results=[];
_spSearchIndex.forEach(function(item){
var label=item.label.toLowerCase();
var score=0;
if(label===query)score=100;
else if(label.indexOf(query)===0)score=80;
else if(label.indexOf(query)>=0)score=60;
else if(item.key.indexOf(query)>=0)score=40;
if(score>0)results.push({item:item,score:score});
});
results.sort(function(a,b){
if(b.score!==a.score)return b.score-a.score;
return a.item.label.length-b.item.label.length;
});
return results;
}
function _spActiveInput(){
return _spMobileList()?$('#spNavSearchInput'):$('#spSearchInput');
}
function _spActiveClearBtn(){
return _spMobileList()?$('#spNavSearchClear'):$('#spSearchClear');
}
function _renderResultsToNavList(html){
var list=document.querySelector('.set-nav-list');
if(!list)return;
if(_navListOriginalHTML===null)_navListOriginalHTML=list.innerHTML;
list.innerHTML=html;
}
function _restoreNavList(){
if(_navListOriginalHTML===null)return;
var list=document.querySelector('.set-nav-list');
if(list)list.innerHTML=_navListOriginalHTML;
_navListOriginalHTML=null;
}
function _buildResultsHTML(){
if(!_spSearchResults.length){
return '<div class="sp-search-empty">未找到相关设置项</div>';
}
var html='';
_spSearchResults.slice(0,20).forEach(function(r,i){
html+='<button class="sp-search-item" data-idx="'+i+'" type="button">'
+'<span class="sp-search-item-main">'
+'<span class="sp-search-item-label">'+esc(r.item.label)+'</span>'
+(r.item.sub?'<span class="sp-search-item-sub">'+esc(r.item.sub)+'</span>':'')
+'</span>'
+'<span class="sp-search-item-cat">'+esc(_catLabel(r.item.cat))+'</span>'
+'</button>';
});
return html;
}
function _renderSearchResults(){
var input=_spActiveInput();
if(!input)return;
var q=input.value;
if(!q.trim()){
if(_spMobileList()){
_restoreNavList();
}else{
var panel=$('#spSearchPanel');
if(panel)panel.hidden=true;
}
_spSearchResults=[];
return;
}
_spSearchResults=_searchSetItems(q);
var html=_buildResultsHTML();
if(_spMobileList()){
_renderResultsToNavList(html);
}else{
var panel=$('#spSearchPanel');
var wrap=$('#spSearchResults');
if(panel&&wrap){
wrap.innerHTML=html;
panel.hidden=false;
}
}
}
/* @endregion */
/* @region 搜索模式与交互绑定 */
function enterSearchMode(){
if(!setOverlay||setOverlay.classList.contains('sp-search-active'))return;
setOverlay.classList.add('sp-search-active');
var input=_spActiveInput();
if(input){
input.value='';
/* 延时聚焦须等 CSS 入场动画(spSearchIn .28s)跑完再 focus:
   此前用 80ms,搜索栏此时 opacity≈0.28 尚在半透明动画中,
   真机 WebView 对 opacity<1 元素的 programmatic focus 行为不稳定——
   focus 可能被系统拒绝或延迟,导致"输入法一闪即关、搜索框自动关闭"。
   笔记搜索(search.js openSp)用 420ms 等动画结束后才 focus,从未出过此问题。
   此处取 300ms:spSearchIn(.28s)已结束、布局稳定,又不至于让用户干等。
   同时加两层防御:
   1) focus 前校验搜索态是否仍激活(用户可能在此期间已退出),与笔记搜索同构;
   2) 用 preventScroll 阻止 focus 触发的自动 scrollIntoView,
      避免滚动引发的可视区域变化叠加到 setEdgeToEdge 的尺寸变化上。 */
setTimeout(function(){
if(!setOverlay.classList.contains('sp-search-active'))return;
try{input.focus({preventScroll:true});}catch(_){try{input.focus();}catch(_){}}
},300);
}
var clearBtn=_spActiveClearBtn();
if(clearBtn)clearBtn.hidden=true;
_renderSearchResults();
}
function exitSearchMode(){
if(!setOverlay)return;
setOverlay.classList.remove('sp-search-active');
['spNavSearchInput','spSearchInput'].forEach(function(id){
var el=document.getElementById(id);
if(el)el.value='';
});
['spNavSearchClear','spSearchClear'].forEach(function(id){
var el=document.getElementById(id);
if(el)el.hidden=true;
});
var panel=$('#spSearchPanel');
if(panel)panel.hidden=true;
var wrap=$('#spSearchResults');
if(wrap)wrap.innerHTML='';
_restoreNavList();
_spSearchResults=[];
blurActive();
}
function _jumpToSetting(item){
exitSearchMode();
setCategory(item.cat,true);
requestAnimationFrame(function(){
requestAnimationFrame(function(){
_scrollAndHighlight(item);
});
});
}
function _scrollAndHighlight(item){
var el=item.row;
if(!el)return;
var page=el.closest('.sp-page-cat');
if(page){
var pageRect=page.getBoundingClientRect();
var elRect=el.getBoundingClientRect();
var targetTop=page.scrollTop+(elRect.top-pageRect.top)-72;
try{
page.scrollTo({top:Math.max(0,targetTop),behavior:'smooth'});
}catch(_){
page.scrollTop=Math.max(0,targetTop);
}
}
el.classList.remove('sp-row-flash');
void el.offsetWidth;
el.classList.add('sp-row-flash');
clearTimeout(el._flashTimer);
el._flashTimer=setTimeout(function(){
el.classList.remove('sp-row-flash');
el._flashTimer=null;
},1500);
}
document.addEventListener('input',function(e){
var id=e.target&&e.target.id;
if(id!=='spNavSearchInput'&&id!=='spSearchInput')return;
var clearBtn=_spActiveClearBtn();
if(clearBtn)clearBtn.hidden=!e.target.value;
_renderSearchResults();
});
document.addEventListener('keydown',function(e){
var id=e.target&&e.target.id;
if(id!=='spNavSearchInput'&&id!=='spSearchInput')return;
if(e.key==='Escape'){
e.preventDefault();
exitSearchMode();
}
});
_on($('#spNavSearch'),'click',function(e){
e.stopPropagation();
if(setOverlay.classList.contains('sp-search-active')){
exitSearchMode();
}else{
enterSearchMode();
}
});
_on($('#spHeadSearch'),'click',function(e){
e.stopPropagation();
enterSearchMode();
});
_on($('#spNavSearchClear'),'click',function(e){
e.stopPropagation();
var input=$('#spNavSearchInput');
if(input){
input.value='';
try{input.focus();}catch(_){}
}
var clearBtn=$('#spNavSearchClear');
if(clearBtn)clearBtn.hidden=true;
_renderSearchResults();
});
_on($('#spSearchClear'),'click',function(e){
e.stopPropagation();
var input=$('#spSearchInput');
if(input){
input.value='';
try{input.focus();}catch(_){}
}
var clearBtn=$('#spSearchClear');
if(clearBtn)clearBtn.hidden=true;
_renderSearchResults();
});
function _handleResultClick(e){
var btn=e.target.closest('.sp-search-item');
if(!btn)return;
var idx=+btn.dataset.idx;
var r=_spSearchResults[idx];
if(!r)return;
_jumpToSetting(r.item);
}
_on($('#spSearchResults'),'click',_handleResultClick);
_on($('.set-nav-list'),'click',function(e){
if(e.target.closest('.sp-search-item')){
_handleResultClick(e);
return;
}
var b=e.target.closest('.set-nav-item');
if(!b)return;
setCategory(b.dataset.cat,true);
});
/* @endregion */