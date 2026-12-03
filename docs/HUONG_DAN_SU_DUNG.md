# VJ TurnSync: hướng dẫn sử dụng

VJ TurnSync là hệ thống theo dõi **quay đầu máy bay (aircraft turnaround)** tại sân bay: từ lúc máy bay vào vị trí đỗ (on-block) đến lúc đẩy lùi rời vị trí (off-block). Mọi người cùng làm việc trên một bản ghi số thay cho phiếu giấy và liên lạc bằng bộ đàm.

Tài liệu này nói mỗi vai trò làm gì và cần thao tác gì. Cách cài đặt và chạy xem [README.md](../README.md). Ứng dụng chạy trong trình duyệt (địa chỉ do quản trị viên cấp, ví dụ `http://localhost:8080`); bản desktop chỉ là cửa sổ bọc cùng giao diện. Đăng nhập được giữ khi tải lại trang (tối đa 12 giờ).

## 1. Đăng nhập

Màn hình đầu tiên có hai nút:

| Nút | Dùng cho |
|---|---|
| **Admin** | Quản trị viên: tạo và khóa tài khoản, xem nhật ký và thông tin hệ thống. |
| **Airport staff** | Nhân viên sân bay. Mỗi tài khoản có **đúng một vai trò** (Ramp, Turnaround Control, Load Control, Captain EFB hoặc OCC) do admin gán. |

- **Lần đầu tiên** (chưa có tài khoản nào): bấm **Admin**, hệ thống hiện "Create the first admin". Đặt username và password cho tài khoản quản trị đầu tiên. Không có tài khoản mặc định.
- **Username:** 3 đến 32 ký tự, chỉ gồm chữ thường `a-z`, số `0-9` và `. _ -`. **Password:** ít nhất 8 ký tự.
- Nhập sai mật khẩu **5 lần** thì tài khoản bị khóa **60 giây**.
- Tài khoản bị admin khóa (disable) sẽ tự đăng xuất trong vài giây.
- **Quên mật khẩu:** hiện chưa có chức năng đặt lại. Nhờ admin tạo tài khoản mới.

Thanh trên cùng có logo, tên tài khoản và vai trò, nút **sáng/tối** (biểu tượng mặt trời/mặt trăng) và nút **đăng xuất** (biểu tượng cửa).

## 2. Các vai trò

| Vai trò | Là ai | Việc chính |
|---|---|---|
| **Admin** | Quản trị hệ thống | Tạo, khóa, mở khóa tài khoản. Xem audit trail và thông tin hệ thống. |
| **OCC** | Trung tâm điều hành | Nhập lịch bay, sửa ETA và stand, theo dõi log A-CDM, tin nhắn IATA và báo cáo delay. |
| **Ramp** | Nhân viên sân đỗ | Ghi on-block, từng bước công việc và off-block. |
| **Load Control** | Nhân viên cân bằng trọng tải | Tính loadsheet điện tử và gửi cho cơ trưởng. |
| **Captain EFB** | Cơ trưởng | Xem và ký loadsheet. |
| **Turnaround Control** | Bàn điều phối quay đầu | Giám sát mọi chuyến, xác nhận thay đổi TOBT, xử lý xung đột nhân sự và thiết bị. |

Mỗi vai trò chỉ ghi được dữ liệu thuộc phần việc của mình. Hệ thống kiểm tra điều này trước mỗi lần ghi.

---

## 3. Ramp (nhân viên sân đỗ)

Màn hình có hai cột. **Cột trái** là danh sách thẻ chuyến bay (kèm bước tiếp theo và giờ kế hoạch): ô tìm kiếm (theo số hiệu, tuyến, số đăng ký, stand) và nút đồng bộ. Góc phải thanh trên hiện **Online/Offline**. Dữ liệu tự đồng bộ **mỗi 10 giây**, bấm nút đồng bộ để cập nhật ngay. **Cột phải** là công việc của chuyến đang chọn. Trên điện thoại, danh sách hiện trước, chọn chuyến thì hiện công việc, mũi tên ở trên cùng để quay lại.

