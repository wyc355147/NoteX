/*
* @file       js/interaction/cascade.js
* @description 级联关闭逻辑与全局快捷键
* @version     1.13.2
*/
'use strict';
/* @region 返回键路径的约定与变更记录 */
/* 系统返回键路径:关闭成功后调用公有工具 blurActive 释放触发元素焦点,
与应用内按钮路径(各自关闭函数末尾调用 blurActive)保持一致;
两条来源任一路径结束后均能立即复位交互状态,不留被动等待的焦点残留;
v1.10.0 变更:
- 新增 #privacyGate 拦截:隐私门禁打开时返回键不响应,
  与 appLockOverlay 同级,防止用户误触退出应用;
- 新增 fabMorph 关闭:隐私系统 FAB 展开面板时返回键优先关闭面板,
  避免穿透到 nativeBack 触发退出;
- 新增动态 .dlg-wrap 兜底:扫描运行时创建的模态框
  (#privacyDataChoiceWrap / #privacyWelcomeWrap / #privacyImportWrap / #restoreDlgWrap),
  优先调用 _done,否则模拟 click 触发原有的"点击空白关闭"逻辑;
  这些弹窗 ID 不固定,无法逐一硬编码,通用扫描保证返回键始终有效;
- 新增 #privacyNewMenu 档:隐私页"新建"下拉原先没有任何一档覆盖;
v1.12.5 变更:
- 新增浮层栈档:锚定浮层(.share-menu 族)统一由 popoverCloseTop 关闭,
  三个菜单(分享方式/回收站保留期/后台锁定)不再各自处理返回键 */
