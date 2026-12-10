/*
* @file       js/features/stats/statsChart.js
* @description 统计趋势曲线图：SVG 绘制、平滑曲线与横向浏览
* @version     2.2.1
*/
'use strict';
(function(){
/* @region 常量与实例表 */
/* 画布内边距：右侧 10 / 上方 12 让曲线端点与顶部网格线不贴边，
   底部 22 给 10px 的 x 标签留出基线下沉空间；
   左侧刻度带不在这里——它按刻度文本实测宽度算(padL)，见 _chRender；
   这些值写死不外置：图表只服务统计页一种场景，多一层配置只多一处要同步的地方 */
const PAD={r:10,t:12,b:22};
const DEF_H=176;
/* 每个数据点占的最小横向间距。24px 是"一屏放得下就正好铺满、放不下就横向滚动"的平衡点：
   57 个周点在 1472px 的宽屏上恰好不用滚，30 天的 30 个点在 349px 的手机上要滑约两屏，
   点距太小时点击定位会互相抢，太大又会让 7 天视图白占宽度 */
const GAP=24;
/* 刻度不再是"最大值四等分":计数型数据(如每周新增 1 篇)四等分后会得到
   0.25/0.5/0.75,取整后被 fmt 印成"0/1/1/1"三行重复数字。
   改为先按 1/2/3/5×10^k 求一个"好读"的步长，再由步长决定档数(2~5 档) */
const TICK_CANDS=[1,2,3,5,10];
const NS='http://www.w3.org/2000/svg';
/* 实例表 + 共享 resize 监听：一页可能同时挂多张趋势图，若每个实例各挂监听各自 debounce，
   一次尺寸变化会派出 N 个互相错开的定时器；共享一个监听、一次 160ms 去抖，整页只重排一轮 */
const INSTANCES=[];
let rzTimer=0;
let gradUid=0;
/* @endregion */

/* @region 基础工具 */
const _chSvg=tag=>document.createElementNS(NS,tag);
/* 宽度取容器实际宽度；clientWidth 为 0（面板未显示）或极窄时用 320 兜底，
   否则绘图区宽度可能 <=0，曲线会反折或整条消失 */
const _chW=mount=>{
const w=mount.clientWidth||0;
return w<80?320:w;
};
/* 清空容器用 removeChild 逐个摘，而不是 innerHTML=''：
   不走 HTML 解析，也不给字符串拼接留注入入口 */
const _chClear=node=>{
while(node.firstChild)node.removeChild(node.firstChild);
};
/* 数值兜底：NaN / null / 非数字一律按 0，保证坐标始终是有限数 */
const _chNum=v=>{
const n=Number(v);
return isFinite(n)?n:0;
};
/* path 里的坐标保留两位小数：整数化的字符串更短，10px 精度下肉眼无差 */
const _chR2=v=>Math.round(v*100)/100;
/* 刻度方案：返回 {ticks:[...], top:Number}
   - 小整数范围(0..4)直接一档一线，读起来最准；
   - 其余按 1/2/3/5×10^k 选步长，使档数落在 3~5 档；
   - 顶部取步长整数倍，所以 max 不会被硬顶在最上沿，曲线有呼吸空间 */
const _chTickPlan=max=>{
if(!(max>0))return {ticks:[0,1],top:1};
const isInt=Math.abs(max-Math.round(max))<1e-9;
if(isInt&&max<=4){
const m=Math.round(max);
if(m<1)return {ticks:[0,1],top:1};
const arr=[];
for(let i=0;i<=m;i++)arr.push(i);
return {ticks:arr,top:m};
}
const raw=max/4;
const p=Math.pow(10,Math.floor(Math.log(raw)/Math.LN10));
let step=p*10;
for(let i=0;i<TICK_CANDS.length;i++){
if(p*TICK_CANDS[i]>=raw){
step=p*TICK_CANDS[i];
break;
}
}
if(step<1)step=1;
const cnt=Math.max(1,Math.ceil(max/step-1e-9));
const arr=[];
for(let i=0;i<=cnt;i++)arr.push(Math.round(i*step*1e6)/1e6);
return {ticks:arr,top:arr[arr.length-1]};
};
/* Catmull-Rom 样条转三次贝塞尔：把折线的直角拐点揉成平滑曲线。
   张力取 0.18——0.5 是标准 Catmull-Rom（起伏大，稀疏数据会甩出过冲的尖峰），
   0.18 在"看得出趋势的柔和"和"不脱离真实数值"之间更稳；
   点数不足 3 时连不成样条，退化成直线段 */
/* 平滑曲线用单调三次插值(Fritsch-Carlson)，而不是随手拉一条 Catmull-Rom 样条。
   区别是决定性的：普通样条只保证"穿过每个点并且切线连续"，在峰谷附近会冲出数据范围，
   明明是 0~4 篇的序列能画到 -0.6 去；单调插值给每个点的切线加了限幅，
   保证任意一段曲线都落在两端取值之间，序列非负就绝不会线破到 0 轴以下。
   这是数据可视化里的标准做法：曲线只负责把真实数据连得可读，不负责"更漂亮的形状" */
const _chSmooth=(px,py)=>{
const n=px.length;
if(n<2)return '';
if(n===2)return 'M '+_chR2(px[0])+' '+_chR2(py[0])+' L '+_chR2(px[1])+' '+_chR2(py[1]);
const h=[],sl=[],m=[];
let i;
/* h: 段宽；sl: 段斜率(割线)。等距时 h 相同，但这里按实际坐标算，
   滚动容器里点距本来就是常量，仍不为"等距"写死假设 */
for(i=0;i<n-1;i++){
h[i]=px[i+1]-px[i];
sl[i]=h[i]?(py[i+1]-py[i])/h[i]:0;
}
m[0]=sl[0];
m[n-1]=sl[n-2];
for(i=1;i<n-1;i++){
if(sl[i-1]*sl[i]<=0){
/* 左右斜率反号 = 局部峰/谷：切线拉平，曲线到这里就停住，
   不会像普通样条那样冲过头再拐回来 */
m[i]=0;
}else{
const w1=2*h[i]+h[i-1],w2=h[i]+2*h[i-1];
m[i]=(w1+w2)/(w1/sl[i-1]+w2/sl[i]);
}
}
/* 限幅(Fritsch-Carlson 条件)：切线相对割线的比值落在 3 以内，
   等价于该段三次曲线严格单调、不过冲；s>9 时按 3/sqrt(s) 等比压回 */
for(i=0;i<n-1;i++){
if(sl[i]===0){
m[i]=0;
m[i+1]=0;
continue;
}
const a=m[i]/sl[i],b=m[i+1]/sl[i],q=a*a+b*b;
if(q>9){
const t=3/Math.sqrt(q);
m[i]=t*a*sl[i];
m[i+1]=t*b*sl[i];
}
}
let d='M '+_chR2(px[0])+' '+_chR2(py[0]);
for(i=0;i<n-1;i++){
const k=h[i]/3;
d+=' C '+_chR2(px[i]+k)+' '+_chR2(py[i]+m[i]*k)+' '+_chR2(px[i+1]-k)+' '+_chR2(py[i+1]-m[i+1]*k)+' '+_chR2(px[i+1])+' '+_chR2(py[i+1]);
}
return d;
};
/* 横向滚动容器的样式只注入一次：::-webkit-scrollbar 这类伪元素没法内联，
   又不能依赖外部 CSS（图表自带观感是硬约束），所以在 head 里贴一块常量样式 */
const _chInstallStyle=()=>{
if(document.getElementById('ch-base-style'))return;
const st=document.createElement('style');
st.id='ch-base-style';
st.textContent='.ch-scene{position:relative;overflow-x:auto;overflow-y:hidden;-webkit-overflow-scrolling:touch;overscroll-behavior-x:contain;scrollbar-width:none}'+
'.ch-scene::-webkit-scrollbar{display:none;width:0;height:0}'+
'.ch-yax{position:absolute;left:0;top:0;pointer-events:none;background:linear-gradient(to right,var(--me-card,var(--surface)) 70%,transparent)}'+
'.ch-yax svg{display:block}';
(document.head||document.documentElement).appendChild(st);
};
/* @endregion */

/* @region 重绘主流程 */
/* 一次完整重绘：清空容器 → 建滚动画布与固定刻度层 → 网格 → 面积 → 曲线 → 选中点 → x 标签。
   全程用 DOM API 拼 SVG 而不拼字符串：SVG 要按命名空间创建、文字仍需转义，
   字符串拼接既容易踩转义坑，也没法逐元素挂闭包与内联样式 */
const _chRender=inst=>{
const mount=inst.mount;
if(!mount)return;
_chInstallStyle();
const cfg=inst.cfg;
const avail=mount.clientWidth||0;
/* realW 用来分辨"容器真的这么宽"还是"面板没展开只能兜底 320"：
   兜底宽度下算出来的滚动位置没有意义，等真正有了宽度再滚到最右 */
const realW=avail>=80;
const availW=realW?avail:320;
const h=_chNum(cfg.height)>0?_chNum(cfg.height):DEF_H;
const labels=cfg.labels||[];
const series=cfg.series||[];
const fmt=typeof cfg.fmt==='function'?cfg.fmt:v=>String(v);
/* @endregion */
/* @region 尺寸、刻度与坐标计算 */
/* 点数取 labels 与各系列 values 的最大长度：调用方给的 labels 可能比 values 短一位，
   按最长的一方画、短的一侧补空串，避免越界读到 undefined */
let n=labels.length;
series.forEach(s=>{
const vs=s.values||[];
if(vs.length>n)n=vs.length;
});
/* y 轴最大值 = 所有系列的最大值；全 0 / 全负时用 1 兜底，
   否则除数为 0 会算出 NaN，整条线直接消失 */
let max=0;
series.forEach(s=>{
(s.values||[]).forEach(v=>{
const t=_chNum(v);
if(t>max)max=t;
});
});
if(!(max>0))max=1;
const plan=_chTickPlan(max);
const top=plan.top;
/* 刻度文本先算出来：左侧刻度带的宽度由它决定，而不是写死 34px。
   写死 34 的后果是"2,000"这类读数被裁掉左半截——数字越长越看不全，正好反了。
   axisFmt 由调用方给(负责缩写)，缺省用 fmt */
const axFmt=typeof cfg.axisFmt==='function'?cfg.axisFmt:fmt;
const tickTexts=[];
let tickW=0;
for(let ti=0;ti<plan.ticks.length;ti++){
const s=String(axFmt(plan.ticks[ti]));
tickTexts.push(s);
if(s.length>tickW)tickW=s.length;
}
/* 10px 字号下数字与字母的平均字宽约 6.2px，另留 11px 的右间隙；
   下限 34 保持一位数刻度时的原观感，上限 58 避免长文本把绘图区挤没 */
const padL=Math.max(34,Math.min(58,Math.ceil(tickW*6.2)+11));
/* 内容宽度：够铺就铺满容器，不够就按 GAP 拉长成可横向滚动的画布。
   只比容器宽一点（15% 以内）时仍然铺满：为了几像素的溢出让用户去滑一屏，
   不如把点距压紧几像素——14 个点在手机上正好属于这种情况 */
let contentW=n<2?availW:Math.max(availW,padL+PAD.r+(n-1)*GAP);
if(contentW>availW&&contentW<availW*1.15)contentW=availW;
const x0=padL, x1=Math.max(x0+1,contentW-PAD.r);
const yT=PAD.t, yB=Math.max(yT+1,h-PAD.b);
const xs=i=>n<2?(x0+x1)/2:x0+(x1-x0)*i/(n-1);
const ys=v=>yB-(yB-yT)*v/top;

/* redraw 会整体换掉 svg 与滚动层：先把旧节点上的监听摘掉，避免实例被外部持有时残留回调 */
if(inst.svg&&inst.onClick)inst.svg.removeEventListener('click',inst.onClick);
if(inst.scene&&inst.onScroll)inst.scene.removeEventListener('scroll',inst.onScroll);
/* 只有已经滚到过正确位置的实例才保留当前位置，首次（宽度还是兜底值）必须重新滚到最右 */
const prevScroll=inst.scrolled&&inst.scene?inst.scene.scrollLeft:null;
_chClear(mount);

/* 滚动层：主图比可视区宽时由它承接左右滑动；刻度层独立在外，滑动时保持不动 */
const scene=document.createElement('div');
scene.className='ch-scene';
const svg=_chSvg('svg');
svg.setAttribute('height',String(h));
svg.setAttribute('viewBox','0 0 '+contentW+' '+h);
/* 宽度必须用内联 px：外部样式里 .st-chart-plot svg{width:100%} 会把内容宽度压回视口宽 */
svg.style.width=contentW+'px';
svg.style.display='block';
scene.appendChild(svg);
const yax=document.createElement('div');
yax.className='ch-yax';
yax.style.width=padL+'px';
yax.style.height=h+'px';
const ysvg=_chSvg('svg');
ysvg.setAttribute('width',String(padL));
ysvg.setAttribute('height',String(h));
ysvg.setAttribute('viewBox','0 0 '+padL+' '+h);
ysvg.style.width=padL+'px';
ysvg.style.display='block';
yax.appendChild(ysvg);
mount.appendChild(scene);
mount.appendChild(yax);

inst.scene=scene;
inst.yax=yax;
inst.padL=padL;
inst.svg=svg;
inst.w=contentW;
inst.h=h;
inst.n=n;
svg.addEventListener('click',_chBindClick(inst));
/* 滑动时通知调用方收起浮动提示：手指离开后再按原位显示的提示会挡住图 */
inst.onScroll=function(){
if(typeof inst.cfg.onScroll==='function')inst.cfg.onScroll();
};
scene.addEventListener('scroll',inst.onScroll);
inst.xs=[];
inst.yT=yT;
inst.yB=yB;
inst.selPts=[];
inst.firstLine=null;
inst.guide=null;
inst.seriesColor=(series[0]&&series[0].color)||'var(--ink2)';

/* @endregion */
/* @region 网格与刻度绘制 */
/* 网格与 y 刻度：线色统一取 --line 再压到 55% 不透明度，主题切换时自动跟随，
   也不用再单独定义一层"网格色"；顶部与 0 两条同样画，保证刻度文字有落点。
   刻度文字画在固定层里，横向滑动时不会被滚走 */
for(let t=0;t<plan.ticks.length;t++){
const gy=ys(plan.ticks[t]);
const g=_chSvg('line');
g.setAttribute('x1',String(x0));
g.setAttribute('y1',String(gy));
g.setAttribute('x2',String(x1));
g.setAttribute('y2',String(gy));
g.setAttribute('class','ch-grid');
g.style.stroke='var(--line)';
g.style.strokeWidth='1';
g.style.opacity='.55';
svg.appendChild(g);
const tx=_chSvg('text');
tx.setAttribute('x',String(padL-5));
/* +3.5 是 10px 字号在基线上的视觉下沉量，让文字中线落在网格线上；
   不用 dominant-baseline：老 WebView 对它的支持不稳，文字会整体偏上 */
tx.setAttribute('y',String(gy+3.5));
tx.setAttribute('text-anchor','end');
tx.setAttribute('class','ch-tick');
tx.textContent=tickTexts[t];
ysvg.appendChild(tx);
}

/* 空数据（点数 < 2）：保留坐标系与刻度，只补一句居中提示，不抛错也不画孤线 */
if(n<2){
const tip=_chSvg('text');
tip.setAttribute('x',String((x0+x1)/2));
tip.setAttribute('y',String((yT+yB)/2+4));
tip.setAttribute('text-anchor','middle');
tip.setAttribute('class','ch-empty');
tip.style.fontSize='11px';
tip.style.fill='var(--ink2)';
tip.textContent='暂无数据';
svg.appendChild(tip);
_chScrollInit(inst,realW,prevScroll,scene);
return;
}

/* @endregion */
/* @region 曲线、面积与选中点绘制 */
/* 先算好每条系列的逐点坐标：曲线、面积、选中点、命中判定都要用同一套坐标，
   算一次存起来比各画各的更不容易错位 */
for(let i=0;i<n;i++)inst.xs[i]=xs(i);
const coords=[];
series.forEach(s=>{
const vs=s.values||[];
const px=[], py=[];
for(let i=0;i<n;i++){
px.push(inst.xs[i]);
py.push(ys(_chNum(vs[i])));
}
coords.push({px:px,py:py,color:s.color||'var(--good)',dash:!!s.dash});
});

/* 面积只在单系列且点数 >=3 时画：两条线时面积会互相遮挡，
   少于 3 个点连不成面，画出来只是块三角色斑；底边同样沿平滑曲线的首末点闭合 */
if(series.length===1&&n>=3){
const gid='ch-grad-'+(++gradUid);
const lg=_chSvg('linearGradient');
lg.setAttribute('id',gid);
lg.setAttribute('x1','0');
lg.setAttribute('y1','0');
lg.setAttribute('x2','0');
lg.setAttribute('y2','1');
/* 沿 bbox 竖直方向：贴近曲线的顶部 18% 浓，到底边归 0；
   面积只是辅助读趋势，浓在上部才不会压掉曲线的锐度。
   stop-color 走 style 是为了直接吃 var(--token)，主题切换自动跟随，不写死黑色 */
const s0=_chSvg('stop');
s0.setAttribute('offset','0%');
s0.style.stopColor=inst.seriesColor;
s0.style.stopOpacity='.18';
const s1=_chSvg('stop');
s1.setAttribute('offset','100%');
s1.style.stopColor=inst.seriesColor;
s1.style.stopOpacity='0';
lg.appendChild(s0);
lg.appendChild(s1);
const defs=_chSvg('defs');
defs.appendChild(lg);
svg.appendChild(defs);
let d=_chSmooth(coords[0].px,coords[0].py);
if(d)d+=' L '+_chR2(inst.xs[n-1])+' '+_chR2(yB)+' L '+_chR2(inst.xs[0])+' '+_chR2(yB)+' Z';
const area=_chSvg('path');
area.setAttribute('d',d);
area.setAttribute('class','ch-area');
/* 用渐变引用而非平铺色：面积色 = 系列色 × 透明度，深浅主题都不用另配 */
area.style.fill='url(#'+gid+')';
svg.appendChild(area);
}

/* 曲线：stroke-width 2 + 圆角连接。默认不画数据点——点密时光靠曲线就能读出形状，
   铺满圆点反而把线压成一条珠链；只有用户点选时该位置才浮出一个点（见 _chSelect） */
coords.forEach(c=>{
const p=_chSvg('path');
p.setAttribute('d',_chSmooth(c.px,c.py));
p.setAttribute('class','ch-line');
p.style.fill='none';
p.style.stroke=c.color;
p.style.strokeWidth='2';
p.style.strokeLinejoin='round';
p.style.strokeLinecap='round';
if(c.dash)p.style.strokeDasharray='4 4';
svg.appendChild(p);
if(!inst.firstLine)inst.firstLine=p;
});

/* 选中点：每条系列一个，默认半径 0 不可见，_chSelect 时定位并显出 */
coords.forEach(c=>{
const pt=_chSvg('circle');
pt.setAttribute('r','0');
pt.setAttribute('class','ch-sel');
pt.style.fill=c.color;
pt.style.stroke='var(--surface)';
pt.style.strokeWidth='2';
pt.style.opacity='0';
pt.style.pointerEvents='none';
svg.appendChild(pt);
inst.selPts.push({el:pt,py:c.py});
});

/* x 标签稀疏：按可用宽度每 64px 一个，最多 12 个，首尾必显示；
   64px 是 10px 字号下「10月」这类短标签不互相压住的经验值。
   内容变宽后标签密度按内容宽算，滑动时不会出现半屏空白 */
const maxLabels=Math.max(2,Math.min(12,Math.floor((x1-x0)/64)));
const step=Math.ceil(n/maxLabels);
const keep=[];
for(let i=0;i<n;i++){
if(i!==0&&i!==n-1&&i%step!==0)continue;
/* 末位标签是强制项：与它挨得太近的前一个直接让位，
   否则手机上「10月」和「11月」会叠成一团；48px 是 10px 字号下带年份前缀短标签的安全间距 */
if(i===n-1&&keep.length){
const prev=keep[keep.length-1];
if(inst.xs[i]-inst.xs[prev]<48)keep.pop();
}
keep.push(i);
}
for(let k=0;k<keep.length;k++){
const i=keep[k];
const lab=_chSvg('text');
/* 首尾标签贴边对齐:居中对齐会让最后一个标签有一半伸出 viewBox 被裁掉 */
const edge=i===0?'start':(i===n-1?'end':'middle');
lab.setAttribute('x',String(i===0?x0:(i===n-1?x1:inst.xs[i])));
lab.setAttribute('y',String(h-6));
lab.setAttribute('text-anchor',edge);
lab.setAttribute('class','ch-xlab');
lab.style.fontSize='10px';
lab.style.fill='var(--ink2)';
lab.textContent=labels[i]==null?'':String(labels[i]);
svg.appendChild(lab);
}

/* 重绘后还原选中态：用户切主题/转屏/切口径时，选中的点不应丢失 */
if(inst.sel>=0&&inst.sel<n)_chSelect(inst,inst.sel);
_chScrollInit(inst,realW,prevScroll,scene);
};
/* @endregion */
/* @region 滚动定位初始化 */
/* 滚动位置：首次（或容器刚有真实宽度）滚到最右——最新一期永远在右手边，
   用户打开统计页第一眼看到的就是当下；之后的重绘保持用户当前位置 */
const _chScrollInit=(inst,realW,prevScroll,scene)=>{
if(!realW||!scene)return;
if(prevScroll===null)scene.scrollLeft=scene.scrollWidth-scene.clientWidth;
else scene.scrollLeft=prevScroll;
inst.scrolled=true;
};
/* @endregion */

/* @region 选中态与点击 */
/* 命中判定：按"离哪个点的 x 最近"反算索引，而不是给每个点盖一个 r=10 的透明热区。
   30 天视图 30 个点、1 年视图 52 个周桶，容器宽 300px 时点距只有 5~10px，
   20px 直径的热区会互相压住，点击只会落到最后 append 的那个点上——看着像"点哪儿都选末尾"。
   改成 svg 级单次判定后每个点独占一段连续区间，52 个点也不会误命中。
   内容比视口宽时 svg 会横向滚动，getBoundingClientRect().left 已经是滚动后的位置，
   所以点距与索引都按内容坐标算，滚动多少都不影响命中 */
function _chHitIndex(inst,e){
const xs=inst.xs||[];
const n=xs.length;
if(n<2)return -1;/* 空数据 / 单点没有"最近"可言，直接不触发 */
const svg=inst.svg;
if(!svg||typeof svg.getBoundingClientRect!=='function')return -1;
const rc=svg.getBoundingClientRect();
const w=inst.w,h=inst.h;
if(!rc||!(rc.width>0)||!(rc.height>0)||!(w>0)||!(h>0))return -1;
const scale=Math.min(rc.width/w,rc.height/h);
if(!(scale>0))return -1;
const cx=Number(e&&e.clientX);
if(!isFinite(cx))return -1;/* 键盘触发的 click 没有坐标，不当成点选 */
const offX=(rc.width-w*scale)/2;
const vx=(cx-rc.left-offX)/scale;
const dx=xs[1]-xs[0];
if(!(dx>0))return 0;/* 点距退化（容器极窄）时只认首点，避免除 0 */
let i=Math.round((vx-xs[0])/dx);
if(i<0)i=0;
if(i>n-1)i=n-1;
return i;
}
/* svg 级 click：闭包只建一次、每次重绘换新 svg 时复用同一引用；
   destroy 要按同一函数引用解绑，所以不能用渲染时现造的匿名函数 */
function _chBindClick(inst){
if(inst.onClick)return inst.onClick;
inst.onClick=function(e){
const i=_chHitIndex(inst,e);
if(i<0)return;
/* 与 pick(i) 的唯一区别是"要不要回调 onPick"：这里是用户点，选完必须通知调用方；
   pick(i) 是程序化选中，回调会让调用方把恢复选中误当成新点击 */
_chSelect(inst,i);
if(typeof inst.cfg.onPick==='function')inst.cfg.onPick(i,e.clientX,e.clientY);
};
return inst.onClick;
}
/* 选中态：该 x 处浮出每条系列的点（r=4）并画一条垂直虚线参考；
   guide 插到第一条曲线之前，让虚线压在曲线之下，不把曲线切断 */
function _chSelect(inst,i){
if(!inst.svg)return;
(inst.selPts||[]).forEach(p=>{
p.el.setAttribute('r','0');
p.el.style.opacity='0';
});
if(inst.guide&&inst.guide.parentNode)inst.guide.parentNode.removeChild(inst.guide);
inst.guide=null;
const gx=inst.xs&&inst.xs[i];
if(gx!==undefined){
const g=_chSvg('line');
g.setAttribute('class','ch-guide');
g.setAttribute('x1',String(gx));
g.setAttribute('x2',String(gx));
g.setAttribute('y1',String(inst.yT));
g.setAttribute('y2',String(inst.yB));
g.style.stroke=inst.seriesColor||'var(--ink2)';
g.style.strokeWidth='1';
g.style.strokeDasharray='3 3';
g.style.opacity='.55';
inst.svg.insertBefore(g,inst.firstLine||null);
inst.guide=g;
(inst.selPts||[]).forEach(p=>{
const y=p.py&&p.py[i];
if(y===undefined)return;
p.el.setAttribute('cx',String(gx));
p.el.setAttribute('cy',String(y));
p.el.setAttribute('r','4');
p.el.style.opacity='1';
});
}
inst.sel=i;
}
/* @endregion */

/* @region 尺寸变化与实例生命周期 */
/* 去抖 160ms：横竖屏切换会连发多次 resize，逐次重画既卡也会闪；
   160ms 是"转屏动画结束"的常用阈值 */
const _chOnResize=()=>{
if(rzTimer)clearTimeout(rzTimer);
rzTimer=setTimeout(()=>{
rzTimer=0;
/* 只重画仍挂在文档中的图表：面板切走时 mount 会脱离文档，
   对不可见节点读 clientWidth 只会拿到 0，白算一次还可能把图挤成兜底宽度 */
INSTANCES.forEach(inst=>{
if(inst.mount&&inst.mount.isConnected)inst.redraw();
});
},160);
};
const _chTrack=inst=>{
INSTANCES.push(inst);
if(INSTANCES.length===1)window.addEventListener('resize',_chOnResize);
};
/* 最后一个实例销毁时才解绑共享监听；单个图表 destroy 时监听不能拆，
   否则同页其它图表就再也收不到 resize */
const _chUntrack=inst=>{
const i=INSTANCES.indexOf(inst);
if(i>=0)INSTANCES.splice(i,1);
if(!INSTANCES.length){
window.removeEventListener('resize',_chOnResize);
if(rzTimer){
clearTimeout(rzTimer);
rzTimer=0;
}
}
};
/* @endregion */

/* @region 对外 API */
/* 对外入口：按契约固定返回 { redraw, pick, destroy }，
   内部状态都收在闭包里，除 window.StatsChart 外不向全局暴露任何名称 */
const line=(mount,cfg)=>{
const inst={
mount:mount,
cfg:cfg||{},
scene:null,
yax:null,
svg:null,
xs:[],
yT:0,
yB:0,
n:0,
selPts:[],
firstLine:null,
guide:null,
sel:-1,
scrolled:false,
seriesColor:'var(--ink2)',
w:0,
h:0,
onClick:null,
onScroll:null
};
inst.redraw=()=>_chRender(inst);
inst.pick=i=>{
/* pick 只做高亮、不回调 onPick：程序化选中（如恢复上次查看的点位）不该被当成用户点击 */
if(typeof i!=='number'||i<0||i>=(inst.xs?inst.xs.length:0))return;
_chSelect(inst,i);
};
inst.destroy=()=>{
_chUntrack(inst);
if(inst.svg&&inst.onClick)inst.svg.removeEventListener('click',inst.onClick);
if(inst.scene&&inst.onScroll)inst.scene.removeEventListener('scroll',inst.onScroll);
inst.onClick=null;
inst.onScroll=null;
if(inst.guide&&inst.guide.parentNode)inst.guide.parentNode.removeChild(inst.guide);
inst.guide=null;
const m=inst.mount;
inst.mount=null;
inst.svg=null;
inst.scene=null;
inst.yax=null;
inst.selPts=[];
inst.firstLine=null;
inst.xs=[];
inst.sel=-1;
if(m)_chClear(m);
};
_chTrack(inst);
_chRender(inst);
return inst;
};
window.StatsChart={line:line};
/* @endregion */
})();
