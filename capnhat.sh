#!/usr/bin/env bash
# Cập nhật app "Quản lý dự án và công việc" trên VPS bằng 1 lệnh:
#     cd ~/quanlyduan && ./capnhat.sh            (chạy thật)
#     ./capnhat.sh --dry-run                     (chỉ in các bước, không làm gì)
# Các bước: sao lưu DB → git pull → npm install (khi đổi thư viện) → prisma migrate deploy (khi có migration mới)
#           → build (lỗi thì dừng, app cũ vẫn chạy) → khởi động lại bằng pm2 → kiểm tra app trả lời.
# Đổi được bằng biến môi trường: PORT (3200), DB_CONTAINER (smee_qlda_db), DB_USER / DB_NAME (smee), BK_DIR (~/backups).
# Không chạy docker compose: container database KHÔNG bị tạo lại / khởi động lại.
# Chỉ đụng tới app này (cổng $PORT, pm2 tên quanlyduan) — không đụng các app khác trên VPS.
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")"
DIR=$(pwd)

APP=quanlyduan
PORT="${PORT:-3200}"
DB_CONTAINER="${DB_CONTAINER:-smee_qlda_db}"
DB_USER="${DB_USER:-smee}"
DB_NAME="${DB_NAME:-smee}"
BK_DIR="${BK_DIR:-$HOME/backups}"
KEEP=14
DRY=0; [ "${1:-}" = "--dry-run" ] && DRY=1

step() { echo; echo "== $*"; }
run()  { if [ "$DRY" = 1 ]; then echo "   [thử] $*"; else eval "$@"; fi; }
die()  { echo "!! $*"; exit 1; }

[ "$DRY" = 1 ] && echo "CHẾ ĐỘ THỬ (--dry-run): chỉ in các bước, không thay đổi gì."
OLD=$(git rev-parse --short HEAD)

step "1/7 Sao lưu database ($DB_CONTAINER)"
BK="$BK_DIR/qlda_$(date +%F_%H%M).sql"
run "mkdir -p '$BK_DIR'"
run "docker exec '$DB_CONTAINER' pg_dump -U '$DB_USER' '$DB_NAME' > '$BK'"
if [ "$DRY" = 0 ]; then
  [ -s "$BK" ] || die "Bản sao lưu bị rỗng — dừng lại, chưa cập nhật gì."
  echo "   Đã lưu: $BK ($(du -h "$BK" | cut -f1))"
  ls -1t "$BK_DIR"/qlda_*.sql 2>/dev/null | tail -n +$((KEEP + 1)) | xargs -r rm --
fi

step "2/7 Lấy code mới (git pull)"
if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
  git status --short --untracked-files=no
  echo "!! Thư mục trên VPS có file bị sửa tay (danh sách trên) — không pull để tránh mất."
  echo "   Nếu chỉ là docker-compose.yml / package.json / package-lock.json (đổi cổng DB 5440, Next.js 15.5.29 — nay đã có sẵn trong code):"
  echo "     mkdir -p ~/backups/vps_files && cp docker-compose.yml package.json package-lock.json ~/backups/vps_files/"
  echo "     grep -q '^DB_PORT=' .env || echo DB_PORT=5440 >> .env"
  echo "     git checkout -- docker-compose.yml package.json package-lock.json && ./capnhat.sh"
  die "File khác thì gửi danh sách trên cho người hỗ trợ."
fi
if [ "$DRY" = 1 ]; then
  git fetch -q origin
  echo "   [thử] git pull --ff-only  (sẽ nhận: $(git rev-list --count HEAD..@{u}) commit mới)"
  CHANGED=$(git diff --name-only HEAD @{u})
else
  git pull --ff-only || die "Không pull được (code trên VPS lệch với GitHub). Chưa thay đổi gì, app cũ vẫn chạy."
  CHANGED=$(git diff --name-only "$OLD" HEAD)
fi
# Nếu chính capnhat.sh vừa được cập nhật: chạy lại bản mới (bash đã nạp bản cũ vào bộ nhớ).
if [ "$DRY" = 0 ] && [ -z "${CAPNHAT_REEXEC:-}" ] && echo "$CHANGED" | grep -qx "capnhat.sh"; then
  echo "   capnhat.sh vừa được cập nhật — chạy lại bằng bản mới."; exec env CAPNHAT_REEXEC=1 bash "$DIR/capnhat.sh" "$@"
fi
NEW=$(git rev-parse --short HEAD)
echo "   Bản trước: $OLD  →  bản hiện tại: $NEW"

step "3/7 Thư viện"
if echo "$CHANGED" | grep -qE '^package(-lock)?\.json$'; then run "npm install"; else echo "   Thư viện không đổi — bỏ qua."; fi

