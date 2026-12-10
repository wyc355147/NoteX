/*
* @file       js/features/care/care.js
* @description 人性化关注：时段问候、关注中心、应用内通知条与深夜轻语（含连续编辑提醒）
* @version     4.5.1
*/
'use strict';
/* @region 模块说明 */
/* "人性化关注"是应用对用户的说话方式,不是功能入口。设计约束:
   1) 两个呈现渠道,由"应用内通知"开关决定,默认走浮窗:
      - 浮窗卡片(默认):启动后出现一次,6 秒自动退场,可上滑/左右滑动、可点击外部收起;
      - 应用内通知条(打开开关后):不再弹浮窗,改用应用通用通知系统(notify.js 的 notice),
        内容更短、不遮挡内容,可滑动收起;
   2) 关注中心是独立的档案层:无论走浮窗还是通知条,只要关注中心开着就留一份,
      记录通知的渠道(channel)与当时的记录状态,供用户主动回看,默认开启;
   3) 触发场景:首次启动、常规启动问候、里程碑、深夜连续编辑提醒;
   4) 文案全部本地生成,不联网、不调模型;
   5) 每一层信息只承担一件事,不重复:标题=问候,meta=客观计数,
      正文=一句提示或建议,按钮=动作;正文已提到的信息不再进 meta;
   6) 文案按"候选池 + 打分 + 近期去重"选取,同一场景换着说;
   7) 深夜(23:00–04:59)降调;连续编辑达到阈值再提醒一次(每晚至多一次);
      深夜语气由"深夜轻语"控制,深夜连续编辑提醒是该子项下的独立开关;
   8) 隐私空间(privacy.html)完全不出现,也不写入任何数据;
   9) 只读 settings 与 notes,写操作仅限 careState(去重、关注中心列表)。 */
/* @endregion */

/* @region 时段与问候 */
/* 时段按中文日常语感划分,不做 24 小时均分:
   5–8 清晨、9–11 上午、12–13 中午、14–17 下午、18–19 傍晚、20–22 晚上、23–4 深夜。
   night 跨午夜,from > to 时按"或"判断(见 careSlotAt)。
   line 是该时段的兜底句:关闭"状态洞察"时它单独出现,不叠加任何数据 */
const CARE_SLOTS=[
{id:'dawn',from:5,to:8,hi:'早上好',line:'新的一天，从一句话开始。',ico:'sun'},
{id:'morning',from:9,to:11,hi:'上午好',line:'上午适合把想法先写下来。',ico:'sun'},
{id:'noon',from:12,to:13,hi:'中午好',line:'午间歇一会儿，顺手记一句。',ico:'sun'},
{id:'afternoon',from:14,to:17,hi:'下午好',line:'下午的念头容易溜走，先记下来。',ico:'sun'},
{id:'dusk',from:18,to:19,hi:'傍晚好',line:'今天有什么值得留下的？',ico:'sun'},
{id:'evening',from:20,to:22,hi:'晚上好',line:'睡前翻一翻，也许能想起点什么。',ico:'moon'},
{id:'night',from:23,to:4,hi:'夜深了',line:'写一句就休息。',ico:'moon'}
];
function careSlotAt(ts){
var h=new Date(ts).getHours();
for(var i=0;i<CARE_SLOTS.length;i++){
var s=CARE_SLOTS[i];
var hit=s.from<=s.to?(h>=s.from&&h<s.to):(h>=s.from||h<s.to);
if(hit)return s;
}
return CARE_SLOTS[0];
}
/* 深夜轻语只在 night 时段且开关打开时生效;
   关掉它不代表夜里不说话,只是不再走深夜专属的那组文案 */
function careNightOn(ts){
return careSlotAt(ts).id==='night'&&settings.careNight!==false;
}
/* @endregion */

/* @region 记录数据 */
/* 只读 notes,不改库:问候卡是"看",不是"写"。
   所有取数带兜底,任何一项失败都退化为"没有这项信息",不让问候卡变成报错现场 */
function careLive(){
if(typeof notes==='undefined'||!notes||!notes.length)return [];
var out=[];
for(var i=0;i<notes.length;i++){
var n=notes[i];
if(!n||n.trashed)continue;
out.push(n);
}
return out;
}
function careDayFloor(ts){
var d=new Date(ts||Date.now());
d.setHours(0,0,0,0);
return d.getTime();
}
function careDayKey(ts){
var d=new Date(ts||Date.now());
return d.getFullYear()+'-'+(d.getMonth()+1)+'-'+d.getDate();
}
/* 单篇字数:标题+正文去空白,与"我的"页同一口径(js/features/stats/statsData.js 的 _stWords) */
function careWords(n){
var s=(n&&n.title?n.title:'')+(n&&n.body?n.body:'');
return String(s).replace(/\s+/g,'').length;
}
function careTotalWords(){
var list=careLive(),sum=0;
for(var i=0;i<list.length;i++)sum+=careWords(list[i]);
return sum;
}
function careTodayCount(){
var today=careDayFloor(Date.now()),list=careLive(),c=0;
for(var i=0;i<list.length;i++){
var n=list[i];
if(careDayFloor(n.updatedAt||n.createdAt||0)===today)c++;
}
return c;
}
/* 连续记录天数:今天写过就从今天往前数,今天还没写就从昨天往前数
   (与 statsData 的 stHabit 同口径,但不复用账本:问候卡只需要一个轻量天数,
   不该受账本初始化状态影响) */
