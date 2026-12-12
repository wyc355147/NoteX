/*
* @file       js/core/i18nBoot.js
* @description 首帧语言引导：在业务脚本之前确定语言，避免先中文后外文闪变
* @version     2.0.0
*/
'use strict';
/* @region 模块说明 */
/* 为什么需要这个极小的前置脚本，而不是等 i18n.js 自己读设置:

   语言的来源有两个，且就绪时间完全不同:
   - settings.language 存在加密的 localStorage 里，要等 storage.js 解密、
     state.js 构造完 settings 才可读(约在 body 中后段)；
   - 系统语言(navigator.language)在任何脚本执行时都可用。

   如果只等 settings，骨架(index.html 里最先注入的侧栏、顶栏、设置面板)
   会在 settings 就绪之前就用中文渲染出来，随后再被整体翻成英文，
   用户看到的是"中文闪一下变英文"。对一个以文字为主的应用，
   这种闪变比慢几十毫秒更刺眼。

   因此这里做两件事，代价是几十字节的明文读取:
   1) 把"语言偏好"单独以明文存一份(yunji.lang)，与 themeBoot 存主题
      偏好完全相同的策略——语言偏好本身不含隐私，明文存储无风险；
   2) 首帧就用它算出生效语言，写进 window.__NOTEX_LANG_EARLY__，
      骨架脚本注入时即可按正确语言渲染。

   最终的权威来源仍是 settings.language(见 js/core/i18n.js 的 initI18n)，
   本模块只是让首帧猜得更准；两者不一致时以 settings 为准并回写明文键。 */
/* @endregion */
/* @region 首帧语言解析 */
(function(){
var KEY='yunji.lang';
/* 与 i18n.js 的 normalizeLang 保持同一套收敛规则:
   未知语言回落到中文基线，避免半中半英的混合态 */
function norm(v){
if(!v||typeof v!=='string')return null;
var t=v.toLowerCase();
if(t==='auto')return 'auto';
/* 繁体必须先判:zh-TW / zh-HK / zh-Hant 都归到 zh-TW,
   否则会被下面的 zh 前缀规则吞成简体。 */
if(t==='zh-tw'||t==='zh-hk'||t==='zh-hant'||t==='zh-hant-tw'||t==='zh-hant-hk')return 'zh-TW';
if(t.indexOf('zh')===0)return 'zh-CN';
if(t.indexOf('en')===0)return 'en';
if(t.indexOf('ja')===0)return 'ja';
if(t.indexOf('ru')===0)return 'ru';
return null;
}
function sysLang(){
try{
var list=navigator&&navigator.languages;
if(list&&list.length){
for(var i=0;i<list.length;i++){
var n=norm(list[i]);
if(n&&n!=='auto')return n;
}
}
var one=norm(navigator&&navigator.language);
if(one&&one!=='auto')return one;
}catch(e){}
return 'zh-CN';
}
var pref=null;
try{pref=norm(localStorage.getItem(KEY));}catch(e){}
var lang=(!pref||pref==='auto')?sysLang():pref;
/* 三个入口共用:index.html / privacy.html / lock.html 都在 head 里同步引入 */
window.__NOTEX_LANG_EARLY__=lang;
/* 同步 <html lang>:决定断词、字体回退与读屏器发音。
    中文界面在英文系统上若不声明，长句换行位置会按英文规则切分。 */
try{document.documentElement.setAttribute('lang',lang);}catch(e){}
})();
/* @endregion */
