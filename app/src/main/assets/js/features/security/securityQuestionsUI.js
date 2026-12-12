/*
* @file       js/features/security/securityQuestionsUI.js
* @description 零知识安全问题设置/找回/修改的全屏向导 UI（应用锁与隐私系统共用）
* @version     1.2.3
*/
'use strict';
/* @region 模块说明 */
/* 两套系统(应用锁 main / 隐私 privacy)共用本向导:
    - setup 流程:启用密码或改密码后强制设置 1-5 个安全问题;
    - edit 流程:已设过密码的用户修改安全问题(验证当前密码→新 Q/A,DEK 不变);
    - recover 流程:忘记密码时答对全部问题解锁凭证库,再用新密码重新包装。
    UI 复用 .applock-log 的全屏滑入范式(security.css:90),返回键由本模块自行拦截;
    answer 输入框用文本输入(非 PIN),问题数量 1-5 用 .seg 分段控件。
    凭证的创建/解锁/重设全部委托 SecurityQuestions(ZKCrypto),本模块只管交互与流程。 */
/* @endregion */
/* @region 状态 */
var _sqPanel=null;
var _sqResolve=null;
var _sqState=null;
/* @endregion */
/* @region 面板构建 */
function _sqEnsurePanel(){
if(_sqPanel&&document.getElementById('sqPanel'))return;
var el=document.createElement('div');
el.className='applock-log';
el.id='sqPanel';
el.setAttribute('role','dialog');
el.setAttribute('aria-modal','true');
el.setAttribute('aria-label','安全问题');
el.innerHTML=
'<header class="applock-log-head">'+
'<button class="ibtn ripple" id="sqBack" title="返回" aria-label="返回"><span data-ico="back"></span></button>'+
'<h2 id="sqTitle">设置安全问题</h2>'+
'</header>'+
'<div class="applock-log-body" id="sqBody"></div>';
document.body.appendChild(el);
if(typeof fillIcons==='function')fillIcons(el);
_on($('#sqBack'),'click',function(){_sqClose(null);});
_sqPanel=el;
}
function _sqDoClose(result){
if(!_sqPanel||!_sqPanel.classList.contains('open'))return;
_sqPanel.classList.remove('open');
var r=_sqResolve;
_sqResolve=null;
_sqState=null;
if(r)r(result);
}
function _sqClose(result){
if(!_sqPanel||!_sqPanel.classList.contains('open'))return;
/* 强制模式:设置安全问题这一步不允许中途退出。
   原因很直接——密码已经在前面落盘了,如果没有找回凭证,
   用户一旦忘记密码就永久进不来。留着"跳过"等于把用户往锁死的路上送。
   只有真正设置成功(result===true)才允许关闭。 */
if(_sqState&&_sqState.mandatory&&result!==true){
toast('必须先完成安全问题设置');
return;
}
_sqDoClose(result);
}
/* 不可恢复的失败(例如环境不支持零知识加密)专用:此时重试多少次都不会成功,
   继续把用户关在向导里等于死锁,必须放行并让调用方回滚刚设置的密码 */
function _sqAbort(result){
_sqDoClose(result);
}
function _sqOpen(title){
_sqEnsurePanel();
var t=$('#sqTitle');
if(t)t.textContent=title;
_sqPanel.classList.add('open');
var body=$('#sqBody');
if(body)body.scrollTop=0;
}
/* ESC / 返回键:打开时吞掉,避免穿透到 cascade 的退出应用逻辑。
   强制模式下 ESC 不做任何事(连提示都不弹,避免像"按了能退出"的错觉) */
document.addEventListener('keydown',function(e){
if(!_sqPanel||!_sqPanel.classList.contains('open'))return;
if(e.key==='Escape'){
e.preventDefault();e.stopImmediatePropagation();
if(_sqState&&_sqState.mandatory)return;
_sqClose(null);
}
},true);
/* @endregion */
/* @region 数量选择器（1-5 题）*/
/* 渲染问题数量 .seg：模板里按 st.count 点 is-on；makeSeg 只挂 click、不摆 thumb，
   必须显式 setByValue 把 thumb 移到初始档位，否则 thumb 停在 CSS 默认的 2 段位置
   遮住前 2.5 个按钮（表现为"1/2/3 都亮"，点击后才恢复）。 */