function careStreak(){
var list=careLive();
if(!list.length)return 0;
var seen={};
for(var i=0;i<list.length;i++){
var t=list[i].updatedAt||list[i].createdAt||0;
if(t)seen[careDayFloor(t)]=1;
}
var cur=careDayFloor(Date.now());
if(!seen[cur])cur-=864e5;
var n=0;
while(seen[cur]){n++;cur-=864e5;}
return n;
}
function careRecent(){
var list=careLive(),best=null,bestT=0;
for(var i=0;i<list.length;i++){
var n=list[i],t=n.updatedAt||n.createdAt||0;
if(t>bestT){bestT=t;best=n;}
}
return best;
}
function careDaysSince(ts){
if(!ts)return -1;
var d=Math.floor((careDayFloor(Date.now())-careDayFloor(ts))/864e5);
return d<0?0:d;
}
/* 摘要:一次遍历同时算出卡片需要的全部事实,避免各取数函数各扫一遍 notes。
   week/prev 指最近 7 天与前 7 天的篇数(用于"最近写得更勤"这类趋势句);
   band 是历史记录最集中的时段(0–3 对应清晨/上午/下午/晚上) */
function careDigest(){
var list=careLive();
var todayFloor=careDayFloor(Date.now());
var weekStart=todayFloor-6*864e5,prevStart=todayFloor-13*864e5;
var total=0,sum=0,today=0,week=0,prev=0;
var hours=[0,0,0,0];
var seen={},recent=null,recentT=0;
for(var i=0;i<list.length;i++){
var n=list[i],t=n.updatedAt||n.createdAt||0;
var w=careWords(n);
total+=w;sum+=w;
var f=careDayFloor(t);
if(f===todayFloor)today++;
if(t>=weekStart)week++;else if(t>=prevStart)prev++;
seen[f]=1;
var h=new Date(t).getHours();
hours[h<6?0:h<12?1:h<18?2:3]++;
if(t>recentT){recentT=t;recent=n;}
}
var band=0,best=-1;
for(var j=0;j<4;j++){if(hours[j]>best){best=hours[j];band=j;}}
return {
n:list.length,total:total,today:today,week:week,prev:prev,
streak:careStreak(),gap:recent?careDaysSince(recentT):-1,
recent:recent,recentT:recentT,
avg:list.length?Math.round(sum/list.length):0,
band:band,activeDays:Object.keys(seen).length
};
}
function careBandName(b){
return ['清晨','上午','下午','晚上'][b]||'晚上';
}
/* @endregion */

/* @region 里程碑 */
/* 只在"第一次跨过"时提示一次:阈值写回 store,提示过的阈值不再重复。
   阈值间隔先密后疏,早期用户更容易得到反馈,后期不靠频繁提示刷存在感 */
const CARE_MILESTONES=[1000,5000,10000,30000,50000,100000,200000];
function careFmtNum(n){
if(n>=10000)return (n/10000).toFixed(1).replace(/\.0$/,'')+' 万';
if(n>=1000)return (n/1000).toFixed(1).replace(/\.0$/,'')+' 千';
return String(n);
}
function careState(){
var raw=null;
try{raw=store.get('careState',null);}catch(e){raw=null;}
return (raw&&typeof raw==='object')?raw:{};
}
function careSaveState(patch){
var next=careState();
if(patch&&typeof patch==='object'){
for(var k in patch){
if(Object.prototype.hasOwnProperty.call(patch,k))next[k]=patch[k];
}
}
try{store.set('careState',next);}catch(e){}
}
/* 返回本轮新跨过的阈值(取最大的一个),没有则返回 0。
   读里程碑会写 store,因此只在"要展示洞察"的路径上调用 */
function careNewMilestone(){
var total=careTotalWords();
var mark=Number(careState().milestone)||0;
var hit=0;
for(var i=0;i<CARE_MILESTONES.length;i++){
var m=CARE_MILESTONES[i];
if(total>=m&&m>mark)hit=m;
}
if(!hit)return 0;
careSaveState({milestone:hit});
return hit;
}
/* @endregion */

/* @region 文案池 */
/* 每个池子只说一类事,句子之间可以互换但语义不重叠:
   welcome  安装后第一次进入
   first    还没有任何记录
   today    今天已经写过
   streak   连续记录中
   comeBack 隔了很久没写
   resume   上次那篇还没收尾(带 {t} 标题占位)
   night    深夜时段
   trend    最近一周比前一周更勤
   habit    历史记录集中在某个时段(与 today 同级,随机二选一)
   idle     兜底
   nightEdit 深夜连续编辑提醒
   句子风格:陈述事实或给出下一步,不喊口号、不承诺、不使用感叹号 */
