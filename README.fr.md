# SZPShell

**SZPShell est une application Windows qui rend les terminaux agréables à utiliser.** Elle fait tourner les vrais PowerShell, cmd, Git Bash et WSL, en affiche plusieurs à la fois, et ajoute ce qui leur manque : une vraie zone de saisie, des blocs de commande lisibles, des dossiers que l'on clique au lieu de taper `cd`, des commandes enregistrées, le démarrage d'un projet en un clic, et une salle de contrôle pour Claude Code.

[English version](README.md) · [Ce qui a changé](CHANGELOG.md)

![Quatre terminaux avec leurs blocs de commande](docs/img/terminals-dark.png)

Elle fait partie de la suite SZP, avec SZPMath et SZPFlow. Pas de compte, pas de clé d'IA, pas de télémétrie : rien ne quitte l'ordinateur, en dehors de ce que font vos propres commandes.

| Claude Code, tableau | Claude Code, une nuit sur la chronologie | Projets |
|---|---|---|
| ![Tableau](docs/img/claude-dashboard-light.png) | ![Chronologie](docs/img/claude-timeline-dark.png) | ![Projets](docs/img/projects-light.png) |

Les captures montrent des terminaux et des sessions simulés, avec des noms inventés.

## Installation (Windows 10 ou 11, 64 bits)

