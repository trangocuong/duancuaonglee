# Giao việc cho trợ lý phát triển TechOps

Bắt đầu bằng việc xem git status, commit hiện tại, [bàn giao hệ thống](techops/BAN_GIAO_HE_THONG.md) và [hướng dẫn phát triển](HUONG_DAN_BAN_GIAO_VA_PHAT_TRIEN_TIEP.md).

Làm việc trong techops. Giữ giao diện hiện có, ba ngôn ngữ, quyền người dùng, dữ liệu nghiệp vụ và logic LOT. Kiểm thử bằng DB tạm. Không đưa DB, log nội bộ, mật khẩu hay cấu hình MES thật vào Git. Không dùng tài khoản preview làm tài khoản vận hành.

Khi thay đổi Q-Eval, giữ các đánh giá độc lập và hỗ trợ liên kết chủ động. Sản phẩm mới có màn hình riêng. Line mới, chuyển line hoặc chuyển máy có thể được lập riêng. Một đối tượng có thể liên quan nhiều line và máy. Một phiếu chứa một hoặc nhiều LOT. Liên kết các giai đoạn theo dự án. Giữ đồng bộ Issue hai chiều với Daily và chỉ hoàn thành khi người phụ trách hoặc admin xác nhận. Bấm đánh giá để xem tiến độ, Update để sửa. Kiểm tra phân vùng MDL, SSD và dữ liệu cũ ở cả giao diện lẫn API.

Build lại Q-Eval, kiểm tra những luồng bị ảnh hưởng và báo cáo chính xác kết quả. Nêu rõ phần đã thử với dữ liệu tổng hợp, phần chưa thử trên máy công ty và lỗi còn mở. Kiểm tra khôi phục Daily trên phiên bản Node triển khai. Không bỏ test hoặc thay kỳ vọng để che lỗi.
