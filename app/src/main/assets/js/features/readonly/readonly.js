/*
* @file       js/features/readonly/readonly.js
* @description 回收站只读查看器：预览渲染与三个点菜单
* @version     1.3.5
*/
'use strict';
/* @region 只读查看器注入 */
function injectRoReader(){
if($('#roOverlay'))return;
const ov=document.createElement('div');
ov.className='overlay ro-overlay';ov.id='roOverlay';
ov.innerHTML=`<aside class="ro-reader" role="dialog" aria-modal="true" aria-label="笔记只读查看">
<header class="ro-head">
<span class="flex1"></span>
<button class="ibtn ripple" id="roMore" title="更多操作"><span data-ico="more"></span></button>
<button class="ibtn ripple" id="roClose" title="关闭"><span data-ico="x"></span></button>
</header>
<div class="ro-scroll" id="roScroll">
<div class="ro-letter">
<h2 class="ro-title" id="roTitle"></h2>
<div class="ro-meta" id="roMeta"></div>
<div class="ro-content md-view" id="roContent"></div>
</div>
</div>
</aside>`;
document.body.appendChild(ov);
if(typeof fillIcons==='function')fillIcons(ov);
}
/* @endregion */
/* @region 只读查看器菜单注入 */
function injectRoCtx(){
if($('#roCtx'))return;
const mc=document.createElement('div');
mc.className='ctx';mc.id='roCtx';
mc.innerHTML=`
<button class="mo ripple" data-ro="restore"><span data-ico="restore"></span>恢复</button>
<hr class="ctx-sep">
<button class="mo ripple danger" data-ro="forever"><span data-ico="trash"></span>彻底删除</button>`;
document.body.appendChild(mc);
if(typeof fillIcons==='function')fillIcons(mc);
}
/* @endregion */
/* @region 只读查看器逻辑 */
let roId=null;
/* 异步渲染取消令牌:切换笔记/关闭查看器时置 cancelled */
let _roRenderToken=null;
function _cancelRoRender(){
if(_roRenderToken){_roRenderToken.cancelled=true;_roRenderToken=null;}
}
function openRoReader(id){
const n=find(id);if(!n||!n.trashed)return;
roId=id;
if(!$('#roOverlay'))injectRoReader();
if(!$('#roCtx'))injectRoCtx();
const titleEl=$('#roTitle');
if(titleEl)titleEl.textContent=n.title||'未命名笔记';
const metaEl=$('#roMeta');
if(metaEl){
const c=(n.body||'').replace(/\s+/g,'').length;
metaEl.innerHTML=
`<span>创建于 ${fmtFull(n.createdAt)}</span>
<span>更新于 ${fmtFull(n.updatedAt)}</span>`+
(n.trashedAt?`<span>删除于 ${fmtFull(n.trashedAt)}</span>`:'')+
`<span>${c} 字符</span>`+
((Array.isArray(n.tags)&&n.tags.length)?n.tags.map(t=>`<span>#${esc(t)}</span>`).join(''):'');
}
/* 预览渲染改用分块异步方案:
   回收站笔记可能是超长文档(被删除的长文/日志),
   同步 md() 会阻塞主线程,用户在回收站查看时 UI 冻结;
   改用 mdAsync 分块渲染,渐进式呈现内容,主线程不完全冻结;
   与 editor.js 的预览渲染保持同一策略,行为一致 */
const contentEl=$('#roContent');
if(contentEl){
_cancelRoRender();
if(!n.body){
contentEl.innerHTML='<p class="dim">暂无内容</p>';
}else{
contentEl.innerHTML='<p class="dim">渲染中…</p>';
var token={cancelled:false};
_roRenderToken=token;
mdAsync(n.body,function(partial){
if(token.cancelled)return;
contentEl.innerHTML=partial||'<p class="dim">暂无内容</p>';
},token).then(function(html){
if(token.cancelled)return;
contentEl.innerHTML=html||'<p class="dim">暂无内容</p>';
if(_roRenderToken===token)_roRenderToken=null;
}).catch(function(){
if(token.cancelled)return;
contentEl.innerHTML='<p class="dim">渲染失败</p>';
if(_roRenderToken===token)_roRenderToken=null;
});
}
}
const ov=$('#roOverlay');
if(ov)ov.classList.add('open');
document.body.classList.add('locked');
const scrollEl=$('#roScroll');
if(scrollEl)scrollEl.scrollTop=0;
_applyRoScrollMemory(n);
}
/* 滚动记忆恢复:与编辑器保持同一判定策略,经 needScrollRestore 短路无效恢复 */
function _applyRoScrollMemory(n){
if(!settings.scrollMemory||!settings.scrollMemoryTrash)return;
const scrollEl=$('#roScroll');
if(!scrollEl)return;
const pos=typeof n.scroll==='number'?n.scroll:0;
if(pos<=0)return;
requestAnimationFrame(function(){
requestAnimationFrame(function(){
if(!scrollEl)return;
var maxScroll=scrollEl.scrollHeight-scrollEl.clientHeight;
if(!needScrollRestore(pos,scrollEl.scrollTop,maxScroll))return;
if(settings.scrollMemoryMode==='auto'){
scrollEl.scrollTo({top:pos,behavior:'smooth'});
}else{
toastAct('是否恢复到上次阅读位置?','恢复',function(){
if(scrollEl)scrollEl.scrollTo({top:pos,behavior:'smooth'});
});
}
});
});
}
/* 关闭只读查看器:释放顶部按钮焦点,避免查看器关闭后按钮残留描边;
   同时取消进行中的异步渲染,避免在关闭后回写 DOM */
