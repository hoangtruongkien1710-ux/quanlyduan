// Cấu hình pm2 cho app trên VPS (dùng bởi capnhat.sh: pm2 start ecosystem.config.js).
// Chạy THẲNG file Next.js bằng node (không bọc qua bash / npx) để pm2 nắm đúng tiến trình,
// tắt / khởi động lại không để sót tiến trình con giữ cổng (lỗi EADDRINUSE lặp vô hạn ngày 04–07/12/2026).
// Đổi cổng bằng biến môi trường PORT khi chạy capnhat.sh (mặc định 3200).
const port = process.env.PORT || '3200';

module.exports = {
  apps: [
    {
      name: 'quanlyduan',
      cwd: __dirname,
      script: 'node_modules/next/dist/bin/next',
      args: `start -p ${port} -H 0.0.0.0`,
      interpreter: 'node',
      exec_mode: 'fork',
      instances: 1,
      env: { NODE_ENV: 'production' },
      // Chống vòng lặp khởi động lại vô hạn:
      min_uptime: '15s', // chạy dưới 15 giây rồi chết = 1 lần "không ổn định"
      max_restarts: 20, // quá 20 lần không ổn định liên tiếp thì pm2 dừng (trạng thái errored), không thử mãi
      exp_backoff_restart_delay: 1000, // chờ tăng dần giữa các lần thử (1s, 1.5s, 2.25s, … tối đa 15s)
      kill_timeout: 10000, // cho app 10 giây tự tắt trước khi bị buộc tắt
      max_memory_restart: '700M',
      time: true, // ghi giờ vào log
    },
  ],
};
