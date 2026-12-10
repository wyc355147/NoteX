/*
* @file       js/shell/editorSkeleton.js
* @description 页面骨架装配：编辑器浮层与全局格式菜单
* @version     1.0.1
*/
'use strict';
/* @region 模块说明 */
/* 本模块装配编辑器浮层与格式菜单两个强关联节点:
   - 格式菜单(.fmenu)由编辑器的 .fmtOpen 按钮触发,生命周期与编辑器绑定;
   - 二者均为用户编辑会话的直接组成部分,合并为同一装配模块;
   editor 壳的注入必须先于 fmtMenu:菜单定位于 fixed 坐标,
   但 fmtOpen 按钮位于编辑器内部,DOM 结构上先有编辑器再有菜单更符合直觉 */
/* @endregion */
/* @region 编辑器装配 */
/* 编辑器浮层(.overlay#overlay)包含分栏容器(.ed-split)与两侧:
   - .ed-side 为工具侧栏,含分栏拖拽手柄(.ed-handle)与多段工具区;
   - .ed-main 为编辑主区,含头部(移动端悬浮)、标题/正文输入、底部工具栏;
   桌面端由 .ed-divider 拖拽分栏,移动端由 .ed-handle 拖拽底部抽屉;
   编辑器结构中有两处 .ed-close(侧栏与主区头部),事件绑定在 editorBindings.js
   中通过 $$ 统一处理 */
document.body.insertAdjacentHTML('beforeend',
'<div class="overlay" id="overlay">'+
'<aside class="editor" id="editor" role="dialog" aria-modal="true" aria-label="笔记编辑器">'+
'<div class="ed-split" id="edSplit" data-side="left">'+
'<section class="ed-side">'+
'<div class="ed-handle" id="edHandle" aria-hidden="true"><i></i></div>'+
'<header class="side-top">'+
'<button class="ibtn ripple ed-close" title="关闭"><span data-ico="x"></span></button>'+
'<span class="flex1"></span>'+
'<button class="ibtn ripple focusBtn" title="全屏编辑">'+
'<span class="ic-a" data-ico="expand"></span><span class="ic-b" data-ico="compress"></span>'+
'</button>'+
'</header>'+
'<div class="side-sec side-tools">'+
'<div class="side-label">工具</div>'+
'<div class="seg seg-sm seg-full modeSeg">'+
'<i class="seg-thumb"></i>'+
'<button data-value="write" class="is-on">编辑</button>'+
'<button data-value="preview">预览</button>'+
'</div>'+
'<div class="tool-row">'+
'<button class="ibtn ripple undoBtn" title="撤销"><span data-ico="undo"></span></button>'+
'<button class="ibtn ripple redoBtn" title="重做"><span data-ico="redo"></span></button>'+
'<button class="ibtn ripple saveAct" title="保存"><span data-ico="save"></span></button>'+
'<button class="dd-btn ripple fmtOpen" title="格式工具">'+
'<span class="aa-lab" style="font:700 13px var(--font-d)">Aa</span>格式<span class="chev" data-ico="chev"></span>'+
'</button>'+
'</div>'+
'</div>'+
'<div class="side-sec">'+
'<div class="side-label">笔记</div>'+
'<div class="note-acts">'+
'<button class="ibtn ripple" id="pinBtn" title="置顶"><span data-ico="pin"></span></button>'+
'<button class="ibtn ripple fav-btn" title="收藏"><span data-ico="star"></span></button>'+
'<button class="ibtn ripple" id="shareBtn" title="分享"><span data-ico="share"></span></button>'+
'<button class="ibtn ripple" id="copyBtn" title="创建副本"><span data-ico="dup"></span></button>'+
'<button class="ibtn ripple" id="dlBtn" title="导出"><span data-ico="dl"></span></button>'+
'<button class="ibtn ripple" id="trashBtn" title="删除"><span data-ico="trash"></span></button>'+
'</div>'+
'</div>'+
'<div class="side-sec">'+
'<div class="side-label">笔记颜色</div>'+
'<div class="swatches" id="swatches"></div>'+
'</div>'+
'<div class="side-sec">'+
'<div class="side-label">标签</div>'+
'<div class="ed-tags-row">'+
'<div class="ed-tags" id="edTags"></div>'+
'<input id="tagInput" placeholder="+ 标签" autocomplete="off">'+
'</div>'+
'<div class="ed-tags-suggest" id="tagSuggest"></div>'+
'</div>'+
'<div class="side-sec">'+
'<div class="side-label">字号</div>'+
'<div class="seg seg-sm seg-full" id="fontSeg">'+
'<i class="seg-thumb"></i>'+
'<button data-value="sm">小</button><button data-value="md">标准</button><button data-value="lg">大</button>'+
'</div>'+
'</div>'+
'<div class="side-sec">'+
'<div class="side-label">更多</div>'+
'<button class="detail-open ripple" id="detailOpen"><span data-ico="sliders"></span>笔记详情</button>'+
'</div>'+
'</section>'+
'<div class="ed-divider" id="edDivider" title="拖动调整宽度 · 双击复位"><i></i></div>'+
'<section class="ed-main">'+
'<header class="ed-mhead">'+
'<button class="ibtn ripple details-btn" id="detailsBtn" title="功能面板"><span data-ico="sliders"></span></button>'+
'<span class="flex1"></span>'+
'<button class="ibtn ripple ed-close" title="关闭"><span data-ico="x"></span></button>'+
'</header>'+
'<div class="ed-body" id="edBody">'+
'<textarea class="ed-title" id="edTitle" placeholder="未命名笔记" maxlength="80" rows="1"></textarea>'+
'<textarea id="edContent" placeholder="开始书写……" spellcheck="false"></textarea>'+
'<div class="md-view" id="mdView" hidden></div>'+
'</div>'+
'<header class="ed-toolbar">'+
'<button class="dd-btn ripple fmtOpen" title="格式工具">'+
'<span class="aa-lab" style="font:700 13px var(--font-d)">Aa</span>格式<span class="chev" data-ico="chev"></span>'+
'</button>'+
'<div class="seg seg-sm modeSeg">'+
'<i class="seg-thumb"></i>'+
'<button data-value="write" class="is-on">编辑</button>'+
'<button data-value="preview">预览</button>'+
'</div>'+
'<button class="ibtn ripple undoBtn" title="撤销"><span data-ico="undo"></span></button>'+
'<button class="ibtn ripple redoBtn" title="重做"><span data-ico="redo"></span></button>'+
'<button class="ibtn ripple saveAct" title="保存"><span data-ico="save"></span></button>'+
'</header>'+
'<button class="quick-scroll-btn" id="quickScrollBtn" title="滚动到底部" aria-label="快速定位"><span data-ico="chev"></span></button>'+
'</section>'+
'<div class="sheet-scrim" id="sheetScrim"></div>'+
'</div>'+
'</aside>'+
'</div>'
);
/* @endregion */
/* @region 全局格式菜单 */
/* 颜色按钮组(.fm-colors)的结构由 formatMenu.js 在启动时依据 palette.js
   的 FORMAT_COLORS 动态渲染,此处仅保留空容器与 data-color-group 标识;
   任何新增格式按钮须同步更新 editor/format.js 的 FMT 操作集与 menus.js
   的事件委托处理 */