/* @endregion */
/* @region 返回键总入口与关闭次序 */
function cascadeClose(){
var closed=_cascadeCloseInner();
if(closed)blurActive();
return closed;
}
function _cascadeCloseInner(){
/* 零知识安全问题向导:打开时吞掉返回键并取消向导,
   避免穿透到设置页/主界面;与自身 ESC 拦截保持一致 */
if(typeof SecurityQuestionsUI==='object'&&SecurityQuestionsUI.isOpen()){
SecurityQuestionsUI.close();
return true;
}
/* 应用锁全屏遮罩:打开时拦截所有返回键;
   遮罩语义为"强制验证",用户无法通过返回键绕过;
   在级联链条最前端拦截,确保遮罩期间返回键不会触发任何其他关闭逻辑 */
var alkOv=document.getElementById('appLockOverlay');
if(alkOv&&alkOv.classList.contains('open'))return true;
/* 隐私门禁:与 appLockOverlay 同级的强制验证遮罩;
   打开时返回键必须被吞掉,否则会穿透到 nativeBack 触发
   "再按一次退出应用"提示甚至退出应用,
   而用户此刻的语义是"取消门禁",应由门禁自身处理;
   门禁内已提供"返回主系统"按钮作为显式退出路径,
   返回键保持无响应是正确行为 */
var privacyGate=document.getElementById('privacyGate');
if(privacyGate&&privacyGate.classList.contains('open'))return true;
/* 应用锁失败记录面板:关闭面板但保留失败日志;
   日志的最终清理时机为弹窗关闭,因此此处仅关闭面板,
   用户按返回键可回到仍在展示的安全提醒弹窗继续操作 */
var alkLog=document.getElementById('appLockLog');
if(alkLog&&alkLog.classList.contains('open')){
if(typeof closeAppLockLog==='function')closeAppLockLog();
else alkLog.classList.remove('open');
return true;
}
/* 应用锁安全提醒弹窗:关闭弹窗并同步清空失败日志;
   closeAppLockNotice 内部已包含日志清理逻辑(与三个关闭出口共用同一实现);
   与记录面板的优先级关系:记录面板优先,确保逐级返回的层级直觉 */
var alkNotice=document.getElementById('appLockNoticeWrap');
if(alkNotice&&alkNotice.classList.contains('open')){
if(typeof closeAppLockNotice==='function')closeAppLockNotice();
else alkNotice.classList.remove('open');
return true;
}
const obSheet=$('#obSheetOverlay');
if(obSheet&&obSheet.classList.contains('open')){
/* 委托协议面板自身的关闭函数:统一处理延迟清理、定时器跟踪与焦点释放 */
if(typeof closeObSheet==='function'){
closeObSheet();
}else{
obSheet.classList.remove('open');
setTimeout(function(){
obSheet.classList.remove('lic-mode');
obSheet.classList.remove('child-mode');
},400);
}
return true;
}
if(window.__yunjiOnboarding&&typeof obStepBack==='function'&&obStepBack())return true;
/* 应用锁密码输入对话框:优先于其它浮层处理,
   确保用户在设置内输入密码时按返回键仅关闭对话框,
   而非直接退出设置面板或触发其他关闭逻辑;
   typeof 防御:appLockSettings.js 可能因加载顺序或异常未定义该函数 */
var alkDlg=document.getElementById('appLockDlg');
if(alkDlg&&alkDlg.classList.contains('open')){
if(typeof _appLockDlgClose==='function'){
_appLockDlgClose(null);
}else{
alkDlg.classList.remove('open');
}
return true;
}
/* 后台锁定下拉菜单:与所属子页面生命周期绑定,
   优先于设置面板处理,避免返回键退出子页后菜单残留 */
var alkBgMenu=document.getElementById('appLockBgMenu');
if(alkBgMenu&&alkBgMenu.classList.contains('open')){
if(typeof closeAppLockBgMenu==='function')closeAppLockBgMenu();
else alkBgMenu.classList.remove('open');
return true;
}
if(ctx&&ctx.classList.contains('open')){ctx.classList.remove('open');if(typeof ctxFocusOff==='function')ctxFocusOff();return true;}
/* 隐私系统新建菜单(privacy.html 顶栏"新建"的下拉):
   与 #ctx 同属 .ctx 形态但 id 不同,原先没有被任何一档覆盖,
   返回键会穿透到"再按一次退出应用";它是隐私页顶层的锚定菜单,
   层级高于搜索页与隐私 FAB,故紧跟 #ctx 之后处理 */
var privNewMenu=document.getElementById('privacyNewMenu');
if(privNewMenu&&privNewMenu.classList.contains('open')){privNewMenu.classList.remove('open');return true;}
/* 主系统新建笔记菜单:与隐私新建菜单同形态,返回键优先关闭自身而非退出页面 */
var mainNewMenu=document.getElementById('mainNewMenu');
if(mainNewMenu&&mainNewMenu.classList.contains('open')){mainNewMenu.classList.remove('open');return true;}
var mailCtxEl=document.getElementById('mailCtx');
if(mailCtxEl&&mailCtxEl.classList.contains('open')){mailCtxEl.classList.remove('open');if(typeof ctxFocusOff==='function')ctxFocusOff();return true;}
var railCtxEl=document.getElementById('railCtx');
if(railCtxEl&&railCtxEl.classList.contains('open')){railCtxEl.classList.remove('open');return true;}
var roCtxEl=document.getElementById('roCtx');
if(roCtxEl&&roCtxEl.classList.contains('open')){roCtxEl.classList.remove('open');return true;}
/* 备份菜单:与所属子页面生命周期绑定;
置于设置面板检查之前,确保返回键优先销毁菜单而非直接退出子页面,
消除"退出子页面后菜单残留至下次触摸"的缺陷 */
var backupCtxEl=document.getElementById('backupCtx');
if(backupCtxEl&&backupCtxEl.classList.contains('open')){
if(typeof _closeBackupCtx==='function')_closeBackupCtx();
else backupCtxEl.classList.remove('open');
return true;
}
if(dlgWrap&&dlgWrap.classList.contains('open')){$('#dlgCancel').click();return true;}
/* 动态 .dlg-wrap 兜底:扫描所有运行时创建的模态框,
   若其挂载了 _done 关闭函数则调用,否则模拟 click 触发原有的空白关闭逻辑;
   覆盖范围:
   - #privacyDataChoiceWrap:关闭隐私系统的数据处理三选一,取消关闭
   - #privacyWelcomeWrap:隐私系统首次进入引导
   - #privacyImportWrap:移入文章选择器
   - #restoreDlgWrap:备份恢复对话框
   这些弹窗的 ID 不固定、创建时机分散,无法逐一硬编码;
   若仅依赖"点击空白"关闭,用户按返回键时对话框不关闭,
   继续走后续判断会错误地关闭底层编辑器或触发退出应用,
   因此必须在 dlgWrap 之后、其余浮层之前兜底 */
var dynamicDlgs=document.querySelectorAll('.dlg-wrap.open');
for(var di=0;di<dynamicDlgs.length;di++){
var dlgEl=dynamicDlgs[di];
if(dlgEl.id==='dlgWrap'||dlgEl.id==='detailWrap')continue;
if(typeof dlgEl._done==='function'){
try{dlgEl._done('cancel');}catch(_){}
return true;
}
/* 无 _done 挂载时模拟点击 wrap 自身,触发其内部"点击空白关闭"逻辑 */
dlgEl.click();
return true;
}
/* 锚定浮层栈(.share-menu 族):分享方式、回收站保留期、后台锁定三个菜单
   原先各自监听 pointerdown 关闭、且都没有接入返回键——按返回键只能靠
   手动点空白才消失。现由 js/interaction/popover.js 统一登记,
   这里按"最上层优先"关闭逐层返回;放在 .dropdown 之前是因为它打开在
   设置面板内部、层级高于设置面板自身的关闭档 */
if(typeof popoverCloseTop==='function'&&popoverCloseTop())return true;
if($$('.dropdown.open').length){$$('.dropdown.open').forEach(d=>d.classList.remove('open'));return true;}
/* FAB 锚定 Morph 面板:隐私系统专用菜单;
   打开时返回键优先关闭面板,与用户"打开菜单后按返回应关闭菜单"的直觉一致;
   若不拦截,返回键会穿透到 nativeBack 触发退出应用;
   typeof 防御:fabMorph 可能因加载顺序缺失(极端场景),
   此时跳过,让返回键走后续判断,不阻断功能 */
if(typeof fabMorph!=='undefined'&&fabMorph.isOpen()){
fabMorph.close();
return true;
}
if(fmtMenu&&fmtMenu.classList.contains('open')){closeFmtMenu();return true;}
if(detailWrap&&detailWrap.classList.contains('open')){closeDetail();return true;}
if(mailOverlay&&mailOverlay.classList.contains('open')){closeMailReader();return true;}
var roOverlayEl=document.getElementById('roOverlay');
if(roOverlayEl&&roOverlayEl.classList.contains('open')){closeRoReader();return true;}
/* 颜色管理弹窗:独立于设置面板的次级浮层,关闭时优先于其它浮层处理,
确保用户在颜色管理中按返回键先退出弹窗而非直达设置或主界面 */
var cmOverlayEl=document.getElementById('cmOverlay');
if(cmOverlayEl&&cmOverlayEl.classList.contains('open')){
if(typeof closeColorManager==='function')closeColorManager();
else cmOverlayEl.classList.remove('open');
return true;
}
if(spPage&&spPage.classList.contains('open')){
if(backInSp())return true;
closeSp();return true;
}
/* 设置面板:子层级→分类层级→(移动端)分类列表→关闭,逐级回退;
   搜索模式作为最内层状态优先退出:用户打开搜索后按返回键应先退出搜索,
   而非直接退出子页/分类,符合 Material Design 逐级返回的层级直觉 */
if(setOverlay&&setOverlay.classList.contains('open')){
if(setOverlay.classList.contains('sp-search-active')){
if(typeof exitSearchMode==='function')exitSearchMode();
else setOverlay.classList.remove('sp-search-active');
return true;
}
/* spSubPage 是 settings.js 用 let 声明的模块级状态,不是 window 属性;
   裸引用会在 settings.js 加载失败/顺序异常时抛 ReferenceError 并让整条
   返回链失效。用 typeof 防御,同时把"子页残留但 sp-sub-active 还在"的
   漂移态也纳入判断,避免返回键误判后直接 closeSettings 退出设置页。 */
var _spHasSub=(typeof spSubPage!=='undefined'&&!!spSubPage)||
  (setOverlay.classList.contains('sp-sub-active'));
if(_spHasSub){if(typeof spBackUp==='function'&&spBackUp())return true;
if(typeof spBackToMain==='function')spBackToMain();return true;}
if(typeof spBackToList==='function'&&spBackToList())return true;
closeSettings();return true;
}
/* 编辑器全屏模式:优先退出全屏,符合用户"Escape 逐级退出"的按键直觉 */
if(editor&&editor.classList.contains('focus')){
editor.classList.remove('focus');
if(typeof toast==='function')toast('已退出全屏编辑');
return true;
}
if(editor&&editor.classList.contains('sheet-open')){editor.classList.remove('sheet-open');return true;}
/* 全局图片预览浮层:层级(1150)高于相册选择器(1140)与编辑器(100),
   必须最先处理返回键,否则一次返回会先关掉底层编辑器而预览仍留在屏幕上 */
var ivMod=(typeof BaiyunStudio!=='undefined'&&BaiyunStudio)?BaiyunStudio.ImageViewer:null;
if(ivMod&&typeof ivMod.isOpen==='function'&&ivMod.isOpen()){
if(typeof ivMod.cancel==='function')ivMod.cancel();
return true;
}
/* 相册选择器:由编辑器的"插入图片"唤起,浮层压在编辑器之上;
   必须排在编辑器之前处理返回键,否则一次返回只关掉编辑器、
   相册仍留在屏幕上,再按一次就会走到"再按一次退出应用" */
var apPicker=document.getElementById('bycAlbumPicker');
if(apPicker&&apPicker.classList.contains('open')){
var apMod=(typeof BaiyunStudio!=='undefined'&&BaiyunStudio)?BaiyunStudio.AlbumPicker:null;
if(apMod&&typeof apMod.cancel==='function')apMod.cancel();
else{
apPicker.classList.remove('open');
document.body.classList.remove('ap-open');
}
return true;
}
if(overlay&&overlay.classList.contains('open')){closeEditor();return true;}
if(typeof mailSelecting!=='undefined'&&mailSelecting){exitMailSelect();return true;}
/* 标签多选与笔记多选共用同一条动作栏,但是两套独立状态:
   进了标签多选再按返回,应该先退出多选(回到全部笔记),而不是收侧栏或退出应用。
   放在 selecting 之前判断,两者互斥(body.selecting 时不会同时是 tag-multi) */
if(document.body.classList.contains('tag-multi')){
if(typeof exitTagMulti==='function'){exitTagMulti();return true;}
}
if(selecting){exitSelect();return true;}
/* 我的页面是整页浮层,必须先于侧栏回收:
   它由侧栏底部的身份入口打开,若先判断 rail-open,
   侧栏(移动端)会先收起而我的页面仍留在屏幕上,
   造成"按一次返回只关了一层、看起来没反应"的错觉 */
var meOv=document.getElementById('meOverlay');
if(meOv&&meOv.classList.contains('open')){
/* 编辑弹层先收一层:头像/昵称弹层压在页面之上,返回键应先关弹层 */
if(meOv.querySelector('.me-sheet.open')){
_closeMeSheets();
return true;
}
if(typeof closeMePage==='function'){closeMePage();return true;}
meOv.classList.remove('open');
document.body.classList.remove('me-open');
return true;
}
if(document.body.classList.contains('rail-open')){document.body.classList.remove('rail-open');return true;}
return false;
}
/* @endregion */
/* @region 全局快捷键 */
document.addEventListener('keydown',e=>{
if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='s'&&editing){e.preventDefault();takeSnap();commit(false);return;}
if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'){e.preventDefault();openSp();return;}
if(e.key==='Escape'){cascadeClose();return;}
/* activeElement 在切换页面/输入法弹出瞬间可能为 null,
   直接取 tagName 会抛错并让整条快捷键链路失效 */
const _ae=document.activeElement;
const t=_ae?_ae.tagName:'';
if(t==='INPUT'||t==='TEXTAREA'||t==='SELECT')return;
if(e.key.toLowerCase()==='n'){e.preventDefault();openEditor(null);}
});
/* @endregion */