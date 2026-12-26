# 后端与数据规范（Go 零 CGO + 单写 SQLite + 2C2G 护栏）

## 1. 领域分层与协程生命周期

- 业务域统一放在 `backend/internal/<domain>/`，清晰拆分外部源客户端、纯计算转换、数据库存取与服务编排；HTTP Handler 保持轻薄（`backend/internal/api/<domain>_handler.go`）。
- 所有在 `cmd/server/main.go` 启动的后台轮询协程必须接收 `ctx context.Context`，返回退出完成通道（`<-chan struct{}`）供优雅停机在关闭 SQLite 前等待排空，且**启动时必须先检查 SQLite 现有快照新鲜度**（未过期则顺延首轮抓取，严禁每次发版重启 2 秒后无条件重抓百余外部接口）。

## 2. 2核2G 服务器、外部抓取与 `singleflight` 护栏

- **严格零 CGO**：后端必须保持 `CGO_ENABLED=0` 纯静态交叉编译（`linux/amd64`），严禁引入任何 CGO 依赖。
- **有界外部请求**：
  - 所有出站 HTTP 请求必须设置明确超时（通常 8–15s）并响应 `ctx.Done()`（含重试退避等待）。
  - 严格限制并发度（`errgroup.SetLimit` 或信号量 channel），并用 `io.LimitReader` 限制响应体读取上限；解析数兆级目录数据优先用 `json.Decoder` 流式扫描而非全量正则/切片展开。
  - 公开只读接口严禁同步串行触发重型抓取，一律读内存/SQLite 快照并由后台定时或带冷却限流的触发器异步更新。
- **`singleflight` 三条铁律**：
  1. **限流前置**：单 IP 限流校验必须在进入 `singleflight.Do` **之前**执行，严禁写在 `Do` 回调内导致被限流 IP 连累同飞正常访客一起收到 `429`。
  2. **快慢分键与防连坐取消**：盘中短预算刷新（如 1.9s `#live`）与后台长耗时定时/管理同步必须使用**不同的 `singleflight` Key**，且共享回调内使用 `context.WithoutCancel(ctx)` + 独立超时，防止首个浏览器断开取消所有等待者。
  3. **超时禁污健康快照**：外部源偶发异常或短预算刷新超时时，若内存/SQLite 中已有有效历史快照，仅写同步日志并返回告警，**严禁把已持久化的健康快照状态覆写为 `error`**。
- **128MB 内存上限与零 STW 运行时护栏**：
  - 线上 systemd 设 `MemoryMax=128M` 与 `GOMEMLIMIT=105MiB`；周期采集或接口路径**严禁调用 `runtime.ReadMemStats`**（会触发全局 STW 暂停），统一使用无锁 `runtime/metrics.Read`（`sysmon.RuntimeMemory`）。
  - 所有按 IP、搜索词或会话索引的内存结构必须强制设置容量上限（优先复用 `internal/cache.LRU`），并对失败的外部查询/GeoIP 解析设置负缓存冷却期，防止穿透刷爆上游与数据库。

## 3. SQLite 单写连接铁律（`MaxOpenConns(1)`）

- `internal/db/sqlite.go` 保持 WAL 模式与 `MaxOpenConns(1)` 单连接序列化写入。
- **读路径零写库**：公开 `GET` 与缓存命中路径必须 **100% 纯只读**，严禁在读命中时执行 `UPDATE rowid / last_accessed` 抢占唯一写锁（热度淘汰在内存中用 `internal/cache.LRU` 维护，容量裁剪放在写入事务内用 `OFFSET` 完成）。
- **锁外网络 I/O + 单事务批量落库**：严禁持有数据库事务或互斥锁发起外部 HTTP 请求；多条目巡检抓取必须在全部网络请求结束后，合并为 **1 个本地短事务批量提交 + 1 次提交后快照失效**。高频接口禁止无内存缓存的全表 `GROUP BY` 扫描。
- 所有表结构与索引变更必须幂等可重入（`CREATE TABLE/INDEX IF NOT EXISTS`、废弃冗余索引用 `DROP INDEX IF EXISTS`），对运行日志与缓存表做条数或 TTL 上限裁剪。

## 4. 接口契约、预编码快照缓存与安全基线

- **鉴权、防爆破与 Origin 校验**：
  - 所有 `/api/admin/*` 及管理写接口必须挂载 `s.requireAdmin`；管理员口令校验接口与请求头必须按 IP 限制失败尝试频率。
  - 新增任何状态变更路由前缀（`POST`/`PUT`/`PATCH`/`DELETE`，含统计上报与鉴权校验）必须纳入 `internal/api/router.go` 的 `needsOriginCheck`。
- **零隐私泄漏与安全查询**：公开接口必须显式投影脱敏 DTO（共享内存快照返回前克隆可变切片与指针），严禁泄漏管理备注 `note`、订阅邮箱、退订令牌、原始访客 IP、密钥、`.env` 或服务器路径；SQL `LIKE` 搜索必须转义 `%` 与 `_`（`ESCAPE '\'`）。
- **请求体限流与预压缩内存快照层**：
  - 读取请求 JSON 统一通过 `decodeJSONBody(w, r, &dst, maxBytes)` 限制体积。
  - 固定路径的高频公开只读接口优先接入 `internal/api/snapshot_cache.go`（在 `snapshotVersion` 绑定领域 `Revision()`，数据变更时即时递增），实现 `O(1)` 预编码 JSON + 预压缩 Gzip + 弱 ETag `304` 零分配响应。
  - 带动态查询参数的公开只读接口使用 `writeCachedJSON` + `Cache-Control: no-cache`（通过 `router.go` 的 `read` 同时注册 `GET` 与 `HEAD`）；`/api/admin/*` 与 `/api/auth/*` 统一返回 `Cache-Control: no-store`。
- **全中文脱敏错误响应**：返回给前端的 `error` 字段必须为自然友好的简体中文（`writeJSON` / `writeFailure`），严禁将底层 Go / SQL / 英文上游报错原文直接暴露给访客。
