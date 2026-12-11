# Version Clues

A free plugin by mmcco. The LICENSE file describes permitted use. The connected edition pairs ten skills with seven read-only MCP tools. See PRIVACY.md for request handling and optional usage measurement.

You are taking over a site and the person who published it left you a note, a screenshot or a link. Give that piece to Claude and ask your question in plain language. One attachment is enough to begin. To read a GitHub or Vercel project directly, your session must already have access to the project.

## Example

"Here is the note that says version B was published at 2 p.m. My 3 p.m. screenshot looks like version A. How can I tell which one was visible?"

The plugin can examine the clues that set A apart from B and ask, for example, for the domain's history at 3 p.m. if the two versions look alike. When the repository is unavailable, it can reconstruct the visible steps and propose an explanation to verify. The author's private reasoning and the exact contents of a missing file stay unknown.

## Ten questions to start

- Which version of my shop was visible on Friday? — Find the missing piece.
- I no longer have the original project. Can you rebuild my fee calculation from these examples? — Rebuild my function.
- Could someone pick up my project with this note alone? — Test my handoff.
- Which version of my site showed this button in my screenshot? — Find the version from a screenshot.
- One version computes the right total, the other prints correctly. Can you keep both? — Combine two fixes.
- We dropped this tool because it cut off our pages. Is that still true? — Recheck a decision.
- Can this download fix work for my second site? — Try the fix elsewhere.
- Why does the same request work in one assistant but not the other? — Explain the difference between apps.
- If I restore Friday's version, will my new files still open? — Try rolling back.
- Does this green test prove the download was fixed? — Check the proof of a fix.

## Try the local copy in Claude Code

From the folder that holds this unzipped project, run `claude --plugin-dir .` and ask one of the questions above. If your version of Claude cannot run Python, the two guided comparisons can be done from the same observations, in the conversation. Trials that change a project are run on a copy.
