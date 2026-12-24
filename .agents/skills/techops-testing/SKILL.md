---
name: techops-testing
description: Kiểm thử thay đổi trong TechOps, kể cả giao diện, bằng các kiểm tra không mở trình duyệt.
---

Người dùng tự kiểm thử trình duyệt. Trừ khi họ yêu cầu rõ ràng, không mở trình duyệt, chụp ảnh màn hình, dùng Computer Use hay chạy test trình duyệt kể cả chế độ headless.

Chọn kiểm tra phù hợp trong techops như node tests/test.mjs, node tests/local-i18n.mjs và node evaluation/test.mjs. Kiểm tra HTML sinh ra, API và SQLite bằng dữ liệu tạm. Tóm tắt kết quả, chỉ trích log lỗi cần thiết. Với thay đổi giao diện, đưa checklist ngắn để người dùng tự kiểm tra.
