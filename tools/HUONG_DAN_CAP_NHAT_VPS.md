# Cập nhật app trên VPS

App nằm ở `~/quanlyduan` trên VPS, chạy ở cổng **3200**. Database là container Docker `smee_qlda_db`.

## Mỗi lần cập nhật

1. Trên máy tính, đẩy code lên GitHub: `git push origin main`
2. Trên VPS, chạy:
   ```
   cd ~/quanlyduan && ./capnhat.sh
   ```
   Script tự làm 7 bước:
   - sao lưu database vào `~/backups` (giữ 14 bản gần nhất);
   - `git pull`;
   - `npm install` nếu đổi thư viện;
   - `npx prisma migrate deploy` nếu có migration mới (chỉ thêm bảng / cột, không xoá dữ liệu);
   - build;
   - khởi động lại bằng pm2;
   - kiểm tra app trả lời.

   Cuối cùng in ra "Cập nhật xong — bản …".
3. Mở app và bấm Ctrl+F5.

Nếu build lỗi, script dừng ngay, app cũ **vẫn chạy**. Muốn xem trước các bước mà không làm gì thì chạy `./capnhat.sh --dry-run`.

## Một lần: đưa bản sửa tay trên VPS về code chung
Trên VPS từng sửa tay docker-compose.yml (cổng DB 5440) và package.json / package-lock.json (Next.js 15.5.29). Hai thay đổi này nay đã có trong code (cổng đọc từ `DB_PORT` trong .env). Chạy 1 lần:
```
cd ~/quanlyduan
mkdir -p ~/backups/vps_files && cp docker-compose.yml package.json package-lock.json ~/backups/vps_files/
grep -q '^DB_PORT=' .env || echo 'DB_PORT=5440' >> .env
git checkout -- docker-compose.yml package.json package-lock.json
./capnhat.sh
```
Script **không** chạy `docker compose`, nên database đang chạy không bị tạo lại. Lưu ý (máy tính / VPS): lần tới tự chạy `docker compose up -d`, Docker sẽ tạo lại container DB theo cổng mới; dữ liệu nằm ở ổ (volume) nên vẫn giữ nguyên.

## Lần đầu tiên (chỉ làm 1 lần)

1. Lấy script về:
   ```
   cd ~/quanlyduan && git pull
   ```
   Nếu báo "Permission denied" khi chạy thì cấp quyền chạy: `chmod +x capnhat.sh`
2. Chạy `./capnhat.sh`. Lần đầu, script tắt app đang chạy tay (nohup) trên cổng 3200 rồi đăng ký app với pm2 dưới tên `quanlyduan`.
3. Kiểm tra lại:
   - `pm2 list` phải có dòng `quanlyduan` ở trạng thái online;
   - `ss -ltnp | grep 3200` chỉ còn 1 tiến trình.
4. Cho app tự bật khi VPS khởi động lại:
   - Chạy `pm2 startup`. Lệnh này in ra **một dòng bắt đầu bằng `sudo …`**: chép nguyên dòng đó, chạy một lần, rồi chạy `pm2 save`.
   - Nếu tài khoản không có quyền sudo, dùng crontab thay thế: chạy `crontab -e`, thêm dòng `@reboot cd ~/quanlyduan && pm2 resurrect`

## Các lệnh hay dùng

- Xem trạng thái: `pm2 list`
- Xem log: `pm2 logs quanlyduan --lines 50`
- Khởi động lại: `pm2 restart quanlyduan`

## Quay lại bản trước (khi bản mới lỗi)

Lấy mã bản trước trong dòng "Bản trước: xxxxxxx" mà script đã in, rồi chạy:
```
git checkout <mã bản trước> && npm run build && pm2 restart quanlyduan
```
Khi đã sửa xong trên GitHub, đưa thư mục về nhánh chính: `git checkout main`, rồi chạy `./capnhat.sh` như thường lệ.

## Khôi phục dữ liệu từ bản sao lưu

⚠ Thao tác này **GHI ĐÈ toàn bộ dữ liệu hiện tại** bằng dữ liệu trong bản sao lưu. Chỉ làm khi thật cần, và nên hỏi người hỗ trợ trước.
```
pm2 stop quanlyduan
docker exec smee_qlda_db psql -U smee smee -c "DROP SCHEMA public CASCADE; CREATE SCHEMA public;"
docker exec -i smee_qlda_db psql -U smee smee < ~/backups/<tên file>.sql
pm2 start quanlyduan
```

## Không được làm

- `docker compose down -v`: xoá luôn ổ dữ liệu database.
- `npx prisma migrate reset` / `prisma db push --force-reset`: xoá dữ liệu.
- Bấm "Làm trắng dữ liệu" trong app khi không định xoá hết.
- Sửa code trực tiếp trên VPS: sửa ở máy tính, push lên GitHub rồi chạy `./capnhat.sh`.
- Đụng vào các app khác trên VPS (các cổng 3000, 3100, 3180, 3210, 7500, …).

## Sự cố: pm2 khởi động lại liên tục, log báo `EADDRINUSE …:3200`

**Nguyên nhân (đã gặp 04–07/12/2026):** bản cũ của capnhat.sh đăng ký pm2 bằng chuỗi `bash -c "npx next start …"`. Khi pm2 khởi động lại, nó chỉ tắt `bash`; tiến trình con `next-server` vẫn sống ("mồ côi") và giữ cổng 3200. pm2 bật bản mới thì bị báo cổng bận, rồi lặp vô hạn hàng trăm nghìn lần, tốn CPU và log.

**Cách chạy mới:** pm2 chạy theo file `ecosystem.config.js`: gọi thẳng `node node_modules/next/dist/bin/next start -p 3200 -H 0.0.0.0`, có giới hạn chống lặp (`min_uptime`, `max_restarts`, `exp_backoff_restart_delay`). `./capnhat.sh` tự làm tất cả các bước dưới đây.

Xử lý tay (chỉ trong user `kiensmee`, cổng 3200):
```
pm2 stop quanlyduan                      # cắt vòng lặp ngay (web vẫn chạy nhờ tiến trình đang giữ cổng)
ss -tlnp 'sport = :3200'                 # xem PID đang giữ cổng
ps -o pid,ppid,user,lstart,cmd -p <PID>  # xem PID đó là gì, PPID là ai
readlink /proc/<PID>/cwd                 # phải là /home/kiensmee/quanlyduan mới được tắt
pm2 delete quanlyduan
kill <PID>                               # đợi ~10 giây; còn thì: kill -9 <PID>
pm2 flush quanlyduan                     # xoá log cũ
cd ~/quanlyduan && git pull && ./capnhat.sh
```
Tuỳ chọn: tự xoay vòng log, không để log phình to: `pm2 install pm2-logrotate`.

Kiểm tra sau khi sửa:
- `pm2 status`: quanlyduan **online**, cột ↺ đứng yên sau 1 phút.
- `ss -tlnp 'sport = :3200'`: đúng 1 tiến trình, PID trùng với `pm2 pid quanlyduan`.
- `pm2 logs quanlyduan --err --lines 20 --nostream`: không còn `EADDRINUSE` mới.
- `curl -I http://127.0.0.1:3200` trả `200`.
