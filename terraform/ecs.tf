# ============================================================
# ECS Fargate：集群 + 任务定义 + 服务
# 镜像由 CD 工作流更新；Terraform 用 ignore_changes 避免覆盖线上镜像。
# ============================================================

resource "aws_ecs_cluster" "main" {
  name = "${var.project_name}-${var.environment}"

  setting {
    name  = "containerInsights"
    value = "enabled"
  }
}

# ---------- API 任务定义 ----------
resource "aws_ecs_task_definition" "api" {
  family                   = "${var.project_name}-api"
  execution_role_arn       = aws_iam_role.ecs_task_execution.arn
  task_role_arn            = aws_iam_role.ecs_task.arn
  network_mode             = "awsvpc"
  requires_compatibilities = ["FARGATE"]
  cpu                      = var.api_cpu
  memory                   = var.api_memory
  runtime_platform {
    operating_system_family = "LINUX"
    cpu_architecture        = "X86_64"
  }

  volume {
    name = "uploads"
    efs_volume_configuration {
      file_system_id     = aws_efs_file_system.uploads.id
      transit_encryption = "ENABLED"
      authorization_config {
        access_point_id = aws_efs_access_point.uploads.id
        iam             = "DISABLED"
      }
    }
  }
  container_definitions = jsonencode([
    {
      name         = "api"
      image        = var.api_image
      essential    = true
      mountPoints  = [{ sourceVolume = "uploads", containerPath = "/repo/apps/api/.uploads", readOnly = false }]
      portMappings = [{ containerPort = 3001, protocol = "tcp" }]
      environment = [
        { name = "NODE_ENV", value = "production" },
        { name = "APP_PORT", value = "3001" },
        { name = "APP_URL", value = var.app_url },
        { name = "WEB_URL", value = var.web_url },
        { name = "JWT_ACCESS_EXPIRES_IN", value = "1h" },
        { name = "EMAIL_PROVIDER", value = "resend" },
        { name = "EMAIL_FROM", value = var.email_from },
        { name = "GOOGLE_CLIENT_ID", value = var.google_client_id },
        { name = "GOOGLE_CALLBACK_URL", value = "${var.app_url}/api/v1/auth/oauth/google/callback" },
        { name = "GITHUB_CLIENT_ID", value = var.github_client_id },
        { name = "GITHUB_CALLBACK_URL", value = "${var.app_url}/api/v1/auth/oauth/github/callback" },
      ]
      secrets = [for name, arn in var.api_secret_arns : { name = name, valueFrom = arn }]
      logConfiguration = {
        logDriver = "awslogs"
        options = {
          awslogs-group         = aws_cloudwatch_log_group.api.name
          awslogs-region        = var.aws_region
          awslogs-stream-prefix = "ecs"
        }
      }
      healthCheck = {
        command     = ["CMD-SHELL", "wget -qO- http://localhost:3001/api/v1/health/live >/dev/null 2>&1 || exit 1"]
        interval    = 30
        timeout     = 5
        retries     = 3
        startPeriod = 20
      }
    }
  ])

  # CD 工作流会更新 image；Terraform 不回滚镜像版本。
  # 修改非镜像配置（如环境变量）时，需临时移除此 ignore_changes。
  lifecycle {
    ignore_changes = [container_definitions]
  }
}

# ---------- Web 任务定义 ----------
resource "aws_ecs_task_definition" "web" {
  family                   = "${var.project_name}-web"
  execution_role_arn       = aws_iam_role.ecs_task_execution.arn
  task_role_arn            = aws_iam_role.ecs_task.arn
  network_mode             = "awsvpc"
  requires_compatibilities = ["FARGATE"]
  cpu                      = var.web_cpu
  memory                   = var.web_memory
  runtime_platform {
    operating_system_family = "LINUX"
    cpu_architecture        = "X86_64"
  }

  container_definitions = jsonencode([
    {
      name         = "web"
      image        = var.web_image
      essential    = true
      portMappings = [{ containerPort = 3000, protocol = "tcp" }]
      environment = [
        { name = "NODE_ENV", value = "production" },
        { name = "NEXT_PUBLIC_API_URL", value = "${var.app_url}/api/v1" },
        { name = "NEXT_PUBLIC_WS_URL", value = var.app_url },
      ]
      logConfiguration = {
        logDriver = "awslogs"
        options = {
          awslogs-group         = aws_cloudwatch_log_group.web.name
          awslogs-region        = var.aws_region
          awslogs-stream-prefix = "ecs"
        }
      }
      healthCheck = {
        command     = ["CMD-SHELL", "wget -qO- http://localhost:3000/api/health >/dev/null 2>&1 || exit 1"]
        interval    = 30
        timeout     = 5
        retries     = 3
        startPeriod = 20
      }
    }
  ])

  lifecycle {
    ignore_changes = [container_definitions]
  }
}

