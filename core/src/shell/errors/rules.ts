// Error rules (SPEC 6.7): what happened, and the likely fix, in both languages.
// A fix is only ever INSERTED in the input box. Rules are tried in order: specific first.
import type { Os } from "../../os";
import type { Bilingual, ShellFamily } from "../../types";

export interface ErrorContext {
  output: string;
  command: string;
  exitCode: number | null;
  shell: ShellFamily;
}

export interface ErrorRule {
  id: string;
  /** Returns the regular-expression match, or null. */
  test: RegExp;
  /** Also required of the command, when set. */
  command?: RegExp;
  what: Bilingual;
  fix: Bilingual;
  /** Text to insert; `$1`… take groups of the match, `{command}` the command that failed. */
  insert?: string | Partial<Record<ShellFamily, string>>;
  risk?: Bilingual;
  /** Only on this system. */
  os?: Os;
  /** What differs on macOS, where the usual words would speak of Windows. */
  mac?: Partial<Pick<ErrorRule, "what" | "fix" | "insert">>;
}

const b = (en: string, fr: string): Bilingual => ({ en, fr });

export const ERROR_RULES: ErrorRule[] = [
  {
    id: "ps-scripts-disabled",
    test: /(?:cannot be loaded because running scripts is disabled|car l.ex[ée]cution de scripts est d[ée]sactiv[ée]e)|\b(\w+)\.ps1\b[^\n]*(?:is not digitally signed|n.est pas sign[ée] num[ée]riquement)/i,
    what: b("PowerShell refuses to run scripts on this computer, and this command is a script (for example npm.ps1).", "PowerShell refuse d'exécuter des scripts sur cet ordinateur, et cette commande en est un (par exemple npm.ps1)."),
    fix: b("Run the .cmd version of the tool instead: it is not a script for PowerShell. SZPShell never changes the execution policy.", "Lancez plutôt la version .cmd de l'outil : ce n'est pas un script pour PowerShell. SZPShell ne modifie jamais la stratégie d'exécution."),
  },
  {
    id: "ssh-host-key-changed",
    test: /REMOTE HOST IDENTIFICATION HAS CHANGED|Host key verification failed|Offending (?:ECDSA|ED25519|RSA) key in ([^\s:]+):(\d+)/i,
    what: b("The machine answered with a different identity key than the one saved earlier.", "La machine a répondu avec une clé d'identité différente de celle enregistrée auparavant."),
    risk: b("This is normal after reinstalling the machine (a new Raspberry Pi card, for example). If you did not reinstall it, another machine may be answering in its place: do not continue.", "C'est normal après une réinstallation de la machine (une nouvelle carte de Raspberry Pi, par exemple). Si vous ne l'avez pas réinstallée, une autre machine répond peut-être à sa place : ne continuez pas."),
    fix: b("If you reinstalled the machine, forget its old key, then connect again.", "Si vous avez réinstallé la machine, oubliez son ancienne clé, puis reconnectez-vous."),
    insert: "ssh-keygen -R <host>",
  },
  {
    id: "ssh-refused",
    test: /ssh: connect to host (\S+) port (\d+): Connection refused/i,
    what: b("The machine was found, but it does not accept SSH connections on this port.", "La machine a été trouvée, mais elle n'accepte pas de connexion SSH sur ce port."),
    fix: b("Check that SSH is enabled on it (on a Raspberry Pi: raspi-config, Interface Options, SSH) and that the port is right.", "Vérifiez que SSH y est activé (sur un Raspberry Pi : raspi-config, Interface Options, SSH) et que le port est le bon."),
  },
  {
    id: "ssh-host-not-found",
    test: /ssh: Could not resolve hostname ([^\s:]+)|ssh: connect to host (\S+) port \d+: (?:Connection timed out|No route to host|Network is unreachable)/i,
    what: b("The machine was not found on the network.", "La machine est introuvable sur le réseau."),
    fix: b("Check that it is switched on and on the same network, and try its IP address instead of its name.", "Vérifiez qu'elle est allumée et sur le même réseau, et essayez son adresse IP à la place de son nom."),
  },
  {
    id: "ssh-permission-denied",
    test: /Permission denied \((?:publickey|password|keyboard-interactive)[^)]*\)|Permission denied, please try again/i,
    what: b("The machine refused the user name, password or key.", "La machine a refusé le nom d'utilisateur, le mot de passe ou la clé."),
    fix: b("Check the user name (it is not always \"pi\") and the key file chosen for this machine.", "Vérifiez le nom d'utilisateur (ce n'est pas toujours « pi ») et le fichier de clé choisi pour cette machine."),
  },
  {
    id: "git-not-a-repository",
    test: /fatal: not a git repository/i,
    what: b("This folder is not a git project.", "Ce dossier n'est pas un projet git."),
    fix: b("Go to the project's folder, or create a repository here.", "Allez dans le dossier du projet, ou créez un dépôt ici."),
    insert: "git init",
  },
  {
    id: "git-push-rejected",
    test: /! \[rejected\][^\n]*\((?:fetch first|non-fast-forward)\)|Updates were rejected because/i,
    what: b("The server has commits that you do not have yet, so it refused your push.", "Le serveur contient des commits que vous n'avez pas encore, il a donc refusé votre envoi."),
    fix: b("Get them first, then push again.", "Récupérez-les d'abord, puis envoyez de nouveau."),
    insert: "git pull --rebase",
  },
  {
    id: "git-no-upstream",
    test: /has no upstream branch/i,
    what: b("This branch does not exist on the server yet.", "Cette branche n'existe pas encore sur le serveur."),
    fix: b("Push it once with its name; later pushes need nothing more.", "Envoyez-la une fois avec son nom ; les envois suivants n'auront besoin de rien d'autre."),
    insert: "git push --set-upstream origin <branch>",
  },
  {
    id: "git-merge-conflict",
    test: /CONFLICT \([^)]+\): Merge conflict in ([^\n]+)|Automatic merge failed; fix conflicts/i,
    what: b("Git could not combine both versions of a file by itself.", "Git n'a pas pu fusionner seul les deux versions d'un fichier."),
    fix: b("Open the files listed, keep what you want between the <<<<<<< and >>>>>>> marks, then add and commit.", "Ouvrez les fichiers indiqués, gardez ce que vous voulez entre les marques <<<<<<< et >>>>>>>, puis ajoutez et validez."),
    insert: "git status",
  },
  {
    id: "git-uncommitted-changes",
    test: /Your local changes to the following files would be overwritten|Please commit your changes or stash them/i,
    what: b("You have unsaved changes that this command would overwrite.", "Vous avez des modifications non enregistrées que cette commande écraserait."),
    fix: b("Commit them, or set them aside for a moment.", "Validez-les, ou mettez-les de côté un instant."),
    insert: "git stash",
  },
  {
    id: "git-identity-unknown",
    test: /Please tell me who you are|Author identity unknown/i,
    what: b("Git does not know which name to sign your commits with.", "Git ne sait pas avec quel nom signer vos commits."),
    fix: b("Set a name and an address for this project.", "Définissez un nom et une adresse pour ce projet."),
    insert: "git config user.name \"<name>\"",
  },
  {
    id: "git-auth-failed",
    test: /Authentication failed for|could not read Username for|Permission to \S+ denied to/i,
    what: b("The server refused your login for this repository.", "Le serveur a refusé votre identification pour ce dépôt."),
    fix: b("Sign in again (GitHub: gh auth login) or check that you may write to this repository.", "Reconnectez-vous (GitHub : gh auth login) ou vérifiez que vous avez le droit d'écrire dans ce dépôt."),
  },
  {
    id: "port-in-use",
    test: /EADDRINUSE[^\n]*?(\d{2,5})\b|port (\d{2,5}) is (?:already )?in use|address already in use|Only one usage of each socket address/i,
    what: b("Another program already uses this port.", "Un autre programme utilise déjà ce port."),
    fix: b("Stop the other program, or start this one on another port. The Projects view shows which program holds a port.", "Arrêtez l'autre programme, ou démarrez celui-ci sur un autre port. La vue Projets indique quel programme occupe un port."),
  },
  {
    id: "npm-missing-package-json",
    test: /npm (?:ERR!|error) (?:enoent|code ENOENT)[\s\S]*?package\.json|Could not read package\.json|no such file or directory, open '[^']*package\.json'/i,
    what: b("There is no package.json here: you are probably not in the project's folder.", "Il n'y a pas de package.json ici : vous n'êtes sans doute pas dans le dossier du projet."),
    fix: b("Go to the folder that holds package.json and run the command again.", "Allez dans le dossier qui contient package.json et relancez la commande."),
  },
  {
    id: "npm-missing-script",
    test: /npm (?:ERR!|error) Missing script: "?([\w:.-]+)"?/i,
    what: b("This project has no script with that name.", "Ce projet n'a pas de script de ce nom."),
    fix: b("List the scripts it has.", "Affichez les scripts disponibles."),
    insert: "npm run",
  },
  {
    id: "node-module-not-found",
    test: /Cannot find module '([^']+)'|ERR_MODULE_NOT_FOUND|Cannot find package '([^']+)'/,
    what: b("A JavaScript package this project needs is not installed.", "Un paquet JavaScript nécessaire à ce projet n'est pas installé."),
    fix: b("Install the project's packages.", "Installez les paquets du projet."),
    insert: "npm install",
  },
  {
    id: "npm-eresolve",
    test: /npm (?:ERR!|error) code ERESOLVE|unable to resolve dependency tree/i,
    what: b("Two packages ask for versions that do not go together.", "Deux paquets demandent des versions incompatibles entre elles."),
    fix: b("Read which packages conflict in the message above; updating the older one usually settles it.", "Lisez dans le message ci-dessus quels paquets sont en conflit ; mettre à jour le plus ancien règle souvent le problème."),
  },
  {
    id: "npm-network",
    test: /npm (?:ERR!|error) code (?:ENOTFOUND|ETIMEDOUT|ECONNRESET|EAI_AGAIN)|getaddrinfo ENOTFOUND registry/i,
    what: b("npm could not reach its server.", "npm n'a pas pu joindre son serveur."),
    fix: b("Check the internet connection and try again.", "Vérifiez la connexion à Internet et réessayez."),
    insert: "{command}",
  },
  {
    id: "python-module-not-found",
    test: /ModuleNotFoundError: No module named '([^'\n]+)'|ImportError: No module named ([\w.]+)/,
    what: b("Python cannot find this module: it is not installed, or the wrong environment is active.", "Python ne trouve pas ce module : il n'est pas installé, ou ce n'est pas le bon environnement qui est actif."),
    fix: b("Activate the project's environment (.venv or conda) and install the module there. The module's package can have a different name.", "Activez l'environnement du projet (.venv ou conda) et installez-y le module. Le paquet peut porter un autre nom que le module."),
    insert: "python -m pip install $1",
    mac: { insert: "python3 -m pip install $1" },
  },
  {
    id: "python-not-found",
    test: /Python (?:was not found|est introuvable)[^\n]*Microsoft Store|'python' (?:is not recognized|n.est pas reconnu)/i,
    what: b("Python is not installed, or Windows does not know where it is.", "Python n'est pas installé, ou Windows ne sait pas où il se trouve."),
    fix: b("Install Python from python.org and tick \"Add python.exe to PATH\", then open a new terminal. With conda, open a terminal where conda is active.", "Installez Python depuis python.org en cochant « Add python.exe to PATH », puis ouvrez un nouveau terminal. Avec conda, ouvrez un terminal où conda est actif."),
  },
  {
    id: "python-syntax-error",
    test: /(?:SyntaxError|IndentationError|TabError): ([^\n]+)/,
    what: b("Python could not read the file: it has a writing error.", "Python n'a pas pu lire le fichier : il contient une erreur d'écriture."),
    fix: b("The lines above give the file and the line. Click the path to open it there.", "Les lignes ci-dessus donnent le fichier et la ligne. Cliquez sur le chemin pour l'ouvrir à cet endroit."),
  },
  {
    id: "python-file-not-found",
    test: /can't open file '([^']+)': \[Errno 2\]|FileNotFoundError: \[Errno 2\] No such file or directory: '([^']+)'/,
    what: b("The file named in the command does not exist from this folder.", "Le fichier indiqué dans la commande n'existe pas depuis ce dossier."),
    fix: b("Check the name and the folder you are in.", "Vérifiez le nom et le dossier où vous vous trouvez."),
  },
  {
    id: "pip-externally-managed",
    test: /error: externally-managed-environment/i,
    what: b("This Python belongs to the system and refuses direct installs.", "Ce Python appartient au système et refuse les installations directes."),
    fix: b("Create an environment for the project and install inside it.", "Créez un environnement pour le projet et installez à l'intérieur."),
    insert: "python -m venv .venv",
    mac: { insert: "python3 -m venv .venv" },
  },
  {
    id: "pip-no-matching-distribution",
    test: /No matching distribution found for (\S+)|Could not find a version that satisfies the requirement (\S+)/i,
    what: b("pip found no package with that name for your version of Python.", "pip n'a trouvé aucun paquet de ce nom pour votre version de Python."),
    fix: b("Check the spelling of the package, and whether it supports your Python version.", "Vérifiez l'orthographe du paquet, et s'il existe pour votre version de Python."),
  },
  {
    id: "conda-not-activated",
    test: /CommandNotFoundError: Your shell has not been properly configured to use 'conda activate'|'conda' (?:is not recognized|n.est pas reconnu)|conda: command not found|command not found: conda\b|conda : (?:The term|Le terme)/i,
    what: b("conda is not set up in this kind of terminal.", "conda n'est pas configuré dans ce type de terminal."),
    fix: b("Use the terminal where conda works, or run \"conda init\" yourself once for this shell (it changes your profile, so SZPShell does not do it).", "Utilisez le terminal où conda fonctionne, ou lancez vous-même une fois « conda init » pour ce shell (cela modifie votre profil, SZPShell ne le fait donc pas)."),
  },
  {
    id: "venv-activation-blocked",
    test: /Activate\.ps1[^\n]*(?:cannot be loaded|ne peut pas être chargé)/i,
    what: b("PowerShell refuses to run the environment's activation script.", "PowerShell refuse d'exécuter le script d'activation de l'environnement."),
    fix: b("Use the environment's Python directly, without activating it.", "Utilisez directement le Python de l'environnement, sans l'activer."),
    insert: ".venv\\Scripts\\python.exe <script.py>",
  },
  {
    id: "permission-denied",
    test: /EACCES|EPERM|Access is denied|Accès refusé|L.accès (?:au chemin d.accès .* )?est refusé|PermissionError: \[(?:Errno 13|WinError 5)\]|Permission denied$/im,
    what: b("Windows refused access to a file or folder.", "Windows a refusé l'accès à un fichier ou à un dossier."),
    fix: b("Check that the file is not open in another program and that the folder is yours. Folders such as Program Files need administrator rights, which SZPShell never asks for.", "Vérifiez que le fichier n'est pas ouvert dans un autre programme et que le dossier vous appartient. Des dossiers comme Program Files exigent des droits d'administrateur, que SZPShell ne demande jamais."),
    mac: {
      what: b("macOS refused access to a file or folder.", "macOS a refusé l'accès à un fichier ou à un dossier."),
      fix: b("Check that the file and folder are yours. If macOS asks whether SZPShell may use Desktop, Documents or Downloads, allow it in System Settings, Privacy & Security.", "Vérifiez que le fichier et le dossier vous appartiennent. Si macOS demande si SZPShell peut utiliser Bureau, Documents ou Téléchargements, autorisez-le dans Réglages Système, Confidentialité et sécurité."),
    },
  },
  {
    id: "file-locked",
    test: /EBUSY|being used by another process|utilisé par un autre processus|PermissionError: \[WinError 32\]|resource busy or locked/i,
    what: b("Another program is using this file.", "Un autre programme utilise ce fichier."),
    fix: b("Close the program that has it open (an editor, a running server, a file explorer preview) and try again.", "Fermez le programme qui l'a ouvert (un éditeur, un serveur en cours, un aperçu de l'explorateur) et réessayez."),
    insert: "{command}",
    mac: { fix: b("Close the program that has it open (an editor, a running server, a disk image) and try again.", "Fermez le programme qui l'a ouvert (un éditeur, un serveur en cours, une image disque) et réessayez.") },
  },
  {
    id: "path-with-spaces",
    test: /(?:'([A-Za-z]:\\[^'\s]+)' (?:is not recognized|n.est pas reconnu)|(?:The term|Le terme) '([A-Za-z]:\\[^'\s]+)'|A positional parameter cannot be found that accepts argument|Impossible de trouver un paramètre positionnel)/i,
    command: /[A-Za-z]:\\[^"'\n]*\s[^"'\n]*\\|\\[^"'\\\n]+ [^"'\\\n]+\\/,
    what: b("A path with spaces was cut at the first space.", "Un chemin contenant des espaces a été coupé au premier espace."),
    fix: b("Put the whole path between quotes.", "Mettez le chemin entier entre guillemets."),
  },
  {
    id: "zsh-permission-denied",
    test: /zsh: permission denied: [^\n]+/,
    what: b("This cannot be run: it is a folder, or a file that has no permission to run.", "Impossible de l'exécuter : c'est un dossier, ou un fichier sans le droit d'exécution."),
    fix: b("For a script of yours, give it the permission, or run it with its program (bash script.sh).", "Pour un script à vous, donnez-lui ce droit, ou lancez-le avec son programme (bash script.sh)."),
    insert: "chmod +x <file>",
  },
  {
    id: "mac-python-command",
    os: "macos",
    test: /command not found: python(?![\w.-])|\bpython: command not found/,
    what: b("macOS has no \"python\" command: it is called python3, until an environment is active.", "macOS n'a pas de commande « python » : elle s'appelle python3, tant qu'aucun environnement n'est actif."),
    fix: b("Use python3, or activate the project's environment (.venv or conda) first.", "Utilisez python3, ou activez d'abord l'environnement du projet (.venv ou conda)."),
    insert: "python3",
  },
  {
    id: "command-not-found",
    test: /(?:'([^'\n]+)' (?:is not recognized as an internal or external command|n.est pas reconnu en tant que commande interne)|(?:The term|Le terme) '([^'\n]+)' (?:is not recognized|n.est pas reconnu)|(?:bash: )?([^\s:]+): command not found|command not found: (\S+))/i,
    what: b("The terminal does not know this command: it is misspelt, not installed, or not on the PATH.", "Le terminal ne connaît pas cette commande : elle est mal écrite, pas installée, ou absente du PATH."),
    fix: b("Check the spelling. If you have just installed the program, open a new terminal so that it is found.", "Vérifiez l'orthographe. Si vous venez d'installer le programme, ouvrez un nouveau terminal pour qu'il soit trouvé."),
  },
  {
    id: "folder-not-found",
    test: /(?:Cannot find path|Impossible de trouver le chemin d.accès) [«'"]?\s?([^'"»\n]+?)\s?['"»]|The system cannot find the path specified|Le chemin d.accès spécifié est introuvable|cd: ([^:\n]+): No such file or directory/i,
    what: b("This folder or file does not exist.", "Ce dossier ou ce fichier n'existe pas."),
    fix: b("Check the name. The Folders panel finds a folder from part of its name.", "Vérifiez le nom. Le panneau Dossiers retrouve un dossier à partir d'un morceau de son nom."),
  },
  {
    id: "no-such-file",
    test: /No such file or directory|ENOENT: no such file or directory|Le fichier spécifié est introuvable|The system cannot find the file specified/i,
    what: b("A file the command needs does not exist here.", "Un fichier dont la commande a besoin n'existe pas ici."),
    fix: b("Check the name and the folder you are in.", "Vérifiez le nom et le dossier où vous vous trouvez."),
  },
  {
    id: "serial-port-busy",
    test: /could not open port '?(COM\d+)'?[^\n]*(?:PermissionError|Access is denied|Accès refusé)|(?:A fatal error occurred: )?Could not open (COM\d+), the port (?:is busy|doesn't exist)|Resource busy: '?(COM\d+)|Opening (COM\d+): Access denied/i,
    what: b("The serial port is already open in another program, often a serial monitor.", "Le port série est déjà ouvert dans un autre programme, souvent un moniteur série."),
    fix: b("Release the port (in SZPShell: \"Release the port\" on the serial terminal), then start the upload again.", "Libérez le port (dans SZPShell : « Libérer le port » sur le terminal série), puis relancez le téléversement."),
    insert: "{command}",
  },
  {
    id: "serial-port-missing",
    test: /could not open port '?(COM\d+)'?[^\n]*FileNotFoundError|No serial ports? found|Please specify `upload_port`|Could not find .* serial port/i,
    what: b("The board was not found on any USB port.", "La carte n'a été trouvée sur aucun port USB."),
    fix: b("Use a cable that carries data (many only charge), try another port, and install the board's USB driver (CP210x or CH340).", "Utilisez un câble qui transporte les données (beaucoup ne font que charger), essayez un autre port, et installez le pilote USB de la carte (CP210x ou CH340)."),
  },
  {
    id: "esp-connect-failed",
    test: /Failed to connect to ESP\d*[^\n]*|Timed out waiting for packet header|Wrong boot mode detected/i,
    what: b("The ESP32 did not enter upload mode.", "L'ESP32 n'est pas passé en mode téléversement."),
    fix: b("Hold the BOOT button on the board while the upload starts, then release it.", "Maintenez le bouton BOOT de la carte pendant que le téléversement démarre, puis relâchez-le."),
    insert: "{command}",
  },
  {
    id: "docker-not-running",
    test: /Cannot connect to the Docker daemon|docker daemon is not running|open \/\/\.\/pipe\/docker_engine|error during connect:[^\n]*docker/i,
    what: b("Docker is installed but not started.", "Docker est installé mais pas démarré."),
    fix: b("Start Docker Desktop, wait until it is ready, then run the command again.", "Démarrez Docker Desktop, attendez qu'il soit prêt, puis relancez la commande."),
    insert: "{command}",
  },
  {
    id: "typescript-errors",
    test: /error TS\d+:|Found (\d+) errors? in/,
    what: b("TypeScript found errors in the code.", "TypeScript a trouvé des erreurs dans le code."),
    fix: b("Each line gives a file and a position: click it to open the file there.", "Chaque ligne indique un fichier et une position : cliquez dessus pour ouvrir le fichier à cet endroit."),
  },
  {
    id: "tests-failed",
    test: /(\d+) (?:failed|failing)\b|FAILED \(|Tests?:\s+\d+ failed|=+ \d+ failed/i,
    what: b("Some tests failed.", "Des tests ont échoué."),
    fix: b("The names of the failing tests are above; the first one is usually the place to start.", "Les noms des tests en échec figurent ci-dessus ; le premier est généralement le bon point de départ."),
  },
  {
    id: "out-of-memory",
    test: /JavaScript heap out of memory|MemoryError\b|std::bad_alloc|Killed\s*$/m,
    what: b("The program ran out of memory.", "Le programme a manqué de mémoire."),
    fix: b("Close other programs, or give it less data at once.", "Fermez d'autres programmes, ou donnez-lui moins de données à la fois."),
  },
  {
    id: "disk-full",
    test: /ENOSPC|No space left on device|There is not enough space on the disk|Espace insuffisant sur le disque/i,
    what: b("The disk is full.", "Le disque est plein."),
    fix: b("Free some space, then run the command again.", "Libérez de la place, puis relancez la commande."),
    insert: "{command}",
  },
  {
    id: "network-unreachable",
    test: /Could not resolve host|getaddrinfo (?:ENOTFOUND|EAI_AGAIN)|Temporary failure in name resolution|Failed to connect to \S+ port \d+|Le nom distant n.a pas pu être résolu|The remote name could not be resolved/i,
    what: b("The address could not be reached.", "L'adresse n'a pas pu être jointe."),
    fix: b("Check the internet connection and the spelling of the address.", "Vérifiez la connexion à Internet et l'orthographe de l'adresse."),
  },
  {
    id: "certificate-problem",
    test: /SSL certificate problem|CERT_HAS_EXPIRED|unable to get local issuer certificate|certificate verify failed/i,
    what: b("The secure connection was refused because the server's certificate could not be checked.", "La connexion sécurisée a été refusée car le certificat du serveur n'a pas pu être vérifié."),
    fix: b("Check the computer's date and time first. On a company or school network, ask which certificate to install. Do not switch the check off.", "Vérifiez d'abord la date et l'heure de l'ordinateur. Sur un réseau d'entreprise ou d'école, demandez quel certificat installer. Ne désactivez pas la vérification."),
  },
  {
    id: "wsl-not-installed",
    test: /Windows Subsystem for Linux has no installed distributions|Le Sous-système Windows pour Linux n.a aucune distribution|WSL_E_DEFAULT_DISTRO_NOT_FOUND/i,
    what: b("WSL has no Linux distribution installed.", "WSL n'a aucune distribution Linux installée."),
    fix: b("List the distributions you can install.", "Affichez les distributions que vous pouvez installer."),
    insert: "wsl --list --online",
  },
  {
    id: "claude-not-found",
    test: /'claude' (?:is not recognized|n.est pas reconnu)|claude: command not found|command not found: claude\b|(?:The term|Le terme) 'claude'/i,
    what: b("Claude Code is not installed, or this terminal does not find it.", "Claude Code n'est pas installé, ou ce terminal ne le trouve pas."),
    fix: b("Install it, then open a new terminal.", "Installez-le, puis ouvrez un nouveau terminal."),
    insert: "npm install -g @anthropic-ai/claude-code",
  },
  {
    id: "ps-parameter-unknown",
    test: /A parameter cannot be found that matches parameter name '([^']+)'|Impossible de trouver un paramètre correspondant au nom « ?([^»]+?) ?»/i,
    what: b("This PowerShell command has no option with that name.", "Cette commande PowerShell n'a pas d'option de ce nom."),
    fix: b("Read the options of the command.", "Consultez les options de la commande."),
    insert: "Get-Help <command> -Parameter *",
  },
  {
    id: "cmd-syntax",
    test: /The syntax of the command is incorrect|La syntaxe de la commande n.est pas correcte|was unexpected at this time|était inattendu/i,
    what: b("cmd could not read the command as written.", "cmd n'a pas pu lire la commande telle qu'elle est écrite."),
    fix: b("Check quotes and special characters such as & | < > ( ), which need quotes or ^ in cmd.", "Vérifiez les guillemets et les caractères spéciaux comme & | < > ( ), qui demandent des guillemets ou ^ dans cmd."),
  },
];

// Rules about one precise tool come before the general ones they would otherwise hide behind.
const FIRST = ["zsh-permission-denied", "mac-python-command", "venv-activation-blocked", "serial-port-busy", "serial-port-missing", "esp-connect-failed", "docker-not-running", "claude-not-found", "wsl-not-installed", "conda-not-activated", "python-not-found"];
ERROR_RULES.sort((a, b) => {
  const ia = FIRST.indexOf(a.id);
  const ib = FIRST.indexOf(b.id);
  return (ia < 0 ? FIRST.length : ia) - (ib < 0 ? FIRST.length : ib);
});
