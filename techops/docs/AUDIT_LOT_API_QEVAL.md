# Đối chiếu LOT Tracker và rà soát Q‑EVAL

Đã kiểm tra file XLS, reponse.json và mã nguồn hiện tại. Chưa gọi máy chủ IT, chưa mở trình duyệt. Kết quả dựa trên một LOT. Không đưa dữ liệu sản xuất, tên nhân viên hay địa chỉ dịch vụ vào báo cáo này.

## Khả năng dùng lịch sử từ IT

Phản hồi ngoài có status và msg. msg gồm sáu dòng SQLEXEC_REP có cùng mã yêu cầu. Mỗi dòng chứa một đối tượng JSON. Chỉ trang đầu có COLUMNS với 146 trường. RESULT lần lượt có 100, 100, 100, 100, 100 và 37 dòng. Kiểm tra đủ số trang, mã yêu cầu, STATUS, LOT_ID và độ dài từng dòng trước khi ghép. Khi thiếu trang phải báo dữ liệu chưa đầy đủ. Không ghi đè lịch sử tốt bằng kết quả thiếu.

XLS có 806 dòng sự kiện sau khi bỏ đầu bảng và chân trang. 281 dòng ModifyAttrh so với 12 dòng ModifyAttr trong API. Trong XLS có 250 dòng ASSYINTIME. Không thể quy đổi từng dòng thay đổi thuộc tính từ phản hồi hiện tại.

Đối chiếu có tính số lần lặp theo tên sự kiện, thời gian đến giây từ ô số Excel, bước, số lượng còn lại, số lượng sự kiện, máy, line và mã người thao tác. Chưa tính bình luận, LOT liên quan và nội dung thuộc tính vào khóa so sánh.

| Sự kiện ngoài nhóm thuộc tính | XLS | API | Khớp khóa |
|---|---:|---:|---:|
| TrackIn | 7 | 7 | 7 |
| TrackOut | 7 | 7 | 7 |
| Split | 4 | 4 | 4 |
| Merge | 249 | 249 | 249 |
| Scrap | 4 | 4 | 4 |
| AddComment | 251 | 251 | 249 |
| Nhập kho, xuất hàng và kết thúc | 3 | 3 | 3 |
| Tổng | 525 | 525 | 523 |

| Dữ liệu cần | Trường từ IT | Cách sử dụng |
|---|---|---|
| Mã LOT, sản phẩm | LOT_ID, PROD_ID | Hiện mã gốc. Xác nhận quy tắc ánh xạ Part No. và model |
| Thời điểm, bước, máy, line | EVENT_TMSTP, STEP_SEQ, EQP_ID, CUR_LINE_ID | Lưu thời gian gốc và giữ các lần lặp cùng công đoạn |
| Hai cột QTY | CHIP_QTY, EVENT_CHIP_QTY | Tách lượng tại sự kiện và lượng thay đổi. Không lấy QTY dòng đầu làm số lượng phiếu |
| Mã lỗi | EVENT_COMMENT_VALS | Đối chiếu được bốn mã lỗi. Thiếu diễn giải đầy đủ như XLS |
| LOT đối ứng | Chưa đủ | Chỉ tìm thấy 1 trong 4 mã Split và 0 trong 249 mã Merge dưới dạng giá trị trường nguyên vẹn. Cần liên kết sự kiện từ IT |

Hai sự kiện cuối cùng đồng thời nhưng khác trạng thái. Cần xác nhận thứ tự nghiệp vụ khi trùng EVENT_TMSTP, xem EVENT_SEQ có được dùng để phân xử không. Không xác định trạng thái bằng dòng đầu. Các bước M050, M055, M060 và M070 không có trong danh sách mặc định của phiếu thủ công. Cần giữ bước chưa ánh xạ trong bản xem trước.

### Tích hợp đề xuất

- Dùng chung một bộ chuyển đổi ở server cho LOT Tracker và Q‑EVAL. Máy trạm chỉ gửi mã LOT. Máy chủ giữ cấu hình và mẫu yêu cầu IT cố định, kiểm tra quyền, giới hạn số LOT, thời gian chờ và kích thước phản hồi. Không cung cấp ô nhập SQL tùy ý.
- Ưu tiên dịch vụ chỉ đọc do IT quản lý nhận mã LOT. Nếu dùng giao thức trong ảnh, xác nhận chính xác tên REPLAYSUBJECT, cơ chế xác thực, quy tắc truyền tham số, phân trang và giới hạn lưu nội bộ.
- Cho xem trước, đánh dấu giá trị còn thiếu và các trường khác dữ liệu đã lưu. Chỉ ghi khi người dùng xác nhận. Không thay đổi kết quả đánh giá, trạng thái duyệt hoặc ghi đè thông tin nhập tay một cách tự động.
- Tra cứu qua LAN là tùy chọn. Giữ luồng XLS khi ngắt mạng, lúc thiếu dữ liệu truy vết và trên phiên bản HTML độc lập. Khi dùng dữ liệu lưu tạm phải ghi thời điểm đồng bộ.

