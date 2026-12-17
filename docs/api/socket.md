# Contract Socket.IO v0.3 — Game (XQA-75, XQA-91, XQA-93)

Kênh realtime cho ván cờ. Gateway chỉ là transport: mọi luật (đúng người, đúng lượt, `expectedPly`, luật đi quân, kết thúc ván) do `GameService` quyết — giống hệt REST `POST /matches/:id/moves` (`docs/api/game.md`, XQA-74).

> Phạm vi v0.2: `game:join`, `game:move`, `game:resign`, `game:draw-offer` / `draw-accept` / `draw-reject`, `game:update`, `game:end`, `game:draw-offered`, `game:draw-rejected`. v0.3 thêm `player:disconnected`, `player:reconnected` và giữ ván khi mất kết nối (XQA-93). v0.4 thêm đồng hồ do server tính (XQA-141): `game:update` / ack mang `clockRunning`, `redTimeLeftMs`, `blackTimeLeftMs`, `serverTime`; hết giờ → server tự phát `game:update` + `game:end` với `endReason: "TIMEOUT"` (xem `docs/api/game.md`). v0.5 thêm `webrtc:signal` cho video call (XQA-124, mục bên dưới). Chưa có: `room:*`.

## Kết nối

- URL: cùng origin/cổng với API (mặc định `http://localhost:3000`), namespace mặc định `/`.
- CORS: theo `WEB_ORIGINS` như REST.
- Xác thực: gửi access JWT trong `auth.token` lúc handshake. Luật kiểm giống `AuthJwtGuard` (chữ ký, hạn, phiên chưa logout – XQA-66).

```ts
import { io } from 'socket.io-client';
const socket = io(API_URL, { auth: { token: accessToken }, transports: ['websocket'] });
socket.on('connect_error', (err) => console.log(err.data?.code)); // AUTH_TOKEN_MISSING | AUTH_TOKEN_INVALID | AUTH_TOKEN_EXPIRED | AUTH_SESSION_REVOKED
```

Token hết hạn lúc đang kết nối: socket không bị ngắt ở v0.1. Khi FE refresh token xong thì `socket.auth.token = newToken` rồi `socket.disconnect().connect()`.

## Ack

Mọi event client → server dùng ack (callback hoặc `emitWithAck`):

```ts
type Ack<T> = { ok: true; data: T } | { ok: false; error: { code: string; message: string } };
```

`code` dùng lại mã lỗi REST của Game (`GAME_*`) + các mã riêng của socket bên dưới.

## Client → Server

### `game:join`

```jsonc
{ "matchId": "1" }        // hoặc
{ "roomCode": "K7MPQ2XA" }
```

- Thành công → `{ ok: true, data: GameState }` (GameState như `docs/api/game.md`, `yourColor` là màu của mình). Socket được vào phòng `match:<matchId>` để nhận `game:update`.
- Ván `WAITING` được bắt đầu khi người chơi join lần đầu (giống `GET /matches/:id`).
- Lỗi: `GAME_NOT_PLAYER` (không phải người chơi của ván), `GAME_NOT_FOUND`, `VALIDATION_ERROR`.

### `game:move`

```jsonc
{ "matchId": "1", "from": "h7", "to": "e7", "expectedPly": 0 }
```

- Phải `game:join` ván đó trước, không thì `GAME_NOT_JOINED`.
- Thành công → `{ ok: true, data: GameState }`, đồng thời server phát `game:update` cho mọi socket đã join (kể cả người vừa đi).
- Lỗi (thế cờ server **không đổi**): `GAME_NOT_PLAYER`, `GAME_NOT_ACTIVE`, `GAME_STALE_STATE`, `GAME_NOT_YOUR_TURN`, `GAME_ILLEGAL_MOVE`, `VALIDATION_ERROR`.
- Gửi trùng / 2 nước cùng lúc: chỉ 1 nước được ghi, nước còn lại nhận `GAME_STALE_STATE`.

### `game:adjourn`

```jsonc
{ "matchId": "1" }
```

- Chỉ người chơi trong ván, ván `ACTIVE`, và đối thủ đang mất kết nối (trong thời gian grace period).
- Nếu đã hết giờ, server phát `game:end` với lý do `TIMEOUT`.
- Nếu còn giờ, ván chuyển sang `ADJOURNED`, `turnStartedAt = null`, đồng hồ đứng, server phát `game:update`.
- Lỗi: `GAME_NOT_PLAYER`, `GAME_NOT_ACTIVE`, `OPPONENT_CONNECTED`, `GAME_NOT_JOINED`, `VALIDATION_ERROR`.

### `game:resign` (XQA-91)

```jsonc
{ "matchId": "1" }
```

- Phải `game:join` trước (`GAME_NOT_JOINED`). Gửi được cả khi không phải lượt mình.
- Thành công → ván `FINISHED`, đối thủ thắng, `endReason = "RESIGNATION"`; server phát `game:update` + `game:end`.
- Xác nhận "có chắc muốn xin thua" là việc của FE (XQA-92). Server không hỏi lại.
- Lỗi: `GAME_NOT_ACTIVE` (ván đã kết thúc), `GAME_NOT_PLAYER`, `VALIDATION_ERROR`.

