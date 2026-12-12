/*
* @file       js/core/i18n.js
* @description 国际化内核：语言解析、短语查表、插值、DOM 批量应用与语言切换
* @version     2.0.0
*/
'use strict';
/* @region 模块说明 */
/* 为什么自建而不引第三方:
   - 应用完全离线运行(assets 内加载,无构建步骤),任何需要打包器或
     运行时 fetch JSON 的方案都会在 file:// 与 WebView 下失效;
   - 需要覆盖的文案量约两千条,但有插值、语言回退与动态重绘需求,
     自己实现不足两百行,依赖一个库反而增加体积与审计面。
   语言包以普通 script 提前注入(window.__NOTEX_LOCALES__),
   本模块只做查表与渲染,不发起任何请求。

   【key 就是中文原文】
   这是一个刻意的取舍,采用与 GNU gettext 相同的 msgid 方案:
   - 源码里写 t('全部笔记'),'全部笔记' 既是 key 也是中文译文;
   - en 语言包只需给出 '全部笔记' → 'All notes';
   - 中文不需要任何语言包,原文即基线,漏译时自动回退到中文;
   - 新增文案的成本为零:直接在源码写中文,想翻译时补一条 en 映射即可。
   代价是改动中文原文会让旧译文失效——但失效的表现是"回退成中文",
   而不是显示 key 或空白,对英文用户是可见但不致命的降级,
   且 scripts/i18n_audit.py 会把未覆盖的短语列出来。

   语言判定顺序(自上而下,先命中先用):
   1. settings.language —— 用户在"设置 → 外观与布局 → 语言"里显式选择;
   2. navigator.language —— 跟随系统;
   3. 基线 zh-CN。
   'auto' 是合法取值,表示"跟随系统",不是缺失值。 */
/* @endregion */
/* @region 语言常量与解析 */
const I18N_BASE='zh-CN';
/* 五种受支持语言:简体中文(基线)、English、日本語、Русский、繁體中文。
   繁体与简体同属 zh 语族,不能只靠 navigator.language 的前缀区分,
   必须用完整 BCP-47 子标签判定(见 normalizeLang / _rawMatches)。 */
const I18N_SUPPORTED=['zh-CN','zh-TW','en','ja','ru'];
/* 设置面板与引导第一步的语言选项显示名:一律用各语言的自称(endonym),
   不随当前界面语言翻译——中文界面里也应显示 "English / 日本語 / Русский",
   否则用户在自己不熟悉的语言界面里找不到要切换的目标语言。
   顺序即引导与设置面板的展示顺序:简体 → 英文 → 日文 → 俄文 → 繁中。 */
const I18N_LOCALE_NAMES={
'zh-CN':'简体中文',
'en':'English',
'ja':'日本語',
'ru':'Русский',
'zh-TW':'繁體中文'
};
/* 运行期生效语言,由 setLanguage 维护;其余模块只读 i18nLang()。
   初值取 i18nBoot.js 的首帧解析结果:骨架在本脚本之后、settings 之前
   就已经渲染完成,若初值是基线中文,骨架会先出中文再被翻成英文。
   settings 就绪后 initI18n 会以它为准再校正一次。 */
let _i18nLang=(function(){
try{
if(typeof window!=='undefined'&&window.__NOTEX_LANG_EARLY__)return normalizeLang(window.__NOTEX_LANG_EARLY__);
}catch(e){}
return I18N_BASE;
})();
/* 把任意 BCP-47 标签收敛到受支持的语言:
   'zh'、'zh-Hans'、'zh-CN'、'zh-Hans-CN' 归到 zh-CN;
   'zh-TW'、'zh-Hant'、'zh-HK'、'zh-MO' 归到 zh-TW(繁体);
   'en*' → en, 'ja'/'ja-JP' → ja, 'ru'/'ru-RU' → ru;
   未知语言回落到基线,避免出现"界面一半中文一半英文"的混合态。
   【繁简判定必须优先于通用 zh 前缀】否则 'zh-TW' 会先被 zh 前缀吃掉。 */
function normalizeLang(tag){
if(!tag||typeof tag!=='string')return I18N_BASE;
var t=tag.toLowerCase().replace(/_/g,'-');
/* 繁体:显式繁体子标签,或 zh-TW/HK/MO 地区 */
if(/^zh-(tw|hk|mo)\b/.test(t)||/^zh-hant\b/.test(t))return 'zh-TW';
if(t.indexOf('zh')===0)return 'zh-CN';
if(t.indexOf('en')===0)return 'en';
if(t.indexOf('ja')===0)return 'ja';
if(t.indexOf('ru')===0)return 'ru';
return I18N_BASE;
}
/* 判断原始标签是否真的落在某个受支持语言族里:
   normalizeLang 对未知语言返回基线,若直接用它过滤,
   偏好链上第一个未知语言就会把整条链截断在中文。
   与 normalizeLang 一一对应:zh* / en* / ja* / ru*。 */
