# Bàn giao TechOps LAN · 25/12/2026

Mốc mã nguồn đã kiểm tra trên nhánh `main` là `1946533`. Phiên bản trong package vẫn là 1.7.7. Khi đối chiếu máy cài đặt, dùng mã commit. Đây là bản đã chạy thử với dữ liệu giả lập. Chưa triển khai trên dữ liệu nhà máy.

**Việc cần xử lý trước khi dùng dữ liệu thật** là kiểm tra lỗi thùng rác ở mục 5, sao lưu DB và xác nhận cách phân loại dữ liệu đánh giá cũ. Không xóa dữ liệu để xử lý trường hợp danh sách trống.

## 1. Nghiệp vụ đánh giá

Giữ menu hiện có. Sản phẩm mới có màn hình tiến độ riêng. Đánh giá line mới, chuyển line, chuyển máy và đánh giá sản lượng có thể đăng ký độc lập. Không áp đặt một quy trình duyệt chung.

| Tình huống | Cách khai báo |
| --- | --- |
| Sản phẩm mới | Chọn NEW PRODUCT. Dùng cùng mã liên kết cho các đợt liên quan, ví dụ NPI-A-01. Mỗi đợt có thể có No. riêng. Thêm các cặp line và máy theo thực tế. |
| Line mới hoặc chuyển line | Chọn NEW LINE hoặc LINE MOVE. Thêm từng cặp line và máy. Một line được lặp lại với nhiều máy. |
| Chuyển máy | Chọn EQUIPMENT MOVE, nhập máy liên quan. Nếu chỉ đánh giá thiết bị, có thể bỏ trống sản phẩm trong form thường khi đã khai báo đối tượng. |
| Sản lượng | Mở báo cáo 1K, 2K, 3K, 5K hoặc 10K. Chọn cùng mã liên kết nếu thuộc một đợt sản phẩm mới. |

**Mã liên kết** do người dùng chọn hoặc nhập. Trước khi lưu, kiểm tra các đánh giá liên quan được gợi ý. Cùng mã trong một bộ phận có thể gom nhiều No. Không tái sử dụng mã cho hai dự án khác nhau. Bỏ trống trong form mới để giữ độc lập. Dữ liệu lịch sử có `link_key` là NULL vẫn dùng liên kết sản phẩm cũ hoặc No. khi hiển thị. Các dòng trong màn hình sản phẩm mới còn được tách theo sản phẩm, Form Factor và Density. Các cột DOE, PFQ, PRQ, FQ và sản lượng thể hiện tiến độ, không bắt buộc hoàn thành tuần tự.

## 2. Nhập và xem LOT

1. Vào **Danh sách đánh giá** (`/tasks?section=list`) trên máy chủ TechOps. Nhập một LOT hoặc dán nhiều LOT phân cách bằng dấu phẩy, khoảng trắng hoặc xuống dòng. Với Excel dùng các cột Part No., LOT, Qty phân cách bằng tab. Có thể bỏ cột Qty khi lấy từ MES.
2. Mỗi lần nhập tối đa 50 LOT. **Thêm** dùng dữ liệu nhập tay. **Lấy MES** tra cứu rồi điền dữ liệu để kiểm tra. Xác nhận Part No. và số lượng trước khi lưu. Không suy ra số lượng ban đầu nếu MES thiếu dữ liệu.
3. Đăng ký hàng loạt ở form thường tạo một bản ghi cho từng LOT. Nếu trùng LOT khi tạo mới, giao dịch LAN hoàn tác cả lô nhập. Cập nhật công đoạn riêng sau đó. Trong một bộ phận, bảng đánh giá thường vẫn giới hạn một bản ghi cho mỗi LOT. Báo cáo sản lượng lưu nhiều LOT trong cùng báo cáo, tối đa 500 LOT. Dán thêm giữ các dòng đã nhập.
4. Bấm dòng đánh giá, No. hoặc số LOT để xem. Báo cáo nhiều LOT có bảng công đoạn, trạng thái, số lượng, thời điểm đồng bộ và lịch sử nếu có. **Update** dành cho người được sửa. Không cần quyền sửa để xem tiến độ.
5. Khi mở, giao diện đọc bản lưu rồi yêu cầu đồng bộ nếu có MES. Server dùng lại bản lưu dưới một giờ. Có thể làm mới thủ công. Khi mất kết nối, kiểm tra thời điểm đồng bộ. Dữ liệu đã lưu có thể cũ. Máy demo không cấu hình MES.

## 3. Tài khoản và danh mục

