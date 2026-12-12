/*
* @file       js/features/backup/backupIO.js
* @description 备份 IO：外部存储、Java 分块读写与 Base64
* @version     3.3.2
*/
'use strict';
/* @region 模块说明 */
/* 本模块聚合备份的 IO 层能力:
   - 外部存储访问与路径探测;
   - Java 分块读取(用于超大备份流式导入);
   - Base64 编解码与分块写入;
   - 备份导出与清空前自动备份。
   导出流程本质上是"分块写入 + 文件名生成"的组合,与 IO 层同源;
   v3 起导出内容整体加密(由 backupFormat.js 的 buildEncryptedBackupText 生成),
   本模块仅负责写入,不感知加密细节,职责边界清晰。
   v3.3:导入候选列表(extListBackups)纳入定时自动备份 _auto_,
   自动备份与手动备份共用同一条恢复链路,过滤在前缀层完成。 */
/* @endregion */
/* @region 外部存储路径 */
/* 外部存储根路径动态探测:
   优先使用 webapp.getdira() 动态获取内存卡根目录,以适配多用户模式、
   非标准挂载点、未来非 Android 平台等场景;
   获取失败或返回值异常(不以 / 开头)时,回退到 Android 标准路径常量;
   IIFE 惰性求值:模块加载时执行一次,避免运行时重复探测;
   变量名 EXT_ROOT / EXT_BACKUP_DIR 保持不变,下游引用零改动 */
const EXT_ROOT=(function(){
var fallback='/storage/emulated/0/';
try{
if(typeof window.webapp==='object'&&window.webapp!==null&&typeof webapp.getdira==='function'){
var root=webapp.getdira();
if(root&&typeof root==='string'&&root.charAt(0)==='/'){
return (root.charAt(root.length-1)==='/'?root:root+'/')+'BaiyunStudio.data/CloudNoteX/';
}
}
}catch(e){}
return fallback+'BaiyunStudio.data/CloudNoteX/';
})();
const EXT_BACKUP_DIR=EXT_ROOT+'backup/';
/* @region 自动备份与自动保存文件名前缀 */
/* 清空前自动保存前缀:只为"清空主系统"这一危险操作兜底,
   仅在用户确认清空后、真正删除数据前写入;
   它不进导入候选列表(extListBackups),由数据页的
   "上次退出前未完成的自动备份"提示条单独承载 */
const EXT_AUTOSAVE_PREFIX='_autosave_';
/* 定时自动备份前缀:日常兜底产物,与手动导出同格式,
   会出现在"选择备份文件"列表里供直接恢复 */
const EXT_AUTO_PREFIX='_auto_';
/* @endregion */
/* @endregion */
/* @region 所有文件访问权限（备份目录在公共存储，Android 11+ 必需） */
/* 备份目录位于公共存储 /storage/emulated/0/BaiyunStudio.data/CloudNoteX/，
   Android 11+ 读写它需要 MANAGE_EXTERNAL_STORAGE（"所有文件访问"）；
   没有权限时原生 getdira() 退回应用专属目录，前端可用但用户看不到备份。
   extHasAllFilesAccess 返回 true 表示"可以按公共目录工作"（≤10 或已授权）。 */
