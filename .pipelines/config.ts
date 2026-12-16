import {
  config,
  helmTarget,
  secret,
  secretRef,
  z,
  type Secret,
} from '@olivervea/pipelines';

export const GITHUB_TOKEN = secret(
  'GITHUB_TOKEN',
  'GitHub read token used to fetch the repo tarball.',
);
export const SSH_PRIVATE_KEY = secret(
  'SSH_PRIVATE_KEY',
  'SSH key for ssh deploy targets: pulling the image and running helm on the host.',
);
export const PIPELINE_TOKEN_BETA = secret(
  'PIPELINE_TOKEN_BETA',
  "The pipeline's own machine token on beta (its Auth:Tokens:pipeline): beta-test runs the API tests with it.",
);
export const PIPELINE_TOKEN_PROD = secret(
  'PIPELINE_TOKEN_PROD',
  "The pipeline's own machine token on prod (its Auth:Tokens:pipeline), for steps that call prod's API.",
);
export const DEX_GITHUB_OAUTH_CLIENT_SECRET_BETA = secret(
  'DEX_GITHUB_OAUTH_CLIENT_SECRET_BETA',
  "Client secret of beta's GitHub OAuth app, which beta's bundled Dex signs users in through.",
);
export const DEX_GITHUB_OAUTH_CLIENT_SECRET_PROD = secret(
  'DEX_GITHUB_OAUTH_CLIENT_SECRET_PROD',
  "Client secret of prod's GitHub OAuth app, which prod's bundled Dex signs users in through.",
);
//#if (false)
// The template repo only: dotnet new drops everything up to #endif.
export const NUGET_API_KEY = secret(
  'NUGET_API_KEY',
  'nuget.org API key that publish-template pushes the Olve.Template.Api package with.',
);
//#endif

export const IMAGE = config(
  'image',
  'Where the app image is pushed.',
  z.object({
    repository: z
      .string()
      .describe('Registry repository, e.g. registry.example.com/olve-template-api.'),
    baseImageMirrors: z
      .record(z.string(), z.string())
      .optional()
      .describe(
        'Pull-through caches for the base images (registry → mirror prefix); unset = none.',
      ),
  }),
);

// The same shape as Olve.Pipelines' own `auth`, complete per target (target.<stage>.auth): the chart maps it onto
// Auth__* (src/deploy/helm/values.yaml).
const Auth = z.discriminatedUnion('mode', [
  z.object({
    mode: z
      .literal('none')
      .describe(
        'Every endpoint is anonymous. Only for local or trusted-network instances.',
      ),
  }),
  z.object({
    mode: z
      .literal('dex')
      .describe('A Dex with a GitHub upstream: the bundled one, or an existing one.'),
    issuer: z
      .url()
      .describe(
        "Bundled: https://<host>/dex (the edge routes /dex to the Dex Service). Existing: that Dex's issuer.",
      ),
    bundled: z
      .boolean()
      .default(true)
      .describe(
        'false: use an existing Dex at `issuer` instead of running one; it must have `clientId` as a public static client with https://<host>/callback as a redirect URI (and load groups for allow.orgs).',
      ),
    clientId: z.string().default('olve-template-api'),
    frontendClientId: z.string().optional(),
    allow: z
      .object({
        subjects: z
          .array(z.string())
          .default([])
          .describe('Stable subject ids (sub), matched exactly.'),
        users: z
          .array(z.string())
          .default([])
          .describe("GitHub logins, matched against Dex's preferred_username claim."),
        orgs: z
          .array(z.string())
          .default([])
          .describe('GitHub orgs or org:team, matched against the groups claim.'),
        emails: z.array(z.string()).default([]),
      })
      .prefault({})
      .describe('Who may use the service; the chart refuses dex mode without an entry.'),
  }),
]);

// The bundled Dex per stage: its GitHub OAuth app (callback URL <issuer>/callback), whose Secret the chart renders.
// Each deploy references only its own stage's, so it reads only that stage's secret.
const githubOAuthApp = <const N extends string>(clientSecret: Secret<N>) =>
  z
    .object({
      clientId: z.string().describe("The GitHub OAuth app's Client ID."),
      clientSecret: secretRef(clientSecret),
    })
    // null, not undefined, when unset: null reaches the chart as its own default (no GitHub OAuth app).
    .nullable()
    .default(null)
    .describe('Unset with an existing Dex (auth.bundled: false).');
export const DEX = config(
  'dex',
  'The bundled Dex per stage: `beta: { githubOAuthApp: { clientId, clientSecret: { secret: DEX_GITHUB_OAUTH_CLIENT_SECRET_BETA } } }`.',
  z
    .object({
      beta: z
        .object({ githubOAuthApp: githubOAuthApp(DEX_GITHUB_OAUTH_CLIENT_SECRET_BETA) })
        .prefault({}),
      prod: z
        .object({ githubOAuthApp: githubOAuthApp(DEX_GITHUB_OAUTH_CLIENT_SECRET_PROD) })
        .prefault({}),
    })
    // An entry, not undefined, when unset: an undefined entry isn't delivered to the deploy steps.
    .prefault({}),
);

// The pipeline's own machine token per stage, from its secret: each deploy passes its stage's to the chart, which
// sets Auth:Tokens:pipeline to its sha256. null = no token on that stage.
export const PIPELINE_TOKEN = config(
  'pipelineToken',
  "The pipeline's own machine token per stage: `beta: { secret: PIPELINE_TOKEN_BETA }`; each deploy sets its hash.",
  z
    .object({
      beta: secretRef(PIPELINE_TOKEN_BETA).nullable().default(null),
      prod: secretRef(PIPELINE_TOKEN_PROD).nullable().default(null),
    })
    // An entry, not undefined, when unset: an undefined entry isn't delivered to the deploy steps.
    .prefault({}),
);

const stage = {
  auth: Auth.describe('How users sign in to this stage.'),
};
export const TARGET = config(
  'target',
  'Where beta and prod are deployed (inCluster or ssh), and how users sign in to each.',
  z.object({
    beta: helmTarget({ release: 'olve-template-api' }, stage),
    prod: helmTarget({ release: 'olve-template-api' }, stage),
  }),
);
