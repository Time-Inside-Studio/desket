export type SpeechSegment = { start: number; end: number; emotion: string };
export type SpeechAction = { id: string; offset: number };
export type SpeechLine = {
  id: string;
  text: string;
  spokenText?: string;
  fullText?: string;
  offset?: number;
  source?: string;
  playbackVersion?: number;
  presentation?: SpeechSegment[];
  expressionPolicy?: { holdText?: boolean };
  face?: { reaction?: string };
  emotion?: string;
  appearanceEvents?: SpeechAction[];
  appearanceEvent?: SpeechAction & { events?: SpeechAction[] };
};

export type SpeechPhase = 'prepare' | 'play' | 'pause' | 'resume' | 'complete' | 'end' | 'close';
export type SpeechProgress = {
  id: string;
  version: number;
  seq: number;
  phase: SpeechPhase;
  elapsed: number;
  offset: number;
  speaking: boolean;
};

export type VoiceSettings = {
  voiceSound: boolean;
  voiceVolume: number;
  focusMode?: boolean;
  clickThrough?: boolean;
};

export type DesktopReaction = {
  id: string;
  type: 'hug' | 'jump';
  token: number;
  start: number;
  duration: number;
};
