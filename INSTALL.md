# 安装与配置 Magpie 路由连线图

目标是在用户平时打开的 Magpie Web 里看到最新配置。密钥、登录链接、完整配置和快照留在本机，不要贴到对话中。

## 安装插件

### 找到目标实例

先将用户常用的 Web 地址与进程、端口和配置目录对上。地址只需协议、主机、端口和必要的路径。反向代理后有多个实例时，核对转发目标。无法唯一确定时，先请用户指明实例。

主机上找不到 `magpie` 时，先查 Docker。插件列表原始 JSON 可能含凭据。以下命令用主机上的 `jq` 只显示来源，请勿分享原始输出。检查插件时，Magpie 可能会下载运行插件所需的 Bun。

```sh
docker ps --format '{{.Names}}  {{.Image}}  {{.Ports}}'
container='替换为目标容器名'
docker inspect --format '{{range .Mounts}}{{println .Destination .Type}}{{end}}' "$container"
docker exec "$container" magpie version
docker exec "$container" magpie plugin list --json | jq 'if type == "array" then map(.spec) else {plugins:[.plugins[]?.spec],loaded:[.loaded[]?.spec]} end'
```

后文的 `magpie` 命令都在运行 Web 的账户、配置目录和环境中执行。

- Docker 部署用 `docker exec "$container" magpie …`，也可以在终端用 `docker exec -it "$container" sh` 进入容器。官方镜像 v0.1.6199 默认把配置和数据放在 `/config` 下。重建前确认挂载的是原来的卷，自定义目录和本地插件路径也要持久化。
- 原生部署省去前面的 `docker exec "$container"`，保留过滤管道。

### 判断是否需要安装

在 v0.1.6199 中，空列表可显示为 `[]`。有插件时，对照 `plugins`（已登记）和 `loaded`（已加载）中的 `spec`。留意 npm 包名、`github:ren2019/magpie-routing-map` 和本地目录三种来源。本地目录用其中的 `package.json` 确认包名。

| 检查结果 | 操作 |
| --- | --- |
| 没有路由图登记，也没有侧栏入口 | 按下方首次安装。 |
| 已登记，`loaded` 为空或没有对应项 | 先排查加载失败或有意停用的原因，暂不添加第二个来源。 |
| 已加载且侧栏只有一个入口 | 核对来源和实际文件。与目标一致就保留，不一致按下方升级。 |
| 侧栏和列表对不上，或有多条登记 | 复查实例、账户和配置目录，确认要保留的来源后再操作。 |

### 首次安装

