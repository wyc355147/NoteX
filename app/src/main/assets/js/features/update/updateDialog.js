/*
* @file       js/features/update/updateDialog.js
* @description 更新弹窗与关于页下载进度卡：发行说明渲染、下载进度、暂停/取消/安装交互。
*              只负责呈现，所有状态与动作由 updateChecker.js 注入（handlers）。
*              弹窗与进度卡共用同一份进度快照，避免两处数字不一致。
* @version    1.2.0
*/
'use strict';
/* @region 轻量 Markdown 渲染 */
/* 发行说明来自 Release body（Markdown）。这里不做完整解析器：
   只支持标题、有序/无序列表、引用、粗体、行内代码与链接；
   其余一律按纯文本转义输出——既覆盖发行说明的常见写法，
   也保证任何被注入的 HTML/脚本都只会以文本形式出现（先整体转义，再还原标记）。 */
function _udEsc(s){
return String(s==null?'':s)
.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}
function _udInline(s){
/* 入参已经过 _udEsc，此处只把标记语法还原成标签 */
s=s.replace(/`([^`]+)`/g,'<code>$1</code>');
s=s.replace(/\*\*([^*]+)\*\*/g,'<strong>$1</strong>');
s=s.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g,
'<a href="$2" data-ud-ext="1" rel="noopener noreferrer">$1</a>');
return s;
}
function updRenderMarkdown(text){
var src=String(text||'').replace(/\r\n?/g,'\n');
/* GitHub 发行说明里常带 <!-- 注释 -->（模板标记），不该出现在用户眼前 */
src=src.replace(/<!--[\s\S]*?-->/g,'');
var lines=src.split('\n');
var out=[];
var list=null;
function closeList(){
if(list){out.push('</'+list+'>');list=null;}
}
for(var i=0;i<lines.length;i++){
var raw=lines[i];
var line=raw.replace(/\s+$/,'');
var t=line.trim();
if(!t){closeList();continue;}
var h=t.match(/^(#{1,6})\s+(.*)$/);
if(h){closeList();out.push('<h4 class="ud-h">'+_udInline(_udEsc(h[2]))+'</h4>');continue;}
var ul=t.match(/^[-*+]\s+(.*)$/);
if(ul){
if(list!=='ul'){closeList();out.push('<ul class="ud-ul">');list='ul';}
out.push('<li>'+_udInline(_udEsc(ul[1]))+'</li>');
continue;
}
var ol=t.match(/^\d+[.)]\s+(.*)$/);
if(ol){
if(list!=='ol'){closeList();out.push('<ol class="ud-ol">');list='ol';}
out.push('<li>'+_udInline(_udEsc(ol[1]))+'</li>');
continue;
}
var q=t.match(/^>\s?(.*)$/);
if(q){closeList();out.push('<blockquote class="ud-q">'+_udInline(_udEsc(q[1]))+'</blockquote>');continue;}
if(/^(-{3,}|\*{3,}|_{3,})$/.test(t)){closeList();out.push('<hr class="ud-hr">');continue;}
closeList();
out.push('<p class="ud-p">'+_udInline(_udEsc(t))+'</p>');
}
closeList();
return out.join('');
}
/* @endregion */
/* @region 数值与日期格式化 */
function udFmtBytes(n){
var v=Number(n)||0;
if(v<=0)return '0 B';
if(v<1024)return v+' B';
var kb=v/1024;
if(kb<1024)return (kb<10?kb.toFixed(1):Math.round(kb))+' KB';
var mb=kb/1024;
if(mb<1024)return (mb<10?mb.toFixed(1):Math.round(mb))+' MB';
return (mb/1024).toFixed(2)+' GB';
}
function udFmtSpeed(n){
var v=Number(n)||0;
return v>0?udFmtBytes(v)+'/s':'';
}
function udFmtDate(iso){
var s=String(iso||'').trim();
if(!s)return '';
var d=new Date(s);
if(isNaN(d.getTime()))return '';
var mm=d.getMonth()+1,dd=d.getDate();
return d.getFullYear()+'-'+(mm<10?'0'+mm:''+mm)+'-'+(dd<10?'0'+dd:''+dd);
}
/* @endregion */
/* @region 弹窗 DOM */
var _udEl=null;
var _udH=null;      /* 当前动作回调 {primary,later,pause,resume,cancel,install,retry,close,openExternal,bg} */
var _udInfo=null;   /* 当前展示的版本信息 */
var _udPhase='info';
function _udTr(key,fb,vars){
/* 优先 tOr(key,fallback,vars)：查不到译文时用这里给的中文兜底，
   而不是把带占位符的 key 直接抛给界面 */
try{
if(typeof tOr==='function')return tOr(key,fb,vars);
if(typeof t==='function')return t(key,vars);
}catch(e){}
return fb;
}
function _udBuild(){
if(_udEl)return _udEl;
var wrap=document.createElement('div');
wrap.className='ud-mask';
wrap.id='udMask';
wrap.setAttribute('aria-hidden','true');
wrap.innerHTML=
'<div class="ud-dlg" role="dialog" aria-modal="true" aria-labelledby="udTitle">'+
'<div class="ud-head">'+
'<div class="ud-head-l">'+
'<span class="ud-chip" id="udChip">'+_udTr('新版本')+'</span>'+
'<h3 class="ud-title" id="udTitle">—</h3>'+
'</div>'+
'<button class="ud-x" id="udX" type="button" aria-label="'+_udTr('关闭')+'">'+
'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>'+
'</button>'+
'<div class="ud-meta" id="udMeta"></div>'+
'</div>'+
'<div class="ud-body">'+
'<div class="ud-notes" id="udNotes"></div>'+
'</div>'+
'<div class="ud-foot" id="udFoot"></div>'+
'</div>';
document.body.appendChild(wrap);
_udEl=wrap;
/* 事件全部用委托：footer 会随阶段整体重建，逐次绑定容易漏解绑 */
wrap.addEventListener('click',function(e){
var tg=e.target;
if(!tg||!tg.closest)return;
if(tg.closest('#udX')){e.preventDefault();_udClose();return;}
if(tg===wrap){e.preventDefault();_udClose();return;}
var a=tg.closest('[data-ud-ext]');
if(a){
e.preventDefault();
var href=a.getAttribute('href')||'';
if(href&&_udH&&typeof _udH.openExternal==='function')_udH.openExternal(href);
return;
}
var btn=tg.closest('[data-act]');
if(!btn)return;
e.preventDefault();
var act=btn.getAttribute('data-act');
var h=_udH||{};
switch(act){
case 'primary':if(typeof h.primary==='function')h.primary();break;
case 'later':_udClose();if(typeof h.later==='function')h.later();break;
case 'pause':if(typeof h.pause==='function')h.pause();break;
case 'resume':if(typeof h.resume==='function')h.resume();break;
case 'cancel':if(typeof h.cancel==='function')h.cancel();break;
case 'install':if(typeof h.install==='function')h.install();break;
case 'retry':if(typeof h.retry==='function')h.retry();break;
/* 后台下载：只收起弹窗，不动下载线程；轮询留给 UpdateChecker 继续跑，
   关于页的进度卡负责后续展示 */
case 'bg':_udClose();if(typeof h.bg==='function')h.bg();break;
case 'close':_udClose();break;
}
});
/* 返回键优先关闭弹窗：注册到浮层栈，避免关闭设置面板而不是弹窗 */
if(typeof popoverRegister==='function'){
popoverRegister(wrap,_udClose,null);
}
return wrap;
}
/* @endregion */
/* @region 弹窗展示与阶段切换 */
function udShow(info,handlers){
_udInfo=info||{};
_udH=handlers||{};
var wrap=_udBuild();
var title=document.getElementById('udTitle');
var meta=document.getElementById('udMeta');
var notes=document.getElementById('udNotes');
var chip=document.getElementById('udChip');
if(title)title.textContent=(info&&info.version)?('v'+info.version):'—';
/* 版本迁移与包信息分两段渲染：
   原来一整行"当前版本 · 43.8 MB · 2026-12-13"读起来像"版本号是 43.8MB"，
   把"从哪个版本升到哪个版本"和"包多大、什么时候发的"用视觉层级分开。 */
if(meta){
var cur=(info&&info.current)?String(info.current):'';
var nv=(info&&info.version)?String(info.version):'';
var mig=(cur&&nv)?('v'+cur+' → v'+nv):(nv?('v'+nv):(cur?('v'+cur):''));
var dim=[];
if(info&&info.size>0)dim.push(udFmtBytes(info.size));
var date=udFmtDate(info&&info.date);
if(date)dim.push(date);
meta.innerHTML='';
meta.classList.toggle('both',!!mig&&dim.length>0);
if(mig){
var mv=document.createElement('span');mv.className='ud-meta-v';mv.textContent=mig;
meta.appendChild(mv);
}
if(dim.length){
var md=document.createElement('span');md.className='ud-meta-dim';md.textContent=dim.join(' · ');
meta.appendChild(md);
}
}
if(chip)chip.textContent=info&&info.channelLabel?info.channelLabel:_udTr('新版本');
if(notes)notes.innerHTML=(info&&info.notes)?updRenderMarkdown(info.notes):_udTr('本次更新暂无说明。');
_udPhase='info';
_udSetFoot('info');
wrap.classList.add('open');
wrap.setAttribute('aria-hidden','false');
try{document.body.classList.add('ud-open');}catch(e){}
/* 说明区回到顶部：上一次滚动位置不该带到下一个版本 */
if(notes)notes.scrollTop=0;
}
function _udFootHtml(kind){
var tr=_udTr;
if(kind==='info'){
if(_udInfo&&_udInfo.hasApk===false){
return '<button class="btn ud-b" type="button" data-act="later">'+tr('稍后')+'</button>'+
'<button class="btn btn-accent ud-b" type="button" data-act="primary">'+tr('打开发布页')+'</button>';
}
return '<button class="btn ud-b" type="button" data-act="later">'+tr('稍后')+'</button>'+
'<button class="btn btn-accent ud-b" type="button" data-act="primary">'+tr('立即更新')+'</button>';
}
if(kind==='download'){
return '<div class="ud-prog-wrap">'+
'<div class="ud-prog-top"><span class="ud-prog-label" id="udProgLabel">'+tr('正在下载')+'…</span><span class="ud-prog-pct" id="udProgPct">0%</span></div>'+
'<div class="ud-bar"><i id="udBar"></i></div>'+
'<div class="ud-prog-sub" id="udProgSub"></div>'+
'</div>'+
'<div class="ud-acts">'+
'<button class="btn ud-b ud-b-quiet" type="button" data-act="cancel" id="udCancelBtn">'+tr('取消')+'</button>'+
'<button class="btn ud-b" type="button" data-act="pause" id="udPauseBtn">'+tr('暂停')+'</button>'+
'<button class="btn ud-b" type="button" data-act="bg">'+tr('后台下载')+'</button>'+
'</div>';
}
if(kind==='paused'){
return '<div class="ud-prog-wrap">'+
'<div class="ud-prog-top"><span class="ud-prog-label">'+tr('已暂停')+'</span><span class="ud-prog-pct" id="udProgPct">0%</span></div>'+
'<div class="ud-bar"><i id="udBar"></i></div>'+
'<div class="ud-prog-sub" id="udProgSub"></div>'+
'</div>'+
'<div class="ud-acts">'+
'<button class="btn ud-b ud-b-quiet" type="button" data-act="cancel">'+tr('取消')+'</button>'+
'<button class="btn ud-b" type="button" data-act="resume">'+tr('继续下载')+'</button>'+
'<button class="btn ud-b" type="button" data-act="bg">'+tr('后台下载')+'</button>'+
'</div>';
}
if(kind==='done'){
return '<button class="btn ud-b" type="button" data-act="close">'+tr('关闭')+'</button>'+
'<button class="btn btn-accent ud-b" type="button" data-act="install">'+tr('安装更新')+'</button>';
}
if(kind==='failed'){
return '<button class="btn ud-b" type="button" data-act="close">'+tr('关闭')+'</button>'+
'<button class="btn btn-accent ud-b" type="button" data-act="retry">'+tr('重试')+'</button>';
}
return '';
}
function _udSetFoot(kind){
_udPhase=kind;
var foot=document.getElementById('udFoot');
if(!foot)return;
foot.className='ud-foot'+(kind==='info'?'':' ud-foot-prog');
foot.innerHTML=_udFootHtml(kind);
var body=document.querySelector('#udMask .ud-body');
if(body)body.classList.toggle('is-progress',kind!=='info');
}
function udSetPhase(kind,data){
if(!_udEl||!_udEl.classList.contains('open'))return;
/* 轮询每 700ms 打一次：同一阶段只刷新数值，不重建 footer，
   否则按钮会在按下瞬间被替换掉，长按/连点会丢事件 */
if(kind!=='failed'&&kind===_udPhase){_udPaint(data);return;}
if(kind==='failed'){
var foot=document.getElementById('udFoot');
if(foot){
foot.className='ud-foot ud-foot-prog';
foot.innerHTML='<div class="ud-prog-wrap"><div class="ud-fail" id="udFail">'+
_udEsc((data&&data.error)||_udTr('下载失败，请检查网络后重试'))+
'</div></div><div class="ud-acts"><button class="btn ud-b" type="button" data-act="close">'+
_udTr('关闭')+'</button><button class="btn btn-accent ud-b" type="button" data-act="retry">'+
_udTr('重试')+'</button></div>';
}
return;
}
_udSetFoot(kind);
if(data)_udPaint(data);
}
/* 进度快照：{state,bytes,total,speed,source} */
function _udPaint(st){
if(!st)return;
var total=Number(st.total)||0;
var done=Number(st.bytes)||0;
var pct=total>0?Math.max(0,Math.min(100,Math.round(done*100/total))):0;
var bar=document.getElementById('udBar');
var pctEl=document.getElementById('udProgPct');
var sub=document.getElementById('udProgSub');
var label=document.getElementById('udProgLabel');
var barBox=bar?bar.parentNode:null;
if(barBox){
/* 填充条流动高光只在真正下载时出现：暂停/校验时静止，避免误读为仍在传输 */
barBox.classList.toggle('run',st.state==='DOWNLOADING');
/* 测速阶段没有可信的百分比（探测只读前 64KB），死摆一个 0% 会像卡住，
   改成不定长流光：用户能看出"在处理"，但不会误以为已经在按进度下载 */
barBox.classList.toggle('probe',st.state==='PROBING');
}
if(bar)bar.style.width=(st.state==='PROBING')?'':(pct+'%');
if(pctEl)pctEl.textContent=(st.state==='PROBING')?'':(total>0?(pct+'%'):'');
if(label){
if(st.state==='PROBING'){
/* 四线并发探测最慢要 5–6 秒；只写"正在选择最快线路…"没有任何参照物，
   把已测完/总数报出来，等待才有确定终点 */
var pt=Number(st.probeTotal)||0,pdn=Number(st.probeDone)||0;
label.textContent=(pt>0)?(_udTr('正在测速选线')+' '+pdn+'/'+pt+'…'):(_udTr('正在选择最快线路')+'…');
}
else if(st.state==='VERIFYING')label.textContent=_udTr('正在校验更新包')+'…';
else if(st.state==='PAUSED')label.textContent=_udTr('已暂停');
else label.textContent=_udTr('正在下载')+'…';
}
/* VERIFYING 阶段原生层拒绝 pause（哈希校验不能中断），
   按钮留着会让用户以为点了没生效，直接隐藏 */
var pb=document.getElementById('udPauseBtn');
if(pb)pb.hidden=(st.state!=='DOWNLOADING'&&st.state!=='PROBING');
if(sub){
var bits=[];
if(total>0)bits.push(udFmtBytes(done)+' / '+udFmtBytes(total));
else if(done>0)bits.push(udFmtBytes(done));
if(st.state==='DOWNLOADING'){var sp=udFmtSpeed(st.speed);if(sp)bits.push(sp);}
if(st.source)bits.push(st.source);
sub.textContent=bits.join(' · ');
}
/* 关于页卡片与弹窗同步刷新：两处永远显示同一个进度 */
udCardPaint(st);
}
/* @endregion */
/* @region 关于页下载进度卡 */
var _udCard=null;
function udCardMount(){
/* 面板重渲染会把旧卡片从文档里摘掉；缓存里还留着它时，
   paint 写进的是一个已脱离文档的节点，用户看到的卡永远停在旧态 */
if(_udCard&&document.body.contains(_udCard))return _udCard;
_udCard=null;
var host=document.getElementById('spCatAbout');
if(!host)return null;
var anchor=host.querySelector('.about-row-upd');
if(!anchor)return null;
var card=document.createElement('div');
card.className='ud-card';
card.id='udCard';
card.hidden=true;
/* 只放骨架：真实内容每帧由 udCardPaint 整卡写入，
   两处结构保持一致才不会出现"某个节点没被命中"的偏差 */
card.innerHTML=
'<div class="ud-card-top"><span class="ud-card-ttl"></span><span class="ud-card-pct"></span></div>'+
'<div class="ud-bar sm"><i></i></div>'+
'<div class="ud-card-sub"></div>'+
'<div class="ud-card-acts"></div>';
anchor.parentNode.insertBefore(card,anchor.nextSibling);
card.addEventListener('click',function(e){
var b=e.target&&e.target.closest?e.target.closest('[data-cact]'):null;
if(!b)return;
e.preventDefault();
var act=b.getAttribute('data-cact');
if(!act)return;
/* 优先用弹窗现绑的 handlers；用户从通知栏操作、没开过弹窗时回落到 UpdateChecker，
   否则卡片上的暂停/继续/安装会点了没反应 */
var fn=(_udH||{})[act];
if(typeof fn!=='function'&&window.UpdateChecker)fn=window.UpdateChecker[act];
if(typeof fn==='function'){try{fn();}catch(err){}}
});
_udCard=card;
return card;
}
/* 关于页可见时才挂卡并刷新：面板没打开时写 DOM 没有意义 */
function udCardSync(st){
var host=document.getElementById('spCatAbout');
if(!host)return;
var visible=!host.hidden&&(host.offsetParent!==null||host.getClientRects().length>0);
if(!visible)return;
var c=udCardMount();
if(!c)return;
c.hidden=false;
udCardPaint(st);
}
function udCardShow(show){
var c=udCardMount();
if(!c)return;
c.hidden=!show;
}
function _udEscHtml(s){
return String(s==null?'':s).replace(/[&<>"']/g,function(c){
return c==='&'?'&amp;':c==='<'?'&lt;':c==='>'?'&gt;':c==='"'?'&quot;':'&#39;';
});
}
function udCardPaint(st){
var c=udCardMount();
if(!c||c.hidden||!st)return;
var total=Number(st.total)||0;
var done=Number(st.bytes)||0;
var pct=total>0?Math.max(0,Math.min(100,Math.round(done*100/total))):0;
var ver=(_udInfo&&_udInfo.version)?(' '+_udInfo.version):'';
var ttlText;
if(st.state==='PAUSED')ttlText=_udTr('更新下载已暂停')+ver;
else if(st.state==='VERIFYING')ttlText=_udTr('正在校验更新包')+ver;
else if(st.state==='DONE')ttlText=_udTr('更新包已下载完成')+ver;
else if(st.state==='FAILED')ttlText=_udTr('更新下载失败')+ver;
else ttlText=_udTr('正在下载更新')+ver;
var pctText=(st.state==='PROBING')?'':(total>0?(pct+'%'):'');
var barMod=(st.state==='DOWNLOADING')?' run':(st.state==='PROBING')?' probe':'';
var barW=(st.state==='PROBING')?'':((st.state==='DONE'?100:pct)+'%');
var subText;
if(st.state==='DONE')subText=_udTr('点击下方按钮完成安装');
else if(st.state==='FAILED')subText=st.error||_udTr('请检查网络后重试');
else{
var bits=[];
if(total>0)bits.push(udFmtBytes(done)+' / '+udFmtBytes(total));
if(st.state==='DOWNLOADING'){var sp=udFmtSpeed(st.speed);if(sp)bits.push(sp);}
if(st.source)bits.push(st.source);
subText=bits.join(' · ');
}
var actsHtml='';
/* 排布与弹窗一致：破坏性/次要动作在左且弱化，主操作(暂停/继续/安装/重试)贴最右 */
if(st.state==='DOWNLOADING'||st.state==='PROBING'){
actsHtml='<button class="ud-cbtn quiet" type="button" data-cact="cancel">'+_udEscHtml(_udTr('取消'))+'</button>'+
'<button class="ud-cbtn" type="button" data-cact="pause">'+_udEscHtml(_udTr('暂停'))+'</button>';
}else if(st.state==='VERIFYING'){
/* 校验阶段不可暂停，只给取消 */
actsHtml='<button class="ud-cbtn quiet" type="button" data-cact="cancel">'+_udEscHtml(_udTr('取消'))+'</button>';
}else if(st.state==='PAUSED'){
actsHtml='<button class="ud-cbtn quiet" type="button" data-cact="cancel">'+_udEscHtml(_udTr('取消'))+'</button>'+
'<button class="ud-cbtn" type="button" data-cact="resume">'+_udEscHtml(_udTr('继续下载'))+'</button>';
}else if(st.state==='DONE'){
actsHtml='<button class="ud-cbtn quiet" type="button" data-cact="cancel">'+_udEscHtml(_udTr('取消'))+'</button>'+
'<button class="ud-cbtn accent" type="button" data-cact="install">'+_udEscHtml(_udTr('安装更新'))+'</button>';
}else if(st.state==='FAILED'){
/* 与弹窗失败态保持一致：直接给重试入口。
   卡片走 window.UpdateChecker.retry（含 updateReset 再 start），不依赖弹窗是否开过 */
actsHtml='<button class="ud-cbtn quiet" type="button" data-cact="cancel">'+_udEscHtml(_udTr('取消'))+'</button>'+
'<button class="ud-cbtn accent" type="button" data-cact="retry">'+_udEscHtml(_udTr('重试'))+'</button>';
}
/* 整卡比较后重建，而不是按 id 逐个改字段：
   只要页面上这张卡的模板少一个节点(旧构建残留/被其它脚本替换过)，
   那一个节点就会被静默跳过——用户看到的就是"标题变了、副行和按钮还停在上一态"。
   一次比较、一次重建，标题/进度/副行/按钮四要素永远同帧。 */
var next='<div class="ud-card-top">'+
'<span class="ud-card-ttl">'+_udEscHtml(ttlText)+'</span>'+
'<span class="ud-card-pct">'+_udEscHtml(pctText)+'</span>'+
'</div>'+
'<div class="ud-bar sm'+barMod+'"><i style="width:'+_udEscHtml(barW)+'"></i></div>'+
'<div class="ud-card-sub">'+_udEscHtml(subText)+'</div>'+
'<div class="ud-card-acts">'+actsHtml+'</div>';
if(c.innerHTML!==next)c.innerHTML=next;
}
/* @endregion */
/* @region 关闭 */
function _udClose(){
if(!_udEl)return;
_udEl.classList.remove('open');
_udEl.setAttribute('aria-hidden','true');
try{document.body.classList.remove('ud-open');}catch(e){}
if(typeof popoverUnregister==='function')popoverUnregister(_udEl);
}
function udIsOpen(){
return !!(_udEl&&_udEl.classList.contains('open'));
}
/* @endregion */
window.UpdateDialog={
render:updRenderMarkdown,
show:udShow,
close:_udClose,
isOpen:udIsOpen,
phase:udSetPhase,
paint:_udPaint,
cardShow:udCardShow,
cardSync:udCardSync,
cardPaint:udCardPaint,
fmtBytes:udFmtBytes,
fmtSpeed:udFmtSpeed
};
