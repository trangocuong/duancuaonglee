# Audit TechOps — dữ liệu, tài khoản và UI/UX

## Kết quả rà soát bản LAN ngoại tuyến

Phạm vi gồm máy chủ Node.js, SQLite, báo cáo ngày, quản trị tài khoản, Q‑EVAL, Master, LOT tích hợp và các kiểm tra mã của LOT Tracker độc lập. Không mở trình duyệt. Thư mục archive, bản ZIP cũ và trình cài đặt hệ thống không thuộc bản chạy.

| Phát hiện | Kết quả |
|---|---|
| Cấu hình và hướng dẫn cũ trỏ tới dịch vụ đám mây | Máy chủ dùng SQLite tại chỗ, Q‑EVAL dùng trình điều khiển SQLite qua hàm nội bộ. Đã đóng gói các tài nguyên chạy tại chỗ. |
| Admin mặc định khi khởi tạo máy chủ | DB mới trống chỉ cho thiết lập từ máy chủ. Có chặn thao tác làm mất admin cuối cùng. DB cũ giữ nguyên tài khoản. |
| Đổi mật khẩu nhưng còn phiên cũ | Thu hồi các phiên khác và liên kết đặt lại. Không lưu mật khẩu hoặc mã phiên trong lịch sử. |
| Nhật ký chỉ ghi đường dẫn | Trigger SQLite ghi trước và sau từng hàng trong giao dịch. Áp dụng khi ghi qua ứng dụng ở các bảng nghiệp vụ liệt kê trong src/utils/audit.mjs. Không bao gồm thao tác trực tiếp ngoài ứng dụng. |
| Lỗi giữa chừng khi lưu Q‑EVAL | Giao dịch bao trọn yêu cầu ghi. Đã thử lỗi lúc ghi log và kiểm tra cả đánh giá lẫn lịch sử của giao dịch lỗi được hoàn tác. |
| Thông báo duyệt chậm | SSE trong LAN cập nhật số yêu cầu chờ khi thay đổi. Sự kiện không gửi nội dung công việc. Thông báo chỉ xuất hiện trong trang đang mở. |

Bản sao SQLite có kết quả integrity_check = ok, 0 lỗi khóa ngoại và 4 bảng Q‑EVAL. Kiểm tra npm run verify thành công gồm 403 ca chính, 43 ca Q‑EVAL, 45 lượt dựng trang, sao lưu, kiểm tra HTTP, dựng HTML LOT, RUNID, 28 ca hồi quy và 400 kịch bản LOT. Đã giải nén và kiểm tra ZIP ở thư mục tạm riêng. Kiểm tra HTTP dùng 24 phiên trên một máy, 96 lượt ghi, 96 lượt đọc, p95 một cặp ghi và đọc 156 ms ở lần chạy toàn bộ. Kết quả chưa đo độ trễ mạng thực hoặc giới hạn tải trên nhiều máy.

## Việc còn cần lưu ý

- DB vận hành và các bản sao lưu nằm trên máy chủ. Cần giữ bản sao ngoài ổ đĩa này. Nhật ký có thể chứa dữ liệu nghiệp vụ kể cả sau hạn thùng rác. Xem xét thời hạn lưu theo quy định nội bộ.
- LAN dùng HTTP. Giới hạn truy cập bằng tường lửa nội bộ. Nếu mạng nhà máy định tuyến qua các dải IP công cộng khác subnet, cần cấu hình mạng tương ứng trước khi chuyển máy chủ.
- Giao diện chính hỗ trợ ba ngôn ngữ. Dữ liệu tự nhập chưa có bản dịch giữ nguyên văn. LOT Tracker HTML độc lập dùng bộ ngôn ngữ riêng. Trang phân tích toàn bộ hiện vẫn là trang giới thiệu.
- Khi nâng cấp, đọc [hướng dẫn chạy LAN](../README.md) và kiểm tra đường dẫn DB. Kiểm tra giao diện trực tiếp theo danh sách bên dưới.

## Tài khoản và quyền

| Khu vực | Nguồn quyền | Cách quản trị |
|---|---|---|
| Đăng nhập, phiên, duyệt tài khoản | techops_users và techops_sessions | Quản lý người dùng |
| Báo cáo ngày, Master, LOT tích hợp | Vai trò tài khoản chung và điều kiện của từng chức năng | Vai trò quản trị viên hoặc thành viên |
| Evaluation | Vai trò chung và tech_eval_permissions theo user_id | Cột Quyền đánh giá trong Quản lý người dùng |
| Công việc cũ | Phiên chung, tuyến /tasks/legacy | Giữ nguyên dữ liệu cũ |

Quản trị viên có toàn quyền Evaluation. Thành viên đã duyệt mặc định được xem. Quyền sửa hoặc chặn chỉ áp dụng cho Evaluation. Tài khoản chưa duyệt không được dùng phiên cũ. Khi hạ vai trò quản trị viên, quyền Evaluation riêng đã lưu trước đó có hiệu lực trở lại. Menu quản trị riêng của Evaluation đã bỏ. API tương thích dùng chung hàm ghi quyền với biểu mẫu mới.

## Dữ liệu

