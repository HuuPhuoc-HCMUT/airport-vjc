# Chuyển đổi ERD TurnSync

Migration `004_turnaround_erd.sql` thêm các bảng trong ERD và giữ các bảng hiện có để ứng dụng tiếp tục hoạt động. Migration chạy một lần theo thứ tự của `server/sql.ts`.

## Ánh xạ dữ liệu hiện có

- Mỗi bản ghi `flights` cũ tạo một `aircraft`, một `flight` đi và một `turnaround`. Số hiệu và tuyến được hiểu là chuyến đi; `arrival_flight_id` để trống vì dữ liệu cũ không xác định chuyến đến. Không chuyển giờ off-block thành giờ máy bay cất cánh.
- `sta`/`std`, `eta`, on-block, off-block, TOBT và TSAT được đổi từ mili giây sang `timestamptz`. Các trường ETA, TOBT và TSAT là phần mở rộng cần cho ứng dụng hiện tại.
- Các task mặc định được tạo theo kế hoạch hiện tại; `milestones` trở thành thời gian thực tế trong `ground_task` và các sự kiện start/finish trong `task_event`. Đối với dữ liệu cũ, `recorded_at` là thời điểm nhập vào schema mới, không phải thời điểm hệ thống ban đầu nhận được sự kiện; `event_note` ghi rõ giới hạn này. `recorded_by` để trống khi không có thông tin đáng tin cậy.
- Mỗi bản ghi `acdm_log` tạo một `tobt_update` trạng thái `sent`. Chỉ bản ghi nguồn `confirmed` có `confirmed_tobt` và `confirmed_at`; người xác nhận không được suy đoán.
- Tài khoản, phiên, loadsheet, tài nguyên, phân công, delay, thông điệp IATA và audit hiện có vẫn dùng các bảng bổ trợ của ứng dụng. Các bảng hành khách, hành lý, tổ bay, suất ăn và dịch vụ được tạo rỗng vì dữ liệu cũ không có thông tin chi tiết.

## Trạng thái tích hợp

Ứng dụng đọc trường máy bay, chuyến đi, turnaround, mốc công việc và TOBT đã gửi từ các bảng ERD. Các thao tác cập nhật sân đỗ/ETA, on-block, off-block, TOBT hiện tại và thời điểm task ghi vào `turnaround` hoặc `ground_task`; trigger đồng bộ những trường đó sang bảng cũ để giữ các quan hệ bổ trợ đang dùng. Nhập và xóa chuyến hiện vẫn đi qua bảng cũ, sau đó được đồng bộ sang ERD; lịch sử TOBT đã gửi cũng được tạo từ `acdm_log`. Các khóa `legacy_*` dùng để liên kết và truy vết.

Đây là lớp tương thích chuyển tiếp: ứng dụng hiện chỉ hiển thị các turnaround được liên kết với bản ghi cũ và chuyến đi. Chưa hỗ trợ nhập hoặc chỉnh sửa trực tiếp các chuyến đến độc lập, hành khách, hành lý, tổ bay, suất ăn hay dịch vụ mặt đất từ giao diện. Việc ghi trực tiếp vào các bảng ERD ngoài các thao tác được nêu trên chưa được hỗ trợ đầy đủ và có thể không được phản ánh trong ứng dụng.

Khi sửa danh sách `TASKS` trong `src/logic.ts`, cần thêm migration mới cập nhật `turnaround_task_template`; không sửa migration đã áp dụng. `pnpm test:db` tạo một database PostgreSQL tạm để kiểm tra backfill, đồng bộ mốc/TOBT và xóa theo liên kết; cần PostgreSQL đang chạy và quyền tạo database. `pnpm test` vẫn chạy các kiểm tra không cần database.
