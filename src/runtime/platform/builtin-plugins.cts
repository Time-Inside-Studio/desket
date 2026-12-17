const path: typeof import('node:path') = require('node:path');

type BuiltinOptions = {
  applicationRoot: string;
  profileRoot: string;
  settings: object;
  packageService: object;
  BrowserWindow: object;
  launch(selection: { characterId: string; version: string }): unknown;
};

function createBuiltinPlugins({ applicationRoot, profileRoot, settings, packageService, BrowserWindow, launch }: BuiltinOptions) {
  const sourceDir = path.join(applicationRoot, 'src');
  const { PluginHost } = require('./plugin-host.cjs');
  return new PluginHost({
    repository: settings,
    plugins: [
      require('../plugins/worldbook.cjs'),
      require('../plugins/resource-library.cjs')({ root: profileRoot, settings, packageService }),
      require('../plugins/presentation.cjs'),
      require('../plugins/routine.cjs'),
      require('../plugins/reminders.cjs'),
      require('../plugins/memory.cjs'),
      require('../plugins/proactive.cjs'),
      require('../plugins/dialogue.cjs'),
      require('../plugins/care.cjs'),
      require('../plugins/relationship-graph.cjs')(),
      require('../plugins/interaction.cjs')({ BrowserWindow, sourceDir }),
      require('../plugins/desktop-companion.cjs')({ launch }),
      require('../plugins/scene.cjs')({ root: applicationRoot, sourceDir }),
    ],
  });
}

module.exports = { createBuiltinPlugins };
