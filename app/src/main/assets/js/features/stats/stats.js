/*
* @file       js/features/stats/stats.js
* @description 数据统计：范围筛选、仪表盘渲染与趋势交互
* @version     3.4.2
*/
'use strict';
/* @region 模块说明 */
/* 统计页的渲染层:自己不掌握任何口径,只向 StatsData 要数、把数画成人能看懂的样子。
   版面从"一堆卡片"收敛成四段:
   概览(这个范围里发生了什么) -> 习惯(我是怎么用的) -> 日历(具体哪天写了) -> 分布(内容长什么样)。
   三条硬约束:
   1) 数字不再自带小字注释:解释改成"长按才出现",让默认视图干净可扫读;
   2) 所有范围都由顶部一个下拉决定,页面内不再出现"近 N 周"这类写死的上限;
   3) 趋势只保留一个曲线区,口径由第二个下拉切换,避免七个小图各说各话。 */
/* @endregion */

/* @region 基础工具 */
/* 千分位:1234567 → 1,234,567 */
function _fmtNum(n){
var v=Math.round(Number(n)||0);
return String(v).replace(/\B(?=(\d{3})+(?!\d))/g,',');
}
/* 字节 → 人类可读 */
function _fmtBytes(bytes){
var b=Number(bytes)||0;
if(b<1024)return b+' B';
if(b<1024*1024)return (b/1024).toFixed(b<10240?1:0)+' KB';
return (b/1024/1024).toFixed(b<10485760?1:0)+' MB';
}
/* 相对时间:今天/昨天/N 天前/日期 */
function _fmtWhen(ts){
if(!ts)return '暂无';
var now=new Date();
var d=new Date(ts);
var a=new Date(now.getFullYear(),now.getMonth(),now.getDate()).getTime();
var b=new Date(d.getFullYear(),d.getMonth(),d.getDate()).getTime();
var diff=Math.round((a-b)/864e5);
if(diff<=0)return '今天';
if(diff===1)return '昨天';
if(diff<30)return (typeof t==='function'?t('{n} 天前',{n:diff}):(diff+' 天前'));
return d.getFullYear()+'/'+pad(d.getMonth()+1)+'/'+pad(d.getDate());
}
/* 有符号数字:净增/净减要一眼看出方向 */
function _fmtSigned(n){
var v=Math.round(Number(n)||0);
if(v>0)return '+'+_fmtNum(v);
if(v<0)return '-'+_fmtNum(-v);
return '0';
}
/* @endregion */

/* @region 我的页面概览 */
/* 身份区那两枚总数字只写一次,统计页不再重复"总字数/总篇数" */
function syncDataStat(){
/* 统计模块是可选装配:入口页面若没加载 statsData.js,
   这里必须静默退出而不是抛错 —— 否则调用方(我的页初始化、设置面板打开)
   会被一处 ReferenceError 中断,表现为"点我的/设置毫无反应" */
if(typeof StatsData!=='object'||!StatsData)return;
var fw=document.getElementById('meFactWords');
var fn=document.getElementById('meFactNotes');
if(fw)fw.textContent=_fmtNum(StatsData.totalWords());
if(fn){
var n=0;
notes.forEach(function(it){if(!it.trashed)n++;});
fn.textContent=_fmtNum(n);
}
}
/* @endregion */

/* @region 渲染片段 */
/* 指标瓷砖:只有标签与大数字,解释挂在 data-desc 上由长按带出 */
/* 趋势图最多画几个点:按绘图区可用宽度除以 12px 点距算,
   保证圆点(直径 6px)两两不粘连;取不到宽度时退回 40 */
function _stMaxPoints(){
var body=document.getElementById('meStatsBody');
var w=body?body.clientWidth:0;
if(!(w>80))w=window.innerWidth||0;
if(!(w>80))return 40;
return Math.max(5,Math.floor(w/12));
}
function _stTile(lab,val,desc){
return '<div class="st-tile" role="note" aria-label="'+esc(lab+' '+val)+'" data-desc="'+esc(desc||'')+'">'+
'<span class="st-tile-lab">'+esc(lab)+'</span>'+
'<b class="st-tile-val">'+esc(String(val))+'</b>'+
'</div>';
}
function _stTiles(items){
var html='<div class="st-tiles">';
items.forEach(function(it){html+=_stTile(it.lab,it.val,it.desc);});
return html+'</div>';
}
/* 行式指标:标签在左、数值在右,用于可枚举的清单类数据 */
function _stRow(lab,val){
return '<div class="stats-row"><span class="stats-lab">'+esc(lab)+'</span>'+
'<span class="stats-val">'+esc(String(val))+'</span></div>';
}
/* 分组:标题在卡片外,内容装进卡片;extra 用于放分组级工具(如趋势口径下拉) */
function _stSec(title,inner,sub,id,extra){
return '<section class="st-sec"'+(id?' id="'+id+'"':'')+'>'+
'<div class="st-sec-head"><h3 class="st-sec-t">'+esc(title)+'</h3>'+(extra||'')+'</div>'+
(sub?'<div class="st-sec-sub">'+esc(sub)+'</div>':'')+
'<div class="st-card">'+inner+'</div>'+
'</section>';
}
/* 公共下拉:复用 controls.css 的 .dropdown/.dd-btn/.menu/.mo,
   与项目其它下拉保持同一套交互(点击切换、外部按下关闭、返回键由 cascade 兜底) */
