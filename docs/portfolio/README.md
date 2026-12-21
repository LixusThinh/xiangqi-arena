# Bằng chứng kỹ thuật — hồ sơ Xiangqi Arena

Tài liệu dành cho người đánh giá kỹ thuật (đọc độc lập với code). Trang chính của repo:
[README.md](../../README.md).

| Tài liệu | Trả lời câu hỏi |
|---|---|
| [adjourn-resume.md](adjourn-resume.md) | Luồng đồng bộ phức tạp nhất của dự án hoạt động thế nào, race nào đã được đóng, test ở đâu — kèm sơ đồ Mermaid theo source và lệnh chạy test đã kiểm chứng. |
| [contributions.md](contributions.md) | Đóng góp cá nhân của Trần Gia Thịnh ([@LixusThinh](https://github.com/LixusThinh)) — 3 vấn đề cụ thể, mỗi cái link tới full commit URL trên GitHub và file test tương ứng. |
| [assets/](assets/) | Screenshot sản phẩm thật từ bản deploy công khai. |

## Nguồn tham chiếu nhanh trong repo

- **Demo công khai:** <https://xiangqi-arena-web.vercel.app> (kiểm tra HTTP 200 ngày 21-12-2026).
- **Hợp đồng API/socket:** [docs/api/](../api/) — riêng luồng hoãn ván:
  [game.md](../api/game.md), [socket.md](../api/socket.md).
- **Engine luật cờ thuần TS:** [packages/xiangqi-core](../../packages/xiangqi-core) với
  [specs](../engine/rules-and-movegen-spec.md) và [fixture report](../qa/XQA-47-rules-fixture-report.md).
- **Kiểm thử:** unit/integration (`apps/web/tests`, `apps/server/test`, `packages/xiangqi-core`)
  và hệ thống ([docs/qa/](../qa/)), Playwright E2E ([apps/e2e](../../apps/e2e)).
- **CI:** [workflows](../../.github/workflows) — build/test, release tự động theo tag
  ([release.yml](../../.github/workflows/release.yml)).
- **Quy trình nhóm:** [CONTRIBUTING.md](../../CONTRIBUTING.md), [docs/project/](../project/).

## Ảnh trong thư mục này

- **`assets/trang-chu.jpg`** — Trang chủ demo, hero kèm bàn cờ khai cuộc động.
  Nguồn: chụp từ `https://xiangqi-arena-web.vercel.app/` ngày 21-12-2026 (Chromium, viewport ~1280px).
- **`assets/ban-ghi-practice.jpg`** — Bàn cờ "/practice" sau 3 nước demo (Pháo 2 bình 5, Mã 8 tấn 7,
  Mã 2 tấn 3): ô đi gần nhất được highlight, panel trạng thái "Đến lượt Đen".
  Nguồn: chụp từ cùng bản deploy; chế độ "2 người 1 máy" chạy hoàn toàn cục bộ — không tạo tài khoản,
  không phát sinh hoạt động công khai; tên hai kỳ thủ là dữ liệu demo có sẵn của trang.
