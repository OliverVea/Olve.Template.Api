// Every push goes beta, then prod. Where they are is the instance's config (config.ts).
import { pipeline, steps, type ConfigRef } from '@olivervea/pipelines';
import {
  DEX,
  DEX_GITHUB_OAUTH_CLIENT_SECRET_BETA,
  DEX_GITHUB_OAUTH_CLIENT_SECRET_PROD,
  IMAGE,
  PIPELINE_TOKEN,
  PIPELINE_TOKEN_BETA,
  PIPELINE_TOKEN_PROD,
  SSH_PRIVATE_KEY,
  TARGET,
} from './config';
import * as M from './models';
import { betaTest, dexRefresh, prodTest, source, test } from './steps';
//#if (false)
import { publishTemplate } from './steps';
//#endif

// What each stage's deploy gives the chart: the target's `auth`, the bundled Dex's GitHub OAuth app and the
// pipeline's own machine token (the chart hashes it into Auth:Tokens:pipeline). Each reads only its own stage's.
const SECRETS = {
  beta: [DEX_GITHUB_OAUTH_CLIENT_SECRET_BETA, PIPELINE_TOKEN_BETA],
  prod: [DEX_GITHUB_OAUTH_CLIENT_SECRET_PROD, PIPELINE_TOKEN_PROD],
} as const;
const deploy = (stage: keyof typeof SECRETS, target: { auth: ConfigRef }) =>
  ({
    chart: 'src/deploy/helm',
    inlineValues: [
      { auth: target.auth },
      { dex: { githubOAuthApp: DEX[stage].githubOAuthApp } },
      { machineTokens: { pipeline: PIPELINE_TOKEN[stage] } },
    ],
    secrets: SECRETS[stage],
    healthPath: '/health',
    timeoutSeconds: 900,
  }) as const;
const describeDeploy = (stage: string) =>
  `Deploys this run's image to the ${stage} target with Helm and checks its health.`;

const build = steps.imageBuild({
  name: 'build',
  description: 'Builds the app image (API + SPA) with kaniko and pushes it.',
  repository: IMAGE.repository,
  push: true,
  registryMap: IMAGE.baseImageMirrors,
  timeoutSeconds: 1200,
});

let app = pipeline({
  name: 'Olve.Template.Api',
  description:
    'Build with kaniko and run `tools/check.sh --full`, deploy to beta with Helm and run the API test suite against it, then deploy the same image to prod and smoke-test that read-only. deployTo=beta stops after beta.',
  input: M.DeployRequest,
})
  .onPush((e) => ({ repo: e.repository.full_name, sha: e.after, deployTo: 'prod' }))
  .stage({ systemName: 'source', displayName: 'Source' }, [
    source,
    (from) => ({ repo: from.input.repo, sha: from.input.sha }),
  ])
  .stage({ systemName: 'build', displayName: 'Build and test' }, build, test, dexRefresh)
  .select(TARGET.beta, {
    ssh: (p, beta) =>
      p.stage(
        { systemName: 'beta', displayName: 'Beta' },
        steps.helmDeployOverSsh({
          ...deploy('beta', beta),
          name: 'deploy-beta',
          description: describeDeploy('beta'),
          target: beta,
          sshKey: SSH_PRIVATE_KEY,
        }),
      ),
    inCluster: (p, beta) =>
      p.stage(
        { systemName: 'beta', displayName: 'Beta' },
        steps.helmDeployInCluster({
          ...deploy('beta', beta),
          name: 'deploy-beta',
          description: describeDeploy('beta'),
          target: beta,
        }),
      ),
  })
  .stage({ systemName: 'beta-test', displayName: 'Beta tests' }, betaTest)
  .when({ deployTo: 'prod' }, (p) =>
    p
      .select(TARGET.prod, {
        ssh: (q, prod) =>
          q.stage(
            { systemName: 'prod', displayName: 'Production' },
            steps.helmDeployOverSsh({
              ...deploy('prod', prod),
              name: 'deploy-prod',
              description: describeDeploy('prod'),
              target: prod,
              sshKey: SSH_PRIVATE_KEY,
            }),
          ),
        inCluster: (q, prod) =>
          q.stage(
            { systemName: 'prod', displayName: 'Production' },
            steps.helmDeployInCluster({
              ...deploy('prod', prod),
              name: 'deploy-prod',
              description: describeDeploy('prod'),
              target: prod,
            }),
          ),
      })
      .stage({ systemName: 'prod-test', displayName: 'Production smoke test' }, [
        prodTest,
        (from) => ({ release: from['deploy-prod'] }),
      ]),
  );
//#if (false)
// The template repo only: dotnet new drops everything up to #endif. Publishes the template package.
app = app.when({ deployTo: 'prod' }, (p) =>
  p.stage({ systemName: 'publish', displayName: 'Publish template' }, publishTemplate),
);
//#endif

export default app;
export { ci } from './ci';
