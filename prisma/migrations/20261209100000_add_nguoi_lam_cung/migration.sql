-- 2026-12-09: người cùng làm (chỉ THÊM cột, không xoá dữ liệu)
ALTER TABLE "public"."app_cong_viec" ADD COLUMN IF NOT EXISTS "nguoiLamCung" TEXT NOT NULL DEFAULT '';
