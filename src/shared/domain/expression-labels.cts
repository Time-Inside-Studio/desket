type LabelKind = 'presets' | 'eyes' | 'mouths';
type ExpressionLabelManifest = {
  composition: {
    poses: Record<string, { expressionEyes?: Record<string, unknown>; expressionMouths?: Record<string, unknown> }>;
  };
};
type ExpressionApi = { names: Record<string, string> };
type ExpressionLabelsApi = {
  defaults(manifest: ExpressionLabelManifest, kind: LabelKind | string): Record<string, string>;
  label(
    labels: Record<string, Record<string, string>> | undefined,
    kind: string,
    id: string,
    fallback?: string,
  ): string;
  presets(labels: Record<string, Record<string, string>> | undefined): Record<string, string>;
};

(function (root: typeof globalThis, factory: (expression: ExpressionApi) => ExpressionLabelsApi) {
  const expression =
    typeof module === 'object' && module.exports
      ? (require('./expression.js') as ExpressionApi)
      : (Reflect.get(root, 'DesketExpression') as ExpressionApi);
  const api = factory(expression);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else Reflect.set(root, 'DesketExpressionLabels', api);
})(globalThis, function (expression) {
  function defaults(manifest: ExpressionLabelManifest, kind: LabelKind | string): Record<string, string> {
    if (kind === 'presets') return { ...expression.names };
    const field = kind === 'eyes' ? 'expressionEyes' : kind === 'mouths' ? 'expressionMouths' : null;
    return field
      ? Object.fromEntries(
          Object.values(manifest.composition.poses).flatMap((pose) =>
            Object.keys(pose[field] || {}).map((id) => [id, id]),
          ),
        )
      : {};
  }
  function label(
    labels: Record<string, Record<string, string>> | undefined,
    kind: string,
    id: string,
    fallback = id,
  ): string {
    return Object.hasOwn(labels?.[kind] || {}, id) ? labels![kind][id] : fallback;
  }
  function presets(labels: Record<string, Record<string, string>> | undefined): Record<string, string> {
    return Object.fromEntries(
      Object.entries(expression.names).map(([id, name]) => [id, label(labels, 'presets', id, name)]),
    );
  }
  return { defaults, label, presets };
});
