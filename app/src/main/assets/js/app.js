/*
* @file       js/app.js
* @description 应用初始化装配、偏好落地、启动页退场与入口分流
* @version     4.13.0
*/
'use strict';
/* @region 启动装配 */
async function bootApp(){
/* 兜底移除引导页节点:
   index.html 的 data-ob 属性判定与 onboarding.js 的 __yunjiOnboarding 判定
   均基于明文/加密兼容读取,理论上进入 bootApp 意味着用户已完成引导;
   此处显式移除节点,防止任何历史数据污染或异常状态导致的残留,
   从根本上杜绝"显示但未初始化"的引导页遮挡应用导致卡死;
   隐私模式(privacy.html)不受引导状态影响,该节点本就为空,移除无害 */
var _obNode=document.getElementById('onboard');
if(_obNode&&_obNode.parentNode)_obNode.parentNode.removeChild(_obNode);
/* 主题/字号/面板偏好必须在任何异步资源之前落地:
   此前 applyTheme 位于 await notesReady / await mailsReady 之后,
   IndexedDB 打开耗时较长时,首屏只能依赖明文缓存"猜"一个主题,
   进入应用后再由本函数纠正,用户看到的就是"主题迟一拍才生效";
   这三项偏好全部来自同步读取的 settings,不依赖任何异步资源,
   因此提前到数据库就绪之前执行,配合 themeBoot 的首帧解析,
   保证从第一帧到最终状态只经过一次主题计算 */
applyTheme();applyFont();applySide();
await notesReady;
/* 回收站到期清理发生在 js/store/state.js 的数据初始化里(保留期读设置):
   这里统一交给回收站设置模块(js/features/settings/settingsSwitches.js)处理提醒——
   开了「清空提醒」就给可撤回的 toastAct,否则保持原来的普通提示,不静默丢数据;
   清空提醒占用了 toast 时跳过临期提醒,两条 toastAct 会互相覆盖 */
if(typeof trashAfterAutoClean==='function'){
if(!trashAfterAutoClean()&&typeof checkTrashExpireWarn==='function')checkTrashExpireWarn();
}
/* 自动检查更新(设置→其他,默认关):放在数据就绪之后,
   内部再延迟几秒,避免与首屏渲染抢网络与主线程 */
if(typeof UpdateChecker==='object'&&UpdateChecker){
try{UpdateChecker.auto();}catch(e){}
/* 进程被杀后重进：原生层可能还有一个下到一半的任务，接管它，
   否则关于页看不到进度、也续不上（此前这函数导出后从未被调用） */
try{if(typeof UpdateChecker.resumeIfActive==='function')UpdateChecker.resumeIfActive();}catch(e){}
/* 关于页切过来时自动同步进度卡，不用再点一次"检查更新" */
try{if(typeof UpdateChecker.watchAbout==='function')UpdateChecker.watchAbout();}catch(e){}
}
if(typeof mailsReady!=='undefined')await mailsReady;
setNavMode(settings.nav);
if(typeof updateNavDesc==='function')updateNavDesc();
if(edSplit)edSplit.style.setProperty('--split',settings.split+'px');
if(vibSwitch)vibSwitch.setAttribute('aria-checked',settings.vibrate);
if(typeof bindMail==='function')bindMail();
if(typeof bindLicenses==='function')bindLicenses();
const ts=$('#themeSeg');
if(ts){
if(typeof ts.setByValue !== 'function') makeSeg(ts, v=>{settings.theme=v;saveSettings();applyTheme(true);});
ts.setByValue(settings.theme);
}
const fs=$('#fontSeg');
if(fs){
if(typeof fs.setByValue !== 'function') makeSeg(fs, v=>{
settings.font=v;saveSettings();applyFont();
if(typeof _invalidateFitCache==='function')_invalidateFitCache();
if(typeof fitContent==='function'&&typeof editing!=='undefined'&&editing)fitContent();
toast(typeof t==='function'?t('字号已调整'):'字号已调整');
});
fs.setByValue(settings.font);
}
/* 界面语言下拉:选项文案是各语言的自称,不参与翻译(data-i18n-skip),
   选中即调用 setLanguage,内部会回写明文偏好并通知各模块重绘。
   settings.language 为 'auto' 时,下拉框落在当前生效语言上——
   'auto' 不是用户在这个控件里能选的值,
   它只在用户从未手动选过语言时生效(跟随系统)。 */
/* 界面语言设置项:与"回收站保留期""系统导航方式"同款的自定义下拉
   (dd-btn 按钮 + 挂 body 的 share-menu,popover.js 统一管理关闭与定位),
   不使用原生 select,保证外观与全应用设置项一致;
   五种语言的自称(endonym)不参与翻译,避免用户看不懂自己刚选的语言名 */
const _langBtn=$('#langOpenBtn');
if(_langBtn){
const _langNames={'zh-CN':'简体中文','en':'English','ja':'日本語','ru':'Русский','zh-TW':'繁體中文'};
const _langCodes=['zh-CN','en','ja','ru','zh-TW'];
const _langTxt=document.getElementById('langBtnTxt');
const _langMenu=(function(){
let m=document.getElementById('langMenu');
if(m)return m;
m=document.createElement('div');
m.className='share-menu';
m.id='langMenu';
m.setAttribute('role','menu');
m.innerHTML=_langCodes.map(function(code){
return '<button class="mo ripple" data-lang-code="'+code+'" role="menuitem"><span class="mo-check" data-ico="check"></span>'+_langNames[code]+'</button>';
}).join('');
document.body.appendChild(m);
if(typeof fillIcons==='function')fillIcons(m);
return m;
})();
const _langCur=function(){return settings.language==='auto'?i18nLang():(settings.language||'zh-CN');};
const _syncLangMenu=function(){
const cur=_langCur();
_langMenu.querySelectorAll('[data-lang-code]').forEach(function(b){
b.classList.toggle('is-on',b.dataset.langCode===cur);
});
};
const _closeLangMenu=function(){
_langMenu.classList.remove('open');
if(typeof popoverUnregister==='function')popoverUnregister(_langMenu);
_langBtn.classList.remove('open');
_langBtn.setAttribute('aria-expanded','false');
};
const _openLangMenu=function(){
if(_langMenu.classList.contains('open')){_closeLangMenu();return;}
_syncLangMenu();
_langMenu.classList.add('open');
if(typeof positionMenuAtAnchor==='function'){
const so=document.getElementById('setOverlay');
const boundEl=so?so.querySelector('.sheet-panel'):null;
positionMenuAtAnchor(_langMenu,_langBtn,boundEl);
}else{
const r=_langBtn.getBoundingClientRect();
_langMenu.style.left=r.left+'px';
_langMenu.style.top=(r.bottom+8)+'px';
}
_langBtn.classList.add('open');
_langBtn.setAttribute('aria-expanded','true');
if(typeof popoverRegister==='function')popoverRegister(_langMenu,_closeLangMenu,{anchor:_langBtn});
};
if(_langTxt)_langTxt.textContent=_langNames[_langCur()]||'简体中文';
_langBtn.addEventListener('click',function(e){e.stopPropagation();_openLangMenu();});
_langMenu.addEventListener('click',function(e){
const b=e.target.closest('[data-lang-code]');
if(!b)return;
const v=b.dataset.langCode;
if(typeof setLanguage!=='function')return;
setLanguage(v,true);
if(typeof applyI18n==='function')applyI18n(document);
if(typeof relocalizeAll==='function')relocalizeAll();
if(typeof renderAll==='function')renderAll();
if(_langTxt)_langTxt.textContent=_langNames[v]||v;
toast((typeof t==='function'?t('已切换到'):'已切换到')+(_langNames[v]||v));
_closeLangMenu();
});
}
const ss=$('#sideSeg');
if(ss){
if(typeof ss.setByValue !== 'function') makeSeg(ss, v=>{settings.side=v;saveSettings();applySide();toast((typeof t==='function'?t('功能面板已切换到'):'功能面板已切换到')+' '+(typeof t==='function'?t(v==='left'?'左侧':'右侧'):(v==='left'?'左侧':'右侧')));});
ss.setByValue(settings.side);
}
const vs=$('#viewSeg');
if(vs){
if(typeof vs.setByValue !== 'function') makeSeg(vs, v=>{view=v;saveUi();renderBoard();});
vs.setByValue(view);
}
setSort(sort);
updateUR();
if(typeof native!=='undefined'&&native.bindBack)native.bindBack();
renderAll();
exitSplash();
if(typeof maybeRequestStartupPerm==='function')maybeRequestStartupPerm();
if(typeof checkAppLockNotice==='function')checkAppLockNotice();
/* 会话内密钥接力:
   解锁页已经验证过一次应用锁密码,并把密码用设备密钥加密后暂存在 sessionStorage。
   在这里立刻取走、用它解锁零知识凭证库(把 DEK 缓存进内存),然后删除暂存。
   之后本次会话里凡是需要 DEK 的操作(导出备份、重建凭证等)都不必再问密码——
   用户刚在锁屏输过,重复追问只是打断。
   失败静默:老用户可能还没有凭证库(升级引导会负责补设),
   或密码改用别的方式验证过——都不影响应用正常使用,只是导出时会再问一次。 */
(function(){
var sealed=null;
try{sealed=sessionStorage.getItem('yunji.sq.pin');}catch(e){}
if(!sealed)return;
try{sessionStorage.removeItem('yunji.sq.pin');}catch(e){}
try{
if(typeof decryptString!=='function'||typeof SecurityQuestions!=='object'||!SecurityQuestions)return;
var pin=decryptString(sealed);
if(!pin)return;
if(!SecurityQuestions.has||!SecurityQuestions.has(SecurityQuestions.SCOPE_MAIN))return;
var scope=window.__PRIVACY_MODE__?SecurityQuestions.SCOPE_PRIV:SecurityQuestions.SCOPE_MAIN;
if(SecurityQuestions.cachedDEK&&SecurityQuestions.cachedDEK(scope))return;
Promise.resolve(SecurityQuestions.unlock(scope,pin)).catch(function(){});
}catch(e){}
})();
/* 零知识升级引导:
   老版本升级上来的用户:已启用应用锁/隐私密码但还没有安全问题凭证,
   静默引导补设(验证当前密码拿明文后 setupWizard),否则忘记密码将无路可走。
   放在首屏渲染之后,避免遮挡启动;隐私模式只处理 privacy 系统。
   注:「忘记密码」的找回流程不在这里——它由入口分流的 bootRecoverOnly 独占处理,
   那条路径下数据闸门是关闭的,bootApp 根本不会执行。 */
if(typeof SecurityQuestionsUI==='object'&&typeof SecurityQuestions==='object'){
setTimeout(async function(){
/* 应用锁已开但无凭证 → 必须补设 main。
   这一步不可跳过也不可取消:密码已经存在,没有找回凭证的账户
   一旦忘记密码就永远进不来。用户点取消/按 Esc 只是让对话框重开,
   直到真的把安全问题设完为止。 */
if(typeof appLockIsEnabled==='function'&&appLockIsEnabled()&&
!SecurityQuestions.has(SecurityQuestions.SCOPE_MAIN)&&
typeof _appLockOpenDialog==='function'){
var _guard=0;
while(appLockIsEnabled()&&!SecurityQuestions.has(SecurityQuestions.SCOPE_MAIN)&&_guard++<200){
var pin=await _appLockOpenDialog({title:'验证当前密码以设置安全问题',mode:'verify'});
if(pin===null||pin===undefined||pin===false||pin===''){
await new Promise(function(r){setTimeout(r,260);});
continue;
}
await SecurityQuestionsUI.setupWizard({scope:SecurityQuestions.SCOPE_MAIN,password:pin,mandatory:true});
}
}
/* 隐私密码已开但无凭证 → 必须补设 privacy（仅主模式可见入口） */
if(!window.__PRIVACY_MODE__&&typeof privacyIsEnabled==='function'&&privacyIsEnabled()&&
!SecurityQuestions.has(SecurityQuestions.SCOPE_PRIV)&&
typeof _appLockOpenDialog==='function'&&typeof privacyVerifyLocal==='function'){
var _pguard=0;
while(privacyIsEnabled()&&!SecurityQuestions.has(SecurityQuestions.SCOPE_PRIV)&&_pguard++<200){
var ppin=await _appLockOpenDialog({
title:'验证当前隐私密码以设置安全问题',
mode:'verify',
verifyFn:function(p){return privacyVerifyLocal(p);}
});
if(ppin===null||ppin===undefined||ppin===false||ppin===''){
await new Promise(function(r){setTimeout(r,260);});
continue;
}
await SecurityQuestionsUI.setupWizard({scope:SecurityQuestions.SCOPE_PRIV,password:ppin,mandatory:true});
}
}
},700);
}
/* 隐私模式启动后适配:隐藏邮箱、灰化阉割功能、注入隐私专属菜单与提示;
   在主模式下该函数由于 __PRIVACY_MODE__ 未定义不会被执行 */
if(window.__PRIVACY_MODE__&&typeof privacyAfterBoot==='function')privacyAfterBoot();
/* 历史笔记的内联图片迁移:老版本把 data URL 直接写进正文,
   首屏渲染完成后在空闲时把字节搬进 IndexedDB 并改写为 asset: 引用;
   迁移按笔记粒度进行,失败不影响使用,下次启动会重试 */
if(typeof AssetDB!=='undefined'&&AssetDB&&typeof AssetDB.migrateInline==='function'){
setTimeout(function(){
AssetDB.migrateInline(notes,function(note){
try{note.updatedAt=Date.now();persist();}catch(e){}
}).then(function(moved){
if(!moved)return;
try{renderAll();}catch(e){}
if(typeof syncDataStat==='function')syncDataStat();
}).catch(function(){});
},1600);
}
/* 使用数据采集(js/features/care/careData.js):启动时间与设置快照各记一次,
   纯计数、分类加密存储,隐私模式下内部直接 no-op;
   先记启动再问候——问候文案会读当天数据,顺序反了会少算这一次启动 */
if(typeof CareData!=='undefined'){
try{CareData.trackLaunch();}catch(e){}
try{CareData.snapshotPrefs();}catch(e){}
}
/* 人性化关注(设置→行为,默认关闭):这里只把时机交出去,
   "要不要问候、说什么、几点算深夜"全部由 js/features/care/care.js 自己判断——
   启动装配不该知道文案与频率这些细节;
   放在图片迁移之后:迁移是低优先级的后台活,不该插在问候与首屏之间 */
if(typeof careWelcome==='function')careWelcome();
/* 协议更新通知(js/features/legal/agreementNotice.js):比对本地记录的协议版本,
   版本变化时向应用内邮箱投递一封说明邮件;
   放在问候之后:问候是即时可见的反馈,邮件是留给用户事后查看的档案,
   顺序反了会让"启动即有一封未读"抢在问候之前,打断启动观感 */
if(typeof agreementNoticeCheck==='function'){
try{agreementNoticeCheck();}catch(e){}
}
}
/* @endregion */
/* @region 启动页退场 */
/* 启动页退场遵循方案B:最短展示 2000ms 与应用资源就绪两条件同时满足才退场;
退场采用 MD3 消散动画(淡出+轻微放大),动画结束后移除节点释放层级。
退场前经双重 rAF 等待应用内容完成绘制,杜绝资源加载较慢时退场瞬间露出空白;
退场瞬间同步为引导页追加 .ob-enter,令引导页入场动画与启动页退场同帧衔接,
避免引导页入场动画在启动页覆盖期间提前播放完毕而被用户错过。
边到边解锁:仅在启动页彻底移除且无引导页(常规流程)时执行;
引导流程因引导页仍在展示,由 finishOnboarding 于引导完成后解锁,
从根源消除边到边切换引起视口变化导致的图标抖动。
body 滚动解锁:与边到边解锁同步执行;
启动期间由入口分流的 body.classList.add('locked') 锁定,
此处解锁保证启动页消失的同一帧即恢复主应用滚动能力。
幂等设计:节点缺失或已在退场时静默返回,引导完成后二次调用不受影响 */
function exitSplash(){
var splash=document.getElementById('splash');
if(!splash||splash.classList.contains('splash-exit'))return;
var start=window.__splashStart||Date.now();
/* 字体就绪闸门:
   MiSans VF 是 20MB 的可变字体,首次启动需要现场读取并解析;
   若退场只按时间判断,退场瞬间可能正好落在字体切换的窗口上,
   用户会看到"应用内容出现后又整体重排一次"的闪烁;
   因此额外要求布局字体已就绪,最多再等 1200ms 后强制放行,
   避免异常环境下启动页长期驻留 */
var fontsGate=Promise.resolve();
if(document.fonts&&document.fonts.ready){
fontsGate=Promise.race([
document.fonts.ready,
new Promise(function(r){setTimeout(r,1200);})
]);
}
fontsGate.then(function(){
var wait=Math.max(0,2000-(Date.now()-start));
setTimeout(function(){
/* 双重 rAF 确保 renderAll 更新的内容已完成绘制再退场 */
requestAnimationFrame(function(){
requestAnimationFrame(function(){
splash.classList.add('splash-exit');
var ob=document.getElementById('onboard');
if(ob)ob.classList.add('ob-enter');
setTimeout(function(){
if(splash&&splash.parentNode)splash.parentNode.removeChild(splash);
/* 仅常规流程解锁:此刻启动页已移除且无引导页;
   同步解锁边到边与 body 滚动,二者时机严格一致;
   引导流程引导页仍在展示,由 finishOnboarding 于引导完成后解锁,
   避免提前释放导致引导页背景可滚动;
   隐私模式无引导页,与常规流程一致按此路径解锁 */
if(typeof window.__yunjiOnboarding==='undefined'||!window.__yunjiOnboarding){
if(typeof native!=='undefined'&&native.unlockSplash)native.unlockSplash();
document.body.classList.remove('locked');
}
},520);
});
});
},wait);
});
}
/* @endregion */
/* @region 入口分流 */
/* 三种入口路径,优先级从高到低:
   1. 隐私模式(privacy.html):先过隐私密码门禁,通过后直接 bootApp;
      隐私门禁失败时 location.replace 返回 index.html,
      不写入任何会话标记,确保每次重新进入 privacy.html 都需重新验证;
      隐私模式忽略引导状态:能进入隐私系统说明用户已在主系统完成引导,
      强行触发引导流程会破坏"独立空间"的沉浸感;
   2. 引导未完成(index.html 且 onboarded/agreed 未就绪):进入引导流程;
   3. 常规启动:直接 bootApp。
   body.locked 在入口即锁定,遮罩层(启动页/引导页/隐私门禁)移除后解锁,
   期间触摸手势不会穿透到下层页面触发滚动。 */