var CARE_LINES={
welcome:[
'第一次打开，记下眼前这件事就好。',
'先写一句，不用想格式。',
'从这里开始，之后想到什么都可以放进来。'
],
first:[
'还没有记录。先写一句，剩下的慢慢来。',
'第一篇不用想太多，记下眼前这件事就好。',
'从一句话开始，不用等到想清楚。'
],
today:[
'今天的记录已经落下来了。',
'今天写过了，剩下的时间留给自己。',
'今天的进度已经保存。'
],
streak:[
'连续记录保持中，今天也照常写一句。',
'节奏还在，别在今天断开。',
'连续几天都有记录，习惯正在成型。'
],
comeBack:[
'隔了一阵没写，从一句开始就行。',
'上次的笔记还在，接着写下去就好。',
'中断没关系，从这里继续。'
],
resume:[
'《{t}》还没写完，可以接着往下写。',
'上次停在《{t}》，要接着写吗？',
'《{t}》之后还有没说完的话。'
],
night:[
'夜深了，写一句就休息。',
'这个时间适合收尾，不适合开始长篇。',
'夜里想到什么，记一句就够。'
],
trend:[
'这一周比上一周写得更多，节奏不错。',
'最近记录的频率在上升，保持住。'
],
habit:[
'你的记录多集中在{band}，这个时段对你有效。',
'习惯在{band}动笔，现在正合适。'
],
idle:[
'写点什么都可以，不用是完整的一段。',
'随手记一句，也算今天留下了东西。'
],
nightEdit:[
'已经写了一段时间了，剩下的明天再写。',
'今天写到这里就够，早点休息。',
'写得够久了，先停下，明天接着来。'
],
/* 白天的久坐提醒:只陈述时长与动作,不讲道理也不关心身体以外的任何事 */
rest:[
'写了一段时间了，起来活动一下。',
'眼睛也需要休息，先停两分钟。',
'这一段写得够长了，停一下再继续。'
]
};
/* @endregion */

/* @region 洞察选取 */
/* 候选池按当前数据打分,取最高分的一池;同分随机,避免顺序固定。
   近期用过的句子(按"池#序号"记在 careState.used,最多 10 条)不进候选,
   这样同一场景每天换着说,不会读起来像模板 */
function careCandidates(dg,slot,first){
var out=[];
function add(pool,score){
var arr=CARE_LINES[pool]||[];
for(var i=0;i<arr.length;i++)out.push({k:pool+'#'+i,t:arr[i],s:score});
}
if(dg.n===0){
add(first?'welcome':'first',100);
return out;
}
if(slot.id==='night'&&settings.careNight!==false)add('night',92);
if(dg.gap>=7)add('comeBack',88);
if(dg.streak>=3)add('streak',84);
if(dg.today>0)add('today',72);
if(dg.today>0&&dg.n>=5)add('habit',72);
if(dg.week>dg.prev&&dg.week>=3)add('trend',62);
if(dg.gap>=1&&dg.gap<7&&dg.recent)add('resume',58);
if(dg.gap>=1&&dg.gap<7)add('idle',58);
return out;
}
function carePickLine(dg,slot,first){
var cand=careCandidates(dg,slot,first);
if(!cand.length)return slot.line;
var st=careState();
var used=(st.used&&st.used.length)?st.used:[];
var avail=[];
for(var i=0;i<cand.length;i++){
if(used.indexOf(cand[i].k)<0)avail.push(cand[i]);
}
if(!avail.length)avail=cand;
avail.sort(function(a,b){return b.s-a.s;});
var top=[];
for(var j=0;j<avail.length;j++){
if(avail[j].s===avail[0].s)top.push(avail[j]);
}
var pick=top[Math.floor(Math.random()*top.length)];
var next=[];
for(var k=0;k<used.length;k++){if(used[k]!==pick.k)next.push(used[k]);}
next.push(pick.k);
if(next.length>10)next=next.slice(next.length-10);
careSaveState({used:next});
return pick.t;
}
/* 洞察句:里程碑优先(一次性),其余走候选池 */
function careInsightLine(slot,first){
var mark=careNewMilestone();
if(mark)return '累计写下 '+careFmtNum(mark)+'字，记下这个节点。';
var dg=careDigest();
var line=carePickLine(dg,slot,first);
return String(line)
.replace(/\{t\}/g,careClip(dg.recent?dg.recent.title:'未命名笔记'))
.replace(/\{band\}/g,careBandName(dg.band));
}
/* chips:客观计数,与洞察句互不重复。
   洞察句提到"今天/连续/字"时,对应项不再出现,避免同一件事说两遍;
   最多三条,按信息量从高到低取,保证在小屏上不折成两行 */
