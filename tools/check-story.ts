import { readFileSync } from 'node:fs';
import { compileTimeline } from '../src/shared/core/story-timeline';

const [timelineFile, cardFile, nodeId, query] = process.argv.slice(2);
if (!timelineFile || !cardFile)
  throw Error('用法：bun tools/check-story.ts timeline.json story-states.json [节点 ID] [提问]');
const timeline = JSON.parse(readFileSync(timelineFile, 'utf8'));
const card = JSON.parse(readFileSync(cardFile, 'utf8'));
const story = compileTimeline(timeline).bind(card, card.characterId);
const result = nodeId
  ? story.resolve(nodeId, query)
  : story.choices.map(({ id, label, related, highlight }) => {
      const { context, eventIds } = story.resolve(id);
      return { id, label, related, highlight, relationship: context.relationship, knownEvents: eventIds.length };
    });
console.log(JSON.stringify(result, null, 2));
