const catalog = {
  'package-errors-pkg-signature': 'Signature verification failed. Obtain the package again from the publisher.',
  'package-errors-pkg-public-key': 'Choose a valid Ed25519 public key.',
  'package-errors-pkg-key-conflict': 'This key ID is already linked to a different public key.',
  'package-errors-pkg-review-required': 'Review the package and confirm the risks first.',
  'package-errors-pkg-plugin-signature-required': 'Plugins require a valid signature.',
  'package-errors-pkg-in-use': 'Save and stop characters or stories using this package first.',
  'package-errors-pkg-dependency-missing': 'A dependency is missing. Select the matching dependency package too.',
  'package-errors-pkg-dependency-conflict':
    'Dependency versions conflict. Check version requirements or install in separate batches.',
  'package-errors-pkg-dependency-incompatible':
    'A dependency requires a different application or system version. Choose a compatible release.',
  'package-errors-pkg-dependency-cycle':
    'The packages have a circular dependency. Contact the author to adjust the dependencies.',
  'package-errors-pkg-solver-limit':
    'Dependency resolution reached its limit. Select fewer packages or remove unused versions.',
  'package-errors-pkg-version-conflict':
    'This identity and version already have different content. Ask the author to increase the version.',
  'package-errors-pkg-required-by-installed':
    'Another installed package references this version. Resolve its dependency first.',
  'package-errors-pkg-required-by-active': 'An active package depends on this version. Disable it first.',
  'package-errors-pkg-host-incompatible': 'This package does not support the current application version.',
  'package-errors-pkg-untrusted-publisher': 'The publisher is untrusted or has been revoked.',
  'package-errors-pkg-permission-required': 'Review and grant the declared permissions first.',
  'package-errors-pkg-revision-conflict': 'Installation state changed. Preview again.',
  'package-errors-pkg-preview-expired': 'The preview expired. Select the package again.',
  'package-errors-pkg-object-changed': 'Installed content verification failed. See the import log.',
  'package-errors-pkg-stable-entry-required': 'Application updates require the stable launcher.',
  'package-errors-pkg-output-exists': 'The destination already exists. Choose another filename.',
  'package-errors-pkg-private-content':
    'Personal data, credentials, or private paths were found in the project. Review the source.',
  'package-errors-pkg-private-file': 'The project contains personal data files. Move them out and check again.',
  'package-errors-pkg-plugin-settings-conflict': 'Settings changed. Close and reopen before saving.',
  'package-errors-pkg-plugin-settings': 'A setting is invalid. Check the fields.',
  'package-errors-pkg-resource-referenced':
    'A character still references this version for a scene or music. Change or clear the reference first.',
  'package-errors-pkg-plugin-data-owner-unknown':
    'Old plugin data has an unknown publisher. The data is retained; verify the original plugin and backup.',
  'package-errors-pkg-publisher-conflict':
    'This package identity already belongs to another publisher or retained data. Installation stopped and the data is retained.',
  'package-errors-pkg-plugin-data-owner-not-orphan':
    'There is no eligible legacy plugin data, or the plugin is still registered.',
  'package-errors-pkg-plugin-data-owner-changed':
    'The plugin package or retained data changed. Select and review again.',
  'package-errors-pkg-update-staged': 'Cancel the staged update on the Updates page before removing its import record.',
  'package-errors-pkg-legacy-media-changed':
    'Legacy media differs from its index. Migration stopped and the original files are retained.',
  'package-errors-pkg-story-version-conflict':
    'Different content already exists for this story version. Keep the original and verify the author’s version.',
  'package-errors-pkg-update-transfer-root':
    'The temporary directory overlaps the application or data directory. Configure a separate temporary directory.',
  'package-errors-pkg-disk-space': 'There is insufficient disk space. Free space and preview again.',
  'package-errors-pkg-registry-capacity':
    'The installation registry has reached its capacity. Existing records are retained.',
} as const;

export default catalog;
