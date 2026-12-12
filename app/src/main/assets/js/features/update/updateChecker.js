/*
* @file       js/features/update/updateChecker.js
* @description 检查更新：拉取 GitHub 发行版并比对版本
* @version    1.2.0
*/
'use strict';
/* @region 发行版接口与常量 */
/* 仓库与接口:走 GitHub 公开 REST,无需任何凭据;
   Accept 头指定 v3 稳定版媒体类型,避免未来接口默认版本变化影响解析 */
const UPD_REPO='wyc355147/NoteX';
const UPD_API='https://api.github.com/repos/'+UPD_REPO+'/releases/latest';
const UPD_PAGE='https://github.com/'+UPD_REPO+'/releases/latest';
/* 请求超时:手机网络切换(4G<->WiFi)时握手可能长时间挂住,
   8 秒足够一次正常请求,超过就当作不可达,由调用方给出可重试提示 */
const UPD_TIMEOUT=8000;
/* @endregion */
/* @region 版本号解析与比较 */
/* 版本串形态:1.0.22_Beta(应用内)、1.0.22_beat(仓库 tag)、v1.0.22(常见写法);
   解析策略是把数字段与预发布标记分开:
   - 数字段按点切分,逐位比较,缺位补 0(1.0 与 1.0.0 视为相同);
   - 预发布标记(_Beta/_beat)只用于展示,不参与"是否有更新"的判定——
     仓库写 beat、应用内写 Beta 属同一含义,纳入口径会造成永久误报;
   这样做的代价是同版本号下无法区分正式/预发布,但本项目的发行版
   全部是测试版,区分它们没有意义 */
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
/* @region 网络请求：原生 fetch 与 Java 兜底 */
/* file:// 页面里 fetch 到 https 受 WebView 的跨源策略约束,
   部分 ROM 会直接拒绝(origin 为 null 被当作不透明来源);
   因此这里保留两条路:先试 fetch(成功则最轻),
   失败再走 Java 层的 HttpURLConnection —— 与备份模块读取文件同一套
   runJava + evaluateJavascript 回传范式,不依赖原生层新增接口 */
let _updJavaLoaded=false;
function _updJavaSource(){
/* 只注入一次,方法驻留内存;回调带 HTTP 状态码,便于区分 404 与网络错误 */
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
'c.setConnectTimeout(8000);'+
'c.setReadTimeout(10000);'+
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
},15000);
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
/* @region 发行版响应解析 */
/* 只信任结构化字段,任何缺失都降级为 null 而不是抛错:
   仓库将来可能换 tag 命名、可能没传 assets、body 可能为空 */
function updParseRelease(text){
var data;
try{data=JSON.parse(text);}catch(e){return null;}
if(!data||typeof data!=='object')return null;
var tag=String(data.tag_name||data.name||'').trim();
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
publishedAt:String(data.published_at||''),
};
}
/* @endregion */
/* @region 打开外部链接与下载 */
/* 与第三方许可的 _licOpenUrl 同一实现范式:
   用 ACTION_VIEW 把 URL 交给系统 —— 浏览器打开网页、下载器接管 APK,
   应用侧不碰存储权限,也不需要自己下载与校验安装包 */
