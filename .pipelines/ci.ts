import { checks, steps } from '@olivervea/pipelines';
import { GITHUB_TOKEN, IMAGE } from './config';
import { dexRefresh, source, test } from './steps';

// The Docker image without pushing it: catches what only the image build sees (base images, the AOT publish).
const build = steps.imageBuild({
  name: 'build-image',
  description:
    'Builds the app image (API + SPA) with kaniko as a tarball, and pushes nothing.',
  repository: IMAGE.repository,
  registryMap: IMAGE.baseImageMirrors,
  timeoutSeconds: 1200,
});

export const ci = checks({
  description:
    "Builds and tests a pull request like a deploy does (the image and `tools/check.sh --full`), and deploys nothing. Its result is the pull request's `olve/ci` status, which Renovate's auto-merge waits for.",
  secrets: [GITHUB_TOKEN],
})
  .stage([source, (from) => ({ repo: from.input.repo, sha: from.input.sha })])
  .stage(build, test, dexRefresh);