function _stDrop(id,ico,items,cur){
var txt='';
/* 文案走一次 t():下拉的 label 是写死的业务常量(近 1 年/全部),
   不能指望 DOM 层事后翻译——语言切换只重绘已挂载的节点,
   这个下拉在某些入口是懒渲染的,错过扫一遍就永远停在中文 */
items.forEach(function(it){if(it.id===cur)txt=(typeof t==='function'?t(it.label):it.label);});
var html='<div class="dropdown st-drop" id="'+id+'">'+
'<button class="dd-btn ripple" type="button" id="'+id+'Btn" aria-haspopup="true" aria-expanded="false">'+
'<span data-ico="'+ico+'"></span>'+
'<span class="dd-txt" id="'+id+'Txt">'+esc(txt)+'</span>'+
'<span class="chev" data-ico="chev"></span>'+
'</button>'+
'<div class="menu" role="menu">';
items.forEach(function(it){
var lb=(typeof t==='function'?t(it.label):it.label);
html+='<button class="mo ripple'+(it.id===cur?' is-on':'')+'" type="button" role="menuitem" data-value="'+it.id+'">'+
'<span data-ico="check"></span>'+esc(lb)+'</button>';
});
return html+'</div></div>';
}
/* y 轴刻度读数：轴上一格只用来"看量级",不承载精确值。
   超过三位数换成 K/M/B 简写，否则 12,345 这类读数会把左侧刻度带挤宽、还会被裁掉；
   整数位不补 .0（"2K" 比 "2.0K" 干净），一位小数足够分辨 */
function _fmtAxis(v){
var n=Number(v);
if(!isFinite(n))return '0';
var a=Math.abs(n);
if(a<1000)return String(n);
var base=a>=1e9?1e9:(a>=1e6?1e6:1e3);
var unit=a>=1e9?'B':(a>=1e6?'M':'K');
var q=Math.round(n/base*10)/10;
return String(q)+unit;
}
/* @endregion */

