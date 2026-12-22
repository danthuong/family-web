// Chạy nhiều tiến trình Next.js trong một container (biến FRONTEND_WORKERS), chia kết nối lần lượt.
// Vì sao không dùng nhiều container: khi đo với proxy viết bằng Go (cloudflared cũng viết bằng Go),
// tên "frontend" luôn được phân giải về cùng một địa chỉ, các container còn lại không có khách nào.
/* eslint-disable @typescript-eslint/no-require-imports -- file CommonJS, chạy thẳng bằng node */
const cluster = require("node:cluster");

const count = Math.max(1, Math.min(32, Number.parseInt(process.env.FRONTEND_WORKERS ?? "1", 10) || 1));

if (count === 1 || cluster.isWorker) {
  require("./server.js");
} else {
  let stopping = false;
  for (let i = 0; i < count; i++) cluster.fork();

  cluster.on("exit", (worker, code, signal) => {
    if (stopping) {
      if (Object.keys(cluster.workers).length === 0) process.exit(0);
      return;
    }
    console.error(`Tiến trình ${worker.process.pid} dừng (${signal ?? code}), khởi động lại sau 1 giây.`);
    setTimeout(() => !stopping && cluster.fork(), 1000);
  });

  for (const sig of ["SIGTERM", "SIGINT"]) {
    process.on(sig, () => {
      stopping = true;
      const workers = Object.values(cluster.workers);
      if (workers.length === 0) process.exit(0);
      for (const w of workers) w.process.kill("SIGTERM");
    });
  }
}
