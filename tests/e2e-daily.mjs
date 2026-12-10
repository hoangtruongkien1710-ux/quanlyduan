// Kiểm thử "Việc hằng ngày" (bỏ giờ làm) qua HTTP. Chạy với app thử ở cổng B (mặc định :3101) + database thử:
//   node --env-file=.env tests/e2e-daily.mjs   (đặt DATABASE_URL trỏ DB thử; không chạy vào DB thật)
import crypto from 'node:crypto';
import { PrismaClient } from '@prisma/client';

const B = (process.env.E2E_BASE || 'http://localhost:3101') + '/api/rpc/';
const prisma = new PrismaClient();
const hash = c => crypto.createHmac('sha256', process.env.APP_SECRET).update(c).digest('hex');
const mk = () => crypto.randomBytes(9).toString('base64url');
const RUN = Date.now().toString(36);
const people = {
  gd: { hoTen: 'GĐ Thử', chucVu: 'Giám đốc', phongBan: 'Ban giám đốc' },
  nv: { hoTen: 'Nhân viên Thử', chucVu: 'Designer', phongBan: 'Digital' },
  nv2: { hoTen: 'Nhân viên Hai', chucVu: 'Quay phim', phongBan: 'Film' },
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
for (const k of Object.keys(people)) { const r = await rpc('apiLogin', codes[k], true, true, []); S[k] = { tk: r.token, me: r.me }; }
const gd = S.gd.tk, nv = S.nv.tk, nv2 = S.nv2.tk, nvKey = S.nv.me.key;
const today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
const days = async tk => (await rpc('apiBootstrap', tk, true, [])).days || [];

const pj = await rpc('apiSaveProject', gd, { tenDuAn: 'DA Hằng ngày ' + RUN });
const pj2 = await rpc('apiSaveProject', gd, { tenDuAn: 'DA Khác ' + RUN });
const task = await rpc('apiSaveTask', gd, { duAnId: pj.id, tenCongViec: 'Viết bài ' + RUN, hangMuc: 'Nội dung', uuTien: 'Trung bình', deadline: today, trangThai: 'Chưa bắt đầu', nguoiPhuTrachId: nvKey });
const task2 = await rpc('apiSaveTask', gd, { duAnId: pj.id, tenCongViec: 'Việc của người khác ' + RUN, uuTien: 'Trung bình', deadline: today, trangThai: 'Chưa bắt đầu', nguoiPhuTrachId: S.nv2.me.key });

// (1) Dự kiến hôm nay
await t('Nhân viên tích chọn việc dự kiến hôm nay', () => rpc('apiPlanToday', nv, { ngay: today, ids: [task.id] }));
await t('Có dòng dự kiến (không giờ)', async () => { const d = await days(nv); const r = d.find(x => x.id === 'plan-' + nvKey + '-' + today + '-' + task.id); if (!r || r.soGio !== '0') throw new Error('không thấy'); });
await t('Việc tự chuyển Đang thực hiện khi được chọn', async () => { const b = await rpc('apiBootstrap', nv, true, []); const x = (b.tasks || []).find(z => z.id === task.id); if (x?.trangThai !== 'Đang thực hiện') throw new Error(x?.trangThai); });
await t('Nhân viên chọn việc của người khác → bị chặn', () => rpc('apiPlanToday', nv, { ngay: today, ids: [task2.id] }), /chỉ chọn việc/);
await t('Chọn lại danh sách rỗng → bỏ dự kiến', async () => { await rpc('apiPlanToday', nv, { ngay: today, ids: [] }); const d = await days(nv); if (d.some(x => String(x.id).startsWith('plan-') && x.employeeKey === nvKey && x.ngay === today)) throw new Error('còn'); });

// (2) Kết quả → Việc hằng ngày
const boot = await rpc('apiBootstrap', gd, true, []); const type = (boot.settings.productTypes || ['Ảnh'])[0];
const saved = await t('Ghi kết quả (nhân viên)', () => rpc('apiSaveProducts', nv, [{ tenSanPham: 'Bài 1', loaiSanPham: type, soLuong: '2', links: 'https://example.com/1\nhttps://example.com/2', tienDo: '100', congViecId: task.id }], null, '100', today, crypto.randomBytes(16).toString('hex')));
const pid = saved && saved[0] && saved[0].id;
await t('Đưa kết quả vào Việc hằng ngày', () => rpc('apiResultToDaily', nv, pid, true));
await t('Có dòng res- đúng ngày thực hiện', async () => { const d = await days(nv); if (!d.some(x => x.id === 'res-' + pid && x.ngay === today)) throw new Error('không thấy'); });
await t('Người khác đưa kết quả của nhân viên → bị chặn', () => rpc('apiResultToDaily', nv2, pid, true), /chỉ đưa kết quả/);
await t('Bỏ khỏi Việc hằng ngày', async () => { await rpc('apiResultToDaily', nv, pid, false); const d = await days(nv); if (d.some(x => x.id === 'res-' + pid)) throw new Error('còn'); });

// (3) Việc bổ sung: tạo việc Bổ sung trong dự án đã được giao + kết quả dùng form chung (tính sản phẩm như thường)
await t('Nhân viên thêm việc bổ sung vào dự án chưa được giao (được phép, người thực hiện ép là chính mình)', async () => { const x = await rpc('apiCreateAdhoc', nv, { duAnId: pj2.id, tenCongViec: 'X ' + RUN, ngayGiao: today, deadline: today, nguoiPhuTrachId: S.nv2.me.key }); if (x.nguoiPhuTrachId !== nvKey || x.loaiViec !== 'Bổ sung') throw new Error(JSON.stringify({ n: x.nguoiPhuTrachId, l: x.loaiViec })); });
await t('Nhân viên vẫn không thấy việc của người khác', async () => { const b = await rpc('apiBootstrap', nv, true, []); if ((b.tasks || []).some(x => x.id === task2.id)) throw new Error('thấy việc người khác'); });
const ad = await t('Nhân viên thêm việc Bổ sung vào dự án đã được giao', () => rpc('apiCreateAdhoc', nv, { duAnId: pj.id, tenCongViec: 'Việc bổ sung ' + RUN, ngayGiao: today, deadline: today }));
const s2 = await t('Ghi kết quả cho việc Bổ sung (2 link, số lượng 3)', () => rpc('apiSaveProducts', nv, [{ tenSanPham: 'Ảnh thêm', loaiSanPham: type, soLuong: '3', links: 'https://example.com/a\nhttps://example.com/b', tienDo: '100', congViecId: ad.id }], null, '100', today, crypto.randomBytes(16).toString('hex')));
await t('Kết quả việc Bổ sung vào Việc hằng ngày', () => rpc('apiResultToDaily', nv, s2[0].id, true));
await t('Kết quả việc Bổ sung nằm trong Kết quả công việc của dự án (số lượng 3, loại Bổ sung)', async () => { const b = await rpc('apiBootstrap', gd, true, []); const p = (b.products || []).find(x => x.id === s2[0].id); const tk = (b.tasks || []).find(x => x.id === ad.id); if (!p || p.soLuong !== '3' || p.duAnId !== pj.id && tk?.duAnId !== pj.id || tk?.loaiViec !== 'Bổ sung') throw new Error(JSON.stringify({ p: p?.soLuong, loai: tk?.loaiViec })); });

// Nhân viên chưa được giao việc nào vẫn tạo được việc bổ sung và thấy nó
const c4 = mk(); await prisma.staff.create({ data: { hoTen: 'Nhân viên Mới', chucVu: 'Content', phongBan: 'Digital', maNV: 'TNEW', tinhTrang: 'Đang làm', codeHash: hash(c4), nguon: 'test', pos: 40 } });
const nw = (await rpc('apiLogin', c4, true, true, [])); 
await t('Nhân viên chưa có việc: thấy đủ danh sách dự án để chọn', async () => { const b = await rpc('apiBootstrap', nw.token, true, []); if ((b.tasks || []).length) throw new Error('có việc'); if (!(b.projectNames || []).some(p => p.id === pj2.id)) throw new Error('không thấy dự án'); });
const adNew = await t('Nhân viên chưa có việc tạo được việc bổ sung', () => rpc('apiCreateAdhoc', nw.token, { duAnId: pj2.id, tenCongViec: 'Việc đầu tiên ' + RUN, ngayGiao: today, deadline: today }));
await t('…và thấy việc đó trong danh sách của mình', async () => { const b = await rpc('apiBootstrap', nw.token, true, []); if (!(b.tasks || []).some(x => x.id === adNew.id)) throw new Error('không thấy'); });
// 2026-12-10: việc bổ sung ghi kết quả 100% → tự Hoàn thành
const adDone = await rpc('apiCreateAdhoc', nv, { duAnId: pj.id, tenCongViec: 'Bổ sung 100 ' + RUN, ngayGiao: today, deadline: today });
await t('Việc bổ sung: ghi kết quả tiến độ 100% → tự Hoàn thành', async () => { await rpc('apiSaveProducts', nv, [{ tenSanPham: 'Xong', loaiSanPham: type, soLuong: '1', tienDo: '100', congViecId: adDone.id }], null, '100', today, crypto.randomBytes(16).toString('hex')); const x = (await rpc('apiBootstrap', nv, true, [])).tasks.find(z => z.id === adDone.id); if (x.trangThai !== 'Hoàn thành' || x.loaiViec !== 'Bổ sung') throw new Error(x.trangThai + ' ' + x.loaiViec); });
const y1 = new Date(Date.now() + 7 * 3600e3 - 864e5).toISOString().slice(0, 10);
// 2026-12-10: sửa / xóa kết quả việc bổ sung → tính lại trạng thái công việc
const stA = async id => (await rpc('apiBootstrap', nv, true, [])).tasks.find(z => z.id === id);
const adE = await rpc('apiCreateAdhoc', nv, { duAnId: pj.id, tenCongViec: 'Bổ sung sửa ' + RUN, ngayGiao: today, deadline: today });
const recE = await rpc('apiSaveProducts', nv, [{ tenSanPham: 'E', loaiSanPham: type, soLuong: '1', tienDo: '100', congViecId: adE.id }], null, '', today, crypto.randomBytes(16).toString('hex'));
await t('Việc bổ sung 100% → Hoàn thành; sửa kết quả xuống 80% (ô trên trống) → Đang thực hiện 80%', async () => { let x = await stA(adE.id); if (x.trangThai !== 'Hoàn thành') throw new Error('chưa HT: ' + x.trangThai); await rpc('apiSaveProducts', nv, [{ id: recE[0].id, tenSanPham: 'E', loaiSanPham: type, soLuong: '1', tienDo: '80', congViecId: adE.id }], null, '', today, ''); x = await stA(adE.id); if (x.trangThai !== 'Đang thực hiện' || String(x.tienDo) !== '80') throw new Error(x.trangThai + ' ' + x.tienDo); });
await t('Sửa lại kết quả lên 100% → Hoàn thành lại', async () => { await rpc('apiSaveProducts', nv, [{ id: recE[0].id, tenSanPham: 'E', loaiSanPham: type, soLuong: '1', tienDo: '100', congViecId: adE.id }], null, '', today, ''); const x = await stA(adE.id); if (x.trangThai !== 'Hoàn thành') throw new Error(x.trangThai); });
const adD = await rpc('apiCreateAdhoc', nv, { duAnId: pj.id, tenCongViec: 'Bổ sung xóa ' + RUN, ngayGiao: today, deadline: today });
await rpc('apiSaveProducts', nv, [{ tenSanPham: 'D1', loaiSanPham: type, soLuong: '1', tienDo: '60', congViecId: adD.id }], null, '', y1, crypto.randomBytes(16).toString('hex'));
const recD = await rpc('apiSaveProducts', nv, [{ tenSanPham: 'D2', loaiSanPham: type, soLuong: '1', tienDo: '100', congViecId: adD.id }], null, '', today, crypto.randomBytes(16).toString('hex'));
await t('Xóa kết quả 100% mới nhất → việc về Đang thực hiện với tiến độ lần trước (60%)', async () => { let x = await stA(adD.id); if (x.trangThai !== 'Hoàn thành') throw new Error('chưa HT'); await rpc('apiDeleteProduct', nv, recD[0].id); x = await stA(adD.id); if (x.trangThai !== 'Đang thực hiện' || String(x.tienDo) !== '60') throw new Error(x.trangThai + ' ' + x.tienDo); });
// 2026-12-10: ghi tiếp kết quả cho việc bổ sung đã có (đã Hoàn thành) → mở lại; việc chưa bắt đầu ghi 40% → Đang thực hiện
await t('Ghi tiếp kết quả 70% cho việc bổ sung đã Hoàn thành → Đang thực hiện 70%', async () => { await rpc('apiSaveProducts', nv, [{ tenSanPham: 'Tiếp', loaiSanPham: type, soLuong: '1', tienDo: '70', congViecId: adDone.id }], null, '', today, crypto.randomBytes(16).toString('hex')); const x = await stA(adDone.id); if (x.trangThai !== 'Đang thực hiện' || String(x.tienDo) !== '70') throw new Error(x.trangThai + ' ' + x.tienDo); });
const adN = await rpc('apiCreateAdhoc', nv, { duAnId: pj.id, tenCongViec: 'Bổ sung mới ' + RUN, ngayGiao: today, deadline: today });
await t('Việc bổ sung chưa bắt đầu ghi 40% → Đang thực hiện', async () => { await rpc('apiSaveProducts', nv, [{ tenSanPham: 'N', loaiSanPham: type, soLuong: '1', tienDo: '40', congViecId: adN.id }], null, '', today, crypto.randomBytes(16).toString('hex')); const x = await stA(adN.id); if (x.trangThai !== 'Đang thực hiện' || String(x.tienDo) !== '40') throw new Error(x.trangThai + ' ' + x.tienDo); });
console.log(out.join('\n'));
console.log(`\nKết quả: ${pass} đạt, ${fail} lỗi`);
await prisma.staff.deleteMany({ where: { nguon: 'test' } });
await prisma.$disconnect();
process.exit(fail ? 1 : 0);