function _sqRenderCount(st){
var seg=$('#sqCountSeg');
if(!seg||typeof makeSeg!=='function')return;
makeSeg(seg,function(v){
st.count=parseInt(v,10)||1;
st.questions=[];
_sqRenderFields();
});
/* 关键：把 thumb 摆到 st.count 对应档位（模板 is-on 与 thumb 同步） */
if(typeof seg.setByValue==='function')seg.setByValue(String(st.count));
}
/* @endregion */
/* @region setup 向导（1-5 题文本输入） */
/* opts: {scope, password, mandatory}  —— password 由调用方在密码设置完成后传入
   mandatory=true 时这一步不可跳过(见 _sqClose):用于"密码已落盘但还没有找回凭证"
   的关键节点,跳过就会在忘记密码时永久锁死。
   返回 Promise<boolean>：true=凭证创建成功 */
function sqSetupWizard(opts){
return new Promise(function(resolve){
_sqResolve=resolve;
_sqState={mode:'setup',scope:opts.scope,password:opts.password,
count:2,questions:[],mandatory:!!opts.mandatory};
_sqOpen('设置安全问题');
_sqSyncMandatoryChrome();
_sqRenderSetup();
});
}
/* 强制模式下隐藏返回按钮,视觉上也不给"可以退出"的暗示 */
function _sqSyncMandatoryChrome(){
var back=$('#sqBack');
if(!back)return;
var m=!!(_sqState&&_sqState.mandatory);
back.style.display=m?'none':'';
}
function _sqRenderSetup(){
var body=$('#sqBody');
if(!body||!_sqState)return;
var st=_sqState;
var html=''+
'<div class="sq-tip">忘记密码时，答对全部安全问题即可解锁并重新设置密码。答案不会保存在本机，仅用于加密保护。</div>'+
'<div class="sq-count"><span>问题数量</span><div class="seg" id="sqCountSeg">'+
'<button data-value="1" class="'+(st.count===1?'is-on':'')+'">1</button>'+
'<button data-value="2" class="'+(st.count===2?'is-on':'')+'">2</button>'+
'<button data-value="3" class="'+(st.count===3?'is-on':'')+'">3</button>'+
'<button data-value="4" class="'+(st.count===4?'is-on':'')+'">4</button>'+
'<button data-value="5" class="'+(st.count===5?'is-on':'')+'">5</button>'+
'<div class="seg-thumb"></div></div></div>'+
'<div id="sqFields"></div>'+
'<button class="btn btn-accent ripple sq-save" id="sqSave">保存并启用</button>';
body.innerHTML=html;
_sqRenderCount(st);
_sqRenderFields();
/* setup 与 edit 共用同一表单模板，按模式分派提交处理 */
_on($('#sqSave'),'click',st.mode==='edit'?_sqSubmitEdit:_sqSubmitSetup);
}
function _sqRenderFields(){
var box=$('#sqFields');
if(!box||!_sqState)return;
var st=_sqState,html='';
for(var i=0;i<st.count;i++){
var q=(st.questions[i]&&st.questions[i].q)||'';
var a=(st.questions[i]&&st.questions[i].a)||'';
html+='<div class="sq-field">'+
'<label class="sq-label">问题 '+(i+1)+'</label>'+
'<input class="dlg-input" id="sqQ'+i+'" placeholder="例如：你母亲的姓名？" value="'+esc(q)+'">'+
'<label class="sq-label">答案</label>'+
'<input class="dlg-input" id="sqA'+i+'" placeholder="输入答案（忘记密码时需要）" value="'+esc(a)+'">'+
'</div>';
}
box.innerHTML=html;
}
/* 收集当前表单的问题与答案；st.questions 同步保存以便切换数量时回填 */
function _sqCollectQA(st){
var Q=[],A=[];
for(var i=0;i<st.count;i++){
var q=$('#sqQ'+i),a=$('#sqA'+i);
var qv=q?q.value.trim():'',av=a?a.value.trim():'';
if(!qv||!av){toast('请完整填写第 '+(i+1)+' 题的问题与答案');return null;}
Q.push(qv);A.push(av);
}
st.questions=Q.map(function(x,i){return {q:x,a:A[i]};});
return {Q:Q,A:A};
}
async function _sqSubmitSetup(){
var st=_sqState;
if(!st)return;
var qa=_sqCollectQA(st);
if(!qa)return;
var btn=$('#sqSave');
if(btn){btn.disabled=true;btn.textContent='保存中…';}
try{
await SecurityQuestions.setup(st.scope,st.password,qa.Q,qa.A);
_sqClose(true);
toast('安全问题已设置');
}catch(e){
var msg=(e&&e.message)||'未知错误';
if(btn){btn.disabled=false;btn.textContent='保存并启用';}
toast((typeof t==='function'?t('设置失败：{msg}',{msg:msg}):('设置失败：'+msg)));
/* 环境不支持/缺少模块这类错误重试无意义:放行并回滚,
   否则强制模式下用户会被永久困在一个不可能成功的界面里 */
if(/不支持|未就绪|丢失/.test(msg))_sqAbort(false);
}
}
/* @endregion */
/* @region edit 向导（修改已设过的安全问题，DEK 不变） */
/* 关键：不能用 setup（会生成新 DEK 导致旧备份解不开），必须 rewrapWithPassword
   保持原 DEK，只重包 wrapped-DEK。需先验证当前密码拿明文。 */
