/*
* @file       js/features/privacy/privacy.js
* @description 隐私系统核心：密码门禁、移入选择器与批量搬运、备份门禁恢复
* @version     2.1.6
*/
'use strict';
/* @region 模块说明 */
/* 本模块同时服务两类运行环境:
   - 主系统(index.html):绑定设置面板中的隐私系统设置项、启用/禁用、数据处理;
   - 隐私系统(privacy.html):通过 window.__PRIVACY_MODE__ 识别,提供启动门禁、
     功能阉割适配、新建按钮菜单、长按/多选扩展、返回主系统入口;
   两环境共享同一份代码,通过运行时标记分流,避免双份维护与行为漂移。

   v1.6.1 变更:
   - privacyGateCheck 中的 keydown 监听器改为命名函数,
     在 resolve 前显式移除,消除每次进入隐私系统时累积空监听器的内存泄漏;
   - _privacyDataChoice / _privacyShowWelcome / _privacyOpenImportPicker
     创建的对话框均挂载 wrap._done 属性,供 cascade.js 的
     "动态 .dlg-wrap 兜底扫描"直接调用关闭函数,
     修复此前这些对话框无法通过系统返回键关闭的缺陷;
     _done 挂载不影响原有的"点击空白关闭"逻辑,二者并存互补。 */
/* @endregion */
/* @region 隐私密码存储 */
const PRIVACY_KEY='yunji.privacy';
function _privacyRead(){
try{
var raw=localStorage.getItem(PRIVACY_KEY);
if(!raw)return null;
var o=JSON.parse(raw);
if(!o||!o.enabled||!o.hash||!o.salt)return null;
return o;
}catch(e){return null;}
}
function _privacyWrite(state){
try{
localStorage.setItem(PRIVACY_KEY,JSON.stringify(state));
return true;
}catch(e){return false;}
}
function privacyIsEnabled(){return !!_privacyRead();}
/* 设置密码:
   成功后清空门禁防枚举状态,因为密码已经更换,
   旧的失败历史不再具有参考价值,继续保留会让用户被错误锁定 */
function privacySetPin(pin){
var salt=privacyRandomSalt();
/* 保留用户对 backupProtect 的选择:早先这里整体重写记录,
   只写 enabled/hash/salt/createdAt,导致用户关掉"备份时保护隐私凭证"后
   改一次密码就被静默改回默认值——配置被悄悄篡改比明着报错更难排查 */
var cur=_privacyRead()||{};
return privacyDeriveHash(pin,salt).then(function(hash){
var next={
enabled:true,
hash:hash,
salt:salt,
createdAt:Date.now()
};
if(typeof cur.backupProtect==='boolean')next.backupProtect=cur.backupProtect;
var ok=_privacyWrite(next);
if(ok)_privacyAttemptReset();
return ok;
});
}
/* 校验隐私密码:交给 privacyCrypto.privacyVerifyPin 按存量哈希前缀派发算法,
   不再"按当前环境能力重算后比对" —— 后者在环境能力变化时会永远验不过,
   用户只能重置隐私空间(连同清空全部隐私笔记)才能恢复 */
async function privacyVerifyLocal(pin){
var st=_privacyRead();
if(!st)return false;
var r=await privacyVerifyPin(pin,st.salt,st.hash);
return !!(r&&r.ok);
}
/* 隐私密码凭证导出:供备份文件记录,使恢复时能独立验证隐私数据。
   仅当隐私系统已启用密码时返回 hash/salt;未启用返回 null,
   对应备份里不写 privacycred 记录——恢复时无该记录即"隐私系统无密码，直接恢复"。
   backupProtect 语义与应用锁一致:用户可在设置里关闭"备份时保护"，
   关闭后不导出凭证(隐私密文本身仍靠 PRIVACY_MASTER_KEY 加密)。 */
function privacyExportCredential(){
var st=_privacyRead();
if(!st||!st.hash||!st.salt)return null;
if(st.backupProtect===false)return null;
return {enabled:true,hash:String(st.hash),salt:String(st.salt)};
}
/* 恢复备份时把隐私门禁一并恢复:
   备份里带 privacycred 说明原设备隐私系统启用过密码,备份中的隐私数据
   也由那把密码派生的 DEK 封装。恢复后若不把门禁写回本地,会出现
   "隐私数据已写进库、本地却认为隐私系统未启用"的状态——入口不显示,
   用户无从进入,只能等下次启用隐私系统时新建一把 DEK,届时旧密文全部
   解不开。这里沿用凭证里的 hash/salt 重建门禁,保证恢复后
   "用备份的隐私密码即可进入、并且能解开恢复回来的隐私笔记"。
   只在恢复流程调用;createdAt 用当前时间(它只是展示用的启用时间)。 */
function privacyRestoreGate(hash,salt){
if(!hash||!salt)return false;
try{
var cur=_privacyRead()||{};
var next={enabled:true,hash:String(hash),salt:String(salt),createdAt:Date.now()};
/* 保留本机已有的"备份时保护隐私凭证"偏好,不因一次恢复被静默改回默认 */
if(typeof cur.backupProtect==='boolean')next.backupProtect=cur.backupProtect;
var ok=_privacyWrite(next);
if(ok){try{if(typeof _privacySyncUI==='function')_privacySyncUI();}catch(e){}}
return ok;
}catch(e){return false;}
}
/* 针对备份文件中的凭证验证输入密码:
   独立于本地隐私系统状态(跨设备恢复时本地尚未设置隐私密码),
   只按传入的 hash/salt 校验,返回布尔值;不计失败、不触发防枚举。 */
async function privacyVerifyAgainst(hash,salt,pin){
if(!hash||!salt)return false;
try{
var r=await privacyVerifyPin(pin,salt,hash);
return !!(r&&r.ok);
}catch(e){return false;}
}
/* @endregion */
/* @region 隐私门禁防枚举 */
/* 隐私系统是独立加密空间,防枚举约束独立于应用锁:
   应用锁保护"打开应用",隐私锁保护"打开隐私空间",两者是独立安全边界;
   失败计数与锁定时刻存独立键 yunji.privacy.attempt,
   与应用锁的 yunji.applock(含 failCount/lockUntil)互不影响;
   分级策略沿用应用锁(5 次 30 秒、6 次 1 分钟、……10 次 24 小时),
   与用户对"密码系统"的安全直觉一致,避免两套门禁密码策略差异造成困惑;
   成功解锁清零计数,符合"一次成功即重置"的通行实践;
   失败计数跨页面保留(localStorage),关闭隐私页面再打开仍受锁定约束;
   读取时对异常值做类型兜底,防止手工篡改造成锁定永不解除。 */
const PRIVACY_ATTEMPT_KEY='yunji.privacy.attempt';
const PRIVACY_WARN_BEFORE=5;
const PRIVACY_LOCK_STEPS=[
{threshold:5,duration:30*1000},
{threshold:6,duration:60*1000},
{threshold:7,duration:5*60*1000},
{threshold:8,duration:30*60*1000},
{threshold:9,duration:60*60*1000},
{threshold:10,duration:24*60*60*1000}
];
function _privacyAttemptRead(){
try{
var raw=localStorage.getItem(PRIVACY_ATTEMPT_KEY);
if(!raw)return {failCount:0,lockUntil:0};
var o=JSON.parse(raw);
if(!o||typeof o!=='object')return {failCount:0,lockUntil:0};
return {
failCount:typeof o.failCount==='number'&&o.failCount>=0?o.failCount:0,
lockUntil:typeof o.lockUntil==='number'&&o.lockUntil>=0?o.lockUntil:0
};
}catch(e){return {failCount:0,lockUntil:0};}
}
function _privacyAttemptWrite(state){
try{
localStorage.setItem(PRIVACY_ATTEMPT_KEY,JSON.stringify({
failCount:state.failCount||0,
lockUntil:state.lockUntil||0
}));
}catch(e){}
}
function _privacyAttemptState(){
var st=_privacyAttemptRead();
var now=Date.now();
var remain=Math.max(0,(st.lockUntil||0)-now);
return {
locked:remain>0,
remainMs:remain,
failCount:st.failCount||0,
remaining:remain>0?0:Math.max(0,PRIVACY_WARN_BEFORE-(st.failCount||0))
};
}
function _privacyAttemptFail(){
var st=_privacyAttemptRead();
var fc=(st.failCount||0)+1;
var lockUntil=st.lockUntil||0;
var now=Date.now();
for(var i=0;i<PRIVACY_LOCK_STEPS.length;i++){
var step=PRIVACY_LOCK_STEPS[i];
if(fc>=step.threshold){
var cand=now+step.duration;
if(cand>lockUntil)lockUntil=cand;
}
}
_privacyAttemptWrite({failCount:fc,lockUntil:lockUntil});
return {
locked:lockUntil>now,
remainMs:Math.max(0,lockUntil-now),
failCount:fc,
remaining:lockUntil>now?0:Math.max(0,PRIVACY_WARN_BEFORE-fc)
};
}
function _privacyAttemptReset(){
_privacyAttemptWrite({failCount:0,lockUntil:0});
}
function _privacyFormatRemain(ms){
if(!(ms>0))return (typeof t==='function'?t('0 秒',{}):('0 秒'));
var s=Math.ceil(ms/1000);
if(s<60)return (typeof t==='function'?t('{n} 秒',{n:s}):(s+' 秒'));
var m=Math.ceil(s/60);
if(m<60)return (typeof t==='function'?t('{n} 分钟',{n:m}):(m+' 分钟'));
var h=Math.ceil(m/60);
if(h<24)return (typeof t==='function'?t('{n} 小时',{n:h}):(h+' 小时'));
return (typeof t==='function'?t('{n} 天',{n:Math.ceil(h/24)}):(Math.ceil(h/24)+' 天'));
}
/* @endregion */
/* @region 主系统设置入口 */
/* 从主系统进入隐私系统:
   主系统已通过应用锁(若启用),因此无需再写 sessionStorage back;
   直接 location.href 跳转,privacy.html head 的隐私准入与应用锁拦截会自然通过;
   失败兜底用 location.replace,避免跳转失败时停留在主系统但 URL 指向隐私页 */
