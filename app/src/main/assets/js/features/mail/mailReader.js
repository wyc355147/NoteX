/*
* @file       js/features/mail/mailReader.js
* @description 邮件阅读器注入、渲染与滚动记忆
* @version     1.0.1
*/
'use strict';
/* @region 阅读器注入与渲染 */
function injectMailReader(){
if($('#mailOverlay'))return;
const ov=document.createElement('div');
ov.className='overlay mail-overlay';ov.id='mailOverlay';
ov.innerHTML=`<aside class="mail-reader" role="dialog" aria-modal="true" aria-label="邮件阅读">
<div class="mr-airmail"></div>
<header class="mr-head">
<button class="ibtn ripple" id="mrClose" title="关闭"><span data-ico="x"></span></button>
<span class="flex1"></span>
<button class="ibtn ripple" id="mrUnread" title="标为未读"><span data-ico="mail"></span></button>
<button class="ibtn ripple" id="mrArchive" title="归档"><span data-ico="archive"></span></button>
<button class="ibtn ripple danger-i" id="mrTrash" title="删除"><span data-ico="trash"></span></button>
<button class="ibtn ripple" id="mrRestore" title="恢复" hidden><span data-ico="restore"></span></button>
<button class="ibtn ripple danger-i" id="mrForever" title="彻底删除" hidden><span data-ico="trash"></span></button>
</header>
<div class="mr-scroll">
<div class="mr-letter">
<div class="mr-meta">
<div class="mr-stamp"><span id="mrStampInitial"></span></div>
<div class="mr-fromto">
<div class="mr-line"><span>${typeof t==='function'?t('发件人'):'发件人'}</span><b id="mrFrom"></b></div>
<div class="mr-line"><span>${typeof t==='function'?t('收件人'):'收件人'}</span><b id="mrTo"></b></div>
<div class="mr-line"><span>${typeof t==='function'?t('时间'):'时间'}</span><b id="mrDate"></b></div>
</div>
</div>
<h2 class="mr-subject" id="mrSubject"></h2>
<div class="mr-content md-view" id="mrContent"></div>
</div>
</div>
</aside>`;
document.body.appendChild(ov);
mailOverlay=ov;
if(typeof fillIcons==='function')fillIcons(ov);
}
function fillMailReader(m){
var el;
el=$('#mrFrom');if(el)el.textContent=m.from.name+' · '+m.from.address;
el=$('#mrTo');if(el)el.textContent=(typeof mailToName==='function'?mailToName(m):m.to.name)+' · '+m.to.address;
el=$('#mrDate');if(el)el.textContent=fmtFull(m.createdAt);
el=$('#mrSubject');if(el)el.textContent=(typeof mailSubject==='function'?mailSubject(m):m.subject);
el=$('#mrContent');if(el){var mb=(typeof mailBody==='function'?mailBody(m):m.body);el.innerHTML=md(mb)||'<p class="dim">无内容</p>';}
el=$('#mrStampInitial');if(el)el.textContent=(m.from.name||'云').slice(0,1);
var t=m.trashed;
el=$('#mrUnread');if(el)el.hidden=t;
el=$('#mrArchive');
if(el){el.hidden=t;el.title=m.archived?'取消归档':'归档';}
el=$('#mrTrash');if(el)el.hidden=t;
el=$('#mrRestore');if(el)el.hidden=!t;
el=$('#mrForever');if(el)el.hidden=!t;
}
function openMailReader(id){
const m=findMail(id);if(!m)return;
readingMail=id;
if(!m.read){m.read=true;persistMail();}
if(!mailOverlay)injectMailReader();
fillMailReader(m);
var mrScrollEl=mailOverlay?mailOverlay.querySelector('.mr-scroll'):null;
if(mrScrollEl)mrScrollEl.scrollTop=0;
if(mailOverlay)mailOverlay.classList.add('open');
document.body.classList.add('locked');
renderRail();renderBoard();
_applyMailScrollMemory(m);
}
/* 邮件滚动记忆:仅当总开关启用且邮件子开关启用时生效;
   恢复前经 needScrollRestore 短路无效恢复,与编辑器保持同一判定策略 */
function _applyMailScrollMemory(m){
if(!settings.scrollMemory||!settings.scrollMemoryMail)return;
var mrScrollEl=mailOverlay?mailOverlay.querySelector('.mr-scroll'):null;
if(!mrScrollEl)return;
var pos=typeof m.scroll==='number'?m.scroll:0;
if(pos<=0)return;
requestAnimationFrame(function(){
requestAnimationFrame(function(){
if(!mrScrollEl)return;
var maxScroll=mrScrollEl.scrollHeight-mrScrollEl.clientHeight;
if(!needScrollRestore(pos,mrScrollEl.scrollTop,maxScroll))return;
if(settings.scrollMemoryMode==='auto'){
mrScrollEl.scrollTo({top:pos,behavior:'smooth'});
}else{
toastAct('是否恢复到上次阅读位置?','恢复',function(){
if(mrScrollEl)mrScrollEl.scrollTo({top:pos,behavior:'smooth'});
});
}
});
});
}
/* 关闭邮件阅读器:释放顶部按钮(关闭/归档/删除等)的焦点,
   避免阅读器关闭后按钮残留在 activeElement 上 */
function closeMailReader(){
if(readingMail&&settings.scrollMemory&&settings.scrollMemoryMail){
var m=findMail(readingMail);
if(m){
var mrScrollEl=mailOverlay?mailOverlay.querySelector('.mr-scroll'):null;
/* 极小滚动位置归一为 0,避免下次打开时的无效恢复 */
if(mrScrollEl){
var st=mrScrollEl.scrollTop;
m.scroll=st>80?st:0;
}
persistMail();
}
}
readingMail=null;
if(mailOverlay)mailOverlay.classList.remove('open');
document.body.classList.remove('locked');
renderAll();
blurActive();
}
/* @endregion */