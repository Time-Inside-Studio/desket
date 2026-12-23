const catalog = {
  'package-inventory-title': 'Legacy installations',
  'package-inventory-help':
    'Legacy folders are retained. Migration backs up the index and verifies all files before the unified registry takes over the version.',
  'package-inventory-empty': 'No legacy characters or extensions require migration.',
  'package-inventory-legacy': 'Legacy installation, verification required',
  'package-inventory-migrated': 'Migration complete. The original folder and index backup are retained.',
  'package-inventory-migrate': 'Verify and migrate',
  'package-inventory-snapshot-title': 'Configuration manifest and space reclamation',
  'package-inventory-snapshot-help':
    'The manifest contains package identities, digests, and enablement intent only. Private keys, credentials, and permissions are not transferred. Missing packages must be imported separately.',
  'package-inventory-snapshot-exported': 'Package configuration manifest exported.',
  'package-inventory-export': 'Export package configuration',
  'package-inventory-preview-restore': 'Preview configuration restore',
  'package-inventory-preview-gc': 'Preview unreferenced content reclamation',
  'package-inventory-summary': '{{missing}} packages missing; {{actions}} enablement actions can be reviewed.',
  'package-inventory-import': 'Import: {{id}} / {{version}}',
  'package-inventory-needs-authorization-status': 'Local permission still required',
  'package-inventory-needs-updater': 'Requires the application updater',
  'package-inventory-enabled': 'Selected package enabled.',
  'package-inventory-restore': 'Restore enablement',
} as const;

export default catalog;
