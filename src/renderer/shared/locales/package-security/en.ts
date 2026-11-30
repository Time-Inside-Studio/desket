const catalog = {
  'package-security-publisher-title': 'Publisher public keys',
  'package-security-publisher-help':
    'Verify the public key fingerprint through a trusted channel. Keys inside packages are not trusted automatically.',
  'package-security-import-key': 'Import key and preview fingerprint',
  'package-security-revoked': 'Revoked',
  'package-security-revoke': 'Revoke publisher',
  'package-security-revoke-confirm':
    'Revoking this publisher stops its plugins and prevents them from running. Continue?',
  'package-security-delivery-title': 'Local delivery preview',
  'package-security-delivery-help':
    'Only completed and verified deliveries are listed. Installation still requires confirmation.',
  'package-security-preview-install': 'Preview installation',
  'package-security-delivery-rejected': 'A delivery failed verification: {{reason}}',
  'package-security-delivery-empty': 'Choose “Receive local delivery” to select a directory.',
  'package-security-owner-title': 'Legacy plugin data ownership',
  'package-security-owner-help':
    'Choose the original signed plugin package for legacy data without a publisher record.',
  'package-security-owner-select': 'Choose and review plugin package',
  'package-security-owner-review': 'Review legacy plugin data ownership',
  'package-security-owner-warning':
    'A signature identifies the selected package publisher; it does not prove the old data belongs to that publisher. The plugin can read this data when enabled and authorized. Earlier permissions may still apply.',
  'package-security-publisher': 'Publisher: {{value}}',
  'package-security-key': 'Signing key: {{value}}',
  'package-security-digest': 'Package content digest:',
  'package-security-old-version': 'Legacy data version: {{value}}',
  'package-security-owner-ack':
    'I reviewed the original plugin and backup and confirm associating this data with the publisher.',
  'package-security-owner-retry': 'Select and review the plugin package again.',
  'package-security-owner-done':
    'Legacy data associated. The plugin was not installed or enabled; existing permissions remain unchanged.',
  'package-security-owner-confirm': 'Confirm association',
  'package-security-grant-title': 'Review permissions for {{name}}',
  'package-security-grant-help': 'Changing permissions stops this plugin. It must be enabled again.',
  'package-security-required': ' (required)',
  'package-security-optional': ' (optional)',
  'package-security-origins': 'Network origins: {{origins}}',
  'package-security-state-scope': 'Scope for reading state or participating in interactions',
  'package-security-platform': 'Platform overview',
  'package-security-storage-scope': 'Private plugin storage scope (separate permission)',
  'package-security-storage-help':
    'Characters and profiles must be started first. World storage lasts only for this plugin session.',
  'package-security-grant-saved': 'Permissions saved. You can enable the plugin manually.',
  'package-security-grant-save': 'Save selected permissions',
  'package-security-settings-help': 'Save after editing. Reopen if settings are changed elsewhere.',
  'package-security-invalid-settings':
    'Some saved values do not match the current declaration. Defaults are shown and will replace them when saved.',
  'package-security-integer': 'Enter an integer.',
  'package-security-settings-saved': 'Plugin settings saved.',
  'package-security-settings-save': 'Save plugin settings',
  'package-security-trust-title': 'Trust this publisher?',
  'package-security-trust-help': 'Verify that the fingerprint matches a trusted source before continuing.',
  'package-security-trusted': 'Public key added to trusted publishers.',
  'package-security-confirm-trust': 'Trust publisher',
  'package-security-remove-title': '{{action}} {{name}}?',
  'package-security-remove-update':
    'Remove the package registry entry while retaining the current application, staged update, and recovery records. Cancel a staged package on the Updates page first.',
  'package-security-remove-package':
    'Remove the installation record while retaining character data, plugin private data, and reading progress. Versions referenced by other packages cannot be uninstalled.',
  'package-security-removed': 'Uninstalled. Personal data is retained.',
  'package-security-confirm-remove': 'Confirm uninstall',
  'package-security-gc-title': 'Reclaim unreferenced content?',
  'package-security-gc-help':
    'Only content objects without installation references in the package directory are removed. Character data, plugin private data, reading progress, and legacy folders are retained.',
  'package-security-gc-count':
    '{{count}} objects, {{size}} MB. Reimport the original package to restore a reclaimed version.',
  'package-security-gc-done': 'Unreferenced content reclaimed.',
  'package-security-gc-confirm': 'Confirm reclamation',
} as const;

export default catalog;
