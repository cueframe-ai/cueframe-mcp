// The contract embeds the kernel's OpenAPI components with the REST v1 keyframe-ease compatibility projection. The kernel that generates them is
// the one pinned for the contract build (packages/api-contract devDependency @cueframe/kernel), and its
// version must be the manifest's kernelVersion: a contract that embeds another kernel's components, or
// a pin that disagrees with the manifest, fails here instead of shipping (contract 4.0.0 shipped
// pre-0.7.0 components under kernel 0.7.0).
import { isDeepStrictEqual } from 'node:util';

// Keep this narrow REST compatibility projection in step with the private
// generator's restoreRestKeyframeEase; all other kernel fields remain exact.
function restoreRestKeyframeEase(schemas) {
  function visit(value) {
    if (Array.isArray(value)) return value.forEach(visit);
    if (!value || typeof value !== 'object') return;
    const ease = value.ease;
    if (ease?.type === 'string' &&
        ease.description === 'Easing for the segment arriving at this keyframe. Omitted or "none" is linear.' &&
        Array.isArray(ease.anyOf)) value.ease = { type: 'string' };
    Object.values(value).forEach(visit);
  }
  visit(schemas.CompositionOp);
  visit(schemas.TimelineClip);
}

/** Problems with `spec`'s kernel-owned components against the kernel `artifact`; empty when they agree. */
export function kernelComponentProblems(spec, artifact, kernelVersion) {
  const problems = [];
  if (artifact.info.version !== kernelVersion) {
    problems.push(`the pinned @cueframe/kernel is ${artifact.info.version}, but api/contract-manifest.json records kernelVersion ${kernelVersion}; pin the kernel the contract was synced from`);
  }
  const expected = structuredClone(artifact.components.schemas);
  restoreRestKeyframeEase(expected);
  for (const [name, definition] of Object.entries(expected)) {
    if (!isDeepStrictEqual(spec.components?.schemas?.[name], definition)) {
      problems.push(`components.schemas.${name} differs from @cueframe/kernel ${artifact.info.version}; re-run the private contract sync against that kernel`);
    }
  }
  return problems;
}