- Tài khoản Module hoặc MDL vào MDL. SSD vào SSD. Tài khoản chưa phân bộ phận dùng vùng cũ. Admin đổi vùng bằng bộ chọn ở đầu nội dung. Lựa chọn được giữ trong phiên của tab. Kiểm tra vùng trước khi nhập hoặc cấu hình.
- Cài đặt đánh giá ở cuối menu Đánh giá, chỉ admin thấy. Có bảy nhóm gồm sản phẩm, phân loại, loại đánh giá, công đoạn, thiết bị, Form Factor và ASSY Lane. Khai báo line trước rồi nối thiết bị với line. Máy chưa gắn line có thể được gợi ý chung. Một số lựa chọn mặc định vẫn có sẵn trong mã.
- Cấp quyền xem hoặc sửa tại quản lý tài khoản. Kiểm tra cả bộ phận và quyền Q-Eval. Phân quyền tài khoản dùng chung, danh mục và dữ liệu đánh giá theo vùng.
- Nâng cấp tạo bảng `mdl_qeval_*` và `ssd_qeval_*` trong cùng SQLite. Bảng `qeval_*` cũ vẫn ở vùng chưa phân bộ phận. **Không tự chuyển dữ liệu cũ.** Nếu tài khoản MDL hoặc SSD thấy trống, admin xem vùng cũ và kiểm tra DB_PATH trước. Chưa có công cụ tự phân loại hoặc di chuyển dữ liệu giữa vùng.

## 4. Chạy và bàn giao máy chủ

Tất cả lệnh bên dưới chạy từ thư mục `techops`. Khuyến nghị Node.js 24 LTS. Bản clone cần cài phụ thuộc. Bản ZIP LAN đã kèm thư viện chạy.

```powershell
pnpm install --frozen-lockfile
node evaluation/build.mjs
node scripts/package-offline.mjs
```

- Xem thử riêng trên máy bằng `node preview.mjs`. Mặc định chỉ nghe localhost và dùng SQLite trong bộ nhớ nếu không đặt PREVIEW_DB.
- Xem thử qua LAN bằng `node server.mjs` với DB_PATH tuyệt đối trỏ đến file thử riêng. Đặt PORT nếu cần. Máy thử trong phiên bàn giao dùng cổng 8788. Không đưa DB thử, thông tin đăng nhập hoặc URL MES nội bộ vào Git.
- Cài mới tạo admin tại http://127.0.0.1:8788/setup ngay trên máy chủ. Trước bước này địa chỉ LAN trả 403. Sau đó truy cập bằng IP LAN và cổng máy chủ in ra. Chỉ chạy HTTP trong mạng nội bộ tin cậy.
- Bản vận hành có thể dùng `start-lan.bat` và `tat-server.bat`. Launcher tự khởi động lại khi server con thoát. Nếu chạy trực tiếp bằng Node, dừng trong phiên chạy Node. Không chạy hai server trên cùng DB.
- Cấu hình MES_URL trong môi trường máy chủ được phép truy cập MES. Khởi động lại sau khi thay đổi. Không cần MES để xem dữ liệu lưu hoặc nhập tay.
- Nâng cấp theo [README LAN](README.md). Dừng server, kiểm tra DB_PATH, chạy `node scripts/backup-db.mjs`, giữ thêm bản sao ngoài máy và thử khôi phục ra file mới. Nếu nâng cấp mà thấy trang tạo admin, dừng và kiểm tra đường dẫn. Khi quay lui, dùng mã cũ với bản DB sao lưu tương ứng. Đối soát mọi thay đổi phát sinh sau thời điểm sao lưu.

## 5. Kiểm thử và việc còn mở

Ngày 25/12/2026, Windows, Node 26.14.0, chạy riêng 12 lệnh trong `package.json → verify`. **11 đạt, 1 lỗi.** Chạy `pnpm verify` theo chuỗi sẽ dừng ở lỗi đầu tiên.

| Kiểm tra | Kết quả |
| --- | --- |
| Cú pháp server và worker | Đạt cả hai |
| Core | 404/404 |
| Q-Eval | 43/43 và bộ entry-test đạt, gồm MES giả lập, phân vùng, liên kết, nhập lô và hoàn tác |
| LAN và backup toàn DB | Đạt với 24 client và thử khôi phục offline |
| LOT Tracker | Build, RUNID, trace 28/28 và property 400 kịch bản đạt |
| tests/local-i18n.mjs dòng 216 | Lỗi HTTP 409 thay vì 302 khi admin khôi phục báo cáo từ thùng rác |

Lỗi thùng rác đã có tại `8393ed1`. Xem [báo cáo chẩn đoán](../AUDIT_8393ed1.md). Chưa áp dụng bản sửa. Tránh xóa báo cáo thật. Khôi phục toàn bộ file DB và khôi phục từng báo cáo là hai luồng riêng.

Đã build Q-Eval và tạo ZIP thử. Đã kiểm tra HTTP LAN, HTML và SQLite tạm. Chưa xác nhận giao diện trên trình duyệt, dữ liệu sản xuất, MES công ty hoặc cài đặt ZIP trên máy khác. Không coi dữ liệu demo là kết quả MES.

### Kiểm tra tại xưởng

- Đăng nhập tài khoản MDL, SSD và admin. Đối chiếu danh mục từng vùng và quyền xem, sửa.
- Mở LOT đơn, báo cáo nhiều LOT và màn hình sản phẩm mới. Kiểm tra mã liên kết, line, máy và hiển thị ba ngôn ngữ.
- Đối chiếu một LOT mẫu được phép với LOT Tracker và MES thật. Kiểm tra khi mất mạng, thời điểm cập nhật và nút làm mới.
- Kiểm tra bản sao DB cũ trên môi trường thử trước khi nâng cấp. Xác nhận phương án chuyển vùng với người phụ trách dữ liệu.
