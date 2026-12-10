/*
* @file       js/resources/palette.js
* @description 笔记标记调色板、格式菜单色板与首次运行笔记种子
* @version     2.2.0
*/
'use strict';
/* @region 模块说明 */
/* 本模块聚合三类"静态资源初值":
   - 笔记标记调色板(PALETTE);
   - 格式菜单色板(FORMAT_COLORS);
   - 首次运行的笔记数据种子(seed);
   三者均为"应用启动即需、运行期只读"的常量,合并后消除 seed.js
   的独立存在价值极低(仅 6 行代码)的问题。 */
/* @endregion */
/* @region 笔记标记与格式菜单色板 */
/* 12 色:6 个基础色 + 6 个补充色。
   补充色按同一明度(S≈55%~65%、L≈62%~70%)向空出色相取,
   保证深色/浅色主题下文字与色点都可读;顺序不变,老标签的颜色
   (存在注册表里的十六进制)不受影响——增色只让"换下一个"
   多出 6 站,并让自动配色(tagColor 的哈希取模)分布更均匀 */
const PALETTE=['#FFC53D','#58C08B','#5B9FE3','#EF7BAE','#A78BF0','#45BFCF',
'#EF6E6E','#F2915A','#A8C95C','#6C87E8','#C97BE0','#6FB7A8'];
/* 标记色的可读名称:换色这类操作要回一句人话("换成松绿"),
   只报十六进制用户无法确认自己刚换成了什么。
   键与 PALETTE 一一对应,避免在调用方硬编码色名 */
const PALETTE_NAMES={
'#FFC53D':'琥珀黄','#58C08B':'松绿','#5B9FE3':'天青','#EF7BAE':'樱粉','#A78BF0':'藤紫','#45BFCF':'湖水青',
'#EF6E6E':'珊瑚红','#F2915A':'落日橘','#A8C95C':'嫩芽绿','#6C87E8':'靛青','#C97BE0':'葡萄紫','#6FB7A8':'青瓷'};
function paletteName(hex){
var k=String(hex||'').toUpperCase();
return PALETTE_NAMES[k]||'';
}
/* 编辑器格式菜单文字色与背景色共用的权威色板:
   index.html 不再硬编码色值,改由 js/editor/ui/formatMenu.js 在启动时动态渲染按钮;
   本常量是格式色值的唯一数据源,与 PALETTE 语义独立(标记色 vs 文字/背景色);
   规范 11.4 资源独立化:色板作为可复用资源集中维护,消除多处硬编码重复 */
const FORMAT_COLORS=[
{value:'#FF4A17',name:'朱砂'},
{value:'#E0A100',name:'琥珀'},
{value:'#1E9E5A',name:'松绿'},
{value:'#5B9FE3',name:'天青'},
{value:'#A78BF0',name:'藤紫'},
{value:'#EF7BAE',name:'樱粉'}
];
/* @endregion */
/* @region 首次运行笔记种子 */
/* 首次运行时填充示例笔记数据;返回空数组表示不预置任何示例,
   由用户从零开始创建;未来如需预置示例,在此返回数据即可,
   调用方(state.js)无需改动。 */
function seed(){
return [];
}
/* @endregion */