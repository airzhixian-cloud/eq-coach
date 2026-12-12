# EQ Coach 服务器保存与同步

[打开保存与同步](https://airzhixian-cloud.github.io/eq-coach/#sync) · [Docker 部署](deploy/README.md) · [返回应用说明](README.md)

EQ Coach 默认只在本机保存记录。没有服务器时，可以在「设置 → 保存与同步」用密码导出加密文件，到另一台设备输入同一密码并选择「从文件恢复」。

服务器模式参考了 [LinguaFlow 的手动加密同步](https://github.com/airzhixian-cloud/linguaflow-with-chat/blob/main/SYNC.md)。每个账户在服务器上只保存一份最新记录。EQ Coach 使用自己的服务、账户、加密格式和数据库。请单独部署，已有的 LinguaFlow 服务地址和账户不能直接使用。

## 两台设备之间如何同步

1. 在原设备打开「设置 → 保存与同步」。填写管理员提供的 HTTPS 服务地址，点「测试服务」。首次使用点「注册账户」，输入用户名、独立强密码和邀请码。已有账户直接登录。
2. 登录只读取服务器状态并在本机解密以显示数量。核对用户名、服务地址和两端的记录数量，再点「上传到服务器」。确认后会替换服务器上一个版本。
3. 在另一台设备登录同一账户。若已有本机记录，请先导出文件备份。点「恢复到本机」并确认。页面会刷新，未保存的草稿、进行中的对话、临时模型密钥和当前页面的登录状态会丢失。已保存的模型设置保持不变。
4. 之后换设备前重复上传和恢复。如果两台设备都做了修改，请先分别导出备份。应用不自动合并。遇到版本冲突或网络中断时，先点「刷新状态」，核对后再选择方向。

**同步包括**日记全文与反馈、自建场景、收藏、练习记录（含已保留的原话对照和现实行动）、训练计划。API 密钥、模型配置、录音以及未保存的内容均不参与。删除本机记录不会清除服务器副本。可在「管理服务器数据与账户」中清空远端记录，或输入密码注销账户。注销会撤销全部会话，保留每台设备的本机记录。历史备份需由管理员按保留策略清理。

## 用 Python 启动服务

GitHub Pages 只托管网页。同步服务需要独立运行。可以选用 [Docker Compose](deploy/README.md)，或在仓库根目录使用支持 SQLite 和 `hashlib.scrypt` 的 Python 3.10+。以下命令使用 Bash。

```bash
python3 -m venv .venv
source .venv/bin/activate
python3 -m pip install -r requirements-sync.txt
IFS= read -rs -p '设置随机邀请码 ' EQ_SYNC_INVITE
echo
export EQ_SYNC_INVITE
python3 -m uvicorn sync_server:app --host 127.0.0.1 --port 8300 --workers 1 --no-access-log
```

在另一终端验证服务并启动本机网页。

```bash
curl --fail http://127.0.0.1:8300/sync/health
python3 -m http.server 3000 --bind 127.0.0.1
```

使用浏览器打开 [本机同步页](http://127.0.0.1:3000/#sync)，填入 `http://127.0.0.1:8300`。健康检查返回 `"ok":true` 和 `"app":"eq-coach"` 表示服务正常，`"registration_open":true` 表示开放邀请注册。直接用文件打开网页时，浏览器可能不允许跨域登录，请使用本机 HTTP 页面或 HTTPS。

### 供手机和其他电脑访问

每台设备的 `127.0.0.1` 都指向它自己。请在服务所在的主机配置域名、证书和 HTTPS 反向代理，参考 [Caddy 示例](deploy/README.md#配置-https)。保留 `/sync/` 路径、请求方法、认证头和 JSON。仅信任已知反向代理设置的转发头，在代理处限制请求大小和访问频率，避免记录认证头、邀请码、请求体和响应体。

测试 `https://你的域名/sync/health` 后，在 GitHub Pages 网页填写 `https://你的域名`。网页会追加 `/sync`，也支持已带 `/sync` 的服务地址。不要填写模型 API 地址。只向可信服务发送凭据，健康检查只能确认接口兼容性。

| 环境变量 | 配置 |
| --- | --- |
| `EQ_SYNC_DB` | 默认 `~/.local/share/eq-coach/sync.sqlite3`。使用仅服务账户可访问的本地持久化目录，放在网页和代码仓库目录之外。 |
| `EQ_SYNC_INVITE` | 不设置或留空时关闭注册。启用时使用 1–256 个字符的随机邀请码，可重复使用。完成注册后可停止服务，执行 `unset EQ_SYNC_INVITE` 再启动。已有账户仍可登录。 |
| `EQ_SYNC_ALLOWED_ORIGINS` | 默认允许 `https://airzhixian-cloud.github.io` 以及本机回环地址的 HTTP(S) 页面。填写以英文逗号分隔的网页来源列表可覆盖默认值。来源只含协议、主机和可选端口，不含路径或末尾斜杠。 |

同一域名下的不同 GitHub Pages 项目共享浏览器来源和本机存储。记录较敏感时，建议在专用域名部署网页并将允许来源限定为该域名。浏览器本机存储仍是明文，请保护设备和浏览器账户。需在停止服务后备份整个数据库目录，勿在仓库或公开网页保存数据库、邀请码或备份文件。

## 接口与安全边界

- 用户名为 3–32 位英文字母、数字、短横线或下划线，统一转小写。密码为 10–128 个字符。浏览器用 PBKDF2-HMAC-SHA256 进行 600,000 轮派生，凭据与密钥均为 32 字节。
- 认证盐为 `EQCoach:auth:v1:` 加小写用户名。派生的认证凭据使用标准 Base64 编码，服务器再以随机盐和 scrypt 保存校验值。**认证凭据可以直接用于登录和注销，需要像密码一样保密。**
- 数据盐为 `EQCoach:data:v1:` 加注册时生成的随机盐字符串，文件盐为 `EQCoach:file:v1:` 加每次导出时生成的随机盐字符串。浏览器使用 AES-256-GCM 和每次独立生成的 12 字节 IV 加密，在本机解密并验证格式。服务器可见用户名、随机盐、版本、时间和密文长度。密码、会话令牌和解密密钥不会由应用写入浏览器本地存储。遗失密码后，管理员无法代为解密。
- 登录会话在服务器上有效期为 7 天。浏览器刷新后需重新登录。主动退出登录会撤销当前会话。服务使用一个进程，在 5 分钟内限制认证尝试次数，每用户名 10 次、每 IP 30 次（其中注册最多 5 次）、总计 300 次。重启会重置计数。

| 接口 | 数据和行为 |
| --- | --- |
| `GET /sync/health` | 检查应用标识、存储和注册状态。 |
| `POST /sync/register`、`POST /sync/login` | 提交 `{username,password}`，注册额外传 `invite`。返回 `{username,token,salt}`。其余操作使用 Bearer 令牌。 |
| `GET /sync/snapshot` | 返回 `{revision,payload,updated_at}`。初始版本为 0，后两项为 null。 |
| `PUT /sync/snapshot` | 提交 `{revision,payload}`。密文格式为 `EQ1.<Base64 IV>.<Base64 密文及认证标签>`，不超过 4 MiB。整个上传请求体上限 5 MiB。 |
| `DELETE /sync/snapshot` | 提交 `{revision}`，清空记录并保留账户。清空和上传都递增版本，旧版本写入返回 409。 |
| `POST /sync/logout` | 撤销当前会话。 |
| `DELETE /sync/account` | 提交 `{password}` 重新验证并删除账户、快照和全部会话。 |

其他请求体上限为 8 KiB。加密文件上限为 16 MiB，实际可恢复容量还受浏览器本机存储配额限制。