### `game:draw-offer` · `game:draw-accept` · `game:draw-reject` (XQA-91)

Payload cả ba: `{ "matchId": "1" }`.

| Event | Ai gửi | Kết quả |
|---|---|---|
| `game:draw-offer` | người chơi bất kỳ | Tạo đề nghị chờ. `state.drawOffer = { by, atPly }`. Server phát `game:draw-offered { matchId, by, atPly }` + `game:update` |
| `game:draw-accept` | **đối thủ** của người đề nghị | Ván `FINISHED`, `result = "DRAW"`, `endReason = "DRAW_AGREEMENT"`; `game:update` + `game:end` |
| `game:draw-reject` | **đối thủ** của người đề nghị | Ván tiếp tục, `drawOffer = null`; `game:draw-rejected { matchId, by }` + `game:update` |

Lỗi riêng:

| Code | Khi nào |
|---|---|
| `GAME_DRAW_OFFER_PENDING` | Đã có một đề nghị đang chờ (của mình hoặc đối thủ) |
| `GAME_DRAW_OFFER_TOO_SOON` | Đề nghị trước của mình bị từ chối và mình chưa đi thêm nước nào (BR-DRAW-01) |
| `GAME_NO_DRAW_OFFER` | Đồng ý / từ chối khi không có đề nghị chờ |
| `GAME_DRAW_OFFER_OWN` | Tự đồng ý / từ chối đề nghị của chính mình |

Luật hệ thống (business rule, **đề xuất, chờ PM duyệt**, không phải luật Cờ Tướng):

- **BR-DRAW-01:** đề nghị bị từ chối thì người đó phải đi thêm ít nhất 1 nước mới được đề nghị lại. Chống spam popup.
- **BR-DRAW-02:** đối thủ đi quân thay vì trả lời → đề nghị hết hạn (`EXPIRED`). Người đề nghị tự đi quân thì đề nghị vẫn còn.
- Ván kết thúc bằng bất kỳ cách nào → đề nghị đang chờ chuyển `EXPIRED`.

REST tương đương (dự phòng, **không** phát event cho đối thủ): `POST /matches/:id/resign`, `/draw-offer`, `/draw-accept`, `/draw-reject` → `200` + GameState.

## Server → Client

### `game:update` — `GameState`

Phát sau mỗi nước hợp lệ. Mỗi socket nhận `yourColor` của chính user đó. FE nên **thay toàn bộ** state bằng payload này (không tự áp nước ở client).

### `game:end`

```jsonc
{
  "matchId": "1",
  "result": "DRAW",
  "endReason": "REPETITION",
  "endRule": "Điều 24.2 ...",
  "ratings": {
    "red": { "before": 1200, "after": 1200, "delta": 0 },
    "black": { "before": 1200, "after": 1200, "delta": 0 }
  }
}
```

Phát (sau `game:update`) khi ván chuyển `FINISHED`/`ABORTED`. `endReason` gồm cả `RESIGNATION`, `DRAW_AGREEMENT` (XQA-91). `ratings` chứa điểm Elo cập nhật của 2 bên (`null` nếu ván không tính Elo / `ABORTED`).

### `game:draw-offered` — `{ matchId, by: "RED" | "BLACK", atPly }`

Có đề nghị hòa mới. FE bên kia mở popup Đồng ý / Từ chối. Trạng thái chuẩn vẫn là `state.drawOffer` (reload trang vẫn thấy).

### `game:draw-rejected` — `{ matchId, by }`

`by` là người **từ chối**. FE của người đề nghị hiện toast.

## Chat trong ván online (XQA-29, FR-23)

### `chat:send`
Gửi tin nhắn trong ván đấu đang diễn ra.
```jsonc
{
  "matchId": "1",
  "content": "Xin chào đối thủ!"
}
```
- Điều kiện: người gửi là người chơi trong ván (`GAME_NOT_PLAYER`), ván đang `ACTIVE` (`GAME_NOT_ACTIVE`), nội dung sau trim từ 1–300 ký tự Unicode (`VALIDATION_ERROR`), rate limit tối đa 5 tin / 10 giây mỗi người (`CHAT_RATE_LIMITED`).
- Thành công: lưu DB bảng `chats`, server phát `chat:message` cho cả phòng `match:<id>`, ack trả về thông tin tin nhắn vừa gửi.

### `chat:message`
Phát cho cả phòng khi có tin nhắn mới hợp lệ.
```jsonc
{
  "id": "101",
  "matchId": "1",
  "senderId": "1",
  "senderName": "Kỳ Thủ Một",
  "content": "Xin chào đối thủ!",
  "createdAt": "2026-11-02T10:00:00.000Z"
}
```

### Lấy lại lịch sử chat
Gọi REST API:
`GET /matches/:id/chats` (cần Authorization Bearer của người chơi trong ván).
Trả về mảng tối đa 50 tin nhắn gần nhất theo thứ tự thời gian tăng dần (`ChatMessageView[]`).