function careChips(dg,line){
if(!dg||!dg.n)return [];
var s=String(line||'');
var out=[];
if(dg.today>0&&s.indexOf('今天')<0)out.push('今天 '+dg.today+' 篇');
if(dg.streak>=2&&s.indexOf('连续')<0)out.push('连续 '+dg.streak+' 天');
if(dg.total>0&&s.indexOf('字')<0)out.push('共 '+careFmtNum(dg.total)+' 字');
return out;
}
/* 兼容旧调用点(探针/外部):返回 chips 拼成的字符串 */
function careMetaLine(dg,line){
return careChips(dg,line).join(' · ');
}
/* 动作按钮只在该出现的时候出现。分三层判断:
   1) 硬门槛(是否具备"继续上次"的客观条件):
      - 深夜不推:把没写完的东西推到人面前是催促,不是关心,只给"写一句";
      - 最近 30 分钟内刚写完不给:刚放下笔就催下一句是打扰;
      - 三天以前的旧笔记不给:那不是"上次",是历史;
      - 正文过长(>1200 字)不给:大概率写完了,再推就是重开一篇;
      - 空库给"开始写"。
   2) 智能打分(在硬门槛内决定"这次值不值得推"):把三路信号合起来算——
      - 笔记侧写:完成度(60–800 字最像写到一半)、时效(0.5–24 小时最合适);
      - 使用数据:CareData.signals() 的习惯时段、活跃天数、日均编辑分钟;
      - 当前场景:今天还没记录(鼓励续写)、今天已经写了很多(不再加压)、
        24 小时内刚推过(不重复)。
   3) 分数低于阈值就不出现按钮:宁可少推一次,也不在用户不需要时催他。
   所有取数都带兜底,任何一路失败只当"没有这项信号",不影响其它判断 */
function careActionFor(dg,slot,night){
if(!dg)return null;
if(night){
return {label:'写一句',type:'write',run:function(){if(typeof openEditor==='function')openEditor();}};
}
var r=dg.recent;
if(!r){
if(dg.n===0){
return {label:'开始写',type:'write',run:function(){if(typeof openEditor==='function')openEditor();}};
}
return null;
}
var now=Date.now();
var ts=r.updatedAt||r.createdAt||0;
var age=now-ts;
if(age<30*60000)return null;
if(age>3*24*3600000)return null;
var words=careWords(r);
if(words>1200)return null;
var score=0;
/* 完成度:写到一半的正文最值得续,刚起头的太薄,过长的已经收尾 */
if(words>=30&&words<=800)score+=3;
else score-=1;
/* 时效:半天内最新鲜,隔天还可以,接近三天只是在翻旧账 */
if(age<=24*3600000)score+=3;
else if(age<=48*3600000)score+=2;
else score+=1;
/* 使用数据:习惯时段附近 +3,长期用户 +1,写得勤 +1 */
var sig=null;
try{
if(typeof CareData!=='undefined'&&CareData.api&&typeof CareData.api.signals==='function')sig=CareData.api.signals();
}catch(e){}
if(sig){
var h=new Date(now).getHours();
if(typeof sig.habitHour==='number'&&sig.habitHour>=0&&Math.abs(h-sig.habitHour)<=1)score+=3;
if(typeof sig.activeDays==='number'&&sig.activeDays>=3)score+=1;
if(typeof sig.avgEditPerDay==='number'&&sig.avgEditPerDay>=10)score+=1;
if(typeof sig.nightRatio==='number'&&sig.nightRatio>0.6&&h>=23)score-=2;
}
/* 当前场景:今天还没写,续写是顺势;今天已经写满五篇,再推就是加压 */
if(!dg.today)score+=1;
if(dg.today>=5)score-=2;
/* 最近 24 小时刚推过"继续上次",这次不再推 */
try{
var st=careState();
if(st.resumeAt&&now-st.resumeAt<24*3600000)score-=4;
}catch(e){}
if(score<6)return null;
try{careSaveState({resumeAt:now});}catch(e){}
return {label:'继续上次',type:'resume',id:r.id,run:function(){if(typeof openEditor==='function')openEditor(r.id);}};
}
function careClip(txt){
var s=String(txt==null?'':txt).replace(/\s+/g,' ').trim();
var chars=Array.from(s);
if(chars.length>12)return chars.slice(0,12).join('')+'…';
return s||'未命名笔记';
}
/* @endregion */

/* @region 通知渠道 */
/* 关注中心抽屉已移除,问候卡/应用内通知/深夜轻语照常保留。
   careToast 决定呈现形态:true=应用内通知条,false=浮窗问候卡。 */
function careToastOn(){
return settings.careToast===true;
}
/* 兼容旧调用点(探针/外部):关注中心移除后恒为 false,不再留档 */
function careInboxOn(){
return false;
}
/* 兼容旧调用点(探针/外部):历史语义是"开了内部通知就不弹卡" */
function careInboxMode(){
return careInboxOn()&&careToastOn();
}
/* 关注中心的列表/红点/归档已随抽屉一并移除,仅保留上面的渠道判定兼容函数 */
/* 关注中心抽屉相关函数已移除;下方 careActRun 保留供卡片/通知动作复用 */
function careActRun(act){
if(!act)return;
try{
if(act.type==='write'){if(typeof openEditor==='function')openEditor();}
else if(act.type==='resume'){if(typeof openEditor==='function')openEditor(act.id||'');}
else if(act.type==='rest'){if(typeof closeEditor==='function')closeEditor();}
else if(typeof act.run==='function'){act.run();}
}catch(e){}
}
/* @endregion */