function extHasAllFilesAccess(){
try{
if(typeof window.webapp==='object'&&window.webapp!==null&&typeof webapp.hasAllFilesAccess==='function')return !!webapp.hasAllFilesAccess();
return true;
}catch(e){return true;}
}
function extRequestAllFilesAccess(cbName){
try{
if(typeof window.webapp==='object'&&window.webapp!==null&&typeof webapp.requestAllFilesAccess==='function'){webapp.requestAllFilesAccess(cbName);return true;}
}catch(e){}
return false;
}
/* @endregion */
/* @region 外部存储访问 */
function extAvailable(){
return typeof window.webapp==='object'&&window.webapp!==null&&
typeof webapp.savefile==='function'&&typeof webapp.listfile==='function';
}
function extEnsureDir(path){
if(!extAvailable())return false;
try{
if(typeof webapp.stayfile==='function'&&webapp.stayfile(path))return true;
webapp.savefile(path,null);
return true;
}catch(e){return false;}
}
function extEnsureRoot(){
if(!extAvailable())return false;
return extEnsureDir(EXT_ROOT)&&extEnsureDir(EXT_BACKUP_DIR);
}
function extWrite(path,base64){
if(!extAvailable())return false;
try{webapp.savefile(path,base64);return true;}catch(e){return false;}
}
function extAppend(path,base64){
if(!extAvailable())return false;
if(typeof webapp.addfile!=='function')return false;
try{webapp.addfile(path,base64);return true;}catch(e){return false;}
}
function extList(path){
if(!extAvailable())return null;
try{return webapp.listfile(path);}catch(e){return null;}
}
function extRead(path){
if(!extAvailable())return null;
if(typeof webapp.gainfile!=='function')return null;
try{return webapp.gainfile(path);}catch(e){return null;}
}
function extDelete(path){
if(!extAvailable())return false;
if(typeof webapp.awayfile!=='function')return false;
try{webapp.awayfile(path);return true;}catch(e){return false;}
}
function _parseFileList(raw,filterFn){
var out=[];
if(!raw)return out;
raw.split('\\').forEach(function(seg){
if(!seg)return;
if(seg.charAt(seg.length-1)==='/')return;
if(filterFn&&!filterFn(seg))return;
out.push(seg);
});
return out;
}
/* 备份文件名 → 可比较的时间键(YYYYMMDDHHMMSS 的数值形式):
   手动导出、定时自动备份、清空前自动保存三种前缀都能识别;
   解析失败返回 0(排到最旧端),排序结果与目录枚举顺序无关 */
function _noxTimeKey(name){
var raw=String(name||'');
if(raw.indexOf(EXT_AUTOSAVE_PREFIX)===0)raw=raw.slice(EXT_AUTOSAVE_PREFIX.length);
else if(raw.indexOf(EXT_AUTO_PREFIX)===0)raw=raw.slice(EXT_AUTO_PREFIX.length);
var m=/^CloudNoteX-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})\.nox$/i.exec(raw);
if(!m)return 0;
return parseInt(m[1]+m[2]+m[3]+m[4]+m[5]+m[6],10)||0;
}
/* 备份文件名倒序(新→旧);同时间戳时按文件名字符串倒序保证结果稳定 */
function _noxSortDesc(a,b){
var ka=_noxTimeKey(a);
var kb=_noxTimeKey(b);
if(ka!==kb)return ka<kb?1:-1;
return a<b?1:(a>b?-1:0);
}
/* 可导入的备份列表(选择备份文件页与恢复入口的唯一来源):
   含手动导出与定时自动备份 _auto_,按文件名内嵌时间戳倒序;
   _autosave_ 仍排除——它是"清空主系统前的逃生备份",
   只在打断清空流程时存在,混进常规列表会被误当成日常备份;
   两者格式完全一致,恢复链路(backupImport)不区分前缀 */
function extListBackups(){
if(!extAvailable())return [];
var files=_parseFileList(extList(EXT_BACKUP_DIR),function(seg){
if(!/\.nox$/i.test(seg))return false;
if(seg.indexOf(EXT_AUTOSAVE_PREFIX)===0)return false;
return true;
});
files.sort(_noxSortDesc);
return files;
}
/* 纯手动导出列表:仅备份文件上限清理用它计数;
   extListBackups() 已含自动备份,两处口径必须分开,否则同批文件被算两次 */
