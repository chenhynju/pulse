# Pulse 运行与恢复（2026-10-31）

本手册为操作约定，不是生产验收记录。保留原有数据库、上传、Redis持久卷、密钥与旧镜像；发布前先备份并验证恢复。

## 发布顺序

1. 暂停流量变更，备份数据库、上传与加密密钥，记录当前镜像/task definition。
2. 用管理员连接运行一次性管理任务：db:deploy、create-app-role.ts、seed-monitor-menus.ts、db:encrypt-targets。失败立即停止发布，不吞掉错误。运行服务不注入DATABASE_ADMIN_URL。
3. 同步发布API、worker、web；运行时验证实际账号权限和RLS，失败会拒绝启动。
4. `GET /api/v1/health/live`验证进程；`GET /api/v1/health/ready`验证数据库安全契约、Redis和120秒内worker心跳。任一降级返回503。
5. 用合成租户验证目标创建→首条样本→DOWN→事故→恢复→投递状态；只验证200不足以验收。检查跨租户拒绝与审计脱敏。

## 分区和保留

worker启动、调度同步和每小时调用受限分区函数，预建当前及未来两个月；离线维护可用 `pnpm db:prepare-partitions`，systemd模板在deploy目录，当前未安装。保留旧时区分区，按实际边界补空隙，不重写既有数据。

`pnpm db:retention`默认关闭；配置PULSE_RETENTION_MONTHS后先dry-run。实际删除必须获得用户授权并显式设置PULSE_RETENTION_DROP_APPROVED=true。不要用docker compose down -v、DROP DATABASE或重置seed代替维护。

## 通知恢复

mon_notification_delivery为持久权威；PENDING/RETRY和过期SENDING租约由worker继续消费，最多5次。FAILED表示需人工处理，EMAIL为UNSUPPORTED。GET /api/v1/monitors/deliveries只返回本组织状态。deliveryId供接收方去重；网络在接收后断开可能重复。当前尚未进行真实进程崩溃、云故障切换或Slack供应商验收。

## 回滚

先停止新流量和worker，恢复上一个已知兼容的API/worker/web镜像。此次迁移包含所有权、权限、密文格式和新表，旧版可能不兼容，不能自动反向SQL。必要时使用发布前备份在独立数据库恢复并校验，再切换连接；保留失败现场，避免覆盖原库。恢复密文必须使用对应TARGET_SECRET_KEY。

真实OAuth、邮件、支付、公网出站安全、备份恢复演练和云部署仍需分别验收。
