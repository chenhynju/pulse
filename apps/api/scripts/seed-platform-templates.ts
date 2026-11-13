/**
 * 生产环境平台模板补齐（幂等，可重复执行，不删除任何数据）。
 *
 * 空库首次部署时必须执行：注册流程依赖模板角色（organizationId=null）、
 * 套餐 FREE 与全局菜单。演示 seed 会整库清空，禁止用于已有安装；
 * 本脚本只增补缺失的模板行，不触碰租户与业务数据。
 *
 * 用法：pnpm --filter @pulse/api exec ts-node scripts/seed-platform-templates.ts
 */
import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { MENUS, ROLES, PLANS, DICT_TYPES, DICT_DATA, CONFIGS } from '../prisma/templates';

if (!process.env.DATABASE_ADMIN_URL) throw new Error('DATABASE_ADMIN_URL is required');
const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_ADMIN_URL } } });

async function main() {
  let created = 0;

  for (const m of MENUS) {
    const data = {
      id: m.id, parentId: m.parentId, name: m.name, type: m.type as never,
      orderNum: m.orderNum, path: m.path ?? null, perms: m.perms ?? null, icon: m.icon ?? '#',
    };
    const r = await prisma.menu.upsert({ where: { id: m.id }, create: data, update: data });
    if (r) created++;
  }
  console.log(`menus upserted: ${MENUS.length}`);

  for (const r of ROLES) {
    let role = await prisma.role.findFirst({ where: { organizationId: null, key: r.key } });
    if (!role) {
      role = await prisma.role.create({
        data: {
          organizationId: null, name: r.name, key: r.key, sort: r.sort,
          dataScope: r.dataScope, status: 'NORMAL', remark: r.remark,
        },
      });
      console.log(`template role created: ${r.key}`);
    }
    for (const menuId of r.menuIds) {
      await prisma.roleMenu.createMany({ data: [{ roleId: role.id, menuId }], skipDuplicates: true });
    }
  }

  for (const p of PLANS) {
    const existing = await prisma.plan.findFirst({ where: { code: p.code } });
    if (!existing) {
      await prisma.plan.create({ data: p as never });
      console.log(`plan created: ${p.code}`);
    }
  }

  for (const d of DICT_TYPES) {
    const existing = await prisma.dictType.findFirst({ where: { type: d.type } });
    if (!existing) await prisma.dictType.create({ data: d });
  }
  for (const d of DICT_DATA) {
    const existing = await prisma.dictData.findFirst({ where: { dictType: d.dictType, value: d.value } });
    if (!existing) await prisma.dictData.create({ data: d as never });
  }
  for (const c of CONFIGS) {
    await prisma.config.upsert({ where: { key: c.key }, create: c as never, update: { name: c.name } });
  }

  console.log('Platform templates ready (idempotent; no tenant data touched).');
}

main().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => prisma.$disconnect());
