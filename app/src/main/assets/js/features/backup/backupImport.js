/*
* @file       js/features/backup/backupImport.js
* @description 备份导入：分块读取、统一文件选择器与原生路径导入
* @version     3.2.1
*/
'use strict';
/* @region 备份列表点击恢复 */
/* 优先原生分块读取接口(若原生层实现);
   次选 Java 层分块读取(通过 webapp.runJava 注入,不依赖原生层);
   都失败时 toast 提示用户改用系统文件选择器导入。
   恢复流程统一交由 _showParsedResult 处理(摘要对话框 + 模式选择 + 撤销)。 */
async function _doRestore(name){
var perm=await requestStoragePermIfNeeded();
if(!perm.granted){guideStoragePerm(perm.neverAsk);return false;}
var path=EXT_BACKUP_DIR+name;
try{
var parsed=await _doRestoreChunked(path);
if(parsed&&!parsed.error){
return await _showParsedResult(parsed,name);
}
}catch(e){}
var b64=extRead(path);
if(!b64){
toast('读取备份文件失败，请使用系统文件选择器导入');
return false;
}
var text=_b64ToUtf8(b64);
if(!text){
toast('读取备份文件失败，请使用系统文件选择器导入');
return false;
}
var parsed2=_parseBackupTextAuto(text);
if(!parsed2||parsed2.error){
if(parsed2&&parsed2.error)toast(_parseErrMsg(parsed2.error));
return false;
}
return await _showParsedResult(parsed2,name);
}
/* 分块读取解析:Java 层或原生层接口按 1MB 分块读取;
   三种模式:
     - encrypted:逐行 base64 → 解密 → 累积明文 NDJSON → 一次性解析;
     - ndjson(v2):逐行喂入 _feedNDJSON,流式解析;
     - legacy(v1):累积完整文本 → parseBackupV1 */
async function _doRestoreChunked(path){
var CHUNK_SIZE=1024*1024;
var decoder=new TextDecoder('utf-8');
var buffer='';
var wholeText='';
var result=_emptyParsed();
var mode=null;
var offset=0;
var encLineBuf='';
var decryptedText='';
while(true){
var chunk=await _readChunk(path,offset,CHUNK_SIZE);
if(!chunk||!chunk.base64)break;
var bin=atob(chunk.base64);
var bytes=new Uint8Array(bin.length);
for(var k=0;k<bin.length;k++)bytes[k]=bin.charCodeAt(k);
var text=decoder.decode(bytes,{stream:true});
offset+=chunk.bytesRead;
if(mode===null){
buffer+=text;
var nl=buffer.indexOf('\n');
if(nl!==-1){
var firstLine=buffer.slice(0,nl);
if(_isEncryptedBackup(firstLine)){
mode='encrypted';
var r=_collectEncryptedLines('',buffer,decryptedText);
encLineBuf=r.buffer;decryptedText=r.text;buffer='';
}else if(_isNDJSONMeta(firstLine)){
mode='ndjson';
buffer=_feedNDJSON('',buffer,result);
}else{
mode='legacy';wholeText=buffer;buffer='';
}
}
}else if(mode==='encrypted'){
var r2=_collectEncryptedLines(text,encLineBuf,decryptedText);
encLineBuf=r2.buffer;decryptedText=r2.text;
}else if(mode==='ndjson'){
buffer=_feedNDJSON(text,buffer,result);
}else{
wholeText+=text;
}
if(chunk.bytesRead===0||offset>=chunk.totalSize)break;
}
if(mode===null){
buffer+=decoder.decode();
var nl2=buffer.indexOf('\n');
var firstLine2=nl2>=0?buffer.slice(0,nl2):buffer;
if(firstLine2.trim()&&_isEncryptedBackup(firstLine2)){
mode='encrypted';
var r3=_collectEncryptedLines('',buffer,decryptedText);
encLineBuf=r3.buffer;decryptedText=r3.text;
}else if(firstLine2.trim()&&_isNDJSONMeta(firstLine2)){
mode='ndjson';
buffer=_feedNDJSON('',buffer,result);
}else if(buffer.trim()){
mode='legacy';wholeText=buffer;buffer='';
}
}
if(mode==='encrypted'){
var r4=_collectEncryptedLines(decoder.decode(),encLineBuf,decryptedText);
encLineBuf=r4.buffer;decryptedText=r4.text;
if(encLineBuf.trim()){
var dec=_decryptBackupLine(encLineBuf);
if(dec!==null)decryptedText+=dec;
}
return _parseNDJSONFull(decryptedText);
}
if(mode==='ndjson'){
buffer=_feedNDJSON(decoder.decode(),buffer,result);
if(buffer.trim())_parseNDJSONLine(buffer,result);
return result;
}
if(mode==='legacy'){
wholeText+=decoder.decode();
var legacy=parseBackupV1(wholeText);
if(legacy.error)return legacy;
return legacy;
}
return {error:'invalid-structure'};
}
/* 一次性文本解析(整读场景):依据首行特征分流 */
function _parseBackupTextAuto(text){
if(!text)return {error:'invalid-json'};
var nl=text.indexOf('\n');
var firstLine=nl>=0?text.slice(0,nl):text;
if(_isEncryptedBackup(firstLine)){
return _parseEncryptedBackupText(text);
}
if(_isNDJSONMeta(firstLine)){
return _parseNDJSONFull(text);
}
return parseBackupV1(text);
}
function confirmRestore(name){
confirmDlg({
title:'恢复备份',
msg:(typeof t==='function'?t('将使用「{f}」恢复数据，请选择恢复方式。',{f:name}):'将使用「'+name+'」恢复数据，请选择恢复方式。'),
ok:'继续',
danger:false
}).then(function(ok){
if(!ok)return;
_doRestore(name);
});
}
/* @endregion */
/* @region 备份导入 */
/* 备份导入文件选择:
   首选统一选择器插件 BaiyunStudio.FilePicker(默认进入备份目录,过滤 .nox);
   插件缺失/不支持时保留原生 pickfile 与 <input type=file> 两级兜底 */
