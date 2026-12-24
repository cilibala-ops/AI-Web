# Aether Observatory — 2核2G Linux 服务器部署手册

整套系统采用 **React (Vite) 纯静态前端 + Go 零 CGO 单文件后端 + 纯 Go SQLite**，部署在 2核2G 服务器上时，总常驻内存仅约 **35–45 MB**。

---

## 方式一：本地 Mac 编译 + 直接上传二进制（最推荐、零服务器编译负担）

### 1. 在本地 Mac 一键编译 Linux 发布包
```bash
# 常见 Intel/AMD 云服务器（x86_64）
make build-linux

# 如果你的服务器是 ARM64（如 AWS Graviton / 鲲鹏）
# make build-linux-arm64
```
执行后会在 `./release/` 目录产出：
- `observatory-server`（Linux 静态单文件 Go 后端，无需装 Go 或 GCC）
- `frontend/`（纯静态 HTML/JS/CSS）
- `content/`（`site.json`、Markdown 笔记与作品集）
- `deploy/nginx.conf` 与 `deploy/observatory.service`

### 2. 上传到 2核2G 服务器
```bash
ssh root@你的服务器IP "mkdir -p /opt/observatory/data"
# 每次仅更新程序和静态资源。内容、数据库及配置独立保留。
rsync -avz --exclude='data/' --exclude='.env' --exclude='content/' release/ root@你的服务器IP:/opt/observatory/
# 仅首次安装且服务器尚无内容目录时初始化。日后升级跳过此步。
ssh root@你的服务器IP "test ! -e /opt/observatory/content" && rsync -avz --ignore-existing release/content/ root@你的服务器IP:/opt/observatory/content/
```

### 3. 在服务器启动 Go 后端（systemd 托管）
```bash
# 在 /opt/observatory/.env 配置 Google 登录或 ADMIN_SECRET，未配置时管理功能关闭
sudo touch /opt/observatory/.env
sudo chmod 600 /opt/observatory/.env
sudo nano /opt/observatory/.env
sudo cp /opt/observatory/deploy/observatory.service /etc/systemd/system/observatory.service


sudo systemctl daemon-reload
sudo systemctl enable observatory
sudo systemctl restart observatory
sudo systemctl status observatory
```

使用独立安装脚本时，显式传入的 `ADMIN_SECRET` 会保存在仅限管理员读取的 `/etc/observatory/admin.env`，优先于站点配置。切换到仅 Google 登录时需一并移除该备用口令配置。

### 4. 配置 Nginx 托管前端并反代 `/api`
```bash
sudo cp /opt/observatory/deploy/nginx.conf /etc/nginx/sites-available/observatory
sudo ln -sf /etc/nginx/sites-available/observatory /etc/nginx/sites-enabled/observatory
sudo nginx -t && sudo systemctl reload nginx
```
> 若绑定了域名，可直接使用 `sudo certbot --nginx -d your-domain.com` 一键开启免费 HTTPS。

---

## 方式二：Docker Compose 部署

```bash
cd deploy
ADMIN_SECRET="你的强口令" docker compose up -d --build
```
> 两个容器已显式设置内存上限：`frontend` 64MB、`backend` 192MB。

---

## 基金限购异动邮件（可选）

systemd 服务从 `/opt/observatory/.env` 读取配置。以下以 QQ 邮箱为例，请将占位值换成实际发件账号和授权码。请限制文件的读取权限，并将授权码保留在服务器上。

```dotenv
SMTP_HOST=smtp.qq.com
SMTP_PORT=465
SMTP_USERNAME=alerts@qq.com
SMTP_PASSWORD=替换为邮箱授权码
SMTP_FROM=alerts@qq.com
SMTP_FROM_NAME=场外美股基金限购监控
PUBLIC_BASE_URL=https://kaopu.yellven.top
```

| 服务 | SMTP_HOST | SMTP_PORT | SMTP_USERNAME 示例 | SMTP_PASSWORD |
| --- | --- | --- | --- | --- |
| QQ 邮箱 | `smtp.qq.com` | 465 | `alerts@qq.com` | SMTP 授权码 |
| 163 邮箱 | `smtp.163.com` | 465 | `alerts@163.com` | SMTP 授权码 |
| Gmail | `smtp.gmail.com` | 465 或 587 | `alerts@gmail.com` | 应用专用密码 |

- 必填项为 `SMTP_HOST`、`SMTP_USERNAME` 和 `SMTP_PASSWORD`。未配置时网站可正常启动，订阅弹窗会提示发信服务暂未启用。
- `SMTP_PORT` 默认 465，采用隐式 TLS。其他端口在服务器支持时使用 STARTTLS。远程 SMTP 服务需要支持加密连接和 PLAIN 认证。
- `SMTP_FROM` 默认使用 `SMTP_USERNAME`，自定义地址须有代发权限。`SMTP_FROM_NAME` 默认使用「场外美股基金限购监控」。
- 将 `PUBLIC_BASE_URL` 设为站点的公网 HTTPS 地址，用于生成监控页和退订链接。未设置时使用上例的地址。退订链接包含个人令牌，反向代理访问日志应省略该路径的查询参数。
- 配置生效需要重启后端服务。启用管理员口令或 Google 管理员登录后，可在「订阅管理」查看 SMTP 配置状态。使用自己的邮箱完成一次订阅，再点「测试邮件」验证投递。仅显示「已启用」无法确认账号可登录或邮件已送达。

---

## 日常维护与个性化替换

1. **一键改成你的个人资料**：直接编辑服务器上的 `/opt/observatory/content/site.json`，无需重启服务即刻生效。
2. **新增笔记 / 作品集**：把 `.md` 文件放入 `/opt/observatory/content/notes/` 或 `projects/`，后端按文件修改时间热加载，**无需重新编译前端或后端**。
3. **SQLite 定时备份**（可加入 `crontab -e`）：
   ```bash
   0 3 * * * sqlite3 /opt/observatory/data/observatory.db ".backup '/opt/observatory/data/backup-$(date +\%F).db'"
   ```