function sqEditWizard(opts){
return new Promise(function(resolve){
_sqResolve=resolve;
_sqState={mode:'edit',scope:opts.scope,password:null,count:2,questions:[]};
_sqOpen('修改安全问题');
_sqRenderEditGate();
});
}
function _sqRenderEditGate(){
var body=$('#sqBody');
if(!body||!_sqState)return;
body.innerHTML='<div class="sq-tip">修改前需验证当前密码。验证通过后设置新的安全问题，原有加密数据不受影响。</div>'+
'<button class="btn btn-accent ripple sq-save" id="sqVerifyPwd">验证当前密码</button>';
_on($('#sqVerifyPwd'),'click',_sqEditVerify);
}
async function _sqEditVerify(){
var st=_sqState;
if(!st)return;
/* 这里必须拿到**明文密码**,因为后面 rewrapWithPassword 要用它解开旧 vault。
   注意不能用 _privacyPromptVerify / _appLockPromptVerify —— 那两个函数只返回
   boolean(内部 return pin!==null / return true),当密码传下去会变成字符串
   "true"/"false" 参与 PBKDF2,必然认证失败;更糟的是取消时返回的是 false 而不是
   null,判空永不成立,于是"点取消也能进到修改页"。直接用 _appLockOpenDialog:
   成功 resolve 明文、取消 resolve null,语义才是对的。 */
if(typeof _appLockOpenDialog!=='function'){toast('解锁模块未就绪');return;}
var pin;
if(st.scope===SecurityQuestions.SCOPE_PRIV){
if(typeof privacyVerifyLocal!=='function'){toast('隐私模块未就绪');return;}
pin=await _appLockOpenDialog({
title:'验证当前隐私密码',
mode:'verify',
verifyFn:function(p){return privacyVerifyLocal(p);}
});
}else{
pin=await _appLockOpenDialog({title:'验证当前密码',mode:'verify'});
}
if(pin===null||pin===undefined||pin===false||pin===''){_sqClose(null);return;}
st.password=pin;
/* 回填已有问题作为默认值，数量取已有问题数（1-5） */
var meta=SecurityQuestions.meta(st.scope);
st.count=Math.max(1,Math.min(5,meta.questions.length||2));
st.questions=meta.questions.map(function(q){return {q:q,a:''};});
_sqRenderSetup();
var save=$('#sqSave');
if(save)save.textContent='保存修改';
}
async function _sqSubmitEdit(){
var st=_sqState;
if(!st||!st.password)return;
var qa=_sqCollectQA(st);
if(!qa)return;
var btn=$('#sqSave');
if(btn){btn.disabled=true;btn.textContent='保存中…';}
try{
await SecurityQuestions.rewrapWithPassword(st.scope,st.password,st.password,qa.Q,qa.A);
_sqClose(true);
toast('安全问题已修改');
}catch(e){
if(btn){btn.disabled=false;btn.textContent='保存修改';}
toast((typeof t==='function'?t('修改失败：{msg}',{msg:(e&&e.message)||(typeof t==='function'?t('未知错误'):'未知错误')}):('修改失败：'+(e&&e.message||'未知错误'))));
}
}
/* @endregion */
/* @region 找回密码向导（答对全部问题 → 解出 DEK → 重设密码） */
/* opts: {scope} —— 返回 Promise<boolean|null>：true=密码已重设，null=取消 */
function sqRecoverWizard(opts){
return new Promise(function(resolve){
_sqResolve=resolve;
_sqState={mode:'recover',scope:opts.scope};
_sqOpen('找回密码');
_sqRenderRecover();
});
}
function _sqRenderRecover(){
var body=$('#sqBody');
if(!body||!_sqState)return;
var st=_sqState;
var meta=SecurityQuestions.meta(st.scope);
if(!meta||!meta.questions||!meta.questions.length){
body.innerHTML='<div class="sq-tip">该空间尚未设置安全问题，无法通过此方式找回密码。</div>'+
'<button class="btn btn-accent ripple sq-save" id="sqRecoverClose">返回</button>';
_on($('#sqRecoverClose'),'click',function(){_sqClose(null);});
return;
}
var html='<div class="sq-tip">请回答下列全部问题。全部答对即可重新设置密码；连续答错会暂时锁定。</div>';
for(var i=0;i<meta.questions.length;i++){
html+='<div class="sq-field">'+
'<label class="sq-label">'+esc(meta.questions[i])+'</label>'+
'<input class="dlg-input" id="sqRA'+i+'" placeholder="输入答案">'+
'</div>';
}
/* 若仍处于上一轮失败的锁定窗口内,进来就是禁用态,避免用户白试一次 */
var lockLeft=0;
try{
if(SecurityQuestions&&typeof SecurityQuestions.answersLockRemain==='function'){
lockLeft=SecurityQuestions.answersLockRemain(st.scope)||0;
}
}catch(e){lockLeft=0;}
html+='<button class="btn btn-accent ripple sq-save" id="sqRecoverBtn"'+(lockLeft>0?' disabled':'')+'>'+
(lockLeft>0?('已锁定 '+Math.ceil(lockLeft/60000)+' 分钟'):'验证并重置密码')+'</button>';
body.innerHTML=html;
_on($('#sqRecoverBtn'),'click',_sqSubmitRecover);
}
async function _sqSubmitRecover(){
var st=_sqState;
if(!st)return;
var meta=SecurityQuestions.meta(st.scope);
var A=[];
for(var i=0;i<meta.questions.length;i++){
var el=$('#sqRA'+i);
A.push(el?el.value:'');
}
/* 用答案解锁一次:主要目的是校验答案并做失败计数/锁定判定,
   顺带把 DEK 缓存进内存(解开后同一把 DEK 会被下面的 rewrap 原样沿用)。
   返回值 DEK 本身在这里用不上,故不接。 */
try{
await SecurityQuestions.unlockWithAnswers(st.scope,A);
}catch(e){
/* 区分三种失败:锁定中 / 答案错 / 其它。
   锁定中不再允许点击,避免用户以为"多点几次就能中" */
if(e&&e.code==='SQ_LOCKED'){
toast((typeof t==='function'?t('尝试次数过多，请 {s} 分钟后再试',{s:Math.ceil((e.remainMs||0)/60000)}):('尝试次数过多，请 '+Math.ceil((e.remainMs||0)/60000)+' 分钟后再试')));
var rb=$('#sqRecoverBtn');
if(rb){rb.disabled=true;rb.textContent='已锁定';}
return;
}
if(e&&e.code==='SQ_WRONG'){
if(e.remainMs>0){
toast((typeof t==='function'?t('答案不正确，已暂时锁定 {n} 分钟',{n:Math.ceil(e.remainMs/60000)}):('答案不正确，已暂时锁定 '+Math.ceil(e.remainMs/60000)+' 分钟')));
var rb2=$('#sqRecoverBtn');
if(rb2){rb2.disabled=true;rb2.textContent='已锁定';}
}else{
toast('答案不正确，请重试');
}
return;
}
toast((typeof t==='function'?t('答案校验失败：{msg}',{msg:(e&&e.message)||(typeof t==='function'?t('未知错误'):'未知错误')}):('答案校验失败：'+((e&&e.message)||'未知错误'))));
return;
}
/* 答案正确：先关掉向导面板，避免全屏遮罩(z-index:270)盖住新密码对话框。
   关闭会 resolve(null)，因此先把 resolve 暂存，改完密码后再用新结果 resolve。 */
var done=_sqResolve;
_sqResolve=null;
if(_sqPanel)_sqPanel.classList.remove('open');
var pin=await _sqAskNewPinOnly(st.scope);
if(pin===null||pin===undefined){if(done)done(null);return;}
/* 预检:加密模块不可用就什么都不改。
   这一步存在的意义是"要么全成、要么全不变",绝不允许出现
   "锁密码已经换成新密码、而凭证库还是旧密码包装"的中间态——
   那种状态下新密码过得了锁页,却解不出零知识凭证库,导出备份等涉密操作会全部失效,
   找回等于白做。 */
if(typeof SecurityQuestions.rewrapWithAnswers!=='function'){
toast('加密模块未就绪，密码未修改');
if(done)done(false);return;
}
try{
var Q=meta.questions.slice();
await SecurityQuestions.rewrapWithAnswers(st.scope,A,pin,Q,A);
}catch(e){
/* 凭证库没换成,就绝不往下改锁密码,保证用户还能再走一次找回 */
toast((typeof t==='function'?t('重置失败，原密码与数据均未变更：{msg}',{msg:(e&&e.message)||(typeof t==='function'?t('未知错误'):'未知错误')}):('重置失败，原密码与数据均未变更：'+(e&&e.message||'未知错误'))));
if(done)done(false);return;
}
/* 至此凭证库已用新密码重新包装,DEK 未变,零知识备份的解锁能力保持不变。
   接下来才同步锁密码——顺序反了凭证库与锁密码就对不上了。 */
var lockOk=false;
try{
if(st.scope===SecurityQuestions.SCOPE_PRIV){
lockOk=(typeof privacySetPin==='function')?(await privacySetPin(pin)):false;
}else{
lockOk=(typeof appLockSetPin==='function')?(await appLockSetPin(pin)):false;
}
}catch(e){lockOk=false;}
/* 会话接力:找回流程结束后会 location.replace 重载页面,内存里的 DEK 随之丢失。
   把新密码按设备密钥封装进 sessionStorage,新页面启动时用它解锁零知识凭证库。
   本地笔记数据已回退到设备密钥、与 DEK 无关,缺这一步只影响会话内涉密操作的免密体验。 */
try{
if(typeof encryptString==='function')sessionStorage.setItem('yunji.sq.pin',encryptString(pin));
}catch(e){}
/* 主系统找回成功兜底:appLockSetPin 成功时已清失败计数/日志,
    这里再兜一次,确保重载后 checkAppLockNotice() 不会把这次主动找回
    误判成「多次试错后侥幸解锁」而弹出安全警示。
    只对主系统做——隐私找回不该抹掉主系统真实存在的失败警示。 */
if(st.scope===SecurityQuestions.SCOPE_MAIN){
try{if(typeof appLockClearFailNotice==='function')appLockClearFailNotice();}catch(e){}
try{if(typeof appLockClearFailLog==='function')appLockClearFailLog();}catch(e){}
}
_sqState=null;
/* 通知只描述发生的事实:密码已重设。不再提“历史数据/数据恢复可用”——
    本地数据已回退到设备密钥,找回不会改变数据可解性,旧文案暗示“数据曾丢失”,
    正是用户反馈的歧义来源。两个空间分别给出对应措辞,与设置项保持一致。 */
if(lockOk){
toast(st.scope===SecurityQuestions.SCOPE_PRIV?'隐私密码已重设':'密码已重设');
}else{
/* 凭证库已用新密码重新包装、但锁密码没写进去(极罕见的写入失败)。
   此刻用户手上只有新密码,而锁页仍认旧密码(他正是因为忘了旧密码才来找回的),
   所以必须给一条能真正执行的自救指引:再走一次「忘记密码」。
   安全问题与 DEK 都没变,再走一次一定能成功,不会丢任何东西。 */
toast('数据已可用新密码打开，但锁屏密码没有同步。请再走一次「忘记密码」完成重设。');
}
if(done)done(true);
}
/* 只取新密码,不落盘。
   _appLockPromptSet / _privacyPromptSet 是"取密码并立即生效"的一体函数,
   在找回场景下不能直接用:它们会在凭证库还没换好之前就把锁密码改掉。
   具体实现复用 appLockSettings.js 的 _appLockAskSetOnly,避免同一段
   "两次输入 + 一致性校验"在三个文件里各写一遍。 */
async function _sqAskNewPinOnly(scope){
if(typeof _appLockAskSetOnly!=='function'){
toast('密码输入模块未就绪');
return null;
}
var isPriv=(scope===SecurityQuestions.SCOPE_PRIV);
return await _appLockAskSetOnly(
isPriv?'设置新隐私密码':'设置新密码',
isPriv?'请再次输入新隐私密码':'请再次输入新密码'
);
}
/* @endregion */
/* @region 导出 */
var SecurityQuestionsUI={
setupWizard:sqSetupWizard,
editWizard:sqEditWizard,
recoverWizard:sqRecoverWizard,
isOpen:function(){return !!(_sqPanel&&_sqPanel.classList.contains('open'));},
close:function(){_sqClose(null);}
};
/* @endregion */
