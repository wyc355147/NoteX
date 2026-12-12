/*
* @file       js/shell/skeleton.js
* @description 页面骨架装配：启动页、侧栏、主区域、搜索页、浮层与引导
* @version     1.10.1
*/
'use strict';
/* @region 模块说明 */
/* 本模块集中注入应用主骨架的所有 HTML 片段:
   - 启动页 (#splash) —— 首屏渲染;
   - 左侧栏 (#rail) + 遮罩 (#scrim);
   - 主区域 (.main) —— 顶栏、看板、多选栏、悬浮按钮;
   - 搜索页 (#spPage);
   - 浮层与长按菜单 (#detailWrap / #ctx / #railCtx / #backupCtx / #dlgWrap / #toasts);
   - 引导页 (#onboard) + 协议查看面板 (#obSheetOverlay);
   以上节点共享同一生命周期(启动时一次性注入,运行期不重建),故合并为单一模块;
   编辑器壳与设置面板壳因体量较大,拆分至独立模块;
   注入顺序即为 DOM 顺序,顺序改变会导致层叠或引用失效,详见下方注释。

   v1.1.0 变更:
   - #ctx 长按菜单新增 .ctx-forever-always 按钮(彻底删除常驻),
     由设置 → 行为 → "彻底删除常驻"开关控制可见性;
     图标改用 trashForever(垃圾桶+X),与普通"删除"的 trash 区分;
   - #ctx 原有 .ctx-trash 彻底删除按钮图标同步更新为 trashForever;
   - .selbar 多选栏新增 #selForeverAlways 按钮(彻底删除常驻),
     位置在 .sel-normal 组内,图标同样为 trashForever;
   - .sel-trash 组的 #selForever 图标更新为 trashForever。 */
/* @endregion */
/* @region 启动页 */
/* 启动页必须最先注入:作为首屏元素,其存在时间决定应用的视觉起点;
   注入失败(如 body 尚未构建)时静默跳过,由 app.js 的启动流程兜底 */
document.body.insertAdjacentHTML('beforeend',
'<div class="splash" id="splash" aria-hidden="true">'+
'<img class="splash-icon" src="asset/Image/icon/NoteX.icon.svg" alt="">'+
'</div>'
);
/* @endregion */
/* @region 左侧栏 */
/* 侧栏 + scrim 一起注入,保证遮罩与侧栏的层叠关系在首次渲染即成立;
   侧栏导航项的 data-filter 值与 renderRail 的分发逻辑严格对应,
   任何新增分类须同步更新 render.js 的 visibleNotes 与 renderRail */
