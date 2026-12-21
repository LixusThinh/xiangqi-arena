# Hoãn ván online & chơi tiếp — luồng kỹ thuật (theo source)

Tính năng: khi đối thủ mất kết nối, người chơi có thể **hoãn** ván (`ADJOURNED`) thay vì đợi xử thua;
cả hai vào lại thì ván **tiếp tục đúng thế cờ, đúng lượt, đúng đồng hồ**. Tài liệu này mô tả luồng
đã được sửa trong commit
[92c9f05a](https://github.com/LixusThinh/xiangqi-arena/commit/92c9f05aed409dd59605bcc8b5fcef9a42ea531f),
mọi mắt xích đều link tới code trong repo.

- Hợp đồng nghiệp vụ: [socket.md → game:adjourn](../api/socket.md) · [game.md → Hoãn ván online](../api/game.md)
- Luật liên quan: R-06 (mỗi người chỉ chơi một phòng), XQA-217, BR-RECON-01

## Vòng đời ván

```mermaid
stateDiagram-v2
    [*] --> ACTIVE
    ACTIVE --> FINISHED : xin thua, xin hòa, hết giờ
    ACTIVE --> ADJOURNED : game-adjourn hoặc server tự hoãn<br/>claim đúng status + currentPly + turnStartedAt
    ADJOURNED --> ACTIVE : cả hai vào lại, R-06 sạch<br/>turnStartedAt = now
    ADJOURNED --> ADJOURNED : resumeBlocked khi một người bận phòng khác
    ADJOURNED --> FINISHED : xin thua khi đang hoãn
    note right of ACTIVE
        Hết giờ được ưu tiên xử TRƯỚC khi hoãn.
        finishIfFlagged chạy bằng cùng mốc thời gian
        với việc đóng băng đồng hồ — cờ đã rơi là
        TIMEOUT + game:end, không có "hoãn muộn".
    end note
```

## Bắt tay chơi tiếp (sequence)

```mermaid
sequenceDiagram
    participant C as Client Đen
    participant GW as game.gateway
    participant GS as GameService
    participant DB as PostgreSQL

    C->>GW: game:join (ván ADJOURNED)
    GW->>GS: resumeAdjourned(state, user)
    Note over GS,DB: roomTransaction: Serializable,<br/>retry P2034 tối đa 3 lần
    GS->>DB: findActiveMembership cho cả hai người (R-06)
    alt một người bận phòng khác
        GS-->>C: ADJOURNED + resumeBlocked<br/>(banner trong MatchView.tsx)
    else cả hai đã vào và rảnh
        GS->>DB: ADJOURNED → ACTIVE, turnStartedAt = now
        GS-->>C: chơi tiếp đúng thế, đúng lượt, đúng đồng hồ
    end
```

## Ba race đã đóng trong commit 92c9f05a

### 1 · Hai đồng hồ song song khi chơi tiếp (vi phạm R-06)

Hai bên cùng `game:join` ván hoãn trong lúc một người còn treo ở phòng khác (WAITING/PLAYING)
→ ván cũ chạy lại song song với ván mới, hai đồng hồ cùng đếm.

**Sửa:** kiểm tra R-06 cho **cả hai** người chơi nằm **trong cùng giao dịch ghi**, cách ly
`Serializable`, đọc lại khi PostgreSQL báo xung đột viết P2034 —
[room-occupancy.ts](../../apps/server/src/room/room-occupancy.ts) ·
[resumeAdjourned](../../apps/server/src/game/game.service.ts).

### 2 · Hoãn đúng lúc cờ hết giờ

Gửi `game:adjourn` đúng lúc đồng hồ bên tới lượt đã cạn → ván bị hoãn dù đã thua timeout.

**Sửa:** `finishIfFlagged` chạy **trước** khi đóng băng, dùng chung một mốc `now`; claim
`updateMany` có điều kiện `status + currentPly + turnStartedAt` nên request thua/hoãn tranh
nhau chỉ một thắng — [game.service.ts](../../apps/server/src/game/game.service.ts).

### 3 · Đóng một tab khi đang hoãn bị coi là mất kết nối

Presence đếm nhầm tab cuối, bật đồng hồ chờ forfeit, vô hiệu hóa tab còn lại.

**Sửa:** tách `removeSocket` (bỏ đúng một tab) khỏi `startGrace` (chỉ đếm ngược khi tab cuối
cùng rời và ván còn `ACTIVE`) —
[presence.service.ts](../../apps/server/src/game/presence.service.ts) ·
[game.gateway.ts](../../apps/server/src/game/game.gateway.ts).

Giao diện khóa tương ứng: ván hoãn **không đi được quân, xin hòa bị disable nhưng xin thua vẫn
được**, trạng thái hiển thị "Ván đang hoãn" chứ không phải "Ván đấu đã kết thúc"
([MatchView.tsx](../../apps/web/components/match/MatchView.tsx));
Sảnh liệt kê ván hoãn qua `GET /me/adjourned-matches`
([Lobby.tsx](../../apps/web/components/lobby/Lobby.tsx) ·
[room-api.ts](../../apps/web/lib/room-api.ts)).

## Test — người đọc chạy được không cần Docker

Lớp server e2e dùng [in-memory Prisma fake](../../apps/server/test/support/in-memory-prisma.ts)
nên chạy độc lập, không cần PostgreSQL thật. Lần đầu trên máy mới cần sinh Prisma Client
(`@prisma/client` thiếu enum nếu chưa generate):

```bash
corepack pnpm install
corepack pnpm --filter @xiangqi-arena/server prisma:generate
corepack pnpm --filter @xiangqi-arena/server test game-adjourn
corepack pnpm --filter @xiangqi-arena/web test MatchView.adjourn
corepack pnpm --filter @xiangqi-arena/web test Lobby.adjourn
```

Lệnh thứ nhất cài workspace (postinstall tự build engine), lệnh thứ hai sinh Prisma Client —
thiếu nó jest báo thiếu enum. Ba lệnh sau tương ứng 15 ca luồng hoãn/chơi tiếp phía server,
hành vi giao diện ván hoãn, và danh sách ván hoãn ở Sảnh.

(đã chạy thật trên Windows, Node v24.22.1, pnpm 9.15.0 qua corepack ngày 21-12-2026:
server 15/15 pass, web 4/4 pass)

([game-adjourn.e2e.spec.ts](../../apps/server/test/game-adjourn.e2e.spec.ts) ·
[MatchView.adjourn.spec.tsx](../../apps/web/tests/MatchView.adjourn.spec.tsx) ·
[Lobby.adjourn.spec.tsx](../../apps/web/tests/Lobby.adjourn.spec.tsx))

**Một kịch bản đáng đọc nhất** — ca
`R-06: Đỏ giữ tab cũ nhưng đang chơi ván khác, Đen vào lại không làm chạy hai đồng hồ`
trong [game-adjourn.e2e.spec.ts](../../apps/server/test/game-adjourn.e2e.spec.ts):

1. Đỏ–Đen đang đánh, Đen rớt mạng, Đỏ hoãn ván → `ADJOURNED`, đồng hồ đóng băng.
2. Đỏ vào phòng khác đánh ván mới, chưa xong.
3. Đen mở lại ván cũ: server **từ chối chạy** — ack trả `ADJOURNED + resumeBlocked: true`,
   `turnStartedAt` vẫn `null`, và trong DB đúng **một** ván `ACTIVE` tồn tại.
4. Đỏ thua ván kia → Đen gửi `game:join` lần nữa → ván chạy tiếp `ACTIVE` với
   `clockRunning: RED`, đúng lượt đã hoãn.

Kịch bản này cũng có ở tầng Playwright end-to-end
([mvp.spec.ts → "hoãn nhiều tab, giữ ván khi bận phòng khác rồi chơi tiếp đúng lượt"](../../apps/e2e/tests/mvp.spec.ts))
và ở tầng giao diện ([test case `resumeBlocked` trong MatchView.adjourn.spec.tsx](../../apps/web/tests/MatchView.adjourn.spec.tsx)).

## Giới hạn đã ghi nhận

Presence nằm trong RAM một tiến trình server — khởi động lại mất đồng hồ chờ, ván vẫn
`ADJOURNED` và vào lại được. Hướng khắc phục (Redis adapter) được ghi rõ là ngoài phạm vi đồ án
trong [socket.md](../api/socket.md#mất-kết-nối-và-vào-lại-xqa-93).