推荐从公共 npm 安装。在目标环境执行以下命令，确认路由图的登记和加载各一条，再[配置快照](#让用户看到自己的配置)。

```sh
magpie plugin add magpie-routing-map
magpie plugin list --json | jq 'if type == "array" then map(.spec) else {plugins:[.plugins[]?.spec],loaded:[.loaded[]?.spec]} end'
```

若选择 GitHub 来源，可改用 `magpie plugin add github:ren2019/magpie-routing-map`。两种方式选一种。

如需离线准备插件，可在能访问 npm 的机器上用 `npm pack magpie-routing-map@latest --ignore-scripts` 取得公开包，再按[本地安装](#从本地安装)操作。安装包不包含 Bun 或 Python，需在目标环境另行确认。

### 升级或切换来源

1. 记下旧 `spec`、实际版本和来源。确定目标版本，保留用户指定的版本约束。在有 npm 的机器上可用 `npm view magpie-routing-map@latest version dist.integrity` 查询默认版本及校验值。
2. 核实实际内容。官方镜像中 npm 或 GitHub 安装可查看 `/config/magpie/plugins/bun.lock` 的对应条目和 `/config/magpie/plugins/node_modules/magpie-routing-map/package.json`。GitHub 核对解析到的提交，npm 核对锁定版本和完整性值。遇到同版本不同构建或来源不明，将目标包单独解压，逐文件比较清单、页面、服务和采集器。发现本地改动先确认是否保留。
3. 替换前保留可恢复的旧包或固定提交、插件登记与选项，以及[快照目录](#读取的数据和保存位置)。按部署方式备份。共享实例如需停服冷备或重建，先说明影响范围、预计中断时间和回退办法，取得授权再动手。持久配置应写入部署使用的卷或配置文件。
4. 只替换确认过的那条登记。v0.1.6199 的 `magpie plugin update` 会更新所有插件。下面以从 GitHub 预览版升级到 npm 正式版为例，其他来源请替换为列表中的完整旧 `spec` 和选定的目标版本。

   ```sh
   magpie plugin rm 'github:ren2019/magpie-routing-map#v0.2.0-preview.4'
   magpie plugin list --json | jq 'if type == "array" then map(.spec) else {plugins:[.plugins[]?.spec],loaded:[.loaded[]?.spec]} end'
   ```

   确认旧登记已消失，再添加目标版本。

   ```sh
   magpie plugin add magpie-routing-map@0.2.0
   magpie plugin list --json | jq 'if type == "array" then map(.spec) else {plugins:[.plugins[]?.spec],loaded:[.loaded[]?.spec]} end'
   ```

5. 核对插件选项和服务状态，打开页面核对旧快照与采集时间，再刷新。若替换失败，先检查登记状态，按需移除本次新增的条目，恢复原来源、选项和服务状态。仅在快照损坏或丢失时恢复私有备份。不要清空整个插件目录。

### 安装报错后怎样重试

无论 `add` 的退出码如何，都按上面的过滤方式复查插件列表。若列表读取失败，先恢复读取能力。看到 `Bun runtime not ready` 时，检查运行环境到 Bun 下载地址的网络、存储空间和写权限。正在下载就等它完成，恢复后在原环境重新检查。

- 已登记且已加载，直接检查页面和快照。
- 已登记但没加载，确认是否已停用、目录是否可读。排除故障后优先复查正在运行的 Web。确需重试时只用原来的完整 `spec`，再核对登记和加载数。不要改用另一种来源叠加安装。
- 确认没有登记，再重试安装。仍失败时记录脱敏错误和当前状态，按上方步骤回退。

### 从本地安装

使用用户提供的源码或发行包。检查根目录的 `package.json`，确认包名为 `magpie-routing-map`，页面入口为 `page/index.html`。

如果拿到的是源码，在仓库根目录运行 `npm pack`。这一步需要 npm 和 Python 3.10 或更新版本。已有 `.tgz` 包可直接解压。

展开 [README 安装部分](README.md#安装)中的「本地安装与卸载」，按说明安装并检查示例图。

## 让用户看到自己的配置

确认用户已授权读取目标网关。优先使用已有的专用管理 Key。缺少授权时，请用户在本机授予权限。需要创建管理 Key、更改服务配置或重启共享服务时，先说明影响并取得授权。保留现有路由、供应商和其他插件配置。

要定期查看配置，可启用本机快照。只需查看一次，也可生成 JSON 后在页面打开。

**验收时，先确认侧栏只有一个路由连线图入口。** 在已登录的管理后台打开插件。没有本机快照时会自动采集一次。选择 **刷新**，确认提示保存成功、采集时间对应本次操作，并核对一把用户熟悉的 Key 的显示名。关闭页面再打开，无需输入密钥，核对刚才的时间和名称。手动导入时重新打开同一份新采集的文件。空实例应提示没有已配置的节点。示例图或刷新失败后保留的旧图都不能证明已读到最新配置。

告诉用户以后从哪里打开和刷新。如果无法操作浏览器，给出侧栏入口和上述核对步骤，说明页面尚未验证。

两种方式都要求采集端能访问 Magpie 网关，并使用 Python 3.10 或更新版本。页面快照服务还需要在 Linux 或 macOS 上运行的 Magpie Web 和 Bun 插件宿主。

### 配置本机快照

1. 如需新建 Key，取得授权后在 Magpie 的 **网关** 页面创建专用网关 Key。在高级选项中允许它从网关本机管理 Magpie，或运行 `magpie gateway-key admin <id> local`。
2. 在启动 Magpie Web 的环境中设置下表变量。使用 Docker 时，在容器环境中设置变量。要跨容器重建保留快照，将数据目录挂载到持久卷。
3. 通过本机回环地址或 HTTPS 打开 Magpie Web。登录管理后台，从侧栏打开 **路由连线图**。首次初始化会写入插件选项，可能短暂重载同一宿主的其他插件。共享实例请提前安排好时机。

| 环境变量 | 值 |
| --- | --- |
| `MAGPIE_ROUTING_MAP_GATEWAY_URL` | 网关地址，例如 `http://127.0.0.1:3425`。HTTP 仅用于回环地址，其他地址使用可信证书的 HTTPS。 |
| `MAGPIE_ROUTING_MAP_ADMIN_KEY` | 上一步创建的专用网关管理 Key，仅供采集器使用。 |

**权限范围。** 完整图供该实例的管理后台使用。只持有普通或只读网关 Key、登录个人页均不能打开完整图。每个实例使用各自的插件配置和数据目录，网关地址与专用管理 Key 必须指向该实例。不要跨实例复制选项或共享快照卷。若改接另一网关，先隔离原有快照。网关管理 Key 始终留在服务端。

0.2.0 首次打开时自动生成随机凭据，保存在 Magpie 的插件选项 `routingMapSecret` 中。升级无需删除旧快照或旧环境变量，插件已停用 `MAGPIE_ROUTING_MAP_ACCESS_KEY`。Magpie Web 代理本机页面服务，默认监听 `127.0.0.1:18765`。读取、刷新和删除时，页面通过已登录的管理后台取用插件凭据，每次只提交一次性签名。旧链接和已使用的签名都不能单独打开快照。

**凭据保护。** 退出后台后，页面无法再次取用凭据，下一次检查登录状态时会隐藏本机图。之前有意复制的完整插件凭据仍能生成新签名，直到更换。保护插件配置、原始列表和备份。如果泄露，请在获准的维护窗口备份配置、停止宿主，仅移除该插件的 `routingMapSecret` 选项，保留其他设置。重启后从管理后台重新打开以生成新凭据，核对读取与刷新。

要删除服务端保存的快照，选择 **删除本机快照** 并确认。页面顶部的 **清除快照** 只清除当前图。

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
| 请重新登录 Magpie Web 并打开路由连线图。 | 使用管理后台会话重新打开。仍失败时检查插件选项是否可读写、凭据是否损坏。 |
| 请联系管理员在服务端配置网关地址和专用管理 Key。 | 检查上表两项是否传给正在运行的 Web 服务，配置后点 **刷新**。 |
| Magpie 拒绝了采集器使用的凭据。 | 核对网关地址、`MAGPIE_ROUTING_MAP_ADMIN_KEY` 和本机管理权限。 |
| 尚未载入快照。 | 首次在已登录的管理后台打开插件。没有本机快照时会自动采集一次。选择 **刷新**，也可选择 **打开快照** 或 **查看示例**。 |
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
