import { MatchStatus, Prisma, RoomStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

/** R-06: phòng có ván hoãn không giữ chỗ của người chơi. */
export function findActiveMembership(tx: Prisma.TransactionClient, userIds: bigint[]) {
  return tx.roomMember.findFirst({
    where: {
      userId: { in: userIds },
      room: {
        status: { in: [RoomStatus.WAITING, RoomStatus.PLAYING] },
        matches: { none: { status: MatchStatus.ADJOURNED } },
      },
    },
    select: { room: { select: { roomCode: true } } },
  });
}

/**
 * Tạo phòng, vào phòng và chơi tiếp đều phải kiểm tra R-06 trong cùng giao dịch
 * với thao tác ghi. Khi hai yêu cầu cùng thấy người chơi rảnh, PostgreSQL hủy
 * một giao dịch (P2034). Đọc lại từ đầu để trả đúng trạng thái phòng.
 */
export async function roomTransaction<T>(
  prisma: PrismaService,
  action: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await prisma.$transaction(action, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2034' || attempt >= 3) {
        throw error;
      }
    }
  }
}