function privacyEnterPrivate(){
if(!privacyIsEnabled()){toast('请先启用隐私系统');return;}
try{location.href='privacy.html';}catch(e){location.replace('privacy.html');}
}
/* 只取新密码(两次一致性校验),不落盘。
   改密码时隐私密码与安全问题凭证库必须一起换,顺序不能由这里决定;
   需要一次性落盘的场景(启用隐私系统)继续用 _privacyPromptSet。
   具体实现复用 appLockSettings.js 的 _appLockAskSetOnly——两个空间的
   密码输入本来就是同一个对话框,没必要各维护一份"两次输入 + 一致性校验"。 */
async function _privacyAskSetOnly(title,confirmTitle){
if(typeof _appLockAskSetOnly!=='function'){toast('隐私模块未就绪');return null;}
return await _appLockAskSetOnly(title||'设置隐私密码',confirmTitle||'请再次输入隐私密码');
}
async function _privacyPromptSet(title,confirmTitle){
var pin1=await _privacyAskSetOnly(title,confirmTitle);
if(pin1===null)return null;
var ok=await privacySetPin(pin1);
if(!ok){toast('设置失败');return null;}
return pin1;
}
async function _privacyPromptVerify(title){
if(typeof _appLockOpenDialog!=='function')return false;
var pin=await _appLockOpenDialog({
title:title||'请输入隐私密码',
mode:'verify',
verifyFn:function(p){return privacyVerifyLocal(p);}
});
return pin!==null;
}
/* 备份恢复专用的隐私密码验证:按备份文件里的凭证(hash/salt)校验,
   而不是本地隐私系统的密码——跨设备/本机未设隐私密码时也要能验证。
   复用应用锁对话框的 verifyFn(支持 async),不改本地任何状态、不计失败。
   返回 true 表示验证通过,false 表示用户取消或密码错误。 */
async function _privacyPromptBackupVerify(hash,salt,title){
if(typeof _appLockOpenDialog!=='function')return false;
if(!hash||!salt)return false;
var pin=await _appLockOpenDialog({
title:title||'此备份的隐私数据受密码保护，请输入隐私密码',
mode:'verify',
verifyFn:function(p){return privacyVerifyAgainst(hash,salt,p);}
});
return pin!==null;
}
/* 修改隐私密码的统一流程:
   主模式与隐私模式共用同一入口,避免双模式代码重复;
   先验证当前密码(身份确认),再两次输入新密码(一致性校验);
   验证失败不触发门禁防枚举、不写日志,与设置面板内身份确认语义一致 */
async function _privacyChangeFlow(){
if(!privacyIsEnabled()){toast('请先启用隐私系统');return;}
/* 取旧密码明文(零知识凭证需用它解 DEK 换密码包装),默认 verify 模式校验本地隐私密码 */
var oldPin=await _appLockOpenDialog({
title:'请输入当前隐私密码',mode:'verify',
verifyFn:function(p){return privacyVerifyLocal(p);}
});
if(oldPin===null)return;
/* 只取新密码、不落盘:与主系统同理,落盘时机必须让位给"凭证库先换包装" */
var pin=await _privacyAskSetOnly('设置新隐私密码','请再次输入新隐私密码');
if(pin===null)return;
/* 原子改密码:要么隐私锁密码与凭证库一起换成功,要么两者都不变。
   顺序不能反——先落盘再同步,一旦同步失败就会出现
   "隐私密码已是新的、凭证库仍用旧密码包装":导出零知识备份解不开,
   再次改密码时输入的"当前密码"是新的、而凭证库校验的是旧密码,必然失败。 */
var _hasSQ=(typeof SecurityQuestions==='object'&&SecurityQuestions.has(SecurityQuestions.SCOPE_PRIV));
if(_hasSQ){
try{
await SecurityQuestions.swapPassword(SecurityQuestions.SCOPE_PRIV,oldPin,pin);
}catch(e){
toast('密码未修改：安全问题未能同步，请稍后重试');
return;
}
}
var _lockOk=await privacySetPin(pin);
if(!_lockOk){
if(_hasSQ){try{await SecurityQuestions.swapPassword(SecurityQuestions.SCOPE_PRIV,pin,oldPin);}catch(e){}}
toast('密码未修改：写入失败，请稍后重试');
return;
}
toast('隐私密码已更新');
}
/* @endregion */
/* @region 启停与数据处理 */
/* 隐私数据三选一处理对话框:取消 / 彻底删除 / 移入主系统;
   独立于 confirmDlg3,语义明确,避免"暂不退出/确认退出"被误读;
   v1.6.1: wrap._done 挂载,供 cascade.js 的动态 .dlg-wrap 兜底扫描直接关闭;
   返回键效果等同于用户点击"取消",语义一致 */
function _privacyDataChoice(count){
return new Promise(function(resolve){
var wrap=document.createElement('div');
wrap.className='dlg-wrap';
wrap.id='privacyDataChoiceWrap';
wrap.innerHTML=
'<div class="dlg" role="dialog" aria-modal="true" aria-label="关闭隐私系统">'+
'<h3>关闭隐私系统</h3>'+
'<p>关闭后隐私系统将不再可用。当前共 '+((typeof count==='number'&&count>0)?count:0)+' 篇隐私笔记，请选择处理方式：</p>'+
'<div class="dlg-acts" style="flex-direction:column;align-items:stretch">'+
'<button class="btn ripple" id="pdcCancel">取消</button>'+
'<button class="btn ripple" id="pdcMove">移入主系统</button>'+
'<button class="btn btn-danger ripple" id="pdcDelete">彻底删除</button>'+
'</div>'+
'</div>';
document.body.appendChild(wrap);
requestAnimationFrame(function(){wrap.classList.add('open');});
var done=function(v){
wrap.classList.remove('open');
setTimeout(function(){wrap.remove();},260);
resolve(v);
};
wrap._done=done;
wrap.querySelector('#pdcCancel').addEventListener('click',function(){done('cancel');});
wrap.querySelector('#pdcMove').addEventListener('click',function(){done('move');});
wrap.querySelector('#pdcDelete').addEventListener('click',function(){done('delete');});
wrap.addEventListener('click',function(e){if(e.target===wrap)done('cancel');});
});
}
async function privacyDisableFlow(){
if(!privacyIsEnabled())return;
var ok=await _privacyPromptVerify((typeof t==='function'?t('请输入隐私密码以关闭隐私系统',{}):('请输入隐私密码以关闭隐私系统')));
if(!ok)return;
/* 先读出篇数:关闭流程里的三个选项都直接决定这批笔记的去向,
   用户需要看到"到底有多少篇"才能判断自己在选什么 */
var _privCount=0;
try{
var _pv=await privacyDB.load();
_privCount=Array.isArray(_pv)?_pv.length:0;
}catch(_){_privCount=0;}
var choice=await _privacyDataChoice(_privCount);
if(choice==='cancel')return;
try{
if(choice==='delete'){
/* "彻底删除"是不可撤销的一次性动作,而上一屏只给了三个按钮、没有篇数:
   用户很容易把它当成"关闭系统"顺手点下去。这里补一道明确的二次确认,
   与"彻底删除单篇笔记"的确认口径保持一致 */
if(_privCount>0){
var _sure=await confirmDlg({
title:'彻底删除隐私笔记',
msg:(typeof t==='function'?t('隐私系统里还有 {n} 篇笔记，彻底删除后无法恢复，也不会进入回收站。确认删除吗？',{n:_privCount}):'隐私系统里还有 '+_privCount+' 篇笔记，彻底删除后无法恢复，也不会进入回收站。确认删除吗？'),
ok:'彻底删除',
danger:true
});
if(!_sure)return;
}
/* 删除结果必须核对:kvDB 删除失败时若照常移除 PRIVACY_KEY,
   隐私数据会变成再也解不开的孤儿,而用户看到的是"已彻底删除" */
var delOk=await privacyDB.clear();
if(!delOk){toast('删除失败，隐私数据未改动');return;}
}else if(choice==='move'){
var priv=await privacyDB.load();
var main=await notesDB.load();
var arr=Array.isArray(main)?main:[];
var have=new Set(arr.map(function(n){return n.id;}));
(Array.isArray(priv)?priv:[]).forEach(function(n){
if(have.has(n.id))n.id=uid();
arr.push(n);
});
/* 顺序关键:先落库,再同步内存,最后才清理隐私库。
   历史实现只调用了 notesDB.save(arr) 而不更新内存 notes:
   主页面此后任何一次 persist() 都会拿启动时的旧数组覆盖刚移入的笔记,
   而隐私库此时已被清空 → 笔记永久丢失。 */
await notesDB.save(arr);
if(!(typeof window.__PRIVACY_MODE__!=='undefined'&&window.__PRIVACY_MODE__)){
try{
notes=arr;
if(typeof persist==='function')persist();
if(typeof renderAll==='function')renderAll();
if(typeof syncDataStat==='function')syncDataStat();
}catch(e){}
}
var clearOk=await privacyDB.clear();
if(!clearOk){toast('笔记已移入主系统，但隐私库清理失败，请稍后重试');return;}
}
}catch(e){
toast('数据处理失败');
return;
}
try{localStorage.removeItem(PRIVACY_KEY);}catch(e){}
/* 隐私系统关闭后清空门禁防枚举状态,避免残留计数干扰下次启用 */
_privacyAttemptReset();
_privacySyncUI();
toast(choice==='delete'?'隐私系统已关闭，数据已彻底删除':'隐私系统已关闭，数据已移入主系统');
}
function _privacySyncUI(){
var sw=document.getElementById('privacySwitch');
var detail=document.getElementById('privacyDetail');
var on=privacyIsEnabled();
if(sw)sw.setAttribute('aria-checked',on?'true':'false');
if(detail)detail.classList.toggle('is-open',on);
/* 隐私系统是否已启用需要让 CSS 知道:
   长按菜单里的「移入隐私系统」只在"开关打开且空间存在"时出现,
   显隐判断放在样式层,避免 menus.js 里散落业务条件 */
if(document.body)document.body.classList.toggle('privacy-sys-on',on);
}
/* @endregion */
/* @region 主系统设置绑定 */
/* _bindPrivacyCommon:主模式与隐私模式共用的绑定逻辑;
   包含"修改隐私密码"与"返回主系统"两个入口:
   - 修改隐私密码:两模式均可用,便于用户在隐私空间内直接维护密码;
   - 返回主系统:仅隐私模式下可见(由 privacy-mode-only 控制),
     在主模式绑定无害(元素存在但不可见),降低双模式分叉维护成本 */
