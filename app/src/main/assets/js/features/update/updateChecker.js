/*
* @file       js/features/update/updateChecker.js
* @description 应用内更新：发行版检查、渠道过滤（测试版/稳定版）、多源测速下载、进度联动。
*              检查走双 API 通道（直连优先、代理兜底）；下载交给原生前台服务，
*              本文件只负责编排状态与呈现，并通过 UpdateDialog 渲染弹窗与关于页进度卡。
* @version    2.3.0
*/
'use strict';
/* @region 常量 */
var UPD_REPO='wyc355147/NoteX';
var UPD_PAGE='https://github.com/'+UPD_REPO+'/releases/latest';
/* 检查通道：直连优先。api.github.com 受限时走 gh-proxy 的 API 代理（实测可用）；
 * 两条都失败才判定网络不可用 —— 单一通道会把"代理不通"误判成"没网" */
var UPD_API=[
'https://api.github.com/repos/'+UPD_REPO+'/releases?per_page=30',
'https://gh-proxy.com/https://api.github.com/repos/'+UPD_REPO+'/releases?per_page=30'
];
/* 下载源：prefix 为加速前缀，空串即直连。
 * 顺序只是"同等实测速度时"的偏好，原生层会用 Range 探测按真实吞吐重排；
 * 探测失败的源自动跳过，不会拖住整体进度。 */
var UPD_MIRRORS=[
{name:'GitHub',prefix:''},
{name:'ghfast.top',prefix:'https://ghfast.top/'},
{name:'gh-proxy',prefix:'https://gh-proxy.com/'},
{name:'cdn.gh-proxy',prefix:'https://cdn.gh-proxy.com/'}
];
var UPD_TIMEOUT=9000;
var UPD_POLL_MS=700;
/* @endregion */
/* @region 运行状态 */
var _updState={status:'idle',release:null,current:'',err:''};
var _updWatchTimer=null;
var _updDismissed='';   /* 本次会话已"稍后"的版本，避免反复弹窗 */
var _updGuardUntil=0;   /* 刚发起下载的宽限期：前台服务拉起前会短暂读到 IDLE */
var _updResultShown=''; /* 同一版本只提示一次下载结果 */
/* @endregion */
/* @region 版本号解析与比较 */
/* 解析成 {nums,pre,label}：
 * pre=true 表示带任何预发布后缀（-alpha01、_Beta、-rc.1…）。
 * 发行规范里"测试版以 alpha 结尾、稳定版无后缀"，但历史上存在 1.0.24_Beta 这类
 * 命名，所以判定只要求"后缀非空"，不把 alpha 写死 —— 否则旧包会被误当成稳定版。 */
