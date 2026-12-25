# Bàn giao TechOps LAN

Dùng `git rev-parse --short HEAD` trong bản clone để xác định phiên bản. Máy chủ chạy Node.js 24 và SQLite cục bộ. MES là kết nối tùy chọn.

## 1. Tạo và theo dõi phiếu

1. Mở **Đánh giá → Danh sách đánh giá** để tạo một phiếu cho một hoặc nhiều LOT. Nhập tay, dán nhiều dòng hoặc xem trước Excel rồi kiểm tra danh sách trước khi lưu. Với file SeeLot, đối chiếu LOT gốc nếu tên file là mã ngẫu nhiên.
2. No. tự sinh theo loại và ngày tạo (UTC+7). Ví dụ ngày 25/12/2026 có DOE-261225, DOE-261225-02 trong cùng bộ phận. Mỗi phiếu có No. riêng.
3. Với sản phẩm mới, tạo dự án ngay trong form rồi chọn lại dự án đó ở các phiếu sau. Kiểm tra Product, Form Factor và Density. Màn Sản phẩm mới tổng hợp theo dự án và biến thể, hiển thị tiến độ DOE → PFQ → PRQ → FQ, thống kê và chi tiết LOT. Chọn mức số lượng theo yêu cầu, không cần chạy lần lượt từng mức.
4. Theo dõi M050 và M055. Khi tất cả LOT qua M055, kiểm tra lỗi và Yield, gửi báo cáo bên ngoài rồi người phụ trách hoặc admin bấm **Hoàn thành**. Không cần duyệt. PASS/FAIL là kết quả đánh giá riêng.

## 2. MES và công việc hằng ngày

- Mở phiếu để xem bản lưu. Nếu dữ liệu đã cũ, màn hình yêu cầu đồng bộ MES cho cả danh sách. Có thể cập nhật thủ công. Chu kỳ tự làm mới là một giờ khi đang xem, máy chủ không quét mọi phiếu khi đóng màn hình.
- Kiểm tra từng lượt TrackIn/TrackOut, đặc biệt khi hủy hoặc vào lại. Giờ SMT lấy ở M010/M015. Output SMT lấy số lũy kế lần Merge nhận cuối tại M033 trước khi chạy Router. Nếu thiếu Merge, dùng số liệu SMT có sẵn. Khi đang gộp, số liệu có thể chưa đủ. Router giữ riêng thời gian và Scrap M033. Xem công thức trong [README LAN](README.md).
- Phiếu mới của MDL/SSD tạo công việc theo người phụ trách và tiếp tục qua ngày. Báo Issue, Hold, ghi biện pháp hoặc tiếp tục từ một trong hai bên. Mở lại bên kia để xem thay đổi. Scrap sản phẩm không tạo Issue. Đóng phiếu hoàn thành công việc của mọi ngày liên kết và giữ lịch sử sự cố.
- Dữ liệu cũ không tự chuyển thành phiếu mới hoặc tự gán người phụ trách.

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
- Bộ lọc LAN chấp nhận thêm 107.11.0.0/16 của nhà máy qua các VLAN. Chỉ triển khai trên mạng tin cậy. Chạy ẩn bằng `chay-ngam-lan.vbs`.
- Bản vận hành có thể dùng `start-lan.bat` và `tat-server.bat`. Launcher tự khởi động lại khi server con thoát. Nếu chạy trực tiếp bằng Node, dừng trong phiên chạy Node. Không chạy hai server trên cùng DB.
- Cấu hình MES_URL trong môi trường máy chủ được phép truy cập MES. Khởi động lại sau khi thay đổi. Không cần MES để xem dữ liệu lưu hoặc nhập tay.
- Nâng cấp theo [README LAN](README.md). Dừng server, kiểm tra DB_PATH, chạy `node scripts/backup-db.mjs`, giữ thêm bản sao ngoài máy và thử khôi phục ra file mới. Nếu nâng cấp mà thấy trang tạo admin, dừng và kiểm tra đường dẫn. Khi quay lui, dùng mã cũ với bản DB sao lưu tương ứng. Đối soát mọi thay đổi phát sinh sau thời điểm sao lưu.

## 5. Kiểm thử và việc còn mở

Đã chạy `node evaluation/build.mjs` và `npm run verify` trên Windows với Node 24.19.0, SQLite thử và MES giả lập. Kiểm thử khôi phục báo cáo Daily đạt trên môi trường này. Bản trước ghi nhận HTTP 409 trên Node 26.14.0, chưa xác minh lại trên phiên bản đó.

Trước khi dùng dữ liệu thật, thử trên bản sao DB và máy trạm khác VLAN. Kiểm tra ba ngôn ngữ và quyền MDL/SSD, tạo hai phiếu cùng ngày cho cùng dự án, đối chiếu LOT gộp M033 và lượt hủy với MES thật. Báo Issue từ cả hai bên rồi đóng phiếu thử và kiểm tra các ngày liên kết. Chưa kiểm thử trình duyệt, MES nhà máy hoặc triển khai ZIP trên máy khác.
