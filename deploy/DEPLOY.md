# Pulse 部署入口（2026-10-31）

本轮仅验证本地原生 PostgreSQL16/Redis7 和应用；Docker镜像、远程CI、AWS/VPS发布均未运行。不要把 Terraform validate 当作云部署成功。

三个进程必须一起交付：web、api、worker。持久数据包括PostgreSQL、Redis AOF、上传目录及独立备份的 TARGET_SECRET_KEY。运行账号不能拥有表、schema CREATE、CREATEDB、BYPASSRLS；管理员URL只给一次性管理任务。

## 自托管 Compose

准备 `.env.production.example` 的本地副本，填写强密码、JWT、稳定64位hex目标加密密钥和沙盒webhook签名密钥。URL中的特殊字符必须编码。已有数据库先使用原生pg_dump做备份，并验证可恢复；不要重置seed或删除卷。

```sh
docker compose --env-file .env.production -f docker-compose.prod.yml build
docker compose --env-file .env.production -f docker-compose.prod.yml up -d postgres redis
docker compose --env-file .env.production -f docker-compose.prod.yml --profile maintenance run --rm migrate
docker compose --env-file .env.production -f docker-compose.prod.yml up -d api worker web
```

管理任务顺序为migrate → create-app-role → seed-monitor-menus → encrypt-target-secrets；不执行演示seed。首次空库没有演示租户。HTTPS反向代理按nginx.conf转发API和Socket.IO，放行正确Origin。检查ready、worker心跳、真实探测样本与持久通知状态后再切流量。具体回滚见PRODUCTION_RUNBOOK.md。

## AWS

Terraform配置在根目录terraform；先填写tfvars.example并配置远程state。ECR仓库为小写pulse-api/web/worker；ECS项目名默认Pulse。API/worker凭据使用现有Secrets Manager/SSM ARN映射；management task另含管理员URL。API上传通过EFS持久化。

先审查plan与成本，再授权apply。CD只支持手动触发，先构建三个镜像，再运行最新API镜像的管理任务并检查退出码，最后更新运行服务。执行角色仅允许读取所配置secret ARN。Secrets的创建、网络连通、IAM权限、EFS挂载和滚动升级需要真实环境验收。

生产开放监控前还需隔离出站网络、防SSRF/DNS重绑定；当前内网探测能力只适用于受信任自托管。