Mỗi chuyến trong danh sách ghi trạng thái: `Inbound · STA 09:10` (chưa đến), hoặc `T+12 · 2 late` (đã đỗ được 12 phút, 2 việc trễ).

**Thao tác cho một chuyến:** thẻ **Next milestone** là nút xanh lớn cho sự kiện kế tiếp theo kế hoạch (On-block, rồi Start/Finish từng việc, cuối cùng Off-block). Bên dưới là **Turnaround checklist**; sự kiện làm không theo thứ tự thì bấm **Record** ở dòng đó. Thẻ vàng báo việc quá giờ. Giờ ghi lấy từ đồng hồ server.

1. **Chọn chuyến.** Máy bay vừa vào vị trí đỗ thì bấm **On-block** (nút Next milestone). Thời điểm bấm được ghi lại.
2. Với mỗi việc trong danh sách (chèn bánh và nối điện, xuống khách, dỡ hành lý, tiếp nhiên liệu, nước và chất thải, suất ăn, dọn cabin, xếp hành lý, lên khách, kiểm tra cuối và đóng cửa, tháo thiết bị):
   - bấm **Start** khi bắt đầu,
   - bấm **Finish** khi xong.
3. Màu của từng việc:
   - xám: chưa bắt đầu,
   - xanh dương: đang làm,
   - xanh lá: đã xong,
   - **đỏ: quá giờ kế hoạch mà chưa xong** (Turnaround Control cũng thấy).
4. Khi máy bay đẩy lùi, bấm **Off-block** (nút đỏ ở cuối).
   - Nếu off-block **trễ hơn STD 15 phút trở lên**, hệ thống yêu cầu chọn **mã delay IATA**. Mã đã được gợi ý sẵn theo việc trễ nhiều nhất hoặc máy bay đến muộn. Kiểm tra lại, chọn mã đúng rồi bấm **Confirm off-block** (hoặc **Cancel** để quay lại).
   - Sau off-block, chuyến rời khỏi danh sách và hệ thống tự tạo các tin nhắn MVT, LDM, CPM, UCM.

Mỗi lần bấm đều được ghi giờ theo đồng hồ lúc bấm, nên bấm đúng lúc.

---

## 4. Load Control

Danh sách bên trái gồm các chuyến **chưa off-block và còn trong vòng 90 phút trước STD**. Mỗi chuyến ghi trạng thái loadsheet: `no loadsheet`, `v1 sent`, `v2 signed`.

**Thao tác:**

1. Chọn chuyến. Các ô số liệu đã điền sẵn từ dữ liệu khách và hành lý (DCS). Sửa nếu có thay đổi phút chót:
   - **Adults, Children, Infants**: số khách.
   - **Bags (ramp count)**: số hành lý đếm thực tế.
   - **Bag weight kg**: để trống thì hệ thống tính số kiện × 15 kg.
   - **Take-off fuel kg**: nhiên liệu cất cánh (mặc định 10000).
   - **NOTOC**: ghi chú hàng nguy hiểm (bắt buộc, mặc định "No dangerous goods").
2. Xem khung **Result**: thanh **ZFW** (giới hạn 73,800 kg) và **TOW** (giới hạn 93,500 kg). Thanh chuyển vàng khi trên 95% và đỏ khi vượt giới hạn. Dòng phía dưới hiện số ghế đã dùng (tối đa 230).
3. Nếu có lỗi (vượt giới hạn, vượt ghế, số không hợp lệ), lỗi hiện màu đỏ và nút gửi bị khóa. Sửa số liệu cho đến khi hết lỗi.
4. Bấm **Send to captain's EFB**. Mỗi lần gửi tạo **một phiên bản mới (v1, v2…)**. Bảng **Versions** bên dưới liệt kê các phiên bản và trạng thái.