document.body.insertAdjacentHTML('beforeend',
'<div class="fmenu" id="fmtMenu" role="menu" aria-label="格式工具">'+
'<div class="fm-lab">标题</div>'+
'<div class="fm-row">'+
'<button class="fmb mono" data-fmt="h1" title="一级标题">H1</button>'+
'<button class="fmb mono" data-fmt="h2" title="二级标题">H2</button>'+
'<button class="fmb mono" data-fmt="h3" title="三级标题">H3</button>'+
'<button class="fmb mono" data-fmt="h4" title="四级标题">H4</button>'+
'</div>'+
'<div class="fm-lab">文字样式</div>'+
'<div class="fm-row">'+
'<button class="fmb g-b" data-fmt="bold" title="加粗">B</button>'+
'<button class="fmb g-i" data-fmt="italic" title="斜体">I</button>'+
'<button class="fmb g-u" data-fmt="underline" title="下划线">U</button>'+
'<button class="fmb g-s" data-fmt="strike" title="删除线">S</button>'+
'<button class="fmb g-m" data-fmt="mark" title="高亮">A</button>'+
'<button class="fmb" data-fmt="sub" title="下标">x₂</button>'+
'<button class="fmb" data-fmt="sup" title="上标">x²</button>'+
'<button class="fmb mono" data-fmt="code" title="行内代码">`</button>'+
'</div>'+
'<div class="fm-lab">段落</div>'+
'<div class="fm-row">'+
'<button class="fmb" data-fmt="alignL" title="左对齐"><span data-ico="alignL"></span></button>'+
'<button class="fmb" data-fmt="alignC" title="居中对齐"><span data-ico="alignC"></span></button>'+
'<button class="fmb" data-fmt="alignR" title="右对齐"><span data-ico="alignR"></span></button>'+
'<button class="fmb" data-fmt="alignJ" title="两端对齐"><span data-ico="alignJ"></span></button>'+
'<i class="fm-gap"></i>'+
'<button class="fmb" data-fmt="outdent" title="减少缩进"><span data-ico="outdent"></span></button>'+
'<button class="fmb" data-fmt="indent" title="增加缩进"><span data-ico="indent"></span></button>'+
'<i class="fm-gap"></i>'+
'<button class="fmb mono" data-fmt="quote" title="引用">&gt;</button>'+
'</div>'+
'<div class="fm-lab">列表</div>'+
'<div class="fm-row">'+
'<button class="fmb" data-fmt="ul" title="无序列表"><span data-ico="list"></span></button>'+
'<button class="fmb mono" data-fmt="ol" title="有序列表">1.</button>'+
'<button class="fmb" data-fmt="task" title="任务清单"><span data-ico="multi"></span></button>'+
'</div>'+
'<div class="fm-lab">插入</div>'+
'<div class="fm-row">'+
'<button class="fmb" data-fmt="link" title="插入链接"><span data-ico="link"></span></button>'+
'<button class="fmb" data-fmt="image" title="插入图片"><span data-ico="image"></span></button>'+
'<button class="fmb" data-fmt="table" title="插入表格"><span data-ico="table"></span></button>'+
'<button class="fmb" data-fmt="codeblock" title="代码块"><span data-ico="codeb"></span></button>'+
'<button class="fmb" data-fmt="hr" title="分隔线"><span data-ico="minus"></span></button>'+
'</div>'+
'<div class="fm-lab">文字颜色</div>'+
'<div class="fm-row fm-colors" data-color-group="text"></div>'+
'<div class="fm-lab">背景颜色</div>'+
'<div class="fm-row fm-colors" data-color-group="bg"></div>'+
'<hr class="fm-sep">'+
'<div class="fm-row">'+
'<button class="fmb wide" data-fmt="clear" title="清除所选内容的全部格式"><span data-ico="eraser"></span>清除格式</button>'+
'</div>'+
'</div>'
);
/* @endregion */