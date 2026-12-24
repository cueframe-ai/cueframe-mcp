// The contract embeds the kernel's own OpenAPI components verbatim. The kernel that generates them is
// the one whose schema file is committed at packages/api-contract/kernel-openapi-components.json, and its
// version must be the manifest's kernelVersion: a contract that embeds another kernel's components, or
// a pin that disagrees with the manifest, fails here instead of shipping (contract 4.0.0 shipped
// pre-0.7.0 components under kernel 0.7.0).
// REST v1 keeps keyframe `ease` a plain string (private restoreRestKeyframeEase.ts, cueframe-private #478),
// so the expected CompositionOp and TimelineClip carry that representation, as the private sync expects.
import { isDeepStrictEqual } from 'node:util';

const KEYFRAME_EASE_DESCRIPTION = 'Easing for the segment arriving at this keyframe. Omitted or "none" is linear.';

function restoreEase(schema) {
  if (Array.isArray(schema)) {
    schema.forEach(restoreEase);
    return;
  }
  if (typeof schema !== 'object' || schema === null) return;
  const ease = schema.ease;
  if (ease?.type === 'string' && ease.description === KEYFRAME_EASE_DESCRIPTION && Array.isArray(ease.anyOf)) {
    schema.ease = { type: 'string' };
  }
  Object.values(schema).forEach(restoreEase);
}

/** The kernel components as REST v1 publishes them. */
export function restKernelSchemas(artifact) {
  const schemas = structuredClone(artifact.components.schemas);
  restoreEase(schemas.CompositionOp);
  restoreEase(schemas.TimelineClip);
  return schemas;
}

/** Problems with `spec`'s kernel-owned components against the kernel `artifact`; empty when they agree. */
export function kernelComponentProblems(spec, artifact, kernelVersion) {
  const problems = [];
  if (artifact.info.version !== kernelVersion) {
    problems.push(`the pinned @cueframe/kernel is ${artifact.info.version}, but api/contract-manifest.json records kernelVersion ${kernelVersion}; pin the kernel the contract was synced from`);
  }
  for (const [name, definition] of Object.entries(restKernelSchemas(artifact))) {
    if (!isDeepStrictEqual(spec.components?.schemas?.[name], definition)) {
      problems.push(`components.schemas.${name} differs from @cueframe/kernel ${artifact.info.version}; re-run the private contract sync against that kernel`);
    }
  }
  return problems;
}