fillIcons(document);
document.body.classList.add('locked');
/* 应用锁闸门(最高优先级):会话未解锁时绝不进入 bootApp。
   以前只靠 index.html 头部的一次跳转,跳过那次跳转(直接访问、前进后退、
   手动写 sessionStorage)就能带着完整内存数据进入应用 —— 那是把"门禁"
   做成了"礼貌提示"。现在由 state.js 在加载期就判定 __BOOT_GATE_LOCKED__,
   数据根本没进内存;这里再兜一道,任何入口路径都不放行。
   唯一例外是「找回密码」模式:lock.html 只写了 yunji.sq.recover 标记,
   没写过解锁标记,此时允许停在主页面,但只渲染找回向导、数据依然是空的
   (state.js 的闸门对这种情况同样不加载数据)。 */
if(window.__BOOT_GATE_LOCKED__){
var _recoverScope=null;
try{_recoverScope=sessionStorage.getItem('yunji.sq.recover');}catch(e){}
if(_recoverScope==='main'||_recoverScope==='privacy'){
bootRecoverOnly(_recoverScope);
}else{
try{location.replace('lock.html');}catch(e){location.href='lock.html';}
}
}else if(window.__PRIVACY_MODE__){
/* 隐私空间的入口只有一条:先过隐私门禁。
   原写法把"是不是隐私模式"和"门禁函数在不在"用 && 绑在同一个分支里,
   于是 privacyGateCheck 缺失(脚本没加载/加载失败/被改坏)时不会进这里,
   而是继续往下落到 else 分支直接 bootApp —— 门禁函数一没了,门就自动敞开了,
   这是典型的 fail-open。这里先判模式、再单独判函数:函数不可用就明确拒绝进入,
   宁可让用户看到一句错误并退回主系统,也不能在没有验证的情况下打开隐私数据。 */
if(typeof privacyGateCheck!=='function'){
document.body.classList.remove('locked');
try{var _almsg=(typeof t==='function'?t('隐私系统校验模块未就绪，已阻止进入以保护数据安全'):'隐私系统校验模块未就绪，已阻止进入以保护数据安全');if(typeof confirmDlg==='function'){confirmDlg({title:_almsg,msg:'',ok:'确定'}).then(function(){location.replace('index.html');});}else{window.alert(_almsg);}}catch(e){}
try{location.replace('index.html');}catch(e){location.href='index.html';}
}else{
privacyGateCheck().then(function(ok){
if(!ok){
try{location.replace('index.html');}catch(e){location.href='index.html';}
return;
}
bootApp();
}).catch(function(){
/* 门禁自身异常同样按拒绝处理,不放行 */
try{location.replace('index.html');}catch(e){location.href='index.html';}
});
}
}else if(window.__yunjiOnboarding&&typeof initOnboarding==='function'){
initOnboarding();
exitSplash();
}else{
bootApp();
}
/* 找回密码专用入口:应用锁未通过、但用户从锁屏点了「忘记密码」。
   此时只有一个全屏找回向导,背后没有任何业务数据,也没有可操作的应用界面;
   答对安全问题并重设密码成功后写入真正的会话解锁标记并重载进应用。 */