## Audit giao diện và nghiệp vụ

Các dòng tham chiếu dưới đây thuộc evaluation/app/page.tsx tại thời điểm rà soát.

| Ưu tiên | Phát hiện | Đề xuất |
|---|---|---|
| P1 | Dòng 768–793 tạo rows gồm kind và item. Dòng 1411–1436 xuất x.lotNo, x.product trực tiếp, có thể xuất undefined. Nút báo cáo dùng cùng hàm, phụ thuộc bộ lọc danh sách | Chuẩn hóa hai loại bản ghi trước khi xuất. Tách phạm vi báo cáo khỏi danh sách. Kiểm thử nội dung từng ô |
| P1 | Dashboard dùng data, danh sách trộn data và massReports, báo cáo thống kê dùng data và danh mục loại cố định. Một dòng báo cáo có thể chứa nhiều LOT | Ghi rõ đơn vị là phiếu, LOT hay sản phẩm. Tách số lượng theo nguồn. Đếm LOT duy nhất bằng quy tắc thống nhất |
| P1 | Dòng 1914–1920 gom mọi phiếu thiếu No. vào cùng nhóm. Dòng 2020–2040 chỉ hiện nhóm có DOE và dùng chữ tự do để nhận diện sản phẩm mới | Dùng mã sản phẩm và mã luồng đánh giá riêng. Không gộp khi thiếu khóa. Có nút tạo sản phẩm và liên kết nhiều LOT |
| P1 | Ma trận và tiến độ sản phẩm mới thiếu 5K dù màn tạo báo cáo hỗ trợ 5K. Dòng 1087–1101 có thể giữ thông tin model cũ khi đổi sang Part No. không khớp | Dùng chung danh mục và lộ trình. Khi đổi mã, xóa giá trị tự điền cũ hoặc báo xung đột với nhập tay |
| P2 | Dòng 780–792, 2179–2195, 2266–2292 áp dụng cả tab loại và bộ lọc loại. Nút tìm kiếm chỉ đặt lại trang. Lọc ngày dùng hạn hoàn thành cho phiếu và ngày cập nhật cho báo cáo lô | Một bộ lọc loại, lựa chọn phụ thuộc dữ liệu còn lại. Hiển thị rõ trường ngày. Loại bỏ nút không có chức năng tìm thực sự |
| P2 | Dòng 2556–2568 cho nhập ở Tổng quan và Danh sách. Dòng 2284 có thêm một lối tạo trong báo cáo lô. Chọn tab rồi mở form vẫn mặc định DOE | Đặt một nút tạo ở Danh sách, điền theo ngữ cảnh. Tổng quan chỉ có tìm và điều hướng |
| P2 | Dòng 144–197, 762–767, 2255–2264 và lib/part-number-map.ts cho thấy danh mục cố định và động đang dùng lẫn nhau | Cho admin quản lý loại, phân loại, lộ trình, máy theo bước, lane, model, form factor và ánh xạ Part No. Giữ mã ổn định và bản dịch ba ngôn ngữ |

## Điều hướng đề xuất

1. Tổng quan hiển thị tiến độ, trễ hạn, LOT cần xử lý. Bấm số liệu mở danh sách đã lọc.
2. Danh sách đánh giá là nơi tạo và cập nhật. Một nút tạo dẫn tới tra LOT, nhập từ file hoặc nhập tay. Báo cáo nhiều LOT có chế độ riêng trong cùng luồng.
3. Sản phẩm mới quản lý hồ sơ sản phẩm và các đợt DOE, PFQ, PRQ, FQ, chạy lô. Khi tạo từ đây, mở cùng form với sản phẩm được chọn sẵn.
4. Báo cáo dùng để tổng hợp, so sánh, xuất theo kỳ. Lịch sử nằm trong chi tiết từng hồ sơ. Nhật ký toàn hệ thống dành cho admin.

## Tiêu chí trước khi thay file

Đối chiếu thêm LOT SSD, Module, LOT chưa hoàn tất, tách/gộp, chạy lại và hủy sự kiện. Kiểm tra phản hồi thiếu trang, trùng trang, thời gian trùng, nhiều LOT, mã sản phẩm không có trong danh mục, nhập lặp và mất kết nối. Chỉ thay luồng XLS cho chức năng đã chứng minh đủ dữ liệu.
