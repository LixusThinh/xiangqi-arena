# Xiangqi Arena

Nền tảng Cờ Tướng trực tuyến – đồ án môn Quản lý Dự án CNTT.

Stack (D-02): Next.js · NestJS · PostgreSQL · Socket.IO · TypeScript · pnpm workspaces.

## Lần đầu chơi? Mở là đánh được

Demo công khai: **<https://xiangqi-arena-web.vercel.app>** — chưa cần tài khoản, vào là thử ngay:

- **Chơi thử** (`/practice`): 2 người 1 máy, bàn cờ Việt Nam chạy trực tiếp trong trình duyệt.
- **Chơi với máy** (`/play-ai`): 3 cấp độ Dễ / Trung bình / Khó, engine Minimax + Alpha-Beta trên Web Worker.
- Muốn đấu online — đồng hồ do máy chủ tính, Elo, phòng chờ, gọi video, hoãn ván rồi chơi tiếp — đăng ký tài khoản và vào **Sảnh** (`/lobby`).

| Trang chủ | Bàn cờ "Chơi thử" sau 3 nước demo |
|---|---|
| ![Trang chủ Xiangqi Arena](docs/portfolio/assets/trang-chu.jpg) | ![Bàn cờ chế độ Chơi thử](docs/portfolio/assets/ban-ghi-practice.jpg) |

> **Minh bạch kiểm chứng** (21-12-2026): bản demo trả về HTTP 200; hai chế độ không cần đăng nhập
> ở trên đã mở thật và đi quân đúng luật trên trình duyệt — screenshot chụp trực tiếp từ bản deploy,
> dữ liệu trên màn "Chơi thử" là demo cục bộ. **Ván online có đối thủ thật chưa được kiểm chứng
> end-to-end trên production** trong lượt rà soát này (không tạo tài khoản mới); luồng chơi online —
> đặc biệt hoãn ván/chơi tiếp — được chứng minh bằng test chạy được trong repo, xem
> [docs/portfolio/adjourn-resume.md](docs/portfolio/adjourn-resume.md).

## Cấu trúc

| Thư mục | Nội dung | Owner (DECISION-06) |
|---|---|---|
| `apps/web` | Frontend Next.js | Ltk, Nhân |
| `apps/server` | Backend NestJS (REST + Socket.IO Gateway) | Kiệt (platform), Phát (GameService), Thịnh (Admin/Report/DB) |
| `packages/xiangqi-core` | Engine luật cờ thuần TypeScript – không import Nest/React/DB | Phát |
| `docs/` | Contract API/socket, quyết định kỹ thuật đi kèm code | Theo người viết |

## Bắt đầu

```bash
corepack enable          # bật pnpm đi kèm Node
pnpm install             # tự build luôn packages/xiangqi-core (postinstall)
```

> **Vì sao phải build engine?** `apps/web` và `apps/server` import `@xiangqi-arena/xiangqi-core` từ thư mục `dist/` (bản build, không commit lên git). `pnpm install` đã tự build sẵn. Nếu pull code engine mới mà **không** chạy lại `pnpm install`, `dist/` vẫn là bản cũ và web/server sẽ báo lỗi kiểu `has no exported member ...`. Khi đó chạy:
>
> ```bash
> pnpm build:core
> ```

### Mỗi lần bắt đầu làm task

```bash
git status                       # phải sạch; đang sửa dở thì: git stash
git checkout develop
git pull
pnpm install                     # cập nhật dependency + build lại engine
git checkout -b feature/XQA-<số>-<mô-tả-ngắn>
```

Không sửa code trực tiếp trên `develop`. Pull bị lỗi thì **đừng xoá repo clone lại**, chụp lỗi gửi nhóm; xem thêm [CONTRIBUTING.md](CONTRIBUTING.md).

Khởi chạy backend cùng PostgreSQL (cần Docker Desktop đang chạy):

```bash
Copy-Item apps\server\.env.example apps\server\.env # PowerShell; chỉ cần làm một lần
pnpm dev
```

`pnpm dev` khởi động PostgreSQL, áp dụng migration, seed tài khoản local rồi chạy NestJS. Xem [apps/server/README.md](apps/server/README.md) để biết tài khoản mẫu và lệnh database. Kiểm tra build/test bằng:

```bash
pnpm build
pnpm test
pnpm lint
```

Quy trình làm việc: xem [CONTRIBUTING.md](CONTRIBUTING.md).

## Đọc sâu (portfolio / phỏng vấn)

- [docs/portfolio/](docs/portfolio/) — mục lục bằng chứng kỹ thuật cho người đánh giá bên ngoài.
- [Hoãn ván online & chơi tiếp](docs/portfolio/adjourn-resume.md) — sơ đồ luồng theo source,
  ba race condition đã đóng, lệnh test đã chạy thật (server 15/15, web 4/4, không cần Docker).
- [Đóng góp cá nhân — Trần Gia Thịnh](docs/portfolio/contributions.md) — 3 vấn đề cụ thể kèm
  full commit URL; phân biệt rõ vai trò nhóm (bảng owner ở trên) với patch cá nhân.