step "4/7 Cấu trúc database"
# Luôn chạy (an toàn: không có gì mới thì bỏ qua) — kể cả khi ai đó đã git pull tay trước khi chạy script.
echo "   Áp dụng migration nếu có (chỉ THÊM bảng/cột, không xoá dữ liệu)."
run "npx prisma migrate deploy"
run "npx prisma generate >/dev/null"

step "5/7 Build"
run "npm run build" || die "Build lỗi — app cũ VẪN ĐANG CHẠY. Quay lại bản trước: git checkout $OLD"

step "6/7 Khởi động lại app (pm2 + ecosystem.config.js)"
# Chỉ tắt tiến trình giữ cổng $PORT khi nó thuộc user hiện tại VÀ chạy đúng trong thư mục app này.
# Tiến trình của user khác / thư mục khác: dừng script, KHÔNG tắt.
free_port() {
  local pids pid cwd left
  pids=$(ss -ltnp "sport = :$PORT" 2>/dev/null | grep -o 'pid=[0-9]*' | cut -d= -f2 | sort -u || true)
  if ss -ltn "sport = :$PORT" | grep -q LISTEN && [ -z "$pids" ]; then
    die "Cổng $PORT đang bị chương trình của user khác giữ — không tắt. Kiểm tra: ss -ltnp 'sport = :$PORT'"
  fi
  for pid in $pids; do
    cwd=$(readlink "/proc/$pid/cwd" 2>/dev/null || true)
    if [ "$cwd" != "$DIR" ]; then
      die "Cổng $PORT do PID $pid giữ (thư mục: ${cwd:-không rõ}) — không phải app này, không tắt."
    fi
    echo "   Tắt tiến trình cũ còn giữ cổng $PORT: PID $pid ($(ps -o cmd= -p "$pid" 2>/dev/null | cut -c1-60))"
    run "kill $pid"
  done
  [ "$DRY" = 1 ] && return 0
  for _ in $(seq 1 10); do ss -ltn "sport = :$PORT" | grep -q LISTEN || return 0; sleep 1; done
  left=$(ss -ltnp "sport = :$PORT" 2>/dev/null | grep -o 'pid=[0-9]*' | cut -d= -f2 | sort -u || true)
  for pid in $left; do
    [ "$(readlink "/proc/$pid/cwd" 2>/dev/null)" = "$DIR" ] && { echo "   Buộc tắt PID $pid"; kill -9 "$pid" || true; }
  done
  sleep 2
  if ss -ltn "sport = :$PORT" | grep -q LISTEN; then die "Cổng $PORT vẫn bận — kiểm tra: ss -ltnp 'sport = :$PORT'"; fi
}
# Bỏ đăng ký cũ (kể cả kiểu cũ bọc "bash -c npx next start"), dọn tiến trình sót, rồi chạy lại bằng ecosystem.config.js.
if pm2 describe "$APP" >/dev/null 2>&1; then run "pm2 delete '$APP'"; fi
free_port
run "PORT='$PORT' pm2 start ecosystem.config.js"
run "pm2 save"

step "7/7 Kiểm tra app"
if [ "$DRY" = 1 ]; then echo "   [thử] chờ 20 giây, kiểm tra pm2 online, số lần restart không tăng, http://127.0.0.1:$PORT/ trả mã < 500"; echo; echo "Xong chế độ thử."; exit 0; fi
restarts() { pm2 jlist 2>/dev/null | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{try{const a=JSON.parse(s).find(x=>x.name==='$APP');console.log(a?a.pm2_env.restart_time+' '+a.pm2_env.status:'0 missing');}catch(e){console.log('0 unknown');}})"; }
R1=$(restarts); sleep 20; R2=$(restarts)
CODE=$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/" || true)
OWN=$(ss -ltnp "sport = :$PORT" 2>/dev/null | grep -o 'pid=[0-9]*' | wc -l)
if [ "${R2#* }" = online ] && [ "${R1%% *}" = "${R2%% *}" ] && [ "${CODE:-000}" -ge 200 ] && [ "${CODE:-000}" -lt 500 ]; then
  echo; echo "Cập nhật xong — bản $NEW đang chạy ở cổng $PORT (pm2: online, restart ${R2%% *}, HTTP $CODE, tiến trình giữ cổng: $OWN). Mở app và bấm Ctrl+F5."
else
  echo "!! App chưa ổn: pm2 '${R2#* }', số restart ${R1%% *} → ${R2%% *}, HTTP ${CODE:-000}. 20 dòng log lỗi gần nhất:"
  pm2 logs "$APP" --err --lines 20 --nostream || true
  echo
  echo "Quay lại bản trước:   git checkout $OLD && npm run build && pm2 restart $APP"
  echo "Bản sao lưu dữ liệu vừa tạo: $BK  (cách khôi phục: xem tools/HUONG_DAN_CAP_NHAT_VPS.md — GHI ĐÈ dữ liệu, chỉ làm khi thật cần)"
  exit 1
fi
