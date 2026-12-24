# 折页开发文档

[首页](../README.md) · [产品介绍](PRODUCT.md) · [使用指南](GUIDE.md) · [多平台计划](ROADMAP.md)

本页描述 1.15 的 macOS 实现。仓库根目录包含 TypeScript 源码、Swift 宿主、构建资源及测试。其他客户端尚未实现。

## 获取和构建

在 Apple 芯片 Mac 上准备 Apple Command Line Tools、Node.js 和 pnpm。本次验证所用工具为 Node.js 24.24.0、pnpm 11.25.0、Swift 6.4.4。编译器使用 Swift 5 语言模式，部署目标为 macOS 13。

```sh
git clone https://github.com/shentupenghui/folio.git
cd folio
xcrun --find swiftc
node --version
pnpm --version
pnpm install --frozen-lockfile
pnpm run check
bash build.sh
```

[build.sh](../build.sh) 执行类型检查，调用 [bundle.mjs](../bundle.mjs) 将脚本、样式和资源复制至 `build/web/`，生成图标，编译 Swift 文件并以临时身份签名。默认产物为 `build/折页.app`。设置 `FOLIO_BUNDLE` 可更改输出路径。修改前端后单独执行 `pnpm run web` 只刷新 `build/web/`，再次构建才会更新应用包。

**首次调试推荐使用隔离测试。** 正常运行 `open "build/折页.app"` 与安装版共用用户资料库。已在使用折页的开发者应先备份正式数据，避免两个进程同时写库。直接打开 `src/index.html` 无法提供原生文件、数据库和窗口接口。

## 模块地图

| 入口 | 负责范围 |
| --- | --- |
| [mac/main.swift](../mac/main.swift) | AppKit 生命周期、菜单、WKWebView、脚本消息分发、测试入口 |
| [src/entry.ts](../src/entry.ts)、[src/main.ts](../src/main.ts) | 主窗口启动、工作区状态、导航、命令与保存队列 |
| [src/model.ts](../src/model.ts)、[src/editor.ts](../src/editor.ts) | 文档类型、块 ID、增量数据包、Tiptap 编辑器 |
| [src/blocks.ts](../src/blocks.ts)、[src/nodes.ts](../src/nodes.ts)、[src/cards.ts](../src/cards.ts) | 块操作、自定义节点和文档卡片 |
| [src/taskTree.ts](../src/taskTree.ts)、[src/tasksPanel.ts](../src/tasksPanel.ts) | 任务树索引、筛选、排序、拖放、选区及分批渲染 |
| [src/taskDetail.ts](../src/taskDetail.ts)、[src/taskActions.ts](../src/taskActions.ts) | 富文本标题与备注、附件、详情草稿、批量改期、提醒事项导入 |
| [src/planner.ts](../src/planner.ts)、[src/taskPicker.ts](../src/taskPicker.ts)、[src/calendar.ts](../src/calendar.ts) | 重复任务、日期与提醒、每日笔记和日程视图 |
| [src/quickOpen.ts](../src/quickOpen.ts)、[src/design.ts](../src/design.ts) | 查询解析、命中分页与定位、每日模板实例化 |
| [src/reminders.ts](../src/reminders.ts)、[src/dueReminder.ts](../src/dueReminder.ts)、[mac/Alerts.swift](../mac/Alerts.swift) | 汇总提醒、截止日默认时间、权限和系统通知队列 |
| [src/calendarRefresh.ts](../src/calendarRefresh.ts)、[mac/Extras.swift](../mac/Extras.swift) | 当前日历范围、定时更新、EventKit 变化监听和通知回跳 |
| [src/collections.ts](../src/collections.ts) | 保存视图、派生反向字段、合集中多选和 CSV 编码 |
| [src/codePanel.ts](../src/codePanel.ts)、[src/calculations.ts](../src/calculations.ts) | 代码视图和按单元格依赖计算的展示值 |
| [src/formula.ts](../src/formula.ts)、[src/whiteboard.ts](../src/whiteboard.ts)、[src/print.ts](../src/print.ts) | KaTeX、白板 SVG、静态网页、PDF 与长图的内容快照 |
| [src/remote.ts](../src/remote.ts)、[mac/Workspace.swift](../mac/Workspace.swift) | 快速记录、分屏与独立窗口，主窗口负责归并写入 |
| [mac/Storage.swift](../mac/Storage.swift)、[mac/Library.swift](../mac/Library.swift) | 本机资源、SQLite 事务、检索、快照与版本 |
| [mac/Portable.swift](../mac/Portable.swift)、[mac/FolderBackup.swift](../mac/FolderBackup.swift)、[mac/Vault.swift](../mac/Vault.swift) | 分文件资料夹、自动备份、备份格式及校验 |
| [mac/Media.swift](../mac/Media.swift)、[mac/Research.swift](../mac/Research.swift)、[mac/Render.swift](../mac/Render.swift) | 附件、OCR、PDF、长图与分页输出 |
| [mac/Extras.swift](../mac/Extras.swift) | 日程、通知、导入和其他系统能力 |

