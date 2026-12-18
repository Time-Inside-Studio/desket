const semver = require('semver');
const C = require('./package-contract.cjs');
function matches(candidate, dep) {
  const m = candidate.manifest || candidate;
  return C.key(m) === C.key(dep) && (!dep.publisherId || m.publisherId === dep.publisherId) &&
    (!dep.sha256 || dep.sha256 === candidate.contentHash) && semver.satisfies(m.version, dep.range, {includePrerelease: dep.allowPrerelease === true});
}
// Bounded deterministic backtracking; a selected version is checked against ALL
// constraints, including constraints discovered later through another branch.
function solve({roots, candidates, hostVersion, sdkVersion, platform, arch}) {
  C.need(candidates.length <= C.LIMITS.candidates && roots.length <= C.LIMITS.dependencies, 'pkg-solver-limit');
  const groups = new Map(); let steps = 0, lastReason = 'pkg-dependency-missing';
  for (const candidate of candidates) {
    const m = candidate.manifest; if (!groups.has(C.key(m))) groups.set(C.key(m), []);
    const group = groups.get(C.key(m));
    const same = group.find(c => c.manifest.version === m.version);
    C.need(!same || same.contentHash === candidate.contentHash && same.manifest.publisherId === m.publisherId, 'pkg-version-conflict', {packageId:m.packageId,version:m.version});
    if (!same) group.push(candidate);
  }
  for (const group of groups.values()) group.sort((a, b) => semver.rcompare(a.manifest.version, b.manifest.version) || a.contentHash.localeCompare(b.contentHash));
  function search(selected, requirements, omitted) {
    C.need(++steps <= C.LIMITS.solverSteps, 'pkg-solver-limit');
    const constraints = new Map();
    for (const dep of requirements) { const k = C.key(dep); if (!constraints.has(k)) constraints.set(k, []); constraints.get(k).push(dep); }
    omitted = new Set(omitted);
    // A previously omitted optional package can become mandatory when a later
    // candidate introduces a required edge. Resolve it again rather than skip.
    for (const [k, deps] of constraints) if (deps.some(d => !d.optional)) omitted.delete(k);
    for (const [k, c] of selected) if ((constraints.get(k) || []).some(d => !matches(c, d))) { lastReason = 'pkg-dependency-conflict'; return null; }
    const next = [...constraints.keys()].sort().find(k => !selected.has(k) && !omitted.has(k));
    if (!next) {
      const visiting = new Set(), done = new Set(), order = [];
      function visit(k) {
        if (done.has(k)) return; if (visiting.has(k)) throw C.fault('pkg-dependency-cycle'); visiting.add(k);
        for (const dep of selected.get(k).manifest.dependencies || []) if (selected.has(C.key(dep))) visit(C.key(dep));
        visiting.delete(k); done.add(k); order.push(k);
      }
      try { for (const k of [...selected.keys()].sort()) visit(k); } catch (e) { lastReason = e.code; return null; }
      return {selected, order, omitted};
    }
    const deps = constraints.get(next), required = deps.some(d => !d.optional), group = groups.get(next) || [];
    let matched = false;
    if (!group.length && required) lastReason = 'pkg-dependency-missing';
    for (const candidate of group) {
      if (deps.some(d => !matches(candidate, d))) continue;
      matched = true;
      try { C.compatible(candidate.manifest, {hostVersion, sdkVersion, platform, arch}); } catch { lastReason = 'pkg-dependency-incompatible'; continue; }
      const updated = new Map(selected); updated.set(next, candidate);
      const result = search(updated, [...requirements, ...(candidate.manifest.dependencies || [])], new Set(omitted));
      if (result) return result;
    }
    if (!required) {
      const skip = new Set(omitted); skip.add(next); const result = search(selected, requirements, skip); if (result) return result;
    }
    if (group.length && !matched) lastReason = 'pkg-dependency-conflict';
    return null;
  }
  const result = search(new Map(), roots, new Set());
  C.need(result, lastReason, {requirements: roots.map(d => ({packageId: d.packageId, range: d.range}))});
  const locks = result.order.map(k => { const c = result.selected.get(k), m = c.manifest; return {packageType: m.packageType, packageId: m.packageId, publisherId: m.publisherId, version: m.version, sha256: c.contentHash}; });
  return {locks, order: result.order, omitted: [...result.omitted].sort(), steps};
}
function dependents(records, target) {
  return records.filter(r => C.key(r.manifest) !== C.key(target) && (r.locks || []).some(d => C.key(d) === C.key(target) && (!target.version || d.version === target.version)));
}
module.exports = {matches, solve, dependents};
