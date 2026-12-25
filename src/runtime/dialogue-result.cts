const Expression = require('./expression.js');
const Mood = require('./mood-plan.cjs');
const Text = require('./reply-text.cjs');
const { createDialogueDecoder } = require('./dialogue-decode.cjs');
const { inspectPacketFormat, packetViolationMessage } = require('./dialogue-packet.cjs');

const decodeCore = createDialogueDecoder({
  boundaries: Expression.boundaries,
  maxText: Text.MAX_TEXT,
  diagnostic: Text.diagnostic,
  validateDialogue: value => require('./validation.cjs').assert('dialogue', value, '台词片段结构无效，已使用本地回应。'),
});

function decode(content, { onFullText = () => {}, mood = Mood } = {}) {
  const format = inspectPacketFormat(content);
  if (format.hasMarker && !format.valid) {
    throw new Error(packetViolationMessage(format.violation));
  }
  return decodeCore(content, { onFullText, mood });
}

module.exports = { decode };
