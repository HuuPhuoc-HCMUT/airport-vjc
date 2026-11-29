# VJ TurnSync: hướng dẫn cho người mới (và cho Claude Code)

Ứng dụng web (có thêm vỏ desktop Tauri) theo dõi **quay đầu máy bay** (turnaround) tại sân bay, làm theo báo cáo "Strategic Information Systems Analysis – Vietjet" (mục 4 và 5). Nhiều vai trò (Ramp, Load Control, Captain EFB, Turnaround Control, OCC, Admin) cùng làm việc trên một bản ghi số thay cho phiếu giấy và bộ đàm.

Đọc thêm: [README.md](README.md) (chạy nhanh), [docs/HUONG_DAN_SU_DUNG.md](docs/HUONG_DAN_SU_DUNG.md) (mỗi vai trò làm gì, từng thao tác), [PLAN.md](PLAN.md) (kế hoạch theo giai đoạn và trạng thái).

## Công nghệ

- **React 19** + **TypeScript** + Vite, quản lý gói bằng **pnpm**; **server Node** (`server/`, gói `pg`) giữ toàn bộ SQL, phiên đăng nhập, kiểm tra quyền và engine TOBT. Trình duyệt chỉ gọi `POST /api/<tên>` (`src/api.ts`).
- **PostgreSQL 17** chạy bằng Docker (dev) hoặc dịch vụ host như Neon/Supabase/Render (`TURNSYNC_DB_URL`).
- **Tauri 2** chỉ còn là cửa sổ desktop bọc giao diện web (không có SQL trong Rust), trỏ tới cùng server.
- Không dùng thư viện UI, state hay test nào. Test chạy bằng `node --test` (`pnpm test`).

## Bắt đầu nhanh

Cần: **Node 22** + **pnpm**, **Docker**. Chỉ bản desktop mới cần thêm **Rust** (`brew install rust`) và Xcode Command Line Tools.

```bash
docker compose up -d      # PostgreSQL tại localhost:5432
pnpm install
pnpm dev                  # web + API tại http://localhost:1420, tự tạo database `turnsync` và chạy migration
```

Lần đầu mở app:

1. Bấm **Admin** → "Create the first admin" (không có tài khoản mặc định).
2. Trong tab **Accounts**, tạo tài khoản staff cho từng vai trò cần thử (ví dụ `ramp1` role Ramp, `occ1` role OCC).
3. Đăng xuất, đăng nhập bằng **Airport staff**. **Dữ liệu mẫu (8 chuyến bay) chỉ được nạp khi một tài khoản staff đăng nhập lần đầu**, đăng nhập admin thì chưa có chuyến bay nào.

`docker-compose.yml` chạy image `postgres:17` (có bản arm64, chạy thẳng trên Apple Silicon).

### Biến môi trường kết nối database

| Biến | Mặc định |
|---|---|
| `TURNSYNC_DB_URL` | không đặt. Chuỗi kết nối đầy đủ (Neon, Supabase, Render…); khi có thì bỏ qua các biến dưới và database phải có sẵn. |
| `TURNSYNC_DB_HOST` / `TURNSYNC_DB_PORT` | `localhost` / `5432` |
| `TURNSYNC_DB_USER` / `TURNSYNC_DB_PASSWORD` | `postgres` / `TurnSync_Dev1!` (chỉ để dev, đổi ở mọi nơi khác) |
| `TURNSYNC_DB_NAME` | `turnsync` |
| `TURNSYNC_DEMO` | không đặt. `1` bật playground: ai cũng bấm **Start tour** để có tài khoản khách và chuyến riêng (xem README, mục Playground). Chỉ bật trên bản trình diễn. |

Biến môi trường do **server Node** đọc (`server/sql.ts`). `TZ` mặc định `Asia/Ho_Chi_Minh` (giờ CSV và nhật ký).

## Lệnh thường dùng

| Việc | Lệnh |
|---|---|
| Chạy web (dev) | `pnpm dev` |
| Build + chạy production | `pnpm build && pnpm start` (cổng 8080) |
| Cửa sổ desktop (tùy chọn) | `pnpm tauri dev` |
| Kiểm tra kiểu TypeScript | `pnpm exec tsc --noEmit` |
| Test (không cần database) | `pnpm test` |
| Build bản cài đặt desktop | `pnpm tauri build --config '{"build":{"frontendDist":"https://URL-server"}}'` |
| Mở SQL trên container | `docker exec -it airport-mis-postgres-1 psql -U postgres -d turnsync` |
| Dừng database (giữ dữ liệu) | `docker compose down` |

