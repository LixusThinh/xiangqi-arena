import { Injectable, OnModuleDestroy } from '@nestjs/common';

/** Người chơi đang mất kết nối khỏi một ván (XQA-93). */
export interface DisconnectInfo {
  userId: string;
  /** Thời điểm hết hạn chờ; quá mốc này mà chưa vào lại thì bị xử thua (FR-22). */
  deadline: Date;
}

interface Entry {
  /** Số socket đang mở của user này trong ván (nhiều tab = nhiều socket). */
  sockets: number;
  disconnect: (DisconnectInfo & { timer: NodeJS.Timeout }) | null;
}

/**
 * Theo dõi ai đang kết nối vào ván nào, giữ ván trong thời gian chờ khi một người rớt mạng.
 *
 * Lưu trong RAM của tiến trình server: đủ cho 1 instance (phạm vi đồ án). Chạy nhiều instance cần chuyển
 * sang Redis (docs/api/socket.md mục giới hạn). Server khởi động lại thì mất đồng hồ chờ: ván ACTIVE
 * đang chờ sẽ không tự xử thua, người chơi vào lại vẫn chơi tiếp được.
 */
@Injectable()
export class PresenceService implements OnModuleDestroy {
  private readonly matches = new Map<string, Map<string, Entry>>();

  /** Một socket của user vào ván. Trả về true nếu user đang trong thời gian chờ và vừa vào lại. */
  connect(matchId: string, userId: string): boolean {
    const entry = this.entry(matchId, userId);
    entry.sockets++;
    if (!entry.disconnect) return false;
    clearTimeout(entry.disconnect.timer);
    entry.disconnect = null;
    return true;
  }

  /** Bỏ đúng một tab trước khi đọc DB. Chỉ tab cuối mới cần xét thời gian chờ. */
  removeSocket(matchId: string, userId: string): boolean {
    const players = this.matches.get(matchId);
    const entry = players?.get(userId);
    if (!players || !entry || entry.sockets === 0) return false;
    entry.sockets--;
    if (entry.sockets > 0) return false;
    players.delete(userId);
    if (players.size === 0) this.matches.delete(matchId);
    return true;
  }

  /** Chỉ ván ACTIVE mới giữ người chơi mất kết nối trong thời gian chờ. */
  startGrace(
    matchId: string,
    userId: string,
    graceMs: number,
    onExpire: () => void,
  ): DisconnectInfo | null {
    const entry = this.entry(matchId, userId);
    // Người chơi có thể đã vào lại trong lúc gateway đọc trạng thái ván.
    if (entry.sockets > 0 || entry.disconnect) return null;
    const deadline = new Date(Date.now() + graceMs);
    const timer = setTimeout(() => {
      entry.disconnect = null;
      onExpire();
    }, graceMs);
    timer.unref?.();
    entry.disconnect = { userId, deadline, timer };
    return { userId, deadline };
  }

  /** Những người chơi đang mất kết nối của một ván (dùng để dựng GameState). */
  disconnected(matchId: string): DisconnectInfo[] {
    const players = this.matches.get(matchId);
    if (!players) return [];
    const list: DisconnectInfo[] = [];
    for (const entry of players.values()) {
      if (entry.disconnect) list.push({ userId: entry.disconnect.userId, deadline: entry.disconnect.deadline });
    }
    return list;
  }

  isDisconnected(matchId: string, userId: string): boolean {
    return this.matches.get(matchId)?.get(userId)?.disconnect != null;
  }

  /**
   * Đếm số user đang online (có ít nhất 1 socket đang kết nối vào một ván).
   */
  countOnlineUsers(): number {
    const userIds = new Set<string>();
    for (const players of this.matches.values()) {
      for (const [userId, entry] of players.entries()) {
        if (entry.sockets > 0) {
          userIds.add(userId);
        }
      }
    }
    return userIds.size;
  }

  /** Hoãn ván: hủy mọi hẹn giờ mất kết nối của ván nhưng vẫn giữ số socket đang mở. */
  clearTimers(matchId: string): void {
    const players = this.matches.get(matchId);
    if (!players) return;
    for (const [userId, entry] of players) {
      if (entry.disconnect) clearTimeout(entry.disconnect.timer);
      entry.disconnect = null;
      if (!entry.sockets) players.delete(userId);
    }
    if (!players.size) this.matches.delete(matchId);
  }

  hasBothPlayersConnected(matchId: string, redPlayerId: string, blackPlayerId: string): boolean {
    const players = this.matches.get(matchId);
    if (!players) return false;
    const redSockets = players.get(redPlayerId)?.sockets ?? 0;
    const blackSockets = players.get(blackPlayerId)?.sockets ?? 0;
    return redSockets > 0 && blackSockets > 0;
  }

  /** Ván kết thúc: hủy mọi đồng hồ chờ, quên ván. */
  clear(matchId: string): void {
    const players = this.matches.get(matchId);
    if (!players) return;
    for (const entry of players.values()) {
      if (entry.disconnect) clearTimeout(entry.disconnect.timer);
    }
    this.matches.delete(matchId);
  }

  onModuleDestroy(): void {
    for (const matchId of [...this.matches.keys()]) this.clear(matchId);
  }

  private entry(matchId: string, userId: string): Entry {
    let players = this.matches.get(matchId);
    if (!players) {
      players = new Map();
      this.matches.set(matchId, players);
    }
    let entry = players.get(userId);
    if (!entry) {
      entry = { sockets: 0, disconnect: null };
      players.set(userId, entry);
    }
    return entry;
  }
}
