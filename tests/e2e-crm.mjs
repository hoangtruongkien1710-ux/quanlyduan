// Kiểm thử "CRM khách hàng" qua HTTP. Chạy với app thử (mặc định :3101) + database thử:
//   node --env-file=.env tests/e2e-crm.mjs   (DATABASE_URL trỏ DB thử; không chạy vào DB thật)
import crypto from 'node:crypto';
import { PrismaClient } from '@prisma/client';

const B = (process.env.E2E_BASE || 'http://localhost:3101') + '/api/rpc/';
const prisma = new PrismaClient();
const hash = c => crypto.createHmac('sha256', process.env.APP_SECRET).update(c).digest('hex');
const mk = () => crypto.randomBytes(9).toString('base64url');
const people = { gd: { hoTen: 'GĐ Thử', chucVu: 'Giám đốc', phongBan: 'Ban giám đốc' }, nv: { hoTen: 'Nhân viên Thử', chucVu: 'Designer', phongBan: 'Digital' } };
await prisma.staff.deleteMany({ where: { nguon: 'test' } });
const codes = {}; let i = 10;
for (const [k, p] of Object.entries(people)) { codes[k] = mk(); await prisma.staff.create({ data: { ...p, maNV: 'T' + k.toUpperCase(), tinhTrang: 'Đang làm', codeHash: hash(codes[k]), nguon: 'test', pos: i++ } }); }
let pass = 0, fail = 0; const out = [];
async function rpc(n, ...a) { const r = await fetch(B + n, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(a) }); const j = await r.json(); if (j.error) throw new Error(j.error); return j.result && j.result.__patch ? j.result.value : j.result; }
async function t(label, fn, expectErr) {
  try { const v = await fn(); if (expectErr) { fail++; out.push('✗ ' + label + ' — lẽ ra phải bị chặn'); } else { pass++; out.push('✓ ' + label); } return v; }
  catch (e) { if (expectErr && expectErr.test(e.message)) { pass++; out.push('✓ ' + label + ' (chặn đúng)'); } else { fail++; out.push('✗ ' + label + ' — ' + e.message.slice(0, 120)); } }
}
const gd = (await rpc('apiLogin', codes.gd, true, true, [])).token, nv = (await rpc('apiLogin', codes.nv, true, true, [])).token;
const L = [{ ten: 'Dự án Thử A', nhom: 'CRM', link: 'https://example.com/a', ghiChu: '' }, { ten: 'Dự án Thử B', nhom: 'CRM', link: 'http://example.com/b' }];
await t('Quản lý lưu danh sách CRM', () => rpc('apiSaveCrmLinks', gd, L));
await t('Nhân viên xem được danh sách CRM', async () => { const b = await rpc('apiBootstrap', nv, true, []); const l = b.settings.crmLinks || []; if (l.length !== 2 || !l[0].id) throw new Error(JSON.stringify(l)); });
await t('Nhân viên sửa CRM → bị chặn', () => rpc('apiSaveCrmLinks', nv, L), /quyền/);
await t('Link javascript: → bị từ chối', () => rpc('apiSaveCrmLinks', gd, [{ ten: 'X', link: 'javascript:alert(1)' }]), /link phải/);
await t('Link data: → bị từ chối', () => rpc('apiSaveCrmLinks', gd, [{ ten: 'X', link: 'data:text/html,hi' }]), /link phải/);
await t('Thiếu tên → bị từ chối', () => rpc('apiSaveCrmLinks', gd, [{ ten: '', link: 'https://example.com' }]), /tên CRM/);
await t('Xoá hết (lưu danh sách rỗng)', async () => { await rpc('apiSaveCrmLinks', gd, []); const b = await rpc('apiBootstrap', gd, true, []); if ((b.settings.crmLinks || []).length) throw new Error('còn'); });
console.log(out.join('\n')); console.log(`\nKết quả: ${pass} đạt, ${fail} lỗi`);
await prisma.staff.deleteMany({ where: { nguon: 'test' } }); await prisma.$disconnect(); process.exit(fail ? 1 : 0);
