# 版本与发布

## 版本约定

从正式版 `0.2.0` 起，插件按 `主版本.次版本.补丁版本` 编号。以 npm 上一次正式发布为基线，汇总本次所有改动，按影响最大的一项决定升哪一位，右侧各位归零。以下例子均从 `0.2.0` 独立计算。

| 对已有用户的影响 | 版本选择 | 例子 |
| --- | --- | --- |
| 兼容修复 | 补丁版 `0.2.1` | 修正连线显示错误、修复采集失败 |
| 兼容的新能力 | 次版本 `0.3.0` | 新增筛选条件、支持可选的快照字段 |
| 不兼容，已有用户必须迁移 | 主版本 `1.0.0` | 旧快照无法读取、必须重新配置管理 Key、停止支持原有宿主版本 |

判断兼容性时，检查原有安装和配置能否继续使用、旧快照能否打开、现有权限是否足够、公开的采集器命令是否仍然可用。需要迁移时，在发布说明中写清受影响的用户、升级步骤和回退办法。

日常提交保留 `package.json` 的版本号，用 Git 提交区分构建。准备发布时才改版本号。只改文档、测试、工作流或本地工具一般随下次发布交付。若需单独向 npm 用户分发安装指南修正，发补丁版。插件、Magpie 宿主和快照 `schemaVersion` 各自独立编号。

### 预览与正式发布

| 用途 | package.json 示例 | npm 渠道 | GitHub Release |
| --- | --- | --- | --- |
| 公开试用 | `0.3.0-preview.1` | `next` | 预发布 |
| 默认安装 | `0.3.0` | `latest` | 正式发布 |

预览可选。每个目标版本从 `-preview.1` 开始，同一目标按已用的最大序号递增。比如 `0.3.0-preview.1` → `0.3.0-preview.2` → `0.3.0`。转正时去掉后缀，重新打包和验收。若预览期间改动影响升级范围，先重新确定目标版本。正式版发布后，该版本的预览序列结束。历史上首次手动发布的 `0.2.0-preview.4` 曾使用 `latest`，以后预览只走 `next`。

## 发布流程

1. 查 `npm view magpie-routing-map versions dist-tags --json`、公开仓库的标签与 Releases。核对基线、变更影响、目标版本和渠道。将确定的版本写入 `package.json`，运行 `npm test`，在隔离环境验证全新安装和从旧版升级。将审过的发行文件同步至公开仓库 `ren2019/magpie-routing-map` 的 `main`，包括发布工作流和脚本。
2. 在公开仓库执行 `gh workflow run publish.yml --ref main`。手动运行只预检、测试和打包。确认目标提交的 package 作业通过，publish 和 verify 作业跳过。
3. 在干净、已同步的公开仓库确认 HEAD 是刚验收的提交。只有指向公开 `main` 可达提交的新 `npm-v<version>` 标签才触发 npm 发布。版本必须与 `package.json` 完全相同。

   ```sh
   version=$(node -p 'require("./package.json").version')
   git tag "npm-v$version" HEAD
   git push origin "refs/tags/npm-v$version"
   ```

4. 检查[工作流](https://github.com/ren2019/magpie-routing-map/actions/workflows/publish.yml)和 `npm view magpie-routing-map dist-tags`。核对实际下载包的完整性和隔离安装结果。用同一公开提交的 `v<version>` 标签创建对应类型的 GitHub Release，上传 npm 原包及其 SHA-256 校验文件。`v<version>` 标签本身不会发布到 npm。

npm 可信发布绑定公开仓库、`publish.yml` 和仅接受 `npm-v*` 标签的 `npm-publish` 环境。只有 publish 作业能申请 OIDC 令牌。它重新计算归档摘要，发布后核对公开渠道和完整性值。独立的只读 verify 作业使用 `npm audit signatures` 验证签名和来源证明，核对包名、版本、摘要、GitHub 可信发布者、工作流、标签、提交和运行编号。手动预演与标签构建使用同一个[校验脚本](.github/scripts/release_checks.py)。脚本拒绝已发布版本、版本回退和不连续的预览编号，并逐文件比对归档与 Git 提交。

验证超时时，先比较 `npm view "magpie-routing-map@$version" dist.integrity` 和构建结果。已发布版本不可覆盖，保留已有 Git 标签。若 npm 已成功且摘要一致，只补缺失步骤。若要修正已发布的包，使用新版本号。
