function registerSpeechCommands({
  listen,
  replyInteraction,
  live,
  discardLineAppearance,
  cancelDesktopInteraction,
  broadcast,
  syncFloats,
  fromPet,
  desktopUnavailable,
  Mood,
  desktopInteraction,
  publishDesktopInteraction,
  worldSpeechReceipts,
  orientation,
  clock = Date.now,
}) {
  listen('speech:close', (e, id) => {
    if (replyInteraction.exclusive()) return;
    if (
      live.speechWanted &&
      live.lastSpeech &&
      e.sender === live.speechWindow?.webContents &&
      id === live.lastSpeech.id
    ) {
      if (live.lastSpeech.source === 'chat') live.chatPlayback?.controller?.abort();
      discardLineAppearance(live.lastSpeech);
      cancelDesktopInteraction();
      live.speechWindow.__progress = { ...live.speechWindow.__progress, id, ended: true };
      live.speechWanted = false;
      live.speechHovered = false;
      if (replyInteraction.finish('desktop', id)) broadcast();
      if (live.pet && !live.pet.isDestroyed())
        live.pet.webContents.send('speech:page', {
          id,
          version: live.lastSpeech.playbackVersion || 1,
          seq: Number.MAX_SAFE_INTEGER,
          elapsed: live.speechWindow.__progress.elapsed || 0,
          offset: live.speechWindow.__progress.offset || 0,
          phase: 'close',
          speaking: false,
        });
      syncFloats();
    }
  });
  listen('desktop:frame', (e, frame) => {
    const progress = live.speechWindow?.__progress;
    if (
      !fromPet(e) ||
      desktopUnavailable() ||
      !live.speechWindow?.isVisible() ||
      !live.speechWanted ||
      progress?.id !== live.lastSpeech?.id ||
      !progress.offset ||
      progress.ended ||
      frame?.id !== live.lastSpeech?.id ||
      frame.version !== (live.lastSpeech.playbackVersion || 1) ||
      !Object.hasOwn(Mood.rules, frame.emotion)
    )
      return;
    const event = desktopInteraction.frame(frame, clock());
    if (event) {
      live.mover.reset(live.pet.getBounds().x);
      publishDesktopInteraction(event);
      broadcast();
    }
  });
  listen('desktop:cancel', (e, frame) => {
    const current = desktopInteraction.pending || desktopInteraction.active;
    if (fromPet(e) && current && frame?.id === current.id && frame.version === current.version) {
      cancelDesktopInteraction();
      broadcast();
    }
  });
  listen('speech:page', (e, page) => {
    if (
      !live.speechWanted ||
      !live.lastSpeech ||
      e.sender !== live.speechWindow?.webContents ||
      page?.id !== live.lastSpeech.id ||
      page.version !== (live.lastSpeech.playbackVersion || 1) ||
      !Number.isInteger(page.seq) ||
      !Number.isFinite(page.elapsed) ||
      page.elapsed < 0 ||
      page.elapsed > 86400000 ||
      !Number.isInteger(page.offset) ||
      page.offset < 0 ||
      page.offset > (live.lastSpeech.spokenText || live.lastSpeech.text).length ||
      !['prepare', 'play', 'pause', 'resume', 'complete', 'end', 'close'].includes(page.phase)
    )
      return;
    if (
      replyInteraction.exclusive() &&
      ['end', 'close'].includes(page.phase) &&
      page.offset !== (live.lastSpeech.spokenText ?? live.lastSpeech.text).length
    )
      return;
    const prior = live.speechWindow.__progress;
    if (
      prior?.id === page.id &&
      (prior.ended || page.seq <= prior.seq || page.offset < prior.offset || page.elapsed < prior.elapsed)
    )
      return;
    const packet = {
      id: page.id,
      version: page.version,
      seq: page.seq,
      elapsed: page.elapsed,
      offset: page.offset,
      phase: page.phase,
      speaking: page.speaking === true,
    };
    live.speechWindow.__progress = { ...packet, ended: ['end', 'close'].includes(page.phase) };
    const worldReceipt = worldSpeechReceipts.get(page.id);
    if (worldReceipt) {
      if (page.phase === 'end' && page.offset === (live.lastSpeech.spokenText || live.lastSpeech.text).length)
        worldReceipt.finish('presented');
      else if (page.phase === 'close') worldReceipt.finish('cancelled');
    }
    if (['end', 'close'].includes(page.phase)) cancelDesktopInteraction();
    orientation.attend(clock(), packet.speaking ? 1000 : 0);
    if (live.pet && !live.pet.isDestroyed()) live.pet.webContents.send('speech:page', packet);
    if (page.phase === 'close' && live.lastSpeech.source === 'chat') live.chatPlayback?.controller?.abort();
    if (replyInteraction.progress('desktop', packet)) broadcast();
  });
}
module.exports = { registerSpeechCommands };
