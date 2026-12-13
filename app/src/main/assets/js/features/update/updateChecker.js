/*
* @file       js/features/update/updateChecker.js
* @description 检查更新 v2.0.0：按更新渠道（测试版/稳定版）拉取 GitHub 发行版列表、
*              弹出带发行说明的更新对话框、自研断点续传下载器（进度/暂停/继续/取消）、
*              下载源动态测速（直连优先，加速镜像兜底）。
* @version    2.0.0
*/
'use strict';
/* @region 发行版接口与常量 */
/* 仓库与接口:走 GitHub 公开 REST,无需任何凭据;
   列表接口一次取 30 条,足以覆盖两个渠道并存时的最新版本 */
const UPD_REPO='wyc355147/NoteX';
const UPD_API='https://api.github.com/repos/'+UPD_REPO+'/releases?per_page=30';
const UPD_PAGE='https://github.com/'+UPD_REPO+'/releases';
/* 请求超时:手机网络切换(4G<->WiFi)时握手可能长时间挂住,
   9 秒足够一次正常请求,超过就当作不可达,由调用方给出可重试提示 */
const UPD_TIMEOUT=9000;
/* 下载加速镜像:直连 GitHub Releases 在部分网络下速度不稳,
   下载前先让原生对"直连 + 镜像"各测一小段,选最快者;
   镜像不可用时自动回退直连,不阻断下载 */
const UPD_MIRRORS=['https://ghfast.top/','https://gh-proxy.com/'];
/* 原生下载器完成回调挂在 window 上的固定名字 */
const UPD_DL_CB='__updDlCb';
/* @endregion */

/* @region 版本号解析与比较 */
/* 版本串形态:1.9、2.0.0-alpha01、v2.0.0(常见写法);
   解析策略是把数字段与预发布标记分开:
   - 数字段按点切分,逐位比较,缺位补 0(1.9 与 1.9.0 视为相同);
   - alpha/beta 等预发布标记只参与渠道判定,不参与"是否有更新"的比较;
   这样测试版用户不会被同一数字段的稳定版反复提示,稳定版用户也
   不会把 alpha 包当成新版本 */
function updParseVer(raw){
var s=String(raw||'').trim();
if(!s)return null;
s=s.replace(/^[vV]/,'');
var m=s.match(/^(\d+(?:\.\d+)*)/);
if(!m)return null;
var nums=m[1].split('.').map(function(x){return parseInt(x,10)||0;});
while(nums.length>0&&nums[nums.length-1]===0&&nums.length>1)nums.pop();
var tail=s.slice(m[1].length).replace(/^[\s_\-]+/,'').trim();
return {nums:nums,raw:s,tail:tail,label:m[1]+(tail?' '+tail:'')};
}
/* 返回 -1 / 0 / 1:比较数字段,位数不足按 0 处理 */
function updCompareVer(a,b){
var pa=updParseVer(a),pb=updParseVer(b);
if(!pa||!pb)return null;
var n=Math.max(pa.nums.length,pb.nums.length);
for(var i=0;i<n;i++){
var x=pa.nums[i]||0,y=pb.nums[i]||0;
if(x>y)return 1;
if(x<y)return -1;
}
return 0;
}
/* @endregion */

/* @region 更新渠道 */
/* 渠道约定:tag 以 -alpha 结尾 = 测试版;无后缀 = 稳定版。
   默认测试版——本项目仍在快速迭代,测试版才是用户真正想跟的线 */
function _updChannel(){
try{
if(typeof settings==='object'&&settings&&settings.updateChannel==='stable')return 'stable';
}catch(e){}
return 'beta';
}
function _updSetChannel(v){
var ch=(v==='stable')?'stable':'beta';
try{
if(typeof settings==='object'&&settings){settings.updateChannel=ch;}
if(typeof saveSettings==='function')saveSettings();
}catch(e){}
_updSyncChannelUI();
}
function _updChanLabel(v){return v==='stable'?_t('稳定版'):_t('测试版');}
function _updSyncChannelUI(){
var txt=document.getElementById('updChannelTxt');
if(txt)txt.textContent=_updChanLabel(_updChannel());
var m=document.getElementById('updChannelMenu');
if(m){
Array.prototype.forEach.call(m.querySelectorAll('[data-chan-val]'),function(b){
b.classList.toggle('is-on',b.getAttribute('data-chan-val')===_updChannel());
});
}
}
/* 发行版 tag 是否属于某渠道:稳定版=不带预发布后缀 */
function _updTagChannel(tag){
var t=String(tag||'').toLowerCase();
return /-(alpha|beta|rc)\d*$/.test(t)?'beta':'stable';
}
/* @endregion */

