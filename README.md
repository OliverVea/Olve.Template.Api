# Olve.Template.Api

A `dotnet new` template for a .NET 11 spec-first API service: a TypeSpec contract that generates the
server's C# surface, the OpenAPI document and a TypeScript client; JWT/OIDC auth; a vanilla Web
Components SPA; a Helm chart; and an Olve.Pipelines pipeline that deploys beta, then prod.

```bash
dotnet new install Olve.Template.Api           # from NuGet; `dotnet new install .` from a clone
dotnet new olve-api -n "MyCompany.MyService"
```

Every push to `main` that reaches prod publishes a new version to
[NuGet](https://www.nuget.org/packages/Olve.Template.Api) (`yyyy.M.d.<run>`); `dotnet new update` picks
it up. `tools/pack/` is the pack project, and the pipeline's `publish-template` step is fenced with
`//#if (false)` so generated projects don't get it.

The design lives in [docs/design/](docs/design/); building it is in [CONTRIBUTING.md](CONTRIBUTING.md).

## What a new service starts with

- The contract in `src/spec/` and a worked example, `Messages`: `Id<T>`, an `EntityStore<Message>`,
  a `@paged` list (offset and limit, oldest first), one `[OperationHandler]` class per operation, a welcome message seeded on startup.
- An installable SPA (a PWA: manifest, icons, a service worker that offers each new build);
  `--pwa false` leaves it out.
- Native AOT, a chiseled image, JSON logs on stdout; OTLP export off until configured.
- API tests over raw HTTP that run in-process, against the Docker image or against beta.
- `tools/check.sh`: the pipeline's checks, run locally and before every push.
- `.template.json` (the template version it came from) and `tools/template-parity.ts`, which reports
  what later template versions added that the service lacks.

## References

| Component | Role | Links |
|---|---|---|
| Olve.Utilities (Results, Validation, TypeSpec, Utilities) | Error handling, validation, the generated API surface, `Id<T>`/`EntityStore<T>` | [docs](https://olivervea.github.io/Olve.Utilities/), [GitHub](https://github.com/OliverVea/Olve.Utilities) |
| Olve.Pipelines | Builds and deploys this repo from `.pipelines/`; skill `ovea-olve-pipelines` | [GitHub](https://github.com/OliverVea/Olve.Pipelines), [instance](https://pipelines-v2-private.ovea.pro/docs) |
| Olve.Homelab | The edge chart that owns every Ingress | [GitHub](https://github.com/OliverVea/Olve.Homelab) |
| TypeSpec, Hey API | The contract language; the TypeScript client generator | [typespec.io](https://typespec.io), [heyapi.dev](https://heyapi.dev) |
| TUnit, Rocks | Tests (`await Assert.That(...)`); source-generated, AOT-safe mocks | [tunit.dev](https://tunit.dev/docs/intro), [Rocks](https://github.com/JasonBock/Rocks) |
| bun | The contract's and the frontend's JS tooling | [bun.sh](https://bun.sh) |
