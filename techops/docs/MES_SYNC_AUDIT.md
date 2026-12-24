# Đồng bộ MES và audit đánh giá

## Đã triển khai
- Đồng bộ LOT từ phiếu và báo cáo nhiều LOT. Theo Merge ra LOT nhận. Lưu bản chụp MES trong SQLite sau khi hoàn tất truy vấn.
- Nút đồng bộ và lựa chọn cập nhật mỗi 5 phút khi màn hình đánh giá đang mở. Dữ liệu lỗi không ghi đè bản lưu.
- Danh mục có mã cố định, loại, tên và trạng thái sử dụng. Admin thêm, sửa, ngừng dùng. Sản phẩm và loại đánh giá được đưa vào lựa chọn giao diện.
- Mọi lượt công đoạn trong bản chụp được hiển thị riêng với Input, Output và trạng thái.

## Cấu hình
Máy chủ LAN cần biến môi trường MES_URL trỏ tới endpoint rvsend của IT trước khi khởi động. Chưa kiểm chứng kết nối tới máy chủ IT thực tế.

## Phạm vi và tồn tại
- Đồng bộ tự động hiện chạy khi người dùng bật tùy chọn và giữ màn hình mở. Chưa có lịch chạy nền trên máy chủ.
- Bản chụp MES tách khỏi số liệu nhập tay. Chưa có luồng duyệt thay đổi để cập nhật timeline nghiệp vụ từ MES.
- Danh mục sản phẩm đã quản lý được nhưng hồ sơ đánh giá cũ vẫn liên kết bằng tên và No. Chưa có chuyển đổi liên kết sang product_id.
- Các danh mục công đoạn, thiết bị, phân loại và form factor đã lưu được. Chưa nối hết vào các form và lộ trình sản phẩm.
- Luồng sản phẩm mới cũ vẫn phụ thuộc DOE và nội dung phân loại. Cần chuyển sang hồ sơ có mã sản phẩm và lộ trình riêng.
- Bộ xử lý Cancel đã xử lý TrackInCancel và TrackOutCancel. Chưa có mẫu thực tế xác nhận hủy Split/Merge/Scrap.
- Cần giới hạn kích thước phản hồi MES, khóa chống đồng bộ đồng thời từ nhiều máy và bổ sung nhật ký thay đổi danh mục.
- Không kết luận các PCS của LOT nhỏ nằm trong nhánh Split nào sau khi gộp.

## Kiểm tra
npm run verify đạt sau build. Bao gồm 404 kiểm tra chính, 45 kiểm tra bản dịch/SQLite, 43 kiểm tra Q-EVAL, LAN, backup và LOT regression/property.
Kiểm tra SQLite tạm bổ sung xác nhận tạo/sửa/ngừng dùng danh mục, cấm đổi loại của mã hiện có, đọc cache MES rỗng.
Không kiểm thử trình duyệt theo yêu cầu người dùng.

## Cập nhật theo yêu cầu
Mở chi tiết phiếu sẽ tải bản lưu và kiểm tra MES cho LOT đó. Làm mới khi bản lưu đủ một giờ, hoặc dùng nút làm mới. Khi giữ chi tiết mở, trình duyệt kiểm tra mỗi giờ. Phiếu nhập tay giữ nguyên.
Người có quyền editor được tạo mã sản phẩm mới từ nút + trong form. Admin quản lý sửa và ngừng dùng mã. Chưa tự liên kết mã vừa tạo với phiếu khi lưu form nhập tay.
