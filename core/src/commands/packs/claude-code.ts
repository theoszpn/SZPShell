import { all, definePack, opt, t, type Text } from "./make";

const cli = "https://code.claude.com/docs/en/cli-reference";
const resume = opt("--resume", "Reprend la session indiquée par son identifiant ou son nom.", "Resumes the session given by id or name.");
const mode = opt("--permission-mode", "Choisit le mode d’autorisation au démarrage.", "Chooses the permission mode at start.");
const model = opt("--model", "Choisit le modèle de cette session.", "Chooses the model for this session.");
const print = opt("-p", "Affiche la réponse puis quitte, sans conversation.", "Prints the answer and exits, without a conversation.");

const entry = (slug: string, title: ReturnType<typeof t>, explanation: ReturnType<typeof t>, text: Text, tags: string[], options: ReturnType<typeof opt>[] = [], url = cli) => ({
  slug,
  title,
  explanation,
  text,
  url,
  tags: ["claude", ...tags],
  ...(options.length ? { options } : {}),
});

export const claudeCodePack = definePack(
  "claude-code",
  t("Claude Code", "Claude Code"),
  t("Les commandes de l’outil claude dans un terminal.", "Commands of the claude tool in a terminal."),
  [
    entry("start", t("Démarrer une session", "Start a session"), t("Ouvre Claude Code dans le dossier actuel.", "Opens Claude Code in the current folder."), all("claude"), ["start"]),
    entry("start-prompt", t("Démarrer avec une demande", "Start with a request"), t("Ouvre une session et envoie tout de suite votre première demande.", "Opens a session and sends your first request at once."), all('claude "<request>"'), ["start"]),
    entry("continue", t("Continuer la dernière conversation", "Continue the last conversation"), t("Reprend la conversation la plus récente de ce dossier.", "Resumes the most recent conversation of this folder."), all("claude -c"), ["continue"], [opt("-c", "Charge la conversation la plus récente du dossier.", "Loads the folder’s most recent conversation.")]),
    entry("resume-picker", t("Choisir une conversation à reprendre", "Pick a conversation to resume"), t("Affiche la liste des sessions passées pour en choisir une.", "Shows the past sessions so you can pick one."), all("claude --resume"), ["resume"], [opt("--resume", "Sans nom, ouvre le sélecteur de sessions.", "Without a name, opens the session picker.")]),
    entry("resume", t("Reprendre une session nommée", "Resume a named session"), t("Rouvre une session précise par son nom ou son identifiant.", "Reopens a given session by name or id."), all('claude --resume "<session>"'), ["resume"], [resume]),
    entry("fork", t("Repartir d’une session sans la modifier", "Branch off a session"), t("Reprend une session dans une copie, sans changer l’originale.", "Resumes a session as a copy, leaving the original unchanged."), all('claude --resume "<session>" --fork-session'), ["resume", "fork"], [resume, opt("--fork-session", "Crée un nouvel identifiant au lieu de réutiliser l’ancien.", "Creates a new session id instead of reusing the old one.")]),
    entry("name", t("Nommer la session", "Name the session"), t("Démarre une session avec un nom facile à retrouver.", "Starts a session with a name that is easy to find again."), all('claude --name "<name>"'), ["name"], [opt("--name", "Donne le nom affiché de la session.", "Sets the session’s display name.")]),
    entry("model-sonnet", t("Démarrer avec Sonnet", "Start with Sonnet"), t("Ouvre une session qui utilise le modèle Sonnet.", "Opens a session that uses the Sonnet model."), all("claude --model sonnet"), ["model"], [model]),
    entry("model-opus", t("Démarrer avec Opus", "Start with Opus"), t("Ouvre une session qui utilise le modèle Opus.", "Opens a session that uses the Opus model."), all("claude --model opus"), ["model"], [model]),
    entry("model-haiku", t("Démarrer avec Haiku", "Start with Haiku"), t("Ouvre une session qui utilise le modèle Haiku.", "Opens a session that uses the Haiku model."), all("claude --model haiku"), ["model"], [model]),
    entry("effort", t("Choisir le niveau d’effort", "Choose the effort level"), t("Démarre avec un effort de réflexion élevé, selon ce que le modèle permet.", "Starts with a high reasoning effort, as far as the model allows."), all("claude --effort high"), ["effort", "model"], [opt("--effort", "Règle l’effort de réflexion de la session.", "Sets the session’s reasoning effort.")]),
    entry("plan", t("Démarrer en mode plan", "Start in plan mode"), t("Claude étudie et propose un plan avant de modifier quoi que ce soit.", "Claude explores and proposes a plan before changing anything."), all("claude --permission-mode plan"), ["mode", "plan"], [mode]),
    entry("accept-edits", t("Accepter les modifications de fichiers", "Accept file edits"), t("Démarre une session où les modifications de fichiers sont acceptées sans demander.", "Starts a session where file edits are accepted without asking."), all("claude --permission-mode acceptEdits"), ["mode"], [mode]),
    entry("print", t("Poser une question rapide", "Ask a quick question"), t("Affiche une réponse unique puis rend la main.", "Prints one answer and returns to the prompt."), all('claude -p "<question>"'), ["print", "question"], [print]),
    entry("pipe-file", t("Poser une question sur un fichier", "Ask about a file"), t("Envoie le contenu d’un fichier à Claude avec votre question.", "Sends the content of a file to Claude with your question."), { powershell: 'Get-Content "<file>" | claude -p "<question>"', cmd: 'type "<file>" | claude -p "<question>"', bash: 'cat "<file>" | claude -p "<question>"' }, ["print", "file"], [print]),
    entry("add-dir", t("Donner accès à un autre dossier", "Give access to another folder"), t("Permet aussi à la session de lire et modifier les fichiers d’un second dossier.", "Lets the session also read and edit the files of a second folder."), all('claude --add-dir "<folder>"'), ["folder"], [opt("--add-dir", "Ajoute un dossier de travail.", "Adds a working directory.")]),
    entry("agents", t("Voir les sessions en arrière-plan", "See background sessions"), t("Ouvre la vue qui suit les sessions lancées en parallèle.", "Opens the view that follows sessions running in parallel."), all("claude agents"), ["agents"]),
    entry("mcp-list", t("Lister les serveurs MCP", "List MCP servers"), t("Affiche les serveurs MCP configurés et leur état.", "Shows the configured MCP servers and their state."), all("claude mcp list"), ["mcp"], [], "https://code.claude.com/docs/en/mcp"),
    entry("auth-status", t("Vérifier la connexion au compte", "Check the account sign-in"), t("Indique avec quel compte Claude Code est connecté.", "Says which account Claude Code is signed in with."), all("claude auth status --text"), ["account", "login"], [opt("--text", "Affiche un texte lisible plutôt que du JSON.", "Shows readable text instead of JSON.")]),
    entry("login", t("Se connecter", "Sign in"), t("Ouvre la connexion à votre compte Anthropic.", "Starts signing in to your Anthropic account."), all("claude auth login"), ["account", "login"]),
    entry("version", t("Voir la version", "See the version"), t("Affiche la version de Claude Code installée.", "Shows the installed Claude Code version."), all("claude --version"), ["version"], [opt("--version", "Affiche le numéro de version.", "Prints the version number.")]),
    entry("update", t("Mettre Claude Code à jour", "Update Claude Code"), t("Installe la dernière version disponible.", "Installs the latest available version."), all("claude update"), ["update"]),
    entry("doctor", t("Diagnostiquer l’installation", "Diagnose the installation"), t("Vérifie l’installation et les réglages sans rien modifier.", "Checks the installation and settings without changing anything."), all("claude doctor"), ["doctor", "diagnostic"]),
  ],
);
