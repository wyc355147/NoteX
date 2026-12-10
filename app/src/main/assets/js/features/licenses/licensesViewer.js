/*
* @file       js/features/licenses/licensesViewer.js
* @description 第三方许可查看器:列表渲染、正文读取与链接跳转
* @version     1.1.0
*/
'use strict';
/* @region 许可模块入口说明 */
/* 由 settings.js 迁出:许可查看是独立业务功能,与"设置面板交互"职责正交;
   规范 11.2 关注点分离——settings.js 只负责设置面板本身的交互与偏好应用,
   许可列表渲染、文件读取、链接跳转归位本模块;
   对外依赖:hasWebapp(bridge.js) / LICENSES(resources/licenses.js) / _resetObSheetState(onboarding.js)

   命名隔离:本模块(业务查看器)与 js/resources/licenses.js(静态元数据)职责正交,
   但同名易造成维护混淆,故本模块更名为 licensesViewer.js;
   版本 1.0.1 → 1.1.0(minor):路径变更影响外部引用,非纯内部实现调整 */
/* @endregion */
/* @region Base64 解码 */
function _licB64ToText(b64){
try{
var bin=atob(b64);
var bytes=[];
for(var i=0;i<bin.length;i++)bytes.push(bin.charCodeAt(i));
if(typeof TextDecoder==='function'){
return new TextDecoder('utf-8').decode(new Uint8Array(bytes));
}
return decodeURIComponent(escape(bin));
}catch(e){
try{return atob(b64);}catch(e2){return '';}
}
}
/* @endregion */
/* @region 许可文件读取 */
function _licReadFile(path){
if(hasWebapp&&typeof webapp.getfile==='function'){
try{
var b64=webapp.getfile(path);
if(b64)return _licB64ToText(b64);
}catch(e){}
}
return null;
}
/* @endregion */
/* @region 许可链接跳转 */
function _licOpenUrl(url){
if(hasWebapp&&typeof webapp.runJava==='function'){
try{
var safeUrl=url.replace(/\\/g,'\\\\').replace(/"/g,'\\"');
webapp.runJava(
'import android.content.Intent;'+
'import android.net.Uri;'+
'Intent _licIntent=new Intent(Intent.ACTION_VIEW,Uri.parse("'+safeUrl+'"));'+
'_licIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK);'+
'context.startActivity(_licIntent);'
);
return;
}catch(e){}
}
if(hasWebapp&&typeof webapp.browse==='function'){
try{webapp.browse(url);return;}catch(e){}
}
window.open(url,'_blank');
}
/* @endregion */
/* @region 许可列表渲染 */
function renderLicList(){
var body=$('#licListBody');
if(!body||typeof LICENSES==='undefined')return;
var html='';
for(var i=0;i<LICENSES.length;i++){
var lic=LICENSES[i];
html+='<div class="lic-item">'
+'<div class="lic-item-name">'+esc(lic.name)+'</div>';
if(lic.copyright){
html+='<div class="lic-item-copy">'+esc(lic.copyright)+'</div>';
}
html+='<div class="lic-item-type">'+esc(lic.type)+'</div>'
+'<div class="lic-item-url" data-url="'+esc(lic.url)+'">'+esc(lic.url)+'</div>';
if(lic.file||lic.licenseUrl){
html+='<div class="lic-item-view" data-id="'+lic.id+'">View License</div>';
}
html+='</div>';
}
body.innerHTML=html;
}
/* @endregion */
/* @region 许可详情面板 */
function openLicDetail(id){
var lic=null;
for(var i=0;i<LICENSES.length;i++){
if(LICENSES[i].id===id){lic=LICENSES[i];break;}
}
if(!lic)return;
if(lic.licenseUrl){_licOpenUrl(lic.licenseUrl);return;}
if(!lic.file)return;
var text=_licReadFile(lic.file);
if(!text){toast('协议文件读取失败');return;}
var sheet=$('#obSheetOverlay');
if(!sheet)return;
/* 打开前清除残留状态:统一入口,避免快速切换时旧定时器误清新增类 */
if(typeof _resetObSheetState==='function')_resetObSheetState();
/* 叠加治理:协议面板以透明子层级覆盖于设置之上,
   模糊与暗化由设置独立提供,无需动态抑制设置模糊,杜绝切换闪烁 */
sheet.classList.add('lic-mode');
sheet.classList.add('child-mode');
$('#obSheetTitle').textContent=lic.name;
$('#obSheetBody').innerHTML='<div class="lic-text">'+esc(text)+'</div>';
var licBody=$('#obSheetBody');
if(licBody)licBody.scrollTop=0;
sheet.classList.add('open');
}
/* @endregion */
/* @region 事件绑定 */
/* bindLicenses:许可列表的显式初始化入口。
   依规范 11.2 关注点分离原则,不再于文件加载时自执行,
   改由 app.js 在 bootApp 装配阶段统一调用。
   #licListBody 为 index.html 中的静态 DOM(位于设置面板子页 spPageLic),
   任意时机调用均可用;采用事件委托方式,子项动态渲染不失效 */
function bindLicenses(){
_on($('#licListBody'),'click',function(e){
var viewBtn=e.target.closest('.lic-item-view');
if(viewBtn){openLicDetail(viewBtn.dataset.id);return;}
var urlEl=e.target.closest('.lic-item-url');
if(urlEl){_licOpenUrl(urlEl.dataset.url);return;}
});
}
/* @endregion */