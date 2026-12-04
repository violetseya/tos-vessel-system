# TOS 船舶资料与结构管理

本系统用于维护船舶资料、贝位、舱盖板和箱位属性，使用 Python 标准库和 SQLite，不需要安装第三方依赖。

## 启动

双击 start_tos.bat，或在此目录打开 PowerShell 后运行：

    python migrate.py --database data/tos.sqlite
    python app.py

本机默认监听 127.0.0.1:18765。启动后在浏览器打开 http://127.0.0.1:18765，关闭终端窗口或按 Ctrl+C 可停止。

## 在线部署

仓库根目录提供 `render.yaml`，可通过 Render Blueprint 部署完整在线版。当前 Git 提交默认排除 `data/tos.sqlite`，避免将业务记录带入源码版本历史。完整部署前需将数据库文件放入私有仓库的 `data/tos.sqlite`；首次部署会将它复制到 `/var/data/tos.sqlite`，之后数据库只从持久磁盘读取和写入，不会在应用更新时覆盖已有数据。Render 会生成后台登录口令，用户名为 `admin`。首次上线后，请在 Render 环境变量中查看并妥善保存 `TOS_ADMIN_PASSWORD`。

部署步骤：

1. 将本项目放入 GitHub 私有仓库。
2. 在 Render 选择 **New > Blueprint**，连接该仓库并确认 `render.yaml` 中的服务与磁盘配置。
3. 首次部署时选择付费 Web Service 计划，因为 Render 持久磁盘仅适用于付费服务；本配置使用 0.5 CPU / 512 MB 计划和 1 GB 磁盘。
4. 部署成功后打开 Render 提供的 `onrender.com` 地址，使用 `admin` 和 Render 生成的 `TOS_ADMIN_PASSWORD` 登录。

Render 按服务实例和磁盘分别计费；当前基础实例约 7 美元/月，磁盘另计。此项目的 SQLite 文件位于单实例持久磁盘，不支持把同一个磁盘横向挂载到多个应用实例。HTTPS 由 Render 的 Web Service 提供。

在线服务使用环境变量 `TOS_HOST=0.0.0.0` 和平台提供的 `PORT`。启用 `TOS_REQUIRE_AUTH=1` 后，访问网页与 API 均需要 HTTP Basic Auth；`/healthz` 只用于主机健康检查。

如果需要连接另一份 SQLite 文件，可设置环境变量 TOS_DB_PATH 后启动 app.py。migrate.py --database <路径> 只会执行课件明确缺少的增量补齐。

## 功能

- 运行总览：显示船舶、贝位、舱盖板、箱位和冷藏箱位数量。
- 船舶资料：查询、新增、编辑和删除船舶主档。
- 船舶结构：分为“船舶贝位表”和“船舶舱盖板表”；贝位详情以船图网格展示箱位。
- 箱位画布：点击或拖动选择多个箱位，一次设置冷藏插座、危险品许可、超限许可与限制、开顶和框架箱属性；单格维护仍可用。
- 贝位创建时按列号与层号范围生成箱位坐标，避免逐个录入坐标。

当前数据库没有集装箱、闸口、堆场库存、装卸任务或配载计划表。本系统因此聚焦于现有数据库覆盖的船舶主档与船舶结构资料，不会虚构这些业务表或流程。

## SQLite 结构

data/tos.sqlite 是根据提供的 tos.sqlite 制作的工作副本，原始副本保存在 backups/tos_original.sqlite。表结构对应两份课件中的船舶资料表、贝位表、舱盖板表和箱位字段：

- `vessel`：26 个字段。
- `vessel_bay`：9 个字段。
- `vessel_hatch_cover`：4 个字段，按 `bay_id` 和舱盖板编号关联贝位。
- `vessel_slot`：15 个字段，保存箱位坐标、冷藏插座和特殊箱属性。
- `vessel_slot.is_oog_restricted` 与 `vessel_hatch_cover` 是在工作副本中补齐的课件缺项；原有箱位记录与其他数据保留。

迁移脚本可重复运行，不重建现有表。

## 文件

- app.py：本机服务与数据 API。
- static/：网页界面。
- migrate.py：可重复运行的增量补齐脚本。
- migrations/001_complete_vessel_structure.sql：新增结构的 SQL 说明。
- data/tos.sqlite：系统使用的补齐版工作数据库。
- backups/tos_original.sqlite：未补齐的原始数据库副本。