/* @region 分区构建 */
/* 顶部工具条:整页唯一的"看多大范围"开关 */
function _buildToolbar(){
var prefs=StatsData.prefs();
return '<div class="st-bar"><span class="st-bar-lab">统计范围</span>'+
_stDrop('stRange','clock',StatsData.RANGES,prefs.range)+
'</div>';
}
/* 概览:回答"这个范围里发生了什么" */
function _buildSummary(){
var prefs=StatsData.prefs();
var s=StatsData.summary(prefs.range);
var items=[
{lab:'新建篇数',val:_fmtNum(s.created)+' 篇',desc:'所选范围内新建的笔记数量，不含回收站。'},
{lab:'字数净增',val:_fmtSigned(s.net),desc:'所选范围内的字数净变化：新建与增写计入，删减与删除扣除。'},
{lab:'日均字数',val:_fmtSigned(s.perDay),desc:'字数净增平均到每天的数值，四舍五入。'},
{lab:'活跃天数',val:_fmtNum(s.activeDays)+' 天',desc:'所选范围内有新建或编辑的自然日数量。'}
];
/* 搬进隐私系统的笔记在主系统里不留任何痕迹:
   统计记录(字数基线、新建篇数、首见时间)在搬入时已整体搬进停放表,
   账本与界面上都不会再有它们。这里不再列"另有 N 篇"这类去处说明 ——
   移入隐私的语义是"整体搬走",主系统不该留下未完成的痕迹。 */
return _stSec('概览',_stTiles(items)+
_stRow('最近编辑',_fmtWhen(s.lastEdit))+
_stRow('首篇记录',s.firstAt?_fmtWhen(s.firstAt):'暂无'),
s.hasData?((typeof t==='function'?t('共 {n} 天',{n:_fmtNum(s.days)}):('共 '+_fmtNum(s.days)+' 天'))):'还没有记录','st-summary');
}
/* 习惯:回答"我是怎么用它的" */
function _buildHabit(){
var prefs=StatsData.prefs();
var h=StatsData.habit(prefs.range);
var items=[
{lab:'连续记录',val:h.streak+' 天',desc:'截至今天的连续记录天数；今天尚未记录时从昨天往前算。'},
{lab:'最长连续',val:h.longest+' 天',desc:'历史上连续记录时间最长的一段。'},
{lab:'活跃率',val:h.rate+'%',desc:'所选范围内有记录的天数占全部天数的比例。'},
{lab:'平均每篇',val:_fmtNum(h.avgWords)+' 字',desc:'全部笔记的平均字数（标题加正文，不含空白）。'}
];
return _stSec('记录习惯',_stTiles(items)+
_stRow('今日',h.todayDone?'已记录':'尚未记录')+
_stRow('累计记录',(typeof t==='function'?t('{n} 天',{n:_fmtNum(h.totalDays)}):(_fmtNum(h.totalDays)+' 天'))),
'','st-habit');
}
/* 活跃日历:范围无上限,最早一条记录那天就是左边界 */
/* 活跃日历格子的文案:说的是"这天写了多少",不是"记了几篇" */
function _stDayTip(rw){
if(!rw)return '这天没有写作记录';
var p=Math.round(rw.p||0),m=Math.round(rw.m||0),mi=Math.round(rw.min||0);
if(!p&&!m&&mi<=0)return '这天没有写作记录';
var t=(typeof t==='function'?t('写 {n} 字',{n:_fmtNum(p)}):('写 '+_fmtNum(p)+' 字'));
if(m>0)t+=(typeof t==='function'?t(' · 删 {n} 字',{n:_fmtNum(m)}):(' · 删 '+_fmtNum(m)+' 字'));
if(mi>0)t+=(typeof t==='function'?t(' · {n} 分钟',{n:_fmtNum(mi)}):(' · '+_fmtNum(mi)+' 分钟'));
return t;
}
function _buildHeat(){
var prefs=StatsData.prefs();
var d=StatsData.days(prefs.range);
var today=StatsData.today();
var dow=(new Date(d.from).getDay()+6)%7;
var startMonday=d.from-dow*864e5;
var lastMonday=today-((new Date(today).getDay()+6)%7)*864e5;
var cells='';
var cur=startMonday;
var guard=0;
while(cur<=lastMonday&&guard++<5200){
for(var i=0;i<7;i++){
var t=cur+i*864e5;
if(t>today){cells+='<span class="hm-cell is-empty"></span>';continue;}
var cnt=d.map.get(t)||0;
var lv=cnt===0?0:cnt<=1?1:cnt<=3?2:cnt<=6?3:4;
/* 格子的深浅是"当天写了多少"的强度,不是篇数:
   报成"N 篇"会让人以为一天能记下好几篇(实际一天通常只有一篇在动) */
var _rw=(d.raw&&d.raw[t])||{p:0,m:0,min:0};
var tipTxt=_stDayTip(_rw);
var tip=new Date(t).getFullYear()+'/'+pad(new Date(t).getMonth()+1)+'/'+pad(new Date(t).getDate())+' · '+tipTxt;
/* data-full / data-cnt 供点击详情读：格子上只有颜色与 title，
   触屏没有 hover，title 永远出不来 */
cells+='<span class="hm-cell hm-lv'+lv+'" data-full="'+new Date(t).getFullYear()+'/'+pad(new Date(t).getMonth()+1)+'/'+pad(new Date(t).getDate())+'" data-cnt="'+cnt+'" data-tip="'+esc(tipTxt)+'" title="'+tip+'" aria-label="'+tip+'"></span>';
}
cur+=7*864e5;
}
var weeks=Math.max(1,Math.round((lastMonday-startMonday)/6048e5)+1);
return _stSec('活跃日历',
'<div class="heatmap"><div class="heatmap-grid">'+cells+'</div>'+
'<div class="hm-legend"><span>少</span>'+
'<i class="hm-cell hm-lv0"></i><i class="hm-cell hm-lv1"></i>'+
'<i class="hm-cell hm-lv2"></i><i class="hm-cell hm-lv3"></i><i class="hm-cell hm-lv4"></i>'+
'<span>多</span></div></div>',
(typeof t==='function'?t('共 {n} 周 · 颜色越深当天写得越多',{n:_fmtNum(weeks)}):('共 '+_fmtNum(weeks)+' 周 · 颜色越深当天写得越多')),'st-heat');
}
/* 趋势:一个曲线区 + 一个口径下拉,口径由下拉切换而不是七张小图 */
function _buildTrend(prefs,data){
var extra=_stDrop('stMetric','stats',StatsData.METRICS,prefs.metric);
return _stSec('趋势',_trendShell(),_trendSubText(data),'st-trend',extra);
}
function _trendSubText(data){
var stepText=data.step==='day'?'按日统计':(data.step==='week'?'按周统计':'按月统计');
if(data.empty)return (typeof t==='function'?t('{s} · 还没有数据',{s:stepText}):(stepText+' · 还没有数据'));
return (typeof t==='function'?t('{s} · 共 {n} 个数据点 · 点按曲线查看明细',{s:stepText,n:_fmtNum(data.spots.length)}):(stepText+' · 共 '+_fmtNum(data.spots.length)+' 个数据点 · 点按曲线查看明细'));
}
function _trendShell(){
return '<div class="st-chart">'+
'<div class="st-chart-legend" id="stTrendLegend"></div>'+
'<div class="st-chart-plot" id="stTrendPlot"></div>'+
'<div class="st-detail" id="stTrendDetail" hidden></div>'+
'</div>';
}
/* 标签分布:全量、按使用次数降序,条形长度相对第一名 */
function _buildTags(){
var t=StatsData.tags();
var prefs=StatsData.prefs();
var sub=t.kinds?(typeof t==='function'?t('按使用次数排序 · 共 {n} 个标签',{n:_fmtNum(t.kinds)}):('按使用次数排序 · 共 '+_fmtNum(t.kinds)+' 个标签')):'';
if(!t.items.length){
return _stSec('标签分布','<div class="stats-empty">还没有给笔记打标签。打上标签后，这里会按使用次数排出你的分类分布。</div>','','st-tags');
}
var max=t.items[0].count;
/* 轴行与数据行共用一套三列 grid(标签/条形区/次数),轴上的 0 与最大值才能贴着条形区的两端;
   轴只标 0 与第一名,中间靠竖网格自己读数——刻度越多越吵,不如让条形本身说话 */
var html='<div class="st-bars">'+
'<div class="st-bars-axis" aria-hidden="true">'+
'<span class="st-bars-axis-lab">标签</span>'+
'<span class="st-bars-axis-mid"><i>0</i><i>'+_fmtNum(max)+'</i></span>'+
'<span class="st-bars-axis-val">次数</span>'+
'</div>';
t.items.forEach(function(it,i){
var w=max>0?Math.round(it.count/max*100):0;
if(w<2&&it.count>0)w=2;
var share=t.total>0?Math.round(it.count/t.total*100):0;
html+='<div class="st-bar'+(i<3?' is-top':'')+'" data-tag="'+esc('#'+it.tag)+'" data-cnt="'+it.count+'" data-share="'+share+'">'+
'<span class="st-bar-lab" title="'+esc('#'+it.tag)+'">'+esc('#'+it.tag)+'</span>'+
'<div class="st-bar-track"><i class="st-bar-fill" style="width:'+w+'%"></i></div>'+
'<div class="st-bar-val">'+_fmtNum(it.count)+'<span class="st-bar-pct">'+share+'%</span></div>'+
'</div>';
});
return _stSec('标签分布',html+'</div>',sub,'st-tags');
}
/* 图片与存储:需要读 IndexedDB,占用数异步补齐 */
function _buildStore(){
var imgCount=0;
notes.forEach(function(n){
if(n.trashed)return;
var body=n.body||'';
var re=/!\[[^\]]*\]\((asset:|data:image\/)/g;
var m;
while((m=re.exec(body))!==null)imgCount++;
});
return _stSec('图片与存储',
_stRow('正文图片',(typeof t==='function'?t('{n} 张',{n:_fmtNum(imgCount)}):(_fmtNum(imgCount)+' 张')))+
'<div class="stats-row"><span class="stats-lab">图片占用</span>'+
'<span class="stats-val" id="statsAssetSize">统计中…</span></div>',
'','st-store');
}
/* 归档状态 */
function _buildArchive(){
var isPrivacy=typeof window.__PRIVACY_MODE__!=='undefined'&&window.__PRIVACY_MODE__;
var pinned=0;
var fav=0;
var trashed=0;
notes.forEach(function(n){
if(n.trashed){trashed++;return;}
if(n.pinned)pinned++;
if(n.fav)fav++;
});
var mailCount=0;
if(!isPrivacy&&typeof mails!=='undefined'){
mails.forEach(function(m){if(!m.trashed)mailCount++;});
}
return _stSec('归档状态',
_stRow('置顶',(typeof t==='function'?t('{n} 篇',{n:_fmtNum(pinned)}):(_fmtNum(pinned)+' 篇')))+
_stRow('收藏',(typeof t==='function'?t('{n} 篇',{n:_fmtNum(fav)}):(_fmtNum(fav)+' 篇')))+
_stRow('回收站',(typeof t==='function'?t('{n} 篇',{n:_fmtNum(trashed)}):(_fmtNum(trashed)+' 篇')))+
(isPrivacy?'':_stRow('邮件',(typeof t==='function'?t('{n} 封',{n:_fmtNum(mailCount)}):(_fmtNum(mailCount)+' 封')))),
'','st-archive');
}
/* 隐私空间提示:两套系统的数据完全独立,必须讲清楚。
   但"讲一次"就够了——常驻横幅会一直被用户当成干扰,
   所以带关闭按钮,关掉后记进偏好(statsPrefs.bannerOff),下次不再出现 */
