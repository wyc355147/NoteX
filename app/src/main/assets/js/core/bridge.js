/*
* @file       js/core/bridge.js
* @description 原生桥接：边到边、系统栏、系统通知、分享与返回
* @version     1.6.0
*/
'use strict';
/* @region 原生环境探测与系统栏桥 */
const hasWebapp=typeof window.webapp==='object'&&window.webapp!==null;
/* 禁用分支严格保持原始验证过的实现:Java 层仅允许引用 webview 对象;
所有 catch 使用 Throwable 级别,确保 Error 类故障被吞掉降级而非冒泡终止宿主应用 */
const JAVA_BARS=`import android.view.View;
import android.view.WindowManager;
import android.graphics.Color;
import android.os.Build;
import android.animation.ValueAnimator;
import android.animation.ArgbEvaluator;
import android.view.animation.DecelerateInterpolator;
boolean _yjEnable=true;
boolean _yjDark=false;
String _yjBg="#F7F5F0";
boolean _yjGesture=false;
int _yjFrom=0;
int _yjTo=0;
android.view.Window _yjWin=null;
void yunjiEdgeToEdge(boolean enable,boolean dark,String bg,boolean gesture){
_yjEnable=enable;_yjDark=dark;_yjBg=bg;_yjGesture=gesture;
webview.post(new Runnable(){
public void run(){_yjApply();}
});
}
void _yjApply(){
try{
android.content.Context ctx=webview.getContext();
while(ctx instanceof android.content.ContextWrapper&&!(ctx instanceof android.app.Activity)){ctx=((android.content.ContextWrapper)ctx).getBaseContext();}
if(!(ctx instanceof android.app.Activity))return;
android.view.Window w=((android.app.Activity)ctx).getWindow();
_yjWin=w;
int sdk=Build.VERSION.SDK_INT;
int vis=w.getDecorView().getSystemUiVisibility();
vis=vis&~View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN;
vis=vis&~View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION;
vis=vis&~View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
vis=vis&~View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
if(_yjEnable){
webview.setFitsSystemWindows(false);
vis=vis|View.SYSTEM_UI_FLAG_LAYOUT_STABLE|View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN|View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION;
}else{
webview.setFitsSystemWindows(true);
}
if(!_yjDark&&sdk>=23)vis=vis|View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
if(!_yjDark&&sdk>=26)vis=vis|View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
w.getDecorView().setSystemUiVisibility(vis);
_yjFrom=w.getStatusBarColor();
_yjTo=_yjEnable?Color.TRANSPARENT:Color.parseColor(_yjBg);
_yjAnimate();
webview.setOverScrollMode(View.OVER_SCROLL_NEVER);
_yjPushInsets();
}catch(Throwable e){}
}
void _yjAnimate(){
try{
if(_yjFrom==_yjTo)return;
ValueAnimator anim=ValueAnimator.ofObject(new ArgbEvaluator(),Integer.valueOf(_yjFrom),Integer.valueOf(_yjTo));
anim.setDuration(240);
anim.setInterpolator(new DecelerateInterpolator());
anim.addUpdateListener(new ValueAnimator.AnimatorUpdateListener(){
public void onAnimationUpdate(ValueAnimator a){
int c=((Integer)a.getAnimatedValue()).intValue();
if(_yjWin!=null){_yjWin.setStatusBarColor(c);_yjWin.setNavigationBarColor(c);}
}
});
anim.start();
}catch(Throwable e){
if(_yjWin!=null){_yjWin.setStatusBarColor(_yjTo);_yjWin.setNavigationBarColor(_yjTo);}
}
}
void _yjPushInsets(){
try{
android.content.Context c=webview.getContext();
int top=0,nav=0;
int tid=c.getResources().getIdentifier("status_bar_height","dimen","android");
if(tid>0)top=c.getResources().getDimensionPixelSize(tid);
int nid=c.getResources().getIdentifier("navigation_bar_height","dimen","android");
if(nid>0)nav=c.getResources().getDimensionPixelSize(nid);
int bot=(_yjEnable&&!_yjGesture)?nav:0;
webview.evaluateJavascript("window.__yunjiInsets&&window.__yunjiInsets("+top+","+bot+","+(_yjEnable?"true":"false")+");",null);
}catch(Throwable e){}
}
`;
/* @endregion */
/* @region 边到边状态与同步 */
let _barsDark=false,_barsBgColor='#F7F5F0';
let _satPx=0,_sabPx=0,_edgeOn=true;
/* 导航模式由用户手动选择:gesture=全面屏手势,three=三键导航 */
let _navMode='gesture';
/* Java 方法驻留标记:首次全量下发 JAVA_BARS 完成驻留后置位,
此后补发仅触发已驻留的 yunjiEdgeToEdge,避免梯度补发重复全量重编译 */
let _barsJavaLoaded=false;
/* 启动锁:全屏遮罩层(启动页/引导页)展示期间禁止变更 WebView 布局,
仅同步状态栏颜色,从根源消除边到边切换导致视口变化引发的图标抖动;
待遮罩层移除后由 unlockSplash 解锁,再应用真正的边到边 */
let _splashLock=true;
/* 输入态状态栏配色:取消边到边后状态栏转为不透明,
此变量暂存当前输入所在页面的背景色,令状态栏贴合当前页面而非主页固定色;
退出输入态恢复边到边后置空,避免残留干扰后续主题色 */
let _inputBarsColor=null;
window.__yunjiInsets=function(top,bottom,edge){
_satPx=top||0;_sabPx=bottom||0;_edgeOn=!!edge;
_syncInsetsCss();
};
/* 注册完回调后主动向原生补要一次真实 insets:
原生 apply() 的首次推送可能早于本脚本执行,被 "window.__yunjiInsets&&"
短路丢弃,会让 --sat 恒为 0px,顶部内容贴到状态栏下方。 */
if(hasWebapp&&typeof webapp.requestInsets==='function'){
try{webapp.requestInsets();}catch(e){}
}
/* 设置导航模式并同步CSS变量与原生层 */
function setNavMode(mode){
_navMode=mode==='three'?'three':'gesture';
document.documentElement.dataset.nav=_navMode;
_syncInsetsCss();
}
function _syncInsetsCss(){
const dpr=window.devicePixelRatio||1;
const r=document.documentElement.style;
if(hasWebapp){
r.setProperty('--sat',_edgeOn?(_satPx/dpr+'px'):'0px');
r.setProperty('--sab',(_edgeOn&&_navMode==='three')?(_sabPx/dpr+'px'):'0px');
}else{
r.removeProperty('--sat');
r.removeProperty('--sab');
}
}
/* 锁定阶段仅同步状态栏颜色:不变更 WebView 布局,
使不透明状态栏与遮罩层背景一致,规避解锁前后的色差闪烁 */
function _syncBarsColorOnly(){
/* typeof webapp.xxx 在 webapp 未注入时会抛 ReferenceError
   (typeof 只对裸标识符免疫),故必须先判存在 */
if(typeof webapp!=='undefined'&&webapp&&typeof webapp.color==='function'){
try{webapp.color(_barsBgColor);}catch(e){}
}
}
/* 真正应用边到边并附带梯度补发,覆盖宿主窗口稳定时机差异 */
function _applyBarsWithRetry(){
_applyBars(true);
[300,800,1500,2400,3600].forEach(function(ms){setTimeout(function(){_applyBars(true);},ms);});
}
/* 方法驻留调用:首次全量下发并置位标记,后续仅触发驻留方法;
驻留调用异常时全量重发兜底,确保方法重新驻留并执行。
取消边到边时若已暂存输入页背景色则优先采用,否则回退主题背景色,
杜绝输入态状态栏沿用主页固定色造成的页面割裂 */
function _applyBars(enable){
if(typeof webapp!=='undefined'&&webapp&&typeof webapp.runJava==='function'){
const gesture=_navMode==='gesture';
const bg=(!enable&&_inputBarsColor)?_inputBarsColor:_barsBgColor;
const call='yunjiEdgeToEdge('+(enable?'true':'false')+','+(_barsDark?'true':'false')+',"'+bg+'",'+(gesture?'true':'false')+');';
try{
if(_barsJavaLoaded){webapp.runJava(call);}
else{webapp.runJava(JAVA_BARS+call);_barsJavaLoaded=true;}
}catch(e){
try{webapp.runJava(JAVA_BARS+call);_barsJavaLoaded=true;}catch(_){}
}
}
_edgeOn=!!enable;
_syncInsetsCss();
}
/* 解锁:遮罩层移除后应用真正的边到边;幂等设计杜绝重复触发 */
function _unlockSplash(){
if(!_splashLock)return;
_splashLock=false;
_applyBarsWithRetry();
}
/* 兜底解锁:仅在非引导流程且启动页已进入退场或已移除时触发,
避免抢占仍在展示的启动页造成抖动;作为 exitSplash 异常时的最终保险 */
setTimeout(function(){
if(typeof window.__yunjiOnboarding!=='undefined'&&window.__yunjiOnboarding)return;
var sp=document.getElementById('splash');
if(sp&&!sp.classList.contains('splash-exit'))return;
_unlockSplash();
},6000);
/* 加载即同步状态栏色至当前主题:锁定阶段边到边未生效、状态栏不透明,
颜色对齐可消除解锁前状态栏与遮罩层背景的色差闪烁 */
(function(){
if(!hasWebapp||typeof webapp.color!=='function')return;
try{
var dark=document.documentElement.dataset.theme==='dark';
_barsDark=dark;
_barsBgColor=dark?'#0F110F':'#F7F5F0';
webapp.color(_barsBgColor);
}catch(e){}
})();
/* 回到前台自愈:冷启动竞态或宿主中途重置系统栏后,
用户切回应用即补发一次边到边,无需手动操作即可恢复;
仅在应处于边到边(_edgeOn)、非引导期且已解锁时触发;
输入态 _edgeOn 为 false 时不触发,避免干扰键盘避让 */
document.addEventListener('visibilitychange',function(){
if(document.visibilityState!=='visible')return;
if(!hasWebapp)return;
if(typeof window.__yunjiOnboarding!=='undefined'&&window.__yunjiOnboarding)return;
if(_splashLock)return;
if(!_edgeOn)return;
_applyBars(true);
});
/* @endregion */
/* @region 原生能力封装 */
const native={
share(text){
if(hasWebapp&&typeof webapp.share==='function'){
try{webapp.share(text);return true;}catch(e){return false;}
}
return false;
},
bindBack(){
if(hasWebapp&&typeof webapp.revert==='function'){
try{webapp.revert('window.nativeBack&&window.nativeBack()');}catch(e){}
}
},
exit(){
if(hasWebapp&&typeof webapp.secede==='function'){
try{webapp.secede();}catch(e){}
}
},
versionName(){
if(hasWebapp&&typeof webapp.getpage==='function'){
try{const v=webapp.getpage();if(v)return String(v);}catch(e){}
}
return '';
},
versionCode(){
if(hasWebapp&&typeof webapp.getcode==='function'){
try{const v=webapp.getcode();if(v)return String(v);}catch(e){}
}
return '';
},
barsTransparent(dark,bgColor){
if(!hasWebapp)return;
_barsDark=!!dark;
if(bgColor)_barsBgColor=bgColor;
/* 锁定阶段:仅同步状态栏颜色,不变更 WebView 布局,
避免边到边切换引起视口变化导致启动页图标抖动 */
if(_splashLock){_syncBarsColorOnly();return;}
_applyBarsWithRetry();
},
setEdgeToEdge(enable){
if(!hasWebapp)return;
/* 边到边常驻:忽略"取消边到边"的请求。
   输入框聚焦时原先会调 setEdgeToEdge(false)，原生把 decorFits 切回 true，
   这本身就是一次布局重排；紧接着系统又为键盘缩小窗口，两次重排不同步，
   表现为"抖一下"。同时状态栏被填成不透明色，顶部失去沉浸。
   现在窗口恒为边到边，键盘避让交给系统 resize + Chromium visualViewport，
   --sat/--sab 始终按真实系统栏高度生效。 */
if(_edgeOn)return;
_applyBars(true);
},
/* 对外解锁入口:由 app.js / onboarding.js 在遮罩层移除后调用 */
unlockSplash(){
if(!hasWebapp)return;
_unlockSplash();
},
/* 输入态状态栏配色入口:由 ime.js 于聚焦输入时写入当前页面背景色;
常规流程中本方法先于 setEdgeToEdge(false) 调用,此时边到边仍开启不会触发重编译;
仅当已处于输入态(边到边已取消)时立即重应用以刷新状态栏颜色 */
setInputBarsColor(color){
if(!hasWebapp)return;
_inputBarsColor=color||null;
if(!_edgeOn)_applyBars(false);
},
/* 系统通知:存在原生通道时优先使用,失败返回 false 由调用方降级回应用内提示。
通知 ID 固定,重复触发覆盖同一条,不在通知栏堆积;
clickJs 是点击通知时在页面内执行的脚本,用于回到对应动作 */
canNotify(){
return !!(hasWebapp&&typeof webapp.notify==='function');
},
notify(id,title,text,clickJs){
if(!hasWebapp||typeof webapp.notify!=='function')return false;
try{webapp.notify(Number(id)||0,String(title||''),String(text||''),String(clickJs||''));return true;}catch(e){return false;}
},
removeNotify(id){
if(!hasWebapp||typeof webapp.remove!=='function')return false;
try{webapp.remove(Number(id)||0);return true;}catch(e){return false;}
}
};
/* @endregion */
/* @region 返回键桥接 */
/* 双击返回退出:默认启用;首次返回提示,2 秒内再次返回则退出应用;
   关闭该设置或当前无可关闭层级时按原逻辑直接退出;
   关闭浮层时重置计时,确保"关闭浮层→退出尝试"两步语义清晰,
   不会因旧时间戳造成意外立即退出;
   settings 通过 typeof 防御:本文件加载早于 state.js,
   若未来某次改动将 settings 读取提前至文件顶层,防御可避免崩坏 */
