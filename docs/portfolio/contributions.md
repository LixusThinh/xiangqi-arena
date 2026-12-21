# Đóng góp cá nhân — Trần Gia Thịnh (@LixusThinh)

Hai tư cách cần tách bạch khi đọc mục này:

- **Vai trò dự án** (bảng ownership trong [README.md](../../README.md), theo DECISION-06): phụ trách
  **Admin / Report / DB** ở `apps/server`.
- **Patch cá nhân** bên dưới: những commit cụ thể chứng minh được — phần lớn nằm NGOÀI vai trò
  được phân công (game engine đồng bộ, CI, hiệu năng auth). Portfolio này đánh giá theo commit,
  không đánh giá theo header.

Tác giả các commit: `Lixus <lixus.studies@gmail.com>` và `Thinh Tran
<168801335+LixusThinh@users.noreply.github.com>` — cùng tài khoản GitHub
[@LixusThinh](https://github.com/LixusThinh) (đã đối chiếu `git log` trên nhánh `develop` và
trang commit công khai, HTTP 200, ngày 21-12-2026).

---

## 1) Ba race condition trong hoãn ván online

**Commit:** [92c9f05a](https://github.com/LixusThinh/xiangqi-arena/commit/92c9f05aed409dd59605bcc8b5fcef9a42ea531f)
(`fix(game): giữ đúng phòng, đồng hồ và kết nối khi hoãn ván online`, vào PR #60)

**Vấn đề:** tính năng hoãn ván (XQA-217) ban đầu cho phép ba kịch bản sai:
(a) hai người chơi cùng bấm vào lại ván hoãn trong khi một người còn treo ở phòng khác →
hai đồng hồ chạy song song, vi phạm ràng buộc R-06; (b) gửi hoãn đúng lúc cờ hết giờ →
ván bị hoãn dù đáng thua timeout; (c) đóng một tab khi ván đang hoãn → server coi như mất
kết nối và bật đồng hồ chờ xử thua.

**Thay đổi:** toàn bộ kiểm tra R-06 chuyển vào **cùng giao dịch ghi** với mức `Serializable`
và retry khi PostgreSQL báo xung đột viết P2034 ([room-occupancy.ts](../../apps/server/src/room/room-occupancy.ts)
mới); mọi claim trạng thái dùng `updateMany` có điều kiện `status + currentPly + turnStartedAt`
([game.service.ts](../../apps/server/src/game/game.service.ts)); presence tách
`removeSocket`/`startGrace` để chỉ tab cuối cùng của ván `ACTIVE` kích hoạt thời gian chờ
([presence.service.ts](../../apps/server/src/game/presence.service.ts),
[game.gateway.ts](../../apps/server/src/game/game.gateway.ts)); thêm cờ `resumeBlocked`
xuống UI. Phân tích chi tiết + sơ đồ: [adjourn-resume.md](adjourn-resume.md).

**Bằng chứng test:** +102 dòng server e2e
([game-adjourn.e2e.spec.ts](../../apps/server/test/game-adjourn.e2e.spec.ts)),
+29 dòng Playwright ([mvp.spec.ts](../../apps/e2e/tests/mvp.spec.ts)), cập nhật test giao diện
([MatchView.adjourn.spec.tsx](../../apps/web/tests/MatchView.adjourn.spec.tsx));
hợp đồng cập nhật cùng commit ([socket.md](../api/socket.md), [game.md](../api/game.md)).

## 2) Phát hành GitHub Release tự động, chống chạy hai lần

**Commit:** [8a925831](https://github.com/LixusThinh/xiangqi-arena/commit/8a9258315fd944a4ec370a6347009dc20027788a)
(`ci: tự động phát hành GitHub Release khi tạo tag phiên bản`, vào PR #61)

**Vấn đề:** release từng làm thủ công — tag `vX.Y.Z` tạo xong vẫn phải vào UI viết notes,
dễ quên hoặc tạo nhầm cho tag không phải phiên bản.

**Thay đổi:** workflow [release.yml](../../.github/workflows/release.yml) kích hoạt theo
`push.tags: v[0-9]*`: lọc tag đúng semver bằng regex (kể cả pre-release `1.2.3-rc.1`/build
metadata), `gh release create --verify-tag --generate-notes`, tag pre-release tự gắn
`--prerelease --latest=false`, release đã tồn tại thì **gi nguyên** (idempotent), có
`concurrency` theo ref và permission thu hẹp `contents: write`.

## 3) Login gặp server cold-start: mất round-trip thừa và thiếu phản hồi

**Commit:** [6de7a2e5](https://github.com/LixusThinh/xiangqi-arena/commit/6de7a2e5261e6a2c49faad7d6e2332e38f09177f)
(`perf(web): khởi động API sớm và giảm thời gian chờ đăng nhập`, vào PR #62)

**Vấn đề:** API deploy trên Render scale-to-zero; đăng nhập sau thời gian idle chờ cold-start
mà nút chỉ hiện spinner. Ngoài ra flow login gọi thêm `GET /auth/me` dù response đăng nhập đã
chứa `user` — một round-trip HTTP thừa trên chính critical path.

**Thay đổi:** [AuthGuard.tsx](../../apps/web/components/auth/AuthGuard.tsx) bắn `warmUpApi()`
(một fetch `/health`, fire-and-forget) **song song với hiển thị trang**, chạy đúng một lần
nhờ `useRef`; [AuthForm.tsx](../../apps/web/components/auth/AuthForm.tsx) bỏ call `/auth/me`,
thay bằng kiểm tra shape của payload đăng nhập (`isAuthUser` + TTL dương) trước khi lưu —
**giảm đúng một round-trip** trong flow; quá 3 giây gửi `role="status"` "Máy chủ có thể đang
khởi động lại…" giữ người dùng ở lại trang. Test cập nhật:
[AuthForm.spec.tsx](../../apps/web/tests/AuthForm.spec.tsx),
[AuthGuard.spec.tsx](../../apps/web/tests/AuthGuard.spec.tsx).

> Không có số đo latency trước/sau trên production cho thay đổi này — commit chỉ cam kết cơ chế
> (bớt 1 round-trip, warm-up song song, phản hồi sau 3s), không cam kết con thời gian.

---

## Bối cảnh: màn Sảnh nơi các patch này ngự trị

[**b474a7d**](https://github.com/LixusThinh/xiangqi-arena/commit/b474a7d6b6e4041d2ca01048bf6b3fffaea311b7)
(`feat(web): màn Sảnh /lobby`, XQA-70, squash-merge từ PR #44, 28-10-2026) đặt nền:
[Lobby.tsx](../../apps/web/components/lobby/Lobby.tsx) (~390 dòng hiện tại; ~350 dòng khi mới tạo) với danh sách phòng công khai tự
tải lại 3 giây, form tạo phòng (màu quân, thời gian `VN_STANDARD`/`ONLINE_RAPID`, riêng tư),
vào bằng mã, khóa tạo/vào khi đang ở phòng khác (R-06) — kèm 11 unit test
([Lobby.spec.tsx](../../apps/web/tests/Lobby.spec.tsx)) và chuyển E2E sang thao tác qua giao diện.
Các fix hoãn ván (mục 1) mở rộng đúng màn Sảnh này bằng khu vực "Ván đang hoãn của bạn".