function _stPrivacyBanner(){
if(!(typeof window.__PRIVACY_MODE__!=='undefined'&&window.__PRIVACY_MODE__))return '';
if(StatsData.prefs().bannerOff)return '';
return '<div class="privacy-stats-banner" id="stPrivacyBanner">'+
'<span class="psb-txt">隐私空间的统计与主系统彼此独立</span>'+
'<button class="psb-x ripple" id="stPrivacyBannerX" title="不再显示" aria-label="关闭提示">'+
'<span data-ico="x"></span></button></div>';
}
function _stDismissBanner(){
StatsData.savePrefs({bannerOff:true});
var b=document.getElementById('stPrivacyBanner');
if(b){b.style.opacity='0';b.style.transform='translateY(-4px)';
setTimeout(function(){if(b.parentNode)b.parentNode.removeChild(b);},180);}
toast('已关闭，不再显示此提示');
}
/* @endregion */

/* @region 趋势图表与详情 */
let _stChart=null;
let _stHeatTimer=0;
let _stTrendData=null;
let _stPickIndex=-1;
let _stRedrawTimer=0;
/* 活跃日历默认停在最新一列:时间轴从左到右是"旧的"到"新的",
   打开就停在很多周以前没有意义——用户关心的是眼前这段。
   容器刚插入时宽度可能还是 0(浮层还没完成入场),所以补一次延时调用 */
