# Version Clues

Plugiciel gratuit de mmcco. La licence d’utilisation figure dans le fichier LICENSE.

Vous reprenez un site et la personne qui l’a publié vous a laissé une note, une capture ou un lien. Donnez cette pièce à Claude et posez votre question en langage courant. Une pièce jointe suffit pour commencer. Pour lire directement un projet GitHub ou Vercel, votre session doit déjà avoir accès au projet.

## Exemple

« Voici la note qui dit que la version B a été publiée à 14 h. Ma capture de 15 h ressemble à la version A. Comment savoir laquelle était visible? »

Le plugiciel peut examiner les indices qui distinguent A de B et demander, par exemple, l’historique du domaine à 15 h si les deux versions se ressemblent. Lorsque le dépôt est inaccessible, il peut reconstituer les étapes visibles et proposer une explication à vérifier. Le raisonnement privé de l’auteur et le contenu exact d’un fichier absent restent inconnus.

## Dix questions de départ

- Quelle version de ma boutique était visible vendredi? — Trouve la pièce manquante.
- Je n’ai plus le projet original. Peux-tu refaire mon calcul de frais avec ces exemples? — Reconstruis ma fonction.
- Est-ce que quelqu’un pourrait reprendre mon projet avec cette seule note? — Teste ma relève.
- Quelle version de mon site affichait ce bouton sur ma capture? — Retrouve la version en image.
- Une version calcule le bon total, l’autre imprime bien. Peux-tu conserver les deux? — Combine deux corrections.
- On avait abandonné cet outil parce qu’il coupait nos pages. Est-ce encore vrai? — Revérifie une décision.
- Ce correctif de téléchargement peut-il servir à mon deuxième site? — Essaie le correctif ailleurs.
- Pourquoi la même demande fonctionne-t-elle dans un assistant et pas dans l’autre? — Explique la différence entre apps.
- Si je remets la version de vendredi, mes nouveaux dossiers vont-ils encore s’ouvrir? — Essaie le retour en arrière.
- Ce test vert prouve-t-il que le téléchargement a été réparé? — Vérifie la preuve de correction.

## Essayer la copie locale dans Claude Code

Depuis le dossier qui contient ce projet décompressé, lancez `claude --plugin-dir .` et posez l’une des questions ci-dessus. Si votre version de Claude ne permet pas d’exécuter Python, les deux comparaisons guidées peuvent être faites à partir des mêmes observations, dans la conversation. Les essais qui modifient un projet se font sur une copie.