function updParseVer(raw){
var s=String(raw==null?'':raw).trim().replace(/^[vV]/,'');
var m=s.match(/^(\d+(?:\.\d+)*)(.*)$/);
if(!m)return {nums:[0],pre:!!(s&&!/^\d/.test(s)),label:s};
var nums=m[1].split('.').map(function(x){return parseInt(x,10)||0;});
var body=String(m[2]||'').replace(/^[-_.+\s]+/,'').trim();
return {nums:nums,pre:body.length>0,label:body};
}
function updCompareVer(a,b){
var A=updParseVer(a),B=updParseVer(b);
var n=Math.max(A.nums.length,B.nums.length);
for(var i=0;i<n;i++){
var x=A.nums[i]||0,y=B.nums[i]||0;
if(x!==y)return x>y?1:-1;
}
/* 数字部分相同：正式版（无后缀）高于任何同号预发布版 */
if(A.pre!==B.pre)return A.pre?-1:1;
if(!A.pre)return 0;
var la=A.label.toLowerCase(),lb=B.label.toLowerCase();
if(la===lb)return 0;
return la>lb?1:-1;
}
/* @endregion */
/* @region 渠道 */
function updChannel(){
var c=(typeof settings==='object'&&settings)?settings.updateChannel:'';
return c==='stable'?'stable':'alpha';
}
function updChannelLabel(){
return _updTr(updChannel()==='stable'?'稳定版':'测试版');
}
function _updTr(key,fb){
try{
if(typeof tOr==='function')return tOr(key,fb);
if(typeof t==='function')return t(key);
}catch(e){}
return fb;
}
/* @endregion */
/* @region 网络请求 */
function _updOffline(){
return typeof navigator!=='undefined'&&navigator.onLine===false;
}
/* 两条通道都要试：fetch 在某些 WebView 里被 CORS/证书拦下，Java 侧仍可能通 */
function _updFetchJs(url){
return new Promise(function(resolve){
var done=false;
var ctl=null,timer=null;
function finish(v){
if(done)return;
done=true;
if(timer)clearTimeout(timer);
try{if(ctl)ctl.abort();}catch(e){}
resolve(v);
}
try{
ctl=(typeof AbortController==='function')?new AbortController():null;
timer=setTimeout(function(){finish({ok:false,code:0,err:'timeout'});},UPD_TIMEOUT);
fetch(url,{cache:'no-store',headers:{Accept:'application/vnd.github+json'},signal:ctl?ctl.signal:undefined})
.then(function(r){
return r.text().then(function(txt){finish({ok:r.ok,code:r.status,text:txt,err:''});});
})
.catch(function(err){finish({ok:false,code:0,err:String(err&&err.message||err)});});
}catch(e){finish({ok:false,code:0,err:String(e&&e.message||e)});}
});
}
function _updFetchJava(url){
return new Promise(function(resolve){
if(typeof runJava!=='function'){resolve({ok:false,code:0,err:'no-java'});return;}
try{
runJava('yunjiHttpGet',url).then(function(r){
if(!r)return resolve({ok:false,code:0,err:'empty'});
var code=Number(r.code)||0;
resolve({ok:code>=200&&code<300,code:code,text:String(r.body||''),err:''});
}).catch(function(e){resolve({ok:false,code:0,err:String(e)});});
}catch(e){resolve({ok:false,code:0,err:String(e)});}
});
}
/* 返回 {ok,code,text,err}：先 fetch，失败再走 Java HttpURLConnection */
function updRequestText(url){
return _updFetchJs(url).then(function(r){
if(r&&r.ok&&r.text)return r;
return _updFetchJava(url).then(function(j){
if(j&&j.ok&&j.text)return j;
return r&&r.code?r:(j||r);
});
});
}
function _updLooksJson(text){
var s=String(text||'').trim();
return s.charAt(0)==='['||s.charAt(0)==='{';
}
/* @endregion */
/* @region 发行版解析 */
/* GitHub releases 列表 → 归一化数组。只保留能看出 tag 的条目，
 * 稳定版/测试版判定在筛选阶段做，这里保持原始信息 */
