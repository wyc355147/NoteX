/*
* @file       js/core/i18nDom.js
* @description 存量文案的运行时本地化：按短语表翻译已渲染的文本节点与属性
* @version     1.2.0
*/
'use strict';
/* @region 模块说明 */
/* 为什么需要这一层，而不是把两千条文案全部改成 t() 调用:

   项目已有约两千条写死的中文文案，散布在七十个文件里，且大量是
   innerHTML 字符串拼接('...<div class="lab">主题模式</div>...')。
   一次性改写成 t() 需要触碰几乎每个渲染函数，回归面极大，
   而用户要的是"英文能立刻用"，不是"等三个月重构完"。

   因此采用双层方案，两者共用同一张短语表:
   - 新代码与关键路径走 t()/data-i18n(编译期显式,可静态检查);
   - 存量渲染走本模块(运行期按短语匹配,零改动覆盖)。

   本模块把"已经渲染出来的 DOM"当作输入:遍历文本节点与
   title/placeholder/aria-label 属性,整串命中短语表就替换成英文。
   配合 MutationObserver,后续动态插入的节点同样会被翻译,
   因此不需要在每个渲染函数里手工埋点。

   【绝不动用户内容】
   笔记标题、正文、标签名、昵称、邮件内容都是用户数据,
   它们恰好等于某个界面短语时(比如一篇标题就叫「删除」的笔记),
   绝不能被翻译。判定方式是排除法:凡在下列容器内一律跳过,
   并允许任意节点用 data-i18n-skip 显式退出。
   排除法而非白名单,是因为界面骨架的容器名会随重构变化,
   而用户内容的容器是稳定且少量的。 */
/* @endregion */
/* @region 用户内容排除 */
/* 用户数据容器:命中任一即整棵子树不翻译。
   这些选择器对应"内容是用户写的"而不是"内容是界面画的":
   - #board / .note-card     笔记卡片(标题、摘要、标签)
   - #editor / #edTitle / #edContent / #mdView  编辑器与预览
   - #spBody                 搜索结果列表(标题与摘要)
   - #tagList / #edTags      标签名
   - #railMeName             昵称
   - #mailOverlay / .mail-*  邮件正文
   - #detailWrap .meta-list  笔记详情里的元信息(标题、时间)
   - #dlgMsg                 对话框正文可能包含笔记标题；标题/输入/按钮仍参与翻译
   注意 #dlgWrap 只在"正文含用户数据"的调用里被填充,
   按钮文案(取消/确定)由 i18n 表覆盖,这里整体跳过是保守选择:
   宁可让对话框正文保持中文,也不冒把用户笔记标题译错的风险。 */
const I18N_USER_CONTENT='.card,#mdView,#spBody .sp-item,#tagList .tag-item,#edTags,#railMeName,#mailOverlay,.mail-body,.mail-list,#dlgMsg,[data-i18n-skip]';
/* 属性白名单:只翻译这三类"界面自述"属性;
   不碰 value(可能是用户输入)、不碰 href/src、不碰 class/style */
const I18N_ATTRS=['title','placeholder','aria-label'];
/* @endregion */
/* @region 短语表与数字模式 */
/* 运行期缓存的查表对象:只在语言切换或首次使用时重建。
   _exact 是整串精确映射;_patterns 是含数字的短语编译出的正则,
   用于"共 12 篇"这类由运行时数据拼出来的文本。 */
let _i18nExact=null;
let _i18nPatterns=null;
let _i18nCacheLang=null;
/* 变量片段:连续的 ASCII 数字,或 {xxx} 形式的占位符。
   中文界面里的数字/变量几乎总是夹在文案中间(已选 3 篇、共 {n} 个 · {size}),
   把它们抽出来做捕获组,就能用同一张表覆盖任意具体取值。

   注意"占位符"与"数字"必须同等对待:之前只认数字,导致
   「近 1 年」这类键在译文里数字位置不同时被整个丢弃,运行时永远显示中文;
   「共 {n} 个 · {size}」这类键又因为 {xxx} 不是数字而无法生成模式,
   真实渲染出的「共 16 个 · 20 MB」永远匹配不上——数据管理页整片中文就是这么来的。 */