/* @region 问候卡渲染 */
/* 卡片直接注入 body,不进任何既有容器:看板/侧栏/顶栏都会被 renderAll 整体重绘,
   塞进去可能在某次重绘后消失;fixed 定位也没有别的模块会把它挤走。
   排版回到两段式:图标 + 标题/正文,数据行,动作行。
   顶部那道短横不是装饰,是"可以推走"的手势提示 */
const CARE_CARD_HTML=
'<div class="care-card" id="careCard" role="status" aria-live="polite">'+
'<i class="care-grip"></i>'+
'<div class="care-main">'+
'<span class="care-ico" id="careIco"></span>'+
'<div class="care-text">'+
'<b class="care-title" id="careTitle"></b>'+
'<div class="care-meta" id="careMeta" hidden></div>'+
'<p class="care-sub" id="careSub"></p>'+
'</div>'+
'</div>'+
'<div class="care-foot">'+
'<button class="care-btn" id="careAction" type="button" hidden></button>'+
'<button class="care-quiet" id="careQuiet" type="button">今天不再提示</button>'+
'<button class="care-x" id="careClose" type="button" aria-label="关闭"><span data-ico="x"></span></button>'+
'</div>'+
'</div>';
var careTimer=null;
var CARE_AUTO_MS=6000;
function careCardEl(){
var el=document.getElementById('careCard');
if(el)return el;
var host=document.body;
if(!host)return null;
host.insertAdjacentHTML('beforeend',CARE_CARD_HTML);
el=document.getElementById('careCard');
if(el&&typeof fillIcons==='function')fillIcons(el);
return el;
}
function careArmAutoHide(ms){
if(careTimer){clearTimeout(careTimer);careTimer=null;}
careTimer=setTimeout(function(){careHideCard();},ms||CARE_AUTO_MS);
}
function careDragReset(el){
if(!el)return;
el.classList.remove('is-drag');
el.style.transform='';
el.style.opacity='';
}
function careHideCard(){
var el=document.getElementById('careCard');
if(!el)return;
if(careTimer){clearTimeout(careTimer);careTimer=null;}
el.classList.remove('is-drag');
el.style.transform='';
el.style.opacity='';
el.classList.remove('is-on');
}
/* 数据行:客观计数,与正文去重(正文提过"今天/连续/字"就不再重复),
   至多三条,拼成一行——放回正文下面,不做成标签块 */
function careSetMeta(arr){
var host=document.getElementById('careMeta');
if(!host)return;
var parts=(arr||[]).slice(0,3);
host.textContent=parts.join(' · ');
host.hidden=!parts.length;
}
function careShowCard(hi,line,meta,ico,action){
var el=careCardEl();
if(!el)return;
var tEl=document.getElementById('careTitle');
var sEl=document.getElementById('careSub');
var iEl=document.getElementById('careIco');
if(tEl)tEl.textContent=hi;
if(sEl)sEl.textContent=line||'';
careSetMeta(meta);
if(iEl)iEl.innerHTML=ICON[ico]||ICON.care||'';
el.classList.toggle('is-night',careNightOn(Date.now()));
var btn=document.getElementById('careAction');
if(btn){
/* 按钮用 onclick 覆盖而不是 addEventListener:卡片是单例节点,
   重复展示时不应累积监听器 */
if(action&&action.label){
btn.hidden=false;
btn.textContent=action.label;
btn.onclick=function(){
careHideCard();
try{action.run();}catch(e){}
};
}else{
btn.hidden=true;
btn.onclick=null;
}
}
var quiet=document.getElementById('careQuiet');
if(quiet){
quiet.hidden=false;
quiet.onclick=function(){
careSaveState({quietDay:careDayKey(Date.now())});
careHideCard();
toast('今天不再提示');
};
}
careDragReset(el);
el.classList.add('is-on');
careArmAutoHide(CARE_AUTO_MS);
}
/* @endregion */

/* @region 滑动与点击收起 */
/* 手势与系统通知一致:左右滑或上滑把卡片带走,松手前跟随手指并淡出。
   位移用内联 transform 覆盖(基础位移仍是 translateX(-50%),否则卡片会跳位);
   判定阈值按卡片宽度比例而不是固定像素,窄屏与平板手感一致;
   按钮区域不接管手势,避免"想点继续上次却把卡片滑走";
   点击卡片以外的任何位置也收起——这是浮层最基本的礼貌 */