function updParseReleases(text){
var arr=null;
try{arr=JSON.parse(text);}catch(e){return null;}
if(!Array.isArray(arr))return null;
var out=[];
for(var i=0;i<arr.length;i++){
var r=arr[i];
if(!r||!r.tag_name)continue;
var ver=updParseVer(r.tag_name);
var assets=[];
var raw=r.assets||[];
for(var j=0;j<raw.length;j++){
var a=raw[j];
if(!a||!a.name)continue;
assets.push({
name:a.name,
url:a.browser_download_url||'',
size:Number(a.size)||0,
digest:String(a.digest||''),
api:a.url||'',
id:a.id||0
});
}
out.push({
tag:String(r.tag_name),
version:String(r.tag_name).replace(/^[vV]/,''),
nums:ver.nums,
pre:ver.pre,
label:ver.label,
draft:!!r.draft,
prerelease:!!r.prerelease,
name:String(r.name||''),
htmlUrl:String(r.html_url||''),
notes:String(r.body||''),
publishedAt:String(r.published_at||r.created_at||''),
assets:assets
});
}
return out;
}
/* 从资产里挑安装包：优先 release.apk，其次任意 .apk */
function updPickApk(rel){
if(!rel||!rel.assets||!rel.assets.length)return null;
var best=null;
for(var i=0;i<rel.assets.length;i++){
var a=rel.assets[i];
if(!/\.apk$/i.test(a.name))continue;
if(/release\.apk$/i.test(a.name))return a;
if(!best)best=a;
}
return best;
}
/* 按渠道筛出可升级项：稳定版渠道只认无后缀版本；测试版渠道两者都收（取最高） */
function updPickRelease(list,channel,curVersion){
if(!list||!list.length)return null;
var best=null;
for(var i=0;i<list.length;i++){
var r=list[i];
if(r.draft)continue;
if(channel==='stable'&&r.pre)continue;
if(!best||updCompareVer(r.version,best.version)>0)best=r;
}
if(!best)return null;
if(curVersion&&updCompareVer(best.version,curVersion)<=0)return null;
return best;
}
/* @endregion */
/* @region 关于页按钮 */
function _updSetBtn(text,cls,disabled){
var btn=document.getElementById('checkUpdateBtn');
if(!btn)return;
btn.textContent=text;
btn.className='upd-btn ripple'+(cls?' '+cls:'');
btn.disabled=!!disabled;
}
function _updResetBtn(){
_updSetBtn(_updTr('检查更新'),'',false);
}
function _updCurrentVersion(){
var v='';
try{if(typeof native!=='undefined'&&native.versionName)v=String(native.versionName()||'');}catch(e){}
return v.trim();
}
/* @endregion */
/* @region 检查 */
function _updFailText(r){
if(_updOffline())return _updTr('当前无网络连接，请检查网络后重试');
var code=r&&r.code?r.code:0;
if(code===0)return _updTr('网络不可用，检查更新失败');
if(code===404)return _updLooksJson(r&&r.text)?_updTr('暂无可用的发行版'):
_updTr('网络异常，无法获取发行版信息，请检查网络后重试');
return _updTr('检查更新失败，请检查网络后重试');
}
/* 依次尝试通道，返回第一个能解析成发行版数组的结果 */
function _updTryApi(i,last){
if(i>=UPD_API.length)return Promise.resolve({ok:false,list:null,res:last});
return updRequestText(UPD_API[i]).then(function(r){
if(r&&r.ok&&_updLooksJson(r.text)){
var list=updParseReleases(r.text);
if(list)return {ok:true,list:list,res:r,api:UPD_API[i]};
}
return _updTryApi(i+1,r||last);
});
}
/* silent=true 时不动按钮、失败只静默——启动自动检查用 */
function updCheck(opts){
opts=opts||{};
var silent=!!opts.silent;
if(_updState.status==='checking')return Promise.resolve(null);
if(_updOffline()){
if(!silent){
_updSetBtn(_updTr('检查更新'),'',false);
toast(_updTr('当前无网络连接，请检查网络后重试'));
}
return Promise.resolve(null);
}
_updState.status='checking';
_updState.err='';
if(!silent)_updSetBtn(_updTr('检查中…'),'is-busy',true);
var cur=_updCurrentVersion();
_updState.current=cur;
_updState.channel=updChannel();
return _updTryApi(0,null).then(function(out){
if(!out.ok){
_updState.status='error';
_updState.err=_updFailText(out.res);
if(!silent){
_updSetBtn(_updTr('重试'),'is-err',false);
toast(_updState.err);
}
return null;
}
var best=updPickRelease(out.list,updChannel(),cur);
_updState.release=best;
if(!best){
_updState.status='latest';
if(!silent)_updSetBtn(_updTr('已是最新'),'is-ok',false);
return null;
}
_updState.status='update';
if(!silent)_updSetBtn(_updTr('有新版本'),'is-new',false);
/* 自动静默检查：用户本次会话已经"稍后"过的版本不再打扰 */
if(!silent||_updDismissed!==best.version)updOpenDialog(best);
return best;
});
}
/* @endregion */
/* @region 弹窗 */
function updOpenDialog(rel){
if(!rel)return;
var apk=updPickApk(rel);
var handlers={
primary:function(){
if(!apk){updOpenPage(rel);return;}
updStartDownload(rel);
},
later:function(){
_updDismissed=rel.version;
},
pause:function(){_updCall('updatePause');},
/* 原生层失败后状态停在 FAILED，必须先 reset 才能重新 start */
retry:function(){
_updCall('updateReset');
updStartDownload(rel);
},
resume:function(){_updCall('updateResume');updWatchStart();},
cancel:function(){
_updCall('updateCancel');
UpdateDialog.close();
UpdateDialog.cardShow(false);
_updResetBtn();
},
install:function(){updInstall();},
/* 后台下载：收起弹窗但不碰下载线程。轮询继续跑，关于页的进度卡负责后续展示；
   不说一句的话，用户会以为点了关闭就取消下载了 */
bg:function(){
toast(_updTr('已转入后台下载，可在「设置 › 关于」查看进度'));
},
openExternal:function(url){
if(url)updOpenUrl(url);
}
};
UpdateDialog.show({
version:rel.version,
current:_updState.current,
size:apk?apk.size:0,
date:rel.publishedAt,
notes:rel.notes,
hasApk:!!apk,
channelLabel:rel.pre?updChannelLabel():_updTr('正式版')
},handlers);
}
function _updCall(name){
try{
if(typeof webapp!=='undefined'&&webapp&&typeof webapp[name]==='function')return webapp[name]();
}catch(e){}
return null;
}
/* @endregion */
/* @region 下载 */
/* 下载源 URL：加速前缀直接拼接原始 GitHub 下载地址（各镜像均按此前缀语义工作） */
function updBuildSources(rel){
var apk=updPickApk(rel);
if(!apk||!apk.url)return [];
var out=[];
for(var i=0;i<UPD_MIRRORS.length;i++){
var m=UPD_MIRRORS[i];
out.push({name:m.name,url:m.prefix+apk.url});
}
return out;
}
/* 通知权限回调占位：原生申请结果会调这个全局名 */
function __updNotifCb(){}

