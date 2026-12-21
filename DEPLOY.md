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
rsync -avz --delete release/ root@你的服务器IP:/opt/observatory/
```

### 3. 在服务器启动 Go 后端（systemd 托管）
```bash
# 建议先在 service 文件里配置你的 ADMIN_SECRET（保护公网增删基金接口）
sudo cp /opt/observatory/deploy/observatory.service /etc/systemd/system/observatory.service
sudo nano /etc/systemd/system/observatory.service

sudo systemctl daemon-reload
sudo systemctl enable --now observatory
sudo systemctl status observatory
```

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

## 日常维护与个性化替换

1. **一键改成你的个人资料**：直接编辑服务器上的 `/opt/observatory/content/site.json`，无需重启服务即刻生效。
2. **新增笔记 / 作品集**：把 `.md` 文件放入 `/opt/observatory/content/notes/` 或 `projects/`，后端按文件修改时间热加载，**无需重新编译前端或后端**。
3. **SQLite 定时备份**（可加入 `crontab -e`）：
   ```bash
   0 3 * * * sqlite3 /opt/observatory/data/observatory.db ".backup '/opt/observatory/data/backup-$(date +\%F).db'"
   ```