function extListManualBackups(){
if(!extAvailable())return [];
var files=_parseFileList(extList(EXT_BACKUP_DIR),function(seg){
if(!/\.nox$/i.test(seg))return false;
if(seg.indexOf(EXT_AUTOSAVE_PREFIX)===0)return false;
if(seg.indexOf(EXT_AUTO_PREFIX)===0)return false;
return true;
});
files.sort(_noxSortDesc);
return files;
}
/* 定时自动备份枚举:上限清理与状态展示用;导入列表复用同一批文件 */
function extListAutoBackups(){
if(!extAvailable())return [];
var files=_parseFileList(extList(EXT_BACKUP_DIR),function(seg){
if(!/\.nox$/i.test(seg))return false;
if(seg.indexOf(EXT_AUTO_PREFIX)!==0)return false;
return true;
});
files.sort(_noxSortDesc);
return files;
}
function extFindAutosave(){
if(!extAvailable())return null;
var files=_parseFileList(extList(EXT_BACKUP_DIR),function(seg){
if(!/\.nox$/i.test(seg))return false;
if(seg.indexOf(EXT_AUTOSAVE_PREFIX)!==0)return false;
return true;
});
if(!files.length)return null;
files.sort(_noxSortDesc);
return files[0];
}
/* @endregion */
/* @region Java 分块读取(不依赖原生层新增接口) */
/* 问题背景:
   - 内部备份列表点击导入时,原实现依赖原生层接口 webapp.readfileChunk;
   - 若原生层未实现该接口,代码降级到 webapp.gainfile 整读,
     而 gainfile 返回完整 base64 字符串,在超大备份(>3 亿字符)下
     超出 V8 String 上限(约 10.7 亿字符)导致读取失败;
   - 系统文件选择器走 FileReader 分块路径可正常导入,验证了流式方案的可行性。

曲线救国方案:
   - 使用私有接口 webapp.runJava 在 Java 层实现分块读取;
   - 首次调用下发完整 Java 方法(方法驻留内存),后续仅触发调用;
   - Java 层通过 webview.evaluateJavascript 异步回调 JS;
   - 完全不需要原生层新增任何接口。

BeanShell 语法约束(依据 webapp 私有函数文档):
   - 严禁 @Override、严禁 Lambda(使用传统匿名内部类);
   - UI/webview 操作必须 webview.post(new Runnable(){...}) 切回主线程;
   - 方法驻留内存,可跨调用复用。

接口语义(与原生层接口约定一致,便于未来替换):
   - 输入: path(绝对路径), offset(字节偏移), length(读取字节数), callbackName(JS 回调名)
   - 回调: window[callbackName](base64, bytesRead, totalSize) */