function updStartDownload(rel){
_updResultShown='';
if(!rel)return;
/* 上一次已经下完：再走一遍 updateStart 会让原生层从 0 重下，
   界面也退回"正在下载"。此时正确动作是安装。 */
try{
if(typeof webapp!=='undefined'&&webapp&&webapp.updateState){
var _raw=webapp.updateState();
if(_raw){
var _cur=String((JSON.parse(_raw)||{}).state||'');
if(_cur==='DONE'){updInstall();return;}
}
}
}catch(e){}
var apk=updPickApk(rel);
if(!apk||!apk.url){
toast(_updTr('该版本没有可下载的安装包'));
updOpenPage(rel);
return;
}
if(typeof webapp==='undefined'||typeof webapp.updateStart!=='function'){
toast(_updTr('当前环境不支持应用内下载'));
_updLegacyDownload(apk,rel);
return;
}
var sources=updBuildSources(rel);
if(!sources.length){toast(_updTr('没有可用的下载地址'));return;}
var sha='';
if(apk.digest&&/^sha256:/i.test(apk.digest))sha=apk.digest.replace(/^sha256:/i,'');
_updDismissed='';
/* 没有通知权限就收不到"下载完成"提醒，只剩应用内提示；先要一次，拒绝也不阻塞下载 */
try{
if(typeof webapp.hasNotificationPermission==='function'&&!webapp.hasNotificationPermission()&&
typeof webapp.requestNotificationPermission==='function')
webapp.requestNotificationPermission('__updNotifCb');
}catch(e){}
var ok=false;
try{
ok=webapp.updateStart(JSON.stringify(sources),rel.version,apk.name,sha);
}catch(e){ok=false;}
if(!ok){
/* 已有任务在跑：直接把界面挂到现有任务的进度上，而不是静默失败 */
updWatchStart();
return;
}
/* 前台服务是异步拉起的：这一次 poll 很可能还读到 IDLE。
   给 10 秒宽限，期内读到 IDLE 不停轮询，否则界面会永久冻在"正在测速选线"，
   关于页也永远收不到进度（用户反馈的两个现象同一个根因）。 */
_updGuardUntil=Date.now()+10000;
UpdateDialog.phase('download',{state:'PROBING',bytes:0,total:apk.size,speed:0,source:''});
UpdateDialog.cardShow(true);
updWatchStart();
}
/* 老版本容器没有原生下载能力时，退回系统浏览器（保留可用性，不假装能下载） */
function _updLegacyDownload(apk,rel){
var sources=updBuildSources(rel);
var url=sources.length?sources[sources.length-1].url:apk.url;
updOpenUrl(url);
}
function updInstall(){
if(typeof webapp==='undefined'||typeof webapp.updateInstall!=='function'){
toast(_updTr('当前环境不支持安装更新'));
return;
}
var ok=false;
try{ok=webapp.updateInstall();}catch(e){ok=false;}
if(!ok)toast(_updTr('无法调起安装，请检查是否允许安装未知应用'));
}
/* @endregion */
/* @region 进度轮询 */
function updPoll(){
var raw=null;
try{if(typeof webapp!=='undefined'&&webapp&&webapp.updateState)raw=webapp.updateState();}catch(e){return;}
if(!raw)return;
var st=null;
try{st=JSON.parse(raw);}catch(e){return;}
updApplyState(st);
}
function updApplyState(st){
if(!st)return;
var s=String(st.state||'');
if(s==='IDLE'){
if(Date.now()<_updGuardUntil)return;
updWatchStop();
UpdateDialog.cardShow(false);
return;
}
/* 非 IDLE 一律先把卡片挂到可见态，再刷新内容。
   这里必须 cardShow(true)：卡片此前只在"发起下载"那一刻挂过，
   若用户那时不在关于页，之后 DONE 又因为不可见跳过渲染，
   回到关于页看到的就还是下载中的按钮（取消/暂停）。 */
UpdateDialog.cardShow(true);
UpdateDialog.cardSync(st);
/* 完成/失败是一次性事件，与弹窗开没开无关，都要给应用内提示；
   通知浮层(z-index 2600)在弹窗遮罩(2400)之上，不会被挡住 */
if(s==='DONE'||s==='FAILED')_updResultNotice(st,UpdateDialog.isOpen());
if(!UpdateDialog.isOpen()){
/* 弹窗已关：DONE/FAILED 都不会再自己变化，停轮询省电；
   但状态留在原生层不动——失败原因要靠关于页卡片显示给用户，
   偷偷 updateReset 会把"为什么失败"一起抹掉，用户只能看到一张空卡 */
if(s==='FAILED'||s==='DONE')updWatchStop();
return;
}
if(s==='PROBING'||s==='DOWNLOADING'||s==='VERIFYING'){
UpdateDialog.phase('download',st);
}else if(s==='PAUSED'){
UpdateDialog.phase('paused',st);
}else if(s==='DONE'){
UpdateDialog.phase('done',st);
_updSetBtn(_updTr('有新版本'),'is-new',false);
}else if(s==='FAILED'){
UpdateDialog.phase('failed',st);
}
}
/* 下载结束的应用内提示：同一版本只提示一次，弹窗开着也提示。
   通知本身就是安装入口——点「安装更新」直接拉起系统安装器，
   不再要求用户自己回到关于页翻卡片 */
