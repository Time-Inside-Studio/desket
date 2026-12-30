import { strict as assert } from 'node:assert';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';

const require = createRequire(import.meta.url);
const { createApplicationData } = require('../dist/runtime/platform/application-data.cjs');
const { resolveCollection } = require('../dist/runtime/platform/ui-theme.cjs');

async function main() {
  if (!process.argv[2]) throw Error('Provide the remake delivery directory');
  const delivery = realpathSync(resolve(process.argv[2]));
  const outputName = process.argv[3] || 'verification.json';
  assert.match(outputName, /^verification(?:-[a-z0-9-]+)?\.json$/);
  const output = join(delivery, outputName);
  assert.equal(existsSync(output), false, 'Choose a new verification report name');
  const report = JSON.parse(readFileSync(join(delivery, 'report.json'), 'utf8'));
  assert.equal(report.format, 'desket-resource-remake-report');
  const archives = report.packages.map((item: any) => {
    const file = resolve(delivery, item.archive),
      location = relative(delivery, file);
    assert.ok(
      location && location !== '..' && !location.startsWith('..' + require('node:path').sep) && !isAbsolute(location),
    );
    return file;
  });
  const tempBase = realpathSync(tmpdir()),
    temporary = mkdtempSync(join(tempBase, 'desket-remake-verify-'));
  let applicationData: any;
  try {
    const root = join(temporary, 'profile');
    applicationData = createApplicationData({
      root,
      hostVersion: '0.1.0-dev',
      empty: true,
      settings: { root, core: () => ({ data: { groups: [], assets: [] } }) },
    });
    const service = applicationData.packageService;
    const preview = await service.preview(archives);
    assert.equal(preview.packages.length, report.packages.length);
    await service.install(preview.token);
    const collection = service.registry.state.records.find((item: any) => item.manifest.packageType === 'collection');
    assert.ok(collection);
    await service.activate(collection.contentHash, service.registry.state.generation);
    const rolePackages = report.packages.filter((item: any) => item.packageId !== collection.manifest.packageId);
    const roles = rolePackages.map((item: any) => ({ characterId: item.packageId, version: item.version }));
    assert.equal(roles.length, report.collection.members.length);
    const installedEntities = new Map<string, string>();
    for (const role of roles) {
      const pack = service.library.resolve(role.characterId, role.version);
      assert.equal(pack.manifest.presentation.collectionId, report.collection.collectionId);
      pack.validate();
      const profile = pack.read('profile'),
        entityId = profile.identity?.entityId || role.characterId;
      assert.ok(!installedEntities.has(entityId), `Duplicate installed identity ${entityId}`);
      installedEntities.set(entityId, role.characterId);
      const item = rolePackages.find((candidate: any) => candidate.packageId === role.characterId);
      if (item.confirmedSubjects?.length) assert.deepEqual(profile.identity.subjectIds, item.confirmedSubjects);
    }
    const groupId = report.collection.collectionId;
    let confirmedRelations = 0,
      linkedInstalledRelations = 0,
      interactionRelations = 0;
    if (rolePackages.some((item: any) => Object.keys(item.confirmedRelations || {}).length)) {
      const { RelationshipGraph } = require('../dist/runtime/platform/relationship-graph.cjs');
      const graph = new RelationshipGraph({
        library: service.library,
        content: service.content,
        readAvatar: () => null,
      }).snapshot(groupId).graph;
      const settings = service.content.settings,
        { SeriesIndex } = require('../dist/runtime/platform/series-index.cjs');
      settings.series = new SeriesIndex({ settings, library: service.library, content: service.content });
      const participants = roles.map((role: any, index: number) => ({ ...role, id: 'test-instance-' + index }));
      const interactionProfiles =
        require('../dist/runtime/platform/generic-interaction/production-context.cjs').profiles({
          settings,
          library: service.library,
          participants,
        });
      for (const item of rolePackages)
        for (const [relationId, entityId] of Object.entries<string>(item.confirmedRelations || {})) {
          const source = graph.nodes.find((node: any) => node.characterId === item.packageId && node.installed);
          const targets = graph.nodes.filter((node: any) => node.entityId === entityId);
          assert.ok(source, `Missing relationship source ${item.packageId}`);
          assert.equal(targets.length, 1, `Expected one relationship identity ${entityId}`);
          assert.ok(
            graph.edges.some((edge: any) =>
              edge.claims?.some(
                (claim: any) =>
                  claim.source === source.id &&
                  claim.target === targets[0].id &&
                  claim.id.endsWith(':relation:' + relationId),
              ),
            ),
            `Missing relationship ${item.packageId}:${relationId}`,
          );
          if (installedEntities.has(entityId)) {
            const targetCharacter = installedEntities.get(entityId);
            assert.equal(targets[0].characterId, targetCharacter);
            linkedInstalledRelations++;
            const participant = participants.find((row: any) => row.characterId === item.packageId);
            const profile = service.library.resolve(item.packageId, item.version).read('profile');
            const relation = profile.relationships.find((row: any) => row.id === relationId);
            if (
              relation.sourceIds?.length &&
              !relation.requiresBranch &&
              !relation.requiresGroups?.length &&
              !relation.conditions?.length &&
              !relation.spoiler &&
              relation.tier !== 'story'
            ) {
              assert.ok(
                interactionProfiles
                  .get(participant.id)
                  .relationships.some((row: any) => row.peerCharacterId === targetCharacter),
                `Missing interaction relation ${item.packageId}:${relationId}`,
              );
              interactionRelations++;
            }
          }
          confirmedRelations++;
        }
    }
    const scene = resolveCollection(service.library, service.content, { groupId, roles });
    assert.ok(scene.theme?.scene && scene.theme.resources[scene.theme.scene.background]);
    const scenes = service.library.collectionScenes(groupId);
    assert.deepEqual(scenes.map((item: any) => item.id).sort(), [...report.collection.scenes].sort());
    assert.ok(
      scene.layers.every(
        (item: any) => item.imageUrl?.startsWith('data:image/') && Buffer.from(item.mask, 'base64').length === 4050,
      ),
    );
    const layers = scene.layers.map((item: any) => item.characterId);
    const result = {
      format: 'desket-resource-remake-verification',
      version: 1,
      packages: preview.packages.length,
      collectionId: groupId,
      members: roles.map((role: any) => role.characterId),
      scenes: scenes.length,
      interactiveLayers: layers,
      rolesWithoutLayer: roles.map((role: any) => role.characterId).filter((id: string) => !layers.includes(id)),
      confirmedRelations,
      linkedInstalledRelations,
      interactionRelations,
      warning: scene.warning,
    };
    writeFileSync(output, JSON.stringify(result, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' });
    console.log(JSON.stringify(result));
  } finally {
    await applicationData?.packageService.close();
    applicationData?.close();
    const checked = realpathSync(temporary);
    assert.equal(dirname(checked).toLowerCase(), tempBase.toLowerCase());
    assert.ok(basename(checked).startsWith('desket-remake-verify-'));
    rmSync(checked, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