document.body.insertAdjacentHTML('beforeend',
'<aside class="rail" id="rail">'+
'<nav class="rail-nav">'+
'<button class="nav-item ripple is-active" data-filter="all"><span class="li">全部笔记</span><b id="countAll">0</b></button>'+
'<button class="nav-item ripple" data-filter="pinned"><span class="li">置顶</span><b id="countPin">0</b></button>'+
'<button class="nav-item ripple" data-filter="fav"><span class="li">收藏</span><b id="countFav">0</b></button>'+
'<button class="nav-item ripple" data-filter="inbox"><span class="li">邮箱</span><b id="countMail" class="mail-count hide">0</b></button>'+
'<button class="nav-item ripple" data-filter="trash"><span class="li">回收站</span><b id="countTrash">0</b></button>'+
'</nav>'+
'<div class="rail-label"><span>标签</span><button class="rail-tag-mgr ripple" id="tagManageBtn" title="标签管理" aria-label="标签管理"><span data-ico="moreH"></span></button></div>'+
'<div class="rail-tag-search" id="railTagSearch" hidden>'+
'<span class="rts-ico" data-ico="search"></span>'+
'<input class="rts-input" id="railTagSearchInput" type="search" placeholder="搜索标签" autocomplete="off" spellcheck="false" aria-label="搜索标签">'+
'<button class="rts-x ripple" id="railTagSearchClose" title="关闭搜索" aria-label="关闭搜索"><span data-ico="x"></span></button>'+
'</div>'+
'<div class="tag-list" id="tagList"></div>'+
/* 侧栏新建标签:入口常显(不挂 .has-tags,空标签库也要能建),
   点击后由 tagManager.js 唤起全局单行输入对话框(promptDlg)——
   对话框自带安全区留白与软键盘避让,比侧栏内联输入更稳妥。
   放在 #tagList 与 .rail-foot 之间:#tagList 每次渲染 innerHTML 全量重建,
   放进列表内会被冲掉;这里插在列表外,是稳定的兄弟节点。 */
'<button class="rail-tag-new ripple" id="railTagNewBtn" title="新建标签" aria-label="新建标签"><span data-ico="plus"></span>新建标签</button>'+
'<div class="rail-foot">'+
'<button class="rail-me ripple" id="railMeBtn" title="我的" aria-label="我的"><span class="me-ava" id="railMeAva"></span><span class="rail-me-name" id="railMeName">笔记用户</span></button>'+
'<button class="rail-set ripple" id="settingsBtn" title="设置" aria-label="设置"><span data-ico="gear"></span></button>'+
'</div>'+
'</aside>'+
'<div class="scrim" id="scrim"></div>'
);
/* @endregion */
/* @region 主区域 */
/* 主区域包含顶栏、看板、输入法避让条、多选栏与悬浮按钮;
   多选栏(.selbar)与顶栏(.topbar)共用同一 DOM 层级:
   多选态通过 body.selecting 类控制顶栏隐藏与多选栏升起,
   二者在结构上并列可避免层叠上下文交叉;
   邮箱视图的顶栏工具(#mailViewSeg)由 mail.js 运行时注入到 .tools 内;
   多选栏 .sel-normal 组新增 #selForeverAlways(彻底删除常驻按钮),
   由设置 → 行为 → "彻底删除常驻"开关控制可见性(见 overlay.css 中的规则);
   #selForever 与 #selForeverAlways 使用同一动作(彻底删除),但作用域不同:
   - #selForever 在回收站模式下显示(.sel-trash 组);
   - #selForeverAlways 在普通模式下显示(开启常驻设置后); */