## Mất kết nối và vào lại (XQA-93)

Khi socket **cuối cùng** của một người chơi rời ván đang `ACTIVE` (rớt mạng, reload, tắt tab), server giữ ván `RuleProfile.reconnectGraceSec` giây (seed: 60) và báo đối thủ.

### `player:disconnected` — `{ matchId, color, deadline, graceSec }`

`deadline` là ISO time hết hạn chờ. FE đối thủ hiện banner đếm ngược tới `deadline`. `GameState.disconnected = [{ color, deadline }]` cũng có trong `game:join` / `GET /matches/:id`, nên reload vẫn thấy.

### `player:reconnected` — `{ matchId, color }`

Người đó `game:join` lại trong hạn. Ack `game:join` trả GameState đầy đủ (thế cờ, lượt, đề nghị hòa…) để khôi phục bàn cờ.

### Hết hạn

- Người mất kết nối thua: `result` = đối thủ thắng, `endReason = "DISCONNECT"`; server phát `game:update` + `game:end`.
- Nếu cả hai mất kết nối trong hạn, server tự hoãn ván. Nếu đồng hồ của bên tới lượt đã hết, server chốt `TIMEOUT` trước khi hoãn.
- Ván kết thúc bằng cách khác trong lúc chờ (đối thủ xin thua, …) → hết hạn không làm gì.

Quy tắc khác:
- Mở nhiều tab: chỉ tính mất kết nối khi **tất cả** tab của người đó đã đóng. Khi ván đang hoãn, đóng tab không bật đồng hồ chờ.
- Ván đã `FINISHED`/`ABORTED`: rời đi không giữ ván.

**Giới hạn:** trạng thái chờ nằm trong RAM của một tiến trình server (`PresenceService`). Server khởi động lại thì mất đồng hồ chờ, ván vẫn `ACTIVE` và người chơi vào lại chơi tiếp được. Chạy nhiều instance cần Redis adapter + lưu presence vào Redis (ngoài phạm vi đồ án).

## Video call – signaling WebRTC (XQA-124)

Server chỉ **chuyển tiếp** tín hiệu giữa 2 người chơi của cùng ván; không đọc / lưu SDP, ICE. Hình + tiếng đi thẳng giữa 2 trình duyệt.

### Client → server: `webrtc:signal` — `{ matchId, kind, data? }`

- `kind` ∈ `call` · `accept` · `decline` · `offer` · `answer` · `ice` · `hangup`. `data`: SDP (`offer` / `answer`) hoặc ICE candidate (`ice`), tối đa 32 KB JSON.
- Phải `game:join` ván trước (chỉ người chơi join được) → nếu chưa: `GAME_NOT_JOINED`. Sai `kind` / quá lớn: `VALIDATION_ERROR`.
- Ack: `{ ok: true, data: { delivered } }` – số socket của đối thủ đã nhận. `delivered = 0` → đối thủ chưa mở màn ván.

### Server → client: `webrtc:signal` — `{ matchId, from: "RED" | "BLACK", kind, data }`

Chỉ gửi cho socket của người kia (tab khác của chính người gửi không nhận).

### Luồng (web `lib/use-video-call.ts`)

1. A bấm **Gọi** → mở camera/micro → gửi `call`. B thấy "Đối thủ đang gọi" → **Nhận** (gửi `accept`) hoặc **Từ chối** (`decline`).
2. A nhận `accept` → tạo `offer`; B trả `answer`; 2 bên gửi `ice` khi có candidate. Chỉ người gọi tạo offer; 2 bên cùng bấm Gọi thì Đỏ là người gọi.
3. Bên nào bấm **Kết thúc** / rời màn ván → `hangup`.

STUN/TURN cấu hình ở web: `NEXT_PUBLIC_ICE_SERVERS` = JSON mảng `RTCIceServer`. Mặc định chỉ STUN Google: chạy khi 2 máy cùng mạng / mạng nhà; mạng chặn kết nối thẳng (wifi trường, 4G) cần thêm TURN (XQA-125).

## Gợi ý luồng FE (XQA-76)

1. Vào trang ván: `GET /rooms/:code/match` để có state ban đầu (hoặc chỉ `game:join` với `roomCode`).
2. `game:join` → lưu `data` làm state.
3. Người chơi đi → `game:move` với `expectedPly = state.ply`; **không** đổi bàn cờ trước khi có kết quả.
   - `ok` → dùng `data` (hoặc đợi `game:update`, cùng nội dung).
   - lỗi → giữ nguyên bàn cờ, toast theo `error.code`; riêng `GAME_STALE_STATE` thì `game:join` lại để lấy state mới.
4. `game:update` → thay state. `game:end` → mở hộp thoại kết thúc.
5. Mất kết nối rồi `connect` lại → `game:join` lại (socket mới chưa ở trong phòng nào). Phải join lại trong `graceSec` giây, không thì bị xử thua (XQA-93).
6. Nhận `player:disconnected` → banner "Đối thủ mất kết nối" đếm ngược tới `deadline`; `player:reconnected` → tắt banner (XQA-94).
