# Pulse 当前功能与操作（2026-11-02）

这是当前工作区的操作说明，最新证据见 `evidence/DELIVERY-2026-11-02.md`。历史报告只代表对应日期版本。真实 OAuth/SSO、Stripe 付款和生产部署尚未验收。

## 配置与公开页

用具备监控编辑权限的账号登录，侧栏“监控配置”包含四个页签。只读账号可查看但不能保存。

1. **告警规则**：选择本组织目标、规则类型、阈值/次数、回看窗口和冷却期。延迟阈值为毫秒，可用率为基点（9900表示99%），证书阈值为剩余天数。可用率规则仍按样本计算，与时间加权报表明确分开。
2. **通知渠道**：支持 Webhook、Slack、EMAIL。每次事故转换向本组织所有已启用渠道入队；目前没有逐规则渠道绑定。地址与签名密钥加密存储，不回显；编辑留空保留原配置，重新填写地址时需一并填写签名密钥。现有渠道通过 `pnpm db:encrypt-targets` 一起迁移加密。
3. **维护窗口**：指定一个目标或本组织全部目标，输入本机时区的起止时间。服务端保存UTC时间。维护期继续采样但不触发告警，并从时间加权报表排除；重叠窗口只排除一次。
4. **状态页发布**：输入公开标题、URL标识、描述，明确勾选组件后启用。匿名地址为 `/status/<slug>`。只输出组件名称、当前状态、最近检查及最近30天事故时间，不输出端点、凭据、内部错误和组织ID。停用后立即404。UNLISTED仅表示不提供列表，不是隐私或访问控制。

配置端点：`GET/POST /api/v1/monitors/settings/{rules|channels|maintenance|pages}`，`PATCH/DELETE /api/v1/monitors/settings/{kind}/{id}`。写入需要 `monitor:target:edit`，读取需要 `monitor:target:list`。每组织每类最多100条，修改/删除保留审计。删除规则/渠道不会删除历史事故。

## 时间加权 SLA 与诊断

“SLA与诊断”支持24小时、7/30/90天和JSON导出。API为 `GET /api/v1/monitors/targets/:id/sla?hours=24`。数据库对窗口内全部样本计算时间段，不把百万级样本传到应用内存。

相邻观测采用阶梯保持，最长延续**当前配置的两个探测间隔**，此后为未知。报表从目标创建时间开始，排除维护并分别返回正常、故障、未知毫秒：

- 时间加权可用率 = 正常时间 /（正常 + 故障 + 未知）；未知不会冒充正常。
- 已观测可用率 = 正常 /（正常 + 故障）；同时显示覆盖率，不能单独拿它宣称完整SLA。
- 完全维护的窗口无可用率，返回null。采样推导、间隔修改和维护配置修改会影响估计；这不是合同SLA保证，也不是实际每毫秒的服务状态。

HTTP/HTTPS新样本包含DNS、TCP、TLS、到响应头的TTFB及HTTPS证书到期日。IP地址无DNS阶段，HTTP无TLS/证书；这些字段为null。每个重定向使用新连接，阶段值来自最后一跳，总耗时包含所有跳转。最多5次重定向，拒绝HTTPS降级、限制跨源凭据/请求体转发；文本断言最多1MiB，支持gzip/deflate/br解码。旧样本没有这些信息，不会伪造补全。

## 邮件与可靠投递

现有Outbox是至少一次语义，最多5次尝试、指数退避和过期租约恢复。过期旧发送者不能覆盖新尝试结果。Webhook通过稳定deliveryId去重，配置secret时提供HMAC签名。Resend邮件适配器使用text正文、5秒超时和相同deliveryId作为幂等键。

真正启用邮件需要worker配置 `EMAIL_DELIVERY_ENABLED=true`、`RESEND_API_KEY`、`EMAIL_FROM`，并完成发信域验证、收件人及真实外发授权。默认为关闭；未配置会记录UNSUPPORTED，不冒充成功。界面“本组织最近投递”和 `GET /api/v1/monitors/deliveries` 展示状态。测试中的邮件为请求替身，没有向真实邮箱发送。

## 分区、清理与平台权限

worker自动预建当前及未来两个月分区。保留任务单独持有管理凭据，不给API/worker管理员URL。`PROBE_RETENTION_MONTHS`为空则关闭；设置1–120后先运行 `pnpm db:retention`，查看候选分区与截止时间。获得删除授权、确认备份后，才设置 `PULSE_RETENTION_DROP_APPROVED=true`。运行 `scripts/retention.ts --watch` 每24小时评估一次；提供systemd service/timer及Compose的retention profile。当前没有启用历史数据删除。

平台超管由服务端 `isPlatformAdmin` 决定，与租户OWNER/ADMIN无关。平台接口不依赖租户组织头或角色，平台审计存储于独立 `sys_platform_oper_log`，通过 `/api/v1/platform/audit` 和侧栏“平台操作审计”查看。租户角色授权不能加入平台权限。没有新增任何真实人员的平台权限。

## 验证与部署边界

`pnpm build`、`pnpm typecheck`、`pnpm lint`、`pnpm test` 是本地质量命令。`test:acceptance:features` 和 `test:acceptance:delivery` 仅在独立 `pulse_review_` 合成库运行；后者应在没有竞争worker的环境验证，CI中已单独安排。

Windows没有Docker命令，但本轮发现WSL原生Docker引擎可用，已进入实际构建验证；最终结果以交付报告为准，不能据此宣称生产部署成功。Terraform静态校验和云端plan/apply是不同证据。真实Google/GitHub OAuth、SSO及Stripe付款需要供应商配置、回调和具体授权；不能用配置代码或沙盒支付代替真实验收。
