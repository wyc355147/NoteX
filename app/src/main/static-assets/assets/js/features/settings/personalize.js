'use strict';
/* @region 设置-个性化逻辑 v2.0（iOS 设置风格：分组卡片 + 步进器 + 分段 + 恢复默认）
   数据结构: { radius:0~28, motion:'instant'|'fast'|'normal'|'slow'|'xslow',
              text:13~18, spacing:0.8~1.6 }
   --r-* / --dur-* 立即生效; --fs-scale / --gap-scale 由 base.css 消费 */
var PZ_KEY='yunji.personalize';
var PZ_DEF={radius:12,motion:'normal',text:16,spacing:1};
var PZ_MOTION_MAP={
instant:{fast:0,base:0,slow:0,xslow:0},
fast:{fast:90,base:140,slow:220,xslow:320},
normal:{fast:120,base:200,slow:320,xslow:480},
slow:{fast:240,base:360,slow:520,xslow:760},
xslow:{fast:360,base:560,slow:800,xslow:1100}
};
function pzReadRaw(){try{var o=JSON.parse(localStorage.getItem(PZ_KEY)||'{}');return o&&typeof o==='object'?o:{};}catch(e){return {};}}
function pzV(k){var o=pzReadRaw();return o[k]!==undefined?o[k]:PZ_DEF[k];}
var _pzRaf=0;
function pzScheduleApply(){
if(_pzRaf)return;
_pzRaf=requestAnimationFrame(function(){_pzRaf=0;pzApply();});
}
function pzWrite(k,v){
var o=pzReadRaw();o[k]=v;
try{localStorage.setItem(PZ_KEY,JSON.stringify(o));}catch(e){}
pzScheduleApply();pzSyncUI();
}
function pzApply(){
var r=parseFloat(pzV('radius'));if(isNaN(r))r=PZ_DEF.radius;r=Math.max(0,Math.min(28,r));
var mo=PZ_MOTION_MAP[pzV('motion')]||PZ_MOTION_MAP.normal;
var st=document.documentElement.style;
st.setProperty('--r-xs',Math.round(r*0.5)+'px');
st.setProperty('--r-sm',Math.round(r*0.75)+'px');
st.setProperty('--r-md',Math.round(r)+'px');
st.setProperty('--r-lg',Math.round(r*1.5)+'px');
st.setProperty('--dur-fast',mo.fast+'ms');
st.setProperty('--dur-base',mo.base+'ms');
st.setProperty('--dur-slow',mo.slow+'ms');
st.setProperty('--dur-xslow',mo.xslow+'ms');
var tx=parseFloat(pzV('text'));if(isNaN(tx))tx=PZ_DEF.text;tx=Math.max(13,Math.min(18,tx));
st.setProperty('--fs-scale',String(tx>=100?tx/100:Math.round(tx)/15));
var sp=parseFloat(pzV('spacing'));if(isNaN(sp))sp=PZ_DEF.spacing;sp=Math.max(0.8,Math.min(1.6,sp));
st.setProperty('--gap-scale',String(sp));
}
function pzRestore(){
var o={};try{localStorage.removeItem(PZ_KEY);}catch(e){}
pzScheduleApply();pzSyncUI();
if(typeof toast==='function')toast('已恢复默认个性化设置');
}
function _pzConfirmRestore(){
if(typeof toastRich==='function'){
toastRich('将个性化设置恢复为默认值',{duration:7000,action:'恢复默认',onAction:function(){pzRestore();},action2:'取消'});
}else{
pzRestore();
}
}
function pzSyncUI(){
var r=parseFloat(pzV('radius'));if(isNaN(r))r=PZ_DEF.radius;
var rv=document.getElementById('pzRadiusVal');
if(rv)rv.textContent=String(Math.round(r));
['pzMotionSeg','pzTextSeg','pzSpaceSeg'].forEach(function(id){
var seg=document.getElementById(id);if(!seg)return;
var cur=id==='pzMotionSeg'?String(pzV('motion')):id==='pzTextSeg'?String(pzV('text')):String(pzV('spacing'));
seg.querySelectorAll('button').forEach(function(b){b.classList.toggle('on',b.getAttribute('data-value')===cur);});
});
}
function pzInit(){
pzApply();pzSyncUI();
var row=document.getElementById('pzRadiusRow');
if(row){
row.querySelectorAll('[data-dir]').forEach(function(btn){
_on(btn,'click',function(){
var d=parseInt(btn.getAttribute('data-dir'),10)||0;
var r=parseFloat(pzV('radius'));if(isNaN(r))r=PZ_DEF.radius;
r=Math.max(0,Math.min(28,r+d));
pzWrite('radius',r);
});
});
}
var seg=document.getElementById('pzMotionSeg');
if(seg){
seg.querySelectorAll('button').forEach(function(b){
_on(b,'click',function(){
pzWrite('motion',b.getAttribute('data-value'));
if(typeof toast==='function')toast('过渡速度已调整');
});
});
}
var ts=document.getElementById('pzTextSeg');
if(ts){
ts.querySelectorAll('button').forEach(function(b){
_on(b,'click',function(){
pzWrite('text',parseFloat(b.getAttribute('data-value'))||PZ_DEF.text);
});
});
}
var ss=document.getElementById('pzSpaceSeg');
if(ss){
ss.querySelectorAll('button').forEach(function(b){
_on(b,'click',function(){
pzWrite('spacing',parseFloat(b.getAttribute('data-value'))||PZ_DEF.spacing);
});
});
}
var rb=document.getElementById('pzResetBtn');
if(rb){_on(rb,'click',function(){_pzConfirmRestore();});}
}
pzInit();
/* @endregion */
