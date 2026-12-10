// Kiểm thử "nhiều người phụ trách 1 công việc" qua HTTP (app thử mặc định :3101 + database thử; không chạy vào DB thật):
//   node --env-file=.env tests/e2e-cowork.mjs
import crypto from 'node:crypto';
import { PrismaClient } from '@prisma/client';

const B = (process.env.E2E_BASE || 'http://localhost:3101') + '/api/rpc/';
const prisma = new PrismaClient();
const hash = c => crypto.createHmac('sha256', process.env.APP_SECRET).update(c).digest('hex');
const mk = () => crypto.randomBytes(9).toString('base64url');
const RUN = Date.now().toString(36);
const people = {
  gd: { hoTen: 'GĐ Thử', chucVu: 'Giám đốc', phongBan: 'Ban giám đốc' },
  nv: { hoTen: 'Người phụ trách', chucVu: 'Designer', phongBan: 'Digital' },
  nv2: { hoTen: 'Người phụ trách 2', chucVu: 'Content', phongBan: 'Digital' },
  nv3: { hoTen: 'Người ngoài', chucVu: 'Quay phim', phongBan: 'Film' },
};
await prisma.staff.deleteMany({ where: { nguon: 'test' } });
const codes = {}; let i = 10;
for (const [k, p] of Object.entries(people)) { codes[k] = mk(); await prisma.staff.create({ data: { ...p, maNV: 'T' + k.toUpperCase(), tinhTrang: 'Đang làm', codeHash: hash(codes[k]), nguon: 'test', pos: i++ } }); }
let pass = 0, fail = 0; const out = [];
async function rpc(n, ...a) { const r = await fetch(B + n, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(a) }); const j = await r.json(); if (j.error) throw new Error(j.error); return j.result && j.result.__patch ? j.result.value : j.result; }
async function t(label, fn, expectErr) {
  try { const v = await fn(); if (expectErr) { fail++; out.push('✗ ' + label + ' — lẽ ra phải bị chặn'); } else { pass++; out.push('✓ ' + label); } return v; }
  catch (e) { if (expectErr && expectErr.test(e.message)) { pass++; out.push('✓ ' + label + ' (chặn đúng)'); } else { fail++; out.push('✗ ' + label + ' — ' + e.message.slice(0, 120)); } }
}
const S = {};
for (const k of Object.keys(people)) { const r = await rpc('apiLogin', codes[k], true, true, []); S[k] = { tk: r.token, key: r.me.key }; }
const today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
const boot = tk => rpc('apiBootstrap', tk, true, []);
const pj = await rpc('apiSaveProject', S.gd.tk, { tenDuAn: 'DA Cùng làm ' + RUN });
const task = await t('Quản lý tạo việc có 2 người phụ trách', () => rpc('apiSaveTask', S.gd.tk, { duAnId: pj.id, tenCongViec: 'Việc nhóm ' + RUN, uuTien: 'Cao', deadline: today, trangThai: 'Chưa bắt đầu', nguoiPhuTrachId: S.nv.key, nguoiLamCung: S.nv2.key + ',' + S.nv.key }));
await t('Lưu đúng: không lặp người trong danh sách phụ trách', async () => { const x = (await boot(S.gd.tk)).tasks.find(z => z.id === task.id); if (x.nguoiPhuTrachId !== S.nv.key || x.nguoiLamCung !== S.nv2.key) throw new Error(JSON.stringify([x.nguoiPhuTrachId, x.nguoiLamCung])); });
await t('Người phụ trách thứ 2 thấy công việc', async () => { if (!(await boot(S.nv2.tk)).tasks.some(z => z.id === task.id)) throw new Error('không thấy'); });
await t('Người ngoài nhóm KHÔNG thấy công việc', async () => { if ((await boot(S.nv3.tk)).tasks.some(z => z.id === task.id)) throw new Error('thấy'); });
await t('Quản lý thấy công việc đúng 1 lần (không nhân đôi)', async () => { const n = (await boot(S.gd.tk)).tasks.filter(z => z.id === task.id).length; if (n !== 1) throw new Error(n); });
await t('Người phụ trách thứ 2 chọn việc dự kiến hôm nay', () => rpc('apiPlanToday', S.nv2.tk, { ngay: today, ids: [task.id] }));
await t('Dòng dự kiến của người phụ trách thứ 2 hiện trong dữ liệu của họ', async () => { const d = (await boot(S.nv2.tk)).days || []; if (!d.some(x => x.congViecId === task.id && x.employeeKey === S.nv2.key)) throw new Error('không thấy'); });
const type = ((await boot(S.gd.tk)).settings.productTypes || ['Ảnh'])[0];
await t('Người phụ trách thứ 2 ghi kết quả', () => rpc('apiSaveProducts', S.nv2.tk, [{ tenSanPham: 'SP nhóm', loaiSanPham: type, soLuong: '2', tienDo: '50', congViecId: task.id }], null, '50', today, crypto.randomBytes(16).toString('hex')));
await t('Người ngoài ghi kết quả → bị chặn', () => rpc('apiSaveProducts', S.nv3.tk, [{ tenSanPham: 'X', loaiSanPham: type, soLuong: '1', congViecId: task.id }], null, '', today, crypto.randomBytes(16).toString('hex')), /./);
await t('Người phụ trách thứ 2 đổi trạng thái', () => rpc('apiSaveTask', S.nv2.tk, { id: task.id, trangThai: 'Đang thực hiện' }));
await t('Người ngoài đổi trạng thái → bị chặn', () => rpc('apiSaveTask', S.nv3.tk, { id: task.id, trangThai: 'Tạm hoãn' }), /quyền|chỉ|Chỉ/);
await t('Nhân viên không tự đổi danh sách người phụ trách', async () => { await rpc('apiSaveTask', S.nv.tk, { id: task.id, nguoiLamCung: S.nv3.key }).catch(() => {}); const x = (await boot(S.gd.tk)).tasks.find(z => z.id === task.id); if (String(x.nguoiLamCung).includes(S.nv3.key)) throw new Error('đổi được'); });
// 2026-12-10: tiến độ 100% = Hoàn thành; báo lại < 100% (sửa theo feedback) → mở lại
const t100 = await rpc('apiSaveTask', S.gd.tk, { duAnId: pj.id, tenCongViec: 'Việc 100 ' + RUN, uuTien: 'Cao', deadline: today, trangThai: 'Đang thực hiện', nguoiPhuTrachId: S.nv.key });
const stOf = async id => (await boot(S.gd.tk)).tasks.find(z => z.id === id);
await t('Ghi kết quả tiến độ 100% → công việc tự Hoàn thành', async () => { await rpc('apiSaveProducts', S.nv.tk, [{ tenSanPham: 'Web xong', loaiSanPham: type, soLuong: '1', tienDo: '100', congViecId: t100.id }], null, '100', today, crypto.randomBytes(16).toString('hex')); const x = await stOf(t100.id); if (x.trangThai !== 'Hoàn thành' || !x.thoiGianHoanThanh) throw new Error(x.trangThai + ' ' + x.thoiGianHoanThanh); });
await t('Sửa lại theo feedback: ghi kết quả 80% → mở lại Đang thực hiện', async () => { await rpc('apiSaveProducts', S.nv.tk, [{ tenSanPham: 'Sửa theo feedback', loaiSanPham: type, soLuong: '1', tienDo: '80', congViecId: t100.id }], null, '80', today, crypto.randomBytes(16).toString('hex')); const x = await stOf(t100.id); if (x.trangThai !== 'Đang thực hiện' || x.tienDo !== '80') throw new Error(x.trangThai + ' ' + x.tienDo); });
await t('Sửa công việc đặt tiến độ 100% → tự Hoàn thành (không báo lỗi)', async () => { await rpc('apiSaveTask', S.nv.tk, { id: t100.id, tienDo: 100, trangThai: 'Đang thực hiện' }); const x = await stOf(t100.id); if (x.trangThai !== 'Hoàn thành') throw new Error(x.trangThai); });
// 2026-12-10: việc có đầu việc con → chỉ ô Tiến độ công việc quyết định Hoàn thành
const tSub = await rpc('apiSaveTask', S.gd.tk, { duAnId: pj.id, tenCongViec: 'Việc có đầu việc ' + RUN, uuTien: 'Cao', deadline: today, trangThai: 'Đang thực hiện', nguoiPhuTrachId: S.nv.key });
await rpc('apiSaveSubTask', S.nv.tk, { congViecId: tSub.id, tenViecCon: 'Đầu việc A' });
await t('Có đầu việc con: dòng 100%, ô Tiến độ công việc trống → việc chính KHÔNG Hoàn thành', async () => { await rpc('apiSaveProducts', S.nv.tk, [{ tenSanPham: 'A xong', loaiSanPham: type, soLuong: '1', tienDo: '100', congViecId: tSub.id }], null, '', today, crypto.randomBytes(16).toString('hex')); const x = await stOf(tSub.id); if (x.trangThai === 'Hoàn thành') throw new Error('đã hoàn thành'); });
await t('Có đầu việc con: ô Tiến độ công việc 100% → việc chính Hoàn thành', async () => { await rpc('apiSaveProducts', S.nv.tk, [{ tenSanPham: 'B xong', loaiSanPham: type, soLuong: '1', tienDo: '100', congViecId: tSub.id }], null, '100', today, crypto.randomBytes(16).toString('hex')); const x = await stOf(tSub.id); if (x.trangThai !== 'Hoàn thành') throw new Error(x.trangThai); });
console.log(out.join('\n')); console.log(`\nKết quả: ${pass} đạt, ${fail} lỗi`);
await prisma.staff.deleteMany({ where: { nguon: 'test' } }); await prisma.$disconnect(); process.exit(fail ? 1 : 0);
