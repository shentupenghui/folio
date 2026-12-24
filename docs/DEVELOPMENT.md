# 折页开发文档

[首页](../README.md) · [产品介绍](PRODUCT.md) · [使用指南](GUIDE.md) · [多平台计划](ROADMAP.md)

本页描述 1.12 的 macOS 实现。仓库根目录包含 TypeScript 源码、Swift 宿主、构建资源及测试。其他客户端尚未实现。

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
| [src/reminders.ts](../src/reminders.ts) | 汇总独立、任务和段落提醒，与原生通知队列对接 |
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

## 运行测试

从仓库根目录执行。先完成构建。图形界面测试需要已登录的 macOS 桌面会话。Swift 存储测试会创建临时资料库。

```sh
./build/折页.app/Contents/MacOS/Folio --self-test

export CLANG_MODULE_CACHE_PATH="$PWD/build/ModuleCache"
swiftc -swift-version 5 mac/Vault.swift mac/Portable.swift mac/Storage.swift mac/Library.swift mac/FolderBackup.swift tests/Database.swift -o build/db-test
./build/db-test

swiftc -swift-version 5 mac/Vault.swift mac/Portable.swift mac/Storage.swift mac/Library.swift mac/FolderBackup.swift tests/FolderTests.swift -o build/folder-test
./build/folder-test
```

| 用例 | 检查内容 |
| --- | --- |
| [smoke.js](../tests/smoke.js) | 使用临时数据和真实 WebKit 消息桥测试编辑、任务、日历、导出、窗口、备份和重载。成功时包含 `PASS reload from disk` |
| [Database.swift](../tests/Database.swift) | 迁移、事务回滚、并发写入、版本、检索和媒体恢复 |
| [FolderTests.swift](../tests/FolderTests.swift) | 单篇写入、回收站、资料夹切换、外部冲突、迁移和中断恢复 |

### 任务和日历性能测试

```sh
node tests/benchmark.mjs
./build/PlannerBench.app/Contents/MacOS/Folio --self-test --measure-frames
```

脚本复制测试应用并加载 [planner-performance.js](../tests/planner-performance.js)。测试窗口会短暂前置。输出的 `standard` 和 `large` 分别对应额外 100 和 1,000 条任务，每行给出操作名、中位数、第 95 百分位数和最大耗时，单位为毫秒。`frames` 为动画回调间隔，窗口被遮挡时会记录 `occluded`。`search` 记录打开快速搜索、输入中文查询、等待索引返回到首批命中完成布局的耗时。详见[1.12 新功能与验证](FEATURES-1.12.md)、[1.11 验证记录](TASKS-1.11.md)和[1.10 性能报告](../Planner-1.10.md)。

## 打包检查

```sh
codesign --verify --deep --strict --verbose=1 "build/折页.app"
ditto -c -k --keepParent "build/折页.app" "build/Folio-Mac-$(uname -m).zip"
```

发布前核对 `package.json`、`mac/Info.plist` 和首页中的版本信息。生成的第三方依赖说明随应用保存在 `Contents/Resources/ThirdPartyNotices.txt`。本地构建没有开发者签名与公证。仓库中只保存必要的源码、示例资源和审核过的文档截图，排除构建物、个人资料库及签名文件。