document.body.insertAdjacentHTML('beforeend',
'<main class="main">'+
'<header class="selbar">'+
'<button class="ibtn ripple" id="selCancel" title="退出选择"><span data-ico="x"></span></button>'+
'<b id="selCount">已选 0 篇</b>'+
'<span class="flex1"></span>'+
'<button class="ibtn ripple" id="selAll" title="全选"><span data-ico="checkAll"></span></button>'+
'<span class="sel-group sel-normal">'+
'<button class="ibtn ripple" id="selPin" title="置顶"><span data-ico="pin"></span></button>'+
'<button class="ibtn ripple danger-i" id="selDel" title="删除"><span data-ico="trash"></span></button>'+
'<button class="ibtn ripple danger-i forever-always" id="selForeverAlways" title="彻底删除"><span data-ico="trashForever"></span></button>'+
'</span>'+
'<span class="sel-group sel-trash">'+
'<button class="ibtn ripple" id="selRestore" title="恢复"><span data-ico="restore"></span></button>'+
'<button class="ibtn ripple danger-i" id="selForever" title="彻底删除"><span data-ico="trashForever"></span></button>'+
'</span>'+
/* 标签多选复用这条动作栏本身,而不是在正文里另起一条:
   同一个 header 、同一套 .ibtn 反色按钮、同一条升起动画,
   只有按钮内容不同(组合方式 + 清空筛选);
   显隐规则在 css/components/tagManager.css(body.tag-multi / body.selecting) */
'<span class="sel-group sel-tag">'+
'<button class="ibtn ripple" id="selTagMode" title="切换组合方式"><b class="stm-txt">且</b></button>'+
'<button class="ibtn ripple" id="selTagClear" title="清空标签筛选"><span data-ico="eraser"></span></button>'+
'</span>'+
'</header>'+
'<header class="topbar">'+
'<button class="ibtn ripple menu-btn" id="menuBtn" aria-label="打开菜单"><span data-ico="menu"></span></button>'+
'<div class="today">'+
'<h1>笔记<sup id="h1Count">0</sup></h1>'+
'</div>'+
'<button class="search-btn ripple" id="searchOpen"><span data-ico="search"></span><span class="sb-txt">搜索笔记</span></button>'+
'<div class="tools">'+
'<div class="dropdown" id="sortDrop">'+
'<button class="dd-btn ripple" id="sortBtn" aria-label="排序方式">'+
'<span data-ico="filter"></span><span class="dd-txt" id="sortTxt">最近更新</span><span class="chev" data-ico="chev"></span>'+
'</button>'+
'<div class="menu">'+
'<button class="mo ripple is-on" data-value="updated"><span data-ico="check"></span>最近更新</button>'+
'<button class="mo ripple" data-value="created"><span data-ico="check"></span>最新创建</button>'+
'<button class="mo ripple" data-value="title"><span data-ico="check"></span>标题排序</button>'+
/* 回收站专属排序:默认不显示,由 body.trash-mode 的 CSS 规则放出来
   (类名统一 trash-only-sort,显隐规则在 css/components/controls.css);
   用 CSS 而不是 render 时增删节点,是为了保留 dropdown 的静态结构,
   排序下拉的事件委托与键盘顺序都不受影响 */
'<button class="mo ripple trash-only-sort" data-value="deleted"><span data-ico="check"></span>按删除时间</button>'+
'<button class="mo ripple trash-only-sort" data-value="expire"><span data-ico="check"></span>按临期时间</button>'+
'</div>'+
'</div>'+
'<div class="seg" id="viewSeg">'+
'<i class="seg-thumb"></i>'+
'<button data-value="grid" class="is-on" title="网格视图"><span data-ico="grid"></span></button>'+
'<button data-value="list" title="列表视图"><span data-ico="list"></span></button>'+
'</div>'+
'<button class="btn btn-accent ripple btn-new-top" id="newBtn"><span data-ico="plus"></span>新建笔记</button>'+
'</div>'+
'</header>'+
'<div class="tfb" id="tagFilterBar" hidden></div>'+
'<section class="board" id="board" data-view="grid"></section>'+
'<footer class="ime-bar" aria-hidden="true">'+
'<span>本地笔记</span>'+
'<span class="dot-sep"></span>'+
'<span>自动保存已开启</span>'+
'<span class="flex1"></span>'+
'</footer>'+
'</main>'+
'<button class="fab ripple" id="fab" aria-label="新建笔记"><span data-ico="plus"></span></button>'
);
/* @endregion */
/* @region 搜索页 */
/* 搜索页为覆盖在 board 之上的独立页面(z-index:90);
   在 ≥1024px 屏幕上通过 .sp{left:240px} 让出左侧栏可见区;
   内部结构:头部(返回/输入框/搜索按钮) + 主体(历史/结果) */
document.body.insertAdjacentHTML('beforeend',
'<div class="sp" id="spPage">'+
'<header class="sp-head">'+
'<button class="ibtn ripple" id="spBack" title="返回"><span data-ico="back"></span></button>'+
'<div class="sp-field">'+
'<span data-ico="search"></span>'+
'<input id="spInput" placeholder="输入关键词" autocomplete="off">'+
'</div>'+
'<button class="sp-go ripple" id="spGo">搜索</button>'+
'</header>'+
'<div class="sp-body"><div class="sp-inner" id="spBody"></div></div>'+
'</div>'
);
/* @endregion */
/* @region 浮层菜单与对话框 */
/* 本区域集中装配所有"轻量浮层"节点:
   - #detailWrap 笔记详情弹窗;
   - #ctx 笔记长按菜单(含 .ctx-forever-always 彻底删除常驻项);
   - #railCtx 侧栏长按菜单;
   - #backupCtx 备份项长按菜单;
   - #dlgWrap 确认对话框 + #toasts 通知容器;
   邮件长按菜单(#mailCtx)与只读菜单(#roCtx)由对应模块运行时注入,
   不在此处装配,避免与业务模块的初始化顺序产生耦合;
   DOM 位置变化不影响视觉:各浮层的 z-index 均已显式声明且互不相同,
   同 z-index 组内的相对顺序保持不变,层叠语义与原实现严格一致;
   .ctx-forever-always 的可见性由 overlay.css 中的
   #ctx .ctx-forever-always / body.always-forever-delete #ctx[data-mode="normal"] 规则控制 */