function _bindPrivacyCommon(){
_on(document.getElementById('privacyChangeBtn'),'click',function(){
_privacyChangeFlow();
});
/* 修改隐私安全问题:验证当前密码后重设问题与答案(DEK 不变,旧备份仍可解) */
_on(document.getElementById('privacyEditQuestionsBtn'),'click',async function(){
if(typeof SecurityQuestionsUI!=='object'||!SecurityQuestions.has(SecurityQuestions.SCOPE_PRIV)){
toast('尚未设置安全问题，无法修改');return;
}
await SecurityQuestionsUI.editWizard({scope:SecurityQuestions.SCOPE_PRIV});
});
/* 忘记隐私密码:通过安全问题验证身份重设隐私密码(仅主模式可见) */
_on(document.getElementById('privacyForgotBtn'),'click',async function(){
if(typeof SecurityQuestionsUI!=='object'||!SecurityQuestions.has(SecurityQuestions.SCOPE_PRIV)){
toast('尚未设置安全问题，无法找回');return;
}
await SecurityQuestionsUI.recoverWizard({scope:SecurityQuestions.SCOPE_PRIV});
});
_on(document.getElementById('privacyBackToMainBtn'),'click',function(){
try{location.href='index.html';}catch(e){location.replace('index.html');}
});
}
/* 主模式专属绑定:隐私开关的启停、进入隐私系统入口 */
function bindPrivacySettings(){
if(typeof window.__PRIVACY_MODE__!=='undefined'&&window.__PRIVACY_MODE__)return;
_privacySyncUI();
_bindPrivacyCommon();
_on(document.getElementById('privacySwitch'),'click',async function(){
if(privacyIsEnabled()){
await privacyDisableFlow();
}else{
var pin=await _privacyPromptSet('设置隐私密码','请再次输入隐私密码');
if(pin===null)return;
/* 零知识:启用隐私系统后强制设置安全问题(忘记密码的唯一解锁路径) */
if(typeof SecurityQuestionsUI==='object'&&!SecurityQuestions.has(SecurityQuestions.SCOPE_PRIV)){
var okQ=await SecurityQuestionsUI.setupWizard({scope:SecurityQuestions.SCOPE_PRIV,password:pin,mandatory:true});
/* 与主系统同理:不可恢复失败时回滚隐私密码,避免"有密码无凭证"的死锁状态 */
if(!okQ){try{localStorage.removeItem(PRIVACY_KEY);}catch(e){}toast('当前环境无法保存安全问题，隐私系统未启用');return;}
}
_privacySyncUI();
toast('隐私系统已启用');
}
});
_on(document.getElementById('privacyEnterBtn'),'click',function(){
privacyEnterPrivate();
});
}
/* @endregion */
/* @region 隐私模式门禁 */
/* 隐私页面的启动门禁:显示应用锁风格的密码遮罩,验证隐私密码后 resolve(true);
   用户取消后 resolve(false),由 app.js 回退到 index.html;
   门禁防枚举集成:
   - 提交前先查锁定状态,锁定期间即使密码正确也不允许通过;
   - 验证失败递增计数,达到阈值进入倒计时锁定;
   - 验证成功清零计数,并停止倒计时;
   页面打开时若上次失败已触发锁定,立即进入倒计时状态,禁止输入;
   验证过程不写入任何会话标记,每次重新进入 privacy.html 都需重新验证;
   v1.6.1:keydown 监听器改为命名函数 onKeydown,
   在 resolve 前显式 removeEventListener,消除每次进入时累积空监听器的泄漏 */
