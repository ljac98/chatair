export type Role = 'ADMIN' | 'CO_OWNER' | 'GUEST';
export type ReservationStatus = 'PENDING' | 'CONFIRMED' | 'CANCELLED' | 'CHECKED_IN' | 'CHECKED_OUT';
export type ChatMessage = { id: string; chatId: string; senderId?: string | null; senderName: string; body: string; kind: 'TEXT' | 'IMAGE' | 'DOCUMENT' | 'BOT'; createdAt: string };
export type PropertySummary = { id: string; name: string; address: string; chat?: { id: string }; members?: unknown[]; _count?: { reservations: number } };