function _stHeatScroll(){
var grid=document.querySelector('#meStatsBody .heatmap-grid');
if(!grid)return;
var max=grid.scrollWidth-grid.clientWidth;
if(max>0)grid.scrollLeft=max;
}
/* 图例:变更口径有两条线,必须让人分清颜色含义 */
function _stLegend(data){
return data.series.map(function(ser){
var cls=ser.key==='plus'?' is-plus':(ser.key==='minus'?' is-minus':'');
return '<span class="st-lg"><i class="st-lg-dot'+cls+'"></i>'+esc(ser.name)+'</span>';
}).join('');
}
/* 挂载图表:overlay 刚显示时容器宽度可能还是 0,
   因此挂载后补一次延时重绘,让曲线在真正可见后再按真实宽度排版 */
function _stMountTrend(data){
var host=document.getElementById('stTrendPlot');
if(!host)return;
_stTrendData=data;
_stPickIndex=-1;
if(_stChart){_stChart.destroy();_stChart=null;}
var legend=document.getElementById('stTrendLegend');
if(legend)legend.innerHTML=_stLegend(data);
if(typeof StatsChart==='undefined'||!StatsChart||typeof StatsChart.line!=='function'){
host.innerHTML='<div class="stats-hint">图表组件未加载</div>';
return;
}
/* 高度跟着宽度走:宽屏单栏时 1472px 宽只给 180px 高,折线会被压成一条扁带;
   按 0.34 的比例算并钳在 170~250,手机 349px 宽仍是 170 的紧凑高度 */
var hw=host.clientWidth||0;
var hh=hw>80?Math.max(170,Math.min(250,Math.round(hw*0.34))):180;
_stChart=StatsChart.line(host,{
labels:data.labels,
series:data.series,
fmt:function(v){return _fmtNum(v);},
/* 轴读数用缩写版：2,000 → 2K。详情与提示仍用完整千分位，读数场景不同 */
axisFmt:function(v){return _fmtAxis(v);},
height:hh,
onPick:function(i,x,y){_stPick(i,x,y);},
/* 横向滑动时收起提示:提示是按点击坐标定位的,图表一滚动它就悬在错误的位置上 */
onScroll:function(){_stHideTip();}
});
/* 默认选中最后一个点:打开页面就能看到最新一期数据 */
if(data.spots.length)_stPick(data.spots.length-1,0,0,true);
if(_stRedrawTimer)clearTimeout(_stRedrawTimer);
_stRedrawTimer=setTimeout(function(){
_stRedrawTimer=0;
if(_stChart)_stChart.redraw();
if(_stPickIndex>=0)_stPick(_stPickIndex,0,0,true);
},80);
}
/* 点选曲线档:更新详情条 + 浮层提示 */
function _stPick(i,cx,cy,silent){
var data=_stTrendData;
if(!data||!data.spots[i])return;
_stPickIndex=i;
var spot=data.spots[i];
if(_stChart)_stChart.pick(i);
var detail=document.getElementById('stTrendDetail');
if(detail){
detail.innerHTML=_stDetailHtml(data,spot);
detail.hidden=false;
}
if(silent||!cx||!cy)_stHideTip();
else _stShowTip(data,spot,cx,cy);
}
function _stDetailHtml(data,spot){
var parts=['<span class="st-detail-t">'+esc(spot.full)+'</span>'];
if(data.metric.id==='change'){
parts.push('<span>增量 <b>'+_fmtNum(spot.plus)+'</b></span>');
parts.push('<span>删减 <b>'+_fmtNum(spot.minus)+'</b></span>');
parts.push('<span>净增 <b>'+_fmtSigned(spot.net)+'</b></span>');
}else if(data.metric.id==='words'){
parts.push('<span>累计 <b>'+_fmtNum(spot.words)+'</b> 字</span>');
parts.push('<span>本期新建 <b>'+_fmtNum(spot.created)+'</b> 篇</span>');
}else if(data.metric.id==='minutes'){
parts.push('<span>写作 <b>'+_fmtNum(spot.minutes)+'</b> 分钟</span>');
}else if(data.metric.id==='active'){
parts.push('<span>活跃 <b>'+_fmtNum(spot.active)+'</b> 天</span>');
}else{
parts.push('<span>新建 <b>'+_fmtNum(spot.created)+'</b> 篇</span>');
}
return parts.join('');
}
/* @endregion */