function _privacyGateBuild(){
/* 门禁层在 bootApp 之前创建,是隐私系统里最先出现的密码界面;
   建层前先按当前偏好同步一次主题(系统主题差异在此刻修正),
   保证门禁遮罩、数字键盘从第一帧起就是当前主题,而不是等 applyTheme 再纠正 */
try{
if(window.ThemeBoot&&typeof ThemeBoot.sync==='function')ThemeBoot.sync();
}catch(e){}
var ov=document.getElementById('privacyGate');
if(ov)return ov;
ov=document.createElement('div');
ov.className='applock-overlay';
ov.id='privacyGate';
ov.style.zIndex='3500';
ov.setAttribute('role','application');
ov.setAttribute('aria-label','隐私系统已锁定');
ov.innerHTML=
'<div class="applock-overlay-stage">'+
'<div class="applock-overlay-hint">'+
'<div class="applock-overlay-dots" id="privacyGateDots"></div>'+
'<div class="applock-overlay-msg" id="privacyGateMsg"></div>'+
'</div>'+
'<div class="applock-overlay-pad" id="privacyGatePad"></div>'+
'<div class="applock-dlg-acts" style="margin-top:18px">'+
'<button type="button" class="btn ripple" id="privacyGateCancel">返回主系统</button>'+
'</div>'+
'</div>';
document.body.appendChild(ov);
var pad=ov.querySelector('#privacyGatePad');
var html='';
for(var i=1;i<=9;i++)html+='<button type="button" class="alk-pk" data-k="'+i+'">'+i+'</button>';
html+='<button type="button" class="alk-pk alk-pk-empty" tabindex="-1" aria-hidden="true"></button>';
html+='<button type="button" class="alk-pk" data-k="0">0</button>';
html+='<button type="button" class="alk-pk alk-pk-del" data-k="del" aria-label="删除">'+
'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 4H8l-7 8 7 8h13a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2z"/><line x1="18" y1="9" x2="12" y2="15"/><line x1="12" y1="9" x2="18" y2="15"/></svg>'+
'</button>';
pad.innerHTML=html;
return ov;
}
function privacyGateCheck(){
return new Promise(function(resolve){
var st=_privacyRead();
if(!st){resolve(false);return;}
var ov=_privacyGateBuild();
var input='';
var busy=false;
var len=6;
var countdownTimer=null;
function renderDots(){
var dots=ov.querySelector('#privacyGateDots');
if(!dots)return;
var h='';
for(var i=0;i<len;i++)h+='<span class="alk-dot'+(input.length>i?' filled':'')+'"></span>';
dots.innerHTML=h;
}
function showError(msg){
var m=ov.querySelector('#privacyGateMsg');
var d=ov.querySelector('#privacyGateDots');
if(m){m.textContent=msg;m.classList.add('show');m.classList.remove('countdown');}
if(d){d.classList.remove('error');void d.offsetWidth;d.classList.add('error');setTimeout(function(){d.classList.remove('error');},900);}
}
function clearMsg(){
var m=ov.querySelector('#privacyGateMsg');
if(m){m.classList.remove('show');m.classList.remove('countdown');}
}
function showCountdown(msg){
var m=ov.querySelector('#privacyGateMsg');
if(m){m.textContent=msg;m.classList.add('show');m.classList.add('countdown');}
}
function stopCountdown(){
if(countdownTimer){clearInterval(countdownTimer);countdownTimer=null;}
}
function startCountdown(){
if(countdownTimer){clearInterval(countdownTimer);countdownTimer=null;}
var pad=ov.querySelector('#privacyGatePad');
var dots=ov.querySelector('#privacyGateDots');
var tick=function(){
var s=_privacyAttemptState();
if(!s.locked){
stopCountdown();
if(pad)pad.classList.remove('is-locked');
if(dots)dots.classList.remove('dim');
input='';
renderDots();
clearMsg();
return;
}
if(pad)pad.classList.add('is-locked');
if(dots)dots.classList.add('dim');
showCountdown((typeof t==='function'?t('请等待 {s}',{s:_privacyFormatRemain(s.remainMs)}):('请等待 '+_privacyFormatRemain(s.remainMs))));
};
tick();
countdownTimer=setInterval(tick,1000);
}
/* keydown 监听器命名化:便于 resolve 时移除,避免累积空监听器;
   逻辑与原匿名函数完全一致:打开时阻断传播并转发按键到 press;
   锁定或 busy 时仅 preventDefault 不转发,防止输入穿透 */
function onKeydown(e){
if(!ov.classList.contains('open'))return;
e.stopImmediatePropagation();
if(busy){e.preventDefault();return;}
if(_privacyAttemptState().locked){e.preventDefault();return;}
if(e.key>='0'&&e.key<='9'){e.preventDefault();press(e.key);return;}
if(e.key==='Backspace'){e.preventDefault();press('del');return;}
e.preventDefault();
}
/* 统一的 resolve 出口:集中清理监听器与定时器,保证无论哪条路径结束都能完全释放 */
function finish(result){
stopCountdown();
document.removeEventListener('keydown',onKeydown,true);
ov.classList.remove('open');
document.body.classList.remove('locked');
setTimeout(function(){try{ov.remove();}catch(_){}},260);
resolve(result);
}
async function submit(){
if(busy)return;
/* 提交前先查锁定状态:锁定期间即使密码正确也不允许通过,
   与系统级锁屏行为一致;此处直接查最新状态,避免定时器与实际状态不同步 */
var s0=_privacyAttemptState();
if(s0.locked){
busy=false;
input='';
renderDots();
startCountdown();
return;
}
busy=true;
var pin=input;
var ok=false;
try{ok=await privacyVerifyLocal(pin);}catch(_){ok=false;}
if(ok){
_privacyAttemptReset();
/* 方案C:密码验证通过后,必须用同一明文密码解出隐私空间的零知识 DEK,
   再放行数据加载——隐私笔记内层现用这把 DEK 加密,没有它读出来只会是损坏。
   顺序至关重要:先解 DEK(把数据变成可读),再放行加载(state.js 等这个信号),
   最后 finish。若解 DEK 失败,不能盲目放行:
   - 老用户还没设安全问题凭证时,DEK 不存在,但数据仍是旧格式(可解),
     此时按"无 DEK"放行,privacyDB 会走旧格式兼容路径,不丢数据;
   - 已有凭证却解不开(异常),仍放行,让 privacyDB 的损坏保护与提示接管,
     避免把用户永久挡在门外。两种情况都不阻塞进入。 */
try{
if(typeof SecurityQuestions==='object'&&SecurityQuestions&&
typeof SecurityQuestions.unlock==='function'&&typeof SecurityQuestions.has==='function'&&
SecurityQuestions.has(SecurityQuestions.SCOPE_PRIV)&&
!(SecurityQuestions.cachedDEK&&SecurityQuestions.cachedDEK(SecurityQuestions.SCOPE_PRIV))){
await SecurityQuestions.unlock(SecurityQuestions.SCOPE_PRIV,pin);
}
}catch(_e){/* 解不开不阻塞:privacyDB 会用损坏保护/旧格式兼容处理 */}
/* 门禁通过:此刻才放行隐私笔记的加载(state.js 的数据闸门在等这个信号)。
   顺序很重要——先置位再 finish,bootApp 里的 await notesReady 才能等到真实数据 */
window.__PRIVACY_GATE_PASS__=true;
if(typeof window.__PRIVACY_GATE_LOAD__==='function'){
var _l=window.__PRIVACY_GATE_LOAD__;
window.__PRIVACY_GATE_LOAD__=null;
try{_l();}catch(e){}
}
finish(true);
return;
}
input='';
renderDots();
busy=false;
var r=_privacyAttemptFail();
if(r.locked){
startCountdown();
}else{
showError((typeof t==='function'?t('密码错误，还可尝试 {n} 次',{n:r.remaining}):('密码错误，还可尝试 '+r.remaining+' 次')));
}
}
function press(k){
if(busy)return;
/* 锁定期间拒绝输入:靠 is-locked 的 CSS pointer-events:none 已无法点击,
   但键盘事件仍需在 JS 层拦截,否则物理键盘可绕过 */
if(_privacyAttemptState().locked)return;
if(k==='del'){
if(input.length>0){input=input.slice(0,-1);renderDots();}
return;
}
if(!/^[0-9]$/.test(k))return;
if(input.length>=len)return;
clearMsg();
input+=k;
renderDots();
if(input.length===len){setTimeout(submit,120);}
}
ov.querySelector('#privacyGatePad').addEventListener('pointerdown',function(e){
var btn=e.target.closest('.alk-pk');
if(!btn||btn.classList.contains('alk-pk-empty'))return;
e.preventDefault();
if(_privacyAttemptState().locked)return;
var k=btn.dataset.k;
if(k){press(k);try{if(navigator.vibrate)navigator.vibrate(8);}catch(_){}}
});
ov.querySelector('#privacyGateCancel').addEventListener('click',function(){
finish(false);
});
document.addEventListener('keydown',onKeydown,true);
renderDots();
ov.classList.add('open');
document.body.classList.add('locked');
/* 页面打开时若上次失败已触发锁定,立即进入倒计时状态 */
var initState=_privacyAttemptState();
if(initState.locked){
startCountdown();
}
});
}
/* @endregion */
/* @region 隐私启动后的功能灰化与新建入口 */
/* 由 app.js 在 privacyGateCheck 通过且 bootApp 完成后调用;
   本区域覆盖隐私系统与主系统的所有差异点:
   - 隐藏邮箱导航与邮件相关工具;
   - 灰化应用锁、备份系统(隐私系统的启用开关不再灰化,用户可正常展开/查看);
   - 新建按钮改为菜单触发(移动端 FAB 锚定 morph / 平板端下拉菜单);
   - 长按菜单与多选栏追加"移出隐私系统",并补充 fillIcons 调用;
   - 顶部通知提供切换主系统按钮;
   - 隐私模式下隐私设置项保留展开:privacyDetail 在 _privacySyncUI 中同步展开;
   - 首次进入显示引导对话框,后续保持简短 toastAct */
var PRIVACY_DISABLED_SELECTORS=[
'#appLockSwitch',
'#appLockDetail',
'#exportBtn',
'#importBtn',
'#clearBtn'
];
function _privacyApplyDisabled(){
PRIVACY_DISABLED_SELECTORS.forEach(function(sel){
var el=document.querySelector(sel);
if(el)el.classList.add('privacy-disabled');
});
}
/* 灰化功能点击拦截:
   使用 toastAct 而非 toast,直接提供"切换主系统"按钮,
   用户一步可达主系统,符合"通知后跟按钮"的要求;
   toastAct 为 sticky 通知,用户必须处理才能消失,避免误触后无反馈 */
document.addEventListener('click',function(e){
if(typeof window.__PRIVACY_MODE__==='undefined'||!window.__PRIVACY_MODE__)return;
var el=e.target.closest('.privacy-disabled');
if(!el)return;
e.stopPropagation();
e.preventDefault();
toastAct('此功能需在主系统中操作','切换主系统',function(){
_locationMain();
});
},true);
function _privacyHideMail(){
var mailNav=document.querySelector('.rail-nav .nav-item[data-filter="inbox"]');
if(mailNav)mailNav.style.display='none';
var seg=document.getElementById('mailViewSeg');
if(seg)seg.style.display='none';
if(filter&&filter.type==='inbox'){filter={type:'all',tag:null,tags:[],tagsMode:'and'};renderAll();}
}
/* ---------- 移动端 FAB 锚定 Morph（调用公共组件） ---------- */
/* 通过 fabMorph.open 展开菜单面板:
   - 组件内部负责锚定右下角的几何数学、动态宽度测量与展开/收缩动画;
   - 本函数只提供 items 与宽度约束(180~280),
     与隐私业务解耦,组件可复用于任何其他 FAB;
   - 若已展开则关闭,完成 toggle 语义;
   - items 中的 onClick 在点击时立即执行,收缩动画退居背景 */
function _openPrivacyFabMorph(anchor){
if(fabMorph.isOpen()){
fabMorph.close();
return;
}
fabMorph.open(anchor,{
items:[
{icon:'back',label:'返回主系统',onClick:function(){_locationMain();}},
{divider:true},
{icon:'plus',label:'新建笔记',onClick:function(){
if(typeof closeSp==='function')closeSp();
openEditor(null);
}},
{icon:'up',label:'从主系统移入',onClick:function(){_privacyImportFromMain();}}
],
minWidth:180,
maxWidth:280
});
}
/* ---------- 平板端下拉菜单 ---------- */
/* 与移动端 FAB Morph 并列的另一套展示方案:
   平板端按钮位于顶栏,下拉菜单是从按钮下方展开的常规形态,
   视觉上与主系统其它下拉菜单一致;
   使用 positionMenuAtAnchor 右对齐按钮右边缘,向下展开,
   空间不足自动向上,无穿模;
   容器复用 .ctx,视觉与主系统菜单完全统一;
   外部点击/滚动/调整尺寸关闭逻辑保留,与主系统菜单的防御范式一致 */
