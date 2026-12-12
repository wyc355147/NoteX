/*
* @file       js/features/mail/mailBind.js
* @description 邮件模块事件绑定入口
* @version     2.1.1
*/
'use strict';
/* @region 初始化绑定 */
function bindMail(){
function _mailPressClear(){
if(_mailPressing){
_mailPressing.classList.remove('pressing');
_mailPressing.style.removeProperty('transform');
_mailPressing=null;
}
}
injectMailTopbar();injectMailReader();injectMailCtx();injectMailSelbar();
if(board){
board.addEventListener('click',e=>{
const mc=e.target.closest('.mail-card');
if(!mc)return;
/* 菜单打开时点击卡片:先关闭菜单,本次点击不进入后续处理;
   与该卡片点击的语义一致——用户此刻的意图是"关闭菜单",
   而非"打开邮件";与笔记菜单的处理范式保持一致 */
var mailCtxEl=$('#mailCtx');
if(mailCtxEl&&mailCtxEl.classList.contains('open')){
closeMailCtx();
return;
}
if(mailSelecting){toggleMailSel(mc.dataset.id);return;}
openMailReader(mc.dataset.id);
});
board.addEventListener('contextmenu',e=>{
const mc=e.target.closest('.mail-card');
if(!mc)return;
if(mailSelecting)return;
_mailPressClear();
openMailCtx(mc.dataset.id,e.clientX,e.clientY);
});
board.addEventListener('pointerdown',e=>{
/* 菜单打开时忽略 pointerdown:与笔记卡片同一防御策略;
   Android WebView 在长按识别完成后可能重发 pointerdown,
   若不加拦截,邮件卡片会重新添加 .pressing 与 inline transform,
   导致菜单打开期间卡片保持"转正+缩小"状态;
   菜单打开期间 board 层不响应任何 pointerdown */
var mailCtxEl=$('#mailCtx');
if(mailCtxEl&&mailCtxEl.classList.contains('open'))return;
const mc=e.target.closest('.mail-card');
if(mc&&e.pointerType==='touch'&&!mailSelecting){
_mailPressing=mc;
mc.classList.add('pressing');
mc.style.setProperty('transform','scale(.965)','important');
}
});
['pointerup','pointercancel'].forEach(ev=>board.addEventListener(ev,_mailPressClear));
}
var mailCtxEl=$('#mailCtx');
if(mailCtxEl){
mailCtxEl.addEventListener('click',e=>{
const b=e.target.closest('[data-ma]');if(!b)return;
const id=mailCtxId;closeMailCtx();
const m=findMail(id);if(!m)return;
switch(b.dataset.ma){
case 'select':enterMailSelect(id);break;
case 'toggleRead':m.read=!m.read;persistMail();renderAll();toast(m.read?'已标为已读':'已标为未读');break;
case 'archive':m.archived=!m.archived;persistMail();renderAll();toast(m.archived?'已归档':'已取消归档');break;
case 'del':mailToTrash(m);renderAll();break;
case 'restore':m.trashed=false;delete m.trashedAt;persistMail();renderAll();toast('已恢复');break;
case 'forever':
confirmDlg({title:'彻底删除',msg:'这封邮件将被永久删除，无法恢复。',ok:'永久删除',danger:true}).then(ok=>{
if(!ok)return;
if(m.slug)markMailSlugDeleted(m.slug);
mails=mails.filter(x=>x.id!==id);
persistMail();renderAll();toast('已彻底删除');
});break;
}
});
}
/* 菜单外部点击关闭:与笔记菜单同一防御策略;
   三重防御:菜单内不关、打开 400ms 内不关、落在卡片上不关;
   仅当 pointerdown 落在空白区域、侧栏、顶栏等明确"外部"位置时关闭 */
let _mailCtxClickBlocked=false;
document.addEventListener('pointerdown',e=>{
if(e.target.closest('#mailCtx'))return;
if(Date.now()-_mailCtxOpenedAt<400)return;
if(e.target.closest('.card, .mail-card'))return;
var mc=$('#mailCtx');
if(mc&&mc.classList.contains('open')){
_mailCtxClickBlocked=true;
setTimeout(function(){_mailCtxClickBlocked=false;},500);
closeMailCtx();
}
});
document.addEventListener('click',function(e){
if(_mailCtxClickBlocked){
e.stopPropagation();
e.preventDefault();
_mailCtxClickBlocked=false;
}
},true);
addEventListener('scroll',()=>{closeMailCtx();},true);
addEventListener('resize',()=>{closeMailCtx();});
_on($('#mrClose'),'click',closeMailReader);
if(mailOverlay){
_on(mailOverlay,'click',e=>{if(e.target===mailOverlay)closeMailReader();});
}
_on($('#mrUnread'),'click',()=>{
const m=findMail(readingMail);if(!m)return;
m.read=false;persistMail();closeMailReader();toast('已标为未读');
});
_on($('#mrArchive'),'click',()=>{
const m=findMail(readingMail);if(!m)return;
m.archived=!m.archived;persistMail();closeMailReader();toast(m.archived?'已归档':'已取消归档');
});
_on($('#mrTrash'),'click',()=>{
const m=findMail(readingMail);if(!m)return;
mailToTrash(m);closeMailReader();
});
_on($('#mrRestore'),'click',()=>{
const m=findMail(readingMail);if(!m)return;
m.trashed=false;delete m.trashedAt;persistMail();closeMailReader();toast('已恢复');
});
_on($('#mrForever'),'click',async()=>{
const m=findMail(readingMail);if(!m)return;
const ok=await confirmDlg({title:'彻底删除',msg:'这封邮件将被永久删除，无法恢复。',ok:'永久删除',danger:true});
if(!ok)return;
if(m.slug)markMailSlugDeleted(m.slug);
mails=mails.filter(x=>x.id!==readingMail);
persistMail();closeMailReader();toast('已彻底删除');
});
_on($('#selCancel'),'click',()=>{if(mailSelecting)exitMailSelect();});
_on($('#selAll'),'click',()=>{
if(!mailSelecting)return;
const vis=visibleMails().map(m=>m.id);
if(mailSelected.size>=vis.length){exitMailSelect();return;}
vis.forEach(id=>mailSelected.add(id));
board.querySelectorAll('.mail-card').forEach(c=>c.classList.toggle('selected',mailSelected.has(c.dataset.id)));
updateMailSelbar();
});
_on($('#selMailRead'),'click',()=>{
const ms=[...mailSelected].map(findMail).filter(Boolean);if(!ms.length)return;
const allRead=ms.every(m=>m.read);
ms.forEach(m=>{m.read=!allRead;});
persistMail();renderAll();exitMailSelect();
toast(allRead?(typeof t==='function'?t('已标记 {n} 封为未读',{n:ms.length}):`已标记 ${ms.length} 封为未读`):(typeof t==='function'?t('已标记 {n} 封为已读',{n:ms.length}):`已标记 ${ms.length} 封为已读`));
});
_on($('#selMailArchive'),'click',()=>{
const ms=[...mailSelected].map(findMail).filter(Boolean);if(!ms.length)return;
const isArchiveView=mailView==='archive';
ms.forEach(m=>{m.archived=!isArchiveView;});
persistMail();exitMailSelect();renderAll();
toast(isArchiveView?(typeof t==='function'?t('已取消归档 {n} 封邮件',{n:ms.length}):`已取消归档 ${ms.length} 封邮件`):(typeof t==='function'?t('已归档 {n} 封邮件',{n:ms.length}):`已归档 ${ms.length} 封邮件`));
});
_on($('#selMailDel'),'click',()=>{
const ms=[...mailSelected].map(findMail).filter(Boolean);if(!ms.length)return;
ms.forEach(m=>{m.trashed=true;m.trashedAt=Date.now();});
persistMail();exitMailSelect();renderAll();
toastAct(typeof t==='function'?t('已将 {n} 封邮件移入回收站',{n:ms.length}):`已将 ${ms.length} 封邮件移入回收站`,'撤销',()=>{
ms.forEach(m=>{m.trashed=false;delete m.trashedAt;});
persistMail();renderAll();
});
});
_on($('#selMailRestore'),'click',()=>{
const ms=[...mailSelected].map(findMail).filter(Boolean);if(!ms.length)return;
ms.forEach(m=>{m.trashed=false;delete m.trashedAt;});
persistMail();exitMailSelect();renderAll();toast(typeof t==='function'?t('已恢复 {n} 封邮件',{n:ms.length}):`已恢复 ${ms.length} 封邮件`);
});
_on($('#selMailForever'),'click',async()=>{
const c=mailSelected.size;
const ok=await confirmDlg({title:'彻底删除',msg:(typeof t==='function'?t('选中的 {n} 封邮件将被永久删除,无法恢复。',{n:c}):`选中的 ${c} 封邮件将被永久删除,无法恢复。`),ok:'永久删除',danger:true});
if(!ok)return;
[...mailSelected].forEach(id=>{
const m=findMail(id);
if(m&&m.slug)markMailSlugDeleted(m.slug);
});
mails=mails.filter(m=>!mailSelected.has(m.id));
persistMail();exitMailSelect();renderAll();toast('已彻底删除');
});
}
/* @endregion */