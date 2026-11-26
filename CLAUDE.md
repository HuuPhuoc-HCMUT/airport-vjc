# VJ TurnSync: hướng dẫn cho người mới (và cho Claude Code)

Ứng dụng desktop theo dõi **quay đầu máy bay** (turnaround) tại sân bay, làm theo báo cáo "Strategic Information Systems Analysis – Vietjet" (mục 4 và 5). Nhiều vai trò (Ramp, Load Control, Captain EFB, Turnaround Control, OCC, Admin) cùng làm việc trên một bản ghi số thay cho phiếu giấy và bộ đàm.

Đọc thêm: [README.md](README.md) (chạy nhanh), [docs/HUONG_DAN_SU_DUNG.md](docs/HUONG_DAN_SU_DUNG.md) (mỗi vai trò làm gì, từng thao tác), [PLAN.md](PLAN.md) (kế hoạch theo giai đoạn và trạng thái).

## Công nghệ

- **Tauri 2** (Rust) + **React 19** + **TypeScript** + Vite, quản lý gói bằng **pnpm**.
- **SQL Server 2022** chạy bằng Docker. Rust truy cập qua `tiberius` (bản `rustls`), frontend gọi hai lệnh chung `db_select` / `db_execute`.
- Không dùng thư viện UI, state hay test nào. Test chạy bằng `node --test` và `cargo test`.

## Bắt đầu nhanh

Cần: **Rust** (`brew install rust` trên macOS), **Node 22** + **pnpm**, **Docker**. Trên macOS cần thêm Xcode Command Line Tools.

```bash
docker compose up -d      # SQL Server tại localhost:1433, lần đầu khoảng 1 phút (healthcheck)
pnpm install
pnpm tauri dev            # mở app, tự tạo database `turnsync` và chạy migration
```

Lần đầu mở app:

1. Bấm **Admin** → "Create the first admin" (không có tài khoản mặc định).
2. Trong tab **Accounts**, tạo tài khoản staff cho từng vai trò cần thử (ví dụ `ramp1` role Ramp, `occ1` role OCC).
3. Đăng xuất, đăng nhập bằng **Airport staff**. **Dữ liệu mẫu (8 chuyến bay) chỉ được nạp khi một tài khoản staff đăng nhập lần đầu**, đăng nhập admin thì chưa có chuyến bay nào.

`docker compose up` có `ACCEPT_EULA=Y` (SQL Server Developer, chỉ để phát triển) và chạy image amd64 qua giả lập trên Apple Silicon.

### Biến môi trường kết nối database

| Biến | Mặc định |
|---|---|
| `TURNSYNC_DB_HOST` / `TURNSYNC_DB_PORT` | `localhost` / `1433` |
| `TURNSYNC_DB_USER` / `TURNSYNC_DB_PASSWORD` | `sa` / `TurnSync_Dev1!` (chỉ để dev, đổi ở mọi nơi khác) |
| `TURNSYNC_DB_NAME` | `turnsync` |

Rust còn đọc `db.json` trong thư mục cấu hình của app (thứ tự ưu tiên: mặc định < `db.json` < biến môi trường). Hai lệnh `db_config_get` / `db_config_set` đã có nhưng **chưa có màn hình nào dùng** (xem "Còn dang dở").

## Lệnh thường dùng

| Việc | Lệnh |
|---|---|
| Chạy app (dev) | `pnpm tauri dev` |
| Kiểm tra kiểu TypeScript | `pnpm exec tsc --noEmit` |
| Test logic (không cần database) | `node --test --experimental-strip-types src/logic.test.ts` |
| Test Rust | `cd src-tauri && cargo test` |
| Build bản cài đặt | `pnpm tauri build` (đầu ra ở `src-tauri/target/release/bundle/`) |
| Mở SQL trên container | `docker exec -it airport-mis-mssql-1 /opt/mssql-tools18/bin/sqlcmd -C -S localhost -U sa -P 'TurnSync_Dev1!' -d turnsync` |
| Dừng database (giữ dữ liệu) | `docker compose down` |

Đừng chạy `docker compose down -v`: lệnh này xóa cả volume dữ liệu.

## Cấu trúc thư mục

```
src/
  logic.ts          mọi quy tắc nghiệp vụ dạng hàm thuần (TOBT, loadsheet, quyền, xung đột nguồn lực, tin IATA, CSV…)
  logic.test.ts     test cho logic.ts (không nằm trong tsc, chạy bằng node)
  db.ts             toàn bộ câu SQL (T-SQL) và kiểm tra quyền + ghi nhật ký cho mỗi lần ghi
  sql.ts            bọc hai lệnh Tauri db_select / db_execute
  session.ts        người dùng đang đăng nhập, requireRole(), asSystem()
  engine.ts         vòng tính TOBT tự động và phân bổ nhân sự/thiết bị
  seed.ts           dữ liệu mẫu
  App.tsx           khung ứng dụng, vòng làm mới dữ liệu, chọn màn hình theo vai trò
  views/            Auth, Admin, Ramp, Control, LoadControl, Captain, Occ + Split (bố cục danh sách/chi tiết), widgets
  Logo.tsx, icons.tsx, App.css
src-tauri/
  src/db.rs         kết nối SQL Server, chạy migration, cấu hình kết nối
  src/lib.rs        đăng ký lệnh Tauri
  migrations/       001_initial.sql, 002_users.sql …
docker-compose.yml  SQL Server cho dev
public/logo*.svg, assets/app-icon.png   logo và nguồn của icon ứng dụng
docs/               hướng dẫn sử dụng
```