let _backExitTs=0;
const _BACK_EXIT_GAP=2000;
function _doExit(){
if(hasWebapp&&typeof webapp.secede==='function'){
try{webapp.secede();}catch(e){}
}
}
window.nativeBack=function(){
if(cascadeClose()){_backExitTs=0;return;}
/* 引导流程进行中:吞掉返回键并给出轻提示;
   引导页是应用初始化必经阶段,用户误按返回键不应导致应用退出,
   亦不应完全无反馈(静默吞掉会让用户困惑"为何无响应");
   toast 的 z-index 已提升至 2600(overlay.css),
   高于引导页 z-index 2000,确保提示可见;
   步骤2→步骤1的回退已由 cascadeClose 内的 obStepBack 处理,
   此处的拦截专门覆盖"步骤1或撤回协议场景下的多余返回键",
   保证用户在完成引导前绝不因误触而丢失应用状态 */
if(window.__yunjiOnboarding){
if(typeof toast==='function')toast('请先完成初始设置');
return;
}
var dbl=(typeof settings!=='undefined'&&settings)?settings.doubleBack:true;
if(dbl!==false){
var now=Date.now();
if(now-_backExitTs<_BACK_EXIT_GAP){
_backExitTs=0;
if(typeof dismissToast==='function')dismissToast();
_doExit();
return;
}
_backExitTs=now;
if(typeof toast==='function')toast('再按一次退出应用');
return;
}
_doExit();
};
/* @endregion */