function careDragTo(el,dx,dy){
el.style.transform='translateX(calc(-50% + '+dx+'px)) translateY('+dy+'px)';
var p=Math.min(1,Math.max(Math.abs(dx)/260,Math.abs(dy)/200));
el.style.opacity=String(Math.max(.15,1-p*.9));
}
function careDismiss(el,dx,dy){
var w=el.offsetWidth||360;
var tx=dx,ty=dy;
if(Math.abs(dx)>=Math.abs(dy)){
tx=dx>=0?w+60:-(w+60);
}else{
ty=dy<0?-160:160;
tx=dx;
}
el.classList.add('is-drag');
el.style.transform='translateX(calc(-50% + '+tx+'px)) translateY('+ty+'px)';
el.style.opacity='0';
el.classList.remove('is-on');
if(careTimer){clearTimeout(careTimer);careTimer=null;}
setTimeout(function(){careDragReset(el);},300);
}
function careBindCardOnce(){
var el=careCardEl();
if(!el||el.__careBound)return;
el.__careBound=true;
var x=document.getElementById('careClose');
if(x){
x.addEventListener('click',function(e){
e.stopPropagation();
careHideCard();
});
}
var sx=0,sy=0,dx=0,dy=0,active=false,axis='';
el.addEventListener('pointerdown',function(e){
if(e.pointerType==='mouse'&&e.button!==0)return;
if(e.target&&e.target.closest&&e.target.closest('.care-btn,.care-x,.care-quiet'))return;
active=true;axis='';
sx=e.clientX;sy=e.clientY;dx=0;dy=0;
if(careTimer){clearTimeout(careTimer);careTimer=null;}
try{el.setPointerCapture(e.pointerId);}catch(err){}
});
el.addEventListener('pointermove',function(e){
if(!active)return;
dx=e.clientX-sx;dy=e.clientY-sy;
if(!axis&&(Math.abs(dx)>7||Math.abs(dy)>7))axis=Math.abs(dx)>=Math.abs(dy)?'x':'y';
if(!axis)return;
el.classList.add('is-drag');
if(axis==='x'){careDragTo(el,dx,0);}
else if(dy<0){careDragTo(el,0,dy);}
else{careDragTo(el,0,dy*.18);}
});
function end(){
if(!active)return;
active=false;
var w=el.offsetWidth||360;
var outX=Math.abs(dx)>w*.3;
var outUp=axis==='y'&&dy<-56;
var outDown=axis==='y'&&dy>130;
if(outX||outUp||outDown){careDismiss(el,dx,dy);}
else{careDragReset(el);careArmAutoHide(CARE_AUTO_MS);}
axis='';dx=0;dy=0;
}
el.addEventListener('pointerup',end);
el.addEventListener('pointercancel',end);
}
/* 全局只装一次:卡片不在显示状态时直接返回,不做多余判断 */
function careBindAnyDismiss(){
if(window.__careAnyBound)return;
window.__careAnyBound=true;
document.addEventListener('pointerdown',function(e){
var el=document.getElementById('careCard');
if(el&&el.classList.contains('is-on')){
if(!el.contains(e.target))careHideCard();
}
},true);
}
/* @endregion */

/* @region 投递 */
/* 唯一出口。两件事分开做,不再二选一:
   1) 归档:关注中心开着就留一份(默认开),并记下这次的渠道(channel),
      用户回看有据可查,也能分清哪些弹过、哪些只是留档;
   2) 呈现:careToast 开着交给应用通用通知系统(notify.js 的 notice)出条,
      否则走浮窗卡片。care 不再自建通知通道,渠道只是通用系统的一种形态。
   文案与动作两边完全一致,区别只在"以什么形态出现" */
function careDeliver(kind,hi,line,meta,ico,action){
var chips=meta||[];
if(careToastOn()){
var label=action&&action.label;
var runAct=action?function(){careActRun(action);}:null;
try{
if(typeof notice==='function'){
notice({
title:hi||'',
text:line,
icon:ico||'',
action:label?{label:label,run:runAct}:null,
tone:'care'
});
}else if(label&&typeof toastAct==='function'){
toastAct(hi?(hi+'，'+line):line,label,runAct);
}else if(typeof toast==='function'){
toast(hi?(hi+'，'+line):line);
}
}catch(e){}
if(typeof CareData!=='undefined'&&CareData.trackFeature)CareData.trackFeature('care');
return 'notice';
}
careBindCardOnce();
careShowCard(hi,line,chips,ico,action);
if(typeof CareData!=='undefined'&&CareData.trackFeature)CareData.trackFeature('care');
return 'card';
}
/* @endregion */

/* @region 深夜编辑提醒 */
/* 不监听"键盘",只监听编辑内容变化(input):
   - 连续编辑的判定是"两次输入间隔不超过 10 分钟",超过即视为新的一段;
   - 达到 45 分钟且当晚未提醒过,提示一次,提醒后清零重新计时;
   - 只在深夜(23:00–04:59)且开关打开时生效;
   - 提醒同样走 careDeliver,所以开了内部通知就只是列表里的一条,不打断 */
/* ---- 编辑分钟采集 ----
   按"分钟桶"计:同一分钟里连续输入只算一分钟,跨分钟才 +1。
   攒够 5 分钟或页面隐藏时整批写盘,避免每次按键都碰存储。
   只记时长与是否深夜,不记内容——这是采集边界写进设计说明的那一条 */
