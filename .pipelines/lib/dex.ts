import type { Ctx } from '@olivervea/pipelines';

/** The chart's Dex (src/deploy/helm values.yaml `dex.image`); Renovate moves both in one pull request. */
export const DEX_IMAGE = 'dexidp/dex:v2.46.1';

const PORT = 5556;
const ISSUER = `http://127.0.0.1:${PORT}/dex`;
const CLIENT = 'dex-refresh-test';
// Dex's documented example user: this Dex lives only inside the step, on localhost.
const USER = 'admin@example.com';
const PASSWORD = 'password';
const PASSWORD_HASH = '$2a$10$2b2cU8CPhOTaGrs1HRQuAueS7JTT5ZHsHSzYiFPm1leZck7Mc8T4W';
const REQUEST_TIMEOUT_MS = 15_000;

function check(ok: boolean, what: string): asserts ok {
  if (!ok) throw new Error(`dex refresh: ${what}`);
}

/** POST /token; a request that doesn't answer in time is the failure this test looks for (dexidp/dex#5017). */
async function token(ctx: Ctx, what: string, form: Record<string, string>) {
  const started = Date.now();
  let res: Response;
  try {
    res = await fetch(`${ISSUER}/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: CLIENT, ...form }),
      signal: AbortSignal.any([ctx.signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]),
    });
  } catch (e) {
    throw new Error(
      `dex refresh: ${what} got no answer within ${REQUEST_TIMEOUT_MS / 1000}s (${(e as Error).name}): the token endpoint hangs`,
    );
  }
  const body = (await res.json().catch(() => ({}))) as {
    refresh_token?: string;
    id_token?: string;
    error?: string;
  };
  check(res.ok, `${what} answered ${res.status} ${body.error ?? ''}`);
  check(
    !!body.refresh_token && !!body.id_token,
    `${what} returned no refresh or id token`,
  );
  ctx.log(`${what} ok`, { ms: Date.now() - started });
  return body.refresh_token;
}

/**
 * Runs this Dex image the way the chart does (sqlite3 storage, refresh tokens rotating by default) with a
 * local password user, signs in, then refreshes twice, each time with the token the last refresh rotated
 * to, and signs in again: every /token request must answer. Dex v2.46.0 and v2.46.1 hang here.
 */
export async function dexRefreshTest(ctx: Ctx) {
  const dir = ctx.tmpDir;
  const config = `issuer: ${ISSUER}
storage:
  type: sqlite3
  config:
    file: ${dir}/dex.db
web:
  http: 127.0.0.1:${PORT}
oauth2:
  skipApprovalScreen: true
  passwordConnector: local
enablePasswordDB: true
staticClients:
  - id: ${CLIENT}
    name: ${CLIENT}
    public: true
    redirectURIs: ['${ISSUER}/callback']
staticPasswords:
  - email: ${USER}
    hash: '${PASSWORD_HASH}'
    username: admin
    userID: 08a8684b-db88-4b73-90a9-3cd1661f5466
`;
  await ctx.sh(`cat > ${dir}/dex.yaml <<'YAML'\n${config}YAML`);
  // Detached, its output in a file: the step's own output pipes close when the shell returns.
  await ctx.sh(
    `$(command -v setsid || echo nohup) dex serve ${dir}/dex.yaml > ${dir}/dex.log 2>&1 < /dev/null &`,
  );
  try {
    await ctx.retry({ attempts: 20, delaySeconds: 1 }, () =>
      ctx.http.expectOk(`${ISSUER}/.well-known/openid-configuration`),
    );
    const signIn = {
      grant_type: 'password',
      username: USER,
      password: PASSWORD,
      scope: 'openid email offline_access',
    };
    const first = await token(ctx, 'sign-in', signIn);
    const second = await token(ctx, 'refresh', {
      grant_type: 'refresh_token',
      refresh_token: first,
    });
    check(second !== first, 'the refresh did not rotate the refresh token');
    await token(ctx, 'refresh of the rotated token', {
      grant_type: 'refresh_token',
      refresh_token: second,
    });
    await token(ctx, 'sign-in after the refreshes', signIn);
    ctx.log('Dex signs in and refreshes rotated tokens', { image: DEX_IMAGE });
  } catch (e) {
    await ctx.sh(`tail -n 40 ${dir}/dex.log >&2 || true`);
    throw e;
  }
}