## 跟踪一次编辑

1. `entry.ts` 根据窗口类型加载主应用或辅助窗口。主窗口通过 `native('boot')` 读取本地数据。`parseSpace` 校验结构，只有需要初始化时才装入示例或迁移数据。
2. 编辑器将更新后的文档树交给主窗口。`persist` 记录变更的文档 ID 或空间元数据，常规编辑合并约 240 毫秒内的变更。`flushNotes` 在写入期间保留后续修改，并在失败后重新排队。
3. `model.ts` 的 `packet` 生成包含 `notes`、`erased` 和可选 `meta` 的数据包。每篇变动的文档包含标题等头信息、顶层块与检索文本。
4. `src/ui.ts` 里的 `native` 通过 `window.webkit.messageHandlers.folio.postMessage` 发出请求。Swift 端处理 `save`，先提交本机 SQLite，再按需要更新分文件目录，将资料夹状态返回给界面。
5. 本机提交成功但外部目录不可写时，用户看到「仅本机」。保留已写入的本机版本，检查外部目录及变动来源后再决定是否重试。

## 持久化约定

| 层次 | 数据和约束 |
| --- | --- |
| 编辑器 | `Note.id` 用于跨文档链接。内容块的 `attrs.bid` 用于定位和更新。移动时保留 ID，复制子树时重新分配 ID |
| SQLite | `workspace` 存偏好和修订号，`documents` 存头信息，`blocks` 按文档、ID 和顺序分行，`versions` 保存单篇历史。事务通过修订号检查并发写入 |
| 笔记文件夹 | 当前 `workspace.json` 的目录格式为 2。文档、回收站、文件夹、合集和媒体分别存储。目录格式与内存模型里的 `version` 分开演进 |
| 备份 | 完整备份携带引用的媒体，单篇版本和本机快照有不同的恢复范围。参阅[数据和备份](GUIDE.md#数据和备份) |

`Portable` 在更改文件前核对指纹，记录待写状态，安装新内容后更新索引，再移除不再引用的 JSON。读取其他机器传来的目录时先验证结构和引用。请勿同步运行中的 SQLite 或手工编辑带校验的笔记文件。

## 修改示例

**增加任务属性**　从 `taskTree.ts` 的 `Plan`、`TaskMeta` 及 `planner.ts` 的 `taskItem` 扩展入手，明确没有该属性的旧任务如何显示。更新选择器、任务行和日历，对照 `successor` 检查重复任务的继承规则。在测试里覆盖创建、取消、确认、完成与重启。日期键使用当地日历日，测试月末、闰日及跨天事件。

**维护任务树**　正文中的 `taskList → taskItem` 是唯一任务数据。标题为首段，详情备注使用紧随其后的段落，其余块（含嵌套列表和附件）原样保留。`attrs.todo` 保存标签、置顶状态和导入标识，`attrs.plan` 独立保存日期与重复规则。`taskIndex` 只在内存中关联父项、列表与容器，绝不序列化这些反向引用。`Note.taskInbox` 区分独立待办，`Workspace.taskInboxOrder` 仅用于收件箱跨文档排序。老文档缺省这些字段时仍可打开。任务页首批最多 24 行，滚动继续追加。多选覆盖筛选中尚未挂载的行。

**原生入口**　`mac/Workspace.swift` 使用不同的 Carbon 签名区分两个快捷键。`QuickDraft.json` 和 `TaskDraft.json` 分开保存。主窗口主动请求 `reminders` 消息时才经 `mac/Extras.swift` 请求 EventKit 权限并读取未完成事项。测试构建运行 `--self-test` 时使用合成提醒，不申请权限。

**增加系统能力**　在调用侧为消息定义清晰的输入、输出和失败行为。分发入口为 `mac/main.swift`，相关实现放在对应 Swift 模块中。先验证来源、参数与文件范围，再调用系统 API。对需要授权的操作提供拒绝和取消分支，为 `--self-test` 提供模拟数据。

**改动资料库**　先构造旧格式和异常输入，验证旧版读取、写入中断、外部修改和恢复路径。旧版本数据无法无损读取时保留原文件并反馈。变更依赖时同步更新 `package.json` 和锁文件。

## 1.12 数据兼容与导出

- 文档仍为一篇一个 JSON，目录格式 2。`workspace.json` 内的 `workspace.dailyTemplate` 是模板 ID，`workspace.reminders` 为独立提醒列表。`attrs.remindAt` 在内容块上，任务继续用 `attrs.plan.alert`。`repeat: "custom"` 配合 `interval`、`unit` 和可选的 `weekday`，星期日为 0。通知队列按时间排序，将最近 60 项交给 macOS。
- 合集的 `views` 保存布局、隐藏列、筛选、分组和排序的快照。`multi`、`relation` 的单元格仍是字符串，内容分别为选项名数组、目标文档 ID 数组的 JSON 编码。关联列的 `target` 指向目标合集。反向字段按目标 ID 推导，反向编辑会写回源条目。
- `codeBlock.attrs.language` 与代码文本是持久数据。语法高亮和计算结果都是 ProseMirror 装饰。公式由受限的表达式解析器求值，按不可变表格节点缓存，禁止执行脚本。单元格引用按坐标读取，范围内合并的同一格只计算一次。
- `inlineMath` 与 `formula` 保存 `attrs.latex`，分别属于行内和块级节点。`whiteboard.attrs.scene` 的 `nodes` 保存 ID、画布坐标、形状、颜色编号和文字，`links` 保存起止 ID。预览与输出使用同一份 SVG。桌面客户端尚未升级时请避免用旧版编辑这些文档。
- `bundle.mjs` 将 KaTeX 的 WOFF2 字体嵌入本地 CSS，并生成第三方声明。离线网页使用标签及属性允许列表，拒绝脚本，引用的本地图片经 Swift 校验路径并编码。导出不会自动嵌入普通文件或其他笔记的正文。CSV 带 UTF-8 BOM，文本中可能被表格软件解释为公式的前缀会转义。
- 测试模式下 `exportHTML`、`exportCSV` 的原生处理器写入隔离目录并读回内容供断言。复制代码用测试内存模拟剪贴板。界面验证没有请求真实通知或读取用户的系统提醒事项。

## 1.15 实现说明

[使用场景与验证记录](FEATURES-1.15.md)覆盖任务树、跨文档整理、文件夹检查和导出。工作区仍为版本 1，分文件目录仍为格式 2。

### 任务一致性

- [taskTree.ts](../src/taskTree.ts) 的 `hasPendingChild` 递归检查所有下级。无论筛选或折叠隐藏了多少项，只要还有未完成的下级，禁止把父项标为结束。`restoreParents` 由底向上清除无效结束状态，保留原计划、关联和重复任务派生标记，避免重新生成同一轮任务。载入时只保存实际修复的活动文档，保留修改时间。
- [planner.ts](../src/planner.ts) 将正文中的变更按文档位置逆序处理，把新生成的重复项也纳入上层检查。独立任务列表、日历、日记和提醒共用同一判断。整组复制使用新标识，详情见 [taskReview.ts](../src/taskReview.ts)。
- [today.ts](../src/today.ts) 复用任务树筛选与排序。`todayOrder` 只记录展示顺序。`deadline` 分组按真实截止日期取未来任务。过去和未来的日历仍按日期精确匹配。当天清单按本地日历日滚动，日记和日历长清单先显示 24 项，批量操作取完整待办数组。
- [transfers.ts](../src/transfers.ts) 统一移动任务树与选中的顶层块，处理目标已有相同标识、更新传入引用、记录旧位置和校验撤销前的文档快照。

### 文件夹发现与合入

[Portable.swift](../mac/Portable.swift) 的 `FolderProbe` 在串行后台队列观察当前根目录、文档、回收站、合集和媒体子目录。扫描按路径检查 JSON 文件的元数据，复用未变化文件的摘要，发现差异后完整检查目录和引用附件。缓存仅用于提醒，不能作为写入依据。原生回调只通知主窗口复查，不传入外部脚本。前台恢复、唤醒和 45 秒定时检查覆盖失效监听和文件原地修改。

[conflicts.ts](../src/conflicts.ts) 合并短时间内的事件。应用时再次验证预览令牌、SQLite 内容和文件夹快照。涉及删除时必须明确选择。合入成功后重新载入链接和检索数据，重算系统提醒。如果原文不在变更集合中，恢复选区和滚动位置。传输和远端账号仍由用户的文件同步工具处理。

### 多条件检索、合集和导出

- [searchRules.ts](../src/searchRules.ts) 同时供 ⌘K 和已保存条件使用。常规查询同步筛选，正则在临时 Worker 中运行，1.5 秒后终止。正文标签沿格式边界解析，跳过代码和链接。侧边栏使用 `pinnedTags`。
- [embedded.ts](../src/embedded.ts) 的 `collectionView` 只保存 `collection` 和 `viewId` 两个引用以及自身块标识。空视图标识跟随当前视图。普通合集和嵌入视图复用 [collections.ts](../src/collections.ts) 的 `dataset`。计算和排序使用原始数值，`format` 仅改变展示。`calculation` 控制非空计数、求和及平均。
- [frontmatter.ts](../src/frontmatter.ts) 将 YAML 属性写成 JSON 兼容的流式序列，保留同名字段和原始类型。批量导出沿用资源相对路径。纸张尺寸同时影响 [print.ts](../src/print.ts) 的分割位置和 [Render.swift](../mac/Render.swift) 的输出介质框，页码使用 Core Text 绘制。

## 1.14 实现说明

[新版功能与验证](FEATURES-1.14.md)列出使用方式和边界。主窗口负责处理来自系统的动作，独立窗口只通过消息桥提交内容。通知回调先核对目标块与提醒时刻，再走现有编辑器事务或任务树完成逻辑。不要通过系统回调直接改库。

| 模块 | 行为 |
| --- | --- |
| [提醒中心](../src/reminders.ts)与[系统动作](../mac/Extras.swift) | `folio.task` 和 `folio.reminder` 两类操作。收到动作后串行处理。`plan.deferred` 暂存推迟前的时间，`reminderShelf` 保存无日期和已解决记录 |
| [会议关联](../src/calendar.ts) | 普通日程使用条目标识，周期日程附加原始 occurrenceDate。`meeting` 保存关联，`eventInfo` 保存可刷新的时间地点和来源标题，`parent` 指向日记。旧标识和外部标识仅用于匹配已有笔记 |
| [版本比较](../src/conflicts.ts)与[文件夹写入](../mac/Portable.swift) | `compareFolder` 比较本机、文件夹、已确认的文件摘要。`mergeFolder` 要求本次预览令牌，重新检查本机和远端，导出两份完整备份，再增量提交 SQLite。写入前再按各文件摘要检查，外部写入未完成时保留本机及备份 |
| [快速记录](../src/remote.ts) | `taskTarget` 为空时进任务收件箱，`@journal` 使用指定日期，其余值为文档 ID。`due` 独立保存 |
| [表格](../src/tableTools.ts)与[计算](../src/calculations.ts) | 使用 ProseMirror 的列宽属性。`numberFormat` 为单元格显示格式，保留底层数字或表达式，排序使用原始值 |
| [合集](../src/collections.ts) | `block` 列保存 JSON 编码的文档与块标识对，沿用 `resolveBlock` 跳转和重新定位。旧版读取含新字段的合集前请升级 |

## 1.13.1 本机日程与通知

- 每次主窗口渲染先注销上个日历视图的计时器。月历和日记共享一个可见范围。EventKit 变更、唤醒、重新激活、恢复可见经 450 ms 合并，另有 1、5、15 或 30 分钟的定时读取。0 表示停用自动触发。首次连接由用户发起，后台读取不会触发授权请求。过期响应按请求序号和 DOM 归属丢弃，日程无变化时保留原界面。
- 仅主窗口提交提醒。手动 `plan.alert` 优先。`plan.quiet` 只抑制默认截止日提醒，旧版 Apple 导入默认静音。`dueTime` 用本地 HH:mm，空字符串表示停用。`dueLog` 存已登记自动提醒的文档与块标识和时间，不含笔记文本，更新时剔除昨天及更早记录、撤回的未来提醒。补提醒由本机计算，文件格式和旧笔记无需迁移。
- `AlertQueue` 串行合并请求，按时间登记最近 60 项。用文档和块标识替换同名请求，仅撤销失效的 `task-` 请求。超出上限时在最早一项到期后补位。启动、回到前台、保存、权限变化与退出都会核对队列。注销权限不会清除文档里的安排。
- `--self-test` 使用独立的 UserDefaults 域、模拟日程和内存通知队列。验证真实的 `UNCalendarNotificationTrigger`、提醒路由、权限恢复、当天补发、手动优先、完成和静音、日历定时器及断开。系统横幅、声音、专注模式和外部日历服务仍需在获授权的 Mac 上人工验证。

## 1.13 的读写边界

- [transfers.ts](../src/transfers.ts) 按 `文档 ID:块 ID` 记录移动前的位置。`Workspace.blockMoves` 指向新的 `target` 和 `block`。如果原位置已通过撤销或版本恢复重新出现，优先返回原块。移动任务时在插入前检查整棵子树的块 ID，按需重新分配冲突项，并在同一批保存内更新现存的块链接。转子页面使用位置映射，旧引用仍能解析。文档副本、模板实例和新一期重复任务继续生成新 ID。
- [projectTasks.ts](../src/projectTasks.ts) 对同时选中的父子项去重。`taskPins` 和 `taskViews` 保存项目与分视图设置。`attrs.todo.finishedAt` 是毫秒时间戳，`cancelled` 区分取消和完成。两种结束状态都停止原任务通知。旧任务没有时间时不推算。逐项恢复会清除结束标记。跨文档撤销仅在相关内容未变化时生效。
- [dates.ts](../src/dates.ts) 将输入识别成 `dateMention`，保存本地日历日期。日历来源偏好存到本机 UserDefaults，模拟来源使用测试域。[links.ts](../src/links.ts) 只处理已知路由，对外部写入先展示文本并确认。双击签名模板属于可选分发途径，脚本本身无需该签名。
- [replace.ts](../src/replace.ts) 用单独的 Worker 处理正则并设超时。忽略零长度匹配。单次最多 30,000 处，替换后新增内容上限为 500 万字符。提交前对照文档快照，修改时自后向前应用。子页面范围取 `parent` 的下级，不会跟随普通链接进入其他项目。
- [viewRules.ts](../src/viewRules.ts) 中 `filters` 与 `sorts` 使用字段 ID。保存视图会复制条件数组、列顺序和宽度。旧的单列筛选和排序继续生效。
- [diagram.ts](../src/diagram.ts) 首次需要图表才读取应用包内 Mermaid。`diagram.attrs.source` 保存源码，渲染限制图表类型，使用严格模式并禁用 HTML 标签。导出等待图像加载，错误时停止。
- [archive.ts](../src/archive.ts) 计算范围、目录、相对链接和重名后缀。[BatchExport.swift](../mac/BatchExport.swift) 在所选父目录创建独立暂存目录，拒绝上级路径和同名目标。附件由 Storage.resource 解析。全部写完后才将暂存目录改名，取消、报错或正常终止时释放会话。PDF 输出依赖主窗口中的文档快照。
- [跨端样例](../tests/fixtures/portable-1.13.json) 由 [FolderTests.swift](../tests/FolderTests.swift) 将 `LINK` 换为模拟附件并生成校验数据。通过旧格式导入、SQLite、分文件保存和重新打开，比对规范化的 JSON。该测试验证存储层保留未知块，不能据此推断旧编辑器支持编辑新节点。

## 运行测试

从仓库根目录执行。先完成构建。图形界面测试需要已登录的 macOS 桌面会话。Swift 存储测试会创建临时资料库。

```sh
node tests/rules.mjs
./build/折页.app/Contents/MacOS/Folio --self-test --measure-frames

bash tests/storage.sh
```

| 用例 | 检查内容 |
| --- | --- |
| [rules.mjs](../tests/rules.mjs) | 离线运行，覆盖日期边界、跨重启手动排序、旧父任务修复和富文本标签 |
| [smoke.js](../tests/smoke.js) | 使用临时数据和真实 WebKit 消息桥测试编辑、任务、日历、导出、窗口、备份和重载。成功时包含 `PASS reload from disk` |
| [Database.swift](../tests/Database.swift) | 迁移、事务回滚、并发写入、版本、检索和媒体恢复 |
| [FolderTests.swift](../tests/FolderTests.swift) | 单篇写入、回收站、资料夹切换、外部冲突、迁移和中断恢复 |

### 自动清理范围

- [build.sh](../build.sh) 默认用 `mktemp` 在 build 下创建一次性模块缓存。脚本退出时只清理本次创建的目录。需要增量编译时可显式设置 `CLANG_MODULE_CACHE_PATH` 复用开发者指定的目录，该目录由开发者管理。
- `--self-test` 每次分配一个 `FolioUITest-<UUID>` 目录和一个独立的测试偏好域。工作数据库、便携文件夹、模拟导出和 PDF 回读样本都在这个目录中。`atexit` 按创建时记录的根目录清理，切换测试文件夹不会改变删除目标。数据库回归以 `defer` 清理 `FolioDBTest-<UUID>` 和对应偏好域，文件夹测试同样清理其临时根。
- 默认不会把测试截图、打印样本留在仓库。需要人工检查时给 `--self-test` 再加 `--keep-previews`，此时样本写入 build。测试工具、手动保留的预览、应用包和压缩包不在自动回收范围。异常断电或强制结束可能留有临时目录。清理不扫描用户目录，不涉及正式资料库、搜索索引、历史版本或任何正式备份。

### 任务和日历性能测试

```sh
node tests/benchmark.mjs
./build/PlannerBench.app/Contents/MacOS/Folio --self-test --measure-frames
```

脚本复制测试应用并加载 [planner-performance.js](../tests/planner-performance.js)。测试窗口会短暂前置。输出的 `standard` 和 `large` 分别对应额外 100 和 1,000 条任务，每行给出操作名、中位数、第 95 百分位数和最大耗时，单位为毫秒。`extra` 包含打开日记、确认跨文档移动和撤销。`frames` 为动画回调间隔，窗口被遮挡时会记录 `occluded`。`search` 记录打开快速搜索、输入中文查询、等待索引返回到首批命中完成布局的耗时。`folder` 核对后台发现的模拟外部修改数，并在扫描期间输入、切换任务和日期，验证保存并重载后的正文。详见[1.15 验证记录](FEATURES-1.15.md)、[1.13 验证与限制](FEATURES-1.13.md)、[1.12 新功能与验证](FEATURES-1.12.md)、[1.11 验证记录](TASKS-1.11.md)和[1.10 性能报告](../Planner-1.10.md)。

## 打包检查

```sh
codesign --verify --deep --strict --verbose=1 "build/折页.app"
ditto -c -k --keepParent "build/折页.app" "build/Folio-Mac-$(uname -m).zip"
```

发布前核对 `package.json`、`mac/Info.plist` 和首页中的版本信息。生成的第三方依赖说明随应用保存在 `Contents/Resources/ThirdPartyNotices.txt`。本地构建没有开发者签名与公证。仓库中只保存必要的源码、示例资源和审核过的文档截图，排除构建物、个人资料库及签名文件。