## Cách dữ liệu đi qua hệ thống

1. Màn hình gọi hàm trong `db.ts` → `sql.ts` → lệnh Tauri → `db.rs` → SQL Server (một kết nối dùng chung, tự nối lại khi lỗi).
2. `App.tsx` làm mới dữ liệu **mỗi giây** (màn Ramp: **10 giây**, hoặc khi bấm nút đồng bộ). Mỗi lần làm mới chạy `runEngine` (`engine.ts`): tính lại TOBT cho các chuyến đang hoạt động (đổi 2–5 phút thì tự gửi, trên 5 phút chờ Turnaround Control xác nhận) và phân bổ nhân sự/thiết bị cho chuyến mới.
3. Nguồn dữ liệu hiện có: OCC nhập CSV hoặc sửa tay, Ramp/Load Control/Captain thao tác trên màn hình, còn A-CDM, DCS, OCC, AMOS đều **mô phỏng**. Chưa có tích hợp hệ thống thật.

## Quy ước khi viết code

- **Quy tắc nghiệp vụ nằm trong `src/logic.ts`** dưới dạng hàm thuần, kèm test trong `logic.test.ts`. Không đặt quy tắc trong component.
- **SQL:** T-SQL, tham số dạng `$1, $2…` (Rust đổi thành `@P1…`). Không nối chuỗi với dữ liệu người dùng. Thời gian là epoch mili giây (`BIGINT`). Cột `at` phải viết `[at]`.
- **Đổi schema:** thêm file `src-tauri/migrations/00N_*.sql` và một dòng trong `MIGRATIONS` ở `db.rs`. Không sửa file migration đã chạy.
- **Mỗi hàm ghi trong `db.ts`** bắt đầu bằng `requireRole("<hành động>")` và kết thúc bằng một dòng `audit(...)`. Quyền của từng vai trò nằm ở `PERMS` trong `logic.ts`. Việc do chính app làm (seed, engine) chạy trong `asSystem(...)`.
- **Thêm vai trò mới:** thêm vào `ROLES`, `PERMS` (và `Action` nếu cần) trong `logic.ts`, thêm màn hình vào `VIEWS` ở `App.tsx`.
- **Thứ tự ghi có chủ đích** (xem comment trong `sendLoadsheet`, `recordDeparture`, `sendTobt`): bước idempotent đi trước để lỗi giữa chừng chỉ cần thử lại, không mất dữ liệu. Giữ nguyên khi sửa.
- **Giao diện:** nhãn tiếng Anh. Màu dùng biến CSS ở đầu `App.css` (hỗ trợ sáng/tối). Biểu tượng là SVG nội tuyến trong `icons.tsx`. Màn hình theo chuyến bay dùng `views/Split.tsx`. Thanh đầu trang chỉ có logo và các nút biểu tượng.
- **Giới hạn đã biết** được đánh dấu bằng comment `shortcut: <giới hạn>, <khi nào nâng cấp>`. Tìm bằng `grep -rn "shortcut:" src src-tauri/src`.

## Trước khi tạo PR

```bash
pnpm exec tsc --noEmit
node --test --experimental-strip-types src/logic.test.ts
(cd src-tauri && cargo test)
```

Nếu đổi SQL hoặc giao diện, chạy thật `docker compose up -d` + `pnpm tauri dev` và thao tác thử. Test logic không kiểm tra được câu SQL và bố cục.

## Còn dang dở và giới hạn đã biết

- **Giai đoạn 1–4 (FR1–FR9) xong**, giai đoạn 5 (FR10: ngoại tuyến, nhiều thiết bị) chưa quyết định, xem `PLAN.md`.
- **Hỗ trợ iOS/Android đang làm dở.** Rust đã có cấu hình kết nối lúc chạy (`db_config_get/set`, mặc định host Android là `10.0.2.2`). Chưa làm: màn hình "Server settings" trong app, CSS cho vùng an toàn của điện thoại, `tauri ios init` / `tauri android init`. Máy phát triển còn thiếu `rustup` (cần cho target iOS/Android), Android SDK/NDK và CocoaPods.
- **Mỗi app nối thẳng vào SQL Server**, nên thông tin đăng nhập database nằm trên mọi máy. Khi triển khai thật cần thêm máy chủ API ở giữa.
- Chưa có chức năng đặt lại mật khẩu (nhờ admin tạo tài khoản mới).
- Mới build và chạy thử trên macOS Apple Silicon. Windows và Linux chưa thử (chú ý Web Crypto cho đăng nhập và chữ ký số).
- Giao diện đã xem qua bản xem thử trên trình duyệt với dữ liệu giả, chưa có kiểm thử giao diện tự động.

## Lỗi hay gặp

| Hiện tượng | Cách xử lý |
|---|---|
| Banner "Cannot reach SQL Server…" | Chạy `docker compose up -d`, đợi healthcheck. |
| Đổi icon nhưng app vẫn hiện icon cũ | Cargo không tự biên dịch lại khi chỉ đổi icon: `touch src-tauri/src/lib.rs` rồi chạy lại. Dock macOS còn lưu đệm: `killall Dock`. |
| Lỗi TLS khi nối SQL Server trên macOS | Dùng `tiberius` với `rustls` (đã cấu hình). Bản `native-tls` lỗi bắt tay TLS. |
| Cổng 1420 bị chiếm | Một `vite` cũ còn chạy: `pkill -f vite`. |
| Không thấy chuyến bay nào | Dữ liệu mẫu nạp khi staff đăng nhập lần đầu, hoặc OCC → "Reset demo data" (xóa hết chuyến bay rồi nạp lại). |