/* @region 长按说明与浮层 */
let _stDescEl=null;
let _stTipEl=null;
let _stLpTimer=0;
let _stLpEl=null;
let _stLpX=0;
let _stLpY=0;
function _stFloater(id,cls,inner){
var el=document.createElement('div');
el.id=id;
el.className=cls;
el.innerHTML=inner;
document.body.appendChild(el);
return el;
}
function _stDesc(){
if(_stDescEl&&document.body.contains(_stDescEl))return _stDescEl;
_stDescEl=_stFloater('stDesc','st-desc','<b class="st-desc-t"></b><span class="st-desc-b"></span>');
return _stDescEl;
}
function _stTip(){
if(_stTipEl&&document.body.contains(_stTipEl))return _stTipEl;
_stTipEl=_stFloater('stTip','st-tip','<b class="st-tip-t"></b><span class="st-tip-b"></span>');
return _stTipEl;
}
/* 长按才出解释:默认视图不再被小字注释塞满 */
function _stShowDesc(tile){
var d=_stDesc();
var lab=tile.querySelector('.st-tile-lab');
var val=tile.querySelector('.st-tile-val');
var text=tile.getAttribute('data-desc')||'';
if(!text)return;
d.querySelector('.st-desc-t').textContent=(lab?lab.textContent:'')+(val?' · '+val.textContent:'');
d.querySelector('.st-desc-b').textContent=text;
d.classList.add('open');
if(typeof settings!=='undefined'&&settings&&settings.vibrate&&navigator.vibrate){
try{navigator.vibrate(18);}catch(_e){}
}
if(typeof positionMenuAtAnchor==='function'){
/* 不传约束域:浮层是 body 下的 fixed 元素,以视口为域才与它的定位坐标系一致。
   若改传 #meOverlay,一旦该层还在 translateX 过渡中(打开后 260ms 内),
   传来的矩形就在视口外,浮层会被推到屏幕右侧之外 */
positionMenuAtAnchor(d,tile);
}
}
function _stHideDesc(){
if(_stDescEl)_stDescEl.classList.remove('open');
}
function _stShowTip(data,spot,cx,cy){
var t=_stTip();
var body='';
if(data.metric.id==='change')body=(typeof t==='function'?t('增量 {n} · 删减 {m}',{n:_fmtNum(spot.plus),m:_fmtNum(spot.minus)}):('增量 '+_fmtNum(spot.plus)+' · 删减 '+_fmtNum(spot.minus)));
else if(data.metric.id==='words')body=(typeof t==='function'?t('累计 {n} 字',{n:_fmtNum(spot.words)}):('累计 '+_fmtNum(spot.words)+' 字'));
else if(data.metric.id==='minutes')body=(typeof t==='function'?t('写作 {n} 分钟',{n:_fmtNum(spot.minutes)}):('写作 '+_fmtNum(spot.minutes)+' 分钟'));
else if(data.metric.id==='active')body=(typeof t==='function'?t('活跃 {n} 天',{n:_fmtNum(spot.active)}):('活跃 '+_fmtNum(spot.active)+' 天'));
else body=(typeof t==='function'?t('新建 {n} 篇',{n:_fmtNum(spot.created)}):('新建 '+_fmtNum(spot.created)+' 篇'));
t.querySelector('.st-tip-t').textContent=spot.full;
t.querySelector('.st-tip-b').textContent=body;
t.classList.add('open');
if(typeof positionMenuAtPoint==='function'){
/* 不传约束域:fixed 元素本就在视口坐标系里,#meOverlay 开合动画期间矩形可能整块在视口外 */
 positionMenuAtPoint(t,cx,cy);
}
}
/* 通用数据点浮层：热力图格子、条形图行共用同一个 #stTip，
   位置跟着点击坐标走，随 #stTip 一起在退出页面时被清理 */
function _stShowCell(title,body,cx,cy){
if(!title)return;
var t=_stTip();
t.querySelector('.st-tip-t').textContent=title;
t.querySelector('.st-tip-b').textContent=body;
t.classList.add('open');
if(typeof positionMenuAtPoint==='function')positionMenuAtPoint(t,cx,cy);
}
function _stHideTip(){
if(_stTipEl)_stTipEl.classList.remove('open');
}
/* 长按手势:420ms 内不动才算长按,移动超过 10px 视为滚动并取消 */
function _stLpMove(e){
if(!_stLpEl)return;
var dx=Math.abs(e.clientX-_stLpX);
var dy=Math.abs(e.clientY-_stLpY);
if(dx>10||dy>10)_stLpCancel();
}
function _stLpUp(){
_stLpCancel();
}
function _stLpCancel(){
if(_stLpTimer){clearTimeout(_stLpTimer);_stLpTimer=0;}
_stLpEl=null;
document.removeEventListener('pointermove',_stLpMove);
document.removeEventListener('pointerup',_stLpUp);
document.removeEventListener('pointercancel',_stLpUp);
}
function _stLpDown(e){
/* 说明浮层打开时,任意新的按下先收起它,避免遮挡后续操作 */
_stHideDesc();
_stHideTip();
_stLpCancel();
var tile=e.target.closest?e.target.closest('.st-tile'):null;
if(!tile)return;
if(!tile.getAttribute('data-desc'))return;
_stLpEl=tile;
_stLpX=e.clientX;
_stLpY=e.clientY;
document.addEventListener('pointermove',_stLpMove,{passive:true});
document.addEventListener('pointerup',_stLpUp);
document.addEventListener('pointercancel',_stLpUp);
_stLpTimer=setTimeout(function(){
_stLpTimer=0;
var el=_stLpEl;
_stLpEl=null;
document.removeEventListener('pointermove',_stLpMove);
document.removeEventListener('pointerup',_stLpUp);
document.removeEventListener('pointercancel',_stLpUp);
if(el)_stShowDesc(el);
},420);
}
/* @endregion */