/* @region 网络请求：原生 fetch 与 Java 兜底 */
/* file:// 页面里 fetch 到 https 受 WebView 的跨源策略约束,
   部分 ROM 会直接拒绝(origin 为 null 被当作不透明来源);
   因此这里保留两条路:先试 fetch(成功则最轻),
   失败再走 Java 层的 HttpURLConnection —— 与备份模块读取文件同一套
   runJava + evaluateJavascript 回传范式 */
let _updJavaLoaded=false;
function _updJavaSource(){
return 'import java.io.BufferedReader;'+
'import java.io.InputStream;'+
'import java.io.InputStreamReader;'+
'import java.net.HttpURLConnection;'+
'import java.net.URL;'+
'void yunjiHttpGet(String reqUrl,String callbackName){'+
'final String _u=reqUrl;'+
'final String _cb=callbackName;'+
'new Thread(new Runnable(){'+
'public void run(){'+
'String body="";'+
'int code=0;'+
'HttpURLConnection c=null;'+
'try{'+
'c=(HttpURLConnection)new URL(_u).openConnection();'+
'c.setConnectTimeout(9000);'+
'c.setReadTimeout(12000);'+
'c.setInstanceFollowRedirects(true);'+
'c.setRequestProperty("Accept","application/vnd.github+json");'+
'c.setRequestProperty("User-Agent","NoteX-Android");'+
'code=c.getResponseCode();'+
'InputStream is=(code>=400)?c.getErrorStream():c.getInputStream();'+
'if(is!=null){'+
'BufferedReader br=new BufferedReader(new InputStreamReader(is,"UTF-8"));'+
'StringBuilder sb=new StringBuilder();'+
'String line;'+
'while((line=br.readLine())!=null){sb.append(line);}'+
'br.close();'+
'body=sb.toString();'+
'}'+
'}catch(Throwable e){code=0;body="";}'+
'finally{if(c!=null){try{c.disconnect();}catch(Throwable e2){}}}'+
'final String _b=body;'+
'final int _c=code;'+
'webview.post(new Runnable(){'+
'public void run(){'+
'webview.evaluateJavascript(_cb+"("+_c+","+org.json.JSONObject.quote(_b)+")",null);'+
'}'+
'});'+
'}'+
'}).start();'+
'}';
}
function _updFetchJava(url){
return new Promise(function(resolve,reject){
if(typeof webapp!=='object'||!webapp||typeof webapp.runJava!=='function'){
reject(new Error('java bridge unavailable'));
return;
}
var cb='__updHttp_'+Date.now()+'_'+Math.random().toString(36).slice(2,7);
var done=false;
var timer=setTimeout(function(){
if(done)return;
done=true;
try{delete window[cb];}catch(_){}
reject(new Error('timeout'));
},16000);
window[cb]=function(code,body){
if(done)return;
done=true;
clearTimeout(timer);
try{delete window[cb];}catch(_){}
resolve({status:code||0,text:body||''});
};
try{
var esc=String(url).replace(/\\/g,'\\\\').replace(/"/g,'\\"');
if(!_updJavaLoaded){
webapp.runJava(_updJavaSource());
_updJavaLoaded=true;
}
webapp.runJava('yunjiHttpGet("'+esc+'","'+cb+'");');
}catch(e){
if(done)return;
done=true;
clearTimeout(timer);
try{delete window[cb];}catch(_){}
reject(e);
}
});
}
function _updFetchJs(url){
if(typeof fetch!=='function')return Promise.reject(new Error('fetch unavailable'));
var ctrl=(typeof AbortController==='function')?new AbortController():null;
var timer=setTimeout(function(){if(ctrl)try{ctrl.abort();}catch(_){}},UPD_TIMEOUT);
return fetch(url,{headers:{Accept:'application/vnd.github+json'},signal:ctrl?ctrl.signal:undefined})
.then(function(r){
clearTimeout(timer);
return r.text().then(function(t){return {status:r.status,text:t};});
}).catch(function(e){
clearTimeout(timer);
throw e;
});
}
/* 对外只暴露这一个取文本入口:先 fetch,再 Java,都失败才抛错 */
function updRequestText(url){
return _updFetchJs(url).catch(function(){
return _updFetchJava(url);
});
}
/* @endregion */

/* @region 发行版解析与渠道过滤 */
/* 只信任结构化字段,任何缺失都降级为 null 而不是抛错:
   仓库将来可能换 tag 命名、可能没传 assets、body 可能为空 */
function updParseRelease(data){
if(!data||typeof data!=='object')return null;
var tag=String(data.tag_name||data.name||'').trim();
if(!tag)return null;
var html=String(data.html_url||'').trim()||UPD_PAGE;
var notes=String(data.body||'').trim();
var assets=Array.isArray(data.assets)?data.assets:[];
var apk=null;
for(var i=0;i<assets.length;i++){
var a=assets[i]||{};
var n=String(a.name||'');
if(/\.apk$/i.test(n)&&String(a.browser_download_url||'')){
apk={name:n,url:String(a.browser_download_url),size:Number(a.size)||0};
break;
}
}
return {
tag:tag,
version:updParseVer(tag),
htmlUrl:html,
notes:notes,
apk:apk,
prerelease:!!data.prerelease,
publishedAt:String(data.published_at||''),
};
}
/* 在列表里挑出"当前渠道 + 版本高于本机"的最新一条:
   列表接口默认按发布时间倒序,但这里仍按版本号比较再取最大,
   避免有人手动重发旧版本导致的顺序倒挂 */
function _updPickRelease(list,curVer){
if(!Array.isArray(list))return null;
var ch=_updChannel();
var best=null,bestVer=null;
for(var i=0;i<list.length;i++){
var rel=updParseRelease(list[i]);
if(!rel||!rel.version)continue;
if(_updTagChannel(rel.tag)!==ch)continue;
if(!rel.apk)continue;
if(updCompareVer(rel.tag,curVer)!==1)continue;
if(!best||updCompareVer(rel.tag,best.tag)===1){best=rel;bestVer=rel;}
}
return best;
}
/* @endregion */

/* @region 更新对话框 */
/* 与通用 confirmDlg 的区别:更新需要同时展示版本对比、发行说明(可滚动)
   与「立即更新/稍后」两个动作,通用对话框只有一个 msg 纯文本槽位 */
var _updDlg=null;
function _updDlgEls(){
if(!_updDlg){
var wrap=document.createElement('div');
wrap.className='dlg-wrap upd-dlg-wrap';
wrap.id='updDlgWrap';
wrap.innerHTML=''+
'<div class="dlg upd-dlg" role="dialog" aria-modal="true">'+
'<div class="upd-dlg-head">'+
'<div class="upd-dlg-title" id="updDlgTitle"></div>'+
'<div class="upd-dlg-ver" id="updDlgVer"></div>'+
'</div>'+
'<div class="upd-dlg-notes" id="updDlgNotes"></div>'+
'<div class="dlg-acts">'+
'<button class="dlg-btn" id="updDlgLater" type="button"></button>'+
'<button class="dlg-btn primary" id="updDlgGo" type="button"></button>'+
'</div>'+
'</div>';
document.body.appendChild(wrap);
_updDlg=wrap;
}
return {
wrap:_updDlg,
title:document.getElementById('updDlgTitle'),
ver:document.getElementById('updDlgVer'),
notes:document.getElementById('updDlgNotes'),
later:document.getElementById('updDlgLater'),
go:document.getElementById('updDlgGo'),
};
}
function _updHideDlg(){
var e=_updDlgEls();
e.wrap.classList.remove('show');
}
function _updShowDlg(rel,curLabel){
var e=_updDlgEls();
e.title.textContent=_t('发现新版本');
e.ver.textContent=_t('当前版本')+' '+curLabel+' → '+rel.tag;
var notes=rel.notes||_t('本版本未填写发行说明');
e.notes.textContent=notes;
e.later.textContent=_t('稍后');
e.go.textContent=_t('立即更新');
e.later.onclick=function(){_updHideDlg();};
e.go.onclick=function(){
_updHideDlg();
_updDlStart(rel);
};
e.wrap.classList.add('show');
e.wrap.onclick=function(ev){
if(ev.target===e.wrap)_updHideDlg();
};
}
/* @endregion */
/* @region 下载源测速 */
/* 直连 + 各镜像各拉 128KB,取最快者;60 秒内复用上次结果,
   避免"点立即更新 -> 测速 -> 取消 -> 再点"反复测速 */
var _updBestSource=null;
var _updBestAt=0;
function _updProbe(url){
return new Promise(function(resolve){
var cands=[url];
UPD_MIRRORS.forEach(function(m){cands.push(m+url);});
if(typeof webapp!=='object'||!webapp||typeof webapp.updateProbe!=='function'){
resolve(url);
return;
}
var cb='__updProbe_'+Date.now()+'_'+Math.random().toString(36).slice(2,6);
var timer=setTimeout(function(){
try{delete window[cb];}catch(e){}
resolve(url);
},22000);
window[cb]=function(best,kbps){
if(!cb)return;
try{delete window[cb];}catch(e){}
clearTimeout(timer);
resolve(String(best||'')||url);
};
try{
webapp.updateProbe(cands.join('|||'),cb);
}catch(e){
clearTimeout(timer);
try{delete window[cb];}catch(_){}
resolve(url);
}
});
}
function _updResolveSource(url){
var now=Date.now();
if(_updBestSource&&_updBestAt&&now-_updBestAt<60000)return Promise.resolve(_updBestSource);
return _updProbe(url).then(function(best){
_updBestSource=best;
_updBestAt=Date.now();
return best;
});
}
/* @endregion */

/* @region 应用内下载器（断点续传 + 暂停/继续/取消） */
/* 与旧版 webapp.download(DownloadManager) 不同:这里用自研 UpdateDownloader,
   支持 .part 续传;状态码:0 未开始 1 下载中 2 已暂停 3 完成 4 失败 5 已取消 */
var _updDl={
run:false, paused:false, done:0, total:0, status:0,
timer:null, url:'', name:'', path:'', lastDone:0, lastAt:0, speed:0
};
function _updDlEls(){
return {
card:document.getElementById('updDlCard'),
title:document.getElementById('updDlTitle'),
pct:document.getElementById('updDlPct'),
fill:document.getElementById('updDlFill'),
size:document.getElementById('updDlSize'),
speed:document.getElementById('updDlSpeed'),
pause:document.getElementById('updDlPause'),
cancel:document.getElementById('updDlCancel')
};
}
function _updFmtSize(n){
n=Number(n)||0;
if(n>=1024*1024*1024)return (n/1024/1024/1024).toFixed(1)+' GB';
if(n>=1024*1024)return (n/1024/1024).toFixed(1)+' MB';
if(n>=1024)return (n/1024).toFixed(0)+' KB';
return n+' B';
}
function _updDlRender(){
var e=_updDlEls();
if(!e.card)return;
if(!_updDl.run&&_updDl.status!==3){
e.card.hidden=true;
return;
}
e.card.hidden=false;
var pct=_updDl.total>0?Math.max(0,Math.min(100,Math.round(_updDl.done*100/_updDl.total))):0;
e.title.textContent=_updDl.status===2?_t('已暂停'):(_updDl.status===3?_t('下载完成'):_t('正在下载更新'));
e.pct.textContent=pct+'%';
e.fill.style.width=pct+'%';
e.size.textContent=_updDl.total>0
? _updFmtSize(_updDl.done)+' / '+_updFmtSize(_updDl.total)
: _t('已下载')+' '+_updFmtSize(_updDl.done);
if(_updDl.status===1&&_updDl.speed>0){
e.speed.textContent=_updFmtSize(_updDl.speed)+'/s';
}else{
e.speed.textContent='';
}
e.pause.textContent=_updDl.status===2?_t('继续'):_t('暂停');
e.pause.disabled=(_updDl.status===3);
e.cancel.textContent=_updDl.status===3?_t('完成'):_t('取消下载');
e.cancel.disabled=false;
}
function _updDlStopPoll(){
if(_updDl.timer){clearInterval(_updDl.timer);_updDl.timer=null;}
}
function _updDlPoll(){
_updDlStopPoll();
_updDl.timer=setInterval(function(){
var raw='';
try{raw=webapp.updateProgress();}catch(e){return;}
var p=String(raw||'').split(',');
var done=Number(p[0])||0,total=Number(p[1])||0,status=Number(p[2])||0;
var now=Date.now();
if(_updDl.lastAt>0&&now>_updDl.lastAt){
var dt=(now-_updDl.lastAt)/1000;
var dv=done-_updDl.lastDone;
if(dt>0&&dv>0)_updDl.speed=dv/dt;
}
_updDl.lastDone=done;
_updDl.lastAt=now;
_updDl.done=done;
_updDl.total=total;
_updDl.status=status;
if(status===3){
_updDlStopPoll();
_updDl.run=false;
_updDl.path=String(webapp.updatePath?webapp.updatePath():'')||'';
_updDlRender();
_updDlInstall();
return;
}
if(status===4){
_updDlStopPoll();
_updDl.run=false;
_updDlRender();
toast(_t('下载失败，请检查网络后重试'));
return;
}
if(status===5){
_updDlStopPoll();
_updDl.run=false;
_updDlRender();
return;
}
_updDlRender();
},500);
}
function _updDlInstall(){
var ok=false;
try{ok=!!webapp.updateInstall();}catch(e){ok=false;}
if(!ok)toast(_t('无法拉起系统安装器，请允许本应用安装应用后重试'));
}
function _updDlStart(rel){
if(!rel||!rel.apk){toast(_t('未找到可下载的安装包'));return;}
if(_updDl.run)return;
var btn=_updBtn();
if(btn)_updSetBtn(_t('准备下载'),true);
_updResolveSource(rel.apk.url).then(function(src){
_updDl.run=true;
_updDl.paused=false;
_updDl.done=0;
_updDl.total=rel.apk.size||0;
_updDl.status=1;
_updDl.url=src;
_updDl.lastDone=0;
_updDl.lastAt=0;
_updDl.speed=0;
var rc=0;
try{rc=webapp.updateStart(src,rel.apk.name,UPD_DL_CB);}catch(e){rc=-1;}
if(!rc||rc<0){
_updDl.run=false;
if(btn)_updSetBtn(_t('检查更新'),false);
toast(_t('下载启动失败，请稍后重试'));
return;
}
_updDlRender();
_updDlPoll();
});
}
function _updDlPause(){
if(!_updDl.run||_updDl.status===2)return;
try{webapp.updatePause();}catch(e){}
_updDl.paused=true;
_updDlRender();
}
function _updDlResume(){
if(!_updDl.run||_updDl.status!==2)return;
var rc=0;
try{rc=webapp.updateResume(_updDl.url,UPD_DL_CB);}catch(e){rc=-1;}
if(rc<0){
/* .part 不在了,按新任务重启 */
_updDl.run=false;
_updDlStart({apk:{url:_updDl.url,name:_updDl.name||'notex-update.apk',size:_updDl.total}});
return;
}
_updDl.paused=false;
_updDl.status=1;
_updDlPoll();
}
function _updDlCancel(){
try{webapp.updateCancel();}catch(e){}
_updDlStopPoll();
_updDl.run=false;
_updDl.status=5;
_updDl.done=0;
_updDl.total=0;
_updDlRender();
}
/* 原生下载线程完成时回调:拿到路径后走安装 */
window[UPD_DL_CB]=function(ok,path){
if(!ok){_updDlStopPoll();_updDl.run=false;_updDlRender();toast(_t('下载失败'));return;}
_updDl.path=String(path||'');
};
/* @endregion */

/* @region 检查按钮与入口 */
function _updBtn(){
return document.getElementById('checkUpdateBtn');
}
function _updSetBtn(label,busy){
var b=_updBtn();
if(!b)return;
b.textContent=label;
b.disabled=!!busy;
b.classList.toggle('is-busy',!!busy);
}
function _updCurVersion(){
try{
if(typeof native==='object'&&native&&typeof native.versionName==='function'){
var v=native.versionName();
if(v)return String(v);
}
}catch(e){}
return (typeof APP_VERSION!=='string'||!APP_VERSION)?'1.9':String(APP_VERSION);
}
function _updOffline(){
try{return navigator&&navigator.onLine===false;}catch(e){return false;}
}
/* 检查主流程:拉列表 -> 按渠道挑最新 > 本机 -> 有更新弹窗,无更新静默(手动检查时给出提示) */
function updCheck(opts){
opts=opts||{};
if(_updDl.run){toast(_t('正在下载更新，请稍候'));return;}
if(_updSt.checking)return;
_updSt.checking=true;
var cur=_updCurVersion();
_updSetBtn(_t('检查中...'),true);
updRequestText(UPD_API).then(function(res){
_updSt.checking=false;
if(!res||res.status!==200){
if(!opts.silent){
_updSetBtn(_t('重试检查'),false);
toast(_t('检查更新失败，请检查网络后重试'));
}
return;
}
var list=null;
try{list=JSON.parse(res.text);}catch(e){list=null;}
if(!Array.isArray(list))list=[];
var rel=_updPickRelease(list,cur);
if(!rel){
_updSetBtn(_t('检查更新'),false);
if(!opts.silent)toast(_t('已是最新版本'));
return;
}
_updSetBtn(_t('有可用更新'),false);
_updShowDlg(rel,cur);
}).catch(function(){
_updSt.checking=false;
if(!opts.silent){
_updSetBtn(_t('重试检查'),false);
toast(_updOffline()?_t('当前无网络连接，请检查网络后重试'):_t('网络不可用，检查更新失败'));
}
});
}
/* @endregion */

/* @region 初始化与事件绑定 */
var _updSt={checking:false};
var _updChannelMenuBound=false;
function _updInjectChannelMenu(){
var m=document.getElementById('updChannelMenu');
if(!m){
m=document.createElement('div');
m.className='share-menu';
m.id='updChannelMenu';
m.setAttribute('role','menu');
m.innerHTML=''+
'<button class="mo ripple" data-chan-val="beta" role="menuitem"><span class="mo-check" data-ico="check"></span>'+_t('测试版（alpha 结尾）')+'</button>'+
'<button class="mo ripple" data-chan-val="stable" role="menuitem"><span class="mo-check" data-ico="check"></span>'+_t('稳定版（正式版）')+'</button>';
document.body.appendChild(m);
if(typeof fillIcons==='function')fillIcons(m);
}
if(_updChannelMenuBound)return m;
_updChannelMenuBound=true;
m.addEventListener('click',function(e){
var b=e.target.closest('[data-chan-val]');
if(!b)return;
_updSetChannel(b.getAttribute('data-chan-val'));
_updCloseChannelMenu();
});
return m;
}
function _updCloseChannelMenu(){
var m=document.getElementById('updChannelMenu');
var btn=document.getElementById('updChannelBtn');
if(m)m.classList.remove('open');
if(btn){
btn.classList.remove('open');
btn.setAttribute('aria-expanded','false');
}
}
function _updToggleChannelMenu(){
var btn=document.getElementById('updChannelBtn');
var m=_updInjectChannelMenu();
if(!btn||!m)return;
if(m.classList.contains('open')){_updCloseChannelMenu();return;}
_updSyncChannelUI();
m.classList.add('open');
btn.classList.add('open');
btn.setAttribute('aria-expanded','true');
if(typeof positionMenuAtAnchor==='function'){
var so=document.getElementById('setOverlay');
var boundEl=so?so.querySelector('.sheet-panel'):null;
positionMenuAtAnchor(m,btn,boundEl);
}else{
var r=btn.getBoundingClientRect();
m.style.left=r.left+'px';
m.style.top=(r.bottom+8)+'px';
}
}
function updInit(){
var b=_updBtn();
if(b&&!b._updBound){
b._updBound=true;
b.addEventListener('click',function(e){
e.preventDefault();
e.stopPropagation();
updCheck();
});
}
var ch=document.getElementById('updChannelBtn');
if(ch&&!ch._updBound){
ch._updBound=true;
ch.addEventListener('click',function(e){
e.preventDefault();
e.stopPropagation();
_updToggleChannelMenu();
});
}
var pause=document.getElementById('updDlPause');
if(pause&&!pause._updBound){
pause._updBound=true;
pause.addEventListener('click',function(e){
e.preventDefault();
if(_updDl.status===2)_updDlResume();
else _updDlPause();
});
}
var cancel=document.getElementById('updDlCancel');
if(cancel&&!cancel._updBound){
cancel._updBound=true;
cancel.addEventListener('click',function(e){
e.preventDefault();
if(_updDl.status===3){_updDlInstall();return;}
_updDlCancel();
});
}
_updSyncChannelUI();
}
if(document.readyState==='loading'){
document.addEventListener('DOMContentLoaded',updInit);
}else{
updInit();
}
/* 启动时自动检查:由 app.js 在设置开启时调用,延迟几秒避开首屏渲染 */
function updAutoCheck(){
try{
if(typeof settings!=='object'||!settings||!settings.autoCheckUpdate)return;
}catch(e){return;}
setTimeout(function(){try{updCheck({silent:true});}catch(e){}},3800);
}
window.UpdateChecker={
check:updCheck,auto:updAutoCheck,init:updInit,
compare:updCompareVer,parse:updParseRelease,
channel:_updChannel,setChannel:_updSetChannel
};
/* @endregion */