function _privacyEnsureDropdown(){
var m=document.getElementById('privacyNewMenu');
if(m)return m;
m=document.createElement('div');
m.className='ctx';
m.id='privacyNewMenu';
m.innerHTML=
'<button class="mo ripple" data-pna="back"><span data-ico="back"></span>返回主系统</button>'+
'<hr class="ctx-sep">'+
'<button class="mo ripple" data-pna="create"><span data-ico="plus"></span>新建笔记</button>'+
'<button class="mo ripple" data-pna="import"><span data-ico="up"></span>从主系统移入</button>';
document.body.appendChild(m);
if(typeof fillIcons==='function')fillIcons(m);
m.addEventListener('click',function(e){
var b=e.target.closest('[data-pna]');
if(!b)return;
var act=b.dataset.pna;
m.classList.remove('open');
if(act==='back'){
_locationMain();
}else if(act==='create'){
if(typeof closeSp==='function')closeSp();
openEditor(null);
}else if(act==='import'){
_privacyImportFromMain();
}
});
document.addEventListener('pointerdown',function(e){
if(!m.classList.contains('open'))return;
if(e.target.closest('#privacyNewMenu'))return;
if(e.target.closest('#newBtn')||e.target.closest('#fab'))return;
m.classList.remove('open');
},true);
return m;
}
function _openPrivacyDropdown(anchor){
var m=_privacyEnsureDropdown();
if(!m)return;
if(m.classList.contains('open')){m.classList.remove('open');return;}
/* 先打开以便读取真实尺寸,再由定位工具计算最终坐标 */
m.classList.add('open');
if(typeof positionMenuAtAnchor==='function'){
positionMenuAtAnchor(m,anchor);
}else{
var r=anchor.getBoundingClientRect();
var left=r.right-m.offsetWidth;
if(left<8)left=8;
var top=r.bottom+8;
if(top+m.offsetHeight>window.innerHeight-12){
top=Math.max(8,r.top-m.offsetHeight-8);
}
m.style.left=left+'px';
m.style.top=top+'px';
m.style.transformOrigin='top right';
}
}
/* 新建按钮统一入口:
   依据触发器 id 分派:
   - #fab:移动端 FAB,走锚定 morph(组件 fabMorph);
   - 其余:平板端顶栏按钮,走下拉菜单(positionMenuAtAnchor);
   使用 id 而非窗口宽度判断,因为 #fab 与 #newBtn 的显隐本身
   就由媒体查询控制,以触发器类型作为分派依据更贴近真实语义 */
function openPrivacyNewMenu(anchor){
if(!anchor)return;
if(anchor.id==='fab'){
_openPrivacyFabMorph(anchor);
}else{
_openPrivacyDropdown(anchor);
}
}
function _locationMain(){
try{location.href='index.html';}catch(e){location.replace('index.html');}
}
/* @endregion */
/* @region 移入文章：主系统读取与选择器面板 */
/* 移入文章:从主系统 notesDB 读取,弹出简化选择器,选中后从主系统移除并加入隐私 */
async function _privacyImportFromMain(){
var list;
try{list=await notesDB.load();}catch(e){list=null;}
if(!Array.isArray(list)||!list.length){toast('主系统暂无可移入的笔记');return;}
_privacyOpenImportPicker(list);
}
/* 移入文章选择器(v3:接近主页面板的笔记选择器):
   与主页面板同一套卡片形态(标题/摘要/时间/标签)与多列瀑布布局,
   但行为是"选择器":点卡片即勾选,右上角按钮或长按可只读预览全文;
   支持关键词过滤(标题+正文)、全选/清空、实时计数;
   外壳仍是 .dlg-wrap,复用 cascade 对动态模态框的返回键兜底 */
function _privacyOpenImportPicker(list){
var wrap=document.createElement('div');
wrap.className='dlg-wrap pick-wrap';
wrap.id='privacyImportWrap';
wrap.innerHTML=
'<div class="pick-main" role="dialog" aria-modal="true" aria-label="移入隐私系统">'+
'<header class="pick-head">'+
'<button class="ibtn ripple" id="ppClose" aria-label="关闭"><span data-ico="x"></span></button>'+
'<div class="pick-head-txt"><h2>移入隐私系统</h2><p id="ppSub"></p></div>'+
'<button class="btn ripple" id="ppAll">全选</button>'+
'</header>'+
'<div class="pick-tools">'+
'<label class="pick-search"><span data-ico="search"></span>'+
'<input id="ppSearch" type="search" inputmode="search" autocomplete="off" placeholder="搜索标题或内容"></label>'+
'</div>'+
'<div class="pick-body" id="ppBody"></div>'+
'<footer class="pick-foot">'+
'<span class="pick-count" id="ppCount">'+(typeof t==='function'?t('未选择',{}):('未选择'))+'</span>'+
'<button class="btn ripple" id="ppCancel">取消</button>'+
'<button class="btn btn-accent ripple" id="ppOk" disabled>移入</button>'+
'</footer>'+
'</div>';
document.body.appendChild(wrap);
if(typeof fillIcons==='function')fillIcons(wrap);
requestAnimationFrame(function(){wrap.classList.add('open');});
/* rAF 在后台/省电模式下可能不推进,补一个定时器兜底,保证面板一定会显示 */
setTimeout(function(){wrap.classList.add('open');},32);
var picked={};
var bodyEl=wrap.querySelector('#ppBody');
var okBtn=wrap.querySelector('#ppOk');
var cntEl=wrap.querySelector('#ppCount');
var subEl=wrap.querySelector('#ppSub');
var allBtn=wrap.querySelector('#ppAll');
var searchEl=wrap.querySelector('#ppSearch');
var shown=[];
/* 单张卡片:与 render.js 的 cardHTML 保持同构,额外挂一个预览按钮 */
function _ppCard(n,i){
var tags=(n.tags||[]).slice(0,2).map(function(t){return '<span class="ctag">#'+esc(t)+'</span>';}).join('');
var ex='';
try{ex=typeof excerpt==='function'?excerpt(n.body||''):'';}catch(e){ex='';}
var time='';
try{time=typeof rel==='function'?rel(n.updatedAt||n.createdAt):'';}catch(e){time='';}
return '<article class="card ripple pick-card" data-pick="'+i+'">'+
'<i class="ck"><span data-ico="check"></span></i>'+
'<h3 class="card-title">'+(esc(n.title||'')||(typeof t==='function'?t('未命名笔记'):'未命名笔记'))+'</h3>'+
'<p class="card-ex">'+(esc(ex)||'<span class="dim">'+(typeof t==='function'?t('空白笔记'):'空白笔记')+'</span>')+'</p>'+
'<footer class="card-foot">'+
'<span class="cf-l"><i class="cdot" style="background:'+(n.color||'var(--line2)')+'"></i>'+time+'</span>'+
'<span>'+tags+'</span>'+
'</footer>'+
'<button class="pick-view ripple" data-view="'+i+'" aria-label="查看内容" title="查看内容"><span data-ico="expand"></span></button>'+
'</article>';
}
function _ppFilter(){
var q=(searchEl.value||'').trim().toLowerCase();
var out=[];
for(var i=0;i<list.length;i++){
var n=list[i];
if(!q)out.push(n);
else{
var t=String(n.title||'').toLowerCase();
var b=String(n.body||'').toLowerCase();
if(t.indexOf(q)>=0||b.indexOf(q)>=0)out.push(n);
}
}
return out;
}
function _ppRender(){
shown=_ppFilter();
if(!shown.length){
bodyEl.innerHTML='<div class="empty pick-empty"><div class="empty-orb"></div><h2>没有匹配的笔记</h2><p>换个关键词试试，或清空搜索框。</p></div>';
}else{
var h='<div class="grid pick-grid">';
for(var i=0;i<shown.length;i++)h+=_ppCard(shown[i],i);
h+='</div>';
bodyEl.innerHTML=h;
}
if(typeof fillIcons==='function')fillIcons(bodyEl);
_ppSync();
}
function _ppSync(){
var n=Object.keys(picked).length;
cntEl.textContent=n?(typeof t==='function'?t('已选 {n} 篇',{n:n}):('已选 '+n+' 篇')):(typeof t==='function'?t('未选择',{}):('未选择'));
okBtn.disabled=!n;
okBtn.textContent=n?(typeof t==='function'?t('移入 {n} 篇',{n:n}):('移入 '+n+' 篇')):(typeof t==='function'?t('移入',{}):('移入'));
var cards=bodyEl.querySelectorAll('.pick-card');
for(var i=0;i<cards.length;i++){
var idx=parseInt(cards[i].getAttribute('data-pick'),10);
var item=shown[idx];
if(item&&picked[item.id])cards[i].classList.add('selected');
else cards[i].classList.remove('selected');
}
var allShown=shown.length>0&&shown.every(function(x){return picked[x.id];});
allBtn.textContent=allShown?'清空':'全选';
subEl.textContent=(searchEl.value.trim()?(typeof t==='function'?t('匹配 {n} 篇',{n:shown.length}):('匹配 '+shown.length+' 篇')):(typeof t==='function'?t('共 {n} 篇',{n:list.length}):('共 '+list.length+' 篇')))+(typeof t==='function'?t(' · 点卡片勾选，长按或点角标查看内容',{}):(' · 点卡片勾选，长按或点角标查看内容'));
}
function done(){
wrap.classList.remove('open');
setTimeout(function(){wrap.remove();},260);
}
wrap._done=done;
function _ppToggle(item){
if(!item)return;
if(picked[item.id])delete picked[item.id];
else picked[item.id]=1;
_ppSync();
}
_on(wrap.querySelector('#ppClose'),'click',done);
_on(wrap.querySelector('#ppCancel'),'click',done);
_on(allBtn,'click',function(){
var allShown=shown.length>0&&shown.every(function(x){return picked[x.id];});
if(allShown)shown.forEach(function(x){delete picked[x.id];});
else shown.forEach(function(x){picked[x.id]=1;});
_ppSync();
});
_on(searchEl,'input',function(){_ppRender();});
_on(okBtn,'click',async function(){
var ids=Object.keys(picked);
if(!ids.length)return;
done();
await _privacyMoveInMany(ids);
});
wrap.addEventListener('click',function(e){
if(e.target===wrap){done();return;}
var vb=e.target.closest('[data-view]');
if(vb){
e.stopPropagation();
var vi=parseInt(vb.getAttribute('data-view'),10);
var vItem=shown[vi];
if(vItem)_privacyPickPreview(vItem,function(){_ppToggle(vItem);},!!picked[vItem.id]);
return;
}
var card=e.target.closest('.pick-card');
if(!card)return;
var idx=parseInt(card.getAttribute('data-pick'),10);
_ppToggle(shown[idx]);
});
_ppRender();
}
/* @endregion */
/* @region 文章预览与隐私系统内搬入 */
/* 只读预览:选择器里"看内容"不该等于"改状态",
   预览用独立浮层,底部给"选择这篇"把选择权还给用户 */
