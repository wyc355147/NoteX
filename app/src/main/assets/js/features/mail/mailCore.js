/*
* @file       js/features/mail/mailCore.js
* @description 邮件状态、持久化、种子初始化、搜索、看板渲染与顶栏注入
* @version     1.2.0
*/
'use strict';
/* @region 模块说明 */
/* 本模块聚合邮件的"数据层"与"呈现层":
   - 状态与持久化(mailView / readingMail / mails / persistMail);
   - 种子初始化与搜索;
   - 看板渲染(mailCardHTML / renderMailBoard / updateMailTopbar);
   - 顶栏视图切换工具注入;
   邮件阅读器、长按菜单、多选栏与事件绑定仍保留独立模块,
   因为它们的职责边界(交互 / 生命周期)与数据呈现正交。

   v1.0.1 变更:
   - 隐私模式下 mailsReady 短路返回 Promise.resolve(mails),
     mails 保持为空数组,不加载主系统邮件种子,不写 mailsDB;
   - 这样隐私系统中的邮箱导航虽然被隐私适配隐藏,
     但底层内存亦不含任何主系统邮件数据,语义完全隔离;
   - mailUnread() 在隐私模式返回 0,renderRail 的 #countMail 角标自然隐藏,
     消除此前角标可能在状态切换瞬间闪现的缺陷。 */
/* @endregion */
/* @region 邮件状态与持久化 */
let mailView='inbox';
let readingMail=null;
let mailQuery='';
let mailSelecting=false;
const mailSelected=new Set();
let mailCtxId=null;
let _mailPressing=null;
let _mailTrashBackup=null;
const findMail=id=>mails.find(m=>m.id===id);
/* 邮件持久化走 mailsDB 异步写回:与笔记一致的回退策略;
追加 catch 兜底:mailsDB.save 内部虽有回退通道,但若 Promise 链本身断裂,
此处将数据强制写入 localStorage 作为最后一道安全网 */
function persistMail(){
mailsDB.save(mails).catch(function(){try{store.set('mails',mails);}catch(_){}});
}
function mailDeletedSlugs(){return store.get('mailsDeleted',[]);}
function markMailSlugDeleted(slug){
const arr=mailDeletedSlugs();
if(!arr.includes(slug)){arr.push(slug);store.set('mailsDeleted',arr);}
}
function mailUnread(){
return mails.filter(m=>!m.read&&!m.trashed&&!m.archived).length;
}
function mailKindLabel(k){
return ({system:'系统',update:'更新',notify:'通知'})[k]||'邮件';
}
/* @endregion */
/* @region 邮件种子与初始化 */
/* 邮件走 IndexedDB 异步存储:加载期先置空数组保证全业务模块引用安全,
真实数据由 mailsDB.load() 填充,并保证在 bootApp 渲染前完成;
采用合并写入(按 id 去重追加)而非整数组覆盖,
加载窗口内发生的任何用户操作均不会被丢弃;
本地副本清理与双源一致性由 kvDB 内部统一接管(存储层权威策略),
本层不再处理 localStorage 副本,避免重复职责;
隐私模式下短路:直接返回 Promise.resolve(mails),mails 恒为空数组,
不加载任何主系统邮件数据,与"隐私系统完全独立"的语义一致;
下游代码 await mailsReady 的逻辑不受影响,只是 mails 为空,
mailUnread() 等消费方自然得到 0,无需额外分支 */
let mails=[];
const mailsReady=(function(){
if(typeof window.__PRIVACY_MODE__!=='undefined'&&window.__PRIVACY_MODE__){
return Promise.resolve(mails);
}
return mailsDB.load().then(function(arr){
const src=Array.isArray(arr)?arr.slice():[];
const deleted=mailDeletedSlugs();
const have=new Set(src.map(function(m){return m.slug;}));
const now=Date.now();
(window.MAIL_SEEDS||[]).forEach(function(def){
if(have.has(def.slug)||deleted.includes(def.slug))return;
src.push(Object.assign({},def,{
id:uid(),createdAt:def.createdAt||now,
read:false,archived:false,trashed:false,trashedAt:null
}));
});
src.sort(function(a,b){return b.createdAt-a.createdAt;});
/* 联系邮箱迁移:早期种子邮件把发件地址写成 163 邮箱,协议更新后统一为 petalmail。
   邮件早已按 slug 落库,改种子文件对老用户无效,所以在这里就地纠正已存数据:
   只改 from.address,不动 id/slug/正文/已读状态,去重与排序都不受影响。 */
src.forEach(function(m){
if(m&&m.from&&typeof m.from.address==='string'&&m.from.address==='wyc_355147@163.com'){
m.from.address='wyc_355147@petalmail.com';
}
});
/* 合并写入:保护加载窗口内可能已发生的用户操作 */
const existingIds=new Set(mails.map(function(m){return m.id;}));
src.forEach(function(m){if(!existingIds.has(m.id))mails.push(m);});
mailsDB.save(mails);
return mails;
}).catch(function(e){
/* 加载或迁移异常:以当前内存状态为准启动,避免启动流程被 await 阻断 */
if(typeof console!=='undefined'&&console.warn){
console.warn('[mail] 邮件加载异常,已以当前内存状态启动:',e);
}
return mails;
});
})();
/* @endregion */
/* @region 邮件个性化（账户昵称适配） */
/* 内置邮件是"工作室 → 用户"的通知信,正文开头的"您好"是在问候收件人(用户本人),
   但种子文件写死成通用称呼,没有接上账户系统的昵称。这里在【渲染层】注入昵称:
   - 不回写 m.body:老用户邮件早已按 slug 去重落进 IndexedDB,改种子无效;
     备份序列化(backupFormat.js)直接存 m.body,若入库替换会把昵称带给别的设备,
     渲染层替换则备份里始终是模板原文,跨设备恢复后按各自昵称重新渲染;
   - 昵称走 MePage.getName()(profile.js 加载顺序晚于 mailCore,故运行时才取);
   - 默认昵称"笔记用户"不注入,否则"您好，笔记用户"反而生硬,退化为通用"您好";
   - 昵称经 markdown 转义后再塞进正文,避免 * _ [ ] 等被 markdown-it 当语法解析;
   - 替换幂等:同一封邮件多次渲染不会重复叠加昵称。 */