var _careMin={key:'',pending:0,night:0,lastAt:0,session:false};
function careLogEditMinute(){
if(typeof window!=='undefined'&&window.__PRIVACY_MODE__)return;
var now=Date.now(),d=new Date(now),mi=d.getMinutes();
var key=careDayKey(now)+'#'+d.getHours()+':'+mi;
if(_careMin.key===key)return;
/* 会话边界在"这段编辑的第一分钟"判定:两次输入间隔超过 30 分钟算新的一段;
   判定必须落在开头,否则攒满 5 分钟时"距上次输入"早就不到 30 分钟了 */
var newSeg=!_careMin.lastAt||(now-_careMin.lastAt)>30*60000;
if(!_careMin.pending)_careMin.session=newSeg;
_careMin.key=key;
_careMin.lastAt=now;
_careMin.pending++;
if(d.getHours()>=23||d.getHours()<5)_careMin.night++;
if(_careMin.pending>=5)careFlushEdit();
}
function careFlushEdit(){
if(!_careMin.pending)return;
var m=_careMin.pending,n=_careMin.night,seg=_careMin.session;
_careMin.pending=0;_careMin.night=0;_careMin.session=false;
if(typeof CareData!=='undefined'&&CareData.trackEdit){
try{CareData.trackEdit(m,{night:n,session:seg});}catch(e){}
}
}
/* 久坐提醒统一在这里判定,深夜与白天只是阈值和语气不同:
   - 深夜:45 分钟,受"深夜轻语"控制(该子项本轮已把深夜编辑提醒并进来);
   - 白天:60 分钟,不设开关——总开关关掉就不会跑到这里;
   - 两次输入间隔超过 10 分钟算新的一段,提示后清零重新计时;
   - 同一天同一种提醒只给一次(深夜一次、白天一次,互不占用) */
var _careEdit={first:0,last:0};
function careNoteEdit(){
if(typeof window!=='undefined'&&window.__PRIVACY_MODE__)return;
if(typeof settings==='undefined'||!settings)return;
if(settings.humanCare===false)return;
var now=Date.now(),h=new Date(now).getHours();
var night=(h>=23||h<5);
/* 深夜提醒受两层开关控制:深夜轻语(语气+提醒的总门)与
   "连续编辑提醒"(深夜轻语子项,用户可单独关掉提醒但保留深夜语气) */
if(night&&(settings.careNight===false||settings.careNightEdit===false)){_careEdit.first=0;_careEdit.last=0;return;}
if(!_careEdit.first||now-_careEdit.last>10*60000){
_careEdit.first=now;_careEdit.last=now;return;
}
_careEdit.last=now;
var mins=(now-_careEdit.first)/60000;
if(mins<(night?45:60))return;
var stamp=careDayKey(now)+(night?'n':'d');
if(careState().restDay===stamp)return;
careSaveState({restDay:stamp});
_careEdit.first=0;_careEdit.last=0;
careRestWord(mins,night);
}
function careRestWord(mins,night){
var pool=night?CARE_LINES.nightEdit:CARE_LINES.rest;
var prefix=night?'ne#':'rs#';
var used=(careState().used||[]).concat();
var avail=[];
for(var i=0;i<pool.length;i++){if(used.indexOf(prefix+i)<0)avail.push(pool[i]);}
if(!avail.length)avail=pool;
var pick=avail[Math.floor(Math.random()*avail.length)];
var idx=pool.indexOf(pick);
var next=used.filter(function(x){return x!==(prefix+idx);});
next.push(prefix+idx);
if(next.length>10)next=next.slice(next.length-10);
careSaveState({used:next});
var minsTxt=Math.max(30,Math.round(mins/5)*5)+' 分钟';
careDeliver('rest',night?'夜深了':'写了一段时间',pick,
['已连续编辑 '+minsTxt],night?'moon':'clock',
{label:'休息一下',type:'rest',run:function(){if(typeof closeEditor==='function')closeEditor();}});
if(typeof CareData!=='undefined'&&CareData.trackFeature)CareData.trackFeature(night?'nightWarn':'restWarn');
}
/* 兼容旧调用点(探针):历史接口只覆盖深夜 */
function careNightWord(mins){
careRestWord(mins||45,true);
}
function careBindEditWatch(){
if(window.__careEditBound)return;
window.__careEditBound=true;
document.addEventListener('input',function(ev){
var t=ev&&ev.target;
if(!t)return;
if(t.id&&t.id.indexOf('care')===0)return;
if(t.closest&&t.closest('.care-card,.care-inbox'))return;
careLogEditMinute();
careNoteEdit();
},{capture:true});
/* 页面切走时把没攒满的分钟落盘,否则一天里最后几分钟永远记不上 */
document.addEventListener('visibilitychange',function(){
if(document.hidden)careFlushEdit();
});
}
/* @endregion */