function _privacyPickPreview(n,onPick,isPicked){
var w=document.createElement('div');
w.className='dlg-wrap pick-view-wrap';
w.id='privacyPickView';
var tags=(n.tags||[]).map(function(t){return '<span class="ctag">#'+esc(t)+'</span>';}).join('');
var time='';
try{time=typeof rel==='function'?rel(n.updatedAt||n.createdAt):'';}catch(e){time='';}
var body='';
try{
body=esc(n.body||'').replace(/\n/g,'<br>');
}catch(e){body='';}
w.innerHTML=
'<div class="pick-view-box" role="dialog" aria-modal="true" aria-label="笔记预览">'+
'<header class="pv-head">'+
'<h3>'+(esc(n.title||'')||'未命名笔记')+'</h3>'+
'<button class="ibtn ripple" id="pvClose" aria-label="关闭"><span data-ico="x"></span></button>'+
'</header>'+
'<div class="pv-meta"><i class="cdot" style="background:'+(n.color||'var(--line2)')+'"></i>'+
'<span>'+time+'</span><span class="pv-tags">'+tags+'</span></div>'+
'<div class="pv-body">'+(body||'<span class="dim">空白笔记</span>')+'</div>'+
'<footer class="pv-foot">'+
'<button class="btn ripple" id="pvCancel">关闭</button>'+
'<button class="'+(isPicked?'btn':'btn btn-accent')+' ripple" id="pvPick">'+(isPicked?'取消选择':'选择这篇')+'</button>'+
'</footer>'+
'</div>';
document.body.appendChild(w);
if(typeof fillIcons==='function')fillIcons(w);
requestAnimationFrame(function(){w.classList.add('open');});
setTimeout(function(){w.classList.add('open');},32);
function close(){w.classList.remove('open');setTimeout(function(){w.remove();},260);}
w._done=close;
_on(w.querySelector('#pvClose'),'click',close);
_on(w.querySelector('#pvCancel'),'click',close);
_on(w.querySelector('#pvPick'),'click',function(){
close();
if(typeof onPick==='function')onPick();
});
w.addEventListener('click',function(e){if(e.target===w)close();});
}
/* 隐私系统内搬入(单篇/批量共用):
   主库 notesDB 是唯一可信来源,搬完立即回写主库;
   隐私侧 id 冲突时换新 id,避免两套库出现同 id 的笔记 */
async function _privacyMoveInMany(ids){
if(!Array.isArray(ids)||!ids.length)return;
if(typeof privacyDB!=='object'||!privacyDB){toast('隐私模块未就绪');return;}
if(privacyDB.isCorrupt&&privacyDB.isCorrupt()){
toast('隐私数据读取异常，已暂停保存，避免覆盖原有内容');
return;
}
var main;
try{main=await notesDB.load();}catch(e){main=null;}
if(!Array.isArray(main))return;
var want={};
ids.forEach(function(id){want[id]=1;});
var picked=main.filter(function(n){return want[n.id];});
if(!picked.length){toast('笔记不存在');return;}
var left=main.filter(function(n){return !want[n.id];});
/* moved 收集搬进隐私侧之后的副本:副本可能与主库同 id,也可能因为撞号而换了新 id,
   统计账本要按"落地后的 id"登记,否则对账时会对不上 */
var moved=[];
picked.forEach(function(target){
var added={};
Object.keys(target).forEach(function(k){added[k]=target[k];});
if(notes.some(function(n){return n.id===added.id;}))added.id=uid();
notes.unshift(added);
moved.push(added);
});
/* 先把隐私侧落盘并确认成功,再删除主库对应笔记:
   privacyDB.save 在库损坏或加密失败时 resolve(false) 而不是 reject,
   若照旧先删主库,就会出现"隐私库没写进去、主库已删掉"的两处皆无 */
var movedOk=false;
try{
if(window.__PRIVACY_MODE__&&typeof privacyDB==='object'){
movedOk=await privacyDB.save(notes);
}else{
await notesDB.save(notes);
movedOk=true;
}
}catch(e){movedOk=false;}
if(!movedOk){toast('隐私系统数据异常，已取消移入');return;}
persist();
await notesDB.save(left);
renderAll();
/* 主系统的统计账本在主系统页,这里只能维护共用的停放表;
   主系统下次对账时会读到它,不再把这些笔记算成删除 */
if(typeof StatsData!=='undefined'&&StatsData&&StatsData.ghostAdd)StatsData.ghostAdd(picked.map(function(n){return n.id;}),moved.map(function(c){return c.id;}));
toast((typeof t==='function'?t('已移入 {n} 篇到隐私系统',{n:picked.length}):('已移入 '+picked.length+' 篇到隐私系统')));
}
async function _privacyMoveIn(id){
return _privacyMoveInMany([id]);
}
/* @endregion */
/* @region 移入隐私系统：密码确权、批量搬移与到货通知 */
/* 移入前的密码校验:
   与"进入隐私系统"的密码不是同一件事——这里的目的是确权,
   防止别人拿着已解锁的手机把主系统笔记塞进隐私空间。
   校验失败沿用 privacyVerifyLocal 的防枚举计数,与门禁共用一套限流 */
async function _privacyVerifyForMoveIn(action){
/* 失败关闭:验证器不在就直接拒绝。
   早先这里 return true(fail-open)——加载顺序一变就会变成"无验证入口",
   全项目其它地方都是 fail-closed,这里不该是例外。
   action 用于对话框标题('移入'/'移出'),同一套限流与提示复用两个方向。 */
if(typeof _appLockOpenDialog!=='function'){toast('验证模块未就绪，请稍后重试');return false;}
if(!privacyIsEnabled()){toast('请先启用隐私系统');return false;}
/* 与门禁共用同一套失败计数与阶梯锁定:移入也是一道"改数据归属"的关卡,
   不能因为入口不同就变成可以无限次试密码的地方 */
var st=_privacyAttemptState();
if(st.locked){
toast((typeof t==='function'?t('尝试次数过多，请 {s}后再试',{s:_privacyFormatRemain(st.remainMs)}):('尝试次数过多，请 '+_privacyFormatRemain(st.remainMs)+'后再试')));
return false;
}
var pin=await _appLockOpenDialog({
title:(typeof t==='function'?t('请输入隐私密码以{action}',{action:(action==='out'?(typeof t==='function'?t('移出',{}):('移出')):(typeof t==='function'?t('移入',{}):('移入')))}):('请输入隐私密码以'+(action==='out'?'移出':'移入'))),
mode:'verify',
verifyFn:async function(p){
var ok=false;
try{ok=await privacyVerifyLocal(p);}catch(_){ok=false;}
if(ok){_privacyAttemptReset();return true;}
var r=_privacyAttemptFail();
if(r.locked){
setTimeout(function(){
if(typeof _appLockDlgClose==='function')_appLockDlgClose(null);
toast((typeof t==='function'?t('密码错误次数过多，已锁定 {s}',{s:_privacyFormatRemain(r.remainMs)}):('密码错误次数过多，已锁定 '+_privacyFormatRemain(r.remainMs))));
},220);
}else{
toast((typeof t==='function'?t('密码错误，还可尝试 {n} 次',{n:r.remaining}):('密码错误，还可尝试 '+r.remaining+' 次')));
}
return false;
}
});
return pin!==null;
}
/* 到货通知队列:主系统侧只写"标题 + 时间",不写任何正文,
   隐私系统下次进入时读取展示,展示后立即清除。
   刻意放 localStorage 而不是隐私库:主系统不该碰隐私库的写入口;
   而标题在主系统本来就可见,不构成额外泄露 */
