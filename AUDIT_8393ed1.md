# Audit bàn giao TechOps tại 8393ed1

**Khuyến nghị tạm hoãn triển khai và thao tác xóa trên dữ liệu thật.** Nếu đã xóa, giữ DB và bản sao lưu ngay. README mô tả thời hạn thùng rác 30 ngày. Chưa kiểm tra DB vận hành.

## 1. Khôi phục báo cáo thất bại (ưu tiên cao)

Chạy trong techops với dependency đã cài, không đặt PREVIEW_DB. Chạy node tests/local-i18n.mjs. Trên Node 26.14.0 (SQLite 3.54.1) và 24.24.0, dòng 216 đều nhận 409 thay vì 302 sau khi thành viên gửi yêu cầu xóa, admin duyệt rồi khôi phục. Đây là khôi phục từng báo cáo, khác với khôi phục toàn bộ DB từ backup.

Trên Node 26, quan sát payload trong DB tạm cho thấy update và update_value là chuỗi chứa mảng. src/routes/operations.js dòng 23–35 tạo snapshot qua truy vấn con. Dòng 60 duyệt bằng json_each(b.payload, đường_dẫn), nhận nguyên chuỗi mảng nên đọc item_id thành NULL. Dòng 95 bắt lỗi NOT NULL và trả 409. File này thay đổi lần cuối tại dd4adc0. Chưa có cơ sở quy lỗi cho commit 8393ed1.

Thử chỉ trong bộ nhớ trên Node 26, đổi sang json_each(json_extract(b.payload, đường_dẫn)) thì toàn bộ tests/local-i18n.mjs qua, kể cả phục hồi cả công việc và kiểm tra khóa ngoại. Chưa áp dụng. Khi sửa cần chuẩn hóa mảng lúc ghi, hỗ trợ cả hai dạng khi đọc, kiểm thử snapshot cũ, kiểm tra truy vấn json_tree tại src/routes/daily-fields.js dòng 1019 vì chuỗi có thể che tham chiếu field_id. Xác nhận rollback và không mất bản thùng rác khi phục hồi lỗi.

## 2. Bàn giao và vận hành

- PROMPT_BAN_GIAO_VI.md trỏ 17d7ba7. techops/BAN_GIAO_HE_THONG.md ghi 452/452 ngày 01/11/2026. Dùng techops/README.md cho LAN SQLite, phân biệt ZIP đã kèm thư viện với clone cần cài dependency. Phiên bản package vẫn 1.7.7 nên ghi kèm commit khi phát hành.
- 8393ed1 chuyển thành viên truy cập /daily-items sang /daily-reports và mặc định lọc theo bộ phận khi không có part. Kiểm tra bằng tài khoản thành viên và admin, chọn tất cả bộ phận khi đối chiếu số lượng. Chưa xác nhận đây là yêu cầu nghiệp vụ.
- scripts/lan-launcher.mjs tự khởi động lại sau 3 giây mỗi khi server con thoát ngoài luồng dừng. Nếu lỗi khởi động kéo dài, cần kiểm tra log và dừng launcher trước khi bảo trì. Nhận định từ mã.
- Git theo dõi DECRYPTED_LOG_20261129_155429.txt ở gốc và New folder. Xác minh phạm vi chia sẻ và phân loại nội dung trước khi bàn giao tiếp. Chưa kết luận lộ thông tin.

## 3. Kiểm thử

Chạy riêng từng lệnh verify trên Node 26 để lỗi giữa chừng không che các bộ sau. 10/11 lệnh đạt gồm hai kiểm tra cú pháp, core 404/404, backup và restore offline, Q-Eval 43/43, LAN 24 client với 96 ghi và 96 đọc, build LOT, RUNID, trace 28/28 và property 400 kịch bản × 30 lượt. Một lệnh lỗi như mục 1. Node 24 chỉ chạy lại local-i18n. Không kiểm thử trình duyệt, MES thật, bộ dữ liệu sản xuất hay ZIP triển khai. Không chỉnh code, DB thật hoặc lịch sử Git.