/* @region 设置项同步与绑定 */
function careOn(key){return settings[key]!==false;}
function syncCareUI(){
var main=document.getElementById('humanCareSwitch');
var detail=document.getElementById('humanCareDetail');
var on=settings.humanCare!==false;
if(main)main.setAttribute('aria-checked',on);
/* 子项跟随总开关收起:总开关关闭时子项即使仍是开的状态也不展示;
   值本身不重置,重新打开时回到用户之前的选择 */
if(detail)detail.classList.toggle('is-open',on);
var t=document.getElementById('careToastSwitch');
if(t)t.setAttribute('aria-checked',careToastOn());
var n=document.getElementById('careNightSwitch');
if(n)n.setAttribute('aria-checked',careOn('careNight'));
var ne=document.getElementById('careNightEditSwitch');
if(ne)ne.setAttribute('aria-checked',settings.careNightEdit!==false);
/* 深夜轻语的内层子项跟着父开关收起:父关掉时"连续编辑提醒"留在界面上
   只会让人以为它还在生效;值本身不重置,重新打开时回到用户之前的选择 */
var nd=document.getElementById('careNightDetail');
if(nd)nd.classList.toggle('is-open',careOn('careNight'));
}
function careToggle(key,label){
settings[key]=!careOn(key);
saveSettings();
syncCareUI();
toast(settings[key]?label+'已开启':label+'已关闭');
}
function careBindSettings(){
var main=document.getElementById('humanCareSwitch');
if(main){
main.addEventListener('click',function(){
settings.humanCare=!careOn('humanCare');
saveSettings();
syncCareUI();
toast(settings.humanCare?'人性化关注已开启':'人性化关注已关闭');
/* 刚打开时给一次预览:用户点完开关就能看到效果,不用重启一次去猜它长什么样 */
if(settings.humanCare){
setTimeout(function(){careWelcome(true);},220);
}
});
}
var t=document.getElementById('careToastSwitch');
if(t)t.addEventListener('click',function(){
settings.careToast=!careToastOn();
saveSettings();
syncCareUI();
toast(settings.careToast?'已改用应用内通知':'已恢复问候卡');
});
var n=document.getElementById('careNightSwitch');
if(n)n.addEventListener('click',function(){careToggle('careNight','深夜轻语');});
var ne=document.getElementById('careNightEditSwitch');
if(ne)ne.addEventListener('click',function(){careToggle('careNightEdit','连续编辑提醒');});
/* 隐私空间里整组移除:问候在隐私模式不会出现(careWelcome 直接返回),
   留着开关只会让人以为"打开了却不生效";settings 是两个空间共用的,
   留着入口也容易产生"我明明关了还是弹"的错觉。
   直接摘掉节点而不是 display:none——设置搜索会索引活着的 .set-row,
   隐藏但存在的行会让搜索结果跳到一片空白处 */
if(typeof window!=='undefined'&&window.__PRIVACY_MODE__){
var probe=document.getElementById('humanCareSwitch');
var group=probe&&probe.closest?probe.closest('.set-sec'):null;
if(group&&group.parentNode)group.parentNode.removeChild(group);
return;
}
syncCareUI();
}
/* @endregion */

/* @region 启动入口 */
/* 启动页退场后再显示:启动页最短展示 2000ms、退场动画 520ms,
   这里以"启动页节点是否还在"作为闸门而不是写死延迟,
   资源快慢不同的设备上都能落在同一视觉时机 */
function careWaitSplash(done){
var tries=0;
(function poll(){
var splash=document.getElementById('splash');
if(!splash||tries>16){
done();
return;
}
tries++;
setTimeout(poll,260);
})();
}
/* 真正决定"要不要问候"的地方。
   本轮按需求取消"每天一次/每次启动"的选择:每次进入应用都会问候一次,
   用户嫌烦可以点卡片上的"今天不再提示",那是当天唯一的总闸。
   force=true 供设置里刚打开开关时的预览使用,绕过锁定与 quietDay 判断 */
function careWelcome(force){
if(typeof window!=='undefined'&&window.__PRIVACY_MODE__)return;
if(typeof settings==='undefined'||!settings)return;
if(settings.humanCare===false)return;
var today=careDayKey(Date.now());
var st=careState();
var first=!st.firstShown;
if(!force&&st.quietDay===today)return;
careWaitSplash(function(){
/* 用户这时可能已经打开编辑器/设置/引导(它们都会给 body 加 locked):
   此刻弹问候只是在打断,放弃本次且不写记录,下次冷启动仍会正常问候;
   force(设置里的预览)不适用这条——预览恰恰发生在设置面板打开时 */
if(!force&&document.body.classList.contains('locked'))return;
var now=Date.now();
var slot=careSlotAt(now);
var night=careNightOn(now);
var dg=careDigest();
var line=careInsightLine(slot,first&&dg.n===0);
var meta=careChips(dg,line);
var action=careActionFor(dg,slot,night);
careDeliver('greet',slot.hi,line,meta,slot.ico,action);
var patch={day:today};
if(first)patch.firstShown=true;
careSaveState(patch);
if(typeof CareData!=='undefined'&&CareData.trackLaunch){
CareData.trackLaunch(first?'first':'boot');
}
});
}
/* @endregion */

/* @region 初始化 */
careBindSettings();
careBindCardOnce();
careBindAnyDismiss();
careBindEditWatch();
/* @endregion */