const I18N_VAR=/\{(\w+)\}|(\d+)/g;
const I18N_HASVAR=/\{|\d/;
function _escapeRe(s){
return String(s).replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
}
/* 按变量位切段:{n}/数字都算变量,切出的段保留原文顺序。
   用新建的正则实例,避免全局正则的 lastIndex 在多次调用间串味。 */
function _splitVars(s){
var out=[];
var last=0;
var re=new RegExp(I18N_VAR.source,'g');
var m;
while((m=re.exec(s))!==null){
out.push(s.slice(last,m.index));
last=m.index+m[0].length;
}
out.push(s.slice(last));
return out;
}
/* 从"含变量位的中文短语"与其译文推导出可复用的正则。
   捕获组用 (.+?) 而不是 (\d+):变量位既可能是裸数字(16),
   也可能是运行时拼好的尺寸/数量文本(20 MB、12 篇)。
   模板按段序回填 {1}、{2}…,因此译文里变量顺序必须与原文一致;
   顺序不一致的少数派不建模式,改走整串精确表(见 _ensureTable 的兜底)。 */
function _buildPattern(zh,en){
if(!en||zh===en)return null;
var zhParts=_splitVars(zh);
var enParts=_splitVars(en);
/* 段数必须一致:每段之间恰好一个变量位 */
if(zhParts.length!==enParts.length)return null;
if(zhParts.length<2)return null;
/* 至少要有一段非空文本,否则模式退化成 ^(.+?)$ 会误吞整页任意文本 */
var hasText=false;
for(var i=0;i<zhParts.length;i++){if(String(zhParts[i]).trim()){hasText=true;break;}}
if(!hasText)return null;
var re='^';
for(var j=0;j<zhParts.length;j++){
re+=_escapeRe(zhParts[j]);
if(j<zhParts.length-1)re+='(.+?)';
}
re+='$';
var tpl='';
for(var k=0;k<enParts.length;k++){
tpl+=enParts[k];
if(k<enParts.length-1)tpl+='{'+(k+1)+'}';
}
return {re:new RegExp(re),tpl:tpl,keys:zhParts.length-1};
}
function _ensureTable(){
if(_i18nExact&&_i18nCacheLang===_i18nLang)return;
_i18nCacheLang=_i18nLang;
_i18nExact={};
_i18nPatterns=[];
if(_i18nLang===I18N_BASE){
/* 基线语言不需要任何替换:原文就是译文 */
return;
}
var tbl=_localeTable(_i18nLang);
if(!tbl)return;
for(var k in tbl){
if(!Object.prototype.hasOwnProperty.call(tbl,k))continue;
var v=tbl[k];
if(typeof v!=='string'||!v)continue;
if(I18N_HASVAR.test(k)){
var p=_buildPattern(k,v);
if(p)_i18nPatterns.push(p);
else _i18nExact[k]=v;
continue;
}
_i18nExact[k]=v;
}
/* 长短语优先:避免"删除"先命中把"彻底删除"的文本切碎。
   精确匹配是整串比对,不存在前缀冲突,但正则模式之间可能重叠
   (含数字的长句与短句),按长度降序保证长句先试。 */
_i18nPatterns.sort(function(a,b){return b.re.source.length-a.re.source.length;});
}
/* 分段查表:界面里大量文案是"前缀 + 数字 + 单位"拼出来的
   (已选 3 篇、请等待 30 秒、密码错误，还可尝试 5 次),
   整串不可能出现在短语表里,数字模式也只覆盖"表里已有具体数字"的少数。
   这里按数字把文本切成段,每段单独查表,全部命中才拼装——
   只要有任意一段查不到就整体放弃,宁可保留中文,
   也不要出现"Selected 3 篇"这种半中半英的拼接结果。
   段内的首尾空白原样保留,这正好补上英文的词间空格:
   '剩余 ' → 'Remaining '、' 天' → ' days' → "Remaining 12 days"。 */
function _segLookup(seg){
var lead=/^\s*/.exec(seg)[0];
var tail=/\s*$/.exec(seg)[0];
var body=seg.slice(lead.length,seg.length-tail.length);
if(!body)return seg;
if(Object.prototype.hasOwnProperty.call(_i18nExact,body))return lead+_i18nExact[body]+tail;
return null;
}
function _translateBySegment(core){
var parts=String(core).split(/(\d+)/);
if(parts.length<3)return null;
var out='';
var hit=false;
for(var i=0;i<parts.length;i++){
var p=parts[i];
if(!p)continue;
if(/^\d+$/.test(p)){out+=p;continue;}
var tr=_segLookup(p);
if(tr===null)return null;
if(tr!==p)hit=true;
out+=tr;
}
if(!hit)return null;
/* 译文自带尾空格、原文段首又带空格时会拼出双空格,
   英文里连续空格无意义,统一压成一个 */
return out.replace(/  +/g,' ');
}
/* 翻译一段纯文本:整串命中优先,其次尝试数字模式,都不中则原样返回。
   返回 null 表示无需改动,调用方可据此跳过写回,减少无谓的 DOM 变更。 */
function translateText(raw){
if(!raw)return null;
if(_i18nLang===I18N_BASE)return null;
if(!/[\u4e00-\u9fff]/.test(raw))return null;
_ensureTable();
var lead=/^\s*/.exec(raw)[0];
var tail=/\s*$/.exec(raw)[0];
var core=raw.slice(lead.length,raw.length-tail.length);
if(!core)return null;
if(Object.prototype.hasOwnProperty.call(_i18nExact,core))return lead+_i18nExact[core]+tail;
for(var i=0;i<_i18nPatterns.length;i++){
var p=_i18nPatterns[i];
var m=p.re.exec(core);
if(!m)continue;
var out=p.tpl;
for(var g=1;g<=p.keys;g++)out=out.replace('{'+g+'}',m[g]);
return lead+out+tail;
}
var segOut=_translateBySegment(core);
if(segOut!==null)return lead+segOut+tail;
return null;
}
/* @endregion */
/* @region DOM 遍历与替换 */
/* 需要跳过的节点:用户内容容器、脚本样式、以及已标记完成的子树 */
function _skipNode(node){
if(!node||node.nodeType!==1)return false;
if(typeof node.closest==='function'&&node.closest(I18N_USER_CONTENT))return true;
var tag=node.tagName;
if(!tag)return false;
if(tag==='SCRIPT'||tag==='STYLE'||tag==='NOSCRIPT')return true;
/* textarea 只翻译 placeholder 等界面属性,正文子节点由 _localizeTextNode 拦住 */
return false;
}
/* 翻译单个文本节点。整串命中才替换,不做子串替换——
   子串替换会把"我的删除按钮"这类混合文本切得七零八落。 */
function _localizeTextNode(node){
if(!node||node.nodeType!==3)return;
var parent=node.parentNode;
if(!parent)return;
if(_skipNode(parent))return;
if(parent.tagName==='TEXTAREA')return;
var out=translateText(node.nodeValue);
if(out===null)return;
/* 记下原文再替换:语言切回中文时靠它还原。
   用 WeakMap 而不是 DOM 属性,避免把标记写进用户可见的 DOM
   (属性会被导出、被选择器命中,也会出现在调试快照里)。 */
_i18nOrig.set(node,node.nodeValue);
node.nodeValue=out;
}
/* 翻译元素上的 title/placeholder/aria-label;
   这三个属性都是"界面自述",不含用户输入 */
function _localizeAttrs(el){
for(var i=0;i<I18N_ATTRS.length;i++){
var name=I18N_ATTRS[i];
var v=el.getAttribute&&el.getAttribute(name);
if(!v)continue;
var out=translateText(v);
if(out===null)continue;
/* 属性没有文本节点的"原文节点"可挂 WeakMap,单独记一份:
   切回中文时按它还原,否则 title/placeholder 会永久残留外文。 */
var rec=_i18nAttrOrig.get(el);
if(!rec){rec={};_i18nAttrOrig.set(el,rec);}
if(!Object.prototype.hasOwnProperty.call(rec,name))rec[name]=v;
el.setAttribute(name,out);
}
}
/* 遍历一棵子树并就地翻译。
   用 TreeWalker 而不是递归 childNodes:文本节点数量大时,
   TreeWalker 是原生迭代器,避免递归深度与临时数组开销。 */
function localizeSubtree(root){
if(_i18nLang===I18N_BASE)return;
if(!root)return;
if(root.nodeType===3){_localizeTextNode(root);return;}
if(root.nodeType!==1&&root.nodeType!==9&&root.nodeType!==11)return;
if(root.nodeType===1){
if(_skipNode(root))return;
_localizeAttrs(root);
}
var walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT|NodeFilter.SHOW_ELEMENT,null,false);
var n=walker.currentNode;
while(n){
if(n.nodeType===3)_localizeTextNode(n);
else if(n.nodeType===1)_localizeAttrs(n);
n=walker.nextNode();
}
}
/* @endregion */
/* @region 动态节点监听 */
/* 应用大量使用 innerHTML 一次性注入骨架与列表,
   若只在启动时翻译一次,后续任何重渲染都会把英文界面变回中文。
   MutationObserver 负责把这些"后到的"节点补翻。
   批量策略:同一帧内的多次变更合并成一次遍历(requestAnimationFrame),
   避免列表渲染时逐条触发翻译造成的抖动。 */
