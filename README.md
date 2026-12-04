# TOS 船舶资料与结构管理

用于课堂演示船舶资料、船舶贝位、舱盖板和箱位属性维护。箱位画布支持拖选和批量设置。

## GitHub Pages 课堂演示

网页发布目录为 `docs/`，包含合成的示例船舶数据，不含本地 SQLite 数据库。演示网页可公开访问；新增、编辑和批量设置会保存在当前浏览器的本地存储中，不会同步给其他浏览器或访问者。侧栏的“重置演示数据”可恢复初始示例。

GitHub Pages 的发布源设置为 `main` 分支的 `/docs` 目录。推送 `docs/` 更新后，GitHub 会自动更新演示站点。

## 本机 SQLite 版

双击 `start_tos.bat`，或在此目录运行：

    python migrate.py --database data/tos.sqlite
    python app.py

浏览器打开 http://127.0.0.1:18765。此模式使用本机的 `data/tos.sqlite`，与 GitHub Pages 上的示例数据相互独立。

## 功能

- 运行总览：显示船舶、贝位、舱盖板、箱位与冷藏箱位数量。
- 船舶资料：搜索、新增、编辑和删除船舶主档。
- 船舶结构：维护贝位表、舱盖板表及船图箱位。
- 箱位画布：点击或拖动选择箱位，统一设置冷藏、危险品、超限、开顶和框架箱属性。
- 贝位创建：按列号和层号范围生成箱位坐标。

## 数据库结构

本机数据库依据提供的课件和 `tos.sqlite` 工作副本补齐，包含：

- `vessel`：26 个船舶资料字段。
- `vessel_bay`：9 个船舶贝位字段。
- `vessel_hatch_cover`：4 个舱盖板字段。
- `vessel_slot`：15 个箱位字段。

公开演示版只使用 `docs/demo-data.js` 中的合成记录。`.gitignore` 排除了 `data/tos.sqlite` 和 `backups/`，不应将本机业务数据库添加到公开仓库。