Đừng chạy `docker compose down -v`: lệnh này xóa cả volume dữ liệu.

## Cấu trúc thư mục

```
src/
  logic.ts          mọi quy tắc nghiệp vụ dạng hàm thuần (TOBT, loadsheet, quyền, xung đột nguồn lực, tin IATA, CSV, chặng, checklist Ramp…)
  logic.test.ts     test cho logic.ts (không nằm trong tsc, chạy bằng node)
  api.ts            gọi `/api/<tên>` (kiểu lấy từ server/api.ts)
  App.tsx           khung ứng dụng (thanh trên), phiên đăng nhập, vòng làm mới (`api.poll`), chọn màn hình theo vai trò
  views/            Auth, Admin, Ramp, Control, LoadControl, Captain, Occ, Tour (thẻ hướng dẫn playground), QrPage (/?qr) + Split (danh sách thẻ chuyến/chi tiết), widgets (Kpi, Meter, Rail)
  Logo.tsx, icons.tsx, App.css
server/
  api.ts            bảng RPC: kiểm tra đối số, nạp chuyến theo id, giờ lấy từ đồng hồ server
  http.ts           POST /api/<tên>, phiên bằng bearer token (bảng `sessions` chỉ lưu SHA-256), CORS theo `TURNSYNC_ALLOWED_ORIGINS`, kiểm tra tài khoản mỗi request
  main.ts           bản production: phục vụ dist/ và /api
  db.ts             toàn bộ câu SQL (PostgreSQL) và kiểm tra quyền + ghi nhật ký cho mỗi lần ghi
  sql.ts            kết nối PostgreSQL (pg), tạo database khi chạy local, chạy migration
  session.ts        người dùng của request hiện tại (AsyncLocalStorage), requireRole(), asSystem()
  engine.ts         vòng tính TOBT tự động và phân bổ nhân sự/thiết bị (chạy trong `poll`)
  seed.ts           dữ liệu mẫu
  migrations/       001_initial.sql, 002_users.sql …
src-tauri/          vỏ desktop Tauri (không có logic)
docker-compose.yml  PostgreSQL cho dev
public/logo*.svg, assets/app-icon.png   logo và nguồn của icon ứng dụng
docs/               hướng dẫn sử dụng
```

## Cách dữ liệu đi qua hệ thống

1. Màn hình gọi `api.<tên>(…)` (`src/api.ts`) → `POST /api/<tên>` → `server/http.ts` (phiên) → `server/api.ts` (kiểm tra đối số) → `server/db.ts` (quyền + SQL) → PostgreSQL. Giờ ghi nhận lấy từ đồng hồ server.
2. `App.tsx` gọi `api.poll()` **mỗi giây** (màn Ramp: **10 giây**, hoặc khi bấm nút đồng bộ). Mỗi lần `poll` chạy `runEngine` (`server/engine.ts`) trên server: tính lại TOBT cho các chuyến đang hoạt động (đổi 2–5 phút thì tự gửi, trên 5 phút chờ Turnaround Control xác nhận) và phân bổ nhân sự/thiết bị cho chuyến mới.
3. Nguồn dữ liệu hiện có: OCC nhập CSV hoặc sửa tay, Ramp/Load Control/Captain thao tác trên màn hình, còn A-CDM, DCS, OCC, AMOS đều **mô phỏng**. Chưa có tích hợp hệ thống thật.

## Quy ước khi viết code

