/*
* @file       js/features/mail/mailMenus.js
* @description 邮件长按菜单与多选栏注入
* @version     1.0.0
*/
'use strict';
/* @region 邮件长按菜单 */
function injectMailCtx(){
if($('#mailCtx'))return;
const mc=document.createElement('div');
mc.className='ctx';mc.id='mailCtx';mc.dataset.mode='mail';
mc.innerHTML=`
<button class="mo ripple" data-ma="select"><span data-ico="multi"></span>多选</button>
<button class="mo ripple mail-ctx-normal" data-ma="toggleRead"><span data-ico="mail"></span><span id="mailCtxReadTxt">标记已读</span></button>
<button class="mo ripple mail-ctx-normal" data-ma="archive"><span data-ico="archive"></span><span id="mailCtxArchiveTxt">归档</span></button>
<hr class="ctx-sep">
<button class="mo ripple danger mail-ctx-normal" data-ma="del"><span data-ico="trash"></span>删除</button>
<button class="mo ripple mail-ctx-trash" data-ma="restore"><span data-ico="restore"></span>恢复</button>
<button class="mo ripple danger mail-ctx-trash" data-ma="forever"><span data-ico="trash"></span>彻底删除</button>`;
document.body.appendChild(mc);
fillIcons(mc);
}
/* 邮件菜单打开时间戳:与笔记菜单同一防御策略,详见 menus.js 的说明 */
let _mailCtxOpenedAt=0;
function openMailCtx(id,x,y){
mailCtxId=id;
const m=findMail(id);if(!m)return;
const mc=$('#mailCtx');if(!mc)return;
mc.dataset.mode=m.trashed?'mail-trash':'mail';
var rt=$('#mailCtxReadTxt');
if(rt)rt.textContent=m.read?'标记未读':'标记已读';
var at=$('#mailCtxArchiveTxt');
if(at)at.textContent=m.archived?'取消归档':'归档';
const mw=mc.offsetWidth,mh=mc.offsetHeight;
const vw=innerWidth,vh=innerHeight,gap=8;
let px,py,ox,oy;
if(x+mw+gap<=vw){px=x;ox='left';}
else if(x-mw-gap>=0){px=x-mw;ox='right';}
else{px=Math.max(gap,vw-mw-gap);ox='right';}
if(y+mh+gap<=vh){py=y;oy='top';}
else if(y-mh-gap>=0){py=y-mh;oy='bottom';}
else{py=Math.max(gap,vh-mh-gap);oy='bottom';}
mc.style.left=px+'px';mc.style.top=py+'px';
mc.style.transformOrigin=oy+' '+ox;
mc.classList.add('open');
_mailCtxOpenedAt=Date.now();
var cardEl=board.querySelector('.mail-card[data-id="'+id+'"]');
if(cardEl&&typeof ctxFocusOn==='function')ctxFocusOn(cardEl);
}
function closeMailCtx(){
const mc=$('#mailCtx');
if(mc)mc.classList.remove('open');
if(typeof ctxFocusOff==='function')ctxFocusOff();
}
/* @endregion */
/* @region 邮件多选 */
function injectMailSelbar(){
if($('#selMailGroup'))return;
const selbar=$('.selbar');
if(!selbar)return;
const g1=document.createElement('span');
g1.className='sel-group sel-mail';g1.id='selMailGroup';
g1.innerHTML=`
<button class="ibtn ripple" id="selMailRead" title="标记已读"><span data-ico="mail"></span></button>
<button class="ibtn ripple" id="selMailArchive" title="归档"><span data-ico="archive"></span></button>
<button class="ibtn ripple danger-i" id="selMailDel" title="删除"><span data-ico="trash"></span></button>`;
const g2=document.createElement('span');
g2.className='sel-group sel-mail-trash';g2.id='selMailTrashGroup';
g2.innerHTML=`
<button class="ibtn ripple" id="selMailRestore" title="恢复"><span data-ico="restore"></span></button>
<button class="ibtn ripple danger-i" id="selMailForever" title="彻底删除"><span data-ico="trash"></span></button>`;
selbar.appendChild(g1);
selbar.appendChild(g2);
fillIcons(selbar);
}
function enterMailSelect(id){
mailSelecting=true;mailSelected.clear();mailSelected.add(id);
document.body.classList.add('mail-selecting');
document.body.classList.toggle('mail-trash-mode',mailView==='trash');
const card=board.querySelector(`.mail-card[data-id="${id}"]`);
if(card)card.classList.add('selected');
var archBtn=$('#selMailArchive');
if(archBtn)archBtn.title=mailView==='archive'?'取消归档':'归档';
updateMailSelbar();
}
function exitMailSelect(){
mailSelecting=false;mailSelected.clear();
document.body.classList.remove('mail-selecting','mail-trash-mode');
board.querySelectorAll('.mail-card.selected').forEach(c=>c.classList.remove('selected'));
}
function toggleMailSel(id){
if(mailSelected.has(id))mailSelected.delete(id);else mailSelected.add(id);
if(!mailSelected.size){exitMailSelect();return;}
const card=board.querySelector(`.mail-card[data-id="${id}"]`);
if(card)card.classList.toggle('selected',mailSelected.has(id));
updateMailSelbar();
}
function updateMailSelbar(){
selCount.textContent=`已选 ${mailSelected.size} 封`;
}
/* @endregion */