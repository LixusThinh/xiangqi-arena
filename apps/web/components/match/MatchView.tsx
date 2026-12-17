'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { algebraicToSquare, Position, squareToAlgebraic } from '@xiangqi-arena/xiangqi-core';
import Board from '@/components/board/Board';
import Modal from '@/components/common/Modal';
import { AuthApiError, getStoredSession } from '@/lib/auth-api';
import {
  connectGame,
  END_REASON_LABELS,
  GAME_ERROR_MESSAGES,
  GameSocketError,
  type ConnectGame,
  type GameConnection,
  type GameEnd,
  type GameState,
  type PlayerColor,
} from '@/lib/game-socket';
import VideoCallPanel from '@/components/match/VideoCallPanel';
import MatchChatBox from '@/components/chat/MatchChatBox';
import ReportModal from '@/components/report/ReportModal';
import { useDisplayClock } from '@/lib/game-clock';
import PlayerBadge, { clockFor } from '@/components/match/PlayerBadge';
import { useVideoCall } from '@/lib/use-video-call';
import { ROOM_ERROR_MESSAGES, roomApi, type RoomDetail, type RoomMember } from '@/lib/room-api';
import { getAccessToken } from '@/lib/session';

/**
 * Màn ván cờ khi phòng đủ 2 người.
 * - XQA-71: vào ván, xoay bàn cờ theo màu của người đang xem.
 * - XQA-76: đi quân online qua socket (docs/api/socket.md). Bàn cờ CHỈ đổi theo state server gửi về:
 *   nước bị từ chối thì bàn cờ giữ nguyên + báo lỗi; nước của đối thủ tới qua game:update.
 * - XQA-92: nút Xin hòa / Xin thua. Xin thua có bước xác nhận; đề nghị hòa của đối thủ hiện popup
 *   Đồng ý / Từ chối. Popup dựa vào state.drawOffer của server nên reload trang vẫn thấy.
 * - XQA-94: reload / rớt mạng → tự vào lại ván (connectGame join lại khi socket nối lại); đối thủ mất kết nối
 *   → banner đếm ngược tới hạn chờ của server (state.disconnected, player:disconnected / player:reconnected).
 */
