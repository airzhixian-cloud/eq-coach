# 用 Docker Compose 部署 EQ Coach 同步服务

这个容器仅提供同步 API。[EQ Coach 网页](https://airzhixian-cloud.github.io/eq-coach/)可继续使用 GitHub Pages。账户和加密快照写入独立的 SQLite 数据库。请为 EQ Coach 使用单独的域名和数据卷。有关权限、加密和接口的说明见[同步指南](../SYNC.md)。

## 在服务器启动

准备好 Docker Engine 和 Docker Compose v2，在仓库根目录使用 Bash 运行以下命令。首次创建账户需要自设一个随机邀请码。提示输入时终端不会显示字符。请勿将邀请码写入仓库或网页。

```bash
IFS= read -rs -p '设置注册邀请码 ' EQ_SYNC_INVITE
echo
export EQ_SYNC_INVITE
docker compose -f deploy/compose.yaml up --build --wait
docker compose -f deploy/compose.yaml ps
curl --fail http://127.0.0.1:8300/sync/health
```

健康检查应返回 `"ok":true`、`"app":"eq-coach"`。当 `registration_open` 为 `true` 时，持有邀请码的人可以注册。管理员能通过 Docker 查看容器的环境变量，请限制主机和 Docker 访问权限。

在同一台机器的本机 HTTP 网页中测试时，打开「设置 → 保存与同步」，服务地址填写 `http://127.0.0.1:8300`。网页会自动追加 `/sync`。在手机或 GitHub Pages 网页中使用下文的 HTTPS 地址。

注册完成后可以关闭新注册，已有账户仍可登录同步。

```bash
export EQ_SYNC_INVITE=''
docker compose -f deploy/compose.yaml up -d
```

## 配置 HTTPS

Compose 仅将 8300 端口绑定到主机回环地址。让同步域名的 DNS 指向服务器，在同一主机的 Caddy 配置文件中加入以下站点，将示例域名替换为实际域名。开放 HTTPS 所需的 443 端口和证书验证所需的 80 端口。保留整个 `/sync/` 路径和认证头，避免记录请求体、响应体及凭据。

```caddyfile
sync.example.com {
    reverse_proxy /sync/* 127.0.0.1:8300
}
```

重载 Caddy 后，使用 `curl --fail https://sync.example.com/sync/health` 验证 HTTPS。在各设备的 EQ Coach 设置中填写 `https://sync.example.com`，登录同一账户。在原设备上传，再到另一台设备恢复。

服务默认允许本机网页和 `https://airzhixian-cloud.github.io`。如需限定为自己的网页来源，设置完整的协议、域名和可选端口。多个来源用英文逗号分隔。该列表会覆盖默认值。GitHub Pages 的来源不含 `/eq-coach/` 路径。

```bash
export EQ_SYNC_ALLOWED_ORIGINS='https://coach.example.com,https://airzhixian-cloud.github.io'
docker compose -f deploy/compose.yaml up -d
```

## 更新和备份

服务以 UID 10001 运行，数据库路径为 `/data/sync.sqlite3`。默认命名卷为 `eq-coach-sync_sync-data`。备份前用 `docker compose -f deploy/compose.yaml stop` 停止服务，备份整个卷，再用 `docker compose -f deploy/compose.yaml start` 启动。妥善保护和定期清理备份，已注销账户可能仍在历史备份中。

更新代码后在同一组环境变量下重新运行 `docker compose -f deploy/compose.yaml up -d --build`。停止、重建容器或执行 `docker compose -f deploy/compose.yaml down` 都会保留命名卷。**请勿使用 `down -v`，它会删除账户和加密快照。**

## 可选操作 · 在使用自有证书的网络中构建

若主机信任组织的 HTTPS 代理，而构建时 pip 提示证书校验失败，可将主机受信的 CA 证书包仅挂载到构建步骤。将下方路径改为实际的 PEM 证书包路径。此步骤保留 TLS 校验，证书包不会写入镜像。

```bash
docker compose -f deploy/compose.yaml -f - build <<'YAML'
services:
  sync:
    build:
      secrets: [build_ca]
secrets:
  build_ca:
    file: /etc/ssl/certs/ca-certificates.crt
YAML
docker compose -f deploy/compose.yaml up --no-build --wait
```
