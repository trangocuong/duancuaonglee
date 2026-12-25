# Tiếp nhận mã nguồn TechOps

Đọc [bàn giao vận hành](techops/BAN_GIAO_HE_THONG.md) trước khi thay đổi nghiệp vụ.

## Bản đồ mã nguồn

Đường dẫn dưới đây tính từ `techops/`.

| Khu vực | File chính | Điểm cần giữ |
| --- | --- | --- |
| LAN và phiên đăng nhập | server.mjs, src/utils/lan-server.mjs, src/routes/auth.js | Thiết lập đầu tiên chỉ từ localhost. Chạy preview riêng DB. |
| SQLite | src/utils/local-db.mjs, src/utils/audit.mjs, evaluation/schema.sql | Mở DB cũ phải kiểm tra migration. Không khởi tạo lại DB để sửa dữ liệu. |
| Phân vùng Q-Eval | worker.js, src/modules/evaluation-scope.js, evaluation/client.tsx | Chỉ admin được chọn vùng bằng X-Eval-Part. Server xác định vùng thành viên theo tài khoản. Tách cả truy vấn MES, catalog và nhật ký. |
| Giao diện | src/views/layout.js, src/i18n/nav.js, src/routes/evaluation.js, evaluation/app/page.tsx | Sidebar ngoài điều khiển iframe. Kiểm tra cả menu và danh sách section, giữ cài đặt cuối menu admin. |
| Phiếu và dự án | evaluation/app/components/Sheet.tsx, ProductBoard.tsx, src/modules/evaluation-number.js | No. theo loại và ngày UTC+7. Dùng ID dự án để liên kết các phiếu. |
| Đồng bộ Daily | src/modules/evaluation-work.js, src/routes/daily-items.js | Giữ giao dịch cho Issue hai chiều, lịch sử ngày và trạng thái khi đóng phiếu. |
| Lượt chạy | src/modules/lot/lot-visit.js, evaluation/app/lib/visits.ts | Kiểm tra hủy, vào lại, Merge nhận M033 và Scrap Router riêng. |
| Nhập liệu và liên kết | evaluation/app/components/Entry.tsx, evaluation/app/lib/links.ts, evaluation/app/api/manual, evaluation/app/api/mass-reports | Phân biệt NULL lịch sử với mã trống độc lập. Giữ cặp line và máy. |
| Giao dịch | evaluation/server.ts, evaluation/db, worker.js | manual-batch chạy trong atomicResponse của LAN. Không gọi riêng handler để ghi hàng loạt ngoài giao dịch. |
| Danh mục | evaluation/app/components/CatalogSettings.tsx, evaluation/app/api/catalog | Mã duy nhất trong vùng, thiết bị gắn line, giữ các bản ghi lịch sử. |
| Tiến độ | evaluation/app/components/LotProgress.tsx, src/routes/evaluation-mes.js, src/modules/lot/mes.js | Xem riêng với Update. Ưu tiên bản lưu khi mất kết nối, hiển thị thời điểm đồng bộ, tránh gán nhầm LOT. |
| Daily | src/routes/daily-items.js, daily-reports.js, daily-fields.js, operations.js trong cùng thư mục | Lịch sử lỗi khôi phục ở [audit](AUDIT_8393ed1.md). Kiểm thử cả snapshot cũ và mới khi sửa. |

## Quy trình phát triển

Từ thư mục techops, dùng dữ liệu tổng hợp và bỏ PREVIEW_DB khi chạy test. Đọc quy tắc thư mục liên quan, đặc biệt [LOT Tracker](techops/lot-tracker/AGENTS.md). Không suy đoán RUNID, không dùng log nhà máy làm fixture Git.

```powershell
pnpm install --frozen-lockfile
node evaluation/build.mjs
node evaluation/test.mjs
node evaluation/entry-test.mjs
pnpm verify
```

Khi thay đổi Q-Eval, commit cả mã nguồn và hai bundle trong evaluation/generated. Không sửa tay bundle. Lệnh verify dùng toán tử &&. Nếu một bước lỗi, chạy riêng các bước còn lại trong package.json và ghi nhận đúng kết quả. Kiểm tra lại gói offline bằng `node scripts/package-offline.mjs` sau khi build.

## Ưu tiên tiếp theo

1. Kiểm tra lại khôi phục báo cáo Daily trên Node 26.14.0. Bộ kiểm thử đạt trên Node 24.19.0. Thử đọc snapshot chứa mảng JSON và snapshot chứa chuỗi JSON. Xác minh cả trường động, khóa ngoại, rollback và quyền.
2. Thử MES thật trên máy được phép. Đối chiếu trạng thái, thời gian, số lượng, LOT tách và gộp. Xác nhận cách xử lý khi một LOT trong danh sách không có dữ liệu.
3. Lập phương án chuyển bộ phận cho dữ liệu cũ trên bản sao. Giữ quan hệ giữa đánh giá, timeline, báo cáo sản lượng, danh mục và nhật ký. Kiểm thử thay đổi schema trên cả ba vùng. Không tự động gán dựa vào tên sản phẩm.
4. Nếu cần nhiều đánh giá thường cho cùng LOT trong một vùng, rà lại ràng buộc unique, nhập Excel, đồng bộ và luồng sửa trước khi thay đổi schema.