function _updResultNotice(st,inDialog){
/* 弹窗开着时它自己已经切到"下载完成/失败"的收尾态，
   再压一条带按钮的浮层通知会挡住底部操作——这里只给一句轻提示，
   真正的安装入口就在弹窗里；弹窗关着才需要那条带操作的完整通知 */
if(inDialog){
toast(String((st&&st.state)==='DONE')?_updTr('更新已下载'):_updTr('更新下载失败'));
_updResultShown=String(st&&st.state)+'|'+String(st&&st.version||'');
return;
}
if(typeof notice!=='function')return;
var s=String(st&&st.state||'');
if(s!=='DONE'&&s!=='FAILED')return;
var ver=String(st.version||'');
var key=s+'|'+ver;
if(key===_updResultShown)return;
_updResultShown=key;
if(s==='DONE'){
notice({
title:_updTr('更新已下载'),
text:(ver?'v'+ver+' ':'')+_updTr('已就绪，可直接安装'),
timeout:9000,
action:{label:_updTr('安装更新'),run:function(){UpdateChecker.install();}}
});
}else{
notice({
title:_updTr('更新下载失败'),
text:String(st.error||''),
timeout:9000,
action:{label:_updTr('重试'),run:function(){UpdateChecker.retry();}}
});
}
}

function updWatchStart(){
if(_updWatchTimer)return;
_updWatchTimer=setInterval(updPoll,UPD_POLL_MS);
updPoll();
}
function updWatchStop(){
if(_updWatchTimer){clearInterval(_updWatchTimer);_updWatchTimer=null;}
}
/**
 * 从原生状态强制刷一次关于页卡片。
 * 应用内的进度卡只在轮询触发时才画，而轮询会在 DONE/FAILED 时停；
 * 用户此时再打开"设置 → 关于"就只剩版本号，看不到"已下载、可安装"。
 * 打开关于页时主动同步一次，卡片与真实状态就不会脱节。
 */
function updSyncCard(){
if(typeof webapp==='undefined'||!webapp||!webapp.updateState)return;
var raw=null;
try{raw=webapp.updateState();}catch(e){return;}
if(!raw)return;
var st=null;
try{st=JSON.parse(raw);}catch(e){return;}
var s=String(st&&st.state||'');
if(!s||s==='IDLE'){UpdateDialog.cardShow(false);return;}
UpdateDialog.cardShow(true);
UpdateDialog.cardSync(st);
if(s!=='DONE'&&s!=='FAILED')updWatchStart();
}
/* 关于页是设置面板里的一张分类页，切过去时没有任何生命周期事件。
   监听它的可见性变化，一进入就同步卡片，用户不必再点一次"检查更新"。 */
