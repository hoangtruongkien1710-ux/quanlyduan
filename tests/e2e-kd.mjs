// Kiểm thử Báo cáo Develop + sửa Báo cáo Account / Sale / Develop qua HTTP (app thử mặc định :3101 + database thử; không chạy vào DB thật):
//   node --env-file=.env tests/e2e-kd.mjs
import crypto from 'node:crypto';
import { PrismaClient } from '@prisma/client';

const B = (process.env.E2E_BASE || 'http://localhost:3101') + '/api/rpc/';
const prisma = new PrismaClient();
const hash = c => crypto.createHmac('sha256', process.env.APP_SECRET).update(c).digest('hex');
const mk = () => crypto.randomBytes(9).toString('base64url');
const RUN = Date.now().toString(36);
const people = {
  gd: { hoTen: 'GĐ KD', chucVu: 'Giám đốc', phongBan: 'Ban giám đốc' },
  dev: { hoTen: 'Dev Một', chucVu: 'Developer', phongBan: 'Phòng Develop' },
  dev2: { hoTen: 'Dev Hai', chucVu: 'Lập trình viên', phongBan: 'IT' },
  acc: { hoTen: 'Account Một', chucVu: 'Account', phongBan: 'Account' },
  sale: { hoTen: 'Sale Một', chucVu: 'Sale', phongBan: 'Kinh doanh' },
  nv: { hoTen: 'NV Digital', chucVu: 'Designer', phongBan: 'Digital' },
};
await prisma.staff.deleteMany({ where: { nguon: 'test' } });
const codes = {}; let i = 10;
for (const [k, p] of Object.entries(people)) { codes[k] = mk(); await prisma.staff.create({ data: { ...p, maNV: 'K' + k.toUpperCase(), tinhTrang: 'Đang làm', codeHash: hash(codes[k]), nguon: 'test', pos: i++ } }); }
let pass = 0, fail = 0; const out = [];
async function rpc(n, ...a) { const r = await fetch(B + n, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(a) }); const j = await r.json(); if (j.error) throw new Error(j.error); return j.result && j.result.__patch ? j.result.value : j.result; }
async function t(label, fn, expectErr) {
  try { const v = await fn(); if (expectErr) { fail++; out.push('✗ ' + label + ' — lẽ ra phải bị chặn'); } else { pass++; out.push('✓ ' + label); } return v; }
  catch (e) { if (expectErr && expectErr.test(e.message)) { pass++; out.push('✓ ' + label + ' (chặn đúng)'); } else { fail++; out.push('✗ ' + label + ' — ' + e.message.slice(0, 120)); } }
}
const S = {};
for (const k of Object.keys(people)) { const r = await rpc('apiLogin', codes[k], true, true, []); S[k] = { tk: r.token, key: r.me.key, me: r.me }; }
const today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
const pj = await rpc('apiSaveProject', S.gd.tk, { tenDuAn: 'DA Dev ' + RUN });
const sec = (tk, k) => rpc('apiLoadSection', tk, k).then(x => x[k]);