/* 内置邮件按当前语言渲染主题/正文:
   种子文件的 i18n 文案(见 mails/v100.js)不写入库,只用于渲染;
   备份里始终是中文模板,跨设备恢复后按各自语言重新渲染。
   用户自己写的邮件没有 i18n 字段,原样返回。 */
function _mailSeedDef(m){
try{
if(!m||!m.slug||typeof window==='undefined'||!window.MAIL_SEEDS)return null;
for(var i=0;i<window.MAIL_SEEDS.length;i++){
var d=window.MAIL_SEEDS[i];
if(d&&d.slug===m.slug)return d;
}
}catch(e){}
return null;
}
function _mailI18n(m,field){
try{
var lang=typeof i18nLang==='function'?i18nLang():'zh';
if(!lang||lang==='zh')return '';
var def=_mailSeedDef(m);
var pack=(def&&def.i18n)||(m&&m.i18n)||null;
if(!pack||!pack[lang])return '';
var v=pack[lang][field];
return typeof v==='string'?v:'';
}catch(e){return '';}
}
function mailSubject(m){
var v=_mailI18n(m,'subject');
return v||(m&&m.subject)||'';
}
function mailUserName(){
if(typeof MePage==='undefined'||!MePage||typeof MePage.getName!=='function')return '';
var n=String(MePage.getName()||'').trim();
if(!n||n==='笔记用户')return '';
return n;
}
function mailEscapeMd(s){
return String(s||'').replace(/([\\`*_{}\[\]()#+\-.!|>~])/g,'\\$1');
}
function mailBody(m){
var raw=_mailI18n(m,'body')||((m&&m.body)||'');
var name=mailUserName();
if(!name)return raw;
var safe=mailEscapeMd(name);
/* 只把开头的"您好[，,]"(含老模板的英文逗号)换成"您好，昵称，",
   原句其余部分(如"Note 𝗫 正式与您见面了。")原样保留;
   幂等:若开头已是"您好，当前昵称"，直接返回原文,避免多次渲染叠加。 */
var prefix=new RegExp('^您好[，,]\\s*'+safe.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'[，,]\\s*');
if(prefix.test(raw))return raw;
return raw.replace(/^您好[，,]?\s*/,'您好，'+safe+'，');
}
function mailToName(m){
var to=(m&&m.to&&m.to.name)||'';
var name=mailUserName();
return (to==='Note 𝗫 用户'&&name)?name:to;
}
/* @endregion */
/* @region 邮件搜索 */
function searchMails(q){
q=q.trim().toLowerCase();if(!q)return[];
return mails.filter(m=>!m.trashed&&(m.subject+' '+m.body+' '+m.from.name).toLowerCase().includes(q))
.sort((a,b)=>b.createdAt-a.createdAt);
}
/* @endregion */
/* @region 邮件看板渲染 */
function visibleMails(){
let arr;
if(mailQuery){arr=searchMails(mailQuery);}
else if(mailView==='trash'){arr=mails.filter(m=>m.trashed);}
else if(mailView==='archive'){arr=mails.filter(m=>m.archived&&!m.trashed);}
else{arr=mails.filter(m=>!m.trashed&&!m.archived);}
arr.sort((a,b)=>b.createdAt-a.createdAt);
return arr;
}
function mailCardHTML(m,i){
const d=new Date(m.createdAt);
let tilt=0;
if(typeof m.tilt==='number'){
tilt=m.tilt;
}else{
let hash=0;
const str=m.slug||m.id;
for(let k=0;k<str.length;k++){hash=((hash<<5)-hash)+str.charCodeAt(k);hash|=0;}
tilt=((Math.abs(hash)%300)/100)-1.5;
}
const delay=Math.min(i,10)*30;
const unread=!m.read;
const initial=(m.from.name||'云').slice(0,1);
const sel=mailSelected.has(m.id)?'selected':'';
return `<article class="mail-card ripple ${unread?'is-unread':''} ${sel}" data-id="${m.id}" style="--tilt:${tilt}deg;--d:${delay}ms">
<i class="mck">${CHECK}</i>
<div class="mail-airmail"></div>
<div class="mail-head">
<div class="mail-postmark"><b>${pad(d.getMonth()+1)}<br>${pad(d.getDate())}</b><i>${d.getFullYear()}</i></div>
<div class="mail-stamp"><span>${esc(initial)}</span></div>
</div>
<div class="mail-body">
<h3 class="mail-subject">${esc(mailSubject(m))}</h3>
<p class="mail-ex">${esc(excerpt(mailBody(m)))||'<span class="dim">无内容</span>'}</p>
</div>
<footer class="mail-foot">
<span class="mail-from">${esc(m.from.name)}</span>
<span class="mail-kind">${mailKindLabel(m.kind)}</span>
</footer>
${unread?'<span class="mail-unread" title="未读"></span>':''}
</article>`;
}
function emptyMailState(){
if(mailQuery){
return `<div class="empty"><div class="empty-orb"></div><h2>没有匹配的邮件</h2><p>没有匹配「${esc(mailQuery)}」的邮件。</p></div>`;
}
const map={
inbox:['收件箱是空的','新的消息会在这里出现。'],
archive:['没有归档邮件','归档的邮件会在这里保存。'],
trash:['回收站是空的','删除的邮件会在这里保留。']
};
const t=map[mailView]||map.inbox;
return `<div class="empty"><div class="empty-orb"></div><h2>${t[0]}</h2><p>${t[1]}</p></div>`;
}
function renderMailBoard(){
board.dataset.view='grid';
updateMailTopbar();
const list=visibleMails();
if(!list.length){board.innerHTML=emptyMailState();return;}
let label;
if(mailQuery)label='搜索结果';
else label=mailView==='trash'?'回收站':mailView==='archive'?'归档':'收件箱';
let extra='';
if(!mailQuery){
if(mailView==='trash'){
extra=`<button class="sec-act ripple" id="mailEmptyTrash">清空</button>`;
}else{
if(list.some(m=>!m.read))extra=`<button class="sec-act ripple" id="mailMarkAllRead">一键已读</button>`;
}
}
board.innerHTML=`<div class="sec-label"><b>${label}</b><i></i>${extra}</div>
<div class="mail-grid">${list.map(mailCardHTML).join('')}</div>`;
const emptyBtn=$('#mailEmptyTrash');
if(emptyBtn){
_on(emptyBtn,'click',()=>{
const trashed=mails.filter(m=>m.trashed);
if(!trashed.length){toast('回收站已经是空的');return;}
confirmDlg({title:'清空回收站',msg:(typeof t==='function'?t('将永久删除 {n} 封邮件,此操作无法撤销。',{n:trashed.length}):`将永久删除 ${trashed.length} 封邮件,此操作无法撤销。`),ok:'清空',danger:true}).then(ok=>{
if(!ok)return;
trashed.forEach(m=>{if(m.slug)markMailSlugDeleted(m.slug);});
mails=mails.filter(m=>!m.trashed);
persistMail();renderAll();toast('已清空回收站');
});
});
}
const markReadBtn=$('#mailMarkAllRead');
if(markReadBtn){
_on(markReadBtn,'click',()=>{
let c=0;
list.forEach(m=>{if(!m.read){m.read=true;c++;}});
if(c){persistMail();renderAll();toast(typeof t==='function'?t('已将 {n} 封邮件标为已读',{n:c}):`已将 ${c} 封邮件标为已读`);}
});
}
}
function updateMailTopbar(){
const seg=$('#mailViewSeg');
if(seg&&seg.setByValue)seg.setByValue(mailView);
}
/* @endregion */
/* @region 顶栏邮箱工具注入 */
/* 邮件视图切换(收件箱/归档/回收站)属于用户主动切换,
   应在切换后播放入场动画;
   设置 _boardAnimate=true 使 renderBoard 移除 board-static,
   触发 mailIn 动画,与笔记视图切换的动画语义保持一致;
   typeof 防御:mail.js 加载早于 render.js 定义 _boardAnimate 的极端情况下,
   跳过设置,邮件卡片保持 board-static 状态无动画,但功能正常;
   隐私模式下该函数仍可能被调用(虽然邮箱入口已被隐藏),
   但 mails 为空,segment 的切换不会触发任何视觉变化,安全无害 */
function injectMailTopbar(){
if($('#mailViewSeg'))return;
const tools=$('.topbar .tools');
if(!tools)return;
const seg=document.createElement('div');
seg.className='seg seg-sm';
seg.id='mailViewSeg';
seg.innerHTML=`<i class="seg-thumb"></i>
<button data-value="inbox" class="is-on">收件箱</button>
<button data-value="archive">归档</button>
<button data-value="trash">回收站</button>`;
tools.appendChild(seg);
makeSeg(seg,v=>{
mailView=v;
mailQuery='';
if(typeof _boardAnimate!=='undefined')_boardAnimate=true;
renderBoard();
});
}
/* @endregion */
/* @region 邮件操作 */
function mailToTrash(m){
m.trashed=true;m.trashedAt=Date.now();persistMail();
_mailTrashBackup=[m.id];
toastAct('邮件已移入回收站','撤销',()=>{
if(!_mailTrashBackup)return;
_mailTrashBackup.forEach(id=>{
var rm=findMail(id);
if(rm){rm.trashed=false;delete rm.trashedAt;}
});
_mailTrashBackup=null;
persistMail();renderAll();toast('已撤销删除');
});
}
function undoMailTrashBatch(){
if(!_mailTrashBackup||!_mailTrashBackup.length)return;
_mailTrashBackup.forEach(id=>{
var m=findMail(id);
if(m){m.trashed=false;delete m.trashedAt;}
});
_mailTrashBackup=null;
persistMail();renderAll();toast('已撤销删除');
}
/* @endregion */
/* @region 系统通知邮件 */
/* 供"必须让用户看到"的一次性通知使用(如协议更新说明):
   - 按 slug 幂等:同 slug 已存在、或已被用户删除,都不再投递,
     因此调用方可以在每次启动时直接调用,不会重复堆积;
   - 走与种子邮件同一条落库路径(persistMail → mailsDB → 备份),与其它邮件一致;
   - 投递后刷新看板、顶栏角标与左侧导航计数,用户不必切换页面才看到未读;
   - 隐私模式(privacy.html)不加载主系统邮件,mails 恒为空,这里直接返回 false,
     与"隐私系统完全独立"的语义一致。 */
function mailNotifySystem(def){
if(!def||!def.slug)return false;
if(typeof window.__PRIVACY_MODE__!=='undefined'&&window.__PRIVACY_MODE__)return false;
try{
if(mails.some(function(m){return m.slug===def.slug;}))return false;
if(mailDeletedSlugs().includes(def.slug))return false;
var now=Date.now();
mails.unshift(Object.assign({
id:uid(),
slug:def.slug,
createdAt:now,
read:false,
archived:false,
trashed:false,
trashedAt:null,
kind:def.kind||'system',
tags:def.tags||['更新'],
from:def.from||{name:'白云工作室-BaiyunStudio',address:'wyc_355147@petalmail.com'},
to:def.to||{name:'Note 𝗫 用户',address:'you@notex.local'},
meta:{version:def.meta&&def.meta.version?def.meta.version:''}
},def));
mails.sort(function(a,b){return b.createdAt-a.createdAt;});
persistMail();
try{if(typeof renderAll==='function')renderAll();}catch(_){}
return true;
}catch(e){return false;}
}
/* @endregion */