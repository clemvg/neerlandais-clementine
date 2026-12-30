# Pit 🍊

Une petite leçon de néerlandais de Belgique par jour, dans Telegram, pour Clémentine. L'IA prépare, tu valides, elle apprend.

| Accueil | Correction | Images | Admin |
|---|---|---|---|
| ![Accueil](docs/captures/01-accueil.png) | ![Correction](docs/captures/04-erreur.png) | ![Images](docs/captures/03-images.png) | ![Admin](docs/captures/20-admin-lecons.png) |

## Essayer en local, sans aucune clé

Il faut [Node.js](https://nodejs.org) 22 ou plus récent.

```bash
npm install
```

```bash
npm run dev
```

Ouvre ensuite http://localhost:3000/simulateur : les deux conversations Telegram (toi et Clémentine), la Mini App, et des boutons pour avancer dans le temps. Rien ne sort de ton ordinateur. Pour repartir de zéro, arrête l'app et supprime le dossier `.data`.

La fausse IA respecte les formats mais ne comprend rien : elle recycle les leçons de cuisine. Pour essayer la vraie, mets `LLM_API_KEY` dans `.env.local`.

## Mettre en ligne

Tout est dans [SETUP.md](SETUP.md), pas à pas.

## Tests

```bash
npm test
```

```bash
npm run build && npm run test:e2e
```

Le premier teste les règles (heure belge, erreurs, flamme, bot, pannes) ; le second joue le parcours complet dans un navigateur et refait les captures (il lui faut Playwright). Pour lancer les règles sur un vrai Postgres, crée des bases `pit1` à `pit8` **vides** (elles sont effacées), puis :

```bash
TEST_DATABASE_URL='postgres://utilisateur:motdepasse@localhost:5432/pit%' npx vitest run --maxWorkers=4
```

## Se repérer

- [docs/PLAN.md](docs/PLAN.md) : architecture et base de données
- [DECISIONS.md](DECISIONS.md) : les choix faits en autonomie
- [RAPPORT.md](RAPPORT.md) : ce qui marche, ce qui manque, ce que tu dois trancher

Illustrations : [Fluent Emoji](https://github.com/microsoft/fluentui-emoji) de Microsoft, licence MIT. Mascotte et roue : dessins originaux.