async function bootRecoverOnly(scope){
try{sessionStorage.removeItem('yunji.sq.recover');}catch(e){}
/* 关键:此刻应用锁尚未通过,主界面骨架虽然已注入,但绝不能让用户看到/摸到。
   先前只靠"数据没加载"是不够的——空列表、顶栏、按钮仍然可点,
   用户从找回页返回就能站在主界面里(视觉上"已经进应用了")。
   这里先压一层与主题同色的全屏遮罩,再淡出启动图,把界面彻底盖住;
   z-index 265 低于安全问题向导面板(270),向导打开后自然叠在它上面。 */
try{
var mask=document.createElement('div');
mask.id='recoverMask';
mask.setAttribute('aria-hidden','true');
mask.style.cssText='position:fixed;inset:0;z-index:265;background:var(--bg,#0E0E10);';
document.body.appendChild(mask);
}catch(e){}
exitSplash();
setTimeout(async function(){
if(typeof SecurityQuestionsUI!=='object'||typeof SecurityQuestions!=='object'){
toast('模块未就绪');
try{location.replace('lock.html');}catch(e){}
return;
}
if(!SecurityQuestions.has(scope)){
toast('该系统尚未设置安全问题，无法找回');
setTimeout(function(){try{location.replace('lock.html');}catch(e){}},700);
return;
}
var ok=await SecurityQuestionsUI.recoverWizard({scope:scope});
if(ok){
/* 重设成功:写入会话解锁标记,重载进入正常启动流程 */
try{sessionStorage.setItem('yunji.applock.session','1');}catch(e){}
try{location.replace('index.html');}catch(e){location.href='index.html';}
}else{
/* 取消/失败:回锁页,应用依然不可用 */
try{location.replace('lock.html');}catch(e){location.href='lock.html';}
}
},300);
}
/* @endregion */
/* @region 前后台切换的焦点释放 */
/* 用户切出去看一眼再回来,并不代表他想继续打字。
   但 input/textarea 的焦点会被浏览器保留,回到前台时输入法随即弹起,
   用户看到的是"键盘自己冒出来、光标还停在上次的位置"——这是移动端最常见的"状态没收拾干净"。
   因此在离开前台时主动释放焦点;部分 WebView 在后台不允许 blur,
   所以回到前台再兜一次,只针对输入类元素,不会误伤按钮焦点。 */