**Lưu ý quan trọng:** gửi phiên bản mới sẽ **vô hiệu hóa mọi phiên bản trước, kể cả chữ ký của cơ trưởng**. Cơ trưởng phải ký lại. Nếu bản hiện tại đã được ký, hệ thống hiện cảnh báo màu đỏ trước khi bạn gửi.

Các trọng lượng máy bay trong hệ thống (DOW 48,500 kg, MZFW, MTOW) là số liệu minh họa, chưa phải bảng trọng tải đã được phê duyệt, và chưa có tính CG/trim.

---

## 5. Captain EFB (cơ trưởng)

Danh sách bên trái gồm các chuyến đã có loadsheet.

**Thao tác:**

1. Chọn chuyến. Khung **Loadsheet** hiện thanh ZFW/TOW, số khách, hành lý, nhiên liệu và NOTOC.
2. Kiểm tra số liệu. Nếu loadsheet ở trạng thái chờ ký, khung **Signature** hiện dòng "Signing as *tên tài khoản của bạn*". Bấm **Sign loadsheet**.
3. Chữ ký được lưu cùng giờ ký và mã băm SHA-256 của toàn bộ nội dung. Khung **Signature** sau đó hiện:
   - **valid**: nội dung không bị thay đổi sau khi ký,
   - **INVALID**: nội dung đã bị sửa sau khi ký (báo ngay cho Turnaround Control).

Bạn ký bằng **chính tài khoản đang đăng nhập**, không nhập tên tay. Nếu Load Control vừa gửi phiên bản mới trong lúc bạn đang xem, bấm ký sẽ báo "This loadsheet was replaced by a newer version". Khi đó mở phiên bản mới để xem lại.

---

## 6. Turnaround Control (bàn điều phối)

Bố cục như Ops Hub: **cột trái** là danh sách chuyến chia nhóm **At risk** (việc trễ, TOBT chờ xác nhận, cửa 30 phút) và **On track**; **bên phải** là chi tiết chuyến đang chọn: thanh giai đoạn (Arrival, Servicing, Load & board, Pushback), tab Summary / Tasks & GSE / Documents, Up next, Timeline, vòng TOBT prediction và biểu đồ Gantt Task progress. Nút **Confirm TOBT** ở thanh công cụ. Màn hình cập nhật **mỗi giây**.

**Dải số liệu ở trên cùng:**

| Số liệu | Ý nghĩa |
|---|---|
| On stand | Số máy bay đang đỗ |
| Inbound | Số chuyến sắp đến |
| Tasks past plan | Số việc đang quá giờ kế hoạch |
| TOBT to confirm | Số chuyến có TOBT đề xuất thay đổi quá 5 phút, đang chờ bạn xác nhận |
| 30-min window at risk | Số chuyến đến muộn khiến khoảng cách từ ETA đến STD còn dưới 30 phút |

**Các khu vực:**

- **On stand:** mỗi máy bay là một thẻ với giờ TOBT/TSAT hiện tại, thanh tiến độ từng việc (màu giống màn Ramp) và số việc trễ.
- **Inbound (cột phải):** các chuyến sắp đến, với STA, ETA, STD. Chuyến bị đánh dấu đỏ nếu thời gian còn lại dưới 30 phút.
- **Resource conflicts:** chỉ hiện khi có xung đột. Nghĩa là hai chuyến chồng giờ mà cùng giữ một nhân viên hoặc thiết bị (do máy bay đến muộn hoặc làm quá giờ).

**Thao tác của bạn:**

1. **Xác nhận TOBT.** Hệ thống tự tính TOBT dự kiến từ tiến độ thực tế:
   - thay đổi dưới 2 phút: bỏ qua,
   - **từ 2 đến 5 phút: tự gửi** lên cổng A-CDM (mô phỏng),
   - **trên 5 phút: chờ bạn.** Nút đỏ **Confirm TOBT hh:mm (+n min)** hiện ở thẻ hoặc dòng của chuyến đó. Kiểm tra rồi bấm để gửi.
