/*
* @file       js/editor/ui/format.js
* @description 编辑器格式化基础函数、FMT操作集与格式按钮自适应
* @version     1.3.1
*/
'use strict';
/* @region 格式化基础函数 */
function captureSel(){ if(edContent) savedSel={s:edContent.selectionStart,e:edContent.selectionEnd}; }
function restoreSel(){ if(!savedSel||!edContent)return; try{edContent.focus();edContent.setSelectionRange(savedSel.s,savedSel.e);}catch(_){} }
function replaceSel(before,after){
const ta=edContent,s=ta.selectionStart,e=ta.selectionEnd,v=ta.value;
const sel=v.slice(s,e);
ta.value=v.slice(0,s)+before+sel+after+v.slice(e);
ta.focus();
if(sel){ ta.selectionStart=s+before.length; ta.selectionEnd=s+before.length+sel.length; }
else { ta.selectionStart=ta.selectionEnd=s+before.length; }
onEdit();
}
function operateLines(fn){
const ta=edContent,v=ta.value;
let s=ta.selectionStart,e=ta.selectionEnd;
const ls=v.lastIndexOf('\n',s-1)+1;
let le=v.indexOf('\n',e);if(le===-1)le=v.length;
/* 选区恰好结束在行首(即选中内容包含末尾换行)时,indexOf 会越过该行
   找到下一行行尾,导致未选中的下一行也被加上/去掉前缀;
   此时把操作终点回退到换行符之前,使范围严格落在选中的行内 */
if(e>0&&v.charAt(e-1)==='\n')le=e-1;
const res=v.slice(ls,le).split('\n').map(fn).join('\n');
ta.value=v.slice(0,ls)+res+v.slice(le);
ta.focus();ta.selectionStart=ta.selectionEnd=ls+res.length;
onEdit();
}
function addPrefixLines(prefix,numbered){
const ta=edContent,v=ta.value;
let s=ta.selectionStart,e=ta.selectionEnd;
const ls=v.lastIndexOf('\n',s-1)+1;
let le=v.indexOf('\n',e);if(le===-1)le=v.length;
/* 选区恰好结束在行首(即选中内容包含末尾换行)时,indexOf 会越过该行
   找到下一行行尾,导致未选中的下一行也被加上/去掉前缀;
   此时把操作终点回退到换行符之前,使范围严格落在选中的行内 */
if(e>0&&v.charAt(e-1)==='\n')le=e-1;
const lines=v.slice(ls,le).split('\n');
const strip=l=>numbered?l.replace(/^\d+[.)]\s+/,''):(l.startsWith(prefix)?l.slice(prefix.length):l);
const hasAll=lines.every(l=>numbered?/^\d+[.)]\s/.test(l):l.startsWith(prefix));
const res=lines.map((l,i)=>hasAll?strip(l):(numbered?(i+1)+'. '+strip(l):prefix+strip(l))).join('\n');
ta.value=v.slice(0,ls)+res+v.slice(le);
ta.focus();
ta.selectionStart=ta.selectionEnd=ls+res.length;
onEdit();
}
function insertBlock(text){
const ta=edContent,s=ta.selectionStart,v=ta.value;
ta.value=v.slice(0,s)+text+v.slice(ta.selectionEnd);
ta.focus();ta.selectionStart=ta.selectionEnd=s+text.length;
onEdit();
}
function setAlign(marker){
operateLines(l=>{
const stripped=l.replace(/^(><|>>|<>)\s+/,'');
return marker?marker+stripped:stripped;
});
}
function applyColor(hex,isBg){
const ta=edContent,s=ta.selectionStart,e=ta.selectionEnd,v=ta.value;
const sel=v.slice(s,e);
const tag=isBg?`{bg:${hex}}`:`{${hex}}`;
ta.value=v.slice(0,s)+`[${sel}]`+tag+v.slice(e);
ta.focus();
if(sel){ ta.selectionStart=s+1; ta.selectionEnd=s+1+sel.length; }
else { ta.selectionStart=ta.selectionEnd=s+1; }
onEdit();
}
function stripWrap(re){
const ta=edContent,s=ta.selectionStart,e=ta.selectionEnd,v=ta.value;
let seg=v.slice(s,e);
if(!seg){toast('请先选中文本');return;}
seg=seg.replace(re,'$1');
ta.value=v.slice(0,s)+seg+v.slice(e);
ta.focus();ta.selectionStart=s;ta.selectionEnd=s+seg.length;
onEdit();
}
function clearSelFormat(){
const ta=edContent,s=ta.selectionStart,e=ta.selectionEnd,v=ta.value;
let seg=v.slice(s,e);
if(!seg){toast('请先选中文本');return;}
seg=seg
.replace(/\*\*([^*]+)\*\*/g,'$1')
.replace(/~~([^~]+)~~/g,'$1')
.replace(/\+\+([^+]+)\+\+/g,'$1')
.replace(/==([^=]+)==/g,'$1')
.replace(/\*([^*]+)\*/g,'$1')
.replace(/`([^`]+)`/g,'$1')
.replace(/\[([^\]]+)\]\([^)]*\)/g,'$1')
.replace(/\[([^\]]+)\]\{[^}]*\}/g,'$1')
.replace(/^#{1,4}\s+/gm,'')
.replace(/^>\s?/gm,'')
.replace(/^[-*+]\s+\[[ xX]\]\s+/gm,'')
.replace(/^[-*+]\s+/gm,'')
.replace(/^\d+[.)]\s+/gm,'')
.replace(/^(><|>>|<>)\s+/gm,'')
.replace(/^\s+/gm,'');
ta.value=v.slice(0,s)+seg+v.slice(e);
ta.focus();ta.selectionStart=s;ta.selectionEnd=s+seg.length;
onEdit();
}
/* @endregion */
/* @region 格式操作集 */
const FMT={
h1:()=>addPrefixLines('# '),h2:()=>addPrefixLines('## '),h3:()=>addPrefixLines('### '),h4:()=>addPrefixLines('#### '),
bold:()=>replaceSel('**','**'),
italic:()=>replaceSel('*','*'),
underline:()=>replaceSel('++','++'),
strike:()=>replaceSel('~~','~~'),
mark:()=>replaceSel('==','=='),
sub:()=>replaceSel('~','~'),
sup:()=>replaceSel('^','^'),
code:()=>replaceSel('`','`'),
codeblock:()=>replaceSel('\n```\n','\n```\n'),
quote:()=>addPrefixLines('> '),
ul:()=>addPrefixLines('- '),
ol:()=>addPrefixLines('',true),
task:()=>addPrefixLines('- [ ] '),
alignL:()=>setAlign(null),
alignC:()=>setAlign('>< '),
alignR:()=>setAlign('>> '),
alignJ:()=>setAlign('<> '),
indent:()=>operateLines(l=>'  '+l),
outdent:()=>operateLines(l=>l.replace(/^ {1,2}/,'')),
uncolor:()=>stripWrap(/\[([^\]]+)\]\{#[0-9a-fA-F]{3,8}\}/g),
unbgcolor:()=>stripWrap(/\[([^\]]+)\]\{bg:#[0-9a-fA-F]{3,8}\}/g),
clear:()=>clearSelFormat(),
link(){
const ta=edContent,s=ta.selectionStart,e=ta.selectionEnd,v=ta.value;
const sel=v.slice(s,e);
const ins=`[${sel}](https://)`;
ta.value=v.slice(0,s)+ins+v.slice(e);
ta.focus();
if(sel){ ta.selectionStart=s+1; ta.selectionEnd=s+1+sel.length; }
else { ta.selectionStart=ta.selectionEnd=s+1; }
onEdit();
},
image(){
/* 相册选择器插件可用时:从相册选图 -> 等比压缩 -> 以数据地址写入 Markdown,
   数据地址自带图片本体,备份/导出/迁移都不会丢图;插件缺失时保留占位插入 */
var ap=(typeof BaiyunStudio!=='undefined'&&BaiyunStudio.AlbumPicker)?BaiyunStudio.AlbumPicker:null;
if(ap&&typeof ap.pick==='function'&&typeof ap.isSupported==='function'&&ap.isSupported()){
captureSel();
/* 选图、压缩、写入资源库可能耗时数秒,期间用户完全可能关掉编辑器
   或(分栏模式下)切到另一篇笔记;记下发起时的笔记归属,回写前校验,
   否则图片块会被插进另一篇笔记的正文并随防抖落盘 */
var _imgOwner=editing;
ap.pick({max:9,title:'插入图片'}).then(function(paths){
if(!paths||!paths.length)return;
var chain=Promise.resolve(),list=[];
/* 逐张读取并压到 1280px,再把字节写进资源库(IndexedDB),
   正文只保留 asset:<id> 引用:单张图片从此只占几十个字符,
   不会再把 MB 级 base64 塞进笔记正文与搜索索引 */
paths.forEach(function(p){
chain=chain.then(function(){return ap.toDataURL(p,{edge:1280,quality:0.82});})
.then(function(d){
if(!d)return null;
if(typeof AssetDB==='undefined'||!AssetDB||typeof AssetDB.put!=='function')return d;
var owner='note:'+(typeof editing!=='undefined'&&editing?editing:'draft');
return AssetDB.put(d,{owner:owner,mime:'image/jpeg'}).then(function(rec){
if(rec&&rec.id)return 'asset:'+rec.id;
return d;
});
});
chain=chain.then(function(v){if(v)list.push(v);});
});
return chain.then(function(){
if(!list.length){toast('图片读取失败');return;}
var ov=document.getElementById('overlay');
if(editing!==_imgOwner||!ov||!ov.classList.contains('open')){
toast('已切换笔记，图片未插入');
return;
}
restoreSel();
insertBlock('\n'+list.map(function(d){return '![图片]('+d+')';}).join('\n\n')+'\n');
});
});
return;
}
insertBlock('![图片描述](https://)');
},
table:()=>insertBlock('\n| 列一 | 列二 | 列三 |\n| --- | --- | --- |\n| 内容 | 内容 | 内容 |\n'),
hr:()=>insertBlock('\n---\n')
};
/* @endregion */
/* @region 格式按钮自适应 */
/* 由 bridge.js 迁入:格式按钮的宽度自适应属于编辑器格式 UI 的组成部分,
   与原生桥接职责正交;规范 11.2 关注点分离——本逻辑归位至格式模块。

压力测试修复(解决 "ResizeObserver loop completed with undelivered notifications"):
- 原实现直接在回调中同步 toggle .aa-compact,而 .aa-compact 会隐藏 .fmtOpen
  内的 span 改变其宽度,从而触发下一轮 ResizeObserver,形成同步循环,
  浏览器检测到"回调内尺寸变更未及投递"时抛出该警告;
- 修复采用双重保险:
  1) 状态检查:仅在 .aa-compact 类实际需要变化时才修改 DOM,避免无效变更;
  2) rAF 包装:将 DOM 修改推迟到下一帧,切断"回调→修改→触发"的同步链;
- 该警告本身不阻塞功能,但在超大笔记数据反复 renderBoard 场景下会频繁出现污染控制台。 */
(function(){
if(typeof ResizeObserver!=='function')return;
const _aaRO=new ResizeObserver(function(entries){
requestAnimationFrame(function(){
entries.forEach(function(en){
var target=en.target;
if(!target)return;
var shouldCompact=en.contentRect.width<76;
if(target.classList.contains('aa-compact')!==shouldCompact){
target.classList.toggle('aa-compact',shouldCompact);
}
});
});
});
$$('.fmtOpen').forEach(function(b){_aaRO.observe(b);});
})();
/* @endregion */