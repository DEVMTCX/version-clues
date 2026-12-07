# Version Clues — Privacy / Confidentialité

OpenAI / ChatGPT directory edition · version 1.0.1 · 7 December 2026 · Author: mmcco
Édition du répertoire OpenAI / ChatGPT · version 1.0.1 · 7 décembre 2026 · Auteur : mmcco

---

## English

### What the plugin is

Version Clues is a free plugin by mmcco. The directory listing is made of ten skills — instructions that guide the assistant — and runs as skills only. The full edition (for local use) also ships two small optional Python helper scripts, described below. It installs no server, asks for no access key, and does not transmit your conversations to mmcco. For this edition mmcco runs no user database, no activity log and no traffic analytics; there is no copy of your content held by mmcco to delete.

### What it uses

The skills help the assistant compare the observations you choose to present for a specific question — for example an expected amount, an excerpt from a deployment note, or the visible label on a screenshot. These items can contain a name or an email address. For a trial, replace them with fictitious values and remove any sign-in credentials.

### The two optional scripts (full edition)

These scripts belong to the full edition and are optional; the directory listing does not require them and runs without any code execution. When used, both run locally, in the assistant's own code environment, on inputs you provide. They send nothing over the network and keep nothing after they finish.

- `comparer_sorties.py` compares two small JSON files you point it at (expected outputs vs. actual outputs, up to 1 MiB each) and prints a short JSON summary of matches and differences. Use fictitious case identifiers.
- `verdict.py` classifies two results you have **already observed** (pass / fail, under comparable or different conditions) into a one-line verdict. It does not run your product's test and reads none of your files.

### When a connected service is used

A comparison made from two excerpts pasted into your message can happen entirely inside the assistant. If you explicitly ask to consult GitHub or Vercel, a connector you have already authorized reads the designated resource; depending on the request, that service receives references such as the repository owner, a file path, a revision or a deployment id — and not the other pieces of the conversation. The plugin runs no commands and deploys no changes. Tests that would change a project are performed separately by you, and only their results are compared in the assistant.

Retention of conversations and files depends on your account and settings with the assistant provider. To remove a conversation, a file or an authorization, use the settings of the service where the item lives. Each provider's policy describes its own processing.

- OpenAI privacy policy — https://openai.com/policies/privacy-policy/
- GitHub privacy statement — https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement
- Vercel privacy notice — https://vercel.com/legal/privacy-notice

### Support

If you open a request yourself in the project's public tracker, GitHub shows its text and your account name to readers of the repository, including mmcco. Describe the problem with a fictitious example. For a confidential problem, first ask for a private channel without putting sensitive details in the public ticket. Support: https://github.com/DEVMTCX/version-clues/issues

---

## Français

### Ce qu’est le plugiciel

Version Clues est un plugiciel gratuit de mmcco. La fiche du répertoire réunit dix compétences — des instructions qui guident l’assistant — et fonctionne uniquement comme des compétences. L’édition complète (usage local) ajoute aussi deux petits scripts Python optionnels, décrits plus bas. Elle n’installe aucun serveur, ne demande aucune clé d’accès et ne transmet pas vos conversations à mmcco. Pour cette édition, mmcco n’exploite ni base de données utilisateur, ni journal d’activité, ni service d’analyse du trafic ; il n’existe chez mmcco aucune copie de votre contenu à effacer.

### Ce que le plugiciel utilise

Les compétences aident l’assistant à comparer les observations que vous choisissez de présenter pour une question précise : par exemple, un montant attendu, un extrait d’une note de déploiement ou le libellé visible sur une capture. Ces éléments peuvent contenir un nom ou une adresse courriel. Pour un essai, remplacez-les par des valeurs fictives et retirez les identifiants de connexion.

### Les deux scripts optionnels (édition complète)

Ces scripts font partie de l’édition complète et sont optionnels ; la fiche du répertoire ne les exige pas et fonctionne sans aucune exécution de code. Lorsqu’ils sont utilisés, les deux s’exécutent localement, dans l’environnement de code de l’assistant, à partir des entrées que vous fournissez. Ils n’envoient rien sur le réseau et ne conservent rien une fois terminés.

- `comparer_sorties.py` compare deux petits fichiers JSON que vous lui indiquez (sorties attendues vs sorties obtenues, jusqu’à 1 Mio chacun) et imprime un bref sommaire JSON des concordances et des écarts. Utilisez des identifiants de cas fictifs.
- `verdict.py` classe deux résultats que vous avez **déjà observés** (réussite / échec, en conditions comparables ou différentes) en un verdict d’une ligne. Il n’exécute pas le test de votre produit et ne lit aucun de vos fichiers.

### Lorsqu’un service connecté est utilisé

Une comparaison faite à partir de deux extraits collés dans votre message peut se faire entièrement dans l’assistant. Si vous demandez expressément de consulter GitHub ou Vercel, un connecteur que vous avez déjà autorisé lit la ressource désignée ; selon la demande, ce service reçoit des références telles que le propriétaire du dépôt, le chemin d’un fichier, la révision ou l’identifiant du déploiement — et non les autres pièces de la conversation. Le plugiciel ne lance aucune commande et ne déploie aucune modification. Les tests qui modifieraient un projet sont réalisés séparément par vous, et seuls leurs résultats sont comparés dans l’assistant.

La conservation des conversations et des fichiers dépend de votre compte et de vos paramètres chez le fournisseur de l’assistant. Pour retirer une conversation, un fichier ou une autorisation, utilisez les réglages du service où l’élément se trouve. Les politiques des fournisseurs donnent les détails de leurs propres traitements.

- Confidentialité d’OpenAI — https://openai.com/policies/privacy-policy/
- Confidentialité de GitHub — https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement
- Confidentialité de Vercel — https://vercel.com/legal/privacy-notice

### Assistance

Si vous ouvrez vous-même une demande dans le suivi public du projet, GitHub en affiche le texte et le nom de votre compte aux lecteurs du dépôt, y compris mmcco. Décrivez le problème avec un exemple fictif. Pour un problème confidentiel, demandez d’abord un canal privé sans inclure de détails sensibles dans le ticket public. [Assistance Version Clues](https://github.com/DEVMTCX/version-clues/issues)
