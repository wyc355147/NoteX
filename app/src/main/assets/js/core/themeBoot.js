/*
* @file       js/core/themeBoot.js
* @description 三入口统一的主题引导：首帧着色、明文持久化与回前台同步
* @version     1.0.1
*/
'use strict';
/* @region 主题引导核心 */
/* 设计目标(替代 index.html / privacy.html / lock.html 各自内联的主题脚本):
   1) 单一解析规则:偏好(pref)与生效值(eff)分离存储,
      auto 不再被压平成固定的 dark/light,系统主题变化后各入口都能跟随;
   2) 首帧着色:脚本以普通 <script> 置于 <head> 中,在所有 CSS 之前同步执行,
      浏览器尚未产生任何一帧,因此不存在"先浅后深"的闪烁;
   3) 即时修正:改主题、系统切换、从后台返回(pageshow/visibilitychange)
      都会走同一套修正路径;首帧着色与静默修正禁用过渡避免闪烁,
      用户主动切换与系统主题变化则做平滑过渡(见 paint 的 animate 参数);
   4) 零依赖:只用 localStorage 与 matchMedia,不依赖 storage.js 的加密通道,
      也不依赖任何业务模块的加载顺序。 */
(function(){
var KEY_EFF='yunji.theme';
var KEY_PREF='yunji.theme.pref';
var BG={dark:'#0F110F',light:'#F7F5F0'};
var mq=null;
try{mq=window.matchMedia('(prefers-color-scheme: dark)');}catch(e){mq=null;}
var listeners=[];
/* 系统是否深色:原生优先。
   Android WebView 的 prefers-color-scheme 在部分 ROM、以及 Activity 声明了
   configChanges="uiMode"(系统切换深色时 Activity 不重建)的路径下,
   不会随系统深色实时更新,导致"自动"偏好看起来永远停在浅色。
   原生 resources.configuration.uiMode 恒为系统当前值,且 addJavascriptInterface
   在 loadUrl 之前注入,首帧脚本即可取到,因此作为首选来源;
   matchMedia 保留为浏览器调试环境的兜底。 */
function sysTheme(){
try{
if(typeof webapp==='object'&&webapp!==null&&typeof webapp.night==='function'){
return webapp.night()?'light':'dark';
}
}catch(e){}
return mq&&mq.matches?'dark':'light';
}
function normPref(v){return v==='dark'||v==='light'||v==='auto'?v:null;}
function normEff(v){return v==='dark'||v==='light'?v:null;}
function readRaw(k){try{return localStorage.getItem(k);}catch(e){return null;}}
function writeRaw(k,v){try{localStorage.setItem(k,v);}catch(e){}}
/* 偏好读取优先级:
   1) 明文偏好 yunji.theme.pref(由 commit 写入,能区分 auto 与显式选择);
   2) 旧版本仅写生效值 yunji.theme,退回按生效值判定,
      保证升级后的首帧不会因"偏好未知"而闪回系统主题;
   3) 两者皆无时按 auto 处理(跟随系统)。 */
function prefer(){
var p=normPref(readRaw(KEY_PREF));
if(p)return p;
var e=normEff(readRaw(KEY_EFF));
return e?e:'auto';
}
function resolve(){
var p=prefer();
return p==='auto'?sysTheme():p;
}
function applied(){
return document.documentElement.dataset.theme==='dark'?'dark':'light';
}
/* 着色:只碰根元素与 theme-color 元信息,不依赖任何样式表是否已加载。
   animate=false(首帧、静默修正):挂 theme-booting 冻结过渡,让主题修正
     表现为同一帧内的直接跳变,避免"先浅后深"的可见闪烁;
   animate=true(用户主动切换、系统主题切换):不冻结,由 base.css 里
     <html> 常驻的变量过渡自动完成渐变。 */
function paint(eff,animate){
var d=document.documentElement;
var changed=d.dataset.theme!==eff;
/* 变量过渡常驻在 <html> 上(见 base.css 的 @property 与 html transition):
   换色本身就会平滑。只有"首帧/静默修正"才挂 theme-booting 冻结过渡,
   避免把修正过程演变成可见的渐变、以及"先浅后深"的闪烁。 */
if(changed&&!animate)d.classList.add('theme-booting');
if(animate){
/* 兜底:若上一轮 theme-booting 尚未按预期移除(页面早期 rAF 被推迟等),
   用户切换时先清掉并强制一次样式计算,确保常驻的变量过渡已恢复生效,
   否则残留的 transition:none!important 会把本次切换也变成闪现 */
d.classList.remove('theme-booting');
void d.offsetHeight;
}
d.dataset.theme=eff;
try{d.style.colorScheme=eff;}catch(e){}
var mt=document.getElementById('metaTheme');
if(mt)mt.setAttribute('content',BG[eff]||BG.light);
if(!changed||animate)return;
var knee=function(){try{d.classList.remove('theme-booting');}catch(e){}};
if(typeof requestAnimationFrame==='function'){
requestAnimationFrame(function(){
requestAnimationFrame(knee);
});
}else{
setTimeout(knee,32);
}
/* 动画帧在视图未参与合成时可能不推进,补一道定时器保证过渡
   不会因为该标记而长期失效 */
setTimeout(knee,120);
}
function notify(eff){
for(var i=0;i<listeners.length;i++){
try{listeners[i](eff);}catch(e){}
}
}
/* 权威提交:业务侧(settings.js 的 applyTheme)算出结果后回写,
   同时落盘偏好与生效值,供独立入口(lock.html / privacy.html)首帧直读。
   animate=true 表示由用户主动切换触发,换色走平滑过渡;初始化等静默回写不传 */
function commit(eff,pref,animate){
var e=normEff(eff)||sysTheme();
var p=normPref(pref)||'auto';
paint(e,!!animate);
writeRaw(KEY_EFF,e);
writeRaw(KEY_PREF,p);
return e;
}
/* 静默同步:按当前偏好重算并重绘(无色差时不触发重绘),不广播;
   调用方:应用锁遮罩/隐私门禁在创建前、独立页初始化时 */
function sync(){
var hasPref=!!normPref(readRaw(KEY_PREF));
var hasEff=!!normEff(readRaw(KEY_EFF));
var eff=resolve();
paint(eff);
writeRaw(KEY_EFF,eff);
/* 全新安装(偏好与生效值均不存在)按默认 auto 落盘:
   否则"生效值有、偏好无"会被 prefer 判定为显式选择,
   导致 auto 用户在首帧之后不再跟随系统主题;
   仅在两者都不存在时补写,不会覆盖旧版本遗留的显式选择 */
if(!hasPref&&!hasEff)writeRaw(KEY_PREF,'auto');
return eff;
}
/* 主动校验:仅在生效值确实变化时重绘并广播,
   用于系统主题切换、页面从后台恢复等"外部状态可能已变"的场景;
   外部变化同样按平滑过渡处理,与用户手动切换观感一致 */
function recheck(){
var eff=resolve();
if(eff===applied()){
writeRaw(KEY_EFF,eff);
return eff;
}
paint(eff,true);
writeRaw(KEY_EFF,eff);
notify(eff);
return eff;
}
function onChange(fn){
if(typeof fn==='function')listeners.push(fn);
}
/* 系统主题切换:仅 auto 偏好需要跟随,显式选择不被打扰 */
function onMedia(){
if(prefer()==='auto')recheck();
}
/* 同源页面改写缓存:只做静默重绘,不广播,
   避免业务侧用内存中的旧偏好把另一入口写入的偏好覆盖回去 */
function onStorage(e){
if(e&&e.key&&e.key!==KEY_EFF&&e.key!==KEY_PREF)return;
sync();
}
function onVisible(){
if(document.visibilityState==='visible')recheck();
}
/* BFCache 恢复:部分 WebView 在返回前台时不重跑脚本,
   pageshow(含 persisted)是唯一可靠的重新校验时机 */
function onPageShow(e){
if(e&&e.persisted)recheck();
}
if(mq){
if(mq.addEventListener)mq.addEventListener('change',onMedia);
else if(mq.addListener)mq.addListener(onMedia);
}
window.addEventListener('storage',onStorage);
window.addEventListener('pageshow',onPageShow);
document.addEventListener('visibilitychange',onVisible);
window.ThemeBoot={
prefer:prefer,
sys:sysTheme,
resolve:resolve,
current:applied,
commit:commit,
sync:sync,
recheck:recheck,
onChange:onChange
};
sync();

/* @region 个性化：首帧应用（圆角/过渡速度） */
var PZ_KEY='yunji.personalize';
var PZ_DEF={radius:28,motion:'normal'};
var PZ_MOTION_MAP={instant:{fast:0,base:0,slow:0,xslow:0},fast:{fast:90,base:140,slow:220,xslow:320},normal:{fast:120,base:200,slow:320,xslow:480},slow:{fast:240,base:360,slow:520,xslow:760}};
function pzRead(){try{var o=JSON.parse(readRaw(PZ_KEY)||'{}');return o&&typeof o==='object'?o:{};}catch(e){return {};}}
function pzNum(v,d,min,max){var n=parseFloat(v);if(isNaN(n))n=d;return Math.max(min,Math.min(max,n));}
function applyPersonalize(){
var o=pzRead();
var r=pzNum(o.radius,PZ_DEF.radius,0,30);
var mo=PZ_MOTION_MAP[o.motion]||PZ_MOTION_MAP.normal;
var st=document.documentElement.style;
st.setProperty('--r-xs',Math.round(r*0.5)+'px');
st.setProperty('--r-sm',Math.round(r*0.75)+'px');
st.setProperty('--r-md',Math.round(r)+'px');
st.setProperty('--r-lg',Math.round(r*1.5)+'px');
st.setProperty('--dur-fast',mo.fast+'ms');
st.setProperty('--dur-base',mo.base+'ms');
st.setProperty('--dur-slow',mo.slow+'ms');
st.setProperty('--dur-xslow',mo.xslow+'ms');
}
applyPersonalize();
window.__yunjiPersonalize={apply:applyPersonalize,read:pzRead,defs:PZ_DEF};
/* @endregion */
/* @endregion */
/* @endregion */
/* @endregion */
/* @endregion */
})();