(function bindBgFocusRelease(){
var _bgLeftAt=0;
function releaseIfInput(){
var ae=document.activeElement;
var tag=ae&&ae.tagName?ae.tagName:'';
if(tag==='TEXTAREA'||tag==='INPUT'||tag==='SELECT'){
if(typeof blurActive==='function'){
try{blurActive();}catch(e){}
}
}
}
document.addEventListener('visibilitychange',function(){
try{
if(document.hidden){
releaseIfInput();
_bgLeftAt=Date.now();
}else if(_bgLeftAt){
releaseIfInput();
_bgLeftAt=0;
}
}catch(e){}
});
window.addEventListener('pagehide',function(){try{releaseIfInput();}catch(e){}});
})();
/* @endregion */

/* @region 权限丢失检查(v1.8.0)
   回到前台时对比"曾授权"记录:被用户/系统撤销的权限(通知/所有文件访问/
   安装未知应用)用应用内通知提示一次,可一键去重开;从未开过的不打扰。
   扫描本身会把仍有效的权限记为"曾授权",因此任何路径开权限都会被自动记住。 */
(function(){
var _permNoticed=false;
function _permScan(){
if(_permNoticed)return;
try{
if(typeof permRevokedList!=='function')return;
var revoked=permRevokedList();
if(!revoked.length)return;
_permNoticed=true;
var NAMES=window.PERM_NAMES||{},parts=[];
for(var i=0;i<revoked.length;i++)parts.push(NAMES[revoked[i]]||revoked[i]);
if(typeof notice==='function'){
notice({
title:'权限已被关闭',
text:parts.join('、')+' '+(typeof t==='function'?t('已被系统关闭，重新开启后对应功能会恢复。'):'已被系统关闭，重新开启后对应功能会恢复。'),
action:{label:'去开启',run:function(){if(typeof permRepair==='function')permRepair(revoked[0],function(){});}}
});
}
}catch(e){}
}
document.addEventListener('visibilitychange',function(){
if(document.visibilityState==='visible')setTimeout(_permScan,600);
});
})();
/* @endregion */
