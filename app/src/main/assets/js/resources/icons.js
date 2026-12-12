/*
* @file       js/resources/icons.js
* @description SVG图标库与勾选图形公有资源
* @version     1.14.0
*/
'use strict';
/* @region 图标构建器与图标库 */
const I=(p,w=2)=>`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
const ICON={
/* —— 通用操作图标 —— */
plus:I('<path d="M12 5v14M5 12h14"/>'),
search:I('<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>'),
pin:I('<path d="M12 17v5"/><path d="M9 10.8V7a3 3 0 0 1 6 0v3.8l2.2 1.3V14H6.8v-1.9L9 10.8Z"/>'),
trash:I('<path d="M3 6h18M8 6V4h8v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>'),
/* "彻底删除"专用图标：垃圾桶 + 叉号，语义明确区隔于普通"删除"；
   用于长按菜单彻底删除项、多选栏彻底删除按钮、
   以及设置面板"彻底删除常驻"开关的图标，
   三处共用同一图形，视觉语义统一 */
trashForever:I('<path d="M3 6h18M8 6V4h8v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="m9.5 11 5 5M14.5 11l-5 5"/>'),
dup:I('<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 4H6a2 2 0 0 0-2 2v10"/><path d="M14 11v6M11 14h6"/>'),
dl:I('<path d="M12 3v12m-5-5 5 5 5-5M5 21h14"/>'),
up:I('<path d="M12 21V9m-5 5 5-5 5 5M5 3h14"/>'),
x:I('<path d="M18 6 6 18M6 6l12 12"/>'),

/* —— 视图与导航图标 —— */
grid:I('<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>'),
list:I('<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>'),
filter:I('<path d="M3 5h18M6 12h12M10 19h4"/>'),
menu:I('<path d="M4 7h16M4 12h16M4 17h16"/>'),
/* 齿轮几何修正:旧路径误用大圆弧标志形成半圆凸包导致图标畸形,
现采用标准设置图标轮廓(直线齿臂+圆角衔接),保证齿形规整 */
gear:I('<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>'),
check:I('<path d="m5 12 5 5L20 7" pathLength="24"/>'),
checkAll:I('<path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>'),
multi:I('<rect x="3" y="3" width="18" height="18" rx="3"/><path d="m8 12 3 3 5-6"/>'),
chev:I('<path d="m6 9 6 6 6-6"/>'),
expand:I('<path d="M8 3H5a2 2 0 0 0-2 2v3M16 3h3a2 2 0 0 1 2 2v3M8 21H5a2 2 0 0 1-2-2v-3M16 21h3a2 2 0 0 0 2-2v-3"/>'),
compress:I('<path d="M3 8h3a2 2 0 0 0 2-2V3M21 8h-3a2 2 0 0 1-2 2V3M3 16h3a2 2 0 0 0 2 2v3M21 16h-3a2 2 0 0 0-2 2v3"/>'),
sliders:I('<path d="M4 8h9M17 8h3M4 16h4M12 16h8"/><circle cx="15" cy="8" r="2"/><circle cx="10" cy="16" r="2"/>'),
/* 语言设置入口图标:地球+经纬线,国际通用的"语言/地区"语义;
   与 globe(若存在)区分:此处只用三条纬线与一条经线,16px 下仍可辨 */
language:I('<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3a15 15 0 0 1 0 18a15 15 0 0 1 0-18Z"/>'),

/* —— 内容编辑图标 —— */
share:I('<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4"/>'),
edit:I('<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>'),
star:I('<path d="m12 3 2.7 5.6 6.3.8-4.6 4.3 1.2 6.1L12 17l-5.6 2.8 1.2-6.1L3 9.4l6.3-.8Z"/>'),
save:I('<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2Z"/><path d="M17 21v-8H7v8M7 3v5h8"/>'),
undo:I('<path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-15-6.7L3 13"/>'),
redo:I('<path d="M21 7v6h-6"/><path d="M3 17a9 9 0 0 1 15-6.7L21 13"/>'),
restore:I('<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>'),
back:I('<path d="M19 12H5M12 19l-7-7 7-7"/>'),
/* 默认头像:人物剪影,与全站图标同为 2px 描边;
   只在用户未设置头像时出现,颜色由容器 --ink2 决定,不随昵称变化 */
user:I('<circle cx="12" cy="8" r="3.8"/><path d="M4.9 20c.6-3.5 3.6-5.7 7.1-5.7s6.5 2.2 7.1 5.7"/>'),
clock:I('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 3"/>'),

/* —— 排版与插入图标 —— */
alignL:I('<path d="M3 6h18M3 12h12M3 18h15"/>'),
alignC:I('<path d="M3 6h18M6 12h12M5 18h14"/>'),
alignR:I('<path d="M3 6h18M9 12h12M6 18h15"/>'),
alignJ:I('<path d="M3 6h18M3 12h18M3 18h18"/>'),
indent:I('<path d="M11 7h10M11 12h10M11 17h10"/><path d="m3 8 4 4-4 4"/>'),
outdent:I('<path d="M11 7h10M11 12h10M11 17h10"/><path d="M7 8l-4 4 4 4"/>'),
link:I('<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>'),
external:I('<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/>'),
image:I('<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/>'),
table:I('<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M9 3v18"/>'),
codeb:I('<path d="m8 8-4 4 4 4M16 8l4 4-4 4"/>'),

/* —— 绘制与手势图标 —— */
minus:I('<path d="M5 12h14"/>'),
eraser:I('<path d="M20 20H8.5l-5.1-5.1a2 2 0 0 1 0-2.8l8.6-8.6a2 2 0 0 1 2.8 0l4.7 4.7a2 2 0 0 1 0 2.8L12 18.5"/><path d="m7.5 10.5 6 6"/>'),
palette:I('<circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/>'),
gesture:I('<rect x="7" y="3" width="10" height="18" rx="2"/><path d="M11 18h2"/>'),
panel:I('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/>'),
vibration:I('<rect x="9" y="5" width="6" height="14" rx="1.5"/><path d="M5.5 9v6"/><path d="M18.5 9v6"/><path d="M2.5 10.5v3"/><path d="M21.5 10.5v3"/>'),
bookmark:I('<path d="M6 3h12a1 1 0 0 1 1 1v17l-7-4.5L5 21V4a1 1 0 0 1 1-1Z"/>'),
focus:I('<path d="M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z"/><path d="M3 7V5a2 2 0 0 1 2-2h2"/><path d="M17 3h2a2 2 0 0 1 2 2v2"/><path d="M21 17v2a2 2 0 0 1-2 2h-2"/><path d="M7 21H5a2 2 0 0 1-2-2v-2"/>'),
more:I('<circle cx="12" cy="5" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="12" cy="19" r="1"/>'),
/* 横向三点:与 more 只差旋转方向。
   侧栏"标签"标题右侧的管理入口用它——标题行是横向的,
   竖排三点放在横向标题旁会被读成省略号被截断;
   其余位置仍用 more,不改语义只改朝向 */
moreH:I('<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>'),
/* 由 mail.js 迁入统一维护:邮箱导航与邮件操作图标 */

/* —— 系统与安全图标 —— */
mail:I('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>'),
/* 由 mail.js 迁入统一维护:邮件归档图标 */
archive:I('<rect x="3" y="4" width="18" height="5" rx="1"/><path d="M5 9v9a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9"/><path d="M10 13h4"/>'),
info:I('<circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><path d="M12 8h.01"/>'),
/* 段首缩进设置项之外的标点补全功能图标:对称双弧线表示成对符号 */
parentheses:I('<path d="M8 4c-3 5-3 11 0 16"/><path d="M16 4c3 5 3 11 0 16"/>'),
/* 安全分类图标:盾牌+对勾,语义为"安全防护" */
shield:I('<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/><path d="m9 12 2 2 4-4"/>'),
/* 隐私系统专用图标:闭合挂锁,语义为"独立加锁的加密空间";
   与应用锁的 shield(防护)、长按聚焦的 focus(聚焦)形成明确区分,
   避免设置项图标语义混淆 */
/* 权限专用图标:钥匙,语义为"授权/通行",与 shield(防护/应用锁)明确区分 */
key:I('<circle cx="7.5" cy="15.5" r="3.5"/><path d="m9.8 13.2 9-9"/><path d="m13.5 9.5 2.6 2.6"/><path d="m16.3 6.7 2.6 2.6"/>'),
lock:I('<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/><circle cx="12" cy="16.5" r="1.3" fill="currentColor" stroke="none"/>'),
/* "移出隐私系统"专用图标:左侧方框表示容器(隐私空间),右侧箭头指向外,
   语义清晰区隔于 up(上传,常用于导入/导出)与 back(返回,常用于导航退层);
   用于长按菜单项与多选栏按钮,两处共用同一图标保证视觉一致性 */
moveOut:I('<path d="M21 12H9"/><path d="m15 8 4 4-4 4"/><path d="M9 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4"/>'),
/* "数据统计"入口图标:三根递增柱体 + 基线,语义为数据看板;
   与 chart 类图标区分点在于基线左端起笔,更贴近"统计"而非"报表导出" */
stats:I('<path d="M4 20V13"/><path d="M10 20V8"/><path d="M16 20v-5"/><path d="M21 20H3"/>'),
/* —— 人性化关注(问候卡与设置项) —— */
/* care:双手托住一颗心,语义为"被照顾的记忆";用于设置里的"人性化关注"分组,
   与 favorite/star(收藏)明确区分——本图标不表示收藏行为,只表示关怀语气 */
care:I('<path d="M12 20.5s-7.5-4.6-7.5-9.8A4.2 4.2 0 0 1 12 8.2a4.2 4.2 0 0 1 7.5 2.5c0 5.2-7.5 9.8-7.5 9.8Z"/><path d="M8.4 12.2c0 1.5 1.2 2.7 2.7 2.7"/>'),
/* 引导页权限步骤:通知(铃)与文件夹(备份目录),bell 用标准铃铛轮廓,
   folder 用两段式普通文件夹;两者都只出现在引导权限页与相关设置行 */
bell:I('<path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>'),
folder:I('<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>'),
/* sun:日间问候卡图标,与 moon 成对;光线画成四短四长的放射线,16px 下仍可辨 */
sun:I('<circle cx="12" cy="12" r="4"/><path d="M12 2.6v2.2"/><path d="M12 19.2v2.2"/><path d="M2.6 12h2.2"/><path d="M19.2 12h2.2"/><path d="m5.4 5.4 1.6 1.6"/><path d="m17 17 1.6 1.6"/><path d="m18.6 5.4-1.6 1.6"/><path d="m7 17-1.6 1.6"/>'),
/* moon:夜间问候卡图标,单月牙无星点,避免与小尺寸下的散点噪声混淆 */
moon:I('<path d="M20.5 14.3A8.5 8.5 0 0 1 9.7 3.5a8.5 8.5 0 1 0 10.8 10.8Z"/>'),
};
const CHECK='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12 5 5L20 7"/></svg>';
/* @endregion */