2. **Xử lý xung đột nhân sự và thiết bị.** Khi có khung **Resource conflicts**, bấm **Re-assign N resource(s)** để hệ thống chuyển các nguồn lực bị trùng sang nguồn lực cùng loại đang rảnh. Nếu không còn nguồn lực rảnh, khung báo số xung đột chưa giải quyết được.

---

## 7. OCC (trung tâm điều hành)

**Dải số liệu:** tổng chuyến, đang đỗ, đã đi, số chuyến delay, số **slot bị mất** (TOBT tới muộn nên mất vị trí trong hàng đợi cất cánh) và số slot mà quy trình cũ (nhập tay, chậm 7,5 phút) sẽ làm mất. Hai số cuối cho thấy lợi ích của hệ thống.

**Khung Schedule (lịch bay):**

- **Import schedule CSV:** nhập lịch bay từ file. Cột bắt buộc: `flight_no, route, reg, stand, sta, std`. Cột tùy chọn: `ac_type, pax_adult, pax_child, pax_infant, bags`. Giờ viết dạng `HH:MM` (trong ngày hôm nay), và `std` phải sau `sta`. File mẫu: `sample-schedule.csv`.
  - Dòng lỗi được liệt kê rõ số dòng và lý do. Chuyến trùng (cùng `flight_no` và `std`) bị bỏ qua.
- **Sửa ETA** (cột "ETA (edit)"): khi máy bay đến sớm hoặc muộn. Chỉ sửa được trước khi chuyến on-block. Hệ thống tính lại TOBT ngay.
- **Sửa stand:** sửa được đến khi chuyến off-block.
- **Reset demo data:** xóa **toàn bộ chuyến bay** và nạp lại dữ liệu mẫu. Chỉ dùng khi demo.

**Các khung theo dõi:**

- **A-CDM portal log (simulated):** mỗi lần TOBT được gửi, kèm TSAT, nguồn gửi (`auto` hoặc `confirmed`) và việc có mất slot hay không.
- **IATA message outbox:** tin MVT (di chuyển), LDM (tải), CPM, UCM tạo tự động khi mỗi chuyến off-block.
- **Delay report:** thống kê phút delay theo mã IATA, theo tuyến và theo việc làm trễ.

---

## 8. Admin

Có ba tab:

- **Accounts:**
  - **Thêm tài khoản** (khung bên trái): nhập username, password, chọn **Type** (Airport staff hoặc Admin). Với staff thì chọn thêm **Role**. Bấm **Create account**.
   - **Danh sách tài khoản** (bên phải): bật/tắt công tắc **Access** để mở lại hoặc khóa tài khoản. Badge **Active/Disabled** thể hiện trạng thái hiện tại. Tài khoản bị khóa không đăng nhập được.
  - Bạn **không thể khóa chính mình** và **không thể khóa admin cuối cùng đang hoạt động**.
- **Audit trail:** nhật ký mọi hành động: đăng nhập, đăng nhập thất bại, tạo và khóa tài khoản, mọi thao tác ghi dữ liệu. Có bộ lọc theo loại hành động và tự cập nhật mỗi 5 giây. Chỉ admin xem được tab này.
- **System:** các con số tổng quan (số chuyến, tài khoản, loadsheet đã ký, tin nhắn, số lần đăng nhập thất bại, phiên bản PostgreSQL).

Admin **không** thao tác nghiệp vụ quay đầu (không bấm task, không ký loadsheet…). Cần việc đó thì tạo tài khoản staff riêng.

---

## 9. Một chuyến quay đầu từ đầu đến cuối