# ---------- API 服务 ----------
resource "aws_ecs_service" "api" {
  depends_on      = [aws_efs_mount_target.uploads]
  name            = "${var.project_name}-api"
  cluster         = aws_ecs_cluster.main.id
  task_definition = aws_ecs_task_definition.api.arn
  desired_count   = var.api_desired_count
  launch_type     = "FARGATE"

  network_configuration {
    subnets          = module.vpc.private_subnets
    security_groups  = [aws_security_group.ecs_service.id]
    assign_public_ip = false
  }

  load_balancer {
    target_group_arn = aws_lb_target_group.api.arn
    container_name   = "api"
    container_port   = 3001
  }

  health_check_grace_period_seconds = 60

  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }

  deployment_minimum_healthy_percent = 100
  deployment_maximum_percent         = 200
}

# ---------- Web 服务 ----------
resource "aws_ecs_service" "web" {
  name            = "${var.project_name}-web"
  cluster         = aws_ecs_cluster.main.id
  task_definition = aws_ecs_task_definition.web.arn
  desired_count   = var.web_desired_count
  launch_type     = "FARGATE"

  network_configuration {
    subnets          = module.vpc.private_subnets
    security_groups  = [aws_security_group.ecs_service.id]
    assign_public_ip = false
  }

  load_balancer {
    target_group_arn = aws_lb_target_group.web.arn
    container_name   = "web"
    container_port   = 3000
  }

  health_check_grace_period_seconds = 60

  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }

  deployment_minimum_healthy_percent = 100
  deployment_maximum_percent         = 200
}

resource "aws_ecs_task_definition" "worker" {
  family                   = "${var.project_name}-worker"
  execution_role_arn       = aws_iam_role.ecs_task_execution.arn
  task_role_arn            = aws_iam_role.ecs_task.arn
  network_mode             = "awsvpc"
  requires_compatibilities = ["FARGATE"]
  cpu                      = var.api_cpu
  memory                   = var.api_memory
  runtime_platform {
    operating_system_family = "LINUX"
    cpu_architecture        = "X86_64"
  }

  container_definitions = jsonencode([
    {
      name      = "worker"
      image     = var.worker_image
      essential = true
      environment = [
        { name = "NODE_ENV", value = "production" },
        { name = "APP_PORT", value = "3001" },
        { name = "APP_URL", value = var.app_url },
        { name = "WEB_URL", value = var.web_url },
        { name = "JWT_ACCESS_EXPIRES_IN", value = "1h" },
        { name = "EMAIL_PROVIDER", value = "resend" },
        { name = "EMAIL_FROM", value = var.email_from },
        { name = "GOOGLE_CLIENT_ID", value = var.google_client_id },
        { name = "GOOGLE_CALLBACK_URL", value = "${var.app_url}/api/v1/auth/oauth/google/callback" },
        { name = "GITHUB_CLIENT_ID", value = var.github_client_id },
        { name = "GITHUB_CALLBACK_URL", value = "${var.app_url}/api/v1/auth/oauth/github/callback" },
      ]
      secrets = [for name, arn in var.worker_secret_arns : { name = name, valueFrom = arn }]
      logConfiguration = {
        logDriver = "awslogs"
        options = {
          awslogs-group         = aws_cloudwatch_log_group.worker.name
          awslogs-region        = var.aws_region
          awslogs-stream-prefix = "ecs"
        }
      }

    }
  ])

  # CD 工作流会更新 image；Terraform 不回滚镜像版本。
  # 修改非镜像配置（如环境变量）时，需临时移除此 ignore_changes。
  lifecycle {
    ignore_changes = [container_definitions]
  }
}