/* @region 交互绑定 */
let _stBound=false;
function _stBind(body){
if(_stBound)return;
_stBound=true;
/* 下拉:与项目其它下拉同一套手势(容器内点击切换、选中即关闭) */
body.addEventListener('click',function(e){
if(!e.target||!e.target.closest)return;
/* 活跃日历：点格子看那天是哪天、记了几篇。
   触屏没有 hover，title 永远出不来，所以必须有一条点击路径 */
var cell=e.target.closest('.hm-cell[data-full]');
if(cell){
_stShowCell(cell.getAttribute('data-full'),cell.getAttribute('data-tip')||('强度 '+cell.getAttribute('data-cnt')),e.clientX,e.clientY);
return;
}
/* 标签分布：点某一行看该标签的次数与占比 */
var row=e.target.closest('.st-bars .st-bar');
if(row){
_stShowCell(row.getAttribute('data-tag'),row.getAttribute('data-cnt')+' 次 · 占 '+row.getAttribute('data-share')+'%',e.clientX,e.clientY);
return;
}
/* 隐私统计横幅:点 × 关掉并记住,不再常驻 */
if(e.target.closest('#stPrivacyBannerX')){_stDismissBanner();return;}
var drop=e.target.closest('.st-drop');
if(!drop)return;
var btn=e.target.closest('.dd-btn');
if(btn){
e.stopPropagation();
var open=!drop.classList.contains('open');
if(open)drop.classList.add('open');else drop.classList.remove('open');
if(btn.setAttribute)btn.setAttribute('aria-expanded',open?'true':'false');
return;
}
var mo=e.target.closest('.mo');
if(!mo)return;
drop.classList.remove('open');
var btn2=drop.querySelector('.dd-btn');
if(btn2&&btn2.setAttribute)btn2.setAttribute('aria-expanded','false');
var val=mo.getAttribute('data-value');
if(drop.id==='stRange')_stSetRange(val);
else if(drop.id==='stMetric')_stSetMetric(val);
},{passive:true});
/* 长按说明 */
body.addEventListener('pointerdown',_stLpDown,{passive:true});
/* 点图表以外的地方收起浮动提示:它是随点击坐标浮出的临时层,不该拦下后续操作 */
document.addEventListener('pointerdown',function(e){
if(!e.target||!e.target.closest)return;
if(e.target.closest('#stTrendPlot'))return;
_stHideTip();
},true);
/* 右键只拦掉系统原生菜单:说明统一由长按(移动)提供。
   移动端长按 500ms 会补发一次 contextmenu,若这里也弹浮层,同一次长按会连弹两次、
   第二次还落在系统给的旧坐标上——正是"移动端冒出 PC 式提示"的来源 */
body.addEventListener('contextmenu',function(e){
var tile=e.target.closest?e.target.closest('.st-tile'):null;
if(!tile)return;
e.preventDefault();
});
}
/* 切换范围:整页重渲染,并保留滚动位置,避免"改一下范围就跳回顶部" */
function _stSetRange(id){
StatsData.savePrefs({range:id});
var body=document.getElementById('meStatsBody');
if(!body)return;
var host=body.parentNode;
var cols=document.querySelector('.me-cols');
var top1=host?host.scrollTop:0;
var top2=cols?cols.scrollTop:0;
renderStatsPage();
if(host)host.scrollTop=top1;
if(cols)cols.scrollTop=top2;
}
/* 切换趋势口径:只重画趋势卡片,不打断阅读位置 */
function _stSetMetric(id){
StatsData.savePrefs({metric:id});
var sec=document.getElementById('st-trend');
if(!sec)return;
var drop=sec.querySelector('#stMetric');
if(drop){
var items=StatsData.METRICS;
var prefs=StatsData.prefs();
drop.querySelectorAll('.mo').forEach(function(mo){
mo.classList.toggle('is-on',mo.getAttribute('data-value')===prefs.metric);
});
var txt=drop.querySelector('#stMetricTxt');
items.forEach(function(it){if(it.id===prefs.metric&&txt)txt.textContent=it.label;});
}
var card=sec.querySelector('.st-card');
if(card)card.innerHTML=_trendShell();
var next=StatsData.series(StatsData.prefs().range,StatsData.prefs().metric,{maxPoints:_stMaxPoints()});
var sub=sec.querySelector('.st-sec-sub');
if(sub)sub.textContent=_trendSubText(next);
_stMountTrend(next);
}
/* @endregion */

