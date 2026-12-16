# 循岗 EvidPath

> 拒绝黑盒打分，每分都有出处

可解释的 AI 求职决策官（TRAE AI 全国大学生创造力大赛 · 校园生活赛道参赛作品）。
不替用户写简历，而是回答「这个岗位为什么匹配 / 不匹配、风险在哪、简历先改哪里」。

## 架构

- 前端：Vite + React + TypeScript
- 后端：单 Express 进程，生产环境同源托管 Vite 构建产物与 `/api/*`；默认仍然是无数据库的共享内存模式，只有显式开启 `EVIDPATH_AUTH_ENABLED=1` 才启用账号与 SQLite
- 端口：监听 `process.env.PORT ?? 3001`（部署平台强制注入 `PORT=8000`）；可用 `HOST` 指定绑定地址，生产建议 `HOST=127.0.0.1` 交由同机 nginx 反代
- 密钥纪律：只读环境变量，接口仅回布尔状态，永不回传原值；生产环境仅支持经部署工具链 `runtime.environment` 注入，平台无环境变量管理界面

## 本地运行

```bash
npm install
npm run dev      # 一条命令同时起前端（5173）与 API（本机 3017），不启用账号
```

本地启用账号模式（注册 / 登录 / 个人档案 / 简历版本 / 投递持久化）：

```bash
npm run dev:auth                      # 自动注入 EVIDPATH_AUTH_ENABLED=1 与 EVIDPATH_DATA_DIR=../evidpath-data
EVIDPATH_DATA_DIR=/tmp/evidpath-data npm run dev:auth   # 自定义数据目录（可用外部环境变量覆盖）
```

- 要求 Node ≥ 22.5（`node:sqlite` 内置；22.5–22.12 需额外加 `--experimental-sqlite`，建议 Node 22.13+ 或 24 LTS）。
- 数据目录必须位于代码仓库之外，默认 `../evidpath-data`（与仓库同级）；仓库内目录会被启动检查直接拒绝。
- `npm run dev:auth` 同时注入 `EVIDPATH_PUBLIC_ORIGIN=http://localhost:5173`（Vite 源），因此请用打印出的 `http://localhost:5173` 访问；换成 `127.0.0.1` 时同源校验会拒绝登录等写请求。切回无账号模式仍用 `npm run dev`，行为与之前完全一致。
- 数据文件为 `<数据目录>/evidpath.sqlite`（另有 `-wal` / `-shm`），已被 `.gitignore` 的 `*.sqlite*` 规则覆盖，不要提交。清空本地测试数据：停服务后删除整个数据目录（或换一个 `EVIDPATH_DATA_DIR`），备份见下文「在线备份」。

生产形态验证：

```bash
npm run build
npm start        # 默认 3001；本机 3001 被占用时可用 PORT=3017 npm start
```

## 同步真实招聘岗位

在项目目录使用有原表读取权限的 `lark-cli` 用户身份运行：

```bash
node scripts/sync-feishu-jobs.mjs
```

脚本只读指定的「27届网申汇总表」视图，跑完所有分页、确认同一修订后才替换 `data/feishu-jobs.local.json`。快照不会提交至 Git；刷新失败保留上次快照。已启动的服务会在目录缓存到期（5 分钟）后读取新版本，重启服务可立即读取。

快照保留校招和日常、暑期、寒假、转正等实习。未提供投递链接的实习仍可浏览详情；没有投递入口的校招维持原筛选口径。商赛、社招、未明确类型的记录和原表备注不纳入。每条保留原公告的岗位串，投递状态以招聘方为准。没有安装快照的环境仍使用原有求职站中转服务；同步命令不修改飞书，也不会自动发布或定时同步。

## 账号与个人数据持久化（可选 ECS 模式）

默认不开启：不设置任何 `EVIDPATH_*` 变量时，服务与原版本完全一致（共享内存模式，Node 20 也可运行）。开启账号模式需要 Node ≥ 22.5（内置 `node:sqlite`；22.5–22.12 需加 `--experimental-sqlite`，建议 Node 22.13+ 或 24 LTS），并在代码仓库之外准备数据目录；本地可直接用 `npm run dev:auth`。

```bash
EVIDPATH_AUTH_ENABLED=1 \
EVIDPATH_DATA_DIR=/var/lib/evidpath \
EVIDPATH_PUBLIC_ORIGIN=https://evidpath.example.com \
EVIDPATH_COOKIE_SECURE=1 \
EVIDPATH_TRUST_PROXY_LOOPBACK=1 \
HOST=127.0.0.1 \
PORT=3017 \
node server/index.js
```

