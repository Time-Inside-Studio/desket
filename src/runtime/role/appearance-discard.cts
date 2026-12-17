type EventRef = { id: string };
type Line = { id: string; appearanceEvents?: EventRef[]; appearanceEvent?: EventRef & { events?: EventRef[] } };
type PendingSession = { pending: Map<string, { replyId: string }> };

function createAppearanceDiscard({ live }: { live: { desktopSession: PendingSession | null } }) {
  function discardLineAppearance(line: Line | null, session = live.desktopSession) {
    if (!line || !session) return;
    const events =
      line.appearanceEvents || line.appearanceEvent?.events || (line.appearanceEvent ? [line.appearanceEvent] : []);
    for (const event of events)
      if (session.pending.get(event.id)?.replyId === line.id) session.pending.delete(event.id);
  }
  return { discardLineAppearance };
}
module.exports = { createAppearanceDiscard };
