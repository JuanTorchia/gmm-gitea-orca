# Contributing to GMM Gitea & Forgejo

Thank you for helping improve the plugin. Contributions of code, tests, documentation, bug reports, and design feedback are welcome.

## Find or propose work

- Start with the [good first issues](https://github.com/JuanTorchia/gmm-gitea-orca/issues?q=is%3Aissue%20is%3Aopen%20label%3A%22good%20first%20issue%22) if this is your first contribution.
- Use the [community board](https://github.com/JuanTorchia/gmm-gitea-orca/issues/15) to see the maintained list of ready, active, and future work.
- Check open issues and pull requests before proposing something so that work is not duplicated.
- Choose an unassigned issue whose scope and expected outcome are clear. Comment that you would like to take it and wait for a maintainer to confirm before investing significant time.
- If you can no longer continue, comment on the issue to release it. Mention what you tried and link any useful branch, notes, or partial results so another contributor can pick it up.
- Use [Discussions](https://github.com/JuanTorchia/gmm-gitea-orca/discussions) for questions and early ideas.

Discuss a large or cross-cutting change before implementing it. This includes new capabilities, permissions, dependencies, storage formats, network behavior, security-sensitive behavior, or a substantial UI rewrite. Describe the user problem, proposed behavior, alternatives, privacy and accessibility implications, and how you would test it. Wait for maintainer agreement on the direction; agreement to explore an idea is not a promise to merge a particular implementation.

## Community standards

Be considerate, specific, and patient. Discuss the work rather than the person, assume good intent, and make room for people with different backgrounds and levels of experience. Harassment, discrimination, threats, sexualized attention, deliberate intimidation, and publishing someone else's private information are not acceptable.

Maintainers may edit or remove content, close contributions, or limit participation when needed to keep the project safe and constructive. For abuse or a conduct concern, follow GitHub's [Report abuse or spam](https://docs.github.com/en/communities/maintaining-your-safety-on-github/reporting-abuse-or-spam) instructions. Reports made to GitHub Support are handled by GitHub; this project cannot promise that the maintainer will receive them.

## Privacy and security

Issues, discussions, pull requests, CI logs, and attachments are public. Never post access tokens, access headers, credentials, private repository names or URLs, customer data, personal data, or unredacted logs and screenshots. Use example hosts such as `git.example.com` and replace identifying values consistently so a report remains reproducible.

For a vulnerability, first check the repository's **Security** tab for a **Report a vulnerability** button or security policy, as described in GitHub's [private vulnerability reporting guide](https://docs.github.com/en/code-security/how-tos/report-and-fix-vulnerabilities/report-privately). If neither private reporting nor a private contact is available, use the [private security contact request](https://github.com/JuanTorchia/gmm-gitea-orca/issues/new?template=security_contact.yml) form to ask only for the maintainer's preferred private contact. Do not reveal the vulnerability, affected components or people, reproduction steps, proof of concept, screenshots, data, or secrets in that issue.

If a secret has already been exposed, revoke it first; deleting a public comment does not remove it from every copy or notification.

## Development setup

Orca transpiles the TypeScript and TSX plugin files directly. This repository intentionally has no `package.json`, dependency lockfile, install step, or build step. npm, including npm 12, is therefore not part of the development workflow. Do not add a package manager or dependency without discussing that change first.

Use an Orca version compatible with the manifest, then generate the local plugin types:

```sh
orca plugin types .
```

On Linux outside an Orca-managed terminal, use `orca-ide` in place of `orca`.

## Make focused changes

- Keep the change limited to the issue you claimed. Separate unrelated cleanup into another proposal.
- Keep the panel on Orca's native component UI. Do not replace it with an HTML panel just to gain styling that native components do not expose; native components preserve Orca's keyboard, focus, theme, and accessibility behavior.
- Use semantic component labels and visible text. Every interactive control must have an accessible name, work from the keyboard, expose loading and error states, and remain understandable without color alone.
- Check narrow panels, long translated or user-provided text, empty states, light and dark themes, focus after updates, and screen-reader labels relevant to the change.
- Treat server responses, issue text, job logs, repository names, and other external content as untrusted. Do not add logging or error messages that can reveal tokens or private values.
- Update or add the smallest test that proves the behavior. Panel changes normally need panel interaction tests; worker and API changes need worker tests; rendered scenarios belong in `src/panel.check.ts` when useful.

## Run the checks

Run the repository's real Orca checks from its root:

```sh
# Unit, worker, and panel tests
orca plugin test .

# Manifest, capability, and panel validation
orca plugin validate .
orca plugin check .
orca plugin inspect .
```

CI runs the test suite with Node.js 24 and validates the plugin against its pinned Orca runtime. A local Node.js 24 installation is useful when reproducing CI, but there is no npm install step.

For behavior that needs a real Gitea, Forgejo, Codeberg, proxy, runner, mirror, keyring, operating system, or Orca desktop session, use a non-production test account and instance:

```sh
orca plugin dev watch .
```

Record exactly what you tested in the pull request. If you could not run a step, say which step was not run, why, and what evidence you used instead. Do not present mocked, static, or inferred behavior as a live test.

## Open a pull request

Keep commits reviewable and write a pull request that:

- links the issue or approved discussion;
- explains the user-visible result and important design choices;
- lists the exact commands and live scenarios tested, with relevant output or screenshots;
- calls out every untested path and the reason;
- describes accessibility, privacy, capability, and compatibility effects; and
- contains no private data, internal notes, or secrets.

A maintainer may ask for changes or decide that a contribution does not fit the plugin's direction. Review is a technical conversation, and a closed proposal can still provide useful research for future work.
