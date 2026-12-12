/*
* @file       js/features/backup/backupUI.js
* @description 备份列表渲染、多选管理、长按菜单与恢复对话框
* @version     3.1.3
*/
'use strict';
/* @region 恢复对话框 */
/* 恢复对话框:动态注入 + 单例复用;
   展示备份摘要与恢复模式选择,返回 'merge' / 'replace' / null;
   模式语义:
     - merge(默认)  :保留当前数据，只添加与更新;
     - replace      :清空当前数据，完全使用备份内容。
   依赖:makeSeg(segment.js) / fillIcons(render.js) / _buildBackupSummary(backupFormat.js)

   遮罩点击保护期(关键修复):
   本对话框打开前,调用链通常会经历:
     确认对话框(#dlgWrap) → 应用锁验证对话框(#appLockDlg) → 本对话框;
   用户点击密码数字键的"幽灵 click"可能在对话框切换完成后派发,
   恰好落在本对话框的全屏遮罩上,导致本对话框被立即关闭,
   用户感知为"输入密码后没有后续流程";
   本保护期在对话框打开后的 400ms 内忽略遮罩点击,
   与项目 menus.js 的 _ctxOpenedAt 时间防抖策略一致,
   从根源杜绝切换期间的幽灵点击穿透 */
let _restoreDlgInjected=false;
let _restoreDlgSeg=null;
function _injectRestoreDlg(){
if(_restoreDlgInjected)return;
var wrap=document.createElement('div');
wrap.className='dlg-wrap';
wrap.id='restoreDlgWrap';
wrap.innerHTML=
'<div class="dlg">'+
'<h3>恢复备份</h3>'+
'<p id="restoreDlgSummary"></p>'+
'<div class="set-row">'+
'<div class="set-row-main">'+
'<div><div class="lab">恢复模式</div><div class="sub" id="restoreDlgModeDesc">保留当前数据，只添加与更新</div></div>'+
'</div>'+
'<div class="seg seg-sm" id="restoreDlgModeSeg">'+
'<i class="seg-thumb"></i>'+
'<button data-value="merge" class="is-on">合并</button>'+
'<button data-value="replace">覆盖</button>'+
'</div>'+
'</div>'+
'<div class="dlg-acts">'+
'<button class="btn ripple" id="restoreDlgCancel">取消</button>'+
'<button class="btn btn-accent ripple" id="restoreDlgOk">开始恢复</button>'+
'</div>'+
'</div>';
document.body.appendChild(wrap);
if(typeof fillIcons==='function')fillIcons(wrap);
_restoreDlgSeg=makeSeg(wrap.querySelector('#restoreDlgModeSeg'),function(v){
var desc=document.getElementById('restoreDlgModeDesc');
if(desc){
desc.textContent=v==='merge'
?'保留当前数据，只添加与更新'
:'清空当前数据，完全使用备份内容';
}
var ok=document.getElementById('restoreDlgOk');
if(ok){
ok.classList.toggle('btn-danger',v==='replace');
ok.classList.toggle('btn-accent',v!=='replace');
}
});
_restoreDlgInjected=true;
}
/* 显示恢复对话框:Promise 解析为用户选择的模式,取消时为 null;
   遮罩点击保护期:_openedAt 记录打开时刻,
   打开后 400ms 内的遮罩点击被忽略,防止切换期间的幽灵 click 关闭对话框 */