/* 备份导出时会镜像一份到公共下载目录，导入也从这里起步：两边落点一致，用户不必记路径 */
var PUBLIC_BACKUP_DIR='/storage/emulated/0/Download/NoteX';
function importFromSystem(){
/* 原生优先:系统文档选择器直接打开公共下载目录(备份导出的落点),一步就能选到;
   自绘选择器的「全局检录」在分区存储下扫不到公共目录,只作为兜底 */
if(hasFilePicker()){
var cbName='__yunjiPickCb_'+Date.now();
var settled=false;
var timer=setTimeout(function(){
/* 超时只并行给出降级入口,不撤销回调:用户可能在系统选择器里停留很久,
   撤掉回调会让他选完文件也毫无反应(导入静默失败);回调自身执行后即自删 */
_fallbackImport();
},30000);
window[cbName]=function(selectedPath){
clearTimeout(timer);
try{delete window[cbName];}catch(_){}
if(settled)return;
settled=true;
if(!selectedPath)return;
if(!/\.nox$/i.test(selectedPath)){toast('仅支持 .nox 备份文件');return;}
_importFromNativePath(selectedPath);
};
try{
webapp.pickfile(PUBLIC_BACKUP_DIR,cbName);
return;
}catch(e){
clearTimeout(timer);
try{delete window[cbName];}catch(_){}
}
}
var fp=window.BaiyunStudio&&window.BaiyunStudio.FilePicker;
if(fp&&typeof fp.open==='function'&&(!fp.isSupported||fp.isSupported())){
try{
fp.open({
defaultDir:EXT_BACKUP_DIR,
title:'导入备份文件',
confirmText:'导入',
multiple:false,
scope:'global',
extensions:['.nox'],
hint:(typeof t==='function'?t('只显示包含 .nox 备份文件的文件夹。备份默认在 {dir};想找具体文件可用顶部放大镜搜索，或点路径栏直接粘贴完整路径跳转。',{dir:EXT_BACKUP_DIR}):('只显示包含 .nox 备份文件的文件夹。备份默认在 '+EXT_BACKUP_DIR+';' +'想找具体文件可用顶部放大镜搜索，或点路径栏直接粘贴完整路径跳转。'))
}).then(function(result){
if(!result||!result.length){toast('已取消导入');return;}
var item=result[0];
if(item&&item.file){_processImportFile(item.file);return;}
var selectedPath=item&&item.path;
if(!selectedPath){_fallbackImport();return;}
if(!/\.nox$/i.test(selectedPath)){toast('仅支持 .nox 备份文件');return;}
_importFromNativePath(selectedPath);
}).catch(function(){_fallbackImport();});
return;
}catch(e){}
}
_fallbackImport();
}
function _fallbackImport(){
_notifyBackupPath('import');
toast((typeof t==='function'?t('备份文件位于 {dir}',{dir:EXT_BACKUP_DIR}):('备份文件位于 '+EXT_BACKUP_DIR)));
setTimeout(_importFromInput,300);
}
let _importingInput=null;
function _importFromInput(){
if(_importingInput){
try{if(_importingInput.parentNode)_importingInput.parentNode.removeChild(_importingInput);}catch(_){}
_importingInput=null;
}
var inp=document.createElement('input');
inp.type='file';
inp.accept='.nox';
inp.style.display='none';
document.body.appendChild(inp);
_importingInput=inp;
var cleanup=function(){
if(inp.parentNode)inp.parentNode.removeChild(inp);
if(_importingInput===inp)_importingInput=null;
};
inp.addEventListener('change',function(){
var f=inp.files&&inp.files[0];
cleanup();
if(!f)return;
if(!/\.nox$/i.test(f.name)){toast('仅支持 .nox 备份文件');return;}
_processImportFile(f);
});
window.addEventListener('focus',function onFocus(){
setTimeout(function(){
cleanup();
window.removeEventListener('focus',onFocus);
},300);
},{once:true});
inp.click();
}
async function _processImportFile(file){
try{
var parsed=await _parseBackupFileStream(file);
if(!parsed){toast('恢复失败');return;}
if(parsed.error){toast(_parseErrMsg(parsed.error));return;}
var ok=await _showParsedResult(parsed,file.name);
if(ok){
_clearBackupPathNotify();
if(typeof spGoTo==='function')spGoTo(null);
}
}catch(e){
toast('读取文件失败');
}
}
async function _importFromNativePath(path){
var name=path.split('/').pop();
try{
var parsed=await _doRestoreChunked(path);
if(parsed&&!parsed.error){
var ok=await _showParsedResult(parsed,name);
if(ok){
_clearBackupPathNotify();
if(typeof spGoTo==='function')spGoTo(null);
}
return;
}
}catch(e){}
var b64=extRead(path);
if(!b64){toast('读取备份文件失败');return;}
var text=_b64ToUtf8(b64);
var parsed2=_parseBackupTextAuto(text);
if(!parsed2||parsed2.error){
if(parsed2&&parsed2.error)toast(_parseErrMsg(parsed2.error));
return;
}
var ok2=await _showParsedResult(parsed2,name);
if(ok2){
_clearBackupPathNotify();
if(typeof spGoTo==='function')spGoTo(null);
}
}
/* @endregion */