function updWatchAboutVisible(){
var host=document.getElementById('spCatAbout');
if(!host||typeof MutationObserver!=='function')return;
var last=false;
function check(){
var vis=!host.hidden&&(host.offsetParent!==null||host.getClientRects().length>0);
if(vis&&!last)updSyncCard();
last=vis;
}
try{new MutationObserver(check).observe(host,{attributes:true,attributeFilter:['class','hidden']});}catch(e){}
}

/* 启动时若原生侧仍有未完成/已完成的下载，接管其进度（进程被杀后重进也不丢状态） */
function updResumeIfActive(){
if(typeof webapp==='undefined'||!webapp||!webapp.updateState)return;
var raw=null;
try{raw=webapp.updateState();}catch(e){return;}
if(!raw)return;
var st=null;
try{st=JSON.parse(raw);}catch(e){return;}
var s=String(st&&st.state||'');
if(!s||s==='IDLE')return;
UpdateDialog.cardSync(st);
updWatchStart();
}
/* @endregion */
/* @region 打开链接 */
function updOpenUrl(url){
var u=String(url||'').trim();
if(!u)return;
try{
if(typeof native!=='undefined'&&native.openUrl){if(native.openUrl(u))return;}
}catch(e){}
try{
if(typeof webapp!=='undefined'&&webapp&&webapp.browse){if(webapp.browse(u)===true)return;}
}catch(e){}
try{window.open(u,'_blank');}catch(e){}
}
function updOpenPage(rel){
updOpenUrl((rel&&rel.htmlUrl)||UPD_PAGE);
}
/* @endregion */
/* @region 按钮与自动检查 */
function updOnBtnClick(){
if(_updState.status==='checking')return;
if(_updState.status==='update'){
if(_updState.release)updOpenDialog(_updState.release);
return;
}
updCheck({silent:false});
}
function updInit(){
var btn=document.getElementById('checkUpdateBtn');
if(!btn)return;
if(btn._updBound)return;
btn._updBound=1;
btn.addEventListener('click',function(e){e.preventDefault();updOnBtnClick();});
}
function updAutoCheck(){
if(typeof settings!=='object'||!settings)return;
if(settings.autoCheckUpdate===false)return;
setTimeout(function(){
updCheck({silent:true});
},3800);
}
/* 设置里切换渠道后立刻按新渠道重查，避免"改了渠道却看不到差别" */
function updRefreshChannel(){
if(_updState.status==='checking')return;
/* 下载进行中不重查:换渠道只应影响下一次检查,不该打断正在跑的下载或重开弹窗 */
if(_updWatchTimer)return;
_updState.status='idle';
_updDismissed='';
updCheck({silent:false});
}
/* @endregion */
/* @region 导出 */
window.UpdateChecker={
check:updCheck,
auto:updAutoCheck,
init:updInit,
openUrl:updOpenUrl,
compare:updCompareVer,
parse:updParseVer,
parseReleases:updParseReleases,
pickRelease:updPickRelease,
channel:updChannel,
refreshChannel:updRefreshChannel,
resumeIfActive:updResumeIfActive,
syncCard:updSyncCard,
watchAbout:updWatchAboutVisible,
install:updInstall,
/* 关于页进度卡没经过弹窗时也要能控制（见 updateDialog.js 的卡片点击回落） */
pause:function(){_updCall('updatePause');},
/* 原生层失败后状态停在 FAILED，必须先 reset 才能重新 start */
retry:function(){
var rel=_updState.release;
if(!rel)return;
_updCall('updateReset');
updStartDownload(rel);
},
resume:function(){_updCall('updateResume');updWatchStart();},
cancel:function(){
_updCall('updateCancel');
UpdateDialog.close();
UpdateDialog.cardShow(false);
_updResetBtn();
},
state:function(){return _updState;}
};
/* @endregion */
/* @region 启动 */
/* 本文件在 settings 骨架之后加载：#checkUpdateBtn 已经存在，可直接绑定。
 * 同时把原生侧可能残留的下载进度接回来——进程被系统回收后重进，
 * 通知栏和关于页仍应能看到"下载到一半"的真实状态，而不是从零开始。 */
try{updInit();}catch(e){}
try{updResumeIfActive();}catch(e){}
/* @endregion */