export default function MatchView({
  code,
  connect = connectGame,
}: {
  code: string;
  /** Cho test thay kết nối thật bằng bản giả. */
  connect?: ConnectGame;
}) {
  const router = useRouter();
  const [myId] = useState(() => getStoredSession()?.user.id ?? null);
  const [room, setRoom] = useState<RoomDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [game, setGame] = useState<GameState | null>(null);
  const [ended, setEnded] = useState<GameEnd | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [connected, setConnected] = useState(true);
  const [pending, setPending] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);
  const [confirmResign, setConfirmResign] = useState(false);
  const [confirmAdjourn, setConfirmAdjourn] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const connRef = useRef<GameConnection | null>(null);
  // Bản state của kết nối để hook video call đăng ký nhận tín hiệu khi kết nối sẵn sàng
  const [connection, setConnection] = useState<GameConnection | null>(null);
  const [sideTab, setSideTab] = useState<'chat' | 'video'>('chat');
  const [showReportModal, setShowReportModal] = useState(false);

  useEffect(() => {
    let cancelled = false;
    roomApi
      .get(code)
      .then((detail) => {
        if (cancelled) return;
        const isMember = detail.members.some((m) => m.id === myId);
        // Chưa đủ người hoặc không phải người chơi của phòng → quay lại màn Phòng chờ
        if (detail.status === 'WAITING' || !isMember) {
          router.replace(`/room/${encodeURIComponent(detail.code)}`);
          return;
        }
        setRoom(detail);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(
          err instanceof AuthApiError
            ? (ROOM_ERROR_MESSAGES[err.code] ?? err.message)
            : 'Không tải được ván cờ.',
        );
      });
    return () => {
      cancelled = true;
    };
  }, [code, myId, router]);

  // Kết nối socket sau khi biết chắc mình là người chơi của phòng.
  useEffect(() => {
    if (!room) return;
    let cancelled = false;
    let conn: GameConnection | null = null;
    (async () => {
      const token = await getAccessToken();
      if (cancelled) return;
      if (!token) {
        setError(GAME_ERROR_MESSAGES.AUTH_SESSION_REVOKED);
        return;
      }
      conn = connect(token);
      connRef.current = conn;
      setConnection(conn);
      conn.onUpdate((state) => {
        setGame(state);
        setSelected(null);
      });
      conn.onEnd(setEnded);
      conn.onDrawRejected(() => setNotice('Đối thủ đã từ chối đề nghị hòa.'));
      conn.onPlayerDisconnected(({ color, deadline }) =>
        setGame((g) =>
          g ? { ...g, disconnected: [...g.disconnected.filter((d) => d.color !== color), { color, deadline }] } : g,
        ),
      );
      conn.onPlayerReconnected(({ color }) =>
        setGame((g) => (g ? { ...g, disconnected: g.disconnected.filter((d) => d.color !== color) } : g)),
      );
      conn.onConnectionChange(setConnected);
      const state = await conn.join(room.code);
      if (!cancelled) setGame(state);
    })().catch((err: unknown) => {
      if (cancelled) return;
      setError(err instanceof GameSocketError ? (GAME_ERROR_MESSAGES[err.code] ?? err.message) : 'Không kết nối được ván đấu.');
    });
    return () => {
      cancelled = true;
      conn?.close();
      connRef.current = null;
      setConnection(null);
    };
  }, [room, connect]);

  // Hạn chờ của đối thủ (nếu đang mất kết nối) → đồng hồ đếm ngược chạy mỗi giây
  const opponentGone =
    game?.status === 'ACTIVE' ? (game.disconnected.find((d) => d.color !== game.yourColor) ?? null) : null;
  useEffect(() => {
    if (!opponentGone) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [opponentGone]);

  const clock = useDisplayClock(game);
  const call = useVideoCall(connection, game?.matchId ?? null, game?.yourColor ?? null);

  useEffect(() => {
    if (call.phase === 'incoming') {
      setSideTab('video');
    }
  }, [call.phase]);

  const position = useMemo(() => (game ? Position.fromFen(game.fen) : Position.initial()), [game]);
  const myTurn =
    !!game && game.status === 'ACTIVE' && game.turn !== null && game.turn === game.yourColor && !pending;
  const mySide = game?.yourColor === 'BLACK' ? 'b' : 'r';

  const validMoves = useMemo(() => {
    if (selected === null || !myTurn) return [];
    return position
      .generateLegalMoves()
      .filter((m) => m.from === selected)
      .map((m) => m.to);
  }, [position, selected, myTurn]);

  const sendMove = useCallback(
    async (from: number, to: number) => {
      const conn = connRef.current;
      if (!conn || !game) return;
      setPending(true);
      setNotice(null);
      try {
        const state = await conn.move({
          matchId: game.matchId,
          from: squareToAlgebraic(from),
          to: squareToAlgebraic(to),
          expectedPly: game.ply,
        });
        setGame(state);
      } catch (err) {
        const codeOf = err instanceof GameSocketError ? err.code : 'SOCKET_TIMEOUT';
        setNotice(GAME_ERROR_MESSAGES[codeOf] ?? (err as Error).message);
        // Thế cờ ở máy đã cũ (hoặc socket rớt phòng) → lấy lại state chuẩn từ server
        if (codeOf === 'GAME_STALE_STATE' || codeOf === 'GAME_NOT_JOINED') {
          conn.join(game.roomCode).then(setGame, () => undefined);
        }
      } finally {
        setPending(false);
        setSelected(null);
      }
    },
    [game],
  );

  /** Xin thua / xin hòa: giống đi quân, chỉ đổi màn hình theo state server trả về. */
  const runAction = useCallback(
    async (action: (conn: GameConnection, matchId: string) => Promise<GameState>) => {
      const conn = connRef.current;
      if (!conn || !game) return;
      setPending(true);
      setNotice(null);
      try {
        setGame(await action(conn, game.matchId));
      } catch (err) {
        const codeOf = err instanceof GameSocketError ? err.code : 'SOCKET_TIMEOUT';
        setNotice(GAME_ERROR_MESSAGES[codeOf] ?? (err as Error).message);
        // State ở máy đã cũ (đề nghị hết hạn, ván đã xong, socket rớt phòng) → lấy lại từ server
        if (codeOf !== 'SOCKET_TIMEOUT') {
          conn.join(game.roomCode).then(setGame, () => undefined);
        }
      } finally {
        setPending(false);
      }
    },
    [game],
  );

  const handleSquareClick = (sq: number) => {
    if (!myTurn) return;
    const piece = position.board[sq];
    if (selected === null || sq === selected) {
      setSelected(sq === selected ? null : piece && piece.color === mySide ? sq : null);
      return;
    }
    if (piece && piece.color === mySide) {
      setSelected(sq);
      return;
    }
    if (!validMoves.includes(sq)) {
      // Kiểm ở máy chỉ để báo nhanh; server vẫn là bên quyết định (BR-03)
      setNotice(GAME_ERROR_MESSAGES.GAME_ILLEGAL_MOVE);
      setSelected(null);
      return;
    }
    void sendMove(selected, sq);
  };

  if (error) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center gap-4 bg-slate-950 text-slate-100">
        <p role="alert" className="text-rose-200">{error}</p>
        <Link href="/lobby" className="text-sm text-amber-300 underline">Về Sảnh</Link>
      </main>
    );
  }
  if (!room) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-950 text-sm text-slate-400">
        Đang vào ván…
      </main>
    );
  }

  const me = room.members.find((m) => m.id === myId) ?? null;
  const opponent = room.members.find((m) => m.id !== myId) ?? null;
  const orientation = (game?.yourColor ?? me?.color) === 'BLACK' ? 'b' : 'r';
  const lastMove = game?.lastMove
    ? { from: algebraicToSquare(game.lastMove.from), to: algebraicToSquare(game.lastMove.to) }
    : null;
  const isEnded = (s?: string) => s === 'FINISHED' || s === 'ABORTED';
  const endInfo = ended ?? (game && isEnded(game.status) ? game : null);
  const active = game?.status === 'ACTIVE' && endInfo === null;
  const isAdjourned = game?.status === 'ADJOURNED' && endInfo === null;
  const offer = active ? (game?.drawOffer ?? null) : null;
  const myOffer = offer !== null && offer.by === game?.yourColor;
  const incomingOffer = offer !== null && !myOffer;

  // Lấy màu từ state socket (game.yourColor), cùng nguồn với statusText và orientation, không lấy room.members.
  const opponentColor: PlayerColor | null =
    game?.yourColor === 'RED' ? 'BLACK' : game?.yourColor === 'BLACK' ? 'RED' : null;
  const meToMove = active && game?.turn != null && game.turn === game.yourColor;
  const opponentToMove = active && game?.turn != null && game.yourColor != null && game.turn !== game.yourColor;

  return (
    <main className="min-h-screen bg-slate-950 px-4 py-4 text-slate-100">
      <div className="mx-auto w-full max-w-6xl lg:w-fit">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs uppercase tracking-widest text-slate-400">Xiangqi Arena · Phòng {room.code}</p>
            <h1 className="truncate text-2xl font-extrabold text-amber-300">{room.name}</h1>
          </div>
          {!active && (
            <nav className="flex items-center gap-4 text-sm">
              <Link href="/lobby" className="flex min-h-[40px] sm:min-h-0 items-center text-slate-300 underline hover:text-amber-200">
                Về Sảnh
              </Link>
              <Link href="/history" className="flex min-h-[40px] sm:min-h-0 items-center text-slate-300 underline hover:text-amber-200">
                Lịch sử ván
              </Link>
              {game && (
                <button
                  type="button"
                  onClick={() => setShowReportModal(true)}
                  className="flex min-h-[40px] sm:min-h-0 items-center font-medium text-rose-300 hover:text-rose-200"
                >
                  🚩 Báo cáo đối thủ
                </button>
              )}
            </nav>
          )}
        </header>

        {/*
          Điện thoại: đối thủ → bàn cờ → mình → trạng thái, nút, gọi video (giống app cờ: bàn cờ ở giữa 2 người).
          Laptop (lg): bàn cờ bên trái chiếm 2 hàng; cột phải: đối thủ ở trên, phần còn lại bên dưới, mình ở đáy.
        */}
        <div className="mx-auto mt-4 grid w-full max-w-[560px] gap-3 lg:max-w-none lg:grid-cols-[auto_20rem] lg:grid-rows-[auto_1fr] lg:gap-x-5">
          <div className="flex flex-col gap-3 lg:col-start-2 lg:row-start-1">
            <PlayerBadge member={opponent} toMove={opponentToMove} clockMs={clockFor(clock, opponentColor)} />
              {!connected && (
                <p role="alert" className="fixed inset-x-3 top-3 z-40 rounded-2xl lg:static border border-amber-400/50 bg-amber-950/95 px-4 py-3 text-sm text-amber-100 shadow-lg">
                  Mất kết nối máy chủ, đang thử kết nối lại… Vào lại trong 60 giây để không bị xử thua.
                </p>
              )}
              {opponentGone && (
                <div
                  data-testid="opponent-disconnected"
                  aria-live="polite"
                  className="fixed inset-x-3 top-3 z-40 rounded-2xl lg:static border border-sky-400/40 bg-sky-950/95 px-4 py-3 text-sm text-sky-100 shadow-lg flex flex-wrap items-center justify-between gap-3"
                >
                  <div>
                    Đối thủ mất kết nối. Nếu không vào lại sau{' '}
                    <strong>{Math.max(0, Math.ceil((Date.parse(opponentGone.deadline) - now) / 1000))} giây</strong>, bạn được xử thắng.
                  </div>
                  <button
                    type="button"
                    onClick={() => setConfirmAdjourn(true)}
                    disabled={pending}
                    className="shrink-0 rounded-xl bg-sky-600 hover:bg-sky-500 px-3 py-1.5 text-xs font-semibold text-white shadow-sm disabled:opacity-40"
                  >
                    Lưu ván & hoãn
                  </button>
                </div>
              )}
              {isAdjourned && (
                <p
                  data-testid="adjourned-banner"
                  aria-live="polite"
                  className="fixed inset-x-3 top-3 z-40 rounded-2xl lg:static border border-amber-400/50 bg-amber-950/95 px-4 py-3 text-sm text-amber-100 shadow-lg"
                >
                  {game.resumeBlocked
                    ? 'Ván đang hoãn vì có người đang ở phòng khác. Khi cả hai đã rời phòng khác, hãy tải lại trang để chơi tiếp.'
                    : 'Ván đang hoãn – chờ đối thủ vào để đánh tiếp'}
                </p>
              )}

          </div>

          {/* Bàn cờ co theo chiều cao màn hình để không phải cuộn (khung bàn 2.5D rộng/cao ≈ 1.12, xem BOARD_ASPECT) */}
          <div className="w-full lg:col-start-1 lg:row-span-2 lg:row-start-1 lg:w-[clamp(20rem,calc((100dvh-6.5rem)*1.12),620px)]">
            <Board
              position={position}
              orientation={orientation}
              selectedSquare={selected}
              validMoves={validMoves}
              lastMove={lastMove}
              onSquareClick={handleSquareClick}
              className="w-full"
            />
          </div>

          <div className="flex flex-col gap-3 lg:col-start-2 lg:row-start-2">
            <div className="order-first lg:order-last lg:mt-auto">
              <PlayerBadge member={me} isMe toMove={meToMove} clockMs={clockFor(clock, game?.yourColor ?? null)} />
            </div>
            <section className="rounded-3xl border border-slate-800 bg-slate-900/40 p-4">
              <p className="text-xs uppercase tracking-widest text-slate-500">Trạng thái ván</p>
              <div role="status" className="mt-1">
                <span className={`block text-base font-semibold ${game?.inCheck && active ? 'text-rose-300' : 'text-slate-100'}`}>
                  {statusText(game, me)}
                </span>
                <span className="mt-1 block text-xs text-slate-400">
                  {me?.color ? `Bạn cầm quân ${me.color === 'RED' ? 'Đỏ' : 'Đen'}` : ''}
                  {me?.color && game ? ' · ' : ''}
                  {game ? `Đã đi ${game.ply} nửa nước` : ''}
                </span>
              </div>
              {notice && (
                <p data-testid="move-notice" className="mt-3 rounded-xl bg-rose-500/10 px-3 py-2 text-sm text-rose-300">
                  {notice}
                </p>
              )}
            </section>

            <div className="order-2 flex flex-col gap-2 lg:order-none">
              <div className="flex rounded-xl border border-slate-800 bg-slate-900/60 p-0.5 text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => setSideTab('chat')}
                  className={`flex-1 rounded-lg py-1.5 transition ${
                    sideTab === 'chat'
                      ? 'bg-amber-500 font-bold text-slate-950 shadow'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  💬 Trò chuyện
                </button>
                <button
                  type="button"
                  onClick={() => setSideTab('video')}
                  className={`flex-1 rounded-lg py-1.5 transition ${
                    sideTab === 'video'
                      ? 'bg-amber-500 font-bold text-slate-950 shadow'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  📹 Gọi video
                </button>
              </div>

              {game && (
                <>
                  <div className={sideTab === 'chat' ? 'block' : 'hidden'}>
                    <MatchChatBox
                      matchId={game.matchId}
                      isFinished={!active}
                      lockedLabel={isAdjourned ? 'Ván đang hoãn' : undefined}
                      connection={connection}
                      currentUserId={myId}
                    />
                  </div>
                  <div className={sideTab === 'video' ? 'block' : 'hidden'}>
                    <VideoCallPanel
                      opponentName={opponent?.displayName ?? 'Đối thủ'}
                      selfName={me?.displayName ?? 'Bạn'}
                      status={call.phase}
                      micOn={call.micOn}
                      camOn={call.camOn}
                      opponentStream={call.remoteStream}
                      localStream={call.localStream}
                      error={call.error}
                      onToggleMic={call.toggleMic}
                      onToggleCam={call.toggleCam}
                      onEndCall={call.hangup}
                      onStartCall={() => void call.start()}
                      onAccept={() => void call.accept()}
                      onDecline={call.decline}
                      // Màn lớn: khung video co theo chiều cao cửa sổ để cả cột vừa 1366×650 không phải cuộn
                      videoClassName="aspect-video w-full lg:aspect-auto lg:h-[clamp(6rem,calc(100dvh-34rem),11rem)]"
                    />
                  </div>
                </>
              )}
            </div>

            <div className="order-1 lg:order-none">
              {(active || isAdjourned) && (
                <div className="flex flex-col gap-2">
                  {myOffer && (
                    <span data-testid="draw-offer-sent" className="text-xs text-slate-400">
                      Đã gửi đề nghị hòa, chờ đối thủ trả lời…
                    </span>
                  )}
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={pending || offer !== null || isAdjourned}
                      onClick={() => void runAction((conn, id) => conn.offerDraw(id))}
                      className="flex min-h-[40px] items-center justify-center rounded-xl border border-slate-700 px-3 py-2.5 sm:py-2 text-sm font-semibold text-slate-200 hover:border-amber-400/60 hover:text-amber-200 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      🤝 Xin hòa
                    </button>
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => setConfirmResign(true)}
                      className="flex min-h-[40px] items-center justify-center rounded-xl border border-rose-500/40 px-3 py-2.5 sm:py-2 text-sm font-semibold text-rose-300 hover:bg-rose-500/10 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      🏳️ Xin thua
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowReportModal(true)}
                    className="flex min-h-[36px] items-center justify-center rounded-xl border border-slate-800 text-xs text-slate-400 transition hover:border-rose-500/40 hover:text-rose-300"
                  >
                    🚩 Báo cáo đối thủ
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
      <Modal
        isOpen={(active || isAdjourned) && confirmResign}
        title="Xin thua?"
        message="Bạn chắc chắn muốn xin thua? Đối thủ sẽ được xử thắng và không thể hoàn tác."
        confirmText="Xin thua"
        cancelText="Chơi tiếp"
        onConfirm={() => {
          setConfirmResign(false);
          void runAction((conn, id) => conn.resign(id));
        }}
        onCancel={() => setConfirmResign(false)}
      />
      <Modal
        isOpen={active && confirmAdjourn}
        title="Hoãn ván đấu?"
        message="Bạn chắc chắn muốn lưu thế cờ và hoãn ván đấu này? Khi đối thủ quay lại, cả hai có thể vào chơi tiếp."
        confirmText="Lưu ván & hoãn"
        cancelText="Chơi tiếp"
        onConfirm={() => {
          setConfirmAdjourn(false);
          void runAction((conn, id) => conn.adjourn(id));
        }}
        onCancel={() => setConfirmAdjourn(false)}
      />
      <Modal
        isOpen={incomingOffer && !confirmResign && !pending}
        title="Đối thủ đề nghị hòa"
        message="Đồng ý thì ván kết thúc với kết quả Hòa. Từ chối thì ván tiếp tục."
        confirmText="Đồng ý hòa"
        cancelText="Từ chối"
        onConfirm={() => void runAction((conn, id) => conn.answerDraw(id, true))}
        onCancel={() => void runAction((conn, id) => conn.answerDraw(id, false))}
      />
      <Modal
        isOpen={endInfo !== null && !showReportModal}
        title="Ván đấu kết thúc"
        message={endInfo ? endMessage(endInfo, game?.yourColor ?? me?.color) : ''}
        confirmText="Về Sảnh"
        cancelText="Báo cáo đối thủ"
        onConfirm={() => router.push('/lobby')}
        onCancel={() => setShowReportModal(true)}
      />
      {game && (
        <ReportModal
          isOpen={showReportModal}
          matchId={game.matchId}
          opponentName={opponent?.displayName ?? 'đối thủ'}
          onClose={() => setShowReportModal(false)}
        />
      )}
    </main>
  );
}

function statusText(game: GameState | null, me: RoomMember | null): string {
  if (!game) return 'Đang kết nối ván…';
  if (game.status === 'ADJOURNED') return 'Ván đang hoãn';
  if (game.status !== 'ACTIVE') return 'Ván đấu đã kết thúc';
  const turnName = game.turn === 'RED' ? 'Đỏ' : 'Đen';
  const check = game.inCheck ? ' · CHIẾU!' : '';
  return game.turn === (game.yourColor ?? me?.color) ? `Đến lượt bạn (${turnName})${check}` : `Đến lượt đối thủ (${turnName})${check}`;
}

function endMessage(end: Pick<GameEnd, 'result' | 'endReason' | 'endRule' | 'ratings'>, color?: PlayerColor | null): string {
  const who =
    end.result === 'RED_WIN' ? 'Đỏ thắng' : end.result === 'BLACK_WIN' ? 'Đen thắng' : end.result === 'DRAW' ? 'Hòa' : 'Ván kết thúc';
  const reason = end.endReason ? (END_REASON_LABELS[end.endReason] ?? end.endReason) : null;
  const base = [who, reason, end.endRule].filter(Boolean).join(' — ') + '.';
  const change = color === 'RED' ? end.ratings?.red : color === 'BLACK' ? end.ratings?.black : null;
  if (!change) return base;
  const deltaStr = change.delta > 0 ? `+${change.delta}` : `${change.delta}`;
  return `${base} (${deltaStr})`;
}