- Mã `field_code` được lưu riêng với nhãn hiển thị. Logic phân loại, trạng thái, mã linh kiện, LOT, tổng hợp số liệu và ẩn trường cũ dùng mã. Bảng bí danh dùng khi chuyển dữ liệu hoặc tạo trường từ tên cũ. Nhãn không nhận diện được nhận mã `custom_<id>`. Khi có nhiều ứng viên cho cùng mã, bản ghi có ID nhỏ nhất nhận mã chuẩn. Cần rà các mã tùy chỉnh trên bản sao mỗi database khác trước khi đưa vào vận hành.
- Bản sao database hiện tại có 17 trường, nhận đủ 17 mã chuẩn sau khi bổ sung bí danh Part No. Không ghi vào file vận hành.
- CSV mới có 12 cột. Giữ nguyên `field_code` khi sửa bản dịch. CSV cũ 9 hoặc 11 cột dùng tên gốc. Liên kết cha dùng tên trong cùng tệp. Mã mới dùng 128 bit ngẫu nhiên. Với mã số cũ trùng nhưng tên khác, quá trình nhập sẽ dừng. Vẫn cần đối chiếu bản xem trước khi chuyển khác DB.
- Mục mới lưu `owner_user_id` và `co_owner_user_id` cùng tên tại thời điểm nhập. Chỉ tự liên kết dữ liệu cũ có một tên khớp duy nhất. Tên ghép hoặc trùng giữ nguyên để rà thủ công.
- `blocked_at` độc lập với `email_verified_at`. Chặn thu hồi phiên, bỏ chặn giữ nguyên trạng thái duyệt. Với dữ liệu cũ, cần rà lại tài khoản chưa duyệt vì trước đây tài khoản bị chặn cũng mất dấu duyệt.

## Dùng mẫu và xử lý báo cáo sai

Áp dụng cấu hình chuẩn bổ sung trường và lựa chọn thiếu, chuẩn hóa kiểu nhập, giữ lịch sử. Một số trường cũ chỉ còn xuất hiện trong lịch sử. Dùng Preview mặc định khi thử nghiệm, dữ liệu tạm mất khi dừng máy chủ. Trên LAN, gửi cho admin đường dẫn mục, ngày và người nhập. Admin mở lịch sử và xóa đúng lần báo cáo. Xóa cả mục chuyển toàn bộ lịch sử vào thùng rác 30 ngày. Nếu đã xóa riêng một báo cáo trước đó, khôi phục mục trước rồi khôi phục báo cáo riêng. Sao lưu trước khi thao tác trên dữ liệu thật.

## Kiểm tra giao diện thủ công

- Kiểm tra Duyệt, Chặn, Bỏ chặn và menu Thao tác trên trang quản lý tài khoản. Kiểm tra riêng quyền Evaluation.
- Mở chi tiết thẻ báo cáo, kiểm tra bản in và thông tin cố định sau khi xóa báo cáo đầu tiên bằng dữ liệu thử.
- Thu gọn và mở lại thanh bên, tải lại trang và kiểm tra năm tab cài đặt ở cả ba ngôn ngữ.

## Kiểm thử tự động

Trong `techops/` chạy `node tests/test.mjs`, `node tests/local-i18n.mjs` và `node evaluation/test.mjs`. Sau khi sửa Evaluation, chạy `node evaluation/build.mjs` trước. Đợt thay đổi này chỉ kiểm tra mã, API, SQLite và HTML sinh ra. Người dùng tự kiểm tra trình duyệt.

## Trung tâm công việc và vận hành

- Admin cấp hoặc gỡ quyền trưởng bộ phận trong menu tài khoản. Quyền này chỉ áp dụng cho công việc trong bộ phận hiện tại và bị gỡ khi đổi bộ phận hoặc vai trò. Người phụ trách chính, phụ, trưởng bộ phận và admin được đóng, mở và thêm tiến độ. Nếu mục chưa liên kết ai, người tạo cũng được quản lý. Người viết được sửa tiến độ của mình khi mục còn mở. Trưởng bộ phận và admin được sửa trong phạm vi quản lý.
- Mở `/ops` để xem yêu cầu xóa và thu hồi phiên khác. Admin duyệt hoặc từ chối, khôi phục nội dung và xem nhật ký. Nhật ký SQLite lưu trước và sau thay đổi từng hàng trong giao dịch, kèm tài khoản, thời gian UTC và đường dẫn. Phiên, bí mật xác thực và nội dung sao lưu không được ghi lại. Lịch sử cấu hình lưu nhãn và kiểu trường trước khi đổi. Các tùy chọn và bố cục chưa có lịch sử riêng.
- Bản nháp trong tab hiện tại dùng sessionStorage. Bộ lọc bộ phận và công việc cá nhân dùng localStorage theo tài khoản. Đăng xuất khi dùng máy chung.
- LAN tạo bản sao mỗi ngày UTC trong `backups/<tên DB>.daily/` cạnh DB, giữ 30 bản. Cần thêm bản sao ngoài máy chủ nếu ổ đĩa hỏng. Để khôi phục, dừng LAN và chạy `node scripts/restore-db.mjs "đường-dẫn-bản-sao.db" "đường-dẫn-mới.db"` từ techops. Lệnh từ chối ghi đè. Kiểm tra bản mới rồi trỏ `DB_PATH` tới file mới và khởi động lại. Các phiên cũ và liên kết xác minh, đặt lại mật khẩu bị thu hồi trên bản khôi phục.
- Kiểm thử bổ sung bằng `node tests/backups.mjs`. Tự kiểm tra menu trưởng bộ phận, lưu nháp, đổi bộ lọc, sửa tiến độ và khôi phục trên Preview.
