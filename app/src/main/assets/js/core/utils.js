/*
* @file       js/core/utils.js
* @description 公有基础工具：DOM选择器、ID、转义与补零
* @version     1.3.1
*/
'use strict';
/* 云记 𝗫 (Yunji) · 白云工作室-BaiyunStudio */
/* @region 基础工具 */
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,7);
const esc=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
const pad=x=>String(x).padStart(2,'0');
/* 空值安全事件绑定工具:公有基础能力,供各业务模块在加载期安全调用 */
function _on(el,ev,fn,opts){if(el)el.addEventListener(ev,fn,opts);}
/* @endregion */
/* @region 标签归一化 */
/* 全库唯一的标签清洗入口。
   中文输入法下同一个标签很容易变成两条:多打一个全角空格、首尾带空格、
   开头多敲一个#、把逗号当分隔符、英文标签大小写不同。此前只在录入处
   做了 trim 与去一个#,其它入口(备份导入、后续管理界面)各写各的,
   结果就是标签越用越碎、"#工作"和"#工作 "共存。
   这里统一:NFKC(全角转半角) → 剔除控制字符 → 去掉全部前导# →
   把各种分隔符折成空格 → 折叠连续空白 → 32 字符上限。
   返回空串表示这条输入不可用,调用方据此跳过。 */
function normalizeTag(raw){
if(raw==null)return '';
var s=String(raw);
try{if(typeof s.normalize==='function')s=s.normalize('NFKC');}catch(_){}
s=s.replace(/[\u0000-\u001f\u007f]/g,'');
/* 先去掉首尾空白再去前导#:用户很容易打成"  #工作",
   带着空格时 ^# 匹配不到,标签就会带着井号入库 */
s=s.replace(/^\s+|\s+$/g,'');
s=s.replace(/^[#＃]+/,'');
s=s.replace(/[,\uFF0C;\uFF1B、|]/g,' ');
s=s.replace(/\s+/g,' ').replace(/^\s+|\s+$/g,'');
if(s.length>32)s=s.slice(0,32).replace(/\s+$/,'');
return s;
}
/* @endregion */
/* @region 滚动位置恢复判定 */
/* 阅读位置记忆的公共判定:目标位置过小、内容不可滚动、或当前视口已接近目标时均无需恢复;
   从根本上消除"刚进入就在记忆位置却仍弹确认"的无效交互;
   阈值取屏高比例的固定区间,兼顾长文与短文场景 */
function needScrollRestore(target,current,maxScroll){
if(!(target>0))return false;
if(!(maxScroll>0))return false;
if(target>maxScroll)target=maxScroll;
const threshold=Math.min(120,Math.max(40,maxScroll*0.15));
return Math.abs(target-current)>=threshold;
}
/* @endregion */
/* @region 焦点释放工具 */
/* 主动释放当前焦点:程序化视图切换(应用内按钮触发子页面返回、关闭浮层等)时,
   触发按钮会残留 :focus-visible 描边,直至用户再次触摸他处;
   此工具统一将焦点复位至无,使交互状态随切换结束立即结束,而非被动等待用户点击空白;
   配合 cascade.js 的级联关闭路径,覆盖"应用内按钮"与"系统返回键"两条切换来源 */
function blurActive(){
var ae=document.activeElement;
if(ae&&ae!==document.body&&ae!==document.documentElement&&typeof ae.blur==='function'){
try{ae.blur();}catch(_){}
}
}
/* @endregion */