1. Lancez `SZPShell-1.0.0-windows-x64.exe`. L'installation se fait pour l'utilisateur courant et ne demande aucun droit d'administrateur.
2. L'application **n'est pas signée** : Windows affiche « Windows a protégé votre ordinateur ». Choisissez **Informations complémentaires**, puis **Exécuter quand même**.
3. Facultatif : [Git pour Windows](https://git-scm.com/) (Git Bash, et des hooks Claude Code plus discrets), WSL, VS Code, [Claude Code](https://code.claude.com/).

SZPShell ne modifie jamais la stratégie d'exécution de PowerShell, votre profil, le registre ni les réglages de Claude Code.

## Ce qu'elle fait

- **Terminaux.** PowerShell, cmd, Git Bash et chaque distribution WSL, côte à côte, en volets et en espaces nommés. L'application s'ouvre vide ; **Reprendre où j'en étais** restaure la disposition dans des terminaux neufs et ne relance jamais une ancienne commande.
- **Une vraie zone de saisie.** Sélection à la souris, plusieurs lignes (`Maj+Entrée`), annulation, historique (`↑`, `Ctrl+R`), suggestions de fichiers, de branches, de scripts npm et de commandes enregistrées. Ce qui s'exécute est exactement ce qui est affiché. Pendant qu'un programme tourne, les touches lui parviennent directement. Les programmes plein écran (Claude Code, `vim`, `less`) occupent tout le volet.
- **Blocs.** Chaque commande et sa sortie portent une marque d'état, une durée et un code de sortie, et peuvent être copiées, repliées, relancées ou enregistrées. Une commande en échec reçoit une ligne discrète qui explique ce qui s'est passé et la correction probable, insérée et jamais exécutée.
- **Mode simple.** Un bouton ou `Ctrl+Maj+M` donne un terminal classique.
- **Sortie cliquable.** Liens, fichiers avec numéro de ligne et dossiers ouvrent un petit menu (ouvrir, ouvrir dans VS Code à cette ligne, afficher dans le dossier, copier le chemin, y aller).
- **Dossiers.** `Ctrl+Maj+O` retrouve un dossier à partir d'un morceau de son nom, en tolérant les accents et une faute de frappe.
- **Commandes.** Huit recueils pour débutants (Git, Python, Claude Code, Raspberry Pi, ESP32 et Arduino, npm et Node, dépannage Windows, fichiers et dossiers) : chaque commande est expliquée, écrite pour chaque shell et reliée à sa documentation. Les recettes enchaînent plusieurs commandes et s'arrêtent au premier échec.
- **Avertissements.** Suppression récursive ou forcée, outils de disque, `git reset --hard`, envois forcés, suppressions dans le registre et scripts téléchargés puis exécutés : SZPShell montre ce qui serait touché et demande une seconde confirmation. Les cas plus légers (écraser un fichier avec `>`, éteindre l'ordinateur, ajouter une valeur au registre) reçoivent une ligne d'avertissement discrète.
- **Projets.** SZPShell lit `package.json`, les fichiers Python, `docker-compose.yml`, `Makefile`, PlatformIO et d'autres, propose Démarrer, Tester, Construire, et dit pourquoi. Rien ne s'exécute avant un clic, et le premier clic sur une commande détectée la montre pour confirmation.
- **Salle de contrôle Claude Code.** Sessions affiche une session en grand ou jusqu'à quatre côte à côte, chacune avec ses détails et un shell à côté ; Tableau affiche les cartes, et Chronologie une nuit entière avec ses sous-agents. Un seul vocabulaire d'états : Vous attend, Au travail, Attend la limite, Terminé, Erreur, Fermée. Une autorisation se donne depuis sa carte (**Autoriser une fois** ou **Refuser**) ou dans le terminal ; rien n'est jamais approuvé par défaut, par expiration d'un délai ou par la fermeture d'une fenêtre. Le mode nuit vérifie l'ordinateur avant une longue session et rédige au matin un résumé fait uniquement de faits enregistrés.
- **Raspberry Pi et cartes.** Machines SSH enregistrées (avec le `ssh.exe` de Windows ; aucun mot de passe ni clé n'est conservé) et moniteur série pour ESP32 et Arduino, capable de libérer le port le temps d'un téléversement.
- Français et anglais, thèmes clair et sombre, palette de commandes (`Ctrl+Maj+P`), et des raccourcis qui n'utilisent jamais `Ctrl+Alt` (AltGr sur un clavier AZERTY).

## Vie privée

- Tout reste sur l'ordinateur. La fenêtre annule toute requête réseau qu'elle pourrait émettre elle-même.
- **La sortie des terminaux n'est jamais enregistrée sur le disque.** L'historique des commandes est conservé localement, et les lignes qui semblent contenir un secret ne sont pas enregistrées.
- Claude Code est observé grâce à un fichier de réglages généré pour chaque session (`--settings`), avec des hooks qui ne parlent à SZPShell que sur `127.0.0.1`. SZPShell conserve peu de choses : noms d'outils, chemins de fichiers, première ligne des commandes, heures et résultats ; jamais le contenu des fichiers ni la sortie complète des outils. Les événements sont gardés 90 jours (réglable) et peuvent être supprimés dans les réglages.
- SZPShell ne modifie jamais `~/.claude/settings.json`, `~/.claude.json` ni le dossier `.claude/` d'un projet.

## Limites

- Windows uniquement. Pas de mise à jour automatique, pas d'extensions, pas de fonctions d'IA propres.
- cmd ne donne pas de code de sortie : ses blocs sont gris, jamais verts à tort, et sa zone de saisie tient sur une ligne.
- Les jetons et le modèle des sous-agents affichent « Non disponible » : les sources prises en charge par Claude Code ne les donnent pas.
- Une question posée par Claude Code est affichée sur sa carte, mais on y répond dans le terminal.
- Les sessions lancées hors de SZPShell apparaissent avec moins d'informations.
- Git Bash sous Windows peut perdre la première touche tapée dans un programme en cours juste après un redimensionnement ; à une invite encore vide, SZPShell compense.
- SSH et le port série ont été testés avec un programme `ssh` de remplacement et un port simulé, pas sur de vraies cartes.
- PowerShell 7 utilise la même intégration que Windows PowerShell 5.1, mais n'était pas installé sur la machine de construction.

## Développement

```
npm install
node node_modules/electron/install.js   # une fois, pour `npm run start -w desktop`
npm run dev          # l'interface dans un navigateur, avec terminaux et Claude simulés
npm run verify       # types, lints, tests unitaires, construction, tests navigateur
npm run verify:all   # verify, puis empaquetage, tests de l'application empaquetée et installateur
```

Autres commandes : `build`, `typecheck`, `lint`, `unit`, `e2e:web`, `pack`, `e2e:desktop`, `dist`, `icon`, et `e2e:claude` (vrai Claude Code, à lancer à la main). La spécification est `SPEC.md` ; ce qui a été prouvé avant de construire est dans `docs/PROOFS.md` ; les décisions sont dans `docs/DECISIONS.md`.

## Licence

MIT, © 2026 SZP. Voir `LICENSE`.
