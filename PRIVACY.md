# Version Clues — Privacy

Connected MCP edition, version 1.0.4 — mmcco

## What the plugin processes

When a connected tool is used, the evidence chosen for that operation is sent to the Version Clues service hosted on Vercel. The seven read-only tools compute their results in memory. The tools discard the supplied arguments and results at the end of the request.

Vercel processes technical request logs. The host assistant may provide usage statistics under its own policies.

## What it uses

The skills help the assistant compare the observations you choose to present for a specific question. These observations can include an expected amount, an excerpt from a deployment note, or the visible label on a screenshot. They can contain a name or an email address. For a trial, use fictitious values and remove secrets and sign-in details.

## When a connected service is used

A comparison made from two excerpts pasted into your message can happen entirely inside the assistant. If you explicitly ask to consult an authorized project service, that service receives only the references needed for the request, such as a project owner, a path, a revision or a deployment identifier. It does not receive the other parts of the conversation.

The plugin makes no project changes. Tests that would change a project are performed separately by you, and only their results are compared in the assistant.

Retention of conversations and files depends on your account and settings with the assistant provider. To remove a conversation, a file or an authorization, use the settings of the service where the item lives. Each provider describes its own processing and retention.

## Support

Use the support destination shown in the directory listing. Describe a problem with a fictitious example and do not include sensitive details in a public request.