const PRIVACY_NOTICE_KEY='yunji.privacy.pendingIn';
function _privacyNoticeQueue(titles){
try{
var arr=[];
try{arr=JSON.parse(localStorage.getItem(PRIVACY_NOTICE_KEY)||'[]')||[];}catch(e){arr=[];}
if(!Array.isArray(arr))arr=[];
var now=Date.now();
titles.forEach(function(t){arr.push({t:String(t||'未命名笔记'),ts:now});});
if(arr.length>60)arr=arr.slice(arr.length-60);
localStorage.setItem(PRIVACY_NOTICE_KEY,JSON.stringify(arr));
}catch(e){}
}
function _privacyNoticeTake(){
try{
var raw=localStorage.getItem(PRIVACY_NOTICE_KEY);
if(!raw)return [];
var arr=JSON.parse(raw);
localStorage.removeItem(PRIVACY_NOTICE_KEY);
return Array.isArray(arr)?arr:[];
}catch(e){return [];}
}
/* "上次移入了哪些笔记"的一次性通知:
   只列标题、可关闭、返回键等价关闭(wrap._done 供 cascade 兜底) */
function _privacyShowImportedNotice(){
var arr=_privacyNoticeTake();
if(!arr.length)return;
var rows='';
arr.forEach(function(it){
rows+='<li class="imp-row" style="cursor:default">'+
'<span class="imp-title">'+esc(it.t)+'</span></li>';
});
var wrap=document.createElement('div');
wrap.className='dlg-wrap';wrap.id='privacyNoticeWrap';
wrap.innerHTML='<div class="dlg" role="dialog" aria-modal="true" aria-label="已移入笔记">'+
'<h3>'+(typeof t==='function'?t('已移入 {n} 篇笔记',{n:arr.length}):('已移入 '+arr.length+' 篇笔记'))+'</h3>'+
'<p>来自主系统，现在只在隐私系统可见。</p>'+
'<ul class="imp-list" style="list-style:none;padding:6px;margin:0 0 14px">'+rows+'</ul>'+
'<div class="dlg-acts"><button class="btn btn-accent ripple" id="privNoticeOk">知道了</button></div>'+
'</div>';
document.body.appendChild(wrap);
requestAnimationFrame(function(){wrap.classList.add('open');});
function done(){wrap.classList.remove('open');setTimeout(function(){wrap.remove();},260);}
wrap._done=done;
_on(wrap.querySelector('#privNoticeOk'),'click',done);
wrap.addEventListener('click',function(e){if(e.target===wrap)done();});
}
/* 主系统侧搬入的统一实现(单篇/批量共用):
   - 先过密码:没有密码就不动数据;
   - 顺序必须是"先写隐私库、再删主库",任一步失败就整体放弃,
     否则会出现"主系统没了、隐私系统也没有"的数据丢失;
   - 成功后把标题排进到货通知,隐私系统下次进入时提示已移入哪些 */
async function _privacyMoveInMain(ids){
if(!Array.isArray(ids)||!ids.length)return;
if(typeof window.__PRIVACY_MODE__!=='undefined'&&window.__PRIVACY_MODE__){
return _privacyMoveInMany(ids);
}
if(typeof privacyDB!=='object'||!privacyDB){toast('隐私模块未就绪');return;}
if(privacyDB.isCorrupt&&privacyDB.isCorrupt()){
toast('隐私数据读取异常，已暂停保存，避免覆盖原有内容');
return;
}
var want={};
ids.forEach(function(id){want[id]=1;});
var picked=notes.filter(function(n){return want[n.id];});
if(!picked.length){toast('笔记不存在');return;}
var pass=await _privacyVerifyForMoveIn();
if(!pass)return;
var list=[];
try{list=await privacyDB.load();}catch(e){list=[];}
var used={};
list.forEach(function(n){if(n&&n.id)used[n.id]=1;});
var copies=[];
picked.forEach(function(t){
var c={};
Object.keys(t).forEach(function(k){c[k]=t[k];});
if(used[c.id])c.id=uid();
used[c.id]=1;
copies.push(c);
});
var ok=false;
try{ok=await privacyDB.save(list.concat(copies));}catch(e){ok=false;}
if(!ok){toast('移入失败，笔记仍在主系统');return;}
for(var i=notes.length-1;i>=0;i--){if(want[notes[i].id])notes.splice(i,1);}
persist();
if(typeof selecting!=='undefined'&&selecting&&typeof exitSelect==='function')exitSelect();
renderAll();
_privacyNoticeQueue(copies.map(function(c){return c.title;}));
/* 这批笔记从主系统消失是"搬移"而非"删除":登记到统计的隐私停放表,
   否则每搬一次就被记成一整篇的删减,移出时又不加回,净增会变成负数 */
if(typeof StatsData!=='undefined'&&StatsData&&StatsData.ghostAdd)StatsData.ghostAdd(ids,copies.map(function(c){return c.id;}));
toast((typeof t==='function'?t('已移入 {n} 篇到隐私系统',{n:copies.length}):('已移入 '+copies.length+' 篇到隐私系统')));
}
/* 兼容旧调用点:长按菜单的"移入隐私系统"走单篇入口 */
async function privacyMoveInFromMain(id){
return _privacyMoveInMain([id]);
}
/* 多选栏的"移入隐私系统"走批量入口 */
async function privacyMoveInBatchFromMain(ids){
return _privacyMoveInMain(ids);
}
/* @endregion */

/* @region 移出隐私系统：二次确认与结果反馈 */
/* 标题摘要:确认框里最多列 5 个,避免长列表把对话框撑爆 */
function _privacyTitleBrief(list){
var names=list.slice(0,5).map(function(n){return n.title||'未命名笔记';});
return names.join('、')+(list.length>5?' 等':'');
}
/* 移出的统一执行体:批量与单条都走这里,避免两套写入顺序各写一遍 */
async function _privacyMoveOutRun(moving){
var set=new Set(moving.map(function(n){return n.id;}));
var left=notes.filter(function(n){return !set.has(n.id);});
/* 顺序:先确认主库写入成功,再从隐私侧移除;
   反过来写会让"主库没存上、隐私库已删"变成两处皆无 */
var main=await notesDB.load();
var arr=Array.isArray(main)?main:[];
var have=new Set(arr.map(function(n){return n.id;}));
/* oldIds 必须在改 id 之前取:下面撞号时会 n.id=uid(),
   取晚了 old/new 就是同一个值,账本的键迁移会早退,统计留下幽灵字数 */
var oldIds=moving.map(function(n){return n.id;});
moving.forEach(function(n){
if(have.has(n.id))n.id=uid();
arr.push(n);
});
var movedOut=false;
try{movedOut=await notesDB.save(arr);}catch(e){movedOut=false;}
if(!movedOut){toast('移出失败，笔记仍在隐私系统');return;}
notes.length=0;
left.forEach(function(n){notes.push(n);});
persist();
/* 笔记回到主系统:解除停放。主系统对账时它们已有基线,
   因此只会被当成"字数没变"而不会被算成新增 */
if(typeof StatsData!=='undefined'&&StatsData&&StatsData.ghostDel)StatsData.ghostDel(oldIds,moving.map(function(n){return n.id;}));
if(typeof selecting!=='undefined'&&selecting&&typeof exitSelect==='function')exitSelect();
renderAll();
}
/* 移出前确认:移出后这些笔记在主系统立即可见,
   对隐私用户来说是"内容即将暴露"的动作,必须给一次明确确认 */
async function privacyMoveOut(id){
var moving=notes.filter(function(n){return n.id===id;});
if(!moving.length)return;
var ok=await confirmDlg({
title:'移出隐私系统',
msg:(typeof t==='function'?t('「{t}」将移出到主系统，移出后只在主系统可见。',{t:_privacyTitleBrief(moving)}):'「'+_privacyTitleBrief(moving)+'」将移出到主系统，移出后只在主系统可见。'),
ok:'移出'
});
if(!ok)return;
/* 密级降级要确权:移出会把高密级内容落到主系统,
   别人拿着已解锁的手机不该能一键把隐私笔记"倒"出去。
   与移入共用同一套密码校验与失败限流 */
if(!await _privacyVerifyForMoveIn('out'))return;
await _privacyMoveOutRun(moving);
toastAct('已移出到主系统','切换主系统',function(){_locationMain();});
}
/* 移出批量:多选场景一次确认,文案给出篇数与标题摘要 */
async function privacyMoveOutBatch(ids){
if(!Array.isArray(ids)||!ids.length)return;
var set=new Set(ids);
var moving=notes.filter(function(n){return set.has(n.id);});
if(!moving.length)return;
var ok=await confirmDlg({
title:'移出隐私系统',
msg:(typeof t==='function'?t('将把 {n} 篇笔记移出到主系统:{names}，移出后只在主系统可见。',{n:moving.length,names:_privacyTitleBrief(moving)}):'将把 '+moving.length+' 篇笔记移出到主系统:'+_privacyTitleBrief(moving)+'，移出后只在主系统可见。'),
ok:(typeof t==='function'?t('移出 {n} 篇',{n:moving.length}):'移出 '+moving.length+' 篇')
});
if(!ok)return;
if(!await _privacyVerifyForMoveIn('out'))return;
await _privacyMoveOutRun(moving);
toastAct('已移出 '+moving.length+' 篇到主系统','切换主系统',function(){_locationMain();});
}
/* @endregion */
/* @region 菜单与多选栏注入、首次进入引导 */
/* 长按菜单注入"移出隐私系统"项:
   插入 DOM 后必须调用 fillIcons,否则新插入的 [data-ico] 元素图标为空
   (bootApp 的 fillIcons(document) 在启动期已执行完毕,不会覆盖后续插入的元素);
   图标使用 moveOut(移出语义)而非 up(上传语义),与文案"移出隐私系统"严格对应;
   在按钮前插入 <hr class="ctx-sep">:
   与上方的删除组(删除/彻底删除/彻底删除常驻)形成视觉分组,
   避免用户误触"彻底删除"后才发现"移出隐私系统"就在旁边;
   分组线只插入一次,通过 querySelector 守卫防重复注入 */
