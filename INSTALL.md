# 安装与配置 Magpie 路由连线图

先确认用户正在使用的 Magpie Web 实例，在同一运行环境和配置目录下安装。无法确定目标时，请用户提供去掉登录参数的 Web 地址。密钥和快照留在本机，不要贴到对话中。

## 安装插件

如果 Magpie Web 侧栏已有 **路由连线图**，直接[配置快照](#让用户看到自己的配置)。从 GitHub 安装时，使用 [README 中的安装命令](README.md#安装)。以下步骤仅用于本地源码或安装包。

### 从本地安装

使用用户提供的源码或发行包。检查根目录的 `package.json`，确认包名为 `magpie-routing-map`，页面入口为 `page/index.html`。

如果拿到的是源码，在仓库根目录运行 `npm pack`。这一步需要 npm 和 Python 3.10 或更新版本。已有 `.tgz` 包可直接解压。

展开 [README 安装部分](README.md#安装)中的「本地安装与卸载」，按说明安装并检查示例图。

## 让用户看到自己的配置

确认用户已授权读取目标网关。优先使用已有的专用管理 Key。缺少授权时，请用户在本机授予权限。需要创建管理 Key、更改服务配置或重启共享服务时，先说明影响并取得授权。保留现有路由、供应商和其他插件配置。

要定期查看配置，可启用本机快照。只需查看一次，也可生成 JSON 后在页面打开。在页面核对采集时间和一把属于目标实例的 Key，确认已经载入用户的配置。空实例应提示没有已配置的节点。

告诉用户以后从哪里打开和刷新。如果无法操作浏览器，给出侧栏入口和上述核对步骤，说明页面尚未验证。

两种方式都要求采集端能访问 Magpie 网关，并使用 Python 3.10 或更新版本。页面快照服务还需要在 Linux 或 macOS 上运行的 Magpie Web 和 Bun 插件宿主。

### 配置本机快照

1. 如需新建 Key，取得授权后在 Magpie 的 **网关** 页面创建专用网关 Key。在高级选项中允许它从网关本机管理 Magpie，或运行 `magpie gateway-key admin <id> local`。
2. 在启动 Magpie Web 的环境中设置下表变量。使用 Docker 时，在容器环境中设置变量。要跨容器重建保留快照，将数据目录挂载到持久卷。
3. 通过本机回环地址或 HTTPS 打开 Magpie Web。进入 **路由连线图**，输入独立访问密钥，选择 **解锁本机快照**。首次解锁时如果尚无快照，选择 **从 Magpie 刷新**。以后可用同一按钮重新采集。

| 环境变量 | 值 |
| --- | --- |
| `MAGPIE_ROUTING_MAP_GATEWAY_URL` | 网关地址，例如 `http://127.0.0.1:3425`。HTTP 仅用于回环地址，其他地址使用可信证书的 HTTPS。 |
| `MAGPIE_ROUTING_MAP_ADMIN_KEY` | 上一步创建的专用网关管理 Key，仅供采集器使用。 |
| `MAGPIE_ROUTING_MAP_ACCESS_KEY` | 用 `openssl rand -hex 32` 生成独立密钥。不可复用管理 Key 或 Magpie Web 登录密钥。 |

Magpie Web 代理插件页面服务。服务默认监听服务端的 `127.0.0.1:18765`。读取、刷新和删除同一份快照都需要路由图访问密钥。页面仅在内存中保留该密钥，重新打开时需重新输入。网关管理 Key 留在服务端。要删除服务端保存的快照，选择 **删除本机快照** 并确认。页面顶部的 **清除快照** 只清除当前图。

### 手动导入快照

使用同样的本机管理权限，通过进程环境提供 `MAGPIE_ROUTING_MAP_ADMIN_KEY`。在解压后的 `package` 目录运行以下命令，将示例地址和端口改成采集器实际访问的网关地址。请把输出放在用户的私有目录，避免覆盖已有快照。

```sh
snapshot_dir=$(mktemp -d) || exit 1
python3 generator/collect_routing_map.py --gateway-url http://127.0.0.1:3425 > "$snapshot_dir/routing-snapshot.json" &&
    printf '%s\n' "$snapshot_dir/routing-snapshot.json"
```

采集成功后，在 **路由连线图** 中选择 **打开快照** 并打开 `routing-snapshot.json`。导入的数据保留在当前页面内存中。选择 **清除快照** 或重新打开页面即可结束本次导入。命令生成的 JSON 由你保管和删除。

已验证页面能打开 0.2.0-preview.3 采集器生成的 `schemaVersion: 1` 示例快照。缺少供应商状态或计费信息时仍可看图。当 `snapshot.usage` 为 `{}` 时，页面提示用量暂不可用。缺少 `usage`、`details` 或 `groups` 时，页面会拒绝导入并保留上一次的图。

采集器向标准输出写入 JSON。`schemaVersion` 是格式版本，`source` 记录来源、宿主版本、时区和采集时间，`capabilities` 标明各项数据是否可用，`snapshot` 包含路由图数据。

| CLI `status` | 退出码 | 含义 |
| --- | --- | --- |
| `ok` | 0 | 已读取路由配置。 |
| `empty` | 0 | 网关已连接，路由配置为空。 |
| `unconfigured` | 2 | 缺少可用的网关地址或管理 Key。 |
| `unauthorized` | 3 | Magpie 拒绝采集器的凭据。 |
| `unavailable` | 4 | 无法连接，或关键接口未返回可用数据。 |

### 根据页面提示排查

| 页面提示 | 下一步 |
| --- | --- |
| 请核对路由图访问密钥后重试。 | 输入服务端配置的 `MAGPIE_ROUTING_MAP_ACCESS_KEY`。 |
| Magpie 拒绝了采集器使用的凭据。 | 核对网关地址、`MAGPIE_ROUTING_MAP_ADMIN_KEY` 和本机管理权限。 |
| 尚未载入快照。 | 首次解锁后选择 **从 Magpie 刷新**，也可选择 **打开快照** 或 **查看示例**。 |
| 快照中没有已配置的 Key、路由组、模型或供应商。 | 网关已连接。检查目标实例的路由配置。 |
| 快照已超过 24 小时。 | 重新采集或打开较新的文件。 |
| 无法将此文件作为路由连线图快照打开。 | 选择采集器输出的 JSON 文件。原始示例 `examples/demo.json` 仅用于生成演示数据。 |

## 读取的数据和保存位置

采集器只向网关发送 GET 请求。插件对 Magpie 配置和用量是只读的。刷新和删除操作只改动插件快照。Magpie 的读取处理器可能自行迁移旧版 LAN Key 或维护账号目录。

| Magpie 接口 | 快照保留的数据 |
| --- | --- |
| `GET /v1/magpie/admin/routing-groups` | 路由组、自动组、成员、规则、模型目录及网关时区。 |
| `GET /v1/magpie/admin/gateway-keys` | Key 显示名称、授权关系、父级关系及账号组限制。 |
| `GET /v1/magpie/admin/providers` | 供应商及模型元数据。 |
| `GET /v1/magpie/quotas?kept=1&holds=0` | Magpie 缓存的额度。 |
| `GET /v1/magpie/usage?period=…` | Key 和模型的历史调用量和 Token 量。 |
| `GET /` | 网关报告的 Magpie 版本。 |

快照保留经过筛选的字段，排除网关管理凭据、原始 Key、账号邮件、请求正文和上游原始响应。真实快照仍会保留自定义名称、备注和规则。分享快照或截图前，检查这些字段是否包含私有信息。

服务把快照保存到 `$XDG_DATA_HOME/magpie/routing-map/routing-snapshot.json`。`XDG_DATA_HOME` 未设置时使用 `~/.local/share`。快照目录权限为 `0700`，文件权限为 `0600`。采集和校验成功后才替换旧快照。刷新失败时保留上次成功保存的快照。

采集器读取今天、近 7 天和近 30 天的 Key 和模型用量。额度或用量缺失时，仍可查看配置。受限的 Key 可能只能读取部分汇总。路由组用量只在示例中提供。采集器不提供逐请求路径和全局识图设置。

时间默认使用快照中的 Magpie 时区。缺少该时区时使用浏览器时区。可用 IANA 时区名称覆盖页面时间显示，例如 `Asia/Shanghai`。历史用量仍按采集时的时区汇总。

网关管理权限和可用接口见 [Magpie v0.1.6199 管理 API](https://github.com/yetone/magpie/blob/v0.1.6199/docs/reference.md#management-api)。

## 更新示例和检查发行包

修改示例后，在源码目录运行以下命令。

```sh
npm run build
npm test
npm pack
```

打包时会校验内置示例与 [`examples/demo.json`](examples/demo.json) 一致。包内包含代码、合成示例和 README 中的截图。打包清单排除真实快照、私有配置和本地生成的 `map.html`。

可用 `python3 generator/collect_routing_map.py --demo` 离线生成可导入的合成快照。
