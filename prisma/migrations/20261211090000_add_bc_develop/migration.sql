-- Báo cáo Develop (tab APP_BC_DEVELOP) — bảng mới, không đụng dữ liệu cũ.
CREATE TABLE IF NOT EXISTS "public"."app_bc_develop" (
    "rid" SERIAL NOT NULL,
    "pos" INTEGER NOT NULL DEFAULT 0,
    "id" TEXT NOT NULL DEFAULT '',
    "ngay" TEXT NOT NULL DEFAULT '',
    "employeeKey" TEXT NOT NULL DEFAULT '',
    "duAnId" TEXT NOT NULL DEFAULT '',
    "noiDung" TEXT NOT NULL DEFAULT '',
    "ketQua" TEXT NOT NULL DEFAULT '',
    "tienDo" TEXT NOT NULL DEFAULT '',
    "ghiChu" TEXT NOT NULL DEFAULT '',
    "createdAt" TEXT NOT NULL DEFAULT '',
    "updatedAt" TEXT NOT NULL DEFAULT '',
    "nhanXet" TEXT NOT NULL DEFAULT '',
    "nguoiNhanXet" TEXT NOT NULL DEFAULT '',
    CONSTRAINT "app_bc_develop_pkey" PRIMARY KEY ("rid")
);
CREATE INDEX IF NOT EXISTS "app_bc_develop_pos_idx" ON "public"."app_bc_develop"("pos");
