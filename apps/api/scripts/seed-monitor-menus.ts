import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
if (!process.env.DATABASE_ADMIN_URL) throw new Error('DATABASE_ADMIN_URL is required');
const prisma = new PrismaClient({datasources:{db:{url:process.env.DATABASE_ADMIN_URL}}});
const menus = [
  { id: 'dir_uptime', parentId: null, name: '可用性监控', type: 'DIR', orderNum: 0, path: '/monitors', icon: 'Activity' },
  { id: 'menu_uptime_overview', parentId: 'dir_uptime', name: '可用性总览', type: 'MENU', orderNum: 1, path: '/monitors/overview', perms: 'monitor:target:list' },
  { id: 'menu_uptime_targets', parentId: 'dir_uptime', name: '监控目标', type: 'MENU', orderNum: 2, path: '/monitors/targets', perms: 'monitor:target:list' },
  { id: 'btn_uptime_add', parentId: 'menu_uptime_targets', name: '新建目标', type: 'BUTTON', orderNum: 1, perms: 'monitor:target:add' },
  { id: 'btn_uptime_edit', parentId: 'menu_uptime_targets', name: '编辑目标', type: 'BUTTON', orderNum: 2, perms: 'monitor:target:edit' },
  { id: 'btn_uptime_remove', parentId: 'menu_uptime_targets', name: '删除目标', type: 'BUTTON', orderNum: 3, perms: 'monitor:target:remove' },
];
async function main() {
  for (const menu of menus) await prisma.menu.upsert({where:{id:menu.id},create:menu as any,update:menu as any});
  console.log('Monitoring permission templates prepared; existing role grants are unchanged.');
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>prisma.$disconnect());
