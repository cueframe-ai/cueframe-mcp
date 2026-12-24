import assert from 'node:assert/strict';
import { test } from 'node:test';
import { kernelComponentProblems } from './check-kernel-components.mjs';

const artifact = { info: { version: '0.7.0' }, components: { schemas: { Format: { type: 'object', properties: { fps: { type: 'number' } } } } } };

test('a spec carrying the pinned kernel components verbatim passes', () => {
  const spec = { components: { schemas: { Format: structuredClone(artifact.components.schemas.Format), Other: {} } } };
  assert.deepEqual(kernelComponentProblems(spec, artifact, '0.7.0'), []);
});

test('a kernel component that differs from the pinned kernel fails, naming it', () => {
  const spec = { components: { schemas: { Format: { type: 'object' } } } };
  assert.match(kernelComponentProblems(spec, artifact, '0.7.0')[0], /components\.schemas\.Format differs from @cueframe\/kernel 0\.7\.0/);
});

test('a manifest kernelVersion other than the pinned kernel fails', () => {
  const spec = { components: { schemas: { Format: structuredClone(artifact.components.schemas.Format) } } };
  assert.match(kernelComponentProblems(spec, artifact, '0.6.0')[0], /pinned @cueframe\/kernel is 0\.7\.0.*kernelVersion 0\.6\.0/);
});

const easeArtifact = {
  info: { version: '0.7.0' },
  components: {
    schemas: {
      TimelineClip: {
        type: 'object',
        properties: {
          ease: {
            type: 'string',
            description: 'Easing for the segment arriving at this keyframe. Omitted or "none" is linear.',
            anyOf: [{ enum: ['none', 'hold'] }],
          },
        },
      },
    },
  },
};

test('REST v1 keyframe ease is a plain string in the expected kernel components', () => {
  const spec = { components: { schemas: { TimelineClip: { type: 'object', properties: { ease: { type: 'string' } } } } } };
  assert.deepEqual(kernelComponentProblems(spec, easeArtifact, '0.7.0'), []);
});

test('a spec that still carries the kernel ease grammar fails', () => {
  const spec = { components: { schemas: { TimelineClip: structuredClone(easeArtifact.components.schemas.TimelineClip) } } };
  assert.match(kernelComponentProblems(spec, easeArtifact, '0.7.0')[0], /components\.schemas\.TimelineClip differs/);
});
