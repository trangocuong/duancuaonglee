/**
 * TechOps Production LAN Server (100% Offline)
 * 
 * Chạy hệ thống trên máy chủ mạng LAN nội bộ:
 *  - Lắng nghe trên mọi card mạng (0.0.0.0)
 *  - Tự động nhận diện IP LAN và hiển thị URL truy cập cho các máy trong xưởng
 *  - Kích hoạt SQLite WAL mode (cho phép đọc/ghi đồng thời cực nhanh)
 *  - Đa người dùng (Multi-User Authentication)
 *  - Thành viên mới đăng ký ở chế độ chờ duyệt (Pending), Admin duyệt tại /admin/users
 */

import { createLanServer } from "./src/utils/lan-server.mjs";
import { getLocalLanIps } from "./src/utils/lan-helpers.js";

import fs from "node:fs";
import { dailyBackup } from "./src/utils/backups.mjs";
import { openLocal, lanPath } from "./src/utils/local-db.mjs";
const preview = process.env.TECHOPS_MODE === "preview";
if (!preview && fs.existsSync(lanPath) && fs.statSync(lanPath).size) dailyBackup(lanPath);
const { DB, dbPath, db } = openLocal(preview);
if (!preview) {
  const maintenance = async () => {
    try {
      dailyBackup(dbPath);
      await DB.prepare("DELETE FROM tech_submissions WHERE created_at<datetime('now','-7 days')").run();
      await DB.prepare("DELETE FROM tech_trash WHERE created_at<datetime('now','-30 days')").run();
    } catch (error) { console.error("LAN backup",error); }
  };
  maintenance();
  setInterval(maintenance,3600000).unref();
}
const port = Number((preview ? process.env.PREVIEW_PORT : process.env.PORT) || 8788);
const host = preview ? "127.0.0.1" : process.env.HOST || "0.0.0.0";

if (!db.prepare("SELECT 1 FROM techops_users LIMIT 1").get()) console.log(`Tạo admin trên chính máy chủ tại http://127.0.0.1:${port}/setup`);
const server = createLanServer(DB);

server.listen(port, host, () => {
  if (preview) return console.log(`Preview http://127.0.0.1:${port} (${dbPath})`);
  const lanIps = getLocalLanIps();
  console.log("");
  console.log("==================================================================");
  console.log("   🚀 TECHOPS - MÁY CHỦ MẠNG LAN NỘI BỘ ĐÃ SẴN SÀNG (OFFLINE 100%)");
  console.log("==================================================================");
  console.log(` - Truy cập tại máy chủ:  http://localhost:${port}`);
  if (lanIps.length > 0) {
    lanIps.forEach((iface) => {
      console.log(` - Truy cập qua LAN (${iface.name}): http://${iface.address}:${port}`);
    });
  } else {
    console.log(` - Địa chỉ LAN: http://0.0.0.0:${port}`);
  }
  console.log("------------------------------------------------------------------");
  console.log(" * Chế độ đa người dùng: BẬT");
  console.log(" * Tự động mở khoá IP mạng nội bộ (LAN): BẬT");
  console.log(" * Đăng ký tài khoản mới: CẦN QUẢN TRỊ VIÊN DUYỆT (tại /admin/users)");
  console.log(` * Cơ sở dữ liệu: ${dbPath} (SQLite WAL mode: Hoạt động)`);
  console.log("==================================================================");
  console.log("");
});