function updOpenUrl(url){
if(!url)return false;
var hasWa=(typeof webapp==='object'&&webapp!==null&&typeof webapp.runJava==='function');
if(hasWa){
try{
var safe=String(url).replace(/\\/g,'\\\\').replace(/"/g,'\\"');
webapp.runJava(
'import android.content.Intent;'+
'import android.net.Uri;'+
'Intent _updIntent=new Intent(Intent.ACTION_VIEW,Uri.parse("'+safe+'"));'+
'_updIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK);'+
'context.startActivity(_updIntent);'
);
return true;
}catch(e){}
}
if(typeof webapp==='object'&&webapp!==null&&typeof webapp.browse==='function'){
try{webapp.browse(url);return true;}catch(e){}
}
/* 最后兜底:普通窗口打开,本地预览环境走这条 */
try{window.open(url,'_blank');return true;}catch(e){}
return false;
}
/* @region 内置下载器（规划 2.9） */
/* 规划 2.9 明确要求:更新包必须在应用内部完成下载,不再把 APK 直链交给浏览器/第三方下载器。
   原生 webapp.download / downloadProgress / installApk 已就绪,这里负责把前端接上去。
   下载状态码沿用系统 DownloadManager: 1=排队 2=进行中 4=等待网络 8=成功 16=失败 */
var _updDlTimer=null;
/* 最近一次下载完成的应用内绝对路径，用于「安装被拦后重试」时免二次下载 */
var _updDlPath='';
function _updPollStop(){
if(_updDlTimer){clearInterval(_updDlTimer);_updDlTimer=null;}
}
function _updPollStart(id){
_updPollStop();
_updDlTimer=setInterval(function(){
try{
var raw=webapp.downloadProgress(id);
if(!raw){_updPollStop();return;}
var p=String(raw).split(',');
var done=Number(p[0])||0, total=Number(p[1])||0, status=Number(p[2])||0;
if(status===8||status===16){_updPollStop();return;}
if(status===4){_updSetBtn('等待网络','',true);return;}
if(total>0){
var pct=Math.max(0,Math.min(100,Math.round(done*100/total)));
_updSetBtn('下载中 '+pct+'%','',true);
}else{
_updSetBtn('下载中','',true);
}
}catch(e){_updPollStop();}
},600);
}
/* 是否具备内置下载能力:三个方法缺一不可,否则退回系统下载 */
function _updHasBuiltinDl(){
return typeof webapp==='object'&&webapp!==null
&&typeof webapp.download==='function'
&&typeof webapp.installApk==='function';
}
/* @endregion */
/* 下载安装包:优先应用内下载并直接调起安装器,
   该发行版没传安装包时退回 Release 页面,由用户自行取 */
function updDownload(){
var s=_updState;
if(!s||!s.release)return;
if(!s.release.apk||!s.release.apk.url){
toast('该版本未附带安装包，已为你打开 Release 页面');
updOpenUrl(s.release.htmlUrl||UPD_PAGE);
return;
}
var dl=s.release.apk;
/* 上一轮已下载完成但安装被拦（例如还没允许「安装未知应用」）：
   直接复用已下载文件，不重复消耗流量 */
if(_updDlPath&&_updHasBuiltinDl()){
var retry=false;
try{retry=webapp.installApk(_updDlPath);}catch(e){retry=false;}
if(retry)return;
_updDlPath='';
}
if(_updHasBuiltinDl()){
try{
var cbName='__updDlDone';
window[cbName]=function(ok,path){
window[cbName]=null;
_updPollStop();
if(ok&&path){
_updDlPath=path;
toast('下载完成，正在调起安装器');
var started=false;
try{started=webapp.installApk(path);}catch(e){started=false;}
_updSetBtn(started?'已调起安装':'安装已下载的更新','',false);
if(!started){
toast('请在系统设置中允许本应用安装应用，然后返回点击「安装已下载的更新」');
}
}else{
toast('内置下载失败，可改用浏览器下载');
_updSetBtn('下载更新','',false);
}
};
var id=webapp.download(dl.url,dl.name||'notex-update.apk',cbName);
if(id>0){
_updPollStart(id);
_updSetBtn('下载中 0%','',true);
toast('已开始下载更新包');
return;
}
}catch(e){}
}
/* 没有内置能力或启动失败：退回系统下载（旧行为，仅作兜底） */
var ok=updOpenUrl(dl.url);
toast(ok?'已交给系统下载':'无法调起下载，请稍后重试');
}
/* @endregion */
/* @region 检查流程与按钮状态 */
let _updState={status:'idle',release:null,current:''};
function _updBtn(){
return document.getElementById('checkUpdateBtn');
}
function _updSetBtn(text,cls,disabled){
var b=_updBtn();
if(!b)return;
b.textContent=text;
b.className='upd-btn ripple'+(cls?' '+cls:'');
b.disabled=!!disabled;
}
/* 失败原因的口径:
    以前只有"暂无可用的发行版"一句,没网时也这么说,用户无法判断该去做什么。
    这里把三种情况分开:
    - 请求直接抛错/超时(status 0):两条通道都不通,就是网络不可用;
    - 系统自报离线:优先按"无网络连接"提示,引导去连网;
    - HTTP 404:GitHub 的 404 一定是 JSON 体({"message":"Not Found"}),
      而被运营商/代理/拦截页顶回来的通常是 HTML 或空串,
      这种情况按网络异常提示才贴近事实,只有真 JSON 才敢说"暂无可用的发行版" */
function _updOffline(){
try{
if(typeof navigator==='object'&&navigator&&navigator.onLine===false)return true;
}catch(e){}
return false;
}
function _updLooksJson(text){
var s=String(text||'').trim();
if(!s)return false;
var c=s.charAt(0);
return c==='{'||c==='[';
}
function _updFailText(code,text){
if(code===0)return '网络不可用，检查更新失败';
if(_updOffline())return '当前无网络连接，请检查网络后重试';
if(code===404)return _updLooksJson(text)?'暂无可用的发行版':'网络异常，无法获取发行版信息，请检查网络后重试';
return '检查更新失败，请检查网络后重试';
}
function _updCurrentVersion(){
try{
if(typeof native==='object'&&native&&typeof native.versionName==='function'){
var v=native.versionName();
if(v)return String(v);
}
}catch(e){}
return '';
}
function _updResetLater(ms){
clearTimeout(_updState._t);
_updState._t=setTimeout(function(){
if(_updState.status==='latest'||_updState.status==='error'){
_updState.status='idle';
_updSetBtn('检查更新','',false);
}
},ms||3600);
}
/* 点击入口:按当前状态分派,避免重复请求;
   已有新版本时按钮语义变成"去下载",而不是再查一次 */
function updOnBtnClick(){
var s=_updState;
if(s.status==='checking')return;
if(s.status==='hasUpdate'){
updDownload();
return;
}
updCheck();
}
function updCheck(opts){
var silent=!!(opts&&opts.silent);
var s=_updState;
/* 静默模式(启动时自动检查)不碰按钮、不占状态机:用户可能正点着按钮,
   后台那次请求只负责"发现就提示",失败就静默收场 */
if(!silent){
s.status='checking';
s.release=null;
_updSetBtn('检查中…','is-busy',true);
}
/* 手动检查时系统已报离线,就别再等 8 秒超时:直接给出可执行的提示 */
if(!silent&&_updOffline()){
s.status='error';
_updSetBtn('检查更新','',false);
toast('当前无网络连接，请检查网络后重试');
_updResetLater(2400);
return;
}
updRequestText(UPD_API).then(function(res){
if(silent){
if(!res||res.status!==200)return;
var relS=updParseRelease(res.text);
if(!relS||!relS.version)return;
var curS=_updCurrentVersion();
var cmpS=updCompareVer(relS.version.raw,curS);
if(cmpS===null||cmpS<=0)return;
if(!(typeof confirmDlg==='function')){toast((typeof t==='function'?t('发现新版本 {v}',{v:relS.version.label}):'发现新版本 '+relS.version.label));return;}
var okS=relS.apk?'立即下载':'打开 Release 页面';
confirmDlg({
title:(typeof t==='function'?t('发现新版本 {v}',{v:relS.version.label}):'发现新版本 '+relS.version.label),
msg:(typeof t==='function'?t('当前版本 {v}。',{v:curS}):'当前版本 '+curS+'。')+(relS.apk?(typeof t==='function'?t('可下载新的安装包。'):'可下载新的安装包。'):(typeof t==='function'?t('该版本未附带安装包，可前往 Release 页面查看。'):'该版本未附带安装包，可前往 Release 页面查看。')),
ok:okS,
cancel:'稍后',
}).then(function(v){
if(!v)return;
if(relS.apk&&relS.apk.url)updOpenUrl(relS.apk.url);
else updOpenUrl(relS.page||UPD_PAGE);
});
return;
}
if(!res||res.status!==200){
s.status='error';
_updSetBtn('检查更新','',false);
var code=res?res.status:0;
toast(_updFailText(code,res?res.text:''));
_updResetLater(2400);
return;
}
var rel=updParseRelease(res.text);
if(!rel||!rel.version){
s.status='error';
_updSetBtn('检查更新','',false);
toast(_updLooksJson(res.text)?'发行版信息无法识别':'网络异常，无法获取发行版信息，请检查网络后重试');
_updResetLater(2400);
return;
}
s.release=rel;
s.current=_updCurrentVersion();
var cmp=updCompareVer(rel.version.raw,s.current);
if(cmp===null){
/* 本地取不到版本号(非桥环境)时不下结论,只把仓库版本报出来 */
s.status='latest';
_updSetBtn('已是最新','is-ok',false);
toast('最新版本 '+rel.version.label);
_updResetLater();
return;
}
if(cmp<=0){
s.status='latest';
_updSetBtn('已是最新','is-ok',false);
toast('当前已是最新版本');
_updResetLater();
return;
}
s.status='hasUpdate';
_updSetBtn('发现新版本','is-new',false);
var okTxt=rel.apk?'立即下载':'打开 Release 页面';
confirmDlg({
title:(typeof t==='function'?t('发现新版本 {v}',{v:rel.version.label}):'发现新版本 '+rel.version.label),
msg:(typeof t==='function'?t('当前版本 {v}。',{v:s.current}):'当前版本 '+s.current+'。')+(rel.apk?(typeof t==='function'?t('可下载新的安装包。'):'可下载新的安装包。'):(typeof t==='function'?t('该版本未附带安装包，可前往 Release 页面查看。'):'该版本未附带安装包，可前往 Release 页面查看。')),
ok:okTxt,
cancel:'稍后',
}).then(function(v){
if(v)updDownload();
else _updResetLater(0);
});
}).catch(function(){
/* 两条通道都失败(fetch 被拦且没有 Java 桥,或离线):静默检查时不打扰用户,
   手动检查才提示——否则没网时开应用就弹一条失败提示 */
if(silent)return;
s.status='error';
_updSetBtn('检查更新','',false);
toast(_updOffline()?'当前无网络连接，请检查网络后重试':'网络不可用，检查更新失败');
_updResetLater(2400);
});
}
/* @endregion */
/* @region 初始化与事件绑定 */
function updInit(){
var b=_updBtn();
if(!b||b._updBound)return;
b._updBound=true;
b.addEventListener('click',function(e){
e.preventDefault();
e.stopPropagation();
updOnBtnClick();
});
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
window.UpdateChecker={check:updCheck,auto:updAutoCheck,openUrl:updOpenUrl,compare:updCompareVer,parse:updParseRelease};
/* @endregion */