await t('Quyền: Developer / Lập trình (IT) thấy Báo cáo Develop; Designer, Account, Sale không thấy', async () => {
  if (S.dev.me.kdDev !== 'own' || S.dev2.me.kdDev !== 'own') throw new Error('dev: ' + S.dev.me.kdDev + '/' + S.dev2.me.kdDev);
  if (S.nv.me.kdDev || S.acc.me.kdDev || S.sale.me.kdDev) throw new Error('người ngoài có quyền');
  if (S.gd.me.kdDev !== 'all') throw new Error('GĐ: ' + S.gd.me.kdDev);
});
const d1 = await t('Dev ghi Báo cáo Develop (có dự án, tiến độ)', () => rpc('apiSaveKd', S.dev.tk, 'kdDev', { id: '', ngay: today, duAnId: pj.id, noiDung: 'Làm API ' + RUN, tienDo: '40', ghiChu: 'https://example.com/pr', khachHang: 'KH không lưu' }));
await t('Báo cáo Develop không lưu Khách hàng', async () => { const r = (await sec(S.dev.tk, 'kdDev')).find(x => x.id === d1.id); if (!r || 'khachHang' in r && r.khachHang) throw new Error(JSON.stringify(r)); if (r.duAnId !== pj.id || r.tienDo !== '40') throw new Error('sai dữ liệu'); });
await t('Nhân viên ngoài nhóm Develop không ghi được', () => rpc('apiSaveKd', S.nv.tk, 'kdDev', { id: '', ngay: today, noiDung: 'x' }), /quyền/);
await t('Dev 2 không thấy báo cáo của Dev 1', async () => { if ((await sec(S.dev2.tk, 'kdDev')).some(x => x.id === d1.id)) throw new Error('thấy'); });
await t('GĐ thấy báo cáo Develop của mọi người', async () => { if (!(await sec(S.gd.tk, 'kdDev')).some(x => x.id === d1.id)) throw new Error('không thấy'); });
await t('Dev tự sửa báo cáo Develop (nội dung + tiến độ)', async () => { await rpc('apiSaveKd', S.dev.tk, 'kdDev', { id: d1.id, ngay: today, duAnId: pj.id, noiDung: 'Làm API xong ' + RUN, tienDo: '100', ghiChu: '' }); const r = (await sec(S.dev.tk, 'kdDev')).find(x => x.id === d1.id); if (r.noiDung !== 'Làm API xong ' + RUN || r.tienDo !== '100' || r.employeeKey !== S.dev.key) throw new Error(JSON.stringify(r)); });
await t('Dev 2 không sửa được báo cáo của Dev 1', () => rpc('apiSaveKd', S.dev2.tk, 'kdDev', { id: d1.id, ngay: today, noiDung: 'hack' }), /chính mình/);
await t('GĐ sửa được báo cáo Develop của Dev 1, người báo cáo giữ nguyên', async () => { await rpc('apiSaveKd', S.gd.tk, 'kdDev', { id: d1.id, ngay: today, duAnId: pj.id, noiDung: 'GĐ chỉnh ' + RUN, tienDo: '90', ghiChu: '' }); const r = (await sec(S.gd.tk, 'kdDev')).find(x => x.id === d1.id); if (r.noiDung !== 'GĐ chỉnh ' + RUN || r.employeeKey !== S.dev.key) throw new Error(JSON.stringify(r)); });
await t('GĐ nhận xét Báo cáo Develop', () => rpc('apiKdComment', S.gd.tk, 'kdDev', d1.id, 'Tốt'));
const a1 = await t('Account ghi Báo cáo Account', () => rpc('apiSaveKd', S.acc.tk, 'kdAcc', { id: '', ngay: today, khachHang: 'KH A', noiDung: 'Gọi khách', tienDo: '30' }));
await t('Account tự sửa Báo cáo Account (giữ khách hàng)', async () => { await rpc('apiSaveKd', S.acc.tk, 'kdAcc', { id: a1.id, ngay: today, khachHang: 'KH A2', noiDung: 'Gọi khách lần 2', tienDo: '60' }); const r = (await sec(S.acc.tk, 'kdAcc')).find(x => x.id === a1.id); if (r.khachHang !== 'KH A2' || r.noiDung !== 'Gọi khách lần 2' || r.tienDo !== '60') throw new Error(JSON.stringify(r)); });
const s1 = await t('Sale ghi Báo cáo Sale', () => rpc('apiSaveKd', S.sale.tk, 'kdSale', { id: '', ngay: today, noiDung: 'Chào hàng' }));
await t('Sale tự sửa Báo cáo Sale', async () => { await rpc('apiSaveKd', S.sale.tk, 'kdSale', { id: s1.id, ngay: today, noiDung: 'Chào hàng 2', ghiChu: 'ok' }); const r = (await sec(S.sale.tk, 'kdSale')).find(x => x.id === s1.id); if (r.noiDung !== 'Chào hàng 2' || r.ghiChu !== 'ok') throw new Error(JSON.stringify(r)); });
await t('Account không sửa được Báo cáo Sale', () => rpc('apiSaveKd', S.acc.tk, 'kdSale', { id: s1.id, ngay: today, noiDung: 'x' }), /quyền/);
await t('Loại báo cáo lạ bị chặn (kể cả GĐ)', () => rpc('apiDeleteKd', S.gd.tk, 'tasks', 'x'), /không hợp lệ/);
await t('Dev xoá báo cáo Develop của mình', () => rpc('apiDeleteKd', S.dev.tk, 'kdDev', d1.id));
console.log(out.join('\n'));
console.log(`\nKết quả: ${pass} đạt, ${fail} lỗi`);
await prisma.$disconnect();
process.exit(fail ? 1 : 0);