function _rawMatches(raw){
var t=String(raw||'').toLowerCase().replace(/_/g,'-');
return /^(zh|en|ja|ru)\b/.test(t);
}
/* 系统语言:优先 navigator.languages(用户偏好序列),退到 navigator.language;
   两者都可能缺失(部分 WebView 精简实现),此时用基线 */
function systemLang(){
try{
if(navigator&&navigator.languages&&navigator.languages.length){
for(var i=0;i<navigator.languages.length;i++){
if(_rawMatches(navigator.languages[i]))return normalizeLang(navigator.languages[i]);
}
}
if(navigator&&navigator.language&&_rawMatches(navigator.language)){
return normalizeLang(navigator.language);
}
}catch(e){}
return I18N_BASE;
}
/* 当前生效语言 */
function i18nLang(){return _i18nLang;}
/* 供排序/日期格式化使用的 BCP-47 标签:
   显式映射而不是直接交裸语言码,避免个别 WebView 对无地区标签的兼容问题 */
function i18nLocaleTag(){
var m={en:'en-US',ja:'ja-JP',ru:'ru-RU','zh-TW':'zh-Hant-TW'};
return m[_i18nLang]||'zh-CN';
}
/* @endregion */
/* @region 短语查表 */
function _localeTable(lang){
var all=(typeof window!=='undefined'&&window.__NOTEX_LOCALES__)||null;
if(!all)return null;
return all[lang]||null;
}
/* 查表:先整串命中(短语方案的主路径),再按点分路径下钻(给需要分组的
   长文案用,例如 legal.terms.title 这类需要层级组织的条款标题)。
   两者共存不冲突:中文短语里不会出现纯 ASCII 的点分路径。 */
function _lookup(lang,key){
var tbl=_localeTable(lang);
if(!tbl)return undefined;
if(Object.prototype.hasOwnProperty.call(tbl,key)){
var v=tbl[key];
if(typeof v==='string')return v;
}
if(String(key).indexOf('.')<0)return undefined;
var parts=String(key).split('.');
var cur=tbl;
for(var i=0;i<parts.length;i++){
if(cur==null||typeof cur!=='object')return undefined;
cur=cur[parts[i]];
if(cur===undefined)return undefined;
}
return typeof cur==='string'?cur:undefined;
}
/* 插值:{name} 形式替换为 vars.name;
   找不到对应变量时保留原占位符——静默替换成空串会让
   "还剩 {n} 天"变成"还剩  天",比露出占位符更难排查 */
function _interpolate(str,vars){
if(!vars||typeof vars!=='object')return str;
return String(str).replace(/\{(\w+)\}/g,function(m,name){
return Object.prototype.hasOwnProperty.call(vars,name)?String(vars[name]):m;
});
}
/* 取文案:当前语言 → 基线 → 返回 key 本身。
   基线为中文且 key 就是中文,因此"查不到"等价于"显示中文原文",
   这正是渐进迁移想要的降级行为。
   英文模式下若整句仍是中文,说明该短语还没进 en 语言包,
   scripts/i18n_audit.py 会把它统计出来。 */
function t(key,vars){
if(key==null)return '';
var s=_lookup(_i18nLang,key);
if(s===undefined&&_i18nLang!==I18N_BASE)s=_lookup(I18N_BASE,key);
if(s===undefined)return _interpolate(String(key),vars);
return _interpolate(s,vars);
}
/* 带默认值的取文案:key 缺失时用 fallback。
   用于"文案由运行时数据拼成"的场景(例如"共 12 篇"),
   这类字符串不适合做 key,直接给 fallback 更清楚。 */
function tOr(key,fallback,vars){
var s=_lookup(_i18nLang,key);
if(s===undefined&&_i18nLang!==I18N_BASE)s=_lookup(I18N_BASE,key);
if(s===undefined)return _interpolate(fallback==null?String(key):String(fallback),vars);
return _interpolate(s,vars);
}
/* 是否有译文:供"未翻译则隐藏该入口"这类场景使用(例如英文版法律文档缺页) */
function hasTranslation(key){
return _lookup(_i18nLang,key)!==undefined;
}
/* @endregion */
/* @region DOM 批量应用 */
/* 声明式文案挂载:静态骨架里的固定文案统一由 data-i18n 标注,
   语言切换时只需重跑 applyI18n 一次,不必逐个模块重绘。
   支持五种载体:
   - data-i18n             → textContent
   - data-i18n-html        → innerHTML(仅用于含 <b>/<i> 等内联标签的文案)
   - data-i18n-title       → title 属性
   - data-i18n-placeholder → placeholder 属性
   - data-i18n-aria        → aria-label 属性
   另支持 data-i18n-vars='{"n":3}' 传入插值变量(JSON,解析失败则忽略)。
   【只写有译文的节点】当前语言下查不到译文时保留元素原有内容,
   不写回 key——否则英文模式会把整片界面刷成一串中文 key 拼接的乱码,
   比留着中文原文更难用。 */
