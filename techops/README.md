> [Bàn giao hiện tại và giới hạn đã biết](BAN_GIAO_HE_THONG.md) · [Hướng dẫn cho bản clone](../HUONG_DAN_BAN_GIAO_VA_PHAT_TRIEN_TIEP.md)

# TechOps LAN

## Chạy hoàn toàn trong mạng nội bộ

Máy chủ cần Node.js 24 LTS hoặc bản 22 từ 22.13. Bản ZIP đã kèm thư viện Excel và các tệp giao diện. Giải nén vào một thư mục có quyền ghi, mở `start-lan.bat` hoặc chạy `node server.mjs`. Không cần npm install, dịch vụ đám mây, API key hay kết nối Internet.

1. Khi cài mới, tạo quản trị viên trên chính máy chủ tại http://127.0.0.1:8788/setup. Sau khi tạo, trang thiết lập khóa lại. Máy trạm truy cập địa chỉ LAN mà server in ra.
2. Khi nâng cấp, dừng server cũ, sao lưu bằng `node scripts/backup-db.mjs` tại thư mục cũ. Giữ nguyên bộ tệp SQLite và trỏ biến môi trường `DB_PATH` tới đường dẫn tuyệt đối của DB cũ trước khi chạy bản mới. Kiểm tra đường dẫn in ra. Nếu DB đã có người dùng mà lại thấy trang tạo admin, dừng ngay và kiểm tra đường dẫn. Không chạy hai máy chủ chung một DB.
3. Đổi mật khẩu admin cũ nếu còn dùng mật khẩu mặc định. Quyền của trưởng bộ phận nằm trong menu tài khoản. Vào `/ops` để duyệt yêu cầu, xem nhật ký, phiên và thùng rác.
4. Giữ máy chủ trong mạng riêng đáng tin cậy. Không chuyển tiếp cổng ra Internet. Máy chủ dùng HTTP. Chỉ cho phép các mạng cần dùng qua tường lửa. Đặt máy và bản sao lưu dưới quyền quản trị.
5. Để chạy kiểm tra bằng dữ liệu tạm, dùng `node tests/lan.mjs` và `node tests/backups.mjs`. Không đặt biến PREVIEW_DB khi chạy bộ kiểm tra.

## Dữ liệu

SQLite mặc định nằm trong `techops_local.db` cạnh server.mjs. Bản sao hằng ngày UTC nằm trong `backups/<tên DB>.daily` cạnh DB và giữ tối đa 30 bản. Lưu thêm bản sao trên ổ khác. Khôi phục khi máy chủ đã dừng bằng `node scripts/restore-db.mjs "backup.db" "new.db"`. Chỉ định file mới chưa tồn tại rồi đặt DB_PATH tới file đã khôi phục. Phiên đăng nhập và liên kết xác minh cũ bị thu hồi.

Thùng rác giữ 30 ngày. Nhật ký nghiệp vụ lưu riêng, có thể chứa dữ liệu đã đưa vào thùng rác. Giao diện có tiếng Hàn, Việt và Anh. Dữ liệu tự do dùng bản dịch lưu sẵn hoặc giữ nguyên văn. Quên mật khẩu thì liên hệ admin. Không gửi thư hoặc gọi dịch vụ dịch bên ngoài.

## 한국어

Node.js 24 환경에서 `start-lan.bat` 또는 `node server.mjs`를 실행합니다. 최초 관리자 등록은 서버 PC에서만 http://127.0.0.1:8788/setup 을 통해 진행합니다. 기존 DB는 백업 후 DB_PATH로 지정합니다. 인터넷 없이 사내망에서 사용하며 외부에 포트를 공개하지 마세요.

## English

Run `node server.mjs` with Node.js 24. Register the first administrator on the host at http://127.0.0.1:8788/setup. Back up existing installations and point DB_PATH to the existing database before starting. Use only on a trusted LAN.
