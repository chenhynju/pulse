# Pulse 使用与维护

当前产品为多租户可用性监控。新增配置、公开页、SLA、诊断与邮件操作见 [当前功能指南](FEATURES.md)，最新证据见 [交付报告](evidence/DELIVERY-2026-11-02.md)，旧报告只代表当时版本。

## 当前本机

Web [localhost:3000](http://localhost:3000)，API `http://localhost:3001/api/v1`，Swagger `http://localhost:3001/api/docs`；PostgreSQL16在5432，WSL Redis7在6386。均为本地演示实例，没有公网发布。

已有环境直接 `pnpm dev`，先停止同端口旧实例，不要重新 seed。构建前停止正在运行的构建产物，尤其Windows worker会锁住Prisma DLL；不要同时对同一个 `.next` 执行dev与build。

演示账号密码均为 `Passw0rd!`：`owner@acme.dev` 为Acme OWNER；`member@acme.dev` 为普通成员；`owner@globex.dev` 属另一个组织。登录按权限进入监控或工作台，普通成员不会再落到无权限监控页。停用/移除的组织不会作为当前上下文。所有账号只适合演示库。

## 监控流程

1. 查看侧栏当前组织，进入“监控目标”新建HTTP/TCP/DNS/TLS目标。HTTP填完整URL，TCP填host:port，TLS可省略443，IPv6用方括号；DNS支持域名/IP。
2. 设置5–86400秒间隔、500–30000毫秒超时；HTTP Headers必须为字符串值JSON对象，可设置文本断言。HEAD忽略响应正文断言。
3. 新目标最多约60秒调度同步后立即进行首次探测，不必等待完整长周期。列表刷新后看UP/DOWN、延迟、最近探测时间。
4. 总览支持1小时/24小时/7天：统计所选窗口全部探测样本，图表压为约600个时间桶；是样本可用率，不是时间加权SLA。
5. 编辑会按权限读取配置；清空Headers/正文断言可持久化。列表、总览及只读详情不返回Headers/Body。配置在数据库中加密，编辑权限是凭据读取权限。
6. 暂停停止新结果写入，恢复继续探测；删除前必须暂停。事故和告警历史保留。

目标不会自动创建告警规则，请到“监控配置”新建。规则、渠道、维护窗口和状态页已有配置API/UI。worker支持五种规则、维护期排除、自动事故/恢复；通知使用持久投递表，失败指数退避，最多5次，过期租约可恢复；至少一次投递可能重复，Webhook按payload.deliveryId去重并可校验 `x-pulse-signature` HMAC-SHA256。EMAIL适配器需显式启用并完成真实外发授权，未配置时为UNSUPPORTED。通过“SLA与诊断”或 `GET /api/v1/monitors/deliveries` 查看本组织最近100条投递状态，不包含渠道凭据。

公开状态页、HTTP分阶段耗时/HTTPS证书到期、时间加权SLA已实现；口径及使用见FEATURES.md。真实支付和生产部署未验收。内部地址探测只适合受信任自托管；对外开放前仍需完整出站隔离和SSRF/DNS重绑定防护。

## 环境与数据库

首次安装按README执行。API/worker使用相同受限DATABASE_URL、REDIS_URL和TARGET_SECRET_KEY；TARGET_SECRET_KEY为32字节随机hex，不同于JWT_SECRET。已有加密数据必须保存原key，不能随意更换；备份数据库时也要独立安全备份key。

管理脚本使用DATABASE_ADMIN_URL，生产API/worker不能注入管理员连接。`pnpm db:deploy`应用版本化迁移，RLS不再依赖手工补跑；`pnpm db:rls`是迁移兼容入口。API/worker会校验角色、表所有权、RLS及应用读权限，配置错误拒绝启动。

`pnpm db:prepare-partitions`由受控SECURITY DEFINER函数只维护当前月+未来两月和历史时区空档；worker启动及调度同步自动调用，不给应用角色CREATE/ATTACH权限。旧分区保留原边界；空档分区名称形如mon_probe_result_gap_YYYYMMDD_HHMMSS。

`pnpm db:encrypt-targets`将旧明文Headers/Body加密，管理任务与运行服务使用同一个key。不要把key打印到日志或提交到仓库。

`pnpm db:seed`会清空包括mon_*在内的演示数据，必须显式PULSE_RESET_DEMO=true，仅用于可丢弃演示库。生产部署不会执行seed。

`pnpm db:retention`默认禁用；设置PROBE_RETENTION_MONTHS后也只输出dry-run。只有明确设定保留政策并由管理员设置PULSE_RETENTION_DROP_APPROVED=true才会删过期分区。当前本机没有开启删除，也未进行真实数据清理。

当前Redis在WSL的6386端口，AOF保存在 `.runtime/redis`。若已停止，可从仓库根运行：

```powershell
wsl -d Ubuntu-24.04 -- bash -lc 'mkdir -p /mnt/d/appspace/pulse/.runtime/redis; redis-server --port 6386 --bind 127.0.0.1 --daemonize yes --appendonly yes --dir /mnt/d/appspace/pulse/.runtime/redis --pidfile /mnt/d/appspace/pulse/.runtime/redis/redis.pid --logfile /mnt/d/appspace/pulse/.runtime/redis/redis.log'
pnpm dev
```

## 权限与验证

组织OWNER管理组织和角色；ADMIN只能在自身授权上限内分配非OWNER角色，角色定义/菜单授权收紧为OWNER操作。平台超管标记isPlatformAdmin由服务端查库验证，不能通过组织角色授予；平台运维、全局参数、菜单、字典、登录日志需要该标记。组织公告与组织审计仍可按租户权限使用。

执行 `pnpm typecheck`、`pnpm lint`、`pnpm test`、`pnpm build`。端到端脚本会修改合成数据，只能在演示或独立测试库运行：`pnpm test:acceptance:monitors`、`pnpm test:acceptance:review`、`pnpm test:acceptance:legacy`。安全验证脚本 `apps/api/scripts/verify-security.ts` 强制只接受pulse_review_前缀数据库，实际授予SELECT后验证分区RLS，不把42501当RLS通过。

Swagger路径已包含/api/v1；ready在数据库/RLS/Redis或worker心跳不正常时返回503。worker错误、分区维护失败和投递失败会记录日志。Web生产构建缺少公开API地址时走同源/api/v1代理；单独部署时配置Web的.env.example和API_INTERNAL_URL，WebSocket使用NEXT_PUBLIC_WS_URL，反向代理必须转发/socket.io。