resource "aws_ecs_service" "worker" {
  name            = "${var.project_name}-worker"
  cluster         = aws_ecs_cluster.main.id
  task_definition = aws_ecs_task_definition.worker.arn
  desired_count   = 1
  launch_type     = "FARGATE"
  network_configuration {
    subnets          = module.vpc.private_subnets
    security_groups  = [aws_security_group.ecs_service.id]
    assign_public_ip = false
  }
  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }
}
resource "aws_cloudwatch_log_group" "worker" {
  name              = "/ecs/${var.project_name}/worker"
  retention_in_days = 30
}

resource "aws_ecs_task_definition" "migrate" {
  family                   = "${var.project_name}-migrate"
  execution_role_arn       = aws_iam_role.ecs_task_execution.arn
  task_role_arn            = aws_iam_role.ecs_task.arn
  network_mode             = "awsvpc"
  requires_compatibilities = ["FARGATE"]
  cpu                      = var.api_cpu
  memory                   = var.api_memory
  runtime_platform {
    operating_system_family = "LINUX"
    cpu_architecture        = "X86_64"
  }

  container_definitions = jsonencode([
    {
      name      = "migrate"
      image     = var.api_image
      command   = ["sh", "-c", "node -r ts-node/register scripts/migrate.ts && node -r ts-node/register scripts/create-app-role.ts && node -r ts-node/register scripts/seed-monitor-menus.ts && node -r ts-node/register scripts/encrypt-target-secrets.ts"]
      essential = true
      environment = [
        { name = "NODE_ENV", value = "production" },
        { name = "APP_PORT", value = "3001" },
        { name = "APP_URL", value = var.app_url },
        { name = "WEB_URL", value = var.web_url },
        { name = "JWT_ACCESS_EXPIRES_IN", value = "1h" },
        { name = "EMAIL_PROVIDER", value = "resend" },
        { name = "EMAIL_FROM", value = var.email_from },
        { name = "GOOGLE_CLIENT_ID", value = var.google_client_id },
        { name = "GOOGLE_CALLBACK_URL", value = "${var.app_url}/api/v1/auth/oauth/google/callback" },
        { name = "GITHUB_CLIENT_ID", value = var.github_client_id },
        { name = "GITHUB_CALLBACK_URL", value = "${var.app_url}/api/v1/auth/oauth/github/callback" },
      ]
      secrets = [for name, arn in var.migration_secret_arns : { name = name, valueFrom = arn }]
      logConfiguration = {
        logDriver = "awslogs"
        options = {
          awslogs-group         = aws_cloudwatch_log_group.api.name
          awslogs-region        = var.aws_region
          awslogs-stream-prefix = "ecs"
        }
      }

    }
  ])

  # CD 工作流会更新 image；Terraform 不回滚镜像版本。
  # 修改非镜像配置（如环境变量）时，需临时移除此 ignore_changes。
  lifecycle {
    ignore_changes = [container_definitions]
  }
}


resource "aws_efs_file_system" "uploads" {
  encrypted = true
  tags      = { Name = "${var.project_name}-uploads" }
  lifecycle { prevent_destroy = true }
}
resource "aws_security_group" "uploads" {
  name   = "${var.project_name}-uploads"
  vpc_id = module.vpc.vpc_id
  ingress {
    from_port       = 2049
    to_port         = 2049
    protocol        = "tcp"
    security_groups = [aws_security_group.ecs_service.id]
  }
}
resource "aws_efs_mount_target" "uploads" {
  count           = length(module.vpc.private_subnets)
  file_system_id  = aws_efs_file_system.uploads.id
  subnet_id       = module.vpc.private_subnets[count.index]
  security_groups = [aws_security_group.uploads.id]
}
resource "aws_efs_access_point" "uploads" {
  file_system_id = aws_efs_file_system.uploads.id
  posix_user {
    uid = 1000
    gid = 1000
  }
  root_directory {
    path = "/pulse-uploads"
    creation_info {
      owner_uid   = 1000
      owner_gid   = 1000
      permissions = "0750"
    }
  }
}