function _i18nVars(el){
var raw=el.getAttribute('data-i18n-vars');
if(!raw)return null;
try{return JSON.parse(raw);}catch(e){return null;}
}
function _applyOne(el,attr,write){
var k=el.getAttribute(attr);
if(!k)return;
var vars=_i18nVars(el);
var s;
if(_i18nLang===I18N_BASE){
/* 基线语言的原文就是 key 本身(msgid 方案),必须直接写回中文:
   中文没有 zh-CN 语言包,若走查表会查不到而 return,
   从英文切回中文时这些 data-i18n 节点就会停留在英文——这正是
   引导第 1 步"切回简体无法恢复"的根因。 */
s=k;
}else{
s=_lookup(_i18nLang,k);
if(s===undefined)s=_lookup(I18N_BASE,k);
if(s===undefined)return;
}
write(_interpolate(s,vars));
}
function applyI18n(root){
var scope=root||document;
if(!scope||typeof scope.querySelectorAll!=='function')return;
var nodes=scope.querySelectorAll('[data-i18n],[data-i18n-html],[data-i18n-title],[data-i18n-placeholder],[data-i18n-aria]');
for(var i=0;i<nodes.length;i++){
var el=nodes[i];
_applyOne(el,'data-i18n',function(v){el.textContent=v;});
_applyOne(el,'data-i18n-html',function(v){el.innerHTML=v;});
_applyOne(el,'data-i18n-title',function(v){el.title=v;});
_applyOne(el,'data-i18n-placeholder',function(v){el.placeholder=v;});
_applyOne(el,'data-i18n-aria',function(v){el.setAttribute('aria-label',v);});
}
/* 同步 <html lang>:影响系统级断词、字体回退与读屏器发音;
   不一致时中文界面在英文系统上会按英文断词,长句换行位置明显不对 */
try{document.documentElement.setAttribute('lang',_i18nLang);}catch(e){}
}
/* @endregion */
/* @region 语言切换 */
/* 切换语言只做三件事:更新生效语言、重刷声明式文案、通知需要重绘的动态模块。
   不重载页面——重载会丢掉未保存的编辑器内容与滚动位置。
   动态模块(侧栏计数、设置面板、已渲染列表)通过 onLanguageChange 注册回调,
   由各模块自己决定重绘粒度。 */
const _i18nListeners=[];
function onLanguageChange(fn){
if(typeof fn==='function')_i18nListeners.push(fn);
}
function setLanguage(lang,persist){
var next=lang==='auto'?systemLang():normalizeLang(lang);
var changed=next!==_i18nLang;
_i18nLang=next;
applyI18n(document);
/* 存量文案由 i18nDom 负责:它必须"先还原中文原文、再按新语言重译",
   否则从英文切回中文时,英文文本在中文表里查不到,界面会残留英文。
   relocalizeAll 就是这两步的封装(见 js/core/i18nDom.js)。 */
if(typeof relocalizeAll==='function'){try{relocalizeAll();}catch(e){}}
else if(typeof localizeSubtree==='function'){try{localizeSubtree(document.body);}catch(e){}}
if(changed){
for(var i=0;i<_i18nListeners.length;i++){
try{_i18nListeners[i](next);}catch(e){}
}
}
if(persist!==false){
try{
if(typeof settings==='object'&&settings){
settings.language=lang;
if(typeof saveSettings==='function')saveSettings();
}
}catch(e){}
/* 同步明文偏好:settings 走加密通道,首帧脚本(i18nBoot.js)读不了,
   因此这里额外写一份明文 yunji.lang,让下次启动的首帧就能选对语言。
   语言偏好本身不含隐私,与 themeBoot 的明文主题偏好同一策略。 */
try{localStorage.setItem('yunji.lang',String(lang));}catch(e){}
}
return next;
}
/* 启动期初始化:从 settings 读取偏好并落地;
   settings 尚未就绪时(极早期调用)按跟随系统处理,后续 bootApp 会再调一次 */
function initI18n(){
var pref=null;
/* settings 就绪后以它为准(用户显式选择是权威来源);
   但骨架渲染发生在 settings 之前,那时只有 i18nBoot.js 的首帧解析结果,
   因此这里按"settings → 首帧解析 → 跟随系统"的顺序取,保证前后一致,
   不会出现"首帧英文、随后又被翻回中文"的抖动 */
try{if(typeof settings==='object'&&settings&&typeof settings.language==='string')pref=settings.language;}catch(e){}
if(!pref){
try{if(typeof window!=='undefined'&&window.__NOTEX_LANG_EARLY__)pref=window.__NOTEX_LANG_EARLY__;}catch(e){}
}
if(!pref)pref='auto';
_i18nLang=(pref==='auto')?systemLang():normalizeLang(pref);
/* 首帧解析结果与最终语言不一致(例如用户改过系统语言),
   回写明文键,让下次启动首帧也正确 */
try{localStorage.setItem('yunji.lang',_i18nLang);}catch(e){}
applyI18n(document);
return _i18nLang;
}
/* @endregion */
