// Every push goes beta, then prod. Where they are is the instance's config (config.ts).
import { pipeline, steps, type ConfigRef } from '@olivervea/pipelines';
import {
  AUTH,
  BETA_TEST,
  BETA_TOKEN,
  DEX_BETA,
  DEX_GITHUB_SECRET_BETA,
  DEX_GITHUB_SECRET_PROD,
  DEX_PROD,
  GITHUB_TOKEN,
  IMAGE,
  SSH_PRIVATE_KEY,
  TARGET,
} from './config';
import * as M from './models';
import { betaTest, prodTest, test } from './steps';
//#if (false)
import { publishTemplate } from './steps';
//#endif

// The chart's `auth` value: the pipeline's `auth`, replaced by the target's own when it sets one, and
// the stage's GitHub OAuth app for the bundled Dex (dex.github). Each deploy reads only its own stage's.
const DEX = {
  beta: { app: DEX_BETA, secret: DEX_GITHUB_SECRET_BETA },
  prod: { app: DEX_PROD, secret: DEX_GITHUB_SECRET_PROD },
} as const;
const deploy = (stage: keyof typeof DEX, target: { auth: ConfigRef }) =>
  ({
    chart: 'src/deploy/helm',
    inlineValues: [
      { auth: AUTH },
      { auth: target.auth },
      { dex: { github: DEX[stage].app } },
    ],
    secrets: [DEX[stage].secret],
    healthPath: '/health',
    timeoutSeconds: 900,
  }) as const;
// Beta also gets beta-test's machine token (betaTest: the chart hashes it into Auth:Tokens:beta-test).
const deployBeta = (target: { auth: ConfigRef }) => {
  const base = deploy('beta', target);
  return {
    ...base,
    inlineValues: [
      ...base.inlineValues,
      { machineTokens: { 'beta-test': BETA_TEST.token } },
    ],
    secrets: [...base.secrets, BETA_TOKEN],
  } as const;
};
const describeDeploy = (stage: string) =>
  `Deploys this run's image to the ${stage} target with Helm and checks its health.`;

const source = steps.gitHubSource({
  name: 'source',
  description: 'Fetches the pushed commit from GitHub.',
  token: GITHUB_TOKEN,
});

const build = steps.imageBuild({
  name: 'build',
  description: 'Builds the app image (API + SPA) with kaniko and pushes it.',
  repository: IMAGE.repository,
  push: true,
  registryMap: IMAGE.registryMap,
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
  .stage({ systemName: 'build', displayName: 'Build and test' }, build, test)
  .select(TARGET.beta, {
    ssh: (p, beta) =>
      p.stage(
        { systemName: 'beta', displayName: 'Beta' },
        steps.helmDeployOverSsh({
          ...deployBeta(beta),
          name: 'deploy-beta',
          env: 'beta',
          description: describeDeploy('beta'),
          target: beta,
          sshKey: SSH_PRIVATE_KEY,
        }),
      ),
    inCluster: (p, beta) =>
      p.stage(
        { systemName: 'beta', displayName: 'Beta' },
        steps.helmDeployInCluster({
          ...deployBeta(beta),
          name: 'deploy-beta',
          env: 'beta',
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
              env: 'prod',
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
              env: 'prod',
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