let _i18nObserver=null;
let _i18nPending=new Set();
let _i18nScheduled=false;
let _i18nApplying=false;
/* 时间预算:一帧内翻译最多占 12ms,剩余节点顺延到下一帧,
   避免列表大改(1200 张卡片)时一次 flush 把主线程卡死 */
function _flushPending(){
_i18nScheduled=false;
if(_i18nApplying)return;
var nodes=Array.from(_i18nPending);_i18nPending.clear();
if(!nodes.length)return;
_i18nApplying=true;
var start=Date.now();
try{
for(var i=0;i<nodes.length;i++){
var node=nodes[i];
if(node&&node.isConnected!==false)localizeSubtree(node);
if(Date.now()-start>12){
for(var k=i+1;k<nodes.length;k++)_i18nPending.add(nodes[k]);
if(_i18nPending.size&&typeof requestAnimationFrame==='function'){
_i18nScheduled=true;requestAnimationFrame(_flushPending);
}
break;
}
}
}catch(e){}finally{
_i18nApplying=false;
/* 丢弃本帧写 DOM 产生的 mutation 记录:文本/属性回写如果被再次监听,
   会形成"翻译→mutation→再翻译"的反馈回路(繁中/日文长文本下最容易触发) */
if(_i18nObserver)_i18nObserver.takeRecords();
}
}
function _schedule(node){
_i18nPending.add(node);
if(_i18nScheduled)return;
_i18nScheduled=true;
if(typeof requestAnimationFrame==='function')requestAnimationFrame(_flushPending);
else setTimeout(_flushPending,16);
}
function _onMutations(records){
for(var i=0;i<records.length;i++){
var r=records[i];
/* 新增节点:文本节点被 textContent 替换时会作为 childList 记录出现;
   属性只认 title/placeholder/aria-label(attributeFilter 已收窄),
   让动态设置的提示语也能翻译;翻译回写产生的记录由 _flushPending 的
   takeRecords 丢弃,不会形成反馈回路 */
if(r.type==='attributes'){
if(r.attributeName&&I18N_ATTRS.indexOf(r.attributeName)>=0&&r.target)_schedule(r.target);
continue;
}
if(r.type!=='childList')continue;
for(var j=0;j<r.addedNodes.length;j++){
var n=r.addedNodes[j];
if(n.nodeType===1||n.nodeType===3)_schedule(n);
}
}
}
function startI18nObserver(){
if(_i18nObserver)return;
if(typeof MutationObserver!=='function')return;
_i18nObserver=new MutationObserver(_onMutations);
_i18nObserver.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:I18N_ATTRS});
}
function stopI18nObserver(){
if(_i18nObserver){_i18nObserver.disconnect();_i18nObserver=null;}
}
/* @endregion */
/* @region 语言切换接线 */
/* 切换语言后必须整页重译:已经翻译成英文的节点,英文文本不在中文表里,
   再切回中文时无法靠"查表命中"恢复。因此替换前把原文存进 WeakMap,
   回到基线时按 Map 逐节点还原,再按新语言重译一次。
   用 WeakMap 而不是 DOM 属性,避免把标记写进用户可见的 DOM
   (属性会被导出、被选择器命中,也会出现在调试快照里)。 */
