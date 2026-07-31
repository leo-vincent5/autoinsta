# AutoInsta

MVP de planification de publications Instagram : préparation d’images au format
portrait 4:5, aide à la rédaction, calendrier et publication via l’API Meta.

## Prérequis

- Python 3.11 ou plus récent
- Node.js 20 ou plus récent

Par défaut, `INSTAGRAM_MODE=mock` simule une publication réussie. Cela permet de
tester toute l’application sans envoyer de contenu réel.

## Génération des descriptions avec Mistral

Créer une clé dans Mistral Studio, puis la placer dans le fichier `.env` situé à
la racine du projet :

```env
MISTRAL_API_KEY=ta_cle_api
MISTRAL_MODEL=mistral-small-latest
```

Redémarrer ensuite FastAPI. La clé reste uniquement dans le backend et n’est
jamais transmise au navigateur. Si aucune clé n’est renseignée, l’application
utilise automatiquement le petit générateur local de démonstration.

## Connexion à Meta

Créer une application dans Meta for Developers, configurer Instagram et obtenir
un jeton autorisé à publier pour un compte professionnel. Renseigner ensuite :

```env
INSTAGRAM_MODE=meta
META_API_VERSION=v23.0
META_GRAPH_BASE_URL=https://graph.instagram.com
META_INSTAGRAM_ACCOUNT_ID=...
META_ACCESS_TOKEN=...
PUBLIC_BASE_URL=https://adresse-publique-de-api.example
```

`PUBLIC_BASE_URL` doit être accessible par les serveurs Meta. Une adresse
`localhost` ne fonctionne que pour le mode simulé. En production, les médias
devraient être placés dans un stockage objet plutôt que sur le disque du conteneur.

## Démarrage

Backend (Python 3.12 recommandé) :

```powershell
Copy-Item .env.example .env
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
python -m uvicorn app.main:app --reload
```

Dans un second terminal, lancer le frontend :

```powershell
cd frontend
npm install
npm run dev
```

Ouvrir ensuite http://localhost:5173. La documentation interactive de l’API est
disponible sur http://localhost:8000/docs.

## Limites volontaires du MVP

- La génération de légende utilise un modèle local simple, prêt à être remplacé
  par un fournisseur d’IA.
- SQLite et APScheduler conviennent à une seule instance de l’API. Une production
  multi-instance devra utiliser PostgreSQL et une file de tâches dédiée.
- Les secrets Meta ne doivent jamais être commités.
