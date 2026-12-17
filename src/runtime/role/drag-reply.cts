function createDragReply({
  motionView,
  live,
  worldEdge,
  roleInteraction,
  poseRepeatReaction,
  S,
  EdgeEvents,
  touchSetup,
  cancelDesktopInteraction,
  replyInteraction,
  discardLineAppearance,
  visualEffects,
  orientation,
  broadcast,
  clock = Date.now,
}) {
  function dragMotion(d, b) {
    return motionView(
      {
        walking: false,
        direction: live.direction,
        speed: 0,
        pose: d.pose,
        dragging: true,
        phase: 'drag',
        edge: worldEdge(d.squash),
        edgePose: d.edge.changed,
        seatPreview: live.worldRole?.view().seatPreview || null,
        poseRevision: d.revision,
      },
      b,
    );
  }
  function edgeReply(d) {
    if (!roleInteraction.enabled) return;
    const now = clock(),
      event = d?.edge.event;
    const reaction = d?.edge.changed ? poseRepeatReaction(d.edge.initialPose, d.pose, now) : null;
    if (
      !event ||
      live.touchGenerator?.current ||
      (!reaction && now - live.lastEdgeSpeech < (live.lastEdgeEvent === event ? 1500 : 300)) ||
      S.sleeping(live.state) ||
      (live.speechWanted &&
        !EdgeEvents.isEdge(live.lastSpeech?.event) &&
        live.lastSpeech?.source !== 'pose-repeat-easter-egg') ||
      live.chatController ||
      live.composerWanted ||
      roleInteraction.bathSession ||
      live.suspended ||
      live.quitting ||
      live.state.settings.focusMode ||
      live.state.settings.clickThrough
    )
      return;
    if (reaction) {
      live.lastEdgeSpeech = now;
      live.lastEdgeEvent = event;
      roleInteraction.speakLocal({ ...reaction, pose: d.pose, event });
      return;
    }
    const { context } = touchSetup(),
      manual = live.touchLibrary?.pickLocal(context, event),
      line = manual ? null : live.touchLibrary?.pick(context, event);
    const result = {
      text: manual?.text || line?.text || EdgeEvents.local[event],
      pose: d.pose,
      event,
      source: manual ? 'edge-local-edited' : line ? 'edge-library' : 'edge-local',
      kind: line ? 'generated' : 'local',
      provenance: manual
        ? '手动编辑的本地台词'
        : line
          ? line.librarySource === 'candidate'
            ? '当日模型候选'
            : '长期本地语库'
          : '内置边缘回应',
      ...(line ? { libraryCategory: line.category, libraryId: line.id, canon: line.canon } : {}),
    };
    live.lastEdgeSpeech = now;
    live.lastEdgeEvent = event;
    roleInteraction.speakLocal(result);
  }
  function dismissChatForDrag() {
    cancelDesktopInteraction();
    replyInteraction.clear('desktop');
    discardLineAppearance(live.lastSpeech);
    live.lastSpeech = null;
    live.speechWanted = false;
    live.speechHovered = false;
    live.composerWanted = false;
    visualEffects.clear();
    orientation.attend(clock(), 0);
    broadcast();
  }
  return { dismissChatForDrag, dragMotion, edgeReply };
}
module.exports = { createDragReply };