function closeRoReader(){
const n=find(roId);
if(n&&settings.scrollMemory&&settings.scrollMemoryTrash){
const scrollEl=$('#roScroll');
/* 极小滚动位置归一为 0,避免下次打开时的无效恢复 */
if(scrollEl){
var st=scrollEl.scrollTop;
n.scroll=st>80?st:0;
}
persist();
}
_cancelRoRender();
roId=null;
const ov=$('#roOverlay');
if(ov)ov.classList.remove('open');
document.body.classList.remove('locked');
renderAll();
blurActive();
}
/* @endregion */
/* @region 只读查看器事件绑定 */
/* 只读菜单打开时间戳:与 noteCtx/mailCtx/railCtx/backupCtx 同一防御策略;
   只读查看器的"更多操作"由点击 roMore 按钮触发(非长按),
   但为统一防御范式并覆盖未来可能的交互调整,同样加入时序防御 */
let _roCtxOpenedAt=0;
function bindRo(){
injectRoReader();
injectRoCtx();
_on($('#roClose'),'click',closeRoReader);
_on($('#roOverlay'),'click',e=>{if(e.target===$('#roOverlay'))closeRoReader();});
_on($('#roMore'),'click',e=>{
e.stopPropagation();
const mc=$('#roCtx');
if(!mc)return;
if(mc.classList.contains('open')){mc.classList.remove('open');return;}
const r=e.currentTarget.getBoundingClientRect();
const mw=mc.offsetWidth,mh=mc.offsetHeight;
const vw=innerWidth,vh=innerHeight,gap=8;
let px,py,ox,oy;
if(r.right+mw+gap<=vw){px=r.right-mw;ox='right';}
else if(r.left-mw-gap>=0){px=r.left-mw;ox='right';}
else{px=Math.max(gap,vw-mw-gap);ox='right';}
if(r.bottom+mh+gap<=vh){py=r.bottom+gap;oy='top';}
else if(r.top-mh-gap>=0){py=r.top-mh-gap;oy='bottom';}
else{py=Math.max(gap,vh-mh-gap);oy='bottom';}
mc.style.left=px+'px';mc.style.top=py+'px';
mc.style.transformOrigin=oy+' '+ox;
mc.classList.add('open');
_roCtxOpenedAt=Date.now();
});
_on($('#roCtx'),'click',e=>{
const btn=e.target.closest('[data-ro]');
if(!btn)return;
const mc=$('#roCtx');
if(mc)mc.classList.remove('open');
const act=btn.dataset.ro;
const n=find(roId);
if(!n)return;
if(act==='restore'){
restoreNote(roId);
closeRoReader();
}else if(act==='forever'){
const id=roId;
delForever(id).then(function(){
if(!find(id))closeRoReader();
});
}
});
/* 菜单外部点击关闭:三重防御与 noteCtx/mailCtx 一致;
   roMore 按钮本身也视为"触发器",不在 pointerdown 阶段关闭,
   由 click 处理器的 toggle 逻辑接管 */
document.addEventListener('pointerdown',e=>{
const mc=$('#roCtx');
if(mc&&mc.classList.contains('open')&&!e.target.closest('#roCtx')&&!e.target.closest('#roMore')){
if(Date.now()-_roCtxOpenedAt<400)return;
mc.classList.remove('open');
}
});
addEventListener('scroll',()=>{
const mc=$('#roCtx');
if(mc)mc.classList.remove('open');
},true);
addEventListener('resize',()=>{
const mc=$('#roCtx');
if(mc)mc.classList.remove('open');
});
}
bindRo();
/* @endregion */