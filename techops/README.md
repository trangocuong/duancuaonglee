> [Bàn giao hiện tại và giới hạn đã biết](BAN_GIAO_HE_THONG.md) · [Hướng dẫn cho bản clone](../HUONG_DAN_BAN_GIAO_VA_PHAT_TRIEN_TIEP.md)

# TechOps LAN

## Kết nối MES trong LAN

### Sự cố trong đợt đánh giá

Người phụ trách có quyền sửa đánh giá hoặc admin có thể báo Issue, cập nhật biện pháp, chuyển Hold và tiếp tục từ chi tiết công việc hoặc phiếu đánh giá. Mở lại trang để đọc thay đổi từ bên kia. Trạng thái áp dụng từ ngày thao tác theo UTC+7. Khi đóng phiếu, toàn bộ ngày liên kết chuyển sang hoàn thành, nội dung sự cố vẫn còn trong lịch sử. Scrap không tự tạo Issue.

### SMT và Router

Giờ SMT lấy từ TrackIn M010 và TrackOut M015. Khi có Merge nhận tại M033 trước lượt chạy Router đầu tiên, dùng số lượng lũy kế của lần nhận cuối làm Output SMT. Input SMT bằng Output cộng Scrap M010/M015 đã ghi nhận. Khi chưa có Merge hợp lệ, dùng số liệu lượt SMT có sẵn. Số lượng có thể chưa đủ trong lúc đang gộp. Router lấy riêng lượt TrackIn/TrackOut và Scrap M033. Yield tự tính bằng Output chia Input của công đoạn tương ứng. Lỗi ngoài các sự kiện Scrap cần kiểm tra và bổ sung riêng.

TechOps đọc biến môi trường `MES_URL` khi máy chủ khởi động. Dừng phiên cũ bằng `tat-server.bat`. Mở PowerShell bằng tài khoản chạy TechOps trong thư mục phát hành. Thay `MES-HOST` bằng tên hoặc IP máy MES.

```powershell
$env:MES_URL = 'http://MES-HOST:9090/api/mos/Common/rvsend'
[Environment]::SetEnvironmentVariable('MES_URL', $env:MES_URL, 'User')
.\start-lan.bat
```

Để chạy ẩn, dùng `.\chay-ngam-lan.vbs` thay cho lệnh cuối. Khi đổi URL cần dừng và bật lại cả bộ chạy. Muốn tắt MES, xóa biến bằng `[Environment]::SetEnvironmentVariable('MES_URL', $null, 'User')` rồi khởi động từ phiên mới.

- **LOT Tracker** nhận mã LOT hoặc tệp See LOT. Nút tra MES chỉ bật khi máy chủ có cấu hình.
- **Danh sách đánh giá** nhận tối đa 50 LOT mỗi lần dán. Chọn Thêm để nhập tay hoặc Lấy MES để tra Part No. và số lượng. Kiểm tra giá trị trước khi lưu.
- **Một phiếu** chứa từ 1 đến 500 LOT. Mỗi lần nhập file Excel mở một phiếu để kiểm tra trước khi lưu. Admin chọn MDL hoặc SSD trước khi tạo. Người đánh giá mặc định phụ trách phiếu của mình, admin có thể phân công lại.
- **Sản phẩm mới** chọn NEW PRODUCT trong form, tạo dự án lần đầu và chọn lại dự án ở các lần sau. Theo dõi DOE → PFQ → PRQ → FQ → số lượng theo yêu cầu. Có thể nhập mức khác như 4K.
- **No. và Density** chọn lại một dự án để gợi ý Form Factor và Density từ phiếu trước. Để trống No. để lấy mã theo loại và ngày tạo phiếu (UTC+7), ví dụ DOE-261225 cho ngày 25/12/2026. Nếu trùng trong bộ phận, mã tiếp theo có đuôi -02, -03. Có thể nhập hoặc chọn No. thủ công. Các đợt liên kết bằng ID dự án riêng.
- **Tiến độ** mở phiếu để đọc MES khi dữ liệu đã cũ một giờ hoặc bấm Làm mới MES. Mở từng LOT để bổ sung thông tin công đoạn. Yield tính riêng bằng Output / Input × 100 nếu có đủ số liệu. Qua M055 chỉ chuyển sang chờ báo cáo. Sau khi gửi báo cáo bên ngoài, người phụ trách bấm hoàn thành. PASS và FAIL đều có thể đóng phiếu.
- **Công việc hằng ngày** tạo theo ID người phụ trách. Server bổ sung ngày mới theo UTC+7 kể cả những ngày tắt máy khi chạy lại. Đóng phiếu cập nhật toàn bộ ngày liên kết. Dùng đường dẫn Q-EVAL trong chi tiết công việc để mở phiếu. Dữ liệu cũ không tự gán người.
- Máy trạm gọi `/api/evaluation/mes-sync` cùng máy chủ. Server gửi từng LOT tới rvsend bằng POST multipart với SUBJECT, REPLAYSUBJECT và MSG theo truy vấn SQLEXEC cố định. Có cấu hình URL chưa xác nhận MES phản hồi.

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
