/*
* @file       js/core/scrollManager.js
* @description 全局滚动条的显示时机统一管理
* @version    1.1.0
*/
/* @region 设计说明 */
/* 应用里有两套滚动反馈:
     1. 编辑正文 —— 自家绘制的虚拟胶囊(js/editor/ui/edScrollbar.js),自成一套;
     2. 其余所有可滚动容器 —— 浏览器自带的系统滚动条。

   第 2 套过去没有任何统一口径:有的面板一打开就冒出滚动条(哪怕只多出 3px),
   有的地方内容多到几百像素却不显眼,判断方式各写各的。
   这里把它收归一处:**内容总量不到可视区三倍就不显示,够了才显示**
   (滚动条是"还有很长内容"的提示,内容只比屏幕长一点点时出现既没有信息量、
    也在视觉上喧宾夺主,所以口径比"能滚就显示"严厉得多),
   并且显示方式保持项目现状——系统默认外观、覆盖在上层、不预留空隙、
   不改变内容宽度(所以这里只管显隐,不碰宽度与内边距)。

   实现取向:
     - 容器清单显式写死(全项目 20 处,见 SB_SEL),不做全树 getComputedStyle 扫描,
       避免启动时遍历上千节点;
     - 变更检测靠 MutationObserver(结构变化) + resize + 滚动后的延迟兜底,
       全部节流合并,且**绝不在 scroll 事件里同步读 scrollHeight**
       (那会强制同步布局,正是滚动发涩的常见来源)。 */
/* @endregion */
/* @region 容器清单与阈值 */
/* 内容总量达到可视区的这个倍数才显示滚动条:
     3 倍 → 即可滚量达到可视高的 2 倍 */
var SB_RATIO=3;
/* 兜底:可视高过小(面板隐藏/尚未布局)时一律不显示,避免算出无意义结果 */
var SB_MIN_CH=40;
/* 已经由专门逻辑管理滚动反馈的容器,这里跳过:
     .ed-body  → 虚拟胶囊接管(原生条已被 CSS 隐藏)
     .tag-list → 侧栏标签列表,用两端渐隐提示(详见 render.js 的 _railFadeSync) */
var SB_SEL=[
'.fmenu',
'.ed-side',
'.md-view pre',
'.mr-scroll',
'.onboard',
'.me-left',
'.me-right-body',
'.me-cols',
'.ro-scroll',
'.sp-body',
'.pick-body',
'.pv-body',
'.imp-list',
'.applock-log-body',
'.sp-search-panel',
'.sp-body2',
'.sp-page',
'.set-nav-list'
].join(',');
var _sbTimer=0,_sbObserver=null,_sbBound=false;
/* @endregion */
/* @region 判定与标记 */
/* 给单个容器决定 data-sb;返回 true 表示状态发生了变化 */
function _sbMark(el){
if(!el)return false;
var ch=el.clientHeight;
var want=(ch>=SB_MIN_CH&&el.scrollHeight>=ch*SB_RATIO)?'on':'off';
var cur=el.getAttribute('data-sb');
if(cur===want)return false;
el.setAttribute('data-sb',want);
return true;
}
/* 扫描清单里的全部容器。只读 scrollHeight/clientHeight,
   一次读齐再逐条写属性,避免"读-写-读-写"反复触发同步布局 */
function _sbScan(){
if(!document||!document.querySelectorAll)return 0;
var els;
try{els=document.querySelectorAll(SB_SEL);}catch(e){return 0;}
var changed=0;
for(var i=0;i<els.length;i++){
if(_sbMark(els[i]))changed++;
}
return changed;
}
/* @endregion */
/* @region 触发时机 */
function _sbSchedule(delay){
if(_sbTimer)return;
_sbTimer=setTimeout(function(){
_sbTimer=0;
_sbScan();
},delay||160);
}
function _sbBind(){
if(_sbBound||typeof window==='undefined')return;
_sbBound=true;
_on(window,'resize',function(){_sbSchedule(200);});
/* 结构变化是"面板打开 / 列表填充 / 分类切页"的共同信号;
   节流 260ms 足够跟上交互节奏,又不会在连续插入节点时反复扫描 */
if(typeof MutationObserver==='function'&&document.body){
_sbObserver=new MutationObserver(function(){_sbSchedule(260);});
_sbObserver.observe(document.body,{childList:true,subtree:true});
}
/* 滚动兜底:内容在滚动过程中被懒加载追加(邮件列表、相册页)时,
   结构观察不一定及时,这里补一次延迟复检;注意是延迟,不在 scroll 里同步读布局 */
_on(window,'scroll',function(){_sbSchedule(320);},true);
}
function _sbInit(){
if(typeof document==='undefined')return;
_sbBind();
_sbScan();
/* 字体就绪后行高变化会改变可滚量,补扫一次 */
if(document.fonts&&document.fonts.ready)document.fonts.ready.then(function(){_sbScan();});
}
/* @endregion */
/* @region 对外接口 */
window.ScrollManager={
/* 强制立即重扫(新增面板后可以主动调一次) */
refresh:function(){_sbSchedule(0);},
/* 同步扫描并返回本次变了几个容器,便于自检 */
scan:_sbScan
};
(function(){
if(!document)return;
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',_sbInit);
else _sbInit();
})();
/* @endregion */
