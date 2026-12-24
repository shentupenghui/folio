<p align="center"><img src="assets/brand.svg" width="76" alt="折页图标"></p>
<h1 align="center">折页 Folio</h1>
<p align="center"><strong>写在笔记里的待办，也能在日历里找到。</strong></p>
<p align="center">本地优先 · 块编辑 · 双向链接 · 任务与日历 · 一篇笔记一个 JSON</p>
<p align="center">
  <a href="docs/PRODUCT.md">产品介绍</a> ·
  <a href="docs/GUIDE.md">使用指南</a> ·
  <a href="docs/DEVELOPMENT.md">开发文档</a> ·
  <a href="docs/ROADMAP.md">多平台计划</a>
</p>

![折页编辑器中的京都秋日漫游笔记，包含封面、子文档和待办](docs/screenshots/editor.png)

**折页是一款本地优先的个人笔记应用。** 比如，在旅行计划里写下「预约岚山的小火车」，给这条待办选个日期。当天打开日历就能看到它，点标题回到原文，车次、路线和同行人的备注都在旁边。勾选完成后，原文和任务列表也会更新。

当前仓库提供 **macOS 1.15** 的源码。Windows、Android 和鸿蒙客户端已列入[多平台计划](docs/ROADMAP.md)，暂未发布。

[**1.15 新功能与验证记录**](docs/FEATURES-1.15.md)　昨天没做完的事项会出现在今天的任务、日记和日历里。子任务没结束时，父任务保持打开。还可以跨文档移动所选内容，在正文中编辑合集，或直接比较其他设备同步过来的修改。

[**1.14 新功能与验证记录**](docs/FEATURES-1.14.md)　在 Mac 通知中完成或推迟待办。把会议笔记放回对应日期，从快速录入直达项目。同步文件夹出现冲突时逐篇比较，也能同时保留两个版本。

[**系统提醒与日历刷新**](docs/GUIDE.md#系统通知和截止日提醒)　待办可在截止日当天收到 Mac 通知。日历和每日笔记会自动更新已连接的 Apple 日程。

[**1.13 新功能与验证记录**](docs/FEATURES-1.13.md)　把多项待办连同子任务一起移到项目里，原来的块链接仍可定位。在每日笔记里完成任务、改期和打开会议笔记。新增跨子页面替换、Mermaid、组合筛选和批量导出。

## 可以用它做什么

- **写作与整理**　通过 `/` 插入内容块，拖动段落，组合子页面。用 `[[` 连接文档，用标签、反向链接和关系图谱找回资料。
- **安排工作**　在笔记中拆分多级任务，在任务页查看完成进度、拖动排序、按标签筛选或批量改期。按 ⌥⌘J 快速记录任务，也可按需导入 Apple 提醒事项。
- **阅读与交付**　在本机检索图片与 PDF 中的文字，摘录带页码的引用，导出离线 HTML、Markdown、PNG 长图或分页 PDF。
- **组织项目**　在合集里用多选和关联字段串起会议、项目与文档，保存常用视图，按当前筛选导出 CSV。
- **管理文件**　笔记和附件保存在本机。选择一个普通文件夹即可获得分文件副本，也能单独导出加密备份。

| 任务按来源归组 | 日历里查看当天安排 |
| --- | --- |
| [![任务列表](docs/screenshots/tasks.png)](docs/screenshots/tasks.png) | [![月历与当天安排](docs/screenshots/calendar.png)](docs/screenshots/calendar.png) |

## 在 Mac 上运行

当前在 Apple 芯片 Mac 上构建和测试，最低部署目标为 macOS 13。准备好 Apple Command Line Tools、Node.js 和 pnpm 后执行以下命令。

```sh
git clone https://github.com/shentupenghui/folio.git
cd folio
pnpm install --frozen-lockfile
bash build.sh
open "build/折页.app"
```

首次使用会创建示例笔记。构建产物使用本地签名。已有折页资料库的开发者可先运行[隔离测试](docs/DEVELOPMENT.md#运行测试)，正常启动会打开本机的正式资料库。

## 数据由你保管

无需应用账号即可离线写作。折页用 SQLite 保存工作数据和版本历史，同时将每篇文档写入所选文件夹的 `documents/<ID>.json`。如果用同步工具，请同步整个笔记文件夹，并避免两台设备同时编辑。遇到外部改动时，在「设置 → 比较文件夹更改」中逐篇选择要保留的版本。

普通文件夹与普通备份均为明文。迁移或共享前请阅读[文件夹与恢复说明](docs/GUIDE.md#设置笔记文件夹)。

## 项目文档

| 文档 | 内容 |
| --- | --- |
| [产品介绍](docs/PRODUCT.md) | 写作、任务与资料整理的使用场景，产品边界 |
| [使用指南](docs/GUIDE.md) | 快捷键、编辑、日历、导入导出和恢复 |
| [开发文档](docs/DEVELOPMENT.md) | 构建、架构、数据流、调试和测试 |
| [多平台计划](docs/ROADMAP.md) | Windows、Android、鸿蒙的复用边界与验收建议 |
| [1.15 新功能与验证](docs/FEATURES-1.15.md) | 任务层级、今日顺延、文件夹检测、标签与检索、嵌入合集、PDF 和 Markdown |
| [1.14 新功能与验证](docs/FEATURES-1.14.md) | 系统通知、日历自动刷新、会议笔记、冲突处理、正文任务、表格和合集 |
| [1.13 新功能与验证](docs/FEATURES-1.13.md) | 任务整理、每日笔记、系统链接、技术写作、项目导出和测试缓存 |
| [1.12 新功能与验证](docs/FEATURES-1.12.md) | 搜索、计划、技术笔记、合集、白板及离线交付 |
| [任务和日历性能验证](docs/TASKS-1.11.md) | 1.11 版本的测量条件、结果和局限 |