const JAVA_FILE_IO=`import java.io.RandomAccessFile;
import android.util.Base64;
void yunjiReadFileChunk(String path,int offset,int length,String callbackName){
final String _path=path;
final int _offset=offset;
final int _length=length;
final String _cb=callbackName;
new Thread(new Runnable(){
public void run(){
String b64="";
int read=0;
long total=0;
RandomAccessFile raf=null;
try{
raf=new RandomAccessFile(_path,"r");
total=raf.length();
if(_offset<total){
raf.seek(_offset);
long avail=total-_offset;
int toRead=_length;
if(avail<(long)toRead)toRead=(int)avail;
byte[] buf=new byte[toRead];
read=raf.read(buf,0,toRead);
if(read>0){
b64=Base64.encodeToString(buf,0,read,Base64.NO_WRAP);
}else{
read=0;
}
}
}catch(Throwable e){
b64="";
read=0;
}finally{
if(raf!=null){try{raf.close();}catch(Throwable e){}}
}
final String _b64=b64;
final int _read=read;
final long _total=total;
webview.post(new Runnable(){
public void run(){
webview.evaluateJavascript(_cb+"('"+_b64+"',"+_read+","+_total+")",null);
}
});
}
}).start();
}
`;
let _fileIoJavaLoaded=false;
let _fileIoJavaFailed=false;
function _yjEnsureFileIo(){
if(_fileIoJavaLoaded)return true;
if(_fileIoJavaFailed)return false;
if(typeof webapp.runJava!=='function'){_fileIoJavaFailed=true;return false;}
try{
webapp.runJava(JAVA_FILE_IO);
_fileIoJavaLoaded=true;
return true;
}catch(e){
try{
webapp.runJava(JAVA_FILE_IO);
_fileIoJavaLoaded=true;
return true;
}catch(e2){
_fileIoJavaFailed=true;
return false;
}
}
}
function _yjReadChunk(path,offset,length){
return new Promise(function(resolve,reject){
if(!_yjEnsureFileIo()){reject(new Error('java io unavailable'));return;}
var cbName='__yjChunk_'+Date.now()+'_'+Math.random().toString(36).slice(2,7);
var timer=setTimeout(function(){
try{delete window[cbName];}catch(_){}
reject(new Error('chunk read timeout'));
},30000);
window[cbName]=function(b64,read,total){
clearTimeout(timer);
try{delete window[cbName];}catch(_){}
resolve({base64:b64||'',bytesRead:read||0,totalSize:total||0});
};
var escPath=String(path).replace(/\\/g,'\\\\').replace(/"/g,'\\"');
try{
webapp.runJava('yunjiReadFileChunk("'+escPath+'",'+offset+','+length+',"'+cbName+'");');
}catch(e){
clearTimeout(timer);
try{delete window[cbName];}catch(_){}
reject(e);
}
});
}
/* @endregion */
/* @region 分块读取统一入口 */
/* 优先原生接口(若原生层未来实现),次选 Java 层实现(本方案兜底) */
function _hasNativeChunkedRead(){
return typeof window.webapp==='object'&&window.webapp!==null&&
typeof webapp.readfileChunk==='function';
}
function _readChunk(path,offset,length){
if(_hasNativeChunkedRead()){
return new Promise(function(resolve,reject){
var cbName='__yjNC_'+Date.now()+'_'+Math.random().toString(36).slice(2,7);
var timer=setTimeout(function(){
try{delete window[cbName];}catch(_){}
reject(new Error('native chunk read timeout'));
},30000);
window[cbName]=function(base64,bytesRead,totalSize){
clearTimeout(timer);
try{delete window[cbName];}catch(_){}
resolve({base64:base64||'',bytesRead:bytesRead||0,totalSize:totalSize||0});
};
try{
webapp.readfileChunk(path,offset,length,cbName);
}catch(e){
clearTimeout(timer);
try{delete window[cbName];}catch(_){}
reject(e);
}
});
}
return _yjReadChunk(path,offset,length);
}
/* @endregion */
/* @region 文件选择接口约定 */
/* 若原生层未来实现 webapp.pickfile(initialDir, callbackName) 可自动生效;
   未实现时降级为系统通知 + 浏览器原生 input file。 */
function hasFilePicker(){
return typeof window.webapp==='object'&&window.webapp!==null&&
typeof webapp.pickfile==='function';
}
/* @endregion */
/* @region 系统通知 */
/* 用系统通知替代应用内 toast 提示用户备份文件位置。
   用户切到系统文件管理器后,应用内 toast 已不可见,
   系统通知保留在通知栏,用户可随时参考。
   通知 ID 固定为 900001,重复调用自动覆盖,避免堆积。
   action 参数区分场景:
     'import' → 提示用户选择 .nox 文件;
     'export' → 提示用户可查看已导出的备份文件 */
const _NOTIFY_ID_PATH=900001;
function _notifyBackupPath(action){
if(typeof webapp.notify!=='function')return;
var _t=(typeof t==='function')?t:function(k){return k;};
var hint=_t(action==='export'
?'可在文件管理器中查看已导出的备份文件。'
:'请在文件管理器中打开该路径，选择 .nox 文件。');
try{
/* 路径文案跟随实际目录动态生成:
   Android 11+ 分区存储下公共目录不可写,原生 getdira() 已返回应用专属外部目录,
   硬编码旧路径会让用户按提示去文件管理器里找一个不存在的文件夹 */
webapp.notify(
_NOTIFY_ID_PATH,
_t('Note 𝗫 · 备份文件位置'),
_t('备份文件位于:')+EXT_BACKUP_DIR+((typeof i18nLang==='function'&&i18nLang()==='en')?'. ':'。')+hint,
'webapp.toast('+JSON.stringify(_t('备份文件位于 ')+EXT_BACKUP_DIR)+');'
);
}catch(e){}
}
function _clearBackupPathNotify(){
if(typeof webapp.remove!=='function')return;
try{webapp.remove(_NOTIFY_ID_PATH);}catch(e){}
}
/* @endregion */
/* @region Base64 编解码 */
const _hasTextCodec=(typeof TextEncoder==='function'&&typeof TextDecoder==='function');
function _bytesToBinStr(bytes){
var bin='';
var chunk=0x8000;
for(var j=0;j<bytes.length;j+=chunk){
bin+=String.fromCharCode.apply(null,bytes.subarray(j,j+chunk));
}
return bin;
}
function _utf8ToB64(str){
if(_hasTextCodec){
try{
var bytes=new TextEncoder().encode(str);
return btoa(_bytesToBinStr(bytes));
}catch(e){}
}
var arr=[];
for(var i=0;i<str.length;i++){
var c=str.charCodeAt(i);
if(c<0x80){arr.push(c);}
else if(c<0x800){arr.push(0xC0|(c>>6),0x80|(c&0x3F));}
else if(c<0xD800||c>=0xE000){arr.push(0xE0|(c>>12),0x80|((c>>6)&0x3F),0x80|(c&0x3F));}
else{
i++;
var c2=str.charCodeAt(i);
var cp=0x10000+((c-0xD800)<<10)+(c2-0xDC00);
arr.push(0xF0|(cp>>18),0x80|((cp>>12)&0x3F),0x80|((cp>>6)&0x3F),0x80|(cp&0x3F));
}
}
var bin='';
var chunk2=0x8000;
for(var j2=0;j2<arr.length;j2+=chunk2){
bin+=String.fromCharCode.apply(null,arr.slice(j2,j2+chunk2));
}
return btoa(bin);
}
function _b64ToUtf8(b64){
var bin;
try{bin=atob(b64);}catch(e){return '';}
if(_hasTextCodec){
try{
var bytes=new Uint8Array(bin.length);
for(var i=0;i<bin.length;i++)bytes[i]=bin.charCodeAt(i);
return new TextDecoder('utf-8').decode(bytes);
}catch(e){}
}
var buf=new Uint8Array(bin.length);
for(var k=0;k<bin.length;k++)buf[k]=bin.charCodeAt(k);
var out='';
var n=buf.length;
var idx=0;
while(idx<n){
var b=buf[idx];
if(b<0x80){out+=String.fromCharCode(b);idx++;}
else if(b<0xE0){out+=String.fromCharCode(((b&0x1F)<<6)|(buf[idx+1]&0x3F));idx+=2;}
else if(b<0xF0){out+=String.fromCharCode(((b&0x0F)<<12)|((buf[idx+1]&0x3F)<<6)|(buf[idx+2]&0x3F));idx+=3;}
else{
var cp=((b&0x07)<<18)|((buf[idx+1]&0x3F)<<12)|((buf[idx+2]&0x3F)<<6)|(buf[idx+3]&0x3F);
cp-=0x10000;
out+=String.fromCharCode(0xD800+(cp>>10),0xDC00+(cp&0x3FF));
idx+=4;
}
}
return out;
}
/* @endregion */
/* @region 分块写入 */
/* 极限数据分块导出:每块 100 万字符,规避 V8 String 长度上限;
   首块 savefile 创建/覆盖,后续块 addfile 追加解码后字节;
   _safeSlice 保护 UTF-16 代理对不被切开,保证 UTF-8 编码等价性;
   每 5 块 setTimeout(0) 让出主线程,避免长时间冻结 UI。
   注意:v3 加密备份的文本已是 base64 行集合(纯 ASCII),
   UTF-8 编码与原始字节一一对应,分块边界不会引入编码问题。 */
const _EXPORT_CHUNK=1000000;
const _YIELD_EVERY=5;
function _safeSlice(text,start,end){
if(end>=text.length)return text.slice(start,end);
var c=text.charCodeAt(end-1);
if(c>=0xD800&&c<=0xDBFF)return text.slice(start,end+1);
return text.slice(start,end);
}
async function _writeChunked(path,text){
var total=text.length;
if(total<=_EXPORT_CHUNK)return extWrite(path,_utf8ToB64(text));
var first=_safeSlice(text,0,_EXPORT_CHUNK);
if(!extWrite(path,_utf8ToB64(first))){extDelete(path);return false;}
var pos=first.length;
var counter=0;
while(pos<total){
var chunk=_safeSlice(text,pos,pos+_EXPORT_CHUNK);
/* 分片写失败必须删掉已写入的半截文件:否则它会以 .nox 后缀留在备份目录,
   被恢复列表当成有效备份,用户以为备份成功,直到恢复时才解析失败 */
if(!extAppend(path,_utf8ToB64(chunk))){extDelete(path);return false;}
pos+=chunk.length;
counter++;
if(counter%_YIELD_EVERY===0){
await new Promise(function(res){setTimeout(res,0);});
}
}
return true;
}
/* @endregion */
/* @region 备份导出 */
/* 导出流程:
   1) buildEncryptedBackupText 生成加密 NDJSON 文本(每行一个 base64 加密块);
   2) 优先写入应用专属备份目录(BaiyunStudio.data/CloudNoteX/backup/);
   3) 无权限或无外部存储时降级为浏览器下载。
   与自动备份共用同一加密函数,保证任意设备的加密文件可互相解密。 */
async function exportBackup(){
/* 先把正文引用到的图片读进内存,再一次性构建备份文本:
   备份必须是"笔记 + 图片字节"的完整包,换设备才能原样恢复 */
try{if(typeof prepareBackupAssets==='function')await prepareBackupAssets();}catch(e){}
/* 隐私数据只在「备份范围」里勾选了对应类别时才收集(见 backupSettings.js 的 bkCollectPrivacy);
   收集到的是密文,本模块与格式层都不解密 */
var extra=null;
try{if(typeof bkCollectPrivacy==='function')extra=await bkCollectPrivacy();}catch(e){extra=null;}
/* v6 零知识分系统备份优先:每套系统用各自密码/DEK 加密,恢复时互不当守门员。
   仅在 ZKBackup 可用且构建成功时采用;任何异常(环境不支持、用户取消解锁)
   都降级到 v5 旧加密格式,保证"导出永不失败",只是不享有零知识保护。 */
var text=null;
if(typeof ZKBackup==='object'&&ZKBackup&&typeof ZKBackup.buildText==='function'){
/* 先走"不打断"路径:本次会话若已在锁屏/隐私门禁处验证过密码,
   DEK 已在内存里,这里直接加密导出,不再追问。
   只有确实拿不到 DEK(比如没经过锁屏就进来了)才允许弹一次密码框,
   因为"有密码的系统导出明文备份"等同于把数据白送。 */
try{text=await ZKBackup.buildText(extra,false);}catch(e){text=null;}
if(!text){
try{text=await ZKBackup.buildText(extra,true);}catch(e){text=null;}
}
}
if(!text)text=buildEncryptedBackupText(extra);
var perm=await requestStoragePermIfNeeded();
if(perm.granted&&extEnsureRoot()){
var name=_backupFileName();
if(await _writeChunked(EXT_BACKUP_DIR+name,text)){
/* 关键一步:再把同一份备份镜像到系统公共「下载」目录。
   Android 11+ 起 Android/data/ 对第三方文件管理器整体隐藏,
   备份写在应用专属目录里用户根本取不出来,卸载应用时还会被系统一并删除——
   不导出到公共目录就等于"备份了但拿不到"。
   Android 10+ 走 MediaStore 写自己创建的文件,不需要任何权限。 */
var pub='';
try{
if(typeof webapp==='object'&&webapp&&typeof webapp.exportPublic==='function'){
pub=webapp.exportPublic(EXT_BACKUP_DIR+name,name)||'';
}
}catch(e){pub='';}
if(pub){
toast(_t('已导出：')+pub);
try{
if(typeof webapp.notify==='function'){
/* 通知的点击动作必须是可独立求值的 JS 片段:不能引用此函数作用域里的局部变量,
   所以把路径直接内联进字符串字面量 */
var jsTip='webapp.toast('+JSON.stringify(_t('备份位于 ')+pub)+');';
webapp.notify(
_NOTIFY_ID_PATH,
_t('Note 𝗫 · 备份已导出'),
_t('备份文件已保存到「')+pub+_t('」\n可用任意文件管理器打开或转存，卸载应用也不会丢失。'),
jsTip
);
}
}catch(e){}
}else{
toast(_t('已导出至 ')+name);
}
return;
}
}
if(perm.neverAsk)guideStoragePerm(true);
download(_backupFileName(),text);
toast('已导出备份文件');
}
async function autosaveBeforeClear(){
if(!extAvailable())return null;
var perm=await requestStoragePermIfNeeded();
if(!perm.granted)return null;
if(!extEnsureRoot())return null;
var name=_autosaveFileName();
try{if(typeof prepareBackupAssets==='function')await prepareBackupAssets();}catch(e){}
/* 清空前自动备份固定为"主系统全量、不含隐私":
   本流程的用途是给"清空主系统"留撤销/回滚的逃生舱,而清空本就不触碰隐私系统,
   隐私密文没有理由再落一份到磁盘(多一份副本就多一个离线解密面) */
/* 自动备份无人值守:不弹密码框。有缓存 DEK 则写 v6 零知识格式,
   否则降级 v5 旧加密——绝不因弹框或解锁失败阻断"清空前逃生舱" */
var text=null;
if(typeof ZKBackup==='object'&&ZKBackup&&typeof ZKBackup.buildText==='function'){
try{text=await ZKBackup.buildText(null,false);}catch(e){text=null;}
}
if(!text)text=buildEncryptedBackupText(null);
if(await _writeChunked(EXT_BACKUP_DIR+name,text))return name;
return null;
}
/* @endregion */