- 登录注册：`POST /api/auth/register`、`POST /api/auth/login`、`POST /api/auth/logout`、`GET /api/auth/me`。密码使用 scrypt + 随机盐，会话 token 只以 sha256 哈希落库；Cookie 为 HttpOnly、SameSite=Lax，HTTPS 模式追加 Secure。
- 私有数据：`/api/candidate`、`/api/account/resumes*`、`/api/applications*`、`/api/dashboard/overview` 全部要求登录，未登录返回 401，不会回落共享演示数据；数据归属只取服务端认证 `user_id`，跨用户猜 id 一律 404。
- 简历版本：原 PDF（BLOB，≤5MB）、解析结果与编辑稿一起保存；可下载原件、恢复编辑稿、重命名、设置默认版本。新建投递会快照当时的默认简历版本。
- 真实岗位：账号模式下可从岗位池（含飞书快照真实校招/实习）创建投递，保存岗位标题/公司/城市/外链快照；状态从「待投递」开始，不宣称本站已代投。
- 安全边界：状态修改请求做 Origin / Sec-Fetch-Site 同源校验；认证与私有响应 `Cache-Control: no-store`；登录/注册有限流；`POST /api/demo/reset` 在账号模式固定 403，避免清空共享数据。
- 反代与真实 IP：默认只信 `socket.remoteAddress`。只有 nginx 与 Node 同机且设置 `EVIDPATH_TRUST_PROXY_LOOPBACK=1` 时，才从 `X-Forwarded-For` 右侧取第一个非 loopback 地址；绝不无条件信任 XFF/X-Forwarded-Host。
- nginx 同机反代示例（Node 只监听 127.0.0.1:3017）：

```nginx
location / {
  proxy_pass http://127.0.0.1:3017;
  proxy_set_header Host $host;
  proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
}
```

此时 `EVIDPATH_PUBLIC_ORIGIN` 必须与浏览器地址栏的站点源完全一致（如 `https://evidpath.example.com`），否则同源校验会拒绝状态修改请求。
- 数据边界：`EVIDPATH_DATA_DIR` 必须位于仓库外，启动时自动创建目录（0700）与数据库（0600）；服务重启后用户、档案、简历原件与投递记录仍在。
- 迁移导入：开始导入时冻结账号身份与 epoch，每次服务端写入及投递循环前后都校验；导入中退出/换号会立即停止，不会把旧账号的导入投递写进新账号，也不会提示导入成功。

运维查询（只读，不创建数据库，不输出密码/Token/简历正文）：

```bash
EVIDPATH_DATA_DIR=/var/lib/evidpath node scripts/account-data.mjs            # 表行数
EVIDPATH_DATA_DIR=/var/lib/evidpath node scripts/account-data.mjs check      # integrity_check
EVIDPATH_DATA_DIR=/var/lib/evidpath node scripts/account-data.mjs list-users # 脱敏用户名
EVIDPATH_DATA_DIR=/var/lib/evidpath node scripts/account-data.mjs list-resumes --user <用户ID或用户名>
EVIDPATH_DATA_DIR=/var/lib/evidpath node scripts/account-data.mjs list-applications --user <用户ID或用户名>
```

在线备份（SQLite backup API，不直接拷贝活跃 WAL；自动 integrity_check 与行数校验）：

```bash
EVIDPATH_DATA_DIR=/var/lib/evidpath node scripts/backup-account-data.mjs
EVIDPATH_DATA_DIR=/var/lib/evidpath node scripts/backup-account-data.mjs --out /var/backups/evidpath
```

### 阿里云 ECS 上如何查看与备份

1. SSH 登录 ECS 后，用 `sudo -u evidpath`（或运行服务的专用系统用户）执行上面的查询脚本；不要用 `cat` 直接看数据库文件。
2. 数据库路径固定为 `$EVIDPATH_DATA_DIR/evidpath.sqlite`，权限应为目录 `700`、文件 `600`；`node scripts/account-data.mjs check` 的 `integrity_check` 应为 `ok`。
3. 备份默认写入 `$EVIDPATH_DATA_DIR/backups/`，也可用 `--out` 指向独立磁盘；恢复时先停服务，将备份文件替换为新数据库后再启动，并用 `check` 复核。
4. 建议用 cron 每日执行一次备份，并把备份目录纳入云盘快照或异地同步；备份目录不要放在 nginx 的 Web 根目录下。

## 数据声明

候选人「李明」、样例 JD 和默认投递记录均为虚构。岗位池另展示有来源标识的真实校招与实习记录，可用于筛选、查看公告、收藏和跳转投递；飞书表没有完整 JD 时，决策评分、对比和备战包仍仅支持样例。

开启账号模式后，新账号的求职档案、简历版本与投递记录均为空，不会继承演示候选人；只有用户主动上传/填写后才产生个人数据。游客仍可浏览公共岗位、在本机解析简历，但个人投递与在线备份需登录后使用。