- **Quy tắc nghiệp vụ nằm trong `src/logic.ts`** (dùng chung cho server và giao diện) dưới dạng hàm thuần, kèm test trong `logic.test.ts`. Không đặt quy tắc trong component.
- **SQL:** chỉ nằm ở `server/db.ts`, SQL của PostgreSQL, tham số dạng `$1, $2…`. Cột `at` viết `"at"`. Tham số trong `INSERT … SELECT $1…` phải ép kiểu (`$1::int`), nếu không Postgres coi là text. Mỗi hàm mới trong `server/api.ts` phải kiểm tra đối số (dữ liệu từ mạng) và chỉ hàm trong `PUBLIC` mới gọi được khi chưa đăng nhập. Không nối chuỗi với dữ liệu người dùng. Thời gian là epoch mili giây (`BIGINT`, `sql.ts` đổi sang `number`).
- **Đổi schema:** thêm file `server/migrations/00N_*.sql` (tự được nạp theo tên file). Không sửa file migration đã chạy.
- **Mỗi hàm ghi trong `server/db.ts`** bắt đầu bằng `requireRole("<hành động>")` và kết thúc bằng một dòng `audit(...)`. Quyền của từng vai trò nằm ở `PERMS` trong `logic.ts`. Việc do chính app làm (seed, engine) chạy trong `asSystem(...)`.
- **Thêm vai trò mới:** thêm vào `ROLES`, `PERMS` (và `Action` nếu cần) trong `logic.ts`, thêm màn hình vào `VIEWS` và `AREA` ở `App.tsx`.
- **Thứ tự ghi có chủ đích** (xem comment trong `sendLoadsheet`, `recordDeparture`, `sendTobt`): bước idempotent đi trước để lỗi giữa chừng chỉ cần thử lại, không mất dữ liệu. Giữ nguyên khi sửa.
- **Giao diện:** nhãn tiếng Anh, theo bản prototype "VJ TurnSync demo prototype" (thanh trên navy, thẻ trắng, xanh dương). Màu dùng biến CSS ở đầu `App.css` (sáng/tối). Biểu tượng là SVG nội tuyến trong `icons.tsx`. Màn hình theo chuyến bay dùng `views/Split.tsx`; màn nhiều mục (OCC, Admin) dùng `Rail`.
- **Giới hạn đã biết** được đánh dấu bằng comment `shortcut: <giới hạn>, <khi nào nâng cấp>`. Tìm bằng `grep -rn "shortcut:" src server`.

## Trước khi tạo PR

```bash
pnpm exec tsc --noEmit
pnpm test
pnpm build
```

Nếu đổi SQL hoặc giao diện, chạy thật `docker compose up -d` + `pnpm tauri dev` và thao tác thử. Test logic không kiểm tra được câu SQL và bố cục.

## Còn dang dở và giới hạn đã biết

- **Giai đoạn 1–4 (FR1–FR9) xong**, giai đoạn 5 (FR10: ngoại tuyến, nhiều thiết bị) chưa quyết định, xem `PLAN.md`.
- **Không có app iOS/Android:** điện thoại/máy tính bảng dùng trình duyệt (mở địa chỉ server, nên dùng HTTPS).
- **Phiên đăng nhập:** token lưu ở `localStorage` của trình duyệt (cần thiết khi web và API khác site; Safari chặn cookie bên thứ ba), nên một lỗi XSS có thể lấy được token. Chưa có giới hạn tần suất theo IP.
- **Triển khai:** web trên Firebase Hosting (`vj-turnsync-1129`), API trên Render (`render.yaml`, gói free ngủ sau ~15 phút), database trên Supabase. Xem README mục Deploy.
- **Chưa làm so với prototype:** Undo, "Simulate no signal" (hàng đợi ngoại tuyến), Play/+1 min, MACTOW/trim, NOTOC có cấu trúc, Query Load Control, các menu Stands/GSE fleet/Staff roster.
- Chưa có chức năng đặt lại mật khẩu (nhờ admin tạo tài khoản mới).
- Mới build và chạy thử trên macOS Apple Silicon. Windows và Linux chưa thử. Chữ ký loadsheet và mật khẩu băm trên server nên không cần HTTPS cho Web Crypto ở trình duyệt.
- Giao diện đã xem qua bản xem thử trên trình duyệt với dữ liệu giả, chưa có kiểm thử giao diện tự động.

## Lỗi hay gặp

| Hiện tượng | Cách xử lý |
|---|---|
| Banner báo không nối được database | Chạy `docker compose up -d`, đợi healthcheck. |
| Đổi icon nhưng app vẫn hiện icon cũ | Cargo không tự biên dịch lại khi chỉ đổi icon: `touch src-tauri/src/lib.rs` rồi chạy lại. Dock macOS còn lưu đệm: `killall Dock`. |
| Cổng 1420 bị chiếm | Một `vite` cũ còn chạy: `pkill -f vite`. |
| Không thấy chuyến bay nào | Dữ liệu mẫu nạp khi staff đăng nhập lần đầu, hoặc OCC → "Reset demo data" (xóa hết chuyến bay rồi nạp lại). |
