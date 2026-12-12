/*
* @file       js/features/settings/personalize.js
* @description 设置-个性化：圆角步进与动效分段的读取、应用与持久化
* @version     2.10.2
*/
'use strict';
/* @region 个性化逻辑：圆角步进 + 动效分段，rAF 节流避免连续写入卡顿 */
var PZ_KEY='yunji.personalize';
var PZ_DEF={radius:28,motion:'normal'};
var PZ_MOTION_MAP={instant:{fast:0,base:0,slow:0,xslow:0},fast:{fast:90,base:140,slow:220,xslow:320},normal:{fast:120,base:200,slow:320,xslow:480},slow:{fast:240,base:360,slow:520,xslow:760}};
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
var r=parseFloat(pzV('radius'));if(isNaN(r))r=PZ_DEF.radius;r=Math.max(0,Math.min(30,r));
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
}
function pzSyncUI(){
var v=document.getElementById('pzRadiusVal');if(v)v.textContent=String(Math.round(parseFloat(pzV('radius'))));
var mo=document.getElementById('pzMotionSeg');if(mo&&mo.setByValue)mo.setByValue(pzV('motion'));
}
function pzSeg(id,key){
var el=document.getElementById(id);if(!el)return;
if(typeof makeSeg==='function'&&typeof el.setByValue!=='function'){
makeSeg(el,function(v){pzWrite(key,v);});
}
if(el.setByValue)el.setByValue(pzV(key));
}
function pzBindRadius(){
var wrap=document.querySelector('#spPagePersonalize .pz-inline');
if(!wrap)return;
var num=document.getElementById('pzRadiusVal');
if(!num)return;
Array.prototype.forEach.call(wrap.querySelectorAll('.pz-iq'),function(b){
b.onclick=function(){
var v=Math.round(parseFloat(pzV('radius')))+parseInt(b.dataset.dir,10);
v=Math.max(0,Math.min(30,v));pzWrite('radius',v);
try{if(navigator.vibrate)navigator.vibrate(4);}catch(_){}
};
});
if(!num.__pzEdit){
num.__pzEdit=1;num.style.cursor='pointer';
num.onclick=function(){
var input=document.createElement('input');
input.type='number';input.min='0';input.max='30';input.value=Math.round(parseFloat(pzV('radius')));
input.className='pz-num-input';num.replaceWith(input);input.focus();input.select();
var commit=function(){
var x=parseInt(input.value,10);
if(!isNaN(x)){x=Math.max(0,Math.min(28,x));pzWrite('radius',x);}
input.replaceWith(num);num.textContent=Math.round(parseFloat(pzV('radius')));
};
input.onblur=commit;
input.onkeydown=function(ev){if(ev.key==='Enter'){ev.preventDefault();commit();}if(ev.key==='Escape'){input.replaceWith(num);}};
};
}
}
function initPersonalize(){
pzBindRadius();
pzSeg('pzMotionSeg','motion');
var reset=document.getElementById('pzResetBtn');
if(reset)reset.onclick=function(){
if(typeof confirmDlg!=='function')return;
confirmDlg({title:'恢复默认',msg:'将把圆角与过渡速度恢复为默认值，此操作不可撤销。',ok:'恢复'}).then(function(ok){
if(!ok)return;
try{localStorage.setItem(PZ_KEY,JSON.stringify(PZ_DEF));}catch(e){}
pzApply();pzSyncUI();
if(typeof toast==='function')toast('已恢复默认设置');
});
};
pzSyncUI();pzApply();
}
window.initPersonalize=initPersonalize;
window.__pzApply=pzApply;
/* @endregion */
