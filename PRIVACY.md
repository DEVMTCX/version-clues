# Version Clues — Privacy

Connected MCP edition, version 1.0.2 — mmcco

## What the plugin processes

When a connected tool is used, the evidence chosen for that operation is sent to the Version Clues endpoint hosted on Vercel. The seven read-only tools compute their results in memory. The tools discard the supplied arguments and results at the end of the request.

When configured, the endpoint can send an individual usage event to the operator’s MTCX Usage service. The event contains an event ID, time, event type, platform category, audience class, connector metadata and the registered tool name when applicable. It excludes tool arguments and outputs, IP addresses and user identifiers. The corrected server also honors the Sec-GPC and DNT headers when their value is 1. An assistant may control which headers its client sends. Retention: usage events are kept for at most 30 days — a nightly automated job deletes every event older than 30 days, and no copy is kept afterwards. No other personal data is stored by this connector.

## What it uses

The skills help the assistant compare the observations you choose to present for a specific question — for example an expected amount, an excerpt from a deployment note, or the visible label on a screenshot. These items can contain a name or an email address. For a trial, replace them with fictitious values and remove any sign-in credentials.

## The two optional scripts (full edition)

These scripts belong to the full edition and are optional; the directory listing does not require them and runs without any code execution. When used, both run locally, in the assistant's own code environment, on inputs you provide. They send nothing over the network and keep nothing after they finish.

- `comparer_sorties.py` compares two small JSON files you point it at (expected outputs vs. actual outputs, up to 1 MiB each) and prints a short JSON summary of matches and differences. Use fictitious case identifiers.
- `verdict.py` classifies two results you have **already observed** (pass / fail, under comparable or different conditions) into a one-line verdict. It does not run your product's test and reads none of your files.

## When a connected service is used

A comparison made from two excerpts pasted into your message can happen entirely inside the assistant. If you explicitly ask to consult GitHub or Vercel, a connector you have already authorized reads the designated resource; depending on the request, that service receives references such as the repository owner, a file path, a revision or a deployment id — and not the other pieces of the conversation. The plugin runs no commands and deploys no changes. Tests that would change a project are performed separately by you, and only their results are compared in the assistant.

Retention of conversations and files depends on your account and settings with the assistant provider. To remove a conversation, a file or an authorization, use the settings of the service where the item lives. Each provider's policy describes its own processing.

- OpenAI privacy policy — https://openai.com/policies/privacy-policy/
- GitHub privacy statement — https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement
- Vercel privacy notice — https://vercel.com/legal/privacy-notice

## Support

If you open a request yourself in the project's public tracker, GitHub shows its text and your account name to readers of the repository, including mmcco. Describe the problem with a fictitious example. For a confidential problem, first ask for a private channel without putting sensitive details in the public ticket. Support: https://github.com/DEVMTCX/version-clues/issues
