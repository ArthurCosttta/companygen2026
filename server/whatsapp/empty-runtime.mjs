export function emptyRuntimeVisualizer() {
  return {
    phase: 'idle',
    active: false,
    trayBackground: false,
    chatTitle: '',
    draftText: '',
    typedChars: 0,
    totalChars: 0,
    etaSeconds: 0,
    repliedCount: 0,
    lastReplyAt: null,
    lastChatTitle: '',
    lastError: '',
    lastModelUsed: '',
    lastMediaCount: 0,
    recentEvents: [],
    updatedAt: null,
  };
}