function _privacyExtendCtx(){
var ctxEl=document.getElementById('ctx');
if(!ctxEl)return;
if(ctxEl.querySelector('[data-ca="privacyOut"]'))return;
ctxEl.insertAdjacentHTML('beforeend',
'<hr class="ctx-sep ctx-sep-privacy">'+
'<button class="mo ripple" data-ca="privacyOut"><span data-ico="moveOut"></span>移出隐私系统</button>');
if(typeof fillIcons==='function')fillIcons(ctxEl);
}
/* 主系统多选栏注入"移入隐私系统"入口:
   与长按菜单里的单篇入口共用同一套权限与顺序逻辑,
   显隐交给 CSS(body.privacy-quick-in.privacy-sys-on + 非隐私页),
   JS 只负责"有按钮、点了能干活";
   图标用 lock(锁),与长按菜单里的"移入隐私系统"保持一致 */
function _privacyExtendMainSelbar(){
if(window.__PRIVACY_MODE__)return;
var selNormal=document.querySelector('.selbar .sel-normal');
if(!selNormal||document.getElementById('selPrivacyIn'))return;
selNormal.insertAdjacentHTML('beforeend',
'<button class="ibtn ripple sel-privacy-in" id="selPrivacyIn" title="移入隐私系统"><span data-ico="lock"></span></button>');
if(typeof fillIcons==='function')fillIcons(selNormal);
_on(document.getElementById('selPrivacyIn'),'click',function(){
privacyMoveInBatchFromMain(Array.from(selected));
});
}
/* 多选栏注入"移出隐私系统"按钮:
   同样需要 fillIcons 调用;插入位置选 sel-normal 组末尾,
   通过 sel-privacy-out 类与 privacy.css 中的伪元素分隔线实现视觉分组;
   移出按钮不使用 danger 红色,因为移出到主系统并非破坏性操作,
   与普通删除形成语义区分 */
function _privacyExtendSelbar(){
var selNormal=document.querySelector('.selbar .sel-normal');
if(!selNormal)return;
if(document.getElementById('selPrivacyOut'))return;
selNormal.insertAdjacentHTML('beforeend',
'<button class="ibtn ripple sel-privacy-out" id="selPrivacyOut" title="移出隐私系统"><span data-ico="moveOut"></span></button>');
if(typeof fillIcons==='function')fillIcons(selNormal);
_on(document.getElementById('selPrivacyOut'),'click',function(){
privacyMoveOutBatch(Array.from(selected));
});
}
/* 初次进入隐私系统的引导对话框:
   一次性弹出(标记 yunji.privacy.visited),明确列出三个返回主系统的入口;
   设计目标:用户首次进入隐私空间时,不因陌生而困惑"如何回去";
   对话框可点空白关闭,不阻断用户操作;
   关闭后由调用方展示可操作的 toastAct,形成"引导→操作"的两层提示;
   v1.6.1: wrap._done 挂载,供 cascade.js 动态 .dlg-wrap 兜底扫描直接关闭 */
function _privacyShowWelcome(){
return new Promise(function(resolve){
var wrap=document.createElement('div');
wrap.className='dlg-wrap';
wrap.id='privacyWelcomeWrap';
wrap.innerHTML=
'<div class="dlg" role="dialog" aria-modal="true" aria-label="隐私系统欢迎">'+
'<h3>已进入隐私系统</h3>'+
'<p>这是一个独立加密的笔记空间，其中的笔记仅在隐私系统中可见。</p>'+
'<p style="margin-top:12px"><b>如何返回主系统：</b></p>'+
'<ul class="privacy-welcome-list">'+
'<li>点击屏幕底部通知中的「切换主系统」按钮</li>'+
'<li>点击「新建」按钮，选择「返回主系统」</li>'+
'<li>打开设置 → 安全 → 隐私系统 → 返回主系统</li>'+
'</ul>'+
'<div class="dlg-acts">'+
'<button class="btn btn-accent ripple" id="privacyWelcomeOk">知道了</button>'+
'</div>'+
'</div>';
document.body.appendChild(wrap);
requestAnimationFrame(function(){wrap.classList.add('open');});
var done=function(){
wrap.classList.remove('open');
setTimeout(function(){wrap.remove();},260);
resolve();
};
wrap._done=done;
wrap.querySelector('#privacyWelcomeOk').addEventListener('click',done);
wrap.addEventListener('click',function(e){if(e.target===wrap)done();});
});
}
/* 隐私模式启动后适配:
   1) 标记 documentElement data-privacy=1,驱动 CSS 显示隐私模式专属元素;
   2) _privacySyncUI 确保 privacySwitch=on、privacyDetail 展开,
      让用户在隐私系统内可直接看到"修改隐私密码"与"返回主系统";
   3) 灰化列表保留 #appLockDetail(后台锁定时长在隐私系统仍生效,防误改),
      移除 #privacySwitch(用户可正常操作、不影响使用);
   4) 绑定主模式与隐私模式共用的返回主系统与修改密码入口;
   5) 隐私模式下 #privacySwitch 点击只展开不收起:
      避免用户误收起 privacyDetail 后丢失"返回主系统"入口;
      已展开时点击给操作提示,引导用户通过下方按钮返回,
      避免用户误以为开关坏了;
   6) 首次进入:弹出一次性引导对话框,关闭后再显示可操作 toastAct;
      后续进入:直接显示可操作 toastAct,6 秒后由用户自行处理 */
function privacyAfterBoot(){
/* 幂等守卫:隐私页适配可能被两条路径分别触发(启动流程尾部 + 本文件兜底),
   重复执行会给同一批按钮重复绑定监听,因此只认第一次 */
if(window.__privacyBooted)return;
window.__privacyBooted=1;
document.documentElement.dataset.privacy='1';
_privacySyncUI();
_privacyApplyDisabled();
_privacyHideMail();
_privacyExtendCtx();
_privacyExtendSelbar();
_bindPrivacyCommon();
_on(document.getElementById('privacySwitch'),'click',function(){
var detail=document.getElementById('privacyDetail');
var opened=false;
if(detail&&!detail.classList.contains('is-open')){
detail.classList.add('is-open');
opened=true;
}
/* 隐私模式下开关不切换:关闭隐私系统必须回主系统处理数据;
   展开 detail 让用户看到"返回主系统"按钮,已展开时给出操作提示;
   此设计避免用户误以为点击开关就能关闭隐私系统,
   同时保证无论用户是否第一次点击,都能立刻看到可执行的返回入口 */
toast(opened?'隐私系统运行中，请使用下方按钮返回主系统':'关闭隐私系统请使用下方"返回主系统"按钮');
});
var visited=false;
try{visited=localStorage.getItem('yunji.privacy.visited')==='true';}catch(e){}
if(!visited){
try{localStorage.setItem('yunji.privacy.visited','true');}catch(e){}
setTimeout(function(){
_privacyShowWelcome().then(function(){
toastAct('已进入隐私系统','切换主系统',function(){_locationMain();});
/* 首次进入时把到货通知排在欢迎引导之后,
   避免两个对话框同时弹出相互遮挡 */
setTimeout(function(){_privacyShowImportedNotice();},1400);
});
},500);
}else{
setTimeout(function(){
toastAct('已进入隐私系统','切换主系统',function(){_locationMain();});
setTimeout(function(){_privacyShowImportedNotice();},900);
},600);
}
}
/* @endregion */
/* @region 初始化 */
if(typeof window.__PRIVACY_MODE__!=='undefined'&&window.__PRIVACY_MODE__){
/* 隐私页面:门禁由 app.js 调用 privacyGateCheck。
   隐私适配(隐藏邮箱、注入专属菜单、到货通知)原本只在 app.js 的 bootApp 尾部调用一次,
   一旦主启动流程在那之前被打断,整页适配会静默失效(菜单缺失、通知不弹);
   这里补一条与启动流程解耦的兜底:DOM 就绪后再触发一次,靠幂等守卫保证只生效一次 */
var _privacyBootTries=0;
function _privacyBootOnce(){
if(window.__privacyBooted)return;
if(!document.body)return;
/* body.locked 期间说明启动遮罩/隐私门禁还没退出,
   此时适配会提前把 UI 切成隐私形态(菜单、隐藏项),等门禁通过、启动遮罩移除后再补;
   最多等 12 秒(40×300ms),超时后即使仍锁定也执行一次,避免真的卡在无适配状态 */
if(document.body.classList.contains('locked')&&_privacyBootTries<40){
_privacyBootTries++;
setTimeout(_privacyBootOnce,300);
return;
}
privacyAfterBoot();
}
if(document.readyState==='loading'){
document.addEventListener('DOMContentLoaded',function(){setTimeout(_privacyBootOnce,0);});
}else{
setTimeout(_privacyBootOnce,0);
}
}else{
bindPrivacySettings();
/* 多选栏的"移入隐私系统"入口:主系统侧才有,隐私页不注入 */
_privacyExtendMainSelbar();
}
/* @endregion */