function _showRestoreDialog(parsed,name){
_injectRestoreDlg();
return new Promise(function(resolve){
var wrap=document.getElementById('restoreDlgWrap');
var sum=document.getElementById('restoreDlgSummary');
if(sum){
var time=_formatBackupTime(parsed.exportedAt);
var head=time?(typeof t==='function'?t('（{time} 导出）',{time:time}):('（'+time+' 导出）')):'';
sum.textContent=(typeof t==='function'?t('「{name}」{head} 包含 {summary}。请选择恢复方式。',{name:name,head:head,summary:_buildBackupSummary(parsed)}):('「'+name+'」'+head+' 包含 '+_buildBackupSummary(parsed)+'。请选择恢复方式。'));
}
if(_restoreDlgSeg&&_restoreDlgSeg.setByValue)_restoreDlgSeg.setByValue('merge');
var desc=document.getElementById('restoreDlgModeDesc');
if(desc)desc.textContent='保留当前数据，只添加与更新';
var ok=document.getElementById('restoreDlgOk');
if(ok){ok.classList.add('btn-accent');ok.classList.remove('btn-danger');}
wrap.classList.add('open');
var _openedAt=Date.now();
var done=function(v){
wrap.classList.remove('open');
document.getElementById('restoreDlgOk').onclick=null;
document.getElementById('restoreDlgCancel').onclick=null;
wrap.onclick=null;
resolve(v);
};
document.getElementById('restoreDlgOk').onclick=function(){
var segEl=document.getElementById('restoreDlgModeSeg');
var mode='merge';
if(segEl){
var on=segEl.querySelector('button.is-on');
if(on)mode=on.dataset.value||'merge';
}
done(mode);
};
document.getElementById('restoreDlgCancel').onclick=function(){done(null);};
wrap.onclick=function(e){
if(e.target===wrap){
if(Date.now()-_openedAt<400)return;
done(null);
}
};
});
}
/* @endregion */
/* @region 备份列表渲染 */
async function enterBackupPage(){
if(typeof resetAutosaveTipState==='function')resetAutosaveTipState();
if(extAvailable()){
var perm=await requestStoragePermIfNeeded();
if(!perm.granted){
guideStoragePerm(perm.neverAsk);
var list=document.getElementById('backupList');
if(list)list.innerHTML='<div class="backup-empty">未获得存储权限，无法读取备份文件</div>';
_hideAutosaveTip();
return;
}
}
renderBackupList();
checkAutosaveTip();
}
/* @region 所有文件访问权限引导（备份目录在公共存储，Android 11+ 必需） */
let _backupPermAsked=false;
/* 请求"所有文件访问"：确认后跳系统设置页；用户从设置返回时由 visibilitychange 复查并刷新列表 */
function requestBackupAccess(force){
if(typeof extHasAllFilesAccess!=='function')return;
if(extHasAllFilesAccess())return;
if(!force&&_backupPermAsked)return;
_backupPermAsked=true;
confirmDlg({
title:'需要文件访问权限',
msg:'备份目录位于公共存储（BaiyunStudio.data/CloudNoteX）。授予「所有文件访问」后，才能识别目录里的备份文件并直接保存。',
ok:'前往设置'
}).then(function(yes){
if(!yes)return;
window.__notexBackupPermCb=function(){
if(extHasAllFilesAccess()){
toast('已获得文件访问权限');
renderBackupList();
}else{
toast('尚未开启「所有文件访问」');
}
};
if(!extRequestAllFilesAccess('__notexBackupPermCb'))toast('当前环境无法跳转系统设置');
});
}
/* 从系统设置返回：权限刚打开时刷新备份列表（空态→真实文件） */
document.addEventListener('visibilitychange',function(){
if(document.visibilityState!=='visible')return;
if(typeof extHasAllFilesAccess!=='function'||!extHasAllFilesAccess())return;
var list=document.getElementById('backupList');
if(list&&list.querySelector('.backup-empty'))renderBackupList();
});
/* @endregion */
function renderBackupList(){
var list=document.getElementById('backupList');
if(!list)return;
if(!extAvailable()){
list.innerHTML='<div class="backup-empty">当前环境不支持内部备份，请使用系统文件选择器导入。</div>';
return;
}
var files=extListBackups();
if(!files.length){
if(typeof extHasAllFilesAccess==='function'&&!extHasAllFilesAccess()){
list.innerHTML='<div class="backup-empty">需要「所有文件访问」权限才能读取备份目录<br>'
+'<button class="backup-empty-btn" id="backupPermBtn">前往开启</button></div>';
var pb=$('#backupPermBtn');
if(pb)pb.addEventListener('click',function(){requestBackupAccess();});
}else{
list.innerHTML='<div class="backup-empty">备份目录中暂无文件</div>';
}
return;
}
list.innerHTML=files.map(function(name){
return '<button class="backup-item ripple" data-backup="'+esc(name)+'">'+
'<i class="backup-mck">'+CHECK+'</i>'+
'<span class="backup-ico">'+ICON.save+'</span>'+
'<span class="backup-meta">'+
'<b>'+esc(_formatBackupName(name))+'</b>'+
'<i>'+(name.indexOf('_auto_')===0?'自动备份':'手动导出')+'</i>'+
'</span>'+
'</button>';
}).join('');
}
/* @endregion */
/* @region 备份多选管理 */
let _backupSelecting=false;
const _backupSelected=new Set();
function _enterBackupSel(name){
var page=document.getElementById('spPageBackup');
if(!page)return;
_backupSelecting=true;
_backupSelected.clear();
if(name)_backupSelected.add(name);
page.classList.add('sel-active');
_syncBackupSelUI();
}
function _exitBackupSel(){
var page=document.getElementById('spPageBackup');
_backupSelecting=false;
_backupSelected.clear();
if(page)page.classList.remove('sel-active');
_syncBackupSelUI();
}
function _toggleBackupSel(name){
if(_backupSelected.has(name))_backupSelected.delete(name);
else _backupSelected.add(name);
if(!_backupSelected.size){_exitBackupSel();return;}
_syncBackupSelUI();
}
function _syncBackupSelUI(){
var list=document.getElementById('backupList');
if(list){
list.querySelectorAll('.backup-item').forEach(function(el){
el.classList.toggle('is-selected',_backupSelected.has(el.dataset.backup));
});
}
var cnt=document.getElementById('backupSelCount');
if(cnt)cnt.textContent=(typeof t==='function'?t('已选 {n} 项',{n:_backupSelected.size}):('已选 '+_backupSelected.size+' 项'));
}
_on(document.getElementById('backupSelCancel'),'click',_exitBackupSel);
_on(document.getElementById('backupSelAll'),'click',function(){
var files=extListBackups();
if(_backupSelected.size>=files.length){_exitBackupSel();return;}
files.forEach(function(n){_backupSelected.add(n);});
_syncBackupSelUI();
});
_on(document.getElementById('backupSelDel'),'click',function(){
if(!_backupSelected.size)return;
var names=[..._backupSelected];
confirmDlg({
title:'删除备份',
msg:(typeof t==='function'?t('将永久删除选中的 {n} 个备份文件，此操作无法撤销。',{n:names.length}):'将永久删除选中的 '+names.length+' 个备份文件，此操作无法撤销。'),
ok:'删除',
danger:true
}).then(function(ok){
if(!ok)return;
var success=0;
names.forEach(function(n){if(extDelete(EXT_BACKUP_DIR+n))success++;});
_exitBackupSel();
renderBackupList();
toast((typeof t==='function'?t('已删除 {n} 个备份文件',{n:success}):('已删除 '+success+' 个备份文件')));
});
});
/* @endregion */
/* @region 备份长按菜单 */
let _backupCtxName=null;
let _backupCtxClickBlocked=false;
let _backupCtxOpenedAt=0;
function _openBackupCtx(name,x,y){
var mc=$('#backupCtx');
if(!mc)return;
_backupCtxName=name;
var so=document.getElementById('setOverlay');
var boundEl=so?so.querySelector('.sheet-panel'):null;
positionMenuAtPoint(mc,x,y,boundEl);
mc.classList.add('open');
_backupCtxOpenedAt=Date.now();
}
function _closeBackupCtx(){
var mc=$('#backupCtx');
if(mc)mc.classList.remove('open');
}
_on(document.getElementById('backupList'),'contextmenu',function(e){
var btn=e.target.closest('[data-backup]');
if(!btn)return;
e.preventDefault();
if(_backupSelecting)return;
_backupCtxClickBlocked=true;
setTimeout(function(){_backupCtxClickBlocked=false;},500);
_openBackupCtx(btn.dataset.backup,e.clientX,e.clientY);
});
_on(document.getElementById('backupList'),'click',function(e){
if(_backupCtxClickBlocked){
e.stopPropagation();
e.preventDefault();
_backupCtxClickBlocked=false;
return;
}
var btn=e.target.closest('[data-backup]');
if(!btn)return;
var name=btn.dataset.backup;
if(_backupSelecting){_toggleBackupSel(name);return;}
confirmRestore(name);
});
_on(document.getElementById('backupCtx'),'click',function(e){
var b=e.target.closest('[data-bca]');
if(!b)return;
var act=b.dataset.bca;
var name=_backupCtxName;
_closeBackupCtx();
if(!name)return;
if(act==='select')_enterBackupSel(name);
else if(act==='restore')confirmRestore(name);
else if(act==='del'){
confirmDlg({
title:'删除备份',
msg:(typeof t==='function'?t('将永久删除「{f}」，此操作无法撤销。',{f:name}):'将永久删除「'+name+'」，此操作无法撤销。'),
ok:'删除',
danger:true
}).then(function(ok){
if(!ok)return;
if(extDelete(EXT_BACKUP_DIR+name)){toast('已删除');renderBackupList();}
else toast('删除失败');
});
}
});
_on(document,'pointerdown',function(e){
var mc=$('#backupCtx');
if(mc&&mc.classList.contains('open')&&!e.target.closest('#backupCtx')){
if(Date.now()-_backupCtxOpenedAt<400)return;
_closeBackupCtx();
}
});
addEventListener('scroll',function(){_closeBackupCtx();},true);
addEventListener('resize',_closeBackupCtx);
/* @endregion */
/* @region 自动备份恢复提示 */
let _autosaveFile=null;
let _autosaveClosedThisVisit=false;
function _hideAutosaveTip(){
var tip=document.getElementById('autosaveTip');
if(tip)tip.classList.remove('is-open');
}
function checkAutosaveTip(){
var tip=document.getElementById('autosaveTip');
if(!tip)return;
if(_autosaveClosedThisVisit){tip.classList.remove('is-open');return;}
var name=extFindAutosave();
if(!name){_autosaveFile=null;tip.classList.remove('is-open');return;}
_autosaveFile=name;
tip.classList.add('is-open');
}
function resetAutosaveTipState(){
_autosaveClosedThisVisit=false;
}
_on(document.getElementById('autosaveClose'),'click',function(){
_autosaveClosedThisVisit=true;
_hideAutosaveTip();
});
_on(document.getElementById('autosaveReject'),'click',function(){
var name=_autosaveFile;
if(!name)return;
_hideAutosaveTip();
if(extDelete(EXT_BACKUP_DIR+name)){
_autosaveFile=null;
toast('已删除自动备份');
}else{
toast('删除失败');
}
});
_on(document.getElementById('autosaveRestore'),'click',async function(){
var name=_autosaveFile;
if(!name)return;
_hideAutosaveTip();
var ok=await _doRestore(name);
if(ok){
extDelete(EXT_BACKUP_DIR+name);
_autosaveFile=null;
}
});
/* @endregion */
/* @region 事件绑定 */
/* 导出入口搬到了备份设置子页(#backupExportRow):
   走 BackupSettings.exportNow 而不是直接 exportBackup,
   因为导出后还要按"备份文件上限"清理旧文件并刷新最近备份列表;
   备份设置脚本未加载时退回裸导出,保证功能不至于整体失效 */
_on(document.getElementById('backupExportRow'),'click',function(){
if(typeof BackupSettings!=='undefined'&&BackupSettings&&typeof BackupSettings.exportNow==='function'){
BackupSettings.exportNow();
return;
}
exportBackup();
});
_on(document.getElementById('backupImportRow'),'click',function(){spGoTo('backup');});
_on(document.getElementById('backupSysBtn'),'click',importFromSystem);
/* 清空全部数据已迁移到 数据管理页(js/features/data/dataManage.js 的 #dmClearAll):
   那里做物理层清除并带应用锁/隐私空间双重验证。此处的旧入口 #clearBtn 已从骨架移除,
   保留 autosaveBeforeClear/snapshot 相关函数供其它流程复用,但不再绑定按钮 */
/* @endregion */