document.body.insertAdjacentHTML('beforeend',
'<div class="dlg-wrap" id="detailWrap">'+
'<div class="dlg">'+
'<h3>笔记详情</h3>'+
'<div class="meta-list" id="edMeta"></div>'+
'<div class="dlg-acts">'+
'<button class="btn ripple btn-accent" id="detailClose">关闭</button>'+
'</div>'+
'</div>'+
'</div>'+
'<div class="ctx" id="ctx" data-mode="normal">'+
/* 「编辑」改为「重命名」:单击卡片已经能进编辑器,菜单里再放"编辑"是重复入口;
   用户真正想要的是不起草稿就改标题(见 js/interaction/menus.js 的 case 'edit') */
'<button class="mo ripple ctx-normal" data-ca="edit"><span data-ico="edit"></span>重命名</button>'+
'<button class="mo ripple" data-ca="select"><span data-ico="multi"></span>多选</button>'+
'<button class="mo ripple ctx-normal" data-ca="pin"><span data-ico="pin"></span><span id="ctxPinTxt">置顶</span></button>'+
'<button class="mo ripple ctx-normal" data-ca="fav"><span data-ico="star"></span><span id="ctxFavTxt">收藏</span></button>'+
'<button class="mo ripple" data-ca="share"><span data-ico="share"></span>分享</button>'+
'<button class="mo ripple ctx-normal" data-ca="dup"><span data-ico="dup"></span>创建副本</button>'+
'<button class="mo ripple ctx-privacy-in" data-ca="privacyIn"><span data-ico="lock"></span>移入隐私系统</button>'+
'<button class="mo ripple ctx-trash" data-ca="restore"><span data-ico="restore"></span>恢复</button>'+
'<hr class="ctx-sep">'+
'<button class="mo ripple danger ctx-normal" data-ca="del"><span data-ico="trash"></span>删除</button>'+
'<button class="mo ripple danger ctx-trash" data-ca="forever"><span data-ico="trashForever"></span>彻底删除</button>'+
'<button class="mo ripple danger ctx-forever-always" data-ca="forever"><span data-ico="trashForever"></span>彻底删除</button>'+
'</div>'+
'<div class="ctx" id="railCtx" data-mode="trash">'+
'<button class="mo ripple danger rail-ctx-trash" data-rail-ca="emptyTrash"><span data-ico="trash"></span>清空回收站</button>'+
'<button class="mo ripple rail-ctx-mail" data-rail-ca="markAllRead"><span data-ico="mail"></span>一键已读</button>'+
'<button class="mo ripple rail-ctx-tag" data-rail-ca="tagRename"><span data-ico="edit"></span><span class="lbl">重命名</span></button>'+
'<button class="mo ripple rail-ctx-tag" data-rail-ca="tagColor"><span data-ico="palette"></span><span class="lbl">换颜色</span></button>'+
'<button class="mo ripple rail-ctx-tag" data-rail-ca="tagPin"><span data-ico="pin"></span><span class="lbl">固定到顶部</span></button>'+
'<button class="mo ripple rail-ctx-tag" data-rail-ca="tagFilter"><span data-ico="filter"></span><span class="lbl">加入多选筛选</span></button>'+
'<button class="mo ripple rail-ctx-tag" data-rail-ca="tagMerge"><span data-ico="multi"></span><span class="lbl">合并到…</span></button>'+
'<hr class="ctx-sep rail-ctx-sep">'+
'<button class="mo ripple rail-ctx-tag danger" data-rail-ca="tagDel"><span data-ico="trash"></span><span class="lbl">删除标签</span></button>'+
'<button class="mo ripple rail-ctx-taglist rail-ctx-sort" data-rail-ca="tagSortCount"><span data-ico="stats"></span><span class="lbl">按使用次数排序</span><span class="mo-ck" data-ico="check"></span></button>'+
'<button class="mo ripple rail-ctx-taglist rail-ctx-sort" data-rail-ca="tagSortName"><span data-ico="sliders"></span><span class="lbl">按名称排序</span><span class="mo-ck" data-ico="check"></span></button>'+
'<button class="mo ripple rail-ctx-taglist" data-rail-ca="tagSearch"><span data-ico="search"></span><span class="lbl">搜索标签</span></button>'+
'<hr class="ctx-sep rail-ctx-line">'+
'<button class="mo ripple rail-ctx-tag rail-ctx-tagclean" data-rail-ca="tagClean"><span data-ico="eraser"></span><span class="lbl">清理未使用标签</span></button>'+
'</div>'+
'<div class="ctx" id="backupCtx" data-mode="backup">'+
'<button class="mo ripple" data-bca="select"><span data-ico="multi"></span>多选</button>'+
'<hr class="ctx-sep">'+
'<button class="mo ripple" data-bca="restore"><span data-ico="restore"></span>恢复</button>'+
'<button class="mo ripple danger" data-bca="del"><span data-ico="trash"></span>删除</button>'+
'</div>'+
'<div class="dlg-wrap" id="dlgWrap">'+
'<div class="dlg">'+
'<h3 id="dlgTitle"></h3>'+
'<p id="dlgMsg"></p>'+
'<input class="dlg-input" id="dlgInput" type="text" hidden>'+
'<div class="dlg-acts">'+
'<button class="btn ripple" id="dlgCancel">取消</button>'+
'<button class="btn ripple" id="dlgStay" hidden>确认暂不退出</button>'+
'<button class="btn ripple btn-danger" id="dlgOk">确认</button>'+
'</div>'+
'</div>'+
'</div>'+
'<div class="toasts" id="toasts"></div>'
);
/* @endregion */
/* @region 引导遮罩与协议面板 */
/* 引导页为最高优先级遮罩(z-index:2000),须在所有业务浮层之上;
   协议查看面板(.ob-sheet-overlay)为独立子层级(z-index:2100),
   既可从引导页打开(完整遮罩),也可从设置面板打开(透明叠加,由父浮层提供模糊);
   引导期导航选择卡片(#obOptions)与设置面板中的导航卡片结构一致,
   但独立存在——引导期设置面板尚未交互,两份结构不能复用

   v1.8.0(当前)引导为四步:
   ├ ob-step-1   导航方式(原有结构,未改);
   ├ ob-step-2   账户信息:昵称 + 头像,可整步跳过;
   ├ ob-step-2b  权限统一申请(新增):通知/所有文件访问/安装未知应用,
   │             只列清单不主动弹窗,用户点哪项申请哪项,可全部跳过;
   └ ob-step-3   协议确认(同意即进入应用)。
   四处 id 的语义要一起读:
   - #obNext  第 1 步的"下一步";
   - #obNext2 第 2 步的"继续";
   - #obNext3 权限步骤的"下一步";
   - #obConfirm 协议步骤的"同意并进入"(点击即 finishOnboarding)。
   步骤切换的显隐、方向动画与进度同步统一由 onboarding.js 的 _obShowStep 驱动,
   本文件只提供静态骨架,不写任何内联事件。
   #obProgress 只在完整引导中显示:重新同意协议(data-ob="reconsent")时,
   用户只走协议一步,进度条与返回按钮一并隐藏(规则见 onboard.css)。
   头像选择打开的是相册插件 .ap-root(z-index:1140),低于引导遮罩,
   因此点击头像期间由 body.ob-pick 把引导临时降到 1090(同样在 onboard.css),
   否则引导页会把整块相册盖住 —— 这是"引导内选图"唯一的层级冲突点。 */
