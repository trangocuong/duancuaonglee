# Bàn giao TechOps

TechOps chạy offline trên SQLite với Node.js 22 trở lên. Mã nguồn chính nằm trong `techops/`.

## Vận hành

- Chạy nền bằng `chay-ngam-lan.vbs`.
- Dừng bằng `tat-server.bat` trong cùng thư mục.
- Bộ chạy theo dõi mã JavaScript và SQL, khởi động lại khi server thoát.
- Sao lưu DB trước khi nâng cấp. Bản phát hành và DB vận hành được quản lý riêng.

## Đánh giá

- Danh sách đánh giá là nơi nhập thủ công, Excel và báo cáo nhiều LOT.
- Trang sản phẩm mới tổng hợp phiếu theo No. và phân loại.
- Cài đặt đánh giá quản lý danh mục cho biểu mẫu.
- Khi mở chi tiết, MES kiểm tra dữ liệu của LOT hoặc cả báo cáo. Có nút làm mới và chu kỳ một giờ khi màn hình mở.
- MES cần endpoint IT qua biến môi trường MES_URL. Kết nối thực tế cần được xác nhận trên máy vận hành.

## Phát triển và kiểm tra

Trong thư mục techops chạy `node evaluation/build.mjs` sau khi sửa Q-EVAL, sau đó `npm run verify`. Kiểm tra dùng SQLite tạm và dữ liệu giả lập. Người vận hành tự kiểm tra giao diện.

Đóng gói bằng `node scripts/package-offline.mjs`. ZIP tạo tại `outputs/TechOps-LAN.zip`. Tài khoản và DB phát hành được chuẩn bị riêng trên máy triển khai.

Xem thêm `techops/docs/MES_SYNC_AUDIT.md` để biết giới hạn hiện tại.

# 📘 HƯỚNG DẪN BÀN GIAO & PHÁT TRIỂN TIẾP — DỰ ÁN TECHOPS WORK MANAGER

> **Dành cho:** Kỹ sư tiếp nhận dự án để mang về nhà hoặc máy khác tiếp tục phát triển.  
> **Repository:** `https://github.com/trangocuong/duancuaonglee.git`  
> **Phiên bản:** Web 1.7.7 / LOT Tracker 1.2.9  
> Vận hành trong LAN dùng SQLite. Xem [hướng dẫn chạy offline](techops/README.md) và [báo cáo audit](techops/docs/AUDIT_TAI_KHOAN_UI_UX.md).

## 1. Cài đặt

Giải nén TechOps-LAN.zip trên máy có Node.js 24 và chạy `node server.mjs`. Máy chạy ứng dụng không cần cài gói mạng. Bản cho lập trình viên dùng thư mục techops với đầy đủ thư viện phát triển cục bộ. Đóng gói bằng `node scripts/package-offline.mjs`.

## 2. Tài khoản

Tạo admin trên máy chủ tại http://127.0.0.1:8788/setup nếu DB mới. Khi nâng cấp, sao lưu và đặt DB_PATH trỏ tới DB cũ. Không chia sẻ mật khẩu trong tài liệu.

## 3. 🧪 KIỂM THỬ HỆ THỐNG (TEST SUITE)

```bash
cd techops

# 1. Chạy toàn bộ 371 bài test hệ thống web chính (đã chuyển vào tests/):
pnpm test
# hoặc: node tests/test.mjs
# Kỳ vọng: 371 passed, 0 failed

# 2. Bộ 43 bài test phân hệ đánh giá Q-EVAL:
node evaluation/test.mjs
# Kỳ vọng: 43 passed, 0 failed

# 3. Bộ 28 bài test thuật toán phả hệ LOT:
node lot-tracker/trace/test/test-regression.cjs
# Kỳ vọng: test-regression: 28/28 통과 (PASS)
```

---

## 4. 🗂️ CẤU TRÚC THƯ MỤC CHUẨN MỰC (CLEAN ARCHITECTURE)

Thư mục gốc `techops/` giờ đây hoàn toàn sạch sẽ, không còn file trùng lặp hay test nằm rải rác:

```
techops/
├── worker.js                          ← Entry point Router siêu gọn (269 dòng, điều hướng HTTP)
├── preview.mjs                        ← Dev server dùng SQLite trong bộ nhớ theo mặc định
├── schema.sql                         ← Schema CSDL Auth & Báo cáo ngày
├── demo-seed.sql                      ← Dữ liệu mẫu ban đầu
├── lot-info-migration.sql             ← Script CSDL lịch sử (giữ lại theo yêu cầu test)
├── status-code-migration.sql          ← Script CSDL lịch sử (giữ lại theo yêu cầu test)
├── package.json                       ← Scripts npm chuẩn ("test": "node tests/test.mjs")
│
├── tests/                             ← [QUY HOẠCH MỚI] GOM TOÀN BỘ FILE TEST
│   ├── test.mjs                       ← 371 test case hệ thống web
│   ├── test-user-management.mjs       ← Test phân quyền & quản trị tài khoản
│   ├── test-translation.mjs           ← Test engine dịch Workers AI
│   └── test-lot-steps.mjs             ← Test giải thuật phân tích bước LOT
│
├── src/                               ← [100% SOURCE CODE THỰC THI ỨNG DỤNG]
│   ├── routes/                        ← Các Controller điều hướng
│   │   ├── auth.js, users.js, daily-reports.js, daily-items.js, daily-fields.js, master.js, tasks.js, evaluation.js
│   ├── modules/                       ← Các Services & thuật toán lõi
│   │   ├── lot/
│   │   │   ├── lot-info.js            ← Form nhập LOT + API /api/lot-info
│   │   │   ├── lot-tracker.js         ← Giao diện web LOT Tracker (/lot-tracker)
│   │   │   └── lot-step-report.js     ← Engine phân tích bước LOT
│   │   ├── daily/
│   │   │   ├── daily-helpers.js       ← Ghép giá trị động, kiểm tra chú ý, match P/N SSD/MDL
│   │   │   └── daily-field-csv.js     ← Parser CSV cấu hình trường
│   │   └── translation/
│   │       └── translation-service.js ← Engine dịch Workers AI, Cache SQLite
│   ├── config/
│   │   └── daily-config.js            ← Cấu hình cây phân loại báo cáo ngày
│   ├── i18n/                          ← Từ điển đa ngôn ngữ theo màn hình (auth, daily, lot, master, nav, common, index)
│   ├── views/                         ← layout.js (Khung HTML, full CSS)
│   └── utils/                         ← helpers.js (PBKDF2 hash, cookies, tokens)
│
├── evaluation/                        ← Sub-project Q-EVAL (React + TypeScript)
└── lot-tracker/                       ← Sub-project giải thuật truy vết phả hệ LOT
```
