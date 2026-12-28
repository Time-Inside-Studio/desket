import type { ReactNode } from 'react';

export type ChatSurface = 'window' | 'desktop' | 'scenario';

export type ChatParticipant = {
  characterId: string;
  name: string;
  instanceId?: string;
  displayId?: string;
  collectionId?: string;
  eligible?: boolean;
  reason?: string;
};

export type ChatLine = {
  id: string;
  kind?: string;
  text: string;
  name: string;
  speaker?: string;
  characterId?: string;
  role?: string;
  speech?: boolean;
  time?: number;
  usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
};

export type MemoryCandidateData = {
  id: string;
  text: string;
};

export type MemoryReceipt = {
  candidateId: string;
  results: Array<{ characterId: string; ok: boolean; error?: string }>;
};

export type ChatRecord = {
  id: string;
  topic: string;
  status: string;
  surface: ChatSurface;
  participants: ChatParticipant[];
  allParticipants?: ChatParticipant[];
  lines: ChatLine[];
  candidates: MemoryCandidateData[];
  reason?: string;
  profileMismatch?: boolean;
  autonomous?: boolean;
  scenarioTravel?: boolean;
  collectionScene?: string;
};

export type ChatBackdrop = {
  id: string;
  group: string;
  name: string;
  opening: string;
  collectionId?: string;
  seats?: string[];
  scriptCast?: string[];
};

export type ChatSession = {
  id: string;
  surface: ChatSurface;
  autonomous?: boolean;
  stage?: string;
  typing?: string;
  turn: number;
  live?: ChatLine & { expressionStatus?: string };
  lines?: ChatLine[];
  participants: ChatParticipant[];
  allParticipants?: ChatParticipant[];
  backdrop?: ChatBackdrop;
  stageWindow?: boolean;
  retry?: { message: string; count: number };
  queued: number;
  reason?: string;
};

export type ChatSnapshot = {
  showChatDebugInfo?: boolean;
  active?: ChatSession;
  latest?: ChatRecord;
  record?: ChatRecord;
  records: ChatRecord[];
  receipts: MemoryReceipt[];
  backdrops: ChatBackdrop[];
  windowRoles: ChatParticipant[];
  desktopRoles: ChatParticipant[];
  settings?: { selected: string[]; autonomous?: boolean; intervalMinutes: number; excluded: string[] };
  autonomy?: { code: string; message: string };
  summary?: boolean;
  confirming?: boolean;
  unsaved?: number;
  fault?: string;
};

export type InlineChatProps = {
  pageVisible: boolean;
  open: boolean;
  setOpen: (open: boolean) => void;
  manageable: boolean;
  status?: { autonomous?: boolean } | null;
  selected: string[];
  roleName: (id: string) => string;
  characterName: (id: string, fallback: string) => string;
  actions?: ReactNode;
  children?: ReactNode;
};

export type ChatAction = (name: string, input?: object) => Promise<boolean>;