document.body.insertAdjacentHTML('beforeend',
'<div class="onboard" id="onboard">'+
'<div class="ob-inner">'+
/* 进度指示:四个圆点,当前步拉成胶囊(规则见 onboard.css)。
   不附带 "1 / 4" 之类的数字计数——短流程里,点的位置已经表达了"走到哪",
   再叠一个数字只是把同一个信息说两遍,还会把视线从标题上拉走。
   aria-hidden:进度是纯装饰,步骤语义由各步标题承载,不该被读屏重复播报 */
'<div class="ob-progress" id="obProgress" aria-hidden="true">'+
'<i class="is-on"></i><i></i><i></i><i></i><i></i>'+
'</div>'+
/* 第 1 步(新增):语言选择。
   作为引导第一步,让用户在进入任何界面前先定好语言,
   避免后面的导航/账户/权限/协议各步先渲染中文再整体翻成外文的闪变。
   选项顺序与 i18n.js 的 I18N_LOCALE_NAMES 一致:
   简体中文 → English → 日本語 → Русский → 繁體中文;
   每个选项显示语言自称(endonym),而非被当前语言翻译后的名字,
   这样用户在任何语言界面下都能认出自己的语言。 */
'<div class="ob-step ob-step-lang is-active">'+
'<svg class="ob-lang-globe" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.6 2.6 2.6 15.4 0 18M12 3c-2.6 2.6-2.6 15.4 0 18"/></svg>'+
'<h2 class="ob-title" data-i18n="选择您的语言">选择您的语言</h2>'+
'<p class="ob-desc" data-i18n="选择应用中使用的语言，之后可随时更改">选择应用中使用的语言，之后可随时更改</p>'+
'<div class="ob-lang-list" id="obLangList" role="radiogroup" aria-label="Language">'+
'<button class="ob-lang-card ripple is-on" type="button" role="radio" aria-checked="true" data-lang="zh-CN"><span class="ob-lang-name" data-i18n-skip>简体中文</span><span class="ob-lang-native">简体中文</span><span class="ob-lang-check"><span data-ico="check"></span></span></button>'+
'<button class="ob-lang-card ripple" type="button" role="radio" aria-checked="false" data-lang="en"><span class="ob-lang-name" data-i18n-skip>English</span><span class="ob-lang-native">英语</span><span class="ob-lang-check"><span data-ico="check"></span></span></button>'+
'<button class="ob-lang-card ripple" type="button" role="radio" aria-checked="false" data-lang="ja"><span class="ob-lang-name" data-i18n-skip>日本語</span><span class="ob-lang-native">日语</span><span class="ob-lang-check"><span data-ico="check"></span></span></button>'+
'<button class="ob-lang-card ripple" type="button" role="radio" aria-checked="false" data-lang="ru"><span class="ob-lang-name" data-i18n-skip>Русский</span><span class="ob-lang-native">俄语</span><span class="ob-lang-check"><span data-ico="check"></span></span></button>'+
'<button class="ob-lang-card ripple" type="button" role="radio" aria-checked="false" data-lang="zh-TW"><span class="ob-lang-name" data-i18n-skip>繁體中文</span><span class="ob-lang-native">繁体中文</span><span class="ob-lang-check"><span data-ico="check"></span></span></button>'+
'</div>'+
'<button class="btn btn-accent ripple ob-next" id="obNextLang" data-i18n="下一步">下一步</button>'+
'</div>'+
'<div class="ob-step ob-step-1">'+
'<div class="ob-options" id="obOptions">'+
'<button class="nav-card ripple is-on" data-nav="gesture">'+
'<div class="nav-preview">'+
'<div class="np-phone">'+
'<div class="np-screen"><i class="np-line"></i><i class="np-line short"></i><i class="np-line"></i></div>'+
'<div class="np-gesture-bar"></div>'+
'</div>'+
'</div>'+
'<div class="nav-card-info">'+
'<b>全面屏手势</b>'+
'<span>底部上滑返回桌面，侧滑返回上页</span>'+
'</div>'+
'<i class="nav-check"><span data-ico="check"></span></i>'+
'</button>'+
'<button class="nav-card ripple" data-nav="three">'+
'<div class="nav-preview">'+
'<div class="np-phone">'+
'<div class="np-screen"><i class="np-line"></i><i class="np-line short"></i><i class="np-line"></i></div>'+
'<div class="np-three-keys"><i class="npk-back"></i><i class="npk-home"></i><i class="npk-rec"></i></div>'+
'</div>'+
'</div>'+
'<div class="nav-card-info">'+
'<b>三键导航</b>'+
'<span>使用返回、主页、多任务虚拟按键</span>'+
'</div>'+
'<i class="nav-check"><span data-ico="check"></span></i>'+
'</button>'+
'</div>'+
'<p class="ob-hint">选择后，您随时可以在"设置"中修改此项。</p>'+
'<button class="ibtn ripple ob-back" data-ob-back title="返回上一步" aria-label="返回上一步"><span data-ico="back"></span></button>'+
'<button class="btn btn-accent ripple ob-next" id="obNext">下一步</button>'+
'</div>'+
/* 第 2 步:账户信息。
   - #obAvaBtn 为头像按钮,内部 #obAvaFace 承载默认图标或已选图片;
   - #obNameInput 带 maxlength=12,与 profile.js 的 PROFILE_NAME_MAX 同口径,
     超出部分由浏览器的 maxlength 先挡住,提交时再做一次码点级规整;
   - #obHello 是实时欢迎语:输入时只改 <b> 里的文本,不重建节点;
   - #obSkip 为整步跳过入口(用户明确选择"可跳过",不填即沿用默认身份) */
'<div class="ob-step ob-step-2">'+
'<button class="ibtn ripple ob-back" data-ob-back title="返回上一步" aria-label="返回上一步"><span data-ico="back"></span></button>'+
'<h2 class="ob-title">先认识一下你</h2>'+
'<div class="ob-profile">'+
'<button class="ob-avatar ripple" id="obAvaBtn" type="button" aria-label="选择头像">'+
'<span class="ob-ava-face" id="obAvaFace"><span data-ico="user"></span></span>'+
'<i class="ob-ava-edit"><span data-ico="plus"></span></i>'+
'</button>'+
'<div class="ob-name-field">'+
'<input class="ob-name-input" id="obNameInput" type="text" maxlength="12" placeholder="笔记用户" autocomplete="off" spellcheck="false" enterkeyhint="done" aria-label="昵称">'+
'</div>'+
'</div>'+
'<p class="ob-hello" id="obHello">你好，<b>笔记用户</b></p>'+
'<button class="btn btn-accent ripple ob-next" id="obNext2">继续</button>'+
'<button class="ob-skip" id="obSkip" type="button">稍后再说</button>'+
'</div>'+
/* 第 2b 步(新增):权限统一申请。
   设计取舍:不在这里主动弹任何系统窗口——引导页只列清单,
   用户点哪一项才申请哪一项,不点也能继续("稍后再说")。
   结构借用系统权限页的阅读节奏:徽标 + 标题 + 一句总述,
   再按"通知 / 存储与安装"分两组,每行图标 + 名称 + 用途 + 状态胶囊;
   状态胶囊点击即申请,开启后由 onboarding.js 实时换成"已开启"。
   三项都是"提升体验"权限,不影响写笔记本身,所以允许全部跳过。 */
'<div class="ob-step ob-step-2b">'+
'<button class="ibtn ripple ob-back" data-ob-back title="返回上一步" aria-label="返回上一步"><span data-ico="back"></span></button>'+
'<div class="ob-perm-head">'+
'<span class="ob-perm-badge"><span data-ico="key"></span></span>'+
'<h2 class="ob-title">设置应用权限</h2>'+
'<p class="ob-desc">这些权限只用于增强体验，您可以按需开启，也可以稍后到设置中随时调整。</p>'+
'</div>'+
'<div class="ob-perm-list" id="obPerms">'+
'<div class="ob-perm-group">'+
'<div class="ob-perm-group-h"><span data-ico="bell"></span>通知</div>'+
'<button class="ob-perm" data-perm="notif" type="button">'+
'<span class="ob-perm-ico"><span data-ico="bell"></span></span>'+
'<span class="ob-perm-txt"><b>通知消息</b><i>备份完成、版本更新等提醒</i></span>'+
'<span class="ob-perm-state" data-state="notif">开启</span>'+
'</button>'+
'</div>'+
'<div class="ob-perm-group">'+
'<div class="ob-perm-group-h"><span data-ico="folder"></span>存储与媒体</div>'+
'<button class="ob-perm" data-perm="allfiles" type="button">'+
'<span class="ob-perm-ico"><span data-ico="folder"></span></span>'+
'<span class="ob-perm-txt"><b>所有文件访问</b><i>把备份保存到公共存储</i></span>'+
'<span class="ob-perm-state" data-state="allfiles">开启</span>'+
'</button>'+
'<button class="ob-perm" data-perm="install" type="button">'+
'<span class="ob-perm-ico"><span data-ico="dl"></span></span>'+
'<span class="ob-perm-txt"><b>安装未知应用</b><i>应用内直接更新版本</i></span>'+
'<span class="ob-perm-state" data-state="install">开启</span>'+
'</button>'+
'<button class="ob-perm" data-perm="media" type="button">'+
'<span class="ob-perm-ico"><span data-ico="image"></span></span>'+
'<span class="ob-perm-txt"><b>照片与视频</b><i>从相册选择图片作为封面与插图</i></span>'+
'<span class="ob-perm-state" data-state="media">开启</span>'+
'</button>'+
'</div>'+
'</div>'+
'<p class="ob-perm-note"><span data-ico="info"></span>不开启也能正常写笔记，涉及功能会在需要时再向您申请。</p>'+
'<button class="btn btn-accent ripple ob-next" id="obNext3">下一步</button>'+
'<button class="ob-skip" id="obSkipPerm" type="button">稍后再说</button>'+
'</div>'+
/* 第 3 步:协议(即原第 2 步,class 与顺序后移一位) */
'<div class="ob-step ob-step-3">'+
'<button class="ibtn ripple ob-back" data-ob-back title="返回上一步" aria-label="返回上一步"><span data-ico="back"></span></button>'+
'<h2 class="ob-title">服务协议与隐私保护</h2>'+
'<p class="ob-desc">请阅读并同意以下协议，以继续使用Note 𝗫。</p>'+
'<div class="ob-agreements">'+
'<button class="ob-agree-link ripple" data-doc="user">《Note 𝗫 用户协议》</button>'+
'<button class="ob-agree-link ripple" data-doc="privacy">《Note 𝗫 隐私协议》</button>'+
'</div>'+
'<label class="acheck">'+
'<input type="checkbox" id="obAgreeCheck">'+
'<span class="acheck-box"><span data-ico="check"></span></span>'+
'<span>我已阅读并同意上述全部协议</span>'+
'</label>'+
'<button class="btn btn-accent ripple ob-confirm" id="obConfirm" disabled>同意并进入</button>'+
'</div>'+
'</div>'+
'</div>'+
'<div class="ob-sheet-overlay" id="obSheetOverlay">'+
'<aside class="sheet-panel ob-sheet-panel">'+
'<header class="sp-head2">'+
'<h2 id="obSheetTitle">协议</h2>'+
'<button class="ibtn ripple" id="obSheetClose" title="关闭"><span data-ico="x"></span></button>'+
'</header>'+
'<div class="sp-body2 ob-sheet-body md-view" id="obSheetBody"></div>'+
'</aside>'+
'</div>'
);
/* @endregion */