/* @region 统计页面渲染 */
/* 渲染目标只是"我"页面的统计容器,开合页面由 profile 模块负责 */
function renderStatsPage(){
var body=document.getElementById('meStatsBody');
if(!body)return;
/* 同 syncDataStat:数据层或绘图引擎缺失时给一句明确说明,
   不把异常抛给"打开我的页"这条主链路 */
if(typeof StatsData!=='object'||!StatsData||typeof StatsChart!=='object'||!StatsChart){
body.innerHTML='<div class="stats-empty">统计模块未加载，请检查页面资源装配</div>';
return;
}
/* 打开统计前先把账本对平:离线后回来,增量要算在正确的日期上 */
if(StatsData.touch)StatsData.touch();
var prefs=StatsData.prefs();
var html='';
html+=_stPrivacyBanner();
html+=_buildToolbar();
html+=_buildSummary();
html+=_buildHabit();
html+=_buildHeat();
var trendData=StatsData.series(prefs.range,prefs.metric,{maxPoints:_stMaxPoints()});
html+=_buildTrend(prefs,trendData);
html+=_buildTags();
html+=_buildStore();
html+=_buildArchive();
body.innerHTML=html;
if(typeof fillIcons==='function')fillIcons(body);
_stBind(body);
_stMountTrend(trendData);
_stFillStore();
/* 活跃日历贴到最新一列；容器宽度要等一帧才稳定，补一次延时对位 */
_stHeatScroll();
if(_stHeatTimer)clearTimeout(_stHeatTimer);
_stHeatTimer=setTimeout(function(){
_stHeatTimer=0;
_stHeatScroll();
},90);
}
/* 退出「我的」页面时的统一清理:说明层、提示层、长按计时器、图表实例与待执行的延时重绘
   都挂在页面生命周期上,不清理就会在下次打开时叠加(浮层残留在旧坐标、图表重复挂载) */
function _stCleanup(){
_stLpCancel();
_stHideDesc();
_stHideTip();
if(_stDescEl&&_stDescEl.parentNode)_stDescEl.parentNode.removeChild(_stDescEl);
_stDescEl=null;
if(_stTipEl&&_stTipEl.parentNode)_stTipEl.parentNode.removeChild(_stTipEl);
_stTipEl=null;
if(_stRedrawTimer){clearTimeout(_stRedrawTimer);_stRedrawTimer=0;}
if(_stHeatTimer){clearTimeout(_stHeatTimer);_stHeatTimer=0;}
/* 曲线实例延后销毁:关闭是整页滑出,动画还在跑时先把图形留住,否则右栏会整块空白;
   动画期间又重新打开的话,新页面已经用新实例接管,这里只负责收掉旧的这一份 */
var dying=_stChart,ov=document.getElementById('meOverlay');
setTimeout(function(){
var reopened=ov&&ov.classList.contains('open');
if(dying&&dying===_stChart&&reopened)return;
if(dying&&typeof dying.destroy==='function')dying.destroy();
if(_stChart===dying)_stChart=null;
},360);
_stPickIndex=-1;
_stTrendData=null;
var drops=document.querySelectorAll('#meStatsBody .st-drop.open');
for(var i=0;i<drops.length;i++)drops[i].classList.remove('open');
}
/* 对外只暴露清理钩子:统计页的其余能力都通过 renderStatsPage 驱动 */
window.StatsPage={cleanup:_stCleanup};
/* 图片占用依赖 IndexedDB,异步补齐,避免阻塞首帧 */
function _stFillStore(){
var el=document.getElementById('statsAssetSize');
if(!el)return;
if(typeof AssetDB!=='undefined'&&AssetDB&&typeof AssetDB.usage==='function'){
AssetDB.usage().then(function(u){
var cur=document.getElementById('statsAssetSize');
if(!cur)return;
if(!u){cur.textContent='—';return;}
cur.textContent=u.count?(typeof t==='function'?t('{size}（{n} 个文件）',{size:_fmtBytes(u.bytes),n:_fmtNum(u.count)}):_fmtBytes(u.bytes)+'（'+_fmtNum(u.count)+' 个文件）'):(typeof t==='function'?t('暂无图片',{}):('暂无图片'));
}).catch(function(){});
}else{
el.textContent='—';
}
}
/* @endregion */

/* @region 初始化 */
/* 写作计时打点:只在编辑器打开且有输入时记录"这一分钟在写"。
   不用常驻心跳——那会持续耗电,而统计只需要分钟级的可信口径 */
document.addEventListener('input',function(){
if(typeof StatsData==='undefined'||!StatsData)return;
if(document.body&&document.body.classList.contains('locked'))StatsData.tick();
},true);
/* 写作期间定时对账:账本按天聚合,2 分钟的分辨率足以把增量落到正确日期;
   只在编辑器打开时执行,其余时间零开销 */
setInterval(function(){
if(typeof StatsData==='undefined'||!StatsData)return;
if(document.body&&document.body.classList.contains('locked'))StatsData.touch();
},120000);
/* 切后台前立即落盘,避免关闭应用丢掉最后一笔增量 */
document.addEventListener('visibilitychange',function(){
if(document.hidden&&typeof StatsData!=='undefined'&&StatsData&&StatsData.flush)StatsData.flush();
});
/* @endregion */