1. **OCC** nhập lịch bay (CSV). Hệ thống tự phân bổ nhân sự, thiết bị và tính **TOBT** ban đầu.
2. Máy bay đến muộn: **OCC** sửa ETA. **Turnaround Control** thấy chuyến bị đánh dấu đỏ và bấm **Confirm TOBT** nếu thay đổi trên 5 phút.
3. Máy bay vào vị trí đỗ: **Ramp** bấm **On-block**, rồi **Start/Finish** từng việc.
4. **Load Control** nhập số liệu cuối, kiểm tra ZFW/TOW và bấm **Send to captain's EFB**.
5. **Captain EFB** xem và bấm **Sign loadsheet**.
6. Trong lúc đó **Turnaround Control** theo dõi việc trễ, xác nhận TOBT và xử lý xung đột nguồn lực.
7. **Ramp** bấm **Off-block**. Nếu trễ trên 15 phút, chọn mã delay.
8. Hệ thống tạo tin MVT/LDM/CPM/UCM. **OCC** thấy tin nhắn, log A-CDM và báo cáo delay.

### Playground (khi thuyết trình)

Khi server bật `TURNSYNC_DEMO=1`, người nghe quét mã QR (trang `/?qr` chiếu trên màn hình), bấm **Start tour** và nhận một chuyến bay riêng (VJ 9xxx). Thẻ hướng dẫn ở đáy màn hình chỉ từng bước 1–7 như mục trên, nút cần bấm được viền xanh, và nút **Switch to …** đổi qua vai trò kế tiếp. Người thuyết trình đăng nhập bằng tài khoản OCC thật để thấy mọi chuyến; **Reset demo data** xóa luôn các tài khoản khách. Chi tiết cách bật: README, mục Playground.

## 10. Thuật ngữ

| Từ | Nghĩa |
|---|---|
| **STA / STD** | Giờ đến / giờ đi theo lịch |
| **ETA** | Giờ đến dự kiến (cập nhật khi máy bay bay muộn) |
| **On-block / Off-block** | Máy bay vào vị trí đỗ / đẩy lùi rời vị trí |
| **TOBT** | Target Off-Block Time: giờ dự kiến rời vị trí đỗ, gửi cho A-CDM |
| **TSAT** | Target Start-up Approval Time: giờ được phép khởi động do A-CDM cấp (mô phỏng: TOBT + 5 phút) |
| **A-CDM** | Hệ thống phối hợp ra quyết định của sân bay |
| **ZFW / TOW** | Trọng lượng không nhiên liệu / trọng lượng cất cánh |
| **MZFW / MTOW** | Giới hạn của hai trọng lượng trên |
| **NOTOC** | Thông báo cho cơ trưởng về hàng nguy hiểm trên máy bay |
| **MVT / LDM / CPM / UCM** | Các loại tin nhắn IATA: di chuyển / tải / container-pallet / điều khiển ULD (A321 xếp hàng rời nên CPM và UCM không có ULD) |
| **Mã delay IATA** | Mã chuẩn ghi nguyên nhân chậm chuyến (ví dụ 36 = tiếp nhiên liệu, 93 = máy bay đến muộn) |

## 11. Gặp sự cố

| Hiện tượng | Cách xử lý |
|---|---|
| Banner đỏ báo không nối được database | Cơ sở dữ liệu chưa chạy. Chạy `docker compose up -d` rồi đợi vài giây. |
| Tài khoản bị khóa 60 giây | Đã nhập sai mật khẩu 5 lần. Đợi hết thời gian. |
| "This account is disabled" | Nhờ admin bấm **Enable**. |
| Quên mật khẩu | Nhờ admin tạo tài khoản mới (chưa có chức năng đặt lại). |
| Màn hình chưa thấy thao tác của người khác | Ramp tự cập nhật mỗi 10 giây (có nút đồng bộ). Các màn khác cập nhật mỗi giây. |
| Chữ ký loadsheet báo INVALID | Nội dung đã bị sửa sau khi ký. Báo Turnaround Control và yêu cầu Load Control gửi bản mới để ký lại. |