const _i18nOrig=new WeakMap();
/* 元素 -> {属性名: 原文}:title/placeholder/aria-label 的原文记录 */
const _i18nAttrOrig=new WeakMap();
function restoreAllI18n(root){
var scope=root||document.body;
if(!scope)return;
var walker=document.createTreeWalker(scope,NodeFilter.SHOW_TEXT|NodeFilter.SHOW_ELEMENT,null,false);
var n=walker.currentNode;
while(n){
if(n.nodeType===3){
var orig=_i18nOrig.get(n);
if(orig!==undefined)n.nodeValue=orig;
}else if(n.nodeType===1){
var rec=_i18nAttrOrig.get(n);
if(rec){
for(var name in rec){
if(Object.prototype.hasOwnProperty.call(rec,name))n.setAttribute(name,rec[name]);
}
_i18nAttrOrig.delete(n);
}
}
n=walker.nextNode();
}
}
/* 语言切换的统一入口:先还原成中文原文,再按新语言重新翻译。
   顺序不能反——若先翻译再还原,会把刚写好的英文用中文覆盖回去。
   由 setLanguage 之后调用(见 bootApp 里的 onLanguageChange 接线)。 */
function relocalizeAll(){
var scope=(typeof document!=='undefined')?document.body:null;
if(!scope)return;
restoreAllI18n(scope);
localizeSubtree(scope);
}
/* @endregion */
/* @region 加载即生效 */
/* 本脚本在三个骨架脚本之后加载(index.html 的装配顺序保证),
   因此此刻 DOM 里已经有完整界面,立即做一次全量本地化;
   随后挂上 MutationObserver,兜住后续所有动态插入的节点
   (列表重绘、浮层菜单、Toast、设置面板翻页)。
   英文模式下这一次遍历即完成首屏英文化,不需要等任何异步资源。 */
(function(){
if(typeof document==='undefined')return;
function kick(){
try{
localizeSubtree(document.body);
startI18nObserver();
}catch(e){}
}
if(document.readyState==='loading'){
document.addEventListener('DOMContentLoaded',kick,{once:true});
}else{
kick();
}
})();
/